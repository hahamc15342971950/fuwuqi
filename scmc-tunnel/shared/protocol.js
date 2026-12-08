'use strict';
// SCMC 隧道协议核心（服务端与客户端共用同一份）
//
// 握手（明文，只交换身份证与随机数）：
//   C→S  "SCMC1" + key(10 位)
//   S→C  status(1) + entryPort(2) + serverNonce(16)
//   C→S  clientNonce(16)
// 此后所有帧走 AES-256-CTR，收发两个方向密钥独立，密钥由 身份证 + 双方随机数 派生，
// 服务端只负责中继与解密，看不到本地端口之外的任何东西。
//
// 帧格式：type(1) | channel(4) | len(4) | payload(len)

const crypto = require('crypto');
const net = require('net');

const MAGIC = 'SCMC1';
const KEY_LEN = 10;
const KEY_RE = /^[0-9A-Z]{10}$/;

const T = {
  OPEN: 1,   // 服务端 → 客户端：有人在公网连进来了，去连本机
  OPENED: 2, // 客户端 → 服务端：本机已接上
  DATA: 3,
  CLOSE: 4,
  PING: 5,
  PONG: 6,
};

const MAX_FRAME = 1 << 20; // 1MB，单帧上限

function randomKey() {
  const alphabet = '0123456789ABCDEFGHJKLMNPQRSTUVWXY'; // 去掉易混的 I O Z
  let out = '';
  for (let i = 0; i < KEY_LEN; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}

function deriveKey(idKey, nonce, dir) {
  return crypto.createHash('sha256').update('SCMC|' + idKey).update(nonce).update(dir).digest();
}

function deriveIv(idKey, nonce, dir) {
  return crypto.createHash('sha256').update('SCMC|IV|' + idKey).update(nonce).update(dir)
    .digest().subarray(0, 16);
}

class SecureChannel {
  constructor(socket, idKey, clientNonce, serverNonce, role) {
    const nonce = Buffer.concat([clientNonce, serverNonce]);
    const outDir = role === 'client' ? 'c2s' : 's2c';
    const inDir = role === 'client' ? 's2c' : 'c2s';
    this.socket = socket;
    this.idKey = idKey;
    this.enc = crypto.createCipheriv('aes-256-ctr', deriveKey(idKey, nonce, outDir), deriveIv(idKey, nonce, outDir));
    this.dec = crypto.createCipheriv('aes-256-ctr', deriveKey(idKey, nonce, inDir), deriveIv(idKey, nonce, inDir));

    this.handlers = { frame: [], close: [] };
    this._buf = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      let plain;
      try {
        plain = this.dec.update(chunk);
      } catch (e) {
        socket.destroy();
        return;
      }
      this._buf = Buffer.concat([this._buf, plain]);
      while (this._buf.length >= 9) {
        const type = this._buf[0];
        const channel = this._buf.readUInt32BE(1);
        const len = this._buf.readUInt32BE(5);
        if (len > MAX_FRAME) { socket.destroy(); return; }
        if (this._buf.length < 9 + len) break;
        const payload = this._buf.subarray(9, 9 + len);
        this._buf = this._buf.subarray(9 + len);
        for (const fn of this.handlers.frame) fn(type, channel, payload);
      }
    });

    socket.on('close', () => { for (const fn of this.handlers.close) fn(); });
    socket.on('error', () => { /* 由 close 统一收尾 */ });
  }

  on(evt, fn) { this.handlers[evt].push(fn); }

  write(type, channel, payload) {
    if (this.socket.destroyed) return false;
    const body = payload ? Buffer.from(payload) : Buffer.alloc(0);
    const head = Buffer.alloc(9);
    head[0] = type;
    head.writeUInt32BE(channel >>> 0, 1);
    head.writeUInt32BE(body.length, 5);
    return this.socket.write(this.enc.update(Buffer.concat([head, body])));
  }
}

// —— 客户端握手 ——
function connectTunnel(opts) {
  // opts: { host, port, idKey, onReady(channel, entryPort), onError(msg), timeoutMs }
  const socket = net.connect({ host: opts.host, port: opts.port });
  socket.setNoDelay(true);
  let stage = 'hello';
  let clientNonce = null;
  let serverNonce = null;
  const timeout = setTimeout(() => {
    if (stage !== 'ready') { socket.destroy(); opts.onError && opts.onError('连接超时'); }
  }, opts.timeoutMs || 8000);

  socket.on('connect', () => {
    socket.write(Buffer.from(MAGIC + opts.idKey, 'ascii'));
  });

  const onHandshakeData = (buf) => {
    if (stage === 'hello') {
      if (buf.length >= 1 && buf[0] !== 0) {
        const status = buf[0];
        clearTimeout(timeout);
        socket.removeListener('data', onHandshakeData);
        socket.destroy();
        const msg = status === 1 ? '身份证格式不对'
          : status === 2 ? '该身份证已在别处在线'
          : status === 3 ? '入口已被其他身份证占用'
          : '服务端拒绝（' + status + '）';
        opts.onError && opts.onError(msg);
        return;
      }
      if (buf.length < 19) return;
      const status = buf[0];
      const entryPort = buf.readUInt16BE(1);
      serverNonce = buf.subarray(3, 19);
      socket.removeListener('data', onHandshakeData);
      if (status !== 0) {
        clearTimeout(timeout);
        socket.destroy();
        const msg = status === 1 ? '身份证格式不对' : status === 2 ? '该身份证已在别处在线' : '服务端拒绝：' + status;
        opts.onError && opts.onError(msg);
        return;
      }
      clientNonce = crypto.randomBytes(16);
      socket.write(clientNonce);
      stage = 'ready';
      clearTimeout(timeout);
      const ch = new SecureChannel(socket, opts.idKey, clientNonce, serverNonce, 'client');
      opts.onReady(ch, entryPort);
    }
  };
  socket.on('data', onHandshakeData);
  socket.on('error', (e) => {
    clearTimeout(timeout);
    if (stage !== 'ready') opts.onError && opts.onError(e.code === 'ECONNREFUSED' ? '连不上服务端' : e.message);
  });
  socket.on('close', () => { clearTimeout(timeout); });

  return {
    socket,
    close() { socket.destroy(); },
  };
}

module.exports = { T, MAGIC, KEY_LEN, KEY_RE, MAX_FRAME, randomKey, SecureChannel, connectTunnel };
