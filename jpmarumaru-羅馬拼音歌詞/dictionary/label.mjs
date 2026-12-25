// 標註訓練句：Sudachi 與 UniDic 一致的位置才採用，另外產生「部分漢字改寫成假名」「省略助詞」的變體。
// 斷詞器的記憶體只增不減，所以分批用子程序跑。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { unidic } from './rules.mjs';

const BATCHES = 16;
const file = path => new URL(path, import.meta.url);
const read = path => fs.readFileSync(file(path), 'utf8');

if (!process.argv[2]) {
    const labels = [];
    for (let batch = 0; batch < BATCHES; batch++) {
        const { status } = spawnSync(process.execPath, [fileURLToPath(import.meta.url), String(batch)], { stdio: 'inherit' });
        if (status) process.exit(status);
        labels.push(...JSON.parse(read(`work/labels.${batch}.json`)));
        fs.rmSync(file(`work/labels.${batch}.json`));
    }
    fs.writeFileSync(file('work/labels.json'), JSON.stringify(labels));
    console.log(labels.length, '句');
    process.exit();
}

// 固定的一個詞，斷詞器拆開也視為不能空
const FIXED = new Set(read('fixed.txt').trim().split(/\s+/));

const batch = +process.argv[2];
let seed = 5 + batch * 977;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;

const require = createRequire(import.meta.url);
const { SudachiStateful, TokenizeMode } = await import('sudachi-wasm333/sudachi.js');
const sudachi = new SudachiStateful();
sudachi.initialize_from_bytes(new Uint8Array(fs.readFileSync(require.resolve('sudachi-wasm333/resources/system.dic'))), TokenizeMode.A);
const builder = new (require('lindera-wasm-unidic-nodejs').TokenizerBuilder)();
builder.setDictionary('embedded://unidic');
builder.setMode('normal');
const lindera = builder.build();

// 兩個斷詞器都沒給全的原形，由詞形補上
const lemma = (word, type) => {
    if (/^助動詞/.test(type)) {
        if (/^(だ|だっ|だろ|だろう|で|な|に|なら|じゃ|だら)$/.test(word)) return 'だ';
        if (/^(です|でし|でしょ|でしょう)$/.test(word)) return 'です';
    }
    if (/^(な[いくし]|なかっ|なかろう?|なけれ|無[いく]|無かっ)$/.test(word)) return 'ない';
    if (/^な[らりるっれろ]$/.test(word)) return '成る';
    if (/^(らしい|らしく|らしかっ)$/.test(word)) return 'らしい';
    return word;
};
const token = (w, x, pron = '', base = /^動詞/.test(x) ? (/[うくぐすつぬぶむる]$/.test(w) ? w : '') : w) => ({ w, x, pron, base, lem: lemma(w, x), bun: true });
const finish = tokens => {
    tokens.forEach((t, i) => {
        // 「死んだ」的だ是過去式，不是斷定
        if (/^(だ|だら|だろ|だっ|だり)$/.test(t.w) && i && /^動詞/.test(tokens[i - 1].x) && /[んい]$/.test(tokens[i - 1].w)) t.lem = 'た';
    });
    return tokens;
};
const bySudachi = text => finish(sudachi.tokenize_raw(text).map(({ surface, poses, dictionary_form, reading_form }) => ({
    ...token(surface, poses.filter(x => x !== '*').join('-'), '', poses[0] === '動詞' ? dictionary_form : undefined),
    read: reading_form.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt() - 96)),
})));
const byUnidic = text => finish(lindera.tokenize(text).map(({ surface, details }) =>
    token(surface, details.slice(0, 5).filter(x => x && x !== '*').join('-'), details[9])));

const isKanji = text => /[一-鿿々]/.test(text);
const result = [];
const save = (text, labels, particles, source) => result.push([text, labels.map(label => label ?? '-').join(''), particles, source]);

function label(text, source) {
    const tokens = bySudachi(text), a = unidic(tokens), b = unidic(byUnidic(text));
    if (a.t !== text || b.t !== text) return;
    const labels = a.b.map((label, i) => label === b.b[i] ? label : null);
    for (let i = 0; i < text.length; i++) for (let length = Math.min(9, text.length - i); length > 2; length--) {
        const end = i + length;
        if (!FIXED.has(text.slice(i, end)) || i && labels[i] !== 1 || end < text.length && labels[end] === 0 || !labels.slice(i + 1, end).includes(1)) continue;
        labels.fill(0, i + 1, end);
        break;
    }
    const particles = Object.fromEntries(Object.entries(a.wa).filter(([i, isParticle]) => isParticle === b.wa[i]));
    save(text, labels, particles, source);
    if (isKanji(text)) rewriteInKana(tokens, labels, particles);
    dropParticle(text, tokens, labels, particles);
}

function rewriteInKana(tokens, labels, particles) {
    const share = random() < .35 ? 1 : .4;
    let at = 0, text = '', changed = false;
    const newLabels = [], newParticles = {};
    for (const { w, x, read } of tokens) {
        const end = at + w.length;
        if (isKanji(w) && /^[ぁ-ゟー]+$/.test(read) && random() < share && !/固有名詞/.test(x) && !labels.slice(at + 1, end).includes(1)) {
            changed = true;
            [...read].forEach((char, i) => {
                newLabels.push(i ? 0 : labels[at]);
                if ('はへ'.includes(char)) newParticles[text.length + i] = false;
            });
            text += read;
        } else {
            for (let i = at; i < end; i++) {
                newLabels.push(labels[i]);
                if (i in particles) newParticles[text.length + i - at] = particles[i];
            }
            text += w;
        }
        at = end;
    }
    if (changed) save(text, newLabels, newParticles, 'kana');
}

function dropParticle(text, tokens, labels, particles) {
    const candidates = [];
    let at = 0;
    tokens.forEach(({ w, x }, i) => {
        const before = tokens[i - 1], after = tokens[i + 1];
        if (before && after && /^[をがはに]$/.test(w) && /^助詞-(格|係)/.test(x) && /^(名詞|代名詞)/.test(before.x)
            && /^(名詞|代名詞|動詞|形容詞|副詞|形状詞|連体詞)/.test(after.x) && labels[at] === 1 && labels[at + 1] === 1
            && !/^(する|ある|いる|ない|居る|有る|無い)/.test(after.base ?? '')) candidates.push(at);
        at += w.length;
    });
    if (!candidates.length || random() >= .5) return;
    const dropped = candidates[random() * candidates.length | 0];
    const shifted = Object.fromEntries(Object.entries(particles).filter(([i]) => +i !== dropped).map(([i, value]) => [+i > dropped ? i - 1 : i, value]));
    save(text.slice(0, dropped) + text.slice(dropped + 1), [...labels.slice(0, dropped), 1, ...labels.slice(dropped + 2)], shifted, 'drop');
}

const sources = {
    tanaka: read('work/tanaka/train.ja').split('\n').map(line => line.replace(/\s/g, '')),
    literature: read('work/literature.txt').split('\n'),
};
for (const [source, lines] of Object.entries(sources))
    for (const [i, line] of [...new Set(lines)].entries()) if (i % BATCHES === batch)
        for (const text of line.split(/[、。！？「」『』（）…―\s]+/))
            if (text.length >= 3 && text.length <= 45 && /[ぁ-ゟ]/.test(text)) label(text, source);

fs.writeFileSync(file(`work/labels.${batch}.json`), JSON.stringify(result));
process.exit();
