/**
 * SCMC 存档写入中转 · Cloudflare Worker
 *
 * 作用：浏览器把存档 POST 给本 Worker，Worker 用环境变量里的 GH_TOKEN
 * 去写 GitHub 仓库 hahamc15342971950/scmc-data 的 users/<账号>.json。
 * Token 只存在 Cloudflare 的环境变量里，不会出现在网页上。
 *
 * 环境变量（Settings → Variables and Secrets）：
 *   GH_TOKEN  必填，Secret。一个对 scmc-data 有 Contents 读写权限的 GitHub Token
 *   REPO      可选，默认 hahamc15342971950/scmc-data
 *   BRANCH    可选，默认 main
 *   ALLOWED_ORIGINS 可选，逗号分隔，默认 https://hahamc15342971950.github.io,http://127.0.0.1:8088
 *
 * 接口：
 *   GET  /health  → { ok, repo, hasToken }
 *   POST /save    → body { user, doc }   doc 为完整账号 JSON（含 salt/hash/iter/data）
 *                   已有文件时要求 salt/hash 与原文件一致，否则 403
 */

const DEFAULT_ORIGINS = [
  'https://hahamc15342971950.github.io',
  'http://127.0.0.1:8088',
  'http://localhost:8088',
].join(',');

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
    const repo = env.REPO || 'hahamc15342971950/scmc-data';
    const branch = env.BRANCH || 'main';
    const token = env.GH_TOKEN;

    if (url.pathname === '/health' || url.pathname === '/') {
      return json({ ok: true, repo, hasToken: !!token });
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
