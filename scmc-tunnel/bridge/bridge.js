#!/usr/bin/env node
'use strict';
/**
 * SCMC 隧道入口桥：玩家 TCP(默认 25665) ⇄ Cloudflare Worker WebSocket /player
 *
 * 部署在一台有公网 IP（或已做端口转发/FRP）的机器上：
 *   1) node bridge.js
 *   2) 配置里的 publicAddress 会通过 /entry 告诉 Electron 客户端，方便复制给玩家
 *
 * 依赖：Node 22+ 自带 WebSocket，无需 npm install；Node 18/20 请先 npm install（装 ws）
 */

const fs = require('fs');
const path = require('path');
const net = require('net');
const os = require('os');

let WS = globalThis.WebSocket || null;
if (!WS) {
  try { WS = require('ws'); } catch (_) {}
}
if (!WS) {
  console.error('缺少 WebSocket：请使用 Node 22+，或在 bridge 目录运行 npm install');
  process.exit(1);
}

function loadConfig() {
  const p = process.env.SCMC_BRIDGE_CONFIG || path.join(__dirname, 'config.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) {}
  return {
    worker: process.env.SCMC_WORKER || cfg.worker || 'wss://scmc-data.83166954.workers.dev',
    token: process.env.SCMC_ENTRY_TOKEN || cfg.token || '',
    listenHost: process.env.SCMC_LISTEN_HOST || cfg.listenHost || '0.0.0.0',
    entryPort: Number(process.env.SCMC_ENTRY_PORT || cfg.entryPort || 25665),
    publicAddress: process.env.SCMC_PUBLIC_ENTRY || cfg.publicAddress || '',
  };
}

const cfg = loadConfig();
const entryPort = cfg.entryPort;
const publicAddress = cfg.publicAddress || `${os.hostname()}:${entryPort}`;

function log(...a) {
  const t = new Date().toTimeString().slice(0, 8);
  console.log(`[${t}]`, ...a);
}

function wsUrl(endpoint) {
  let base = String(cfg.worker || '').trim().replace(/\/+$/, '');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) base = 'wss://' + base;
  base = base.replace(/^http/i, 'ws');
  const u = new URL(base + endpoint);
  if (cfg.token) u.searchParams.set('token', cfg.token);
  return u.toString();
}

function toBuffer(data) {
  if (typeof data === 'string') return Buffer.from(data);
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (data && typeof data.arrayBuffer === 'function') {
    return data.arrayBuffer().then((ab) => Buffer.from(new Uint8Array(ab)));
  }
  return Buffer.alloc(0);
}

/* ---------- 控制连接：向 Worker 注册入口地址 ---------- */
let entryWs = null;
let entryRetry = null;

function connectEntry() {
  let ws;
  try { ws = new WS(wsUrl('/entry')); } catch (e) {
    log('控制连接创建失败：' + (e.message || e));
    scheduleEntry();
    return;
  }
  try { ws.binaryType = 'arraybuffer'; } catch (_) {}

  ws.addEventListener('open', () => {
    entryWs = ws;
    try {
      ws.send(JSON.stringify({ type: 'entry', address: publicAddress, port: entryPort }));
    } catch (_) {}
    log(`已连接 Worker /entry，公网入口登记为 ${publicAddress}`);
  });
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data !== 'string') return;
    let msg = null;
    try { msg = JSON.parse(ev.data); } catch (_) { return; }
    if (msg && msg.type === 'entry-ok') {
      log(`入口已登记：Worker 在线客户端=${msg.online ? '是' : '否'}，当前玩家=${msg.players || 0}`);
    }
  });
  const onDrop = () => {
    if (entryWs === ws) entryWs = null;
    scheduleEntry();
  };
  ws.addEventListener('close', onDrop);
  ws.addEventListener('error', () => {});
}

function scheduleEntry() {
  if (entryRetry) return;
  entryRetry = setTimeout(() => {
    entryRetry = null;
    connectEntry();
  }, 5000);
}

/* ---------- 每个玩家一条 TCP → 一条 /player WebSocket ---------- */
let playerSeq = 0;

function handleTcp(sock) {
  const pid = ++playerSeq;
  sock.setNoDelay(true);
  let closed = false;
  let ws = null;
  let wsOpen = false;
  const queue = [];

  const closeBoth = () => {
    if (closed) return;
    closed = true;
    try { sock.destroy(); } catch (_) {}
    if (ws) { try { ws.close(); } catch (_) {} }
  };

  try {
    ws = new WS(wsUrl('/player'));
  } catch (e) {
    log(`玩家#${pid} 连接 Worker 失败：${e.message || e}`);
    sock.destroy();
    return;
  }
  try { ws.binaryType = 'arraybuffer'; } catch (_) {}

  ws.addEventListener('open', () => {
    wsOpen = true;
    while (queue.length && ws && ws.readyState === 1) {
      try { ws.send(queue.shift()); } catch (_) { break; }
    }
  });
  ws.addEventListener('message', (ev) => {
    if (closed) return;
    const data = ev.data;
    if (typeof data === 'string') return;
    const buf = toBuffer(data);
    if (buf && typeof buf.then === 'function') {
      buf.then((b) => { if (!closed && b.length) sock.write(b); }).catch(() => {});
    } else if (buf && buf.length) {
      sock.write(buf);
    }
  });
  ws.addEventListener('close', () => {
    if (!closed) log(`玩家#${pid} 隧道关闭`);
    closeBoth();
  });
  ws.addEventListener('error', () => {
    if (!closed) log(`玩家#${pid} Worker 连接出错`);
    closeBoth();
  });

  sock.on('data', (buf) => {
    if (closed) return;
    if (wsOpen && ws && ws.readyState === 1) {
      try { ws.send(buf); } catch (_) { closeBoth(); }
    } else {
      queue.push(buf);
    }
  });
  sock.on('close', () => {
    if (!closed) log(`玩家#${pid} 断开`);
    closeBoth();
  });
  sock.on('error', (e) => {
    if (!closed) log(`玩家#${pid} TCP 出错：${e.code || e.message}`);
    closeBoth();
  });
}

const server = net.createServer(handleTcp);
server.on('error', (e) => {
  console.error('TCP 监听失败：' + (e.code || e.message));
  process.exit(1);
});
server.listen(entryPort, cfg.listenHost, () => {
  log(`SCMC 入口桥已启动：监听 ${cfg.listenHost}:${entryPort}，Worker=${cfg.worker}`);
  log(`公网入口地址：${publicAddress}（可在 config.json 的 publicAddress 修改）`);
  connectEntry();
});

function shutdown() {
  log('正在退出…');
  try { if (entryWs) entryWs.close(); } catch (_) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);