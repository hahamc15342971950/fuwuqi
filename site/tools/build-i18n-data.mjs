// 把 site/assets/lang/*.json 合并成 site/assets/i18n-data.js
// 用法：node site/tools/build-i18n-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const langs = ['zh-TW', 'en', 'ja', 'ru', 'fr', 'de'];
const data = {};
for (const l of langs) {
  data[l] = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'lang', l + '.json'), 'utf8'));
}
const out = '/* 自动生成：node site/tools/build-i18n-data.mjs */\nwindow.SCMC_I18N_DATA = ' + JSON.stringify(data) + ';\n';
fs.writeFileSync(path.join(root, 'assets', 'i18n-data.js'), out);
console.log('i18n-data.js written:', out.length, 'bytes,', Object.fromEntries(langs.map(l => [l, Object.keys(data[l]).length])));
