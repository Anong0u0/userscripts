// 把訓練結果寫成 ../dictionary.txt。格式說明在 userscript 開頭。
import fs from 'node:fs';
import { build } from './model.mjs';
import { words } from './words.mjs';

const LINK_STEP = .25, WORD_STEP = .5, LEVELS = 45;

const model = build(words);
const [conn, wl, wu] = JSON.parse(fs.readFileSync(new URL('work/weights.json', import.meta.url)));
const { n, names, sp, lex } = model;
const type = name => names.indexOf(name);

// 詞類重新編號：0 是句首句尾，1、2 是助詞 は、へ
const used = new Set(lex.flatMap(({ forms }) => forms.map(([, c]) => c)));
names.forEach((name, i) => { if (/^U\./.test(name) && name !== 'U.S') used.add(i); });
const first = [0, type('P.係助詞.は'), type('P.格助詞.へ')];
const ids = [...first, ...[...used].filter(i => !first.includes(i)).sort((a, b) => a - b)];
const number = new Map(ids.map((id, i) => [id, i]));

// 連接成本平移成正數，平移量改記在每個詞的成本裡
const sorted = ids.flatMap(a => ids.map(b => conn[a * n + b])).sort((a, b) => a - b);
const lowest = sorted[sorted.length * .005 | 0], offset = Math.round(lowest / LINK_STEP);
const links = ids.map(a => ids.map(b => {
    const level = Math.max(0, Math.min(LEVELS, Math.round((conn[a * n + b] - lowest) / LINK_STEP)));
    return String.fromCharCode(35 + level * 2 + (a ? sp[a * n + b] : 1));
}).join(''));

const groups = new Map();
const put = (endings, cost, stem) => {
    const lines = groups.get(endings) ?? groups.set(endings, new Map()).get(endings);
    const key = Math.round(cost / WORD_STEP) * (WORD_STEP / LINK_STEP) + offset;
    (lines.get(key) ?? lines.set(key, new Set()).get(key)).add(stem);
};
const commonStart = forms => forms.reduce((stem, form) => {
    while (!form.startsWith(stem)) stem = stem.slice(0, -1);
    return stem;
});
lex.forEach((word, i) => {
    const forms = [...new Map(word.forms.map(form => [form.join(), form])).values()];
    const stem = commonStart(forms.map(([form]) => form));
    put(forms.map(([form, c]) => form.slice(stem.length) + number.get(c)).join(' '), wl[i], stem);
});
// 沒收錄的詞，以形狀代表
const unknown = (name, cost, shape) => put(String(number.get(type(name))), wu[cost], shape);
unknown('U.k1', 13, 'K');
for (let length = 1; length <= 8; length++) unknown(length > 1 ? 'U.K2' : 'U.K1', Math.min(length, 4) - 1, 'K'.padEnd(length, 'k'));
for (let length = 1; length <= 6; length++) unknown(`U.H${Math.min(length, 3)}`, 6 + length, 'H'.repeat(length));
unknown('U.A', 4, 'A');
unknown('U.E', 5, 'E');
unknown('U.-', 4, '-');

const body = [...groups].map(([endings, lines]) =>
    [endings, ...[...lines].sort(([a], [b]) => a - b).map(([cost, stems]) => [cost, ...[...stems].sort()].join(' '))].join('\n'));
const text = [links.join('\n'), ...body].join('\n\n') + '\n';
fs.writeFileSync(new URL('../dictionary.txt', import.meta.url), text);
console.log(`${lex.length} 個詞，${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`);
