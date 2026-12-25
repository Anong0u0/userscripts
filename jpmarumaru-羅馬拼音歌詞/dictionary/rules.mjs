// UniDic 的詞 → 空格標籤：1 一定要空、0 一定不能空、null 空不空都對。規則見 spacing.md
const KANJI = /[一-鿿㐀-䶿々〆]/,
    KATA = /^[ァ-ヿ]+$/;
const SYM = /[0-9A-Za-z０-９Ａ-Ｚａ-ｚ]/;
const WHO = /^(誰|だれ|何|なに|いつ|どこ|何処)$/; // 誰か、何か、いつか、どこか：固定詞
const WH = /^(誰|だれ|何|なに|なん|いつ|どこ|何処|どれ|どちら|どっち|どう|なぜ|何故|どなた|いくら|いくつ|幾|どの|どんな)$/;
const FIXWA = new Set([
    'こんにちは',
    '今日は',
    'こんばんは',
    '今晩は',
    'または',
    '又は',
    'あるいは',
    '或いは',
    '或は',
    'もしくは',
    '若しくは',
    'では',
    'それでは',
    'とは',
    'には',
    'ては',
    '実は',
    'じつは',
    'さては',
    'ひいては',
    'かくては',
    '願わくは',
    'ないしは',
    'とは言え',
    'とはいえ',
    'ではまた',
    'ではない',
]);

const PLAIN_TO =
    /^(きっと|ずっと|もっと|やっと|ちょっと|じっと|ほっと|そっと|ざっと|ぱっと|さっと|ふと|ちゃんと|ぐっと|はっと|どっと|すっと|きちんと|もともと|ひょっと|しっと|わざと|やっと)$/;
const PHRASE =
    /^(できるだけ|それだけ|これだけ|あれだけ|どれだけ|[そこあ]のまま|[そこあ]のうち|[そこ]の他|もうすぐ|もう一度|もう少し|もしか|なにしろ|とにかく|[そこ]の上|今度|今や|まもなく|ともに|共に|一度に)$/;
function soft(w, kind) {
    const o = {},
        all = () => {
            for (let k = 1; k < w.length; k++) o[k] = null;
        };
    if (kind === 'adv') {
        if (
            (/^(なん|なに|何|いつ|どこ|どう|だれ|誰|どれ|どちら)(で?も|とも|とか|にか|にも|やら|か|かと|より|としても?|でもない|だか)$/.test(w) &&
                !/^(いつも|いつか|どこか|誰か|だれか|何か|なにか)$/.test(w)) ||
            PHRASE.test(w)
        )
            all();
        else if ((w.length > 1 && /[にで]$/.test(w)) || (w.length > 2 && /と$/.test(w) && !PLAIN_TO.test(w))) o[w.length - 1] = null;
        else if (w.length > 3 && /[もは]$/.test(w)) o[w.length - 1] = null;
    }
    if (kind === 'pred') {
        const m = w.match(/^(.{0,3}?(?:[一-鿿]|しょう|しよう|やむ|き|て))([にがをもの])(?=[一-鿿なついかえと])/);
        if (m && !/^(もの|この|その)/.test(w) && (KANJI.test(m[1]) || /^(しょう|しよう|やむ)/.test(m[1]))) {
            o[m[1].length] = null;
            o[m[1].length + 1] = null;
        }
        const n = w.match(/^(.*[一-鿿])(?=(無|な)(い|く|か|け|さ))/);
        if (n && !/^(少|危|幼|切|拙|儚|果敢)$/.test(n[1])) o[n[1].length] = null;
        for (let k = 1; k < w.length; k++) if (/[ぁ-ゟ]/.test(w[k - 1]) && KANJI.test(w[k])) o[k] = null;
    }
    if (kind === 'noun') {
        const m = w.match(/^(.+?)(たち|達|さん|ちゃん|くん|君|さま|様|さ|ら|ども|み|め|げ|的|ごと|同士|自身|方|だけ|中|間)$/);
        if (m) o[m[1].length] = null;
        if (/^[おごご御]/.test(w)) o[1] = null;
    }
    return o;
}
class Sent {
    constructor() {
        this.t = '';
        this.b = [];
        this.wa = {};
        this.tk = [];
    }
    // 加一個詞；lab 是詞前標籤，inner 是詞內標籤（函式或陣列，預設 0）；wa 是 'は''へ' 的讀法
    add(w, lab, inner, wa) {
        const at = this.t.length;
        this.tk.push(at);
        this.b.push(this.t ? lab : null);
        for (let k = 1; k < w.length; k++) this.b.push(inner && k in inner ? inner[k] : 0);
        for (let k = 0; k < w.length; k++)
            if (w[k] === 'は' || w[k] === 'へ') this.wa[at + k] = !!(wa === true ? w.length === 1 || k === w.length - 1 : wa?.has?.(k));
        this.t += w;
    }
}
const V = /^(動詞|形容詞|助動詞|接尾辞-動詞的|接尾辞-形容詞的)/,
    CONTENT = /^(名詞|代名詞|動詞|形容詞|形状詞-(一般|タリ)|副詞)/;
export function unidic(T) {
    const s = new Sent();
    T.forEach((t, i) => {
        const p = T[i - 1],
            w = t.w.length > 1 ? t.w.replace(/[ー〜～ぁぃぅぇぉ]+$/, '') || t.w : t.w,
            x = t.x;
        let l = 1;
        if (!p) l = null;
        else if (/^(補助記号|記号|空白)/.test(x + '') || /^(補助記号|記号|空白)/.test(p.x) || SYM.test(w[0]) || SYM.test(p.w.at(-1))) l = null;
        else if (/^接尾辞/.test(x) || /^接頭辞/.test(p.x)) l = null;
        else if (/^助詞/.test(x)) {
            if (/接続助詞/.test(x) && V.test(p.x) && /^(て|で|ば|ながら|ちゃ|じゃ)$/.test(w)) l = 0;
            else if (V.test(p.x) && /^(たり|だり|つつ|ど|ども|とも)$/.test(w)) l = null;
            else if (/^助詞/.test(p.x)) l = null;
            else if (/^助動詞/.test(p.x) && p.lem === 'だ' && !/^(だっ|だろ|だろう)$/.test(p.w)) l = null;
            else if (w === 'か' && WHO.test(p.w)) l = T[i + 1] && !/^補助記号/.test(T[i + 1].x) ? 0 : null;
            else if (w === 'も' && p.w === 'いつ') l = 0;
            else if (/^(か|も|でも)$/.test(w) && WH.test(p.w)) l = null;
            else if (/準体/.test(x) && w === 'ん') l = null;
            else l = 1;
        } else if (/^助動詞/.test(x) || /^形状詞-助動詞語幹/.test(x)) {
            const cop = /^(だ|です|じゃ|や)$/.test(t.lem) || /助動詞-(ダ|デス|ジャ|ヤ)$/.test(x),
                nomi = cop || /^(らしい|みたい|ごとし|如し|様|よう|そう|べし)$/.test(t.lem) || /^形状詞/.test(x);
            const verbal = V.test(p.x) && !(p.lem === 'だ' && p.w === 'な');
            if (p.w === 'て' || (p.w === 'で' && /接続助詞/.test(p.x)))
                l = /^(な|ま|た|ね)/.test(w) ? 0 : null; // してない、してます
            else if (nomi) l = verbal || /準体/.test(p.x) || (/^助詞/.test(p.x) && !/^の$/.test(p.w)) ? null : 1;
            else l = V.test(p.x) ? 0 : /^助詞/.test(p.x) ? 1 : null;
            if (/^(ない)$/.test(t.lem) && /^(じゃ|で|に)$/.test(p.w)) l = null;
            if (/^形状詞-助動詞語幹/.test(x) && /^そう/.test(w) && p.x.startsWith('形状詞')) l = null;
        } else if (/接続助詞/.test(p.x) && /^(て|で|ちゃ|じゃ)$/.test(p.w)) {
            l = /^(動詞|形容詞)-非自立/.test(x) && /^(て|で|と|ど|ち|じ|る|ん)/.test(w) ? 0 : 1;
            if (/^形容詞-非自立/.test(x) && /^(な|ね)/.test(w)) l = p.w === 'て' || p.w === 'で' ? 0 : 1;
        } else if (/^(ない|無い)$/.test(t.lem) && /^形容詞/.test(x) && V.test(p.x))
            l = /^(じゃ|で)$/.test(p.w) ? null : 0; // 寂しくない
        else if (/^(ない|無い)$/.test(t.lem) && /^(じゃ|で)$/.test(p.w)) l = null;
        else if (/^動詞/.test(x) && p.lem === 'ない' && t.lem === '成る')
            l = null; // なくなる
        else if (/^助詞-準体/.test(p.x) && /^動詞/.test(x)) l = null;
        else if (/^(動詞|形容詞|名詞)/.test(x) && /^動詞/.test(p.x) && p.w !== p.base)
            l = null; // 複合動詞、連用形＋名詞
        else if (/^形状詞/.test(x) && /^動詞/.test(p.x) && p.w !== p.base) l = null;
        else if (/^形容詞/.test(p.x) && p.w !== p.base && !/く$/.test(p.w))
            l = null; // 語幹＋…
        else if (CONTENT.test(x) && CONTENT.test(p.x)) l = t.bun && !t.luwI ? 1 : null;
        else if (/^動詞.*サ行変格/.test(x) && /^(名詞|副詞|形状詞|感動詞)/.test(p.x)) l = null;
        let wa;
        if (/^助詞/.test(x) && /^(は|へ)$/.test(w)) wa = true;
        else if (/は$/.test(w) && (FIXWA.has(w) || /ワ$/.test(t.pron))) wa = true;
        let inner;
        if (FIXWA.has(w)) inner = { [w.length - 1]: null };
        if (
            /^(ところが|ところで|それから|それでも|だから|だけど|ですから|なのに|なので|けれども|それに|それで|そこで|とても)$/.test(w) &&
            /^(接続詞|助詞)/.test(x)
        )
            inner = Object.fromEntries([...w].map((_, k) => [k, null]));
        if (/^(副詞|助詞)/.test(x)) inner = { ...soft(t.w, 'adv'), ...inner };
        else if (/^(動詞|形容詞)/.test(x)) inner = soft(t.w, 'pred');
        else if (KATA.test(w)) inner = soft(w);
        s.add(t.w, l, inner, wa);
    });
    return s;
}
