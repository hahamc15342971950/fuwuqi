'use strict';
/* SCMC 账号 + GitHub 存档（"虚拟 Git"）
 *
 * 存储层就是 GitHub 仓库 hahamc15342971950/scmc-data：
 *   users/<账号>.json  —— 一个账号一个文件，每次同步就是一次 commit，历史即版本
 *
 * 读：raw.githubusercontent.com / GitHub Contents API，公开只读，不需要 Token
 * 写：GitHub Contents API + 细粒度 Token（只给这个仓库 Contents 读写），Token 只存在本机浏览器
 *
 * 登录后改写 localStorage：整站所有键自动落到该账号命名空间，各小游戏共用一套存档、互不串档。
 */
(function (w) {
  var REPO = 'hahamc15342971950/scmc-data';
  var BRANCH = 'main';
  var PAGES = 'https://hahamc15342971950.github.io/scmc-data/users/';
  var RAW = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/users/';
  var API = 'https://api.github.com/repos/' + REPO + '/contents/users/';

  var KEY_SESSION = 'scmc.acct.session';
  var KEY_TOKEN = 'scmc.acct.token';
  var KEY_META = 'scmc.acct.meta';
  var KEY_WORKER = 'scmc.acct.worker';
  var DEFAULT_WORKER = 'https://scmc-data.83166954.workers.dev';
  var DATA = 'scmc.acct.data.';
  var ITER = 120000;

  var raw = {
    get: Storage.prototype.getItem,
    set: Storage.prototype.setItem,
    del: Storage.prototype.removeItem,
    clr: Storage.prototype.clear,
    key: Storage.prototype.key
  };
  function lsGet(k) { try { return raw.get.call(w.localStorage, k); } catch (e) { return null; } }
  function lsSet(k, v) { try { raw.set.call(w.localStorage, k, String(v)); } catch (e) {} }
  function lsDel(k) { try { raw.del.call(w.localStorage, k); } catch (e) {} }

  var current = lsGet(KEY_SESSION) || null;
  var token = lsGet(KEY_TOKEN) || '';
  var meta = {};
  try { meta = JSON.parse(lsGet(KEY_META) || '{}'); } catch (e) { meta = {}; }

  function prefix() { return current ? DATA + current + '.' : ''; }
  function mapKey(k) {
    if (typeof k !== 'string') return k;
    if (k.indexOf('scmc.acct.') === 0) return k;
    return prefix() + k;
  }

  // —— 命名空间 ——
  Storage.prototype.getItem = function (k) {
    return raw.get.call(this, this === w.localStorage ? mapKey(k) : k);
  };
  Storage.prototype.setItem = function (k, v) {
    if (this !== w.localStorage) return raw.set.call(this, k, v);
    var r = raw.set.call(this, mapKey(k), v);
    if (current && k.indexOf('scmc.acct.') !== 0) schedulePush();
    return r;
  };
  Storage.prototype.removeItem = function (k) {
    var r = raw.del.call(this, this === w.localStorage ? mapKey(k) : k);
    if (current && k.indexOf('scmc.acct.') !== 0) schedulePush();
    return r;
  };
  Storage.prototype.clear = function () {
    if (this !== w.localStorage) return raw.clr.call(this);
    var p = prefix(), kill = [];
    for (var i = 0; i < this.length; i++) {
      var key = raw.key.call(this, i);
      if (!p) { if (key.indexOf(DATA) !== 0 && key.indexOf('scmc.acct.') !== 0) kill.push(key); }
      else if (key.indexOf(p) === 0) kill.push(key);
    }
    kill.forEach(function (x) { raw.del.call(w.localStorage, x); });
    if (current) schedulePush();
  };

  // —— 加密 ——
  function subtle() { return w.crypto && w.crypto.subtle; }
  function rand(n) { var a = new Uint8Array(n); w.crypto.getRandomValues(a); return a; }
  function b64(buf) {
    var b = '', a = new Uint8Array(buf);
    for (var i = 0; i < a.length; i++) b += String.fromCharCode(a[i]);
    return w.btoa(b);
  }
  function unb64(s) {
    var b = w.atob(s), a = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return a;
  }
  function hex(buf) {
    return [].map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function hashPass(pass, salt, iter) {
    var enc = new TextEncoder();
    return subtle().importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits'])
      .then(function (base) {
        return subtle().deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' }, base, 256);
      })
      .then(hex);
  }

  // —— 请求 ——
  function req(url, opt) {
    return w.fetch(url, opt || {}).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) {
        return r.text().then(function (t) {
          var msg = 'HTTP ' + r.status;
          try { msg = JSON.parse(t).message || msg; } catch (e) {}
          if (r.status === 401) msg = 'Token 无效或过期';
          if (r.status === 403) msg = 'Token 权限不够（要给 scmc-data 这个仓库 Contents 读写）';
          throw new Error(msg);
        });
      }
      return r;
    });
  }
  function remoteUrl(name) { return RAW + encodeURIComponent(name) + '.json?t=' + Date.now(); }

  // 读文件：api.github.com → raw → jsDelivr，哪个通算哪个（国内网络三个总有一个能过）
  function pullDoc(name, attempt) {
    attempt = attempt || 0;
    var urls = [
      API + encodeURIComponent(name) + '.json?ref=' + BRANCH + '&t=' + Date.now(),
      PAGES + encodeURIComponent(name) + '.json?t=' + Date.now(),
      RAW + encodeURIComponent(name) + '.json?t=' + Date.now(),
      'https://cdn.jsdelivr.net/gh/' + REPO + '@' + BRANCH + '/users/' + encodeURIComponent(name) + '.json',
    ];
    if (attempt >= urls.length) return Promise.resolve(null);
    var isApi = attempt === 0;
    return req(urls[attempt], {
      cache: 'no-store',
      headers: isApi ? authHeaders() : {},
    }).then(function (r) {
      if (!r) return pullDoc(name, attempt + 1);
      return r.json().then(function (j) {
        if (isApi) {
          // Contents API 给的是 base64
          if (j && j.content) {
            return JSON.parse(new TextDecoder().decode(unb64(j.content.replace(/\n/g, ''))));
          }
          return null;
        }
        return j;
      });
    }).catch(function () {
      return pullDoc(name, attempt + 1);
    });
  }

  function workerBase() { return String(lsGet(KEY_WORKER) || DEFAULT_WORKER || '').replace(/\/+$/, ''); }

  function authHeaders() {
    var h = { Accept: 'application/vnd.github+json' };
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  function apiGet(name) {
    return req(API + encodeURIComponent(name) + '.json?ref=' + BRANCH + '&t=' + Date.now(), {
      headers: authHeaders(),
    }).then(function (r) { return r ? r.json() : null; });
  }

  function putDoc(doc, sha) {
    var wb = workerBase();
    if (wb) {
      // 写入交给 Cloudflare Worker 中转：Token 在 Worker 环境变量里，不从浏览器发出
      return req(wb + '/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user: doc.user, doc: doc }),
      }).then(function (r) { return r.json(); });
    }
    if (!token) return Promise.reject(new Error('只读模式：要写入得先填 GitHub Token，或在账号面板填 Worker 地址'));
    var body = {
      message: 'save: ' + doc.user + ' · ' + new Date().toISOString(),
      content: b64(new TextEncoder().encode(JSON.stringify(doc, null, 2))),
      branch: BRANCH,
    };
    if (sha) body.sha = sha;
    return req(API + encodeURIComponent(doc.user) + '.json', {
      method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders()),
      body: JSON.stringify(body),
    }).then(function (r) { return r.json(); });
  }

  // —— 本地数据 ⇄ 文档 ——
  function collect() {
    var p = prefix(), data = {};
    for (var i = 0; i < w.localStorage.length; i++) {
      var k = raw.key.call(w.localStorage, i);
      if (k && k.indexOf(p) === 0) {
        data[k.slice(p.length)] = raw.get.call(w.localStorage, k);
      }
    }
    return data;
  }
  function apply(data) {
    var p = prefix();
    Object.keys(data || {}).forEach(function (k) {
      raw.set.call(w.localStorage, p + k, data[k]);
    });
  }

  // —— 自动推送：写入后 4 秒合并成一次 commit ——
  var pushTimer = null, pushing = false, lastPush = 0, listeners = [];
  function emit(state, extra) {
    listeners.forEach(function (f) { try { f(state, extra); } catch (e) {} });
  }
  function schedulePush() {
    if (!current || !(token || workerBase())) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(function () { api.push().catch(function () {}); }, 4000);
  }

  var api = {
    repo: REPO,
    get user() { return current; },
    get token() { return token; },
    get hasToken() { return !!token; },
    get hasWrite() { return !!(token || workerBase()); },
    get worker() { return workerBase(); },
    setWorker: function (u) {
      u = String(u || '').trim().replace(/\/+$/, '');
      if (u) lsSet(KEY_WORKER, u); else lsDel(KEY_WORKER);
      emit('worker');
      return u;
    },
    get ready() { return !!subtle(); },
    onChange: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
    },

    setToken: function (t) {
      token = (t || '').trim();
      if (token) lsSet(KEY_TOKEN, token); else lsDel(KEY_TOKEN);
      emit('token');
    },

    register: function (name, pass, t) {
      if (!subtle()) return Promise.reject(new Error('当前环境不支持加密，请用 https 打开'));
      if (!/^[\w\u4e00-\u9fa5.-]{2,16}$/.test(name || '')) return Promise.reject(new Error('账号名 2-16 位，中英文数字下划线'));
      if (!pass || pass.length < 6) return Promise.reject(new Error('密码至少 6 位'));
      if (t) api.setToken(t);
      if (!token && !workerBase()) return Promise.reject(new Error('注册要写入 GitHub：填 Token 或先配好 Worker 地址'));
      return pullDoc(name).then(function (ex) {
        if (ex) throw new Error('这个账号名已经被占了');
        var salt = rand(16);
        return hashPass(pass, salt, ITER).then(function (h) {
          var doc = {
            v: 1, user: name, salt: b64(salt), hash: h, iter: ITER,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), data: {},
          };
          return putDoc(doc).then(function (res) {
            meta = { salt: doc.salt, hash: doc.hash, iter: ITER };
            lsSet(KEY_META, JSON.stringify(meta));
            current = name; lsSet(KEY_SESSION, name);
            emit('login', name);
            return name;
          });
        });
      });
    },

    login: function (name, pass, t) {
      if (!subtle()) return Promise.reject(new Error('当前环境不支持加密，请用 https 打开'));
      if (t) api.setToken(t);
      return pullDoc(name).then(function (doc) {
        if (!doc) throw new Error('GitHub 上没有这个账号，先注册');
        return hashPass(pass, unb64(doc.salt), doc.iter || ITER).then(function (h) {
          if (h !== doc.hash) throw new Error('密码不对');
          meta = { salt: doc.salt, hash: doc.hash, iter: doc.iter || ITER };
          lsSet(KEY_META, JSON.stringify(meta));
          current = name; lsSet(KEY_SESSION, name);
          apply(doc.data);
          emit('login', name);
          return { user: name, keys: Object.keys(doc.data || {}).length };
        });
      });
    },

    logout: function () {
      current = null; lsDel(KEY_SESSION);
      emit('logout');
    },

    // 把本地这份推到 GitHub（一次 commit）
    push: function () {
      if (!current) return Promise.reject(new Error('先登录'));
      if (!token && !workerBase()) return Promise.reject(new Error('只读模式：要写入得先填 GitHub Token，或在账号面板填 Worker 地址'));
      if (pushing) return Promise.reject(new Error('上一次还没推完'));
      pushing = true;
      emit('push-start');
      return apiGet(current).then(function (cur) {
        var doc;
        if (cur && cur.content) {
          doc = JSON.parse(new TextDecoder().decode(unb64(cur.content.replace(/\n/g, ''))));
        } else {
          doc = {
            v: 1, user: current, salt: meta.salt, hash: meta.hash, iter: meta.iter || ITER,
            createdAt: new Date().toISOString(), data: {},
          };
        }
        doc.user = current;
        doc.data = collect();
        doc.updatedAt = new Date().toISOString();
        return putDoc(doc, cur && cur.sha).then(function (res) {
          lastPush = Date.now();
          var n = Object.keys(doc.data).length;
          emit('push-done', { keys: n, at: lastPush });
          return { keys: n, sha: res && res.content && res.content.sha };
        });
      }).finally(function () {
        pushing = false;
      });
    },

    // 从 GitHub 拉最新的，覆盖本地这个账号的存档
    pull: function () {
      if (!current) return Promise.reject(new Error('先登录'));
      return pullDoc(current).then(function (doc) {
        if (!doc) throw new Error('远端没有这个账号的文件');
        apply(doc.data);
        var n = Object.keys(doc.data || {}).length;
        emit('pull-done', { keys: n, at: doc.updatedAt });
        return { keys: n, at: doc.updatedAt };
      });
    },

    usage: function () {
      var p = prefix(), bytes = 0, keys = 0;
      for (var i = 0; i < w.localStorage.length; i++) {
        var k = raw.key.call(w.localStorage, i);
        if (k && k.indexOf(p) === 0) {
          bytes += (k.length + (raw.get.call(w.localStorage, k) || '').length);
          keys++;
        }
      }
      return { keys: keys, bytes: bytes };
    },

    lastPush: function () { return lastPush; },
  };

  // 打开任意页面时若已登录，自动从 GitHub 拉一次最新存档（同号同步）
  if (current) {
    setTimeout(function () {
      api.pull().catch(function () {});
    }, 0);
  }

  w.SCMC = w.SCMC || {};
  w.SCMC.account = api;
})(window);
