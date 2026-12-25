'use strict';
/* SCMC 开屏公告：公告内容从 Cloudflare Worker 的 GET /announce 读取（Worker 再去读 scmc-data 仓库的 announce.json），
 * 打开页面拉一次，之后每 60 秒拉一次；内容变了自动更新/重新弹出，active=false 则不显示。
 * Worker 地址取 localStorage 的 scmc.acct.worker（主站账号面板里可改），默认用线上的 scmc-data Worker。
 * 要改公告内容：改 scmc-data 仓库根目录的 announce.json，不用改这个文件。 */
(function (w, d) {
  // 暂时隐藏开屏公告：改回 true 即可恢复
  var ENABLED = false;
  if (!ENABLED) return;
  var DEFAULT_WORKER = 'https://scmc-data.83166954.workers.dev';
  var POLL_MS = 60 * 1000;
  // Worker 拉不到时的兜底（内容与线上 announce.json 一致）
  var FALLBACK = {
    active: true,
    title: '开屏公告',
    lead: '礼物兑换码',
    code: 'U/R2JE-WN8G-BB2Z-8YX3',
    tip: '点击兑换码即可复制',
    button: '知道了'
  };

  function workerBase() {
    var v = '';
    try { v = w.localStorage.getItem('scmc.acct.worker') || ''; } catch (e) {}
    return String(v || DEFAULT_WORKER).replace(/\/+$/, '');
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var CSS = [
    '#anmMask{position:fixed;inset:0;z-index:999999;display:flex;align-items:center;justify-content:center;padding:20px;',
    'background:rgba(4,6,14,.78);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);',
    'font-family:"LcdD",-apple-system,"PingFang SC","Noto Sans SC",sans-serif;animation:anmIn .25s ease both}',
    '@keyframes anmIn{from{opacity:0}to{opacity:1}}',
    '#anmBox{width:min(420px,92vw);box-sizing:border-box;padding:26px 22px 20px;border-radius:20px;text-align:center;',
    'color:#eef2ff;background:linear-gradient(160deg,#151a33,#0d1024);border:1px solid rgba(140,160,255,.38);',
    'box-shadow:0 24px 80px rgba(0,0,0,.6);animation:anmUp .3s ease both}',
    '@keyframes anmUp{from{transform:translateY(18px);opacity:0}to{transform:none;opacity:1}}',
    '#anmBox .anm-kicker{display:inline-block;font-size:11px;letter-spacing:.28em;color:#8ea2ff;margin-bottom:6px}',
    '#anmBox h3{margin:0 0 14px;font-size:20px;font-weight:800;letter-spacing:.06em;color:#fff}',
    '#anmBox .anm-lead{font-size:13px;color:#9aa4c8;margin:0 0 10px}',
    '#anmCode{display:block;width:100%;box-sizing:border-box;padding:14px 10px;border-radius:12px;border:1px dashed rgba(140,160,255,.55);',
    'background:#0b0f1e;color:#c9d4ff;font:700 18px/1.3 "LcdD",ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;',
    'word-break:break-all;cursor:pointer;user-select:all}',
    '#anmCode:active{transform:scale(.99)}',
    '#anmTip{font-size:12px;color:#7c86a8;margin:8px 0 16px;min-height:16px}',
    '#anmTip.ok{color:#62e58a}',
    '#anmOk{width:100%;padding:11px 0;border:0;border-radius:11px;cursor:pointer;font-size:14px;font-weight:700;',
    'color:#fff;background:linear-gradient(135deg,#5b7cff,#8a5bff);letter-spacing:.1em}',
  ].join('');

  var cssInjected = false, cur = null, curSig = '';
  function injectCss() {
    if (cssInjected || d.getElementById('anmStyle')) return;
    var st = d.createElement('style'); st.id = 'anmStyle'; st.textContent = CSS; d.head.appendChild(st);
    cssInjected = true;
  }

  function seenKey(code) { return 'scmc.announce.seen.' + code; }
  function isSeen(code) { try { return !!w.sessionStorage.getItem(seenKey(code)); } catch (e) { return false; } }
  function markSeen(code) { try { w.sessionStorage.setItem(seenKey(code), '1'); } catch (e) {} }

  function removeMask() {
    var m = d.getElementById('anmMask');
    if (m) m.remove();
    d.removeEventListener('keydown', onKey);
  }

  function onKey(e) { if (e.key === 'Escape' || e.key === 'Enter') dismiss(); }
  function dismiss() {
    if (cur && cur.code) markSeen(cur.code);
    removeMask();
  }

  function show(a) {
    injectCss();
    var mask = d.getElementById('anmMask');
    if (!mask) {
      mask = d.createElement('div'); mask.id = 'anmMask';
      mask.setAttribute('role', 'dialog'); mask.setAttribute('aria-modal', 'true');
      mask.innerHTML =
        '<div id="anmBox">' +
          '<span class="anm-kicker">SCMC · NOTICE</span>' +
          '<h3 id="anmTitle"></h3>' +
          '<p class="anm-lead" id="anmLead"></p>' +
          '<code id="anmCode" title="点击复制"></code>' +
          '<div id="anmTip"></div>' +
          '<button type="button" id="anmOk"></button>' +
        '</div>';
      d.body.appendChild(mask);
      mask.addEventListener('click', function (e) { if (e.target === mask) dismiss(); });
      d.getElementById('anmOk').addEventListener('click', dismiss);
      d.getElementById('anmCode').addEventListener('click', function () {
        var code = (cur && cur.code) || '';
        if (!code) return;
        var tip = d.getElementById('anmTip');
        function copied() { if (!tip) return; tip.textContent = '已复制 ✓'; tip.className = 'ok'; setTimeout(function () { if (tip) { tip.textContent = (cur && cur.tip) || ''; tip.className = ''; } }, 1600); }
        function fallback() {
          try {
            var ta = d.createElement('textarea'); ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
            d.body.appendChild(ta); ta.select(); d.execCommand('copy'); ta.remove(); copied();
          } catch (err) { if (tip) tip.textContent = '请手动复制：' + code; }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(copied, fallback);
        else fallback();
      });
      d.addEventListener('keydown', onKey);
    }
    d.getElementById('anmTitle').textContent = a.title || '开屏公告';
    d.getElementById('anmLead').textContent = a.lead || '';
    d.getElementById('anmCode').textContent = a.code || '';
    d.getElementById('anmTip').textContent = a.tip || '';
    d.getElementById('anmTip').className = '';
    d.getElementById('anmOk').textContent = a.button || '知道了';
  }

  function sigOf(a) {
    return JSON.stringify([a.active !== false, a.title || '', a.lead || '', a.code || '', a.tip || '', a.button || '']);
  }

  function apply(a) {
    if (!a || typeof a !== 'object') return;
    var sig = sigOf(a);
    var changed = sig !== curSig;
    cur = a; curSig = sig;
    if (a.active === false || !a.code) { removeMask(); return; }
    if (!changed && d.getElementById('anmMask')) return;   // 没变且已经弹着，不重绘
    if (isSeen(a.code)) return;                            // 这个码在这次会话里已关掉，不再弹
    show(a);
  }

  var inFlight = false;
  function poll() {
    if (inFlight || typeof w.fetch !== 'function') return;
    inFlight = true;
    var url = workerBase() + '/announce?t=' + Date.now();
    w.fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || j.ok === false) throw new Error((j && j.error) || 'bad announce');
      apply(j);
    }).catch(function () {
      if (!cur) apply(FALLBACK);     // 第一次拉不到就用兜底内容，之后继续每 60 秒重试
    }).finally(function () { inFlight = false; });
  }

  function start() { poll(); setInterval(poll, POLL_MS); }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);