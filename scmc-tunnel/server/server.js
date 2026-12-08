'use strict';
// serverSCMC · 隧道服务端
//
// 两个端口：
//   tunnelPort  客户端（Electron 那个软件）连进来，用身份证注册
//   entryPort   公网玩家连这个口，流量经隧道转回客户端本机的 25565
//
// 单入口设计：同一时刻只有一个身份证能占用入口，后来者会被拒绝并提示。

const net = require('net');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { T, MAGIC, KEY_RE, SecureChannel } = require('./protocol');

const CFG = Object.assign({
  tunnelPort: 7000,
  entryPort: 25665,
  localTarget: 25565,
  allowedKeys: [],        // 留空 = 任何合法 10 位身份证都能注册
  statusPort: 9100,
  logFrames: false,
}, JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')));

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

let active = null;       // { idKey, ch, channels:Map, bytesIn, bytesOut, since, clientAddr }
let nextChannel = 1;
const stats = { totalConnections: 0, totalPlayers: 0, startedAt: Date.now() };

function kickActive(reason) {
  if (!active) return;
  try { active.ch.socket.destroy(); } catch (_) {}
  for (const c of active.channels.values()) { try { c.player.destroy(); } catch (_) {} }
  active.channels.clear();
  log(`隧道下线（${reason}）`);
  active = null;
}

// ——— 客户端注册口 ———
const tunnelServer = net.createServer((sock) => {
  sock.setNoDelay(true);
  let buf = Buffer.alloc(0);
  let phase = 'hello';

  const onData = (chunk) => {
    buf = Buffer.concat([buf, chunk]);

    if (phase === 'hello') {
      if (buf.length < 5 + 10) return;
      const magic = buf.subarray(0, 5).toString('ascii');
      const idKey = buf.subarray(5, 15).toString('ascii');
      buf = buf.subarray(15);

      if (magic !== MAGIC || !KEY_RE.test(idKey)) {
        sock.end(Buffer.from([1]));
        log('握手失败：magic 或身份证格式不对');
        return;
      }
      if (CFG.allowedKeys.length && !CFG.allowedKeys.includes(idKey)) {
        sock.end(Buffer.from([2]));
        log(`拒绝身份证 ${idKey}：不在白名单`);
        return;
      }

      const serverNonce = crypto.randomBytes(16);
      const head = Buffer.alloc(3 + 16);
      head[0] = 0;
      head.writeUInt16BE(CFG.entryPort, 1);
      serverNonce.copy(head, 3);
      sock.write(head);

      // 已经在线的同一身份证：顶掉旧的，允许重连
      if (active) {
        if (active.idKey === idKey) {
          kickActive('同身份证重连');
        } else {
          sock.end(Buffer.from([3]));
          log(`拒绝 ${idKey}：入口已被 ${active.idKey} 占用`);
          return;
        }
      }

      phase = 'nonce';
      sock.__serverNonce = serverNonce;
      sock.__idKey = idKey;
      return;
    }

    if (phase === 'nonce') {
      if (buf.length < 16) return;
      const clientNonce = buf.subarray(0, 16);
      buf = buf.subarray(16);
      sock.removeListener('data', onData);
      if (buf.length) sock.unshift(buf);

      const ch = new SecureChannel(sock, sock.__idKey, clientNonce, sock.__serverNonce, 'server');
      active = {
        idKey: sock.__idKey, ch,
        channels: new Map(),
        bytesIn: 0, bytesOut: 0,
        since: Date.now(),
        clientAddr: sock.remoteAddress,
      };
      stats.totalConnections++;
      phase = 'ready';

      ch.on('frame', (type, channel, payload) => onFrame(type, channel, payload));
      ch.on('close', () => {
        if (active && active.ch === ch) {
          for (const c of active.channels.values()) { try { c.player.destroy(); } catch (_) {} }
          active = null;
          log('隧道断开');
        }
      });

      log(`隧道上线：身份证 ${sock.__idKey}，来自 ${sock.remoteAddress}，入口 :${CFG.entryPort}`);
    }
  };

  sock.on('data', onData);
  sock.on('error', () => {});
  sock.on('close', () => {
    if (phase !== 'ready' && active && active.ch && active.ch.socket === sock) kickActive('socket 关闭');
  });
});

// ——— 公网玩家入口 ———
const entryServer = net.createServer((player) => {
  player.setNoDelay(true);
  if (!active) {
    player.end();
    log(`玩家 ${player.remoteAddress} 被拒：没有在线隧道`);
    return;
  }
  if (active.channels.size >= 200) {
    player.end();
    log('玩家被拒：并发连接已满');
    return;
  }

  const chId = nextChannel = (nextChannel + 1) >>> 0 || 1;
  const rec = { player, opened: false, pending: [], bytes: 0, since: Date.now() };
  active.channels.set(chId, rec);
  stats.totalPlayers++;

  player.on('data', (d) => {
    rec.bytes += d.length;
    if (!active) { try { player.destroy(); } catch (_) {} return; }
    active.bytesIn += d.length;
    if (!rec.opened) { rec.pending.push(d); return; }
    active.ch.write(T.DATA, chId, d);
  });
  player.on('close', () => {
    if (active) {
      active.ch.write(T.CLOSE, chId);
      active.channels.delete(chId);
    }
    log(`玩家 ${player.remoteAddress} 断开，通道 ${chId}，${rec.bytes} 字节`);
  });
  player.on('error', () => {});

  active.ch.write(T.OPEN, chId, Buffer.from(String(CFG.localTarget)));
  log(`玩家 ${player.remoteAddress} 接入，通道 ${chId}`);
});

function onFrame(type, chId, payload) {
  if (!active) return;
  const rec = active.channels.get(chId);

  if (type === T.OPENED) {
    if (!rec || rec.opened) return;
    rec.opened = true;
    for (const d of rec.pending) {
      rec.player.write(d);
      active.bytesOut += d.length;
    }
    rec.pending = [];
  } else if (type === T.DATA) {
    if (!rec) return;
    active.bytesOut += payload.length;
    rec.player.write(payload);
  } else if (type === T.CLOSE) {
    if (!rec) return;
    try { rec.player.destroy(); } catch (_) {}
    active.channels.delete(chId);
  } else if (type === T.PONG) {
    // 心跳回包，忽略
  }
}

// 心跳，30 秒一次，防止中间设备掐掉空闲连接
setInterval(() => {
  if (!active) return;
  try { active.ch.write(T.PING, 0, Buffer.alloc(0)); } catch (_) {}
}, 30000);

// ——— 状态接口 ———
http.createServer((req, res) => {
  const now = Date.now();
  const body = {
    ok: true,
    server: 'serverSCMC',
    entryPort: CFG.entryPort,
    tunnelPort: CFG.tunnelPort,
    online: !!active,
    idKey: active ? active.idKey.slice(0, 3) + '*******' : null,
    players: active ? active.channels.size : 0,
    bytesIn: active ? active.bytesIn : 0,
    bytesOut: active ? active.bytesOut : 0,
    uptimeSec: Math.floor((now - stats.startedAt) / 1000),
    totals: stats,
  };
  res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}).listen(CFG.statusPort, '127.0.0.1', () => log(`状态接口 http://127.0.0.1:${CFG.statusPort}/`));

tunnelServer.listen(CFG.tunnelPort, () => log(`客户端注册口 :${CFG.tunnelPort}`));
entryServer.listen(CFG.entryPort, () => log(`公网入口 :${CFG.entryPort} → 客户端本机 ${CFG.localTarget}`));

process.on('SIGTERM', () => { kickActive('进程退出'); process.exit(0); });

module.exports = { tunnelServer, entryServer };
