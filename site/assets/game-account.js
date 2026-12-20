'use strict';
/* SCMC 游戏页账号浮层：登录 / 注册 / 上传存档 / 下载存档
 * 依赖 ../assets/account.js（已提供 window.SCMC.account）。
 * 各游戏页只需引入本脚本，存档读写仍走 localStorage（已按账号命名空间隔离）。
 */
(function (w, d) {
  var A = w.SCMC && w.SCMC.account;
  if (!A) return;
  if (d.getElementById('gaChip')) return;

  var CSS = [
    '#gaChip{position:fixed;left:12px;top:12px;z-index:99999;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:999px;',
    'font:500 12px/1 "LcdD",-apple-system,"PingFang SC","Noto Sans SC",sans-serif;letter-spacing:.03em;cursor:pointer;user-select:none;',
    'color:#eef2ff;background:rgba(16,18,32,.72);border:1px solid rgba(255,255,255,.22);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);',
    'box-shadow:0 4px 16px rgba(0,0,0,.35);max-width:46vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#gaChip i{width:7px;height:7px;border-radius:50%;background:rgba(255,255,255,.4);flex:none}',
    '#gaChip i.on{background:#5dff8f;box-shadow:0 0 7px #5dff8f}',
    '#gaMask{position:fixed;inset:0;z-index:100000;background:rgba(4,6,14,.6);display:none;align-items:center;justify-content:center;padding:16px}',
    '#gaMask.open{display:flex}',
    '#gaPanel{width:min(360px,94vw);max-height:88vh;overflow:auto;box-sizing:border-box;border-radius:16px;padding:18px 18px 16px;',
    'background:#12162a;color:#e9edff;border:1px solid rgba(140,160,255,.35);box-shadow:0 18px 60px rgba(0,0,0,.55);',
    'font:14px/1.5 "LcdD",-apple-system,"PingFang SC","Noto Sans SC",sans-serif}',
    '#gaPanel h3{margin:0 0 4px;font-size:16px;font-weight:700;letter-spacing:.02em;color:#fff}',
    '#gaPanel p.ga-sub{margin:0 0 12px;font-size:12px;color:#9aa4c8}',
    '#gaPanel label{display:block;font-size:12px;color:#9aa4c8;margin:10px 0 4px}',
    '#gaPanel input{width:100%;box-sizing:border-box;padding:9px 11px;border-radius:9px;border:1px solid rgba(140,160,255,.3);',
    'background:#0b0f1e;color:#fff;font-size:14px;outline:none}',
    '#gaPanel input:focus{border-color:#7c9bff}',
    '.ga-row{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}',
    '.ga-btn{flex:1;min-width:88px;padding:9px 10px;border-radius:9px;border:0;cursor:pointer;font-size:13px;font-weight:600;',
    'background:linear-gradient(135deg,#5b7cff,#8a5bff);color:#fff}',
    '.ga-btn.ghost{background:rgba(255,255,255,.08);color:#dfe5ff;border:1px solid rgba(255,255,255,.18)}',
    '.ga-btn:disabled{opacity:.5;cursor:default}',
    '#gaMsg{margin-top:10px;min-height:18px;font-size:12px;color:#9aa4c8;word-break:break-all}',
    '#gaMsg.ok{color:#62e58a}#gaMsg.err{color:#ff8a8a}',
    '#gaWho{margin-top:4px;font-size:13px;color:#cfd6ff}',
    '#gaClose{float:right;border:0;background:none;color:#9aa4c8;font-size:18px;line-height:1;cursor:pointer;padding:2px 4px}',
    '#gaLink{display:block;margin-top:12px;font-size:12px;color:#8ea2ff;text-decoration:none;text-align:center}',
    '#gaToast{position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:100001;padding:8px 16px;border-radius:999px;',
    'background:rgba(16,18,32,.92);color:#eef2ff;border:1px solid rgba(140,160,255,.4);font:13px "LcdD",-apple-system,"PingFang SC",sans-serif;',
    'opacity:0;transition:opacity .25s;pointer-events:none}',
    '#gaToast.show{opacity:1}',
  ].join('');

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  function build() {
    var st = d.createElement('style'); st.id = 'gaStyle'; st.textContent = CSS; d.head.appendChild(st);

    var chip = d.createElement('div');
    chip.id = 'gaChip'; chip.title = 'SCMC 账号 · 存档同步';
    chip.innerHTML = '<i id="gaDot"></i><span id="gaLabel">账号</span>';
    d.body.appendChild(chip);

    var mask = d.createElement('div'); mask.id = 'gaMask';
    mask.innerHTML = [
      '<div id="gaPanel" role="dialog" aria-modal="true">',
      '<button id="gaClose" aria-label="关闭">×</button>',
      '<h3>SCMC 账号 · 存档同步</h3>',
      '<p class="ga-sub">登录后存档存到 GitHub 的 scmc-data 仓库，换设备输入同一账号即可下载。</p>',
      '<div id="gaLoginBox">',
      '<label for="gaName">账号名</label><input id="gaName" autocomplete="username" spellcheck="false" placeholder="2-16 位，中英文数字下划线">',
      '<label for="gaPass">密码</label><input id="gaPass" type="password" autocomplete="current-password" placeholder="至少 6 位">',
      '<div class="ga-row">',
      '<button class="ga-btn" id="gaLogin">登录并同步</button>',
      '<button class="ga-btn ghost" id="gaReg">注册新账号</button>',
      '</div>',
      '</div>',
      '<div id="gaAuthBox" style="display:none">',
      '<div id="gaWho"></div>',
      '<div class="ga-row">',
      '<button class="ga-btn" id="gaPull">下载最新存档</button>',
      '<button class="ga-btn ghost" id="gaPush">上传当前存档</button>',
      '</div>',
      '<div class="ga-row">',
      '<button class="ga-btn ghost" id="gaOut">退出账号</button>',
      '</div>',
      '</div>',
      '<div id="gaMsg"></div>',
      '<a id="gaLink" href="../#account">打开主站账号面板（Token / 详情）→</a>',
      '</div>',
    ].join('');
    d.body.appendChild(mask);

    var toast = d.createElement('div'); toast.id = 'gaToast'; d.body.appendChild(toast);

    return { chip: chip, mask: mask, toast: toast };
  }

  var el = build();
  var msgEl = d.getElementById('gaMsg');
  var toastTimer = null;

  function say(t, kind) {
    msgEl.textContent = t || '';
    msgEl.className = kind || '';
  }
  function toast(t) {
    el.toast.textContent = t;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove('show'); }, 2200);
  }

  function render() {
    var u = A.user;
    d.getElementById('gaLabel').textContent = u ? (u + ' · 已同步') : '登录 / 存档';
    d.getElementById('gaDot').className = u ? 'on' : '';
    d.getElementById('gaLoginBox').style.display = u ? 'none' : '';
    d.getElementById('gaAuthBox').style.display = u ? '' : 'none';
    if (u) {
      var us = A.usage ? A.usage() : { keys: 0, bytes: 0 };
      d.getElementById('gaWho').textContent = '已登录：' + u + '　存档 ' + us.keys + ' 项 · ' + us.bytes + ' 字节' +
        (A.hasWrite ? '　（可上传）' : '　（只读，主站配 Worker 后可写）');
    }
  }

  function busy(on) {
    ['gaLogin', 'gaReg', 'gaPull', 'gaPush', 'gaOut'].forEach(function (id) {
      var b = d.getElementById(id); if (b) b.disabled = !!on;
    });
  }

  function open() { el.mask.classList.add('open'); say(''); render(); }
  function close() { el.mask.classList.remove('open'); }

  el.chip.addEventListener('click', open);
  d.getElementById('gaClose').addEventListener('click', close);
  el.mask.addEventListener('click', function (e) { if (e.target === el.mask) close(); });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  function creds() {
    var n = d.getElementById('gaName').value.trim();
    var p = d.getElementById('gaPass').value;
    if (!n) { say('先填账号名', 'err'); return null; }
    if (!p) { say('先填密码', 'err'); return null; }
    return { name: n, pass: p };
  }

  d.getElementById('gaLogin').addEventListener('click', function () {
    var c = creds(); if (!c) return;
    busy(true); say('正在登录并下载存档…');
    A.login(c.name, c.pass).then(function (r) {
      say('登录成功 · 已下载 ' + r.keys + ' 项存档', 'ok'); toast('存档已同步：' + c.name);
      d.getElementById('gaPass').value = '';
    }).catch(function (e) { say(e.message || String(e), 'err'); }).finally(function () { busy(false); render(); });
  });

  d.getElementById('gaReg').addEventListener('click', function () {
    var c = creds(); if (!c) return;
    busy(true); say('正在注册…（需要主站填过有写权限的 Token）');
    A.register(c.name, c.pass).then(function () {
      say('注册成功，已登录', 'ok'); toast('账号已创建：' + c.name);
      d.getElementById('gaPass').value = '';
    }).catch(function (e) { say(e.message || String(e), 'err'); }).finally(function () { busy(false); render(); });
  });

  d.getElementById('gaPull').addEventListener('click', function () {
    busy(true); say('正在下载…');
    A.pull().then(function (r) {
      say('已下载 ' + r.keys + ' 项存档', 'ok'); toast('已下载最新存档');
    }).catch(function (e) { say(e.message || String(e), 'err'); }).finally(function () { busy(false); render(); });
  });

  d.getElementById('gaPush').addEventListener('click', function () {
    busy(true); say('正在上传…');
    A.push().then(function (r) {
      say('已上传 ' + r.keys + ' 项存档（commit ' + String(r.sha || '').slice(0, 7) + '）', 'ok'); toast('存档已上传');
    }).catch(function (e) { say(e.message || String(e), 'err'); }).finally(function () { busy(false); render(); });
  });

  d.getElementById('gaOut').addEventListener('click', function () {
    A.logout(); say('已退出，当前是本机未登录状态'); render();
  });

  A.onChange(function (ev, extra) {
    if (ev === 'pull-done' && extra && extra.keys != null) { toast('已从账号下载 ' + extra.keys + ' 项存档'); }
    if (ev === 'push-done' && extra && extra.keys != null) { toast('存档已上传 · ' + extra.keys + ' 项'); }
    render();
  });

  render();
})(window, document);