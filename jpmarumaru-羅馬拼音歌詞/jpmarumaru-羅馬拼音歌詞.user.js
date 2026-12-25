// ==UserScript==
// @name           jpmarumaru 羅馬拼音歌詞
// @namespace      Anong0u0
// @version        2.2.1
// @description    讓 marumaru 日文歌詞能以羅馬拼音形式出現
// @author         Anong0u0
// @match          https://www.marumaru-x.com/japanese-song/play-*
// @icon           https://www.google.com/s2/favicons?sz=64&domain=marumaru-x.com
// @resource       dictionary https://raw.githubusercontent.com/Anong0u0/userscripts/main/jpmarumaru-%E7%BE%85%E9%A6%AC%E6%8B%BC%E9%9F%B3%E6%AD%8C%E8%A9%9E/dictionary.txt
// @grant          GM_getResourceText
// @run-at         document-end
// @noframes
// @license        MIT
// ==/UserScript==

'use strict';

// 字典格式：第一段的 links[前詞類][後詞類] 是相連成本，最低位元為 1 表示中間要空格；
// 其餘每段是一種詞尾變化「詞尾＋詞類 …」，底下每行「成本 詞幹 …」。
// 沒收錄的詞以形狀代替：Kkk 是同一組注音的漢字、HH 是平假名、A 片假名、E 英數、- 長音。
const [links, ...groups] = GM_getResourceText('dictionary').trimEnd().split('\n\n').map(group => group.split('\n'));
const words = new Map();
for (const [endings, ...lines] of groups) for (const line of lines) {
    const [cost, ...stems] = line.split(' ');
    for (const ending of endings.split(' ')) {
        const [, suffix, type] = ending.match(/(\D*)(\d+)/);
        for (const stem of stems) {
            const word = stem + suffix;
            if (!words.has(word)) words.set(word, []);
            words.get(word).push([+type, +cost]);
        }
    }
}

const PARTICLES = { 1: 'わ', 2: 'え' };    // 詞類 1、2 是助詞 は、へ

// 每列依 a i u e o 排，滿五個就從頭再排；. 表示沒有這個音
const ROMAJI = Object.fromEntries(Object.entries({
    '': 'あ い う え お ぁ ぃ ぅ ぇ ぉ',
    k: 'か き く け こ', ky: 'きゃ . きゅ . きょ', kw: 'くぁ くぃ . くぇ くぉ くゎ',
    g: 'が ぎ ぐ げ ご', gy: 'ぎゃ . ぎゅ . ぎょ', gw: 'ぐぁ ぐぃ . ぐぇ ぐぉ ぐゎ',
    s: 'さ すぃ す せ そ', sh: 'しゃ し しゅ しぇ しょ',
    z: 'ざ ずぃ ず ぜ ぞ . . づ', j: 'じゃ じ じゅ じぇ じょ ぢゃ ぢ ぢゅ ぢぇ ぢょ',
    t: 'た てぃ とぅ て と', ty: '. . てゅ', ts: 'つぁ つぃ つ つぇ つぉ', ch: 'ちゃ ち ちゅ ちぇ ちょ',
    d: 'だ でぃ どぅ で ど', dy: '. . でゅ',
    n: 'な に ぬ ね の', ny: 'にゃ . にゅ . にょ',
    h: 'は ひ . へ ほ', hy: 'ひゃ . ひゅ . ひょ', f: 'ふぁ ふぃ ふ ふぇ ふぉ', fy: 'ふゃ . ふゅ . ふょ',
    b: 'ば び ぶ べ ぼ', by: 'びゃ . びゅ . びょ', v: 'ゔぁ ゔぃ ゔ ゔぇ ゔぉ', vy: 'ゔゃ . ゔゅ . ゔょ',
    p: 'ぱ ぴ ぷ ぺ ぽ', py: 'ぴゃ . ぴゅ . ぴょ',
    m: 'ま み む め も', my: 'みゃ . みゅ . みょ',
    y: 'や . ゆ いぇ よ ゃ . ゅ . ょ',
    r: 'ら り る れ ろ', ry: 'りゃ . りゅ . りょ',
    w: 'わ うぃ . うぇ を ゎ ゐ . ゑ うぉ',
}).flatMap(([consonant, row]) => row.split(' ').map((kana, i) => [kana, consonant + 'aiueo'[i % 5]])));
Object.assign(ROMAJI, { ん: 'n', ー: '-' });

const toRomaji = text => text
    .replace(/[ァ-ヴ]/g, char => String.fromCharCode(char.charCodeAt() - 0x60))
    .replace(/\u2009?っ\u2009(?=と(?![ぁ-ゔ]))/g, 'っ')    // パッと、ドキッと：助詞 と 接在促音後面不空，才疊得到子音
    .replace(/ん(?=[あいうえおやゆよ])/g, "n'")
    .replace(/(?<=[ぁ-ゔー'])(?<!っ)(?=[ぁ-ゔ]|n')(?![ぁぃぅぇぉゃゅょゎ])/g, '<i> </i>')    // 音之間的空格，逐音才顯示
    .replace(/[ぁ-ゔ][ぁぃぅぇぉゃゅょゎ]|[ぁ-ゔー]/g, kana => ROMAJI[kana] ?? kana.replace(/./g, char => ROMAJI[char] ?? char))
    .replace(/っ(?=([b-df-hj-np-tv-z]))/g, (_, next) => next === 'c' ? 't' : next)
    .replace(/(<i> <\/i>)?っ/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ (?=[!?,.)、。！？）」』”’…])|(?<=[(（「『“‘]) /g, '')
    .trim();

// rest 開頭所有可能的詞：[長度, 詞類, 成本]
function candidates(rest, shape, isStart) {
    const find = (key, length = key.length) => (words.get(key) ?? []).map(word => [length, ...word]);
    const stretch = rest.match(/^[ーぁぃぅぇぉゃゅょゎ][ーぁぃぅぇぉ]*/);
    if (stretch && !isStart) return find('-', stretch[0].length);
    const foreign = rest.match(/^(?:([ァ-ヿ]+)|[a-zA-Z'’]+)/);
    return [
        ...foreign ? find(foreign[1] ? 'A' : 'E', foreign[0].length) : [],
        ...Array.from({ length: Math.min(rest.length, 12) }, (_, i) => [rest, shape].flatMap(text => find(text.slice(0, i + 1)))).flat(),
    ];
}

const toShape = text => text.replace(/[ぁ-ゟ]/g, 'H').replace(/[一-鿿々〆0-9]{1,8}/g, run => 'K'.padEnd(run.length, 'k'));

// 總成本最低的斷法
function segment(text, shape) {
    const paths = Array.from(text + ' ', () => []);
    paths[0].push({ type: 0, total: 0 });
    const extend = (start, type, cost) => paths[start].reduce((best, previous) => {
        const link = links[previous.type].charCodeAt(type) - 35;
        const total = previous.total + (link >> 1) + cost;
        return total < best.total ? { start, type, total, previous, spaced: link & 1 } : best;
    }, { total: Infinity });
    for (let start = 0; start < text.length; start++) if (paths[start].length)
        for (const [length, type, cost] of candidates(text.slice(start), shape.slice(start), !start)) paths[start + length].push(extend(start, type, cost));
    const result = [];
    for (let word = extend(text.length, 0, 0).previous; word.previous; word = word.previous) result.unshift(word);
    return result;
}

const template = document.createElement('template');

function romanize(html) {
    // 重複記號：ゝ 重複前一個假名的清音、ゞ 重複成濁音（こゝろ、などゝ、たゞ）
    template.innerHTML = html.replace(/([ぁ-ゔァ-ヴ])([ゝヽゞヾ])/g, (_, kana, mark) =>
        kana + (kana.normalize('NFD').replace('\u3099', '') + mark.normalize('NFD').slice(1)).normalize());
    const readings = [];    // 漢字的讀音放在第一個字，其餘留空，不會從中斷開
    let text = '', shapes = '';
    for (const node of template.content.childNodes) {
        const base = node.nodeName === 'RUBY' ? node.firstChild.textContent : node.data;
        if (base === node.data) readings.push(...base.split(''));
        else readings[text.length] = node.lastChild.textContent, readings.length = text.length + base.length;
        text += base;
        shapes += toShape(base);
    }
    for (const { 0: phrase, index } of text.matchAll(/[ぁ-ゟァ-ヿ一-鿿々〆a-zA-Z0-9'’]+/g))
        for (const { start, type, spaced } of segment(phrase, shapes.slice(index))) {
            const i = index + start;
            // 斷詞的空格用 \u2009，和歌詞原有的空格分開
            if (i in readings) readings[i] = (spaced ? '\u2009' : '') + (PARTICLES[type] ?? readings[i]);
        }
    return toRomaji(readings.join(''));
}

document.head.insertAdjacentHTML('beforeend', `<style>
    .romaji { word-break: normal }
    .lyrics-source .romaji, [data-romaji=off] .romaji, [data-romaji=word] .romaji i { display: none }
    #romaji-switch { grid-template-columns: repeat(3, 1fr) }
    #romaji-switch::before { width: calc(100% / 3) }
    [data-romaji=word] #romaji-switch::before { left: calc(100% / 3) }
    [data-romaji=syllable] #romaji-switch::before { left: calc(200% / 3) }
    [data-mode] { color: white; transition: color .3s }
    [data-romaji=off] [data-mode=off], [data-romaji=word] [data-mode=word], [data-romaji=syllable] [data-mode=syllable] { color: inherit }
</style>`);

document.querySelector('#player-ratio-switch').parentElement.insertAdjacentHTML('afterend', `
    <div id="romaji-switch" class="toggle-container" title="羅馬拼音">
        <div data-mode="off">關閉</div><div data-mode="word">逐詞</div><div data-mode="syllable">逐音</div>
    </div>`);

const setMode = mode => { localStorage.romaji = document.documentElement.dataset.romaji = mode; };
setMode(localStorage.romaji ?? 'word');
document.querySelector('#romaji-switch').onclick = ({ target }) => target.dataset.mode && setMode(target.dataset.mode);

$(document).on('ajaxComplete', (event, xhr, { url }) => {
    if (!url.endsWith('/get-lyrics')) return;
    for (const line of $player.lyrics) {
        const romaji = `<div class="romaji">${romanize(line.Lyrics1)}</div>`;
        for (const type of ['Lyrics', 'Lyrics1', 'Lyrics11', 'Lyrics2', 'Lyrics21', 'Lyrics4']) line[type] += romaji;
    }
});

indexedDB.deleteDatabase('naist-jdic');    // 1.x 留下的字典，約 90 MB
