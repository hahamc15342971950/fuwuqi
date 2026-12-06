#!/usr/bin/env python3
"""SCMC Hub 状态服务：MC 服务器列表 ping + 各服务健康检查，输出 JSON。"""
import json
import os
import socket
import struct
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

MC_HOST = "127.0.0.1"
MC_PORT = 25565
STARTED = time.time()


def _varint(n):
    out = b""
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out += struct.pack("B", b | 0x80)
        else:
            out += struct.pack("B", b)
            return out


def _read_varint(sock):
    num, shift = 0, 0
    while True:
        b = sock.recv(1)
        if not b:
            raise EOFError
        num |= (b[0] & 0x7F) << shift
        if not b[0] & 0x80:
            return num
        shift += 7
        if shift > 35:
            raise ValueError("varint too long")


def mc_ping(timeout=3):
    s = socket.socket()
    s.settimeout(timeout)
    try:
        s.connect((MC_HOST, MC_PORT))
        # handshake: proto 767 (1.21.1), host, port, next state = 1
        hs = _varint(0) + _varint(767) + _varint(len(MC_HOST)) + MC_HOST.encode() \
             + struct.pack(">H", MC_PORT) + _varint(1)
        s.sendall(_varint(len(hs)) + hs)
        s.sendall(_varint(len(_varint(0))) + _varint(0))
        _read_varint(s)          # packet length
        _read_varint(s)          # packet id
        length = _read_varint(s)
        data = b""
        while len(data) < length:
            chunk = s.recv(length - len(data))
            if not chunk:
                break
            data += chunk
        info = json.loads(data.decode("utf-8"))
        players = info.get("players", {})
        return {
            "up": True,
            "version": info.get("version", {}).get("name", "?"),
            "online": players.get("online", 0),
            "max": players.get("max", 0),
            "motd": _strip_motd(info.get("description", "")),
        }
    except Exception as exc:  # noqa: BLE001
        return {"up": False, "error": type(exc).__name__}
    finally:
        s.close()


def _strip_motd(desc):
    if isinstance(desc, str):
        return desc
    if isinstance(desc, dict):
        text = desc.get("text", "")
        for extra in desc.get("extra", []) or []:
            if isinstance(extra, dict):
                text += extra.get("text", "")
            elif isinstance(extra, str):
                text += extra
        return text
    return ""


def port_open(port, timeout=0.5):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout):
            return True
    except OSError:
        return False


def collect():
    result = {
        "mc": mc_ping(),
        "services": {
            "git": port_open(3000),
            "scratch": os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scratch", "gui", "build", "index.html")),
            "web": True,
        },
        "uptime_sec": int(time.time() - STARTED),
    }
    return result


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        if self.path.split("?")[0] not in ("/status", "/api/status"):
            self.send_error(404)
            return
        body = json.dumps(collect(), ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    HTTPServer(("127.0.0.1", 9010), Handler).serve_forever()
