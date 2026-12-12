'use strict';
/* SCMC 账号与存档
 * 1) 注册 / 登录（PBKDF2-SHA256 派生，密码不落盘）
 * 2) 登录后改写 localStorage：所有键自动落到该账号的命名空间，各小游戏互不串档
 * 3) 存档码：把当前账号的存档加密导出成一段文本，换设备登录后粘回去即可"同号同步"
 * 依赖 WebCrypto（https 或 localhost 下可用）
 */
(function (w) {
  var KEY_USERS = 'scmc.acct.users';
  var KEY_SESSION = 'scmc.acct.session';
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

  function users() {
    try { return JSON.parse(lsGet(KEY_USERS) || '{}'); } catch (e) { return {}; }
  }
  function saveUsers(u) { lsSet(KEY_USERS, JSON.stringify(u)); }

  function prefix() { return current ? DATA + current + '.' : ''; }
  function mapKey(k) {
    if (typeof k !== 'string') return k;
    if (k.indexOf('scmc.acct.') === 0) return k;
    return prefix() + k;
  }

  // —— 命名空间：登录后整站共用一套按账号隔离的存储 ——
  Storage.prototype.getItem = function (k) {
    return raw.get.call(this, this === w.localStorage ? mapKey(k) : k);
  };
  Storage.prototype.setItem = function (k, v) {
    if (this === w.localStorage) return raw.set.call(this, mapKey(k), v);
    return raw.set.call(this, k, v);
  };
  Storage.prototype.removeItem = function (k) {
    return raw.del.call(this, this === w.localStorage ? mapKey(k) : k);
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
  };

  // —— 密码学 ——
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
  function derive(pass, salt, iter, usage) {
    var enc = new TextEncoder();
    return subtle().importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits', 'deriveKey'])
      .then(function (base) {
        return subtle().deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, usage || ['encrypt', 'decrypt']);
      });
  }
  function hashPass(pass, salt, iter) {
    var enc = new TextEncoder();
    return subtle().importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits'])
      .then(function (base) {
        return subtle().deriveBits({ name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' }, base, 256);
      })
      .then(hex);
  }

  // —— 对外接口 ——
  var listeners = [];
  function emit() { listeners.forEach(function (f) { try { f(current); } catch (e) {} }); }

  function checkName(name) {
    if (!name || name.length < 2 || name.length > 16) throw new Error('账号名 2-16 位');
    if (!/^[\w\u4e00-\u9fa5.-]+$/.test(name)) throw new Error('账号名只能用中英文、数字、下划线');
    return name;
  }
  function checkPass(p) {
    if (!p || p.length < 6) throw new Error('密码至少 6 位');
    return p;
  }

  var api = {
    get user() { return current; },
    get ready() { return !!subtle(); },
    onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; },
    list: function () { return Object.keys(users()); },

    register: function (name, pass) {
      try {
        if (!subtle()) return Promise.reject(new Error('当前环境不支持加密，请用 https 或 localhost 打开'));
        checkName(name); checkPass(pass);
        var all = users();
        if (all[name]) return Promise.reject(new Error('这个账号已经有人用了'));
        var salt = rand(16);
        return hashPass(pass, salt, ITER).then(function (h) {
          all[name] = { salt: b64(salt), hash: h, iter: ITER, at: Date.now() };
          saveUsers(all);
          current = name;
          lsSet(KEY_SESSION, name);
          emit();
          return name;
        });
      } catch (e) { return Promise.reject(e); }
    },

    login: function (name, pass) {
      if (!subtle()) return Promise.reject(new Error('当前环境不支持加密，请用 https 或 localhost 打开'));
      var all = users(), u = all[name];
      if (!u) return Promise.reject(new Error('没有这个账号'));
      return hashPass(pass, unb64(u.salt), u.iter || ITER).then(function (h) {
        if (h !== u.hash) throw new Error('密码不对');
        current = name;
        lsSet(KEY_SESSION, name);
        emit();
        return name;
      });
    },

    logout: function () {
      current = null;
      lsDel(KEY_SESSION);
      emit();
    },

    // 把当前账号的存档加密成一段可以抄走的文本（盐和迭代次数一起带上，别的设备才能解开）
    exportCode: function (pass) {
      if (!current) return Promise.reject(new Error('先登录'));
      try { checkPass(pass); } catch (e) { return Promise.reject(e); }
      var salt = rand(16), iv = rand(12), iter = ITER;
      var p = prefix(), data = {};
      for (var i = 0; i < w.localStorage.length; i++) {
        var k = raw.key.call(w.localStorage, i);
        if (k && k.indexOf(p) === 0) data[k.slice(p.length)] = raw.get.call(w.localStorage, k);
      }
      var payload = JSON.stringify({ v: 1, user: current, at: Date.now(), data: data });
      return derive(pass, salt, iter, ['encrypt']).then(function (key) {
        return subtle().encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(payload));
      }).then(function (ct) {
        var head = new Uint8Array(5);
        head[0] = 1;
        head[1] = (iter >>> 24) & 255; head[2] = (iter >>> 16) & 255;
        head[3] = (iter >>> 8) & 255; head[4] = iter & 255;
        var out = new Uint8Array(5 + 16 + 12 + ct.byteLength);
        out.set(head, 0); out.set(salt, 5); out.set(iv, 21); out.set(new Uint8Array(ct), 33);
        return 'SCMC1.' + b64(out);
      });
    },

    // 在另一台设备上：登录同一个账号，粘上存档码 + 输密码，存档就接回来了
    importCode: function (pass, code) {
      if (!current) return Promise.reject(new Error('先登录要用这份存档的账号'));
      if (!code || code.indexOf('SCMC1.') !== 0) return Promise.reject(new Error('存档码格式不对'));
      var buf;
      try { buf = unb64(code.slice(6).trim()); } catch (e) { return Promise.reject(new Error('存档码读不出来，可能复制少了')); }
      if (buf.length < 40) return Promise.reject(new Error('存档码不完整'));
      var iter = (buf[1] << 24) | (buf[2] << 16) | (buf[3] << 8) | buf[4];
      var salt = buf.slice(5, 21), iv = buf.slice(21, 33), ct = buf.slice(33);
      return derive(pass, salt, iter, ['decrypt']).then(function (key) {
        return subtle().decrypt({ name: 'AES-GCM', iv: iv }, key, ct);
      }).catch(function () {
        throw new Error('密码不对，或者存档码被改动过');
      }).then(function (pt) {
        var obj = JSON.parse(new TextDecoder().decode(pt));
        if (obj.user !== current) throw new Error('这份存档属于「' + obj.user + '」，先登录那个账号再导入');
        var p = prefix(), n = 0;
        Object.keys(obj.data || {}).forEach(function (k) {
          raw.set.call(w.localStorage, p + k, obj.data[k]);
          n++;
        });
        return n;
      });
    },

    // 当前账号占用了多少存档空间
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
  };

  w.SCMC = w.SCMC || {};
  w.SCMC.account = api;
})(window);
