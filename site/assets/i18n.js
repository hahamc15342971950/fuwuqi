'use strict';
/* SCMC 多语言引擎（简体中文 / 繁體中文 / English / 日本語 / Русский / Français / Deutsch）
 * 用法：页面先引入 assets/i18n-data.js，再引入本文件。
 * 会自动翻译 DOM 文本、占位符/标题/aria 等属性以及 Canvas 文字，并注入右下角语言切换器。
 * 也可以主动调用：SCMC.i18n.t('待翻译文案 {0}', value) / SCMC.i18n.setLang('en') / SCMC.i18n.onChange(fn)
 */
(function (w, d) {
  var LANGS = [
    { id: 'zh-CN', label: '简体中文' },
    { id: 'zh-TW', label: '繁體中文' },
    { id: 'en', label: 'English' },
    { id: 'ja', label: '日本語' },
    { id: 'ru', label: 'Русский' },
    { id: 'fr', label: 'Français' },
    { id: 'de', label: 'Deutsch' }
  ];
  var VALID = LANGS.map(function (x) { return x.id; });
  var STORE_KEY = 'scmc.lang';
  var DATA = w.SCMC_I18N_DATA || {};
  var current = 'zh-CN';
  try {
    var qs = new URLSearchParams(w.location.search || '');
    var qlang = qs.get('lang');
    if (qlang && VALID.indexOf(qlang) >= 0) {
      current = qlang;
      w.localStorage.setItem(STORE_KEY, qlang);
    } else {
      var saved = w.localStorage.getItem(STORE_KEY);
      if (saved && VALID.indexOf(saved) >= 0) current = saved;
    }
  } catch (e) {}
  var listeners = [];
  var regexCache = {};
  var attrSrc = new WeakMap();
  var nodeSrc = new WeakMap();
  var observer = null;
  var applying = false;
  var applyTimer = null;

  function dict() { return current === 'zh-CN' ? null : (DATA[current] || {}); }

  function format(s, args) {
    if (!args || !args.length) return s;
    return String(s).replace(/\{(\d+)\}/g, function (m, i) {
      return i < args.length && args[i] !== undefined ? args[i] : m;
    });
  }

  function compilePattern(key) {
    if (regexCache[key]) return regexCache[key];
    var order = [];
    var src = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{(\d+)\\\}/g, function (m, i) {
      order.push(+i);
      return '([\\s\\S]*?)';
    });
    var re = new RegExp('^' + src + '$');
    var out = { re: re, order: order };
    regexCache[key] = out;
    return out;
  }

  // 查词典：命中返回翻译，否则返回 null
  function lookup(s) {
    var D = dict();
    if (!D) return s;
    if (Object.prototype.hasOwnProperty.call(D, s)) return D[s];
    var keys = D.__patterns;
    if (!keys) {
      keys = [];
      for (var k in D) if (k.indexOf('{') >= 0) keys.push(k);
      try { Object.defineProperty(D, '__patterns', { value: keys, enumerable: false }); } catch (e) {}
    }
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf('{') < 0) continue;
      var c = compilePattern(k);
      var m = c.re.exec(s);
      if (m) {
        var rep = D[k];
        return rep.replace(/\{(\d+)\}/g, function (all, idx) {
          var pos = c.order.indexOf(+idx);
          return pos >= 0 && m[pos + 1] !== undefined ? m[pos + 1] : all;
        });
      }
    }
    return null;
  }

  function t(s) {
    if (s == null) return s;
    var str = String(s);
    if (current === 'zh-CN') return format(str, Array.prototype.slice.call(arguments, 1));
    var hit = lookup(str);
    if (hit == null) hit = str;
    return format(hit, Array.prototype.slice.call(arguments, 1));
  }

  // 保留首尾空白地翻译一段文本
  function trText(s) {
    if (!s || current === 'zh-CN') return s;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    if (!m || !m[2]) return s;
    var hit = lookup(m[2]);
    return hit == null ? s : m[1] + hit + m[3];
  }

  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, CODE: 1, PRE: 1, TEXTAREA: 1 };
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'content', 'value'];

  function translateTextNode(node) {
    var parent = node.parentNode;
    if (!parent || (parent.nodeType === 1 && SKIP[parent.tagName])) return;
    var cur = node.nodeValue;
    if (!cur || !/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(cur)) return;
    if (current === 'zh-CN') {
      var src = nodeSrc.get(node);
      if (src != null && src !== cur) { node.nodeValue = src; nodeSrc.delete(node); }
      return;
    }
    var src = nodeSrc.get(node);
    if (src == null || node.__scmcLast !== cur) {
      src = cur;
      nodeSrc.set(node, src);
    }
    var out = trText(src);
    if (out !== cur) node.nodeValue = out;
    node.__scmcLast = out;
  }

  function translateAttrs(el) {
    if (!el || el.nodeType !== 1) return;
    if (el.tagName === 'META') {
      var name = (el.getAttribute('name') || el.getAttribute('property') || '').toLowerCase();
      if (name && !/^(description|og:title|og:description)$/.test(name)) return;
    }
    var map = attrSrc.get(el);
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (a === 'value' && !(el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type || ''))) continue;
      if (!el.hasAttribute(a)) continue;
      var cur = el.getAttribute(a);
      if (!cur || !/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(cur)) continue;
      if (!map) { map = {}; attrSrc.set(el, map); }
      if (current === 'zh-CN') {
        if (map[a] != null && map[a] !== cur) el.setAttribute(a, map[a]);
        continue;
      }
      if (map[a] == null) map[a] = cur;
      else if (el.__scmcAttrLast && el.__scmcAttrLast[a] !== cur && cur !== map[a] && !/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(cur)) {
        // 页面脚本用翻译后的值重设了属性，保持原值
      } else if (map[a] !== cur && el.__scmcAttrLast && el.__scmcAttrLast[a] === cur) {
        // 已经是译文
      } else {
        map[a] = cur;
      }
      var out = trText(map[a]);
      if (out !== cur) el.setAttribute(a, out);
      if (!el.__scmcAttrLast) el.__scmcAttrLast = {};
      el.__scmcAttrLast[a] = out;
    }
  }

  function walkRec(node) {
    if (!node) return;
    if (node.nodeType === 3) { translateTextNode(node); return; }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (node.nodeType === 1) {
      if (SKIP[node.tagName]) return;
      translateAttrs(node);
    }
    if (node.tagName === 'TITLE') {
      if (node.firstChild) translateTextNode(node.firstChild);
      return;
    }
    for (var c = node.firstChild; c; c = c.nextSibling) walkRec(c);
  }

  function apply() {
    applying = true;
    if (observer) observer.disconnect();
    try {
      walkRec(d.documentElement);
      if (d.title) {
        // 首页等由 <title> 文本节点处理；这里兜底没有 title 元素的情况
      }
      d.documentElement.lang = current;
    } catch (e) {}
    if (observer && d.body) observe();
    applying = false;
  }

  function scheduleApply() {
    if (applyTimer) return;
    applyTimer = setTimeout(function () {
      applyTimer = null;
      apply();
    }, 20);
  }

  function findAdded(node, cb) {
    if (!node) return;
    if (node.nodeType === 3) { nodeSrc.delete(node); cb(node); }
    else if (node.nodeType === 1) {
      var tw = d.createTreeWalker(node, NodeFilter.SHOW_TEXT, null, false);
      var x = tw.nextNode();
      while (x) { nodeSrc.delete(x); cb(x); x = tw.nextNode(); }
    }
  }

  function observe() {
    if (!observer || !d.body) return;
    observer.observe(d.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label', 'alt']
    });
  }

  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  function setLang(lang) {
    if (VALID.indexOf(lang) < 0) lang = 'zh-CN';
    if (lang === current) { apply(); return; }
    current = lang;
    try { w.localStorage.setItem(STORE_KEY, lang); } catch (e) {}
    var sel = d.getElementById('scmc-lang-select');
    if (sel) sel.value = lang;
    apply();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](lang); } catch (e) {}
    }
    try { w.dispatchEvent(new CustomEvent('scmc:langchange', { detail: { lang: lang } })); } catch (e) {}
  }

  function injectUI() {
    if (d.getElementById('scmc-lang-wrap')) return;
    var css = d.createElement('style');
    css.textContent =
      '#scmc-lang-wrap{position:fixed;right:14px;bottom:14px;z-index:9998;display:flex;align-items:center;gap:6px;' +
      'padding:5px 8px 5px 10px;border-radius:999px;background:rgba(10,14,24,.86);border:1px solid rgba(120,180,255,.28);' +
      'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 8px 26px rgba(0,0,0,.35);' +
      'font:12px/1.2 "LcdD",system-ui,-apple-system,"PingFang SC","Noto Sans SC",sans-serif;color:#cfd9f2}' +
      '#scmc-lang-wrap span{opacity:.7;font-size:11px}' +
      '#scmc-lang-select{appearance:none;background:transparent;border:0;color:#e8eefc;font:inherit;font-size:12px;' +
      'padding:2px 4px;cursor:pointer;outline:none;max-width:112px}' +
      '#scmc-lang-select option{background:#111827;color:#e8eefc}' +
      '@media(max-width:520px){#scmc-lang-wrap{right:10px;bottom:10px;padding:4px 6px 4px 8px}#scmc-lang-select{font-size:11px;max-width:96px}}';
    d.head.appendChild(css);
    var wrap = d.createElement('div');
    wrap.id = 'scmc-lang-wrap';
    wrap.innerHTML = '<span aria-hidden="true">🌐</span><select id="scmc-lang-select" aria-label="Language / 语言"></select>';
    d.body.appendChild(wrap);
    var sel = wrap.querySelector('select');
    for (var i = 0; i < LANGS.length; i++) {
      var opt = d.createElement('option');
      opt.value = LANGS[i].id;
      opt.textContent = LANGS[i].label;
      sel.appendChild(opt);
    }
    sel.value = current;
    sel.addEventListener('change', function () { setLang(sel.value); });
  }

  // Canvas 文字翻译
  function hookCanvas(proto) {
    if (!proto || proto.__scmcHooked) return;
    ['fillText', 'strokeText'].forEach(function (name) {
      var orig = proto[name];
      if (typeof orig !== 'function') return;
      proto[name] = function (text) {
        if (typeof text === 'string' && current !== 'zh-CN' && /[\u4e00-\u9fff]/.test(text)) {
          var hit = lookup(text);
          if (hit != null) {
            var args = Array.prototype.slice.call(arguments);
            args[0] = hit;
            return orig.apply(this, args);
          }
        }
        return orig.apply(this, arguments);
      };
    });
    proto.__scmcHooked = true;
  }

  function init() {
    if (w.CanvasRenderingContext2D) hookCanvas(w.CanvasRenderingContext2D.prototype);
    try { if (w.OffscreenCanvasRenderingContext2D) hookCanvas(w.OffscreenCanvasRenderingContext2D.prototype); } catch (e) {}
    if (typeof w.alert === 'function') {
      var _alert = w.alert;
      w.alert = function (msg) { return _alert.call(w, typeof msg === 'string' ? t(msg) : msg); };
    }
    if (typeof w.confirm === 'function') {
      var _confirm = w.confirm;
      w.confirm = function (msg) { return _confirm.call(w, typeof msg === 'string' ? t(msg) : msg); };
    }
    if (typeof w.prompt === 'function') {
      var _prompt = w.prompt;
      w.prompt = function (msg, val) { return _prompt.call(w, typeof msg === 'string' ? t(msg) : msg, val); };
    }
    injectUI();
    observer = new MutationObserver(function (mutations) {
      if (applying) return;
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'characterData') {
          nodeSrc.delete(m.target);
          m.target.__scmcLast = null;
        } else if (m.type === 'childList') {
          for (var a = 0; a < m.addedNodes.length; a++) findAdded(m.addedNodes[a], function () {});
        } else if (m.type === 'attributes') {
          var el = m.target;
          var map = attrSrc.get(el);
          if (map) delete map[m.attributeName];
          if (el.__scmcAttrLast) delete el.__scmcAttrLast[m.attributeName];
        }
      }
      scheduleApply();
    });
    apply();
    observe();
  }

  var api = {
    langs: LANGS,
    getLang: function () { return current; },
    setLang: setLang,
    t: t,
    lookup: lookup,
    apply: apply,
    onChange: onChange
  };
  w.SCMC = w.SCMC || {};
  w.SCMC.i18n = api;

  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', init);
  else init();
  // 页面 load 后再补一次，覆盖 defer 脚本生成的 DOM
  w.addEventListener('load', function () { apply(); });
})(window, document);