/**
 * SCMC 存档写入中转 + 开屏公告 + SCMC 隧道中继 · Cloudflare Worker
 *
 * 原有 HTTP 接口：
 *   GET  /health  → { ok, repo, hasToken, tunnel }
 *   GET  /announce → 读 scmc-data/announce.json
 *   POST /save    → body { user, doc } 写 scmc-data/users/<user>.json
 *
 * 新增 WebSocket 隧道（需要 Durable Object 绑定 TUNNEL → TunnelRoom）：
 *   GET  /tunnel?key=10位身份证   Electron 客户端（agent）连这里
 *   GET  /entry?token=...          入口桥（bridge）控制连接
 *   GET  /player?token=...         入口桥为每个玩家开的连接（二进制原始数据）
 *   GET  /tunnel/status            隧道状态 JSON
 *
 * 帧格式沿用 scmc-tunnel：type(1) | channel(4 BE) | len(4 BE) | payload
 *   type: 1 OPEN / 2 OPENED / 3 DATA / 4 CLOSE / 5 PING / 6 PONG
 * WSS 本身已由 TLS 加密，Worker 模式下帧不再套 AES-256-CTR。
 *
 * 环境变量（Settings → Variables and Secrets）：
 *   GH_TOKEN             必填（存档功能），对 scmc-data 有 Contents 读写权限
 *   REPO / BRANCH        可选，默认 hahamc15342971950/scmc-data、main
 *   ALLOWED_ORIGINS      可选
 *   TUNNEL_ENTRY_TOKEN   可选，入口桥 /player /entry 的共享令牌；留空不校验
 *   TUNNEL_ENTRY_PORT    可选，展示给客户端的入口端口，默认 25665
 *   PUBLIC_ENTRY         可选，入口公开地址提示，例如 your-ip:25665
 *   TUNNEL_ALLOWED_KEYS  可选，逗号分隔的身份证白名单；留空全收
 */

const DEFAULT_ORIGINS = [
  'https://hahamc15342971950.github.io',
  'http://127.0.0.1:8088',
  'http://localhost:8088',
].join(',');

const MAX_FRAME = 1 << 20;
const T = { OPEN: 1, OPENED: 2, DATA: 3, CLOSE: 4, PING: 5, PONG: 6 };
const KEY_RE = /^[0-9A-Z]{10}$/;
const DEFAULT_ENTRY_PORT = 25665;

function b64ToUtf8(b64) {
  const bin = atob(String(b64 || '').replace(/\n/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function bytesToU8(data) {
  if (data == null) return null;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView && ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === 'string') return new TextEncoder().encode(data);
  return null;
}

function toArrayBuffer(u8) {
  return u8.slice().buffer;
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
  return out;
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

/* ============================================================
 * Durable Object：单实例隧道房间（全局入口只允许一个身份证占用）
 * ============================================================ */
export class TunnelRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.agent = null;          // { ws, key, bytesIn, bytesOut, since }
    this.entry = null;          // 入口桥控制 WS
    this.entryAddress = '';
    this.channels = new Map();  // chId -> { ws, opened, pending[], bytes, since }
    this.nextChannel = 0;
    this.stats = { totalConnections: 0, totalPlayers: 0, startedAt: Date.now() };
  }

  json(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }

  currentEntry() {
    return this.entryAddress || this.env.PUBLIC_ENTRY || '';
  }

  tokenOk(url) {
    const need = this.env.TUNNEL_ENTRY_TOKEN;
    if (!need) return true;
    return (url.searchParams.get('token') || '') === need;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const upgrade = (request.headers.get('Upgrade') || '').toLowerCase() === 'websocket';

    if (url.pathname === '/tunnel/status' && request.method === 'GET') {
      return this.json(this.status());
    }
    if (url.pathname === '/tunnel' && upgrade) return this.handleAgent(url);
    if (url.pathname === '/entry' && upgrade) return this.handleEntry(url);
    if (url.pathname === '/player' && upgrade) return this.handlePlayer(url);
    return this.json({ ok: false, error: 'not found' }, 404);
  }

  status() {
    const now = Date.now();
    const a = this.agent;
    return {
      ok: true,
      server: 'scmc-tunnel-worker',
      mode: 'worker',
      entryPort: Number(this.env.TUNNEL_ENTRY_PORT || DEFAULT_ENTRY_PORT) || DEFAULT_ENTRY_PORT,
      entry: this.currentEntry() || null,
      entryOnline: !!this.entry,
      online: !!a,
      idKey: a ? a.key.slice(0, 3) + '*******' : null,
      players: this.channels.size,
      bytesIn: a ? a.bytesIn : 0,
      bytesOut: a ? a.bytesOut : 0,
      uptimeSec: a ? Math.floor((now - a.since) / 1000) : 0,
      totals: this.stats,
    };
  }

  /* ---------- agent（Electron 客户端） ---------- */
  handleAgent(url) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const key = url.searchParams.get('key') || '';
    if (!KEY_RE.test(key)) {
      try { server.close(4001, 'bad key'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }
    const allowed = String(this.env.TUNNEL_ALLOWED_KEYS || '')
      .split(',').map((s) => s.trim()).filter(Boolean);
    if (allowed.length && allowed.indexOf(key) < 0) {
      try { server.close(4002, 'key not allowed'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.agent) {
      if (this.agent.key === key) {
        this.dropAgent('replaced');
      } else {
        try { server.close(4003, 'entry occupied'); } catch (_) {}
        return new Response(null, { status: 101, webSocket: client });
      }
    }

    const entryPort = Number(this.env.TUNNEL_ENTRY_PORT || DEFAULT_ENTRY_PORT) || DEFAULT_ENTRY_PORT;
    this.agent = { ws: server, key, bytesIn: 0, bytesOut: 0, since: Date.now() };
    this.stats.totalConnections++;

    server.addEventListener('message', (ev) => {
      if (this.agent && this.agent.ws === server) this.onAgentMessage(ev.data);
    });
    const cleanup = () => {
      if (this.agent && this.agent.ws === server) this.dropAgent('disconnect');
    };
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    try {
      server.send(JSON.stringify({
        type: 'welcome',
        entryPort,
        entry: this.currentEntry(),
        online: true,
      }));
    } catch (_) {}
    return new Response(null, { status: 101, webSocket: client });
  }

  dropAgent(reason) {
    const a = this.agent;
    if (!a) return;
    this.agent = null;
    for (const rec of this.channels.values()) {
      try { rec.ws.close(1011, 'tunnel down'); } catch (_) {}
    }
    this.channels.clear();
    try { a.ws.close(1000, reason || 'closed'); } catch (_) {}
  }

  sendAgentFrame(type, channel, payload) {
    if (!this.agent) return false;
    try {
      this.agent.ws.send(toArrayBuffer(buildFrame(type, channel, payload)));
      return true;
    } catch (_) { return false; }
  }

  onAgentMessage(data) {
    const u8 = bytesToU8(data);
    if (!u8) return;
    const f = parseFrame(u8);
    if (!f) return;
    if (f.type === T.PING) {
      this.sendAgentFrame(T.PONG, 0, new Uint8Array(0));
      return;
    }
    if (f.type === T.OPENED) {
      const rec = this.channels.get(f.channel);
      if (!rec || rec.opened) return;
      rec.opened = true;
      // 本地 MC 已连上：把玩家在握手期间先发来的数据按顺序补给客户端
      for (const d of rec.pending) {
        this.sendAgentFrame(T.DATA, f.channel, d);
        if (this.agent) this.agent.bytesOut += d.length;
      }
      rec.pending = [];
      return;
    }
    if (f.type === T.DATA) {
      const rec = this.channels.get(f.channel);
      if (!rec) return;
      if (this.agent) this.agent.bytesOut += f.payload.length;
      try { rec.ws.send(toArrayBuffer(f.payload)); } catch (_) {}
      return;
    }
    if (f.type === T.CLOSE) {
      const rec = this.channels.get(f.channel);
      if (!rec) return;
      this.channels.delete(f.channel);
      try { rec.ws.close(1000, 'closed'); } catch (_) {}
    }
  }

  /* ---------- entry（入口桥控制连接） ---------- */
  handleEntry(url) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    if (!this.tokenOk(url)) {
      try { server.close(1008, 'forbidden'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.entry) {
      try { this.entry.close(4001, 'replaced'); } catch (_) {}
    }
    this.entry = server;

    server.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string') return;
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg && msg.type === 'entry') {
        this.entryAddress = String(msg.address || '').trim();
        if (this.agent) {
          try {
            this.agent.ws.send(JSON.stringify({ type: 'entry', address: this.currentEntry() }));
          } catch (_) {}
        }
        try {
          server.send(JSON.stringify({
            type: 'entry-ok',
            online: !!this.agent,
            players: this.channels.size,
          }));
        } catch (_) {}
      } else if (msg && msg.type === 'ping') {
        try { server.send(JSON.stringify({ type: 'pong' })); } catch (_) {}
      }
    });
    const cleanup = () => { if (this.entry === server) this.entry = null; };
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);
    try { server.send(JSON.stringify({ type: 'entry-ready' })); } catch (_) {}
    return new Response(null, { status: 101, webSocket: client });
  }

  /* ---------- player（入口桥为每个玩家开的 WS） ---------- */
  handlePlayer(url) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    if (!this.tokenOk(url)) {
      try { server.close(1008, 'forbidden'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }
    if (!this.agent) {
      try { server.close(1013, 'no tunnel'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }
    if (this.channels.size >= 200) {
      try { server.close(1013, 'full'); } catch (_) {}
      return new Response(null, { status: 101, webSocket: client });
    }

    const chId = this.nextChannel = ((this.nextChannel + 1) >>> 0) || 1;
    const rec = { ws: server, opened: false, pending: [], bytes: 0, since: Date.now() };
    this.channels.set(chId, rec);
    this.stats.totalPlayers++;

    server.addEventListener('message', (ev) => {
      const u8 = bytesToU8(ev.data);
      if (!u8) return;
      rec.bytes += u8.length;
      if (this.agent) this.agent.bytesIn += u8.length;
      if (!rec.opened) {
        rec.pending.push(u8.slice());
        return;
      }
      this.sendAgentFrame(T.DATA, chId, u8);
    });
    const cleanup = () => {
      if (this.channels.get(chId) === rec) {
        this.channels.delete(chId);
        this.sendAgentFrame(T.CLOSE, chId, new Uint8Array(0));
      }
    };
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    this.sendAgentFrame(T.OPEN, chId, String(this.env.TUNNEL_LOCAL_TARGET || '25565'));
    return new Response(null, { status: 101, webSocket: client });
  }
}

/* ============================================================
 * Worker HTTP 入口
 * ============================================================ */
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allow = String(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
      .split(',').map(s => s.trim()).filter(Boolean);
    const corsOrigin = allow.indexOf(origin) >= 0 ? origin : (allow[0] || '*');
    const cors = {
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    const json = (obj, status) => new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors),
    });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);

    // —— 隧道中继：交给 Durable Object 单实例处理 ——
    if (url.pathname === '/tunnel' || url.pathname === '/entry' ||
        url.pathname === '/player' || url.pathname === '/tunnel/status') {
      if (!env.TUNNEL) {
        return json({ ok: false, error: 'Worker 没绑定 TUNNEL Durable Object（类名 TunnelRoom）' }, 503);
      }
      const id = env.TUNNEL.idFromName('scmc');
      return env.TUNNEL.get(id).fetch(request);
    }

    const repo = env.REPO || 'hahamc15342971950/scmc-data';
    const branch = env.BRANCH || 'main';
    const token = env.GH_TOKEN;

    if (url.pathname === '/health' || url.pathname === '/') {
      return json({ ok: true, repo, hasToken: !!token, tunnel: !!env.TUNNEL });
    }
    // 开屏公告：读仓库根目录 announce.json，站点每 60 秒拉一次
    if (url.pathname === '/announce' && request.method === 'GET') {
      if (!token) return json({ ok: false, error: 'Worker 没配置 GH_TOKEN 环境变量' }, 500);
      const ar = await fetch('https://api.github.com/repos/' + repo + '/contents/announce.json?ref=' + encodeURIComponent(branch), {
        headers: {
          'Authorization': 'Bearer ' + token,
          'Accept': 'application/vnd.github+json',
          'User-Agent': 'scmc-worker',
          'Cache-Control': 'no-cache',
        },
      });
      if (ar.status === 404) return json({ ok: true, active: false, code: '' });
      if (!ar.ok) return json({ ok: false, error: 'GitHub ' + ar.status }, 502);
      let aj = null, ad = null;
      try { aj = await ar.json(); ad = JSON.parse(b64ToUtf8(aj.content)); } catch (e) { ad = null; }
      if (!ad || typeof ad !== 'object') return json({ ok: false, error: 'announce.json 解析失败' }, 502);
      const out = Object.assign({ ok: true, sha: aj.sha }, ad);
      return new Response(JSON.stringify(out), {
        status: 200,
        headers: Object.assign({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        }, cors),
      });
    }
    if (url.pathname !== '/save' || request.method !== 'POST') {
      return json({ ok: false, error: 'not found' }, 404);
    }
    if (!token) return json({ ok: false, error: 'Worker 没配置 GH_TOKEN 环境变量' }, 500);

    let body;
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad json' }, 400); }
    const user = String((body && body.user) || '');
    const doc = body && body.doc;
    if (!/^[\w\u4e00-\u9fa5.-]{2,16}$/.test(user)) return json({ ok: false, error: '账号名不合法' }, 400);
    if (!doc || typeof doc !== 'object' || doc.user !== user || typeof doc.hash !== 'string' || doc.hash.length !== 64 || typeof doc.salt !== 'string') {
      return json({ ok: false, error: '存档格式不对' }, 400);
    }

    const apiBase = 'https://api.github.com/repos/' + repo + '/contents/users/' + encodeURIComponent(user) + '.json';
    const gh = (u, opt) => fetch(u, Object.assign({}, opt || {}, {
      headers: Object.assign({
        'Authorization': 'Bearer ' + token,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'scmc-worker',
      }, (opt && opt.headers) || {}),
    }));

    let sha = null;
    const cur = await gh(apiBase + '?ref=' + encodeURIComponent(branch), { method: 'GET' });
    if (cur.status === 200) {
      const cj = await cur.json();
      sha = cj.sha;
      let cd = null;
      try { cd = JSON.parse(b64ToUtf8(cj.content)); } catch (e) { cd = null; }
      if (!cd || cd.hash !== doc.hash || cd.salt !== doc.salt) {
        return json({ ok: false, error: '账号校验不通过（账号或密码 hash 与原文件不一致）' }, 403);
      }
    } else if (cur.status !== 404) {
      const t = await cur.text();
      return json({ ok: false, error: 'GitHub ' + cur.status + ': ' + t.slice(0, 200) }, 502);
    }

    const payload = {
      message: 'save(worker): ' + user + ' · ' + new Date().toISOString(),
      content: utf8ToB64(JSON.stringify(doc, null, 2)),
      branch,
    };
    if (sha) payload.sha = sha;

    const put = await gh(apiBase, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const pt = await put.text();
    if (!put.ok) return json({ ok: false, error: 'GitHub ' + put.status + ': ' + pt.slice(0, 300) }, 502);
    let pj = {};
    try { pj = JSON.parse(pt); } catch (e) {}
    return json({
      ok: true,
      sha: pj.content && pj.content.sha,
      commit: pj.commit && pj.commit.sha,
      path: pj.content && pj.content.path,
    });
  },
};