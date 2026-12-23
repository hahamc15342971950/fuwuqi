'use strict';
// 客户端隧道（Worker WebSocket 模式）：
//   Electron ──WSS──▶ Cloudflare Worker /tunnel ──▶ Durable Object ──▶ 入口桥 /player ──TCP──▶ 玩家
//   Worker 收到玩家数据后发 OPEN → 这里连本机 25565 → 双向用 DATA 帧转发。
// 帧格式与旧版 serverSCMC 相同（type/channel/len/payload），WSS 已由 TLS 加密，不再套 AES-CTR。

const net = require('net');
const { T } = require('./protocol');

let WS = null;
try { WS = require('ws'); } catch (_) { WS = globalThis.WebSocket || null; }
if (!WS) throw new Error('缺少 WebSocket 实现：请先运行 npm install（需要 ws）');

const MAX_FRAME = 1 << 20;

function toU8(data) {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (Buffer.isBuffer(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

function buildFrame(type, channel, payload) {
  let body;
  if (payload == null) body = new Uint8Array(0);
  else if (typeof payload === 'string') body = new TextEncoder().encode(payload);
  else body = payload;
  const out = new Uint8Array(9 + body.length);
  out[0] = type;
  const dv = new DataView(out.buffer);
  dv.setUint32(1, channel >>> 0);
  dv.setUint32(5, body.length);
  out.set(body, 9);
  return out.slice().buffer;
}

function parseFrame(u8) {
  if (!u8 || u8.length < 9) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const type = u8[0];
  const channel = dv.getUint32(1);
  const len = dv.getUint32(5);
  if (len > MAX_FRAME || u8.length < 9 + len) return null;
  return { type, channel, payload: u8.slice(9, 9 + len) };
}

function buildTunnelUrl(host, port, idKey) {
  let raw = String(host || '').trim();
  if (!raw) raw = 'scmc-data.83166954.workers.dev';
  let base = raw;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) base = 'wss://' + base;
  if (/^https?:\/\//i.test(base)) base = base.replace(/^http/i, 'ws');
  base = base.replace(/\/+$/, '');
  const u = new URL(base);
  // 未在地址里显式写端口时才使用端口输入框
  if (!u.port && port && Number(port) !== 443) {
    const defPort = u.protocol === 'ws:' ? 80 : 443;
    if (Number(port) !== defPort) u.port = String(port);
  }
  u.pathname = '/tunnel';
  u.searchParams.set('key', idKey);
  return u.toString();
}

class Tunnel {
  constructor(opts) {
    this.host = opts.host;
    this.port = opts.port;
    this.idKey = opts.idKey;
    this.localPort = opts.localPort || 25565;
    this.onState = opts.onState || (() => {});
    this.onLog = opts.onLog || (() => {});

    this.ws = null;
    this.online = false;
    this.channels = new Map();
    this.reconnectTimer = null;
    this.manualStop = false;
    this.state = {
      status: 'idle', players: 0, bytesIn: 0, bytesOut: 0,
      entryPort: 0, entryAddr: '', error: '', startedAt: 0,
    };
  }

  snapshot() { return Object.assign({}, this.state); }

  set(patch) {
    Object.assign(this.state, patch);
    this.onState(this.snapshot());
  }

  start() {
    if (this.state.status === 'connecting' || this.state.status === 'online') return;
    this.manualStop = false;
    this.set({ status: 'connecting', error: '', players: 0, bytesIn: 0, bytesOut: 0, entryPort: 0, entryAddr: '', startedAt: Date.now() });

    let url;
    try {
      url = buildTunnelUrl(this.host, this.port, this.idKey);
    } catch (e) {
      this.set({ status: 'error', error: '地址格式不对' });
      this.onLog('连接失败：地址格式不对');
      return;
    }

    let ws;
    try {
      ws = new WS(url);
    } catch (e) {
      this.set({ status: 'error', error: e.message || '无法创建连接' });
      this.onLog('连接失败：' + (e.message || '无法创建连接'));
      return;
    }
    try { ws.binaryType = 'arraybuffer'; } catch (_) {}
    this.ws = ws;
    let welcomed = false;
    let finished = false;

    const fail = (msg, noRetry) => {
      if (finished) return;
      finished = true;
      if (this.ws === ws) { this.ws = null; this.online = false; }
      try { ws.close(); } catch (_) {}
      this.onDisconnect(msg, noRetry);
    };

    const welcomeTimer = setTimeout(() => {
      if (!welcomed) fail('连接超时');
    }, 9000);

    ws.addEventListener('open', () => {
      this.onLog('已连接 Worker，等待隧道握手…');
    });

    ws.addEventListener('message', (ev) => {
      const data = ev.data;
      if (typeof data === 'string') {
        let msg = null;
        try { msg = JSON.parse(data); } catch (_) { return; }
        if (!msg) return;
        if (msg.type === 'welcome') {
          welcomed = true;
          clearTimeout(welcomeTimer);
          this.online = true;
          const entryPort = Number(msg.entryPort) || 0;
          const entryAddr = msg.entry || '';
          this.set({ status: 'online', entryPort, entryAddr });
          const shown = entryAddr || (this.host + ':' + entryPort);
          this.onLog(`隧道已建立，公网入口 ${shown}`);
        } else if (msg.type === 'entry') {
          const entryAddr = String(msg.address || '');
          this.set({ entryAddr });
          if (entryAddr) this.onLog(`入口桥已更新：${entryAddr}`);
        }
        return;
      }
      if (!welcomed) return;
      const u8 = toU8(data);
      if (!u8) return;
      const f = parseFrame(u8);
      if (f) this.onFrame(f.type, f.channel, f.payload);
    });

    ws.addEventListener('close', (ev) => {
      clearTimeout(welcomeTimer);
      if (finished) return;
      const code = ev && ev.code;
      if (code === 4003) { fail('入口已被其他身份证占用', true); return; }
      if (code === 4002) { fail('身份证不在白名单', true); return; }
      if (code === 4001) { fail('身份证格式不对', true); return; }
      fail('隧道连接断开');
    });

    ws.addEventListener('error', () => {
      if (!welcomed && !finished) {
        this.onLog('Worker 连接出错，等待重试或超时');
      }
    });
  }

  stop() {
    this.manualStop = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    for (const c of this.channels.values()) { try { c.sock.destroy(); } catch (_) {} }
    this.channels.clear();
    if (this.ws) { try { this.ws.close(); } catch (_) {} }
    this.ws = null;
    this.online = false;
    this.set({ status: 'idle', players: 0, error: '' });
  }

  onDisconnect(reason, noRetry) {
    for (const c of this.channels.values()) { try { c.sock.destroy(); } catch (_) {} }
    this.channels.clear();
    this.ws = null;
    this.online = false;
    if (this.manualStop) { this.set({ status: 'idle' }); return; }
    this.set({ status: 'error', error: reason, players: 0 });
    this.onLog(reason);
    if (!noRetry) this.scheduleReconnect();
  }

  scheduleReconnect() {
    if (this.manualStop || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.onLog('5 秒后自动重连');
      this.start();
    }, 5000);
  }

  write(type, chId, payload) {
    if (!this.ws || !this.online) return false;
    try {
      this.ws.send(buildFrame(type, chId, payload));
      return true;
    } catch (_) { return false; }
  }

  onFrame(type, chId, payload) {
    if (type === T.PING) { this.write(T.PONG, 0, new Uint8Array(0)); return; }

    if (type === T.OPEN) {
      const target = payload && payload.length ? parseInt(Buffer.from(payload).toString(), 10) : this.localPort;
      const port = Number.isFinite(target) && target > 0 ? target : this.localPort;

      const sock = net.connect({ host: '127.0.0.1', port });
      sock.setNoDelay(true);
      const rec = { sock, opened: false };
      this.channels.set(chId, rec);

      sock.on('connect', () => {
        rec.opened = true;
        this.write(T.OPENED, chId, new Uint8Array(0));
        this.set({ players: this.channels.size });
      });
      sock.on('data', (d) => {
        this.state.bytesOut += d.length;
        this.write(T.DATA, chId, d);
        this.onState(this.snapshot());
      });
      sock.on('close', () => {
        this.channels.delete(chId);
        this.set({ players: this.channels.size });
        this.write(T.CLOSE, chId, new Uint8Array(0));
      });
      sock.on('error', (e) => {
        this.onLog(`本地 ${port} 连接失败：${e.code || e.message}`);
        this.channels.delete(chId);
        this.set({ players: this.channels.size });
        this.write(T.CLOSE, chId, new Uint8Array(0));
      });
      return;
    }

    if (type === T.DATA) {
      const rec = this.channels.get(chId);
      if (!rec) return;
      this.state.bytesIn += payload.length;
      rec.sock.write(payload);
      this.onState(this.snapshot());
      return;
    }

    if (type === T.CLOSE) {
      const rec = this.channels.get(chId);
      if (rec) { try { rec.sock.destroy(); } catch (_) {} }
      this.channels.delete(chId);
      this.set({ players: this.channels.size });
    }
  }
}

module.exports = { Tunnel };