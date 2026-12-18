'use strict';
/* SCMC 开屏公告：每次打开站点（新会话）先弹一次公告，可点击复制兑换码
 * 修改公告内容只需改下面的 ANNOUNCEMENT 里的字段。 */
(function (w, d) {
  var ANNOUNCEMENT = {
    title: '开屏公告',
    lead: '礼物兑换码',
    code: 'U/R2JE-WN8G-BB2Z-8YX3',
    tip: '点击兑换码即可复制',
    button: '知道了'
  };
  if (!ANNOUNCEMENT.code) return;
  if (d.getElementById('anmMask')) return;

  // 同一标签页只弹一次；关掉标签页重开再弹
  var SEEN = 'scmc.announce.seen.' + ANNOUNCEMENT.code;
  try { if (w.sessionStorage && w.sessionStorage.getItem(SEEN)) return; } catch (e) {}

  var CSS = [
    '#anmMask{position:fixed;inset:0;z-index:999999;display:flex;align-items:center;justify-content:center;padding:20px;',
    'background:rgba(4,6,14,.78);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);',
    'font-family:-apple-system,"PingFang SC","Noto Sans SC",sans-serif;animation:anmIn .25s ease both}',
    '@keyframes anmIn{from{opacity:0}to{opacity:1}}',
    '#anmBox{width:min(420px,92vw);box-sizing:border-box;padding:26px 22px 20px;border-radius:20px;text-align:center;',
    'color:#eef2ff;background:linear-gradient(160deg,#151a33,#0d1024);border:1px solid rgba(140,160,255,.38);',
    'box-shadow:0 24px 80px rgba(0,0,0,.6);animation:anmUp .3s ease both}',
    '@keyframes anmUp{from{transform:translateY(18px);opacity:0}to{transform:none;opacity:1}}',
    '#anmBox .anm-kicker{display:inline-block;font-size:11px;letter-spacing:.28em;color:#8ea2ff;margin-bottom:6px}',
    '#anmBox h3{margin:0 0 14px;font-size:20px;font-weight:800;letter-spacing:.06em;color:#fff}',
    '#anmBox .anm-lead{font-size:13px;color:#9aa4c8;margin:0 0 10px}',
    '#anmCode{display:block;width:100%;box-sizing:border-box;padding:14px 10px;border-radius:12px;border:1px dashed rgba(140,160,255,.55);',
    'background:#0b0f1e;color:#c9d4ff;font:700 18px/1.3 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.04em;',
    'word-break:break-all;cursor:pointer;user-select:all}',
    '#anmCode:active{transform:scale(.99)}',
    '#anmTip{font-size:12px;color:#7c86a8;margin:8px 0 16px;min-height:16px}',
    '#anmTip.ok{color:#62e58a}',
    '#anmOk{width:100%;padding:11px 0;border:0;border-radius:11px;cursor:pointer;font-size:14px;font-weight:700;',
    'color:#fff;background:linear-gradient(135deg,#5b7cff,#8a5bff);letter-spacing:.1em}',
  ].join('');

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  var st = d.createElement('style'); st.id = 'anmStyle'; st.textContent = CSS; d.head.appendChild(st);

  var mask = d.createElement('div'); mask.id = 'anmMask'; mask.setAttribute('role', 'dialog'); mask.setAttribute('aria-modal', 'true');
  mask.innerHTML =
    '<div id="anmBox">' +
      '<span class="anm-kicker">SCMC · NOTICE</span>' +
      '<h3>' + esc(ANNOUNCEMENT.title) + '</h3>' +
      '<p class="anm-lead">' + esc(ANNOUNCEMENT.lead) + '</p>' +
      '<code id="anmCode" title="点击复制">' + esc(ANNOUNCEMENT.code) + '</code>' +
      '<div id="anmTip">' + esc(ANNOUNCEMENT.tip) + '</div>' +
      '<button type="button" id="anmOk">' + esc(ANNOUNCEMENT.button) + '</button>' +
    '</div>';
  d.body.appendChild(mask);

  var tip = d.getElementById('anmTip');
  function done() {
    try { w.sessionStorage.setItem(SEEN, '1'); } catch (e) {}
    mask.remove();
    d.removeEventListener('keydown', onKey);
  }
  function onKey(e) { if (e.key === 'Escape' || e.key === 'Enter') done(); }
  d.addEventListener('keydown', onKey);
  d.getElementById('anmOk').addEventListener('click', done);
  mask.addEventListener('click', function (e) { if (e.target === mask) done(); });

  function copied() { tip.textContent = '已复制 ✓'; tip.className = 'ok'; setTimeout(function () { tip.textContent = ANNOUNCEMENT.tip; tip.className = ''; }, 1600); }
  d.getElementById('anmCode').addEventListener('click', function () {
    var code = ANNOUNCEMENT.code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(copied, function () { fallbackCopy(code); });
    } else fallbackCopy(code);
  });
  function fallbackCopy(code) {
    try {
      var ta = d.createElement('textarea'); ta.value = code; ta.style.position = 'fixed'; ta.style.opacity = '0';
      d.body.appendChild(ta); ta.select(); d.execCommand('copy'); ta.remove(); copied();
    } catch (e) { tip.textContent = '请手动复制：' + code; }
  }
})(window, document);