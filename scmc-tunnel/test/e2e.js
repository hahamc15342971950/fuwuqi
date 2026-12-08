'use strict';
// 端到端联调：起 serverSCMC → 起客户端隧道 → 从入口端口做一次 MC 状态查询
// 用法：node test/e2e.js [entryPort] [tunnelPort]

const net = require('net');
const path = require('path');
const { randomKey, connectTunnel, T } = require('../server/protocol');

const ENTRY = Number(process.argv[2] || 25665);
const TUNNEL = Number(process.argv[3] || 7000);
const LOCAL = 25565;
const KEY = randomKey();

function tunnelClient() {
  const inst = connectTunnel({
    host: '127.0.0.1', port: TUNNEL, idKey: KEY,
    onReady: (ch, entryPort) => {
      console.log(`[client] 隧道就绪，服务端入口 :${entryPort}`);
      ch.on('frame', (type, chId, payload) => {
        if (type === T.OPEN) {
          const sock = net.connect({ host: '127.0.0.1', port: LOCAL });
          sock.setNoDelay(true);
          inst.socks.set(chId, sock);
          sock.on('connect', () => {
            ch.write(T.OPENED, chId, Buffer.alloc(0));
            console.log(`[client] 通道 ${chId} 已接上本地 ${LOCAL}`);
          });
          sock.on('data', (d) => ch.write(T.DATA, chId, d));
          sock.on('close', () => { inst.socks.delete(chId); ch.write(T.CLOSE, chId, Buffer.alloc(0)); });
          sock.on('error', () => ch.write(T.CLOSE, chId, Buffer.alloc(0)));
        } else if (type === T.DATA) {
          const s = inst.socks && inst.socks.get(chId);
          if (s) s.write(payload);
        } else if (type === T.CLOSE) {
          const s = inst.socks && inst.socks.get(chId);
          if (s) s.destroy();
        }
      });
      inst.ch = ch;
    },
    onError: (m) => { console.log('[client] 错误', m); process.exit(1); },
  });
  inst.socks = new Map();
  return inst;
}

function packet(id, payload) {
  const body = Buffer.concat([Buffer.from([id]), payload || Buffer.alloc(0)]);
  const len = body.length;
  if (len < 128) return Buffer.concat([Buffer.from([len]), body]);
  return Buffer.concat([Buffer.from([0x80 | (len & 0x7f), len >> 7]), body]);
}

function mcPing() {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: '127.0.0.1', port: ENTRY });
    sock.setNoDelay(true);

    const hostName = Buffer.from('localhost', 'utf8');
    const handshake = packet(0x00, Buffer.concat([
      Buffer.from([0xff, 0x05]),              // protocol 767 varint
      Buffer.from([hostName.length]), hostName,
      Buffer.from([0x00, 0x00]),              // port 0
      Buffer.from([0x01]),                    // next state: status
    ]));
    sock.write(handshake);
    sock.write(packet(0x00));

    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => { sock.destroy(); reject(new Error('超时：隧道没有数据回来')); }, 15000);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const txt = buf.toString('utf8');
      const i = txt.indexOf('{"');
      if (i >= 0 && txt.includes('}')) {
        clearTimeout(timer);
        try { resolve(JSON.parse(txt.slice(i, txt.lastIndexOf('}') + 1))); }
        catch (e) { resolve({ raw: txt.slice(i, i + 200) }); }
        sock.destroy();
      }
    });
    sock.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}

(async () => {
  const inst = tunnelClient();
  await new Promise((r) => setTimeout(r, 1500));
  try {
    const res = await mcPing();
    console.log('[test] 通过隧道拿到的服务器信息:', JSON.stringify(res).slice(0, 200));
    console.log('[test] PASS');
  } catch (e) {
    console.error('[test] FAIL', e.message);
    process.exitCode = 1;
  }
  inst.close();
  process.exit(process.exitCode || 0);
})();
