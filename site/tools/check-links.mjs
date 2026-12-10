// 新旧两版入口一致性检查：
// 新版 index.html（入口胶囊 + 小游戏弹层）与旧版 hub.html（卡片）必须指向同一批地址，
// 少一个就失败，避免"新版加了新东西、旧版忘了跟"。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

// 两版互相跳转的那一个入口不算差异
function norm(u) {
  if (u === 'hub.html' || u === './' || u === '/' || u === 'index.html') return null;
  return u.replace(/#.*$/, '').replace(/\/$/, '');
}

function anchorsIn(html, cls) {
  const out = new Set();
  const re = new RegExp(`<a[^>]*class="[^"]*\\b${cls}\\b[^"]*"[^>]*>`, 'g');
  for (const m of html.matchAll(re)) {
    const h = /href="([^"]*)"/.exec(m[0]);
    const n = h && norm(h[1]);
    if (n) out.add(n);
  }
  return out;
}

function modalLinks(html) {
  const start = html.indexOf('id="games"');
  const end = html.indexOf('id="games-close"');
  const block = start >= 0 && end > start ? html.slice(start, end) : '';
  const out = new Set();
  for (const m of block.matchAll(/<a[^>]*href="([^"]*)"/g)) {
    const n = norm(m[1]);
    if (n) out.add(n);
  }
  return out;
}

const neu = new Set([...anchorsIn(read('index.html'), 'item'), ...modalLinks(read('index.html'))]);
const old = anchorsIn(read('hub.html'), 'card');

const onlyNew = [...neu].filter((x) => !old.has(x));
const onlyOld = [...old].filter((x) => !neu.has(x));

console.log(`新版入口 ${neu.size} 个，旧版入口 ${old.size} 个`);
if (onlyNew.length) console.log('旧版缺：', onlyNew.join(', '));
if (onlyOld.length) console.log('新版缺：', onlyOld.join(', '));
if (onlyNew.length || onlyOld.length) {
  console.error('两版入口不一致，先补同步再提交。');
  process.exit(1);
}
console.log('两版入口一致 ✔');
