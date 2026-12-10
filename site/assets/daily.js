'use strict';
// 每日换肤 + 每日彩蛋
// 换肤时刻是访客本地时间的每天 05:00。

const DAY_START_HOUR = 5;      // 访客本地时间 05:00 换肤
const DAY_START_MS = DAY_START_HOUR * 3600 * 1000;
const DAY_MS = 86400000;

// 把「本地 05:00 之后」的那一天折算成连续日序号
function dayIndex(now) {
  const t = new Date((now === undefined ? Date.now() : now) - DAY_START_MS);
  // 用本地年月日构造，避免跨时区/夏令时把边界算错
  return Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY_MS);
}

// 距离下一个本地 05:00 还有多少毫秒
function msToNextSwitch(now) {
  const base = now === undefined ? Date.now() : now;
  const t = new Date(base);
  const next = new Date(t.getFullYear(), t.getMonth(), t.getDate(), DAY_START_HOUR, 0, 0, 0);
  if (next.getTime() <= base) next.setDate(next.getDate() + 1);
  return next.getTime() - base;
}

const THEMES = [
  {
    name: '深空蓝',
    bg: '#07080d', panel: 'rgba(18,22,34,.82)',
    line: 'rgba(120,180,255,.16)', txt: '#e8eefc', dim: '#8b97b5',
    blue: '#4d9dff', purple: '#8b5cf6',
    glow1: 'rgba(77,157,255,.16)', glow2: 'rgba(139,92,246,.14)',
    grid: 'rgba(120,180,255,.045)', hover: 'rgba(120,180,255,.45)',
  },
  {
    name: '紫罗兰',
    bg: '#0b0713', panel: 'rgba(26,18,38,.84)',
    line: 'rgba(196,140,255,.18)', txt: '#f0e9ff', dim: '#a193bd',
    blue: '#a97bff', purple: '#ff7ad9',
    glow1: 'rgba(169,123,255,.18)', glow2: 'rgba(255,122,217,.14)',
    grid: 'rgba(196,140,255,.05)', hover: 'rgba(196,140,255,.5)',
  },
  {
    name: '松林绿',
    bg: '#050c0a', panel: 'rgba(14,28,24,.84)',
    line: 'rgba(110,230,180,.17)', txt: '#e6fff6', dim: '#84a99c',
    blue: '#3fd9a4', purple: '#5fb8ff',
    glow1: 'rgba(63,217,164,.16)', glow2: 'rgba(95,184,255,.12)',
    grid: 'rgba(110,230,180,.045)', hover: 'rgba(110,230,180,.48)',
  },
  {
    name: '琥珀夜',
    bg: '#0d0904', panel: 'rgba(34,24,12,.85)',
    line: 'rgba(255,190,90,.18)', txt: '#fff5e4', dim: '#b39b7c',
    blue: '#ffb545', purple: '#ff7a59',
    glow1: 'rgba(255,181,69,.18)', glow2: 'rgba(255,122,89,.14)',
    grid: 'rgba(255,190,90,.05)', hover: 'rgba(255,190,90,.5)',
  },
  {
    name: '玫瑰灰',
    bg: '#0c0609', panel: 'rgba(34,18,26,.85)',
    line: 'rgba(255,140,175,.18)', txt: '#ffeef4', dim: '#b3899a',
    blue: '#ff77a6', purple: '#b98cff',
    glow1: 'rgba(255,119,166,.17)', glow2: 'rgba(185,140,255,.13)',
    grid: 'rgba(255,140,175,.05)', hover: 'rgba(255,140,175,.5)',
  },
  {
    name: '墨黑',
    bg: '#08080a', panel: 'rgba(24,24,28,.86)',
    line: 'rgba(200,200,210,.15)', txt: '#f2f2f4', dim: '#8f8f96',
    blue: '#c9c9d2', purple: '#8a8a95',
    glow1: 'rgba(255,255,255,.07)', glow2: 'rgba(160,160,175,.06)',
    grid: 'rgba(200,200,210,.04)', hover: 'rgba(200,200,210,.4)',
  },
  {
    name: '极光',
    bg: '#04090f', panel: 'rgba(12,26,36,.85)',
    line: 'rgba(90,240,255,.18)', txt: '#e8fbff', dim: '#82a8b8',
    blue: '#3ef0e0', purple: '#6f8cff',
    glow1: 'rgba(62,240,224,.17)', glow2: 'rgba(111,140,255,.14)',
    grid: 'rgba(90,240,255,.05)', hover: 'rgba(90,240,255,.5)',
  },
  {
    name: '海盐',
    bg: '#060a10', panel: 'rgba(16,24,34,.86)',
    line: 'rgba(150,185,215,.17)', txt: '#eef4fb', dim: '#8d9db0',
    blue: '#86b7e8', purple: '#9aa7d6',
    glow1: 'rgba(134,183,232,.14)', glow2: 'rgba(154,167,214,.11)',
    grid: 'rgba(150,185,215,.045)', hover: 'rgba(150,185,215,.45)',
  },
  {
    name: '赤铜',
    bg: '#0d0705', panel: 'rgba(36,20,14,.86)',
    line: 'rgba(230,140,100,.18)', txt: '#fff0e8', dim: '#b3927f',
    blue: '#e8804f', purple: '#d94f6a',
    glow1: 'rgba(232,128,79,.18)', glow2: 'rgba(217,79,106,.13)',
    grid: 'rgba(230,140,100,.05)', hover: 'rgba(230,140,100,.5)',
  },
];

// —— 彩蛋 ——
// 每天固定一个，10 个循环；全部发现后从头再来
const EGGS = [
  {
    id: 'scmc', name: '开场白', hint: '在键盘上敲出这个站的名字',
    keys: 'scmc',
    run: (u) => { u.cardRise(); u.burst(26); u.say('SCMC · 欢迎回来'); },
  },
  {
    id: 'sable', name: '物理引擎', hint: '敲一个载具模组的名字',
    keys: 'sable',
    run: (u) => { u.shake(); u.rain(18); u.say('Sable 上线，世界开始有重量'); },
  },
  {
    id: 'konami', name: '老派玩家', hint: '上上下下左右左右……后面的你自己想',
    konami: true,
    run: (u) => { u.invert(); u.say('↑↑↓↓←→←→BA · 1986 年的秘技'); },
  },
  {
    id: 'fei', name: '起飞', hint: '那个会飞的小游戏叫两个字',
    keys: 'fei',
    run: (u) => { u.fly(22); u.say('中国人能飞，方块也想试试'); },
  },
  {
    id: 'qwop', name: '迈腿', hint: '四个键位的那个游戏名',
    keys: 'qwop',
    run: (u) => { u.walk(); u.say('Q W O P · 别摔'); },
  },
  {
    id: 'hahamc', name: '签名', hint: '页脚那个名字的拼音',
    keys: 'hahamc',
    run: (u) => { u.sign(); u.say('hahamc（lsy）'); },
  },
  {
    id: 'tap-eyebrow', name: '五连按', hint: '左上角那行小字，连点五下',
    tap: '#eyebrow', times: 5,
    run: (u) => { u.rain(26); u.say('创造水晶 × 26'); },
  },
  {
    id: 'tap-date', name: '第几天', hint: '页脚右边那行字，快速点三下',
    tap: '#build', times: 3,
    run: (u) => { u.dayCount(); u.say('这台站点已经这样过了好几天'); },
  },
  {
    id: 'dblclick', name: '双击', hint: '在空白的地方双击一下',
    dblclick: true,
    run: (u) => { u.burst(20); u.say('双击 · 星点'); },
  },
  {
    id: 'crystal', name: '九宫格', hint: '创造水晶的英文',
    keys: 'crystal',
    run: (u) => { u.rain(30); u.say('9 个紫颂果 → 1 个创造水晶'); },
  },
];

function themeOf(idx) { return THEMES[((idx % THEMES.length) + THEMES.length) % THEMES.length]; }
function eggOf(idx) { return EGGS[((idx % EGGS.length) + EGGS.length) % EGGS.length]; }

// ——— 以下仅在浏览器里执行 ———
function boot(document, window) {
  const store = {
    get() {
      try { return JSON.parse(window.localStorage.getItem('scmc_eggs') || '[]'); } catch (_) { return []; }
    },
    mark(id) {
      const list = store.get();
      if (!list.includes(id)) {
        list.push(id);
        try { window.localStorage.setItem('scmc_eggs', JSON.stringify(list)); } catch (_) {}
      }
      return list;
    },
  };

  const fx = document.createElement('div');
  fx.className = 'fx';
  document.body.appendChild(fx);

  let toastEl = null;
  function say(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add('show');
    clearTimeout(say._t);
    say._t = setTimeout(() => toastEl.classList.remove('show'), 2600);
  }

  const colors = () => {
    const cs = getComputedStyle(document.documentElement);
    return [cs.getPropertyValue('--blue').trim() || '#4d9dff',
            cs.getPropertyValue('--purple').trim() || '#8b5cf6'];
  };

  function piece(size, x, y, color) {
    const el = document.createElement('i');
    el.style.cssText = `width:${size}px;height:${size}px;left:${x}px;top:${y}px;background:${color};`;
    fx.appendChild(el);
    return el;
  }

  const utils = {
    say,
    burst(n) {
      const [a, b] = colors();
      for (let i = 0; i < n; i++) {
        const el = piece(4 + Math.random() * 5,
          window.innerWidth / 2 + (Math.random() - 0.5) * 200,
          window.innerHeight / 2 + (Math.random() - 0.5) * 120,
          i % 2 ? a : b);
        const dx = (Math.random() - 0.5) * 700;
        const dy = (Math.random() - 0.5) * 500;
        el.animate([
          { transform: 'translate(0,0) scale(1)', opacity: 1 },
          { transform: `translate(${dx}px,${dy}px) scale(.2)`, opacity: 0 },
        ], { duration: 900 + Math.random() * 600, easing: 'cubic-bezier(.2,.7,.2,1)' })
          .onfinish = () => el.remove();
      }
    },
    rain(n) {
      const [a, b] = colors();
      for (let i = 0; i < n; i++) {
        const size = 5 + Math.random() * 9;
        const el = piece(size, Math.random() * window.innerWidth, -30 - Math.random() * 300, i % 2 ? a : b);
        el.style.borderRadius = '2px';
        el.animate([
          { transform: 'translateY(0) rotate(0deg)', opacity: 1 },
          { transform: `translateY(${window.innerHeight + 120}px) rotate(${360 + Math.random() * 360}deg)`, opacity: .9 },
        ], { duration: 1600 + Math.random() * 1200, easing: 'ease-in' })
          .onfinish = () => el.remove();
      }
    },
    fly(n) {
      const [a, b] = colors();
      for (let i = 0; i < n; i++) {
        const el = piece(5 + Math.random() * 7,
          Math.random() * window.innerWidth,
          window.innerHeight + 30,
          i % 2 ? a : b);
        el.animate([
          { transform: 'translateY(0)', opacity: 1 },
          { transform: `translateY(-${window.innerHeight + 200}px)`, opacity: 0 },
        ], { duration: 1400 + Math.random() * 900, easing: 'ease-out', delay: Math.random() * 300 })
          .onfinish = () => el.remove();
      }
    },
    cardRise() {
      const cards = [...document.querySelectorAll('.card, .item')];
      cards.forEach((c, i) => c.animate([
        { transform: 'translateY(14px)', opacity: .2 },
        { transform: 'translateY(0)', opacity: 1 },
      ], { duration: 420, delay: i * 55, easing: 'ease-out', fill: 'backwards' }));
    },
    shake() {
      document.body.classList.add('shake');
      setTimeout(() => document.body.classList.remove('shake'), 620);
    },
    invert() {
      document.body.classList.add('invert');
      setTimeout(() => document.body.classList.remove('invert'), 1600);
    },
    walk() {
      const el = document.createElement('div');
      el.className = 'walker';
      el.innerHTML = '<svg width="26" height="34" viewBox="0 0 26 34">' +
        '<circle cx="13" cy="5" r="4" fill="currentColor"/>' +
        '<line x1="13" y1="9" x2="13" y2="22" stroke="currentColor" stroke-width="2.5"/>' +
        '<line class="l1" x1="13" y1="22" x2="7" y2="32" stroke="currentColor" stroke-width="2.5"/>' +
        '<line class="l2" x1="13" y1="22" x2="19" y2="32" stroke="currentColor" stroke-width="2.5"/>' +
        '<line x1="13" y1="14" x2="5" y2="18" stroke="currentColor" stroke-width="2.5"/>' +
        '<line x1="13" y1="14" x2="21" y2="18" stroke="currentColor" stroke-width="2.5"/></svg>';
      el.style.color = getComputedStyle(document.documentElement).getPropertyValue('--blue');
      document.body.appendChild(el);
      el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${window.innerWidth + 130}px)` }],
        { duration: 4200, easing: 'linear' }).onfinish = () => el.remove();
    },
    sign() {
      const foot = document.querySelector('footer span');
      if (!foot) return;
      foot.animate([
        { letterSpacing: '0em', textShadow: '0 0 0 transparent' },
        { letterSpacing: '.28em', textShadow: '0 0 16px currentColor' },
        { letterSpacing: '0em', textShadow: '0 0 0 transparent' },
      ], { duration: 1800, easing: 'ease-in-out' });
    },
    dayCount() {
      const el = document.getElementById('build');
      if (!el) return;
      el.dataset.old = el.dataset.old || el.textContent;
      el.textContent = '第 ' + (dayIndex() % 1000) + ' 天 · 本地时间 05:00 换肤';
      setTimeout(() => { el.textContent = el.dataset.old; }, 4000);
    },
  };

  // —— 应用主题 ——
  let currentDay = null;

  function applyTheme(idx) {
    const t = themeOf(idx);
    const root = document.documentElement.style;
    root.setProperty('--bg', t.bg);
    root.setProperty('--panel', t.panel);
    root.setProperty('--line', t.line);
    root.setProperty('--txt', t.txt);
    root.setProperty('--dim', t.dim);
    root.setProperty('--blue', t.blue);
    root.setProperty('--purple', t.purple);
    root.setProperty('--glow1', t.glow1);
    root.setProperty('--glow2', t.glow2);
    root.setProperty('--grid', t.grid);
    root.setProperty('--hover', t.hover);
    root.setProperty('--gridSize', (36 + (idx % 5) * 4) + 'px');

    const pill = document.getElementById('t-theme');
    if (pill) pill.textContent = t.name;
    document.documentElement.dataset.theme = t.name;
  }

  // 记住每个 grid 的原始顺序，重复调用不会越转越乱
  const baseOrder = new WeakMap();

  function applyOrder(idx) {
    document.querySelectorAll('.grid').forEach((grid, gi) => {
      if (!baseOrder.has(grid)) baseOrder.set(grid, [...grid.children]);
      const kids = baseOrder.get(grid);
      if (!kids.length) return;
      const shift = (idx * (gi + 1) + gi * 2) % kids.length;
      kids.slice(shift).concat(kids.slice(0, shift)).forEach((k) => grid.appendChild(k));
    });
  }

  function eggPanel(egg) {
    const line = document.getElementById('egg-line');
    if (line) line.textContent = egg.hint;
  }

  // —— 彩蛋触发 ——
  let typed = '';
  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let konamiPos = 0;
  const tapCounts = {};

  function fire(egg) {
    try { egg.run(utils); } catch (_) {}
    const list = store.mark(egg.id);
    const badge = document.getElementById('egg-count');
    if (badge) badge.textContent = list.length + '/' + EGGS.length;
    if (list.length === EGGS.length) setTimeout(() => say('全部 ' + EGGS.length + ' 个彩蛋都找齐了'), 2800);
  }

  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    // 科乐美：按天固定，但任何时候都能触发（当日彩蛋就是它时特别提示）
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === KONAMI[konamiPos] || k === KONAMI[konamiPos].toLowerCase()) {
      konamiPos++;
      if (konamiPos === KONAMI.length) { konamiPos = 0; fire(EGGS[2]); }
    } else {
      konamiPos = k === KONAMI[0] ? 1 : 0;
    }

    if (e.key.length === 1) {
      typed = (typed + e.key.toLowerCase()).slice(-16);
      const today = eggOf(dayIndex());
      for (const egg of EGGS) {
        if (egg.keys && typed.endsWith(egg.keys)) {
          typed = '';
          fire(egg);
          if (egg.id !== today.id) say('彩蛋 · ' + egg.name + '（今天的主彩蛋不是它）');
          return;
        }
      }
    }
  });

  document.addEventListener('dblclick', (e) => {
    if (e.target.closest('a,button,input')) return;
    const egg = EGGS.find((x) => x.dblclick);
    if (egg) fire(egg);
  });

  // 连点类
  EGGS.filter((x) => x.tap).forEach((egg) => {
    document.addEventListener('click', (e) => {
      if (!e.target.closest(egg.tap)) return;
      tapCounts[egg.id] = (tapCounts[egg.id] || 0) + 1;
      clearTimeout(tapCounts[egg.id + '_t']);
      tapCounts[egg.id + '_t'] = setTimeout(() => { tapCounts[egg.id] = 0; }, 1400);
      if (tapCounts[egg.id] >= egg.times) { tapCounts[egg.id] = 0; fire(egg); }
    });
  });

  // —— 启动与跨日刷新 ——
  function tick(force) {
    const idx = dayIndex();
    if (force || idx !== currentDay) {
      currentDay = idx;
      applyTheme(idx);
      applyOrder(idx);
      eggPanel(eggOf(idx));
      const badge = document.getElementById('egg-count');
      if (badge) badge.textContent = store.get().length + '/' + EGGS.length;
    }
  }

  tick(true);
  setInterval(() => tick(false), 30000);

  // 页脚彩蛋条目点击 → 展示已收集
  const eggLine = document.getElementById('egg-line');
  if (eggLine) {
    eggLine.addEventListener('click', () => {
      const got = store.get();
      const names = EGGS.filter((x) => got.includes(x.id)).map((x) => x.name);
      say(got.length ? '已找到 ' + got.length + ' 个：' + names.join('、') : '还没找到彩蛋，看看页脚那句提示');
    });
  }

  // 供调试：?day=数字 预览某一天
  const q = new URLSearchParams(window.location.search);
  if (q.has('day')) {
    const d = parseInt(q.get('day'), 10);
    if (Number.isFinite(d)) { applyTheme(d); applyOrder(d); eggPanel(eggOf(d)); }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { dayIndex, msToNextSwitch, themeOf, eggOf, THEMES, EGGS, boot };
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  boot(document, window);
}
