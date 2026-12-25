// 以 IPADIC 的成本為初值，用結構化感知器調整，讓最便宜的斷法符合標註
import fs from 'node:fs';
import { build, decode, lattice } from './model.mjs';
import { words } from './words.mjs';

const EPOCHS = 5, MARGIN = .6, RATE = .06, KANA_SHARE = .7, PHRASE_REPEAT = 40;

const isKanji = char => /[一-鿿]/.test(char);
// phrases.txt：| 要空、沒記號不能空（漢字相連處不計）
const phrases = fs.readFileSync(new URL('phrases.txt', import.meta.url), 'utf8').trim().split('\n').map(line => {
    const chars = [], labels = [];
    let cut = false;
    for (const char of line) {
        if (char === '|') { cut = true; continue; }
        labels.push(!chars.length ? '-' : cut ? '1' : isKanji(char) && isKanji(chars.at(-1)) ? '-' : '0');
        chars.push(char);
        cut = false;
    }
    const particles = {};
    chars.forEach((char, i) => { if ('はへ'.includes(char)) particles[i] = (i === 0 || labels[i] === '1') && (i + 1 === chars.length || labels[i + 1] === '1'); });
    return [chars.join(''), labels.join(''), particles, 'phrase'];
});

const random = seed => () => (seed = seed * 48271 % 2147483647) / 2147483647;
const sample = random(3), shuffle = random(9);
const labelled = JSON.parse(fs.readFileSync(new URL('work/labels.json', import.meta.url))).filter(([, , , source]) => source !== 'kana' || sample() < KANA_SHARE);
const data = [...labelled, ...Array.from({ length: PHRASE_REPEAT }, () => phrases).flat()];

const model = build(words);
const weights = [model.conn, model.wl, model.wu], sums = weights.map(w => new Float64Array(w.length));
let step = 1;
const update = (path, delta) => {
    const add = (k, i) => { weights[k][i] += delta; sums[k][i] += delta * step; };
    let previous = 0;
    for (const word of path) {
        add(0, previous * model.n + word.c);
        word.l >= 0 ? add(1, word.l) : add(2, word.u);
        previous = word.c;
    }
    add(0, previous * model.n);
};
const agrees = (path, labels, particles) => {
    let previous = 0;
    return path.every(({ i, j, c, pc }) => {
        if (i && labels[i] !== '-' && model.sp[previous * model.n + c] !== +labels[i]) return false;
        previous = c;
        for (let k = i; k < j; k++) if (k > i && labels[k] === '1' || k in particles && particles[k] !== (pc && k === i)) return false;
        return true;
    });
};

const order = [...data.keys()];
for (let epoch = 0; epoch < EPOCHS; epoch++) {
    const rate = RATE / (1 + epoch);
    let mistakes = 0;
    for (let i = order.length - 1; i > 0; i--) { const j = shuffle() * (i + 1) | 0; [order[i], order[j]] = [order[j], order[i]]; }
    for (const index of order) {
        const [text, labels, particles] = data[index], grid = lattice(model, text);
        step++;
        const guess = decode(model, text, grid, labels, particles, false, MARGIN);
        if (agrees(guess, labels, particles)) continue;
        const answer = decode(model, text, grid, labels, particles, true);
        if (!answer) continue;
        mistakes++;
        update(guess, rate);
        update(answer, -rate);
    }
    console.log(`第 ${epoch + 1} 輪，修正 ${mistakes} 句`);
}
// 取整段訓練的平均，比最後一步穩定
weights.forEach((w, k) => w.forEach((_, i) => { w[i] -= sums[k][i] / step; }));
fs.writeFileSync(new URL('work/weights.json', import.meta.url), JSON.stringify(weights.map(w => [...w])));
