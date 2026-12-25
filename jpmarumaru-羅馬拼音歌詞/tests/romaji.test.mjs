// 斷詞與拼寫的迴歸測試，句子都是自己寫的。
// sentences.txt 的記號：| 一定要空、? 空不空都對、沒記號不能空。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const { document } = new JSDOM(`<div><input id="player-ratio-switch"></div>`).window;
const page = { on() {} };
const script = new Function("GM_getResourceText", "document", "$", "localStorage", "indexedDB", `${read("../jpmarumaru-羅馬拼音歌詞.user.js")}; return { romanize, segment, toShape };`);
const { romanize, segment, toShape } = script(() => read("../dictionary.txt"), document, () => page, {}, { deleteDatabase() {} });
const byWord = (html) => romanize(html).replaceAll("<i> </i>", "");
const bySyllable = (html) => romanize(html).replaceAll("<i> </i>", " ");

const ruby = (text) => text.replace(/([一-鿿々0-9]+)\(([ぁ-ゟ]+)\)/g, "<ruby><rb>$1</rb><rt>$2</rt></ruby>");

for (const [title, cases] of Object.entries({
    拼寫: {
        しゃしん: "shashin", まっちゃ: "matcha", ファン: "fan", ティー: "ti-", スィート: "si-to", ウィンク: "winku",
        トゥナイト: "tunaito", フュージョン: "fyu-jon", ヴァイオリン: "vaiorin", ねぇ: "nee", きんいろ: "kin'iro", つづく: "tsuzuku",
        こゝろ: "kokoro", などゝ: "nado to", "たゞ一人(ひとり)": "tada hitori", いすゞ: "isuzu", バナヽ: "banana",
    },
    助詞: {
        "葉(は)は海(うみ)へ": "ha wa umi e", 言葉はいらない: "言葉 wa iranai", それはね: "sore wa ne", こんにちは: "konnichi wa",
        "君(きみ)とはしゃいだ夏(なつ)": "kimi to hashaida natsu", もうはなさないよ: "mou hanasanai yo", へいきなふり: "heiki na furi",
        "大空(おおぞら)にはばたいて": "oozora ni habataite", "君(きみ)はしゃべらない": "kimi wa shaberanai",
    },
    促音後的空格: {
        "パッと咲(さ)いて": "patto saite", ドキッとした: "dokitto shita", ちょッと: "chotto", "あっ と": "a to",
        "あっ君(きみ)だ": "a kimi da", "ほらっ見(み)て": "hora mite", いやっやめて: "iya yamete", あっとまれ: "a tomare", "あっ手(て)が": "a te ga",
    },
    活用: {
        "壊(こわ)した": "kowashita", "奏(かな)でる": "kanaderu", "微笑(ほほえ)みながら": "hohoeminagara", "行(い)かなきゃ": "ikanakya",
        "笑(わら)っちゃうほど": "waratchau hodo", "歩(ある)いていた": "aruite ita", "切(せつ)なさも": "setsunasa mo", わかんないよ: "wakannai yo",
    },
    省略助詞: {
        "背筋(せすじ)伸(の)ばすけれど": "sesuji nobasu keredo", "もしまた会(あ)えたら": "moshi mata aetara", "願(ねが)う度(たび)に": "negau tabi ni",
        "そう君(きみ)を": "sou kimi wo", ピンとこなくて: "pin to konakute",
        "子供(こども)みたいににやけるとこも": "kodomo mitai ni niyakeru toko mo",
    },
    "符號、數字、英文": {
        "3(みっ)つ": "mittsu", "君(きみ)とBunny Girl": "kimi to Bunny Girl", "「さよなら」と言(い)った?ねえ": "「sayonara」 to itta? nee", "あ~い_う": "a~ i_ u",
    },
})) test(title, () => {
    for (const [text, expected] of Object.entries(cases)) assert.equal(byWord(ruby(text)), expected, text);
});

test("逐音", () => {
    for (const [text, expected] of Object.entries({
        "気持(きも)ち": "ki mo chi", きっと: "ki tto", キラッと: "ki ra tto", あっ: "a", ラーメン: "ra- me n", きんえん: "ki n' e n", キャンディー: "kya n di-",
        "baby 君(きみ)は": "baby ki mi wa",
    })) assert.equal(bySyllable(ruby(text)), expected, text);
});

test("沒有注音的長串漢字、數字不會中斷", () => {
    assert.match(byWord("東京都特許許可局許可局長は1234567890"), / wa /);
});

test("當字用歌裡的唸法", () => {
    assert.equal(byWord("<ruby><rb>才能</rb><rtc>ちから</rtc></ruby>が"), "chikara ga");
});

// 換亂數重訓，分數約有正負 1% 的晃動，所以門檻留了餘裕。
test("自創句整句全對率不低於 82%", () => {
    const sentences = read("sentences.txt").split("\n").filter((line) => line && !line.startsWith("#"));
    const correct = sentences.filter((marked) => {
        const pieces = marked.split(/(?=[|?])/).map((piece) => piece.replace(/[|?]/, ""));
        const marks = {};
        let length = 0;
        for (const [i, mark] of [...marked.matchAll(/[|?]/g)].entries()) marks[length += pieces[i].length] = mark[0];
        const text = pieces.join(""), shapes = pieces.map(toShape).join("");
        return [...text.matchAll(/[ぁ-ゟァ-ヿ一-鿿々〆a-zA-Z0-9'’]+/g)].every(({ 0: phrase, index }) => {
            const cuts = new Set(segment(phrase, shapes.slice(index)).filter((word) => word.spaced).map((word) => index + word.start));
            return [...phrase].every((_, i) => i === 0 || shapes[index + i] === "k" || marks[index + i] === "?" || cuts.has(index + i) === (marks[index + i] === "|"));
        });
    });
    const rate = correct.length / sentences.length;
    assert.ok(rate >= 0.82, `${correct.length}/${sentences.length} = ${(rate * 100).toFixed(1)}%`);
});
