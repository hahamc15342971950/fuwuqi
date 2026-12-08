'use strict';
// 客户端隧道：连 serverSCMC → 收 OPEN → 连本机 25565 → 双向转发

const net = require('net');
const { T, connectTunnel } = require('./protocol');

class Tunnel {
  constructor(opts) {
    this.host = opts.host;
    this.port = opts.port;
    this.idKey = opts.idKey;
    this.localPort = opts.localPort || 25565;
    this.onState = opts.onState || (() => {});
    this.onLog = opts.onLog || (() => {});

    this.conn = null;
    this.ch = null;
    this.channels = new Map();
    this.reconnectTimer = null;
    this.manualStop = false;
    this.state = {
      status: 'idle', players: 0, bytesIn: 0, bytesOut: 0,
      entryPort: 0, error: '', startedAt: 0,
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
    this.set({ status: 'connecting', error: '', players: 0, bytesIn: 0, bytesOut: 0, startedAt: Date.now() });

    this.conn = connectTunnel({
      host: this.host,
      port: this.port,
      idKey: this.idKey,
      timeoutMs: 9000,
      onReady: (ch, entryPort) => {
        this.ch = ch;
        this.set({ status: 'online', entryPort });
        this.onLog(`隧道已建立，公网入口 ${this.host}:${entryPort}`);
        ch.on('frame', (type, chId, payload) => this.onFrame(type, chId, payload));
        ch.on('close', () => this.onDisconnect('隧道连接断开'));
      },
      onError: (msg) => {
        this.ch = null;
        this.set({ status: 'error', error: msg });
        this.onLog(`连接失败：${msg}`);
        this.scheduleReconnect();
      },
    });
  }

  stop() {
    this.manualStop = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    for (const c of this.channels.values()) { try { c.sock.destroy(); } catch (_) {} }
    this.channels.clear();
    if (this.conn) { try { this.conn.close(); } catch (_) {} }
    this.conn = null; this.ch = null;
    this.set({ status: 'idle', players: 0, error: '' });
  }

  onDisconnect(reason) {
    for (const c of this.channels.values()) { try { c.sock.destroy(); } catch (_) {} }
    this.channels.clear();
    this.ch = null; this.conn = null;
    if (this.manualStop) { this.set({ status: 'idle' }); return; }
    this.set({ status: 'error', error: reason, players: 0 });
    this.onLog(reason);
    this.scheduleReconnect();
  }

  scheduleReconnect() {
    if (this.manualStop || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.onLog('5 秒后自动重连');
      this.start();
    }, 5000);
  }

  onFrame(type, chId, payload) {
    if (type === T.PING) { if (this.ch) this.ch.write(T.PONG, 0, Buffer.alloc(0)); return; }

    if (type === T.OPEN) {
      const target = payload && payload.length ? parseInt(payload.toString(), 10) : this.localPort;
      const port = Number.isFinite(target) && target > 0 ? target : this.localPort;

      const sock = net.connect({ host: '127.0.0.1', port });
      sock.setNoDelay(true);
      const rec = { sock, opened: false };
      this.channels.set(chId, rec);

      sock.on('connect', () => {
        rec.opened = true;
        if (this.ch) this.ch.write(T.OPENED, chId, Buffer.alloc(0));
        this.set({ players: this.channels.size });
      });
      sock.on('data', (d) => {
        this.state.bytesOut += d.length;
        if (this.ch) this.ch.write(T.DATA, chId, d);
        this.onState(this.snapshot());
      });
      sock.on('close', () => {
        this.channels.delete(chId);
        this.set({ players: this.channels.size });
        if (this.ch) this.ch.write(T.CLOSE, chId, Buffer.alloc(0));
      });
      sock.on('error', (e) => {
        this.onLog(`本地 ${port} 连接失败：${e.code || e.message}`);
        this.channels.delete(chId);
        this.set({ players: this.channels.size });
        if (this.ch) this.ch.write(T.CLOSE, chId, Buffer.alloc(0));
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
