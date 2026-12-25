// 詞條、類別、空格規則、格狀解碼（訓練與評估共用）
import { rows, kind, mat, L } from './ipadic.mjs';
const P = (w, k) => [...w].every(c => kind(c) === k);
const ALIAS = {
    ねえ: 'ね',
    ねぇ: 'ね',
    ねー: 'ね',
    ネ: 'ね',
    なあ: 'な',
    なぁ: 'な',
    なー: 'な',
    ナ: 'な',
    よー: 'よ',
    もん: 'もの',
    さー: 'さ',
    けれども: 'けど',
    けれど: 'けど',
    けども: 'けど',
    けんど: 'けど',
    ぐらい: 'くらい',
    じゃあ: 'じゃ',
    だり: 'たり',
    ばかし: 'ばかり',
    ばっかり: 'ばかり',
    ばっか: 'ばかり',
    迄: 'まで',
    程: 'ほど',
    也: 'なり',
};
const OWN = new Set(
    '格助詞.から 格助詞.が 格助詞.って 格助詞.で 格助詞.と 格助詞.に 格助詞.の 格助詞.へ 格助詞.より 格助詞.を 係助詞.は 係助詞.も 係助詞.こそ 係助詞.さえ 係助詞.しか 連体化.の 副詞化.に 副詞化.と 並立助.と 並立助.や 並立助.とか 並立助.たり 副助詞.か 副助詞.かも 副助詞.くらい 副助詞.じゃ 副助詞.だけ 副助詞.だって 副助詞.でも 副助詞.など 副助詞.なんか 副助詞.なんて 副助詞.ばかり 副助詞.ほど 副助詞.まで 接続助.が 接続助.から 接続助.けど 接続助.し 接続助.ちゃ 接続助.て 接続助.で 接続助.と 接続助.ながら 接続助.ので 接続助.ば 接続助.のに 終助詞.かい 終助詞.かしら 終助詞.さ 終助詞.ぜ 終助詞.ぞ 終助詞.な 終助詞.ね 終助詞.の 終助詞.もの 終助詞.よ 終助詞.わ'.split(
        ' ',
    ),
);
export const cls = e => {
    const k = cls0(e);
    let x = k.split('.');
    if (x[0] === 'P') {
        const w = ALIAS[x[2]] ?? x[2],
            q = x[1] + '.' + w;
        if (OWN.has(q)) return 'P.' + q;
        if (/^(じゃ|ちゃあ|つつ|ど|ども|とも|ても|でも|たって|だって)$/.test(w) && x[1] === '接続助') return 'P.接続助.ば';
        return 'P.' + (x[1] === '並立助' || x[1] === '副詞化' || x[1] === '特殊' ? '副助詞' : x[1]) + '.他';
    }
    if (x[0] === 'X') {
        let [, b, f] = x;
        if (/^(御座る|ござる)$/.test(b)) return 'V5.' + f;
        if (/^(無い|へん|ひん)$/.test(b)) b = 'ない';
        if (/^(じゃ|どす)$/.test(b)) b = 'や';
        if (/^(じゃん|じゃン|やん|っす)$/.test(b)) return 'P.終助詞.他';
        if (b === 'やす') b = 'ます';
        if (b === '如し' || b === 'ごとし') b = 'なり';
        if (/^(き|けり|り|つ|たり|べし|まじ|じ|まい|る)$/.test(b)) b = '文';
        if (/^(連用ゴザイ|未然ヌ)$/.test(f)) f = '連用テ';
        if (f === '仮縮') f = '仮定';
        if (f === '連用デ') f = '連用テ';
        if (f === '命令' && b !== 'ます') f = '基本';
        if (f === '未然特殊') f = '未然';
        if (b === '文' && !/^(基本|体言)$/.test(f)) f = '連用';
        return `X.${b}.${f}`;
    }
    if (/^(AH|AS)$/.test(x[0])) x[0] = x[0] === 'AS' ? 'AS' : 'A';
    if (/^(A|AS|NAI)$/.test(x[0])) {
        if (/^(連用ゴザイ|未然ヌ)$/.test(x[1])) x[1] = '連用テ';
        if (x[1] === '仮縮') x[1] = '仮定';
        if (/^(命令|未然ウ)$/.test(x[1])) x[1] = '基本';
        if (x[0] === 'AS' && !/^(基本|連用テ|連用タ)$/.test(x[1])) x[1] = '基本';
        return x.join('.');
    }
    if (/^V/.test(x[0])) {
        if (x[1] === '仮縮') x[1] = '仮定';
        if (/^未然(ヌ|特殊)$/.test(x[1])) x[1] = '未然';
        if (x[1] === '未然レル' && x[0] !== 'Vs') x[1] = '未然';
        if (x[0] !== 'VH' && x[1] === '体言') x[1] = '基本';
        if (x[2] === 'c' && !/^(基本|連用|連用タ)$/.test(x[1])) x[1] = '未然';
        return x.join('.');
    }
    if (x[0] === 'N' && /^っ/.test(e.w)) return 'N.接尾.一般';
    if (x[0] === '接頭詞') return '接頭詞';
    if (/^N\.(接続詞的|引用文字列|特殊)$/.test(k)) return 'N.特殊';
    if (/^N\.接尾\.(サ変接続|地域|特殊|副詞可能|助数詞|一般)$/.test(k)) return 'N.接尾.一般';
    if (x[0] === '副詞' || x[0] === '感動詞' || x[0] === '接続詞' || x[0] === '連体詞') return x[1] === '助詞類接続' ? '副詞.助' : x[0];
    return k;
};
const cls0 = e => {
    const { pos, d1, d2, ct, cf, w, base } = e,
        f = (cf ?? '')
            .replace(/形|接続/g, '')
            .replace(/命令.*/, '命令')
            .replace(/体言.*/, '体言')
            .replace(/仮定縮約.*/, '仮縮')
            .replace(/文語基本|基本-促音便|現代基本|音便基本/, '基本');
    if (pos === '動詞') {
        if (d1 === '接尾') return 'VS.' + f;
        const g = /^サ変/.test(ct) ? 's' : /^カ変/.test(ct) ? 'k' : /^一段/.test(ct) ? '1' : /五段・[ガナバマ]/.test(ct) ? 'n' : '5';
        return d1 === '非自立' ? `VH.${f}.${/^(て|で|ち|じ|と|ど|る|ん)/.test(w) ? 'c' : 'x'}` : `V${g}.${f}`;
    }
    if (pos === '形容詞') return `${base === 'ない' || base === '無い' ? 'NAI' : 'A'}${d1 === '非自立' ? 'H' : d1 === '接尾' ? 'S' : ''}.${f}`;
    if (pos === '助動詞') return `X.${/特殊・タ$/.test(ct) ? 'た' : base}.${f}`;
    if (pos === '助詞') return `P.${d1.slice(0, 3)}.${w}`;
    if (pos === '名詞') return `N.${d1}${/^(非自立|接尾)$/.test(d1) ? '.' + d2 : ''}`;
    return `${pos}.${d1}`;
};
export const keep = e => {
    const { w, pos, d1, d2 } = e;
    if ((w === '君' && d1 === '接尾') || (w === 'たって' && pos === '副詞') || (/^(往ぬ|去ぬ|いぬ)$/.test(e.base) && pos === '動詞')) return false;
    if (/[^ぁ-ゟァ-ヺー一-鿿々]/.test(w) || (pos === '助詞' && /[ァ-ヺ之]/.test(w)) || /^(記号|フィラー|その他)$/.test(pos) || d1 === '固有名詞')
        return false;
    if (pos === '助詞')
        return !(d1 + d2).includes('連語') && !/^(という|といった|といって|にて|につ|によ|として|とも)$/.test(w) ? w.length <= 4 : /^って$/.test(w);
    if (pos === '名詞' && /^(一般|サ変接続|形容動詞語幹|数|ナイ形容詞語幹)$/.test(d1) && (P(w, 'K') || P(w, 'A'))) return false;
    if (/[はへ]$/.test(w) && w.length > 1 && /[ワエ]$/.test(e.pron) && pos !== '名詞') return false;
    if (/^(本当|ほんと|ほんとう|一緒|いっしょ)に$/.test(w)) return false;
    return !P(w, 'A') || pos !== '名詞';
};
const lexkey = e => [e.pos, e.d1, e.ct, e.base === '*' ? e.w : e.base].join();
// 空格規則：兩個類別之間空不空
export const space = (a, b) => {
    const v = /^(V|A|NAI|X|VS|VH)/,
        [x, y] = [a, b],
        te = /^P\.接続助\.(て|で|ちゃ)$/.test(x),
        cop = /^X\.(だ|です|じゃ)\./.test(x);
    if (y === 'U.-') return false;
    if (/^X\.(だ|です)\./.test(y)) return !/^X\.(だ|です)\.(連用タ|連用|未然)/.test(x);
    if (/^X\.(らしい)/.test(y)) return v.test(x);
    if (/^X\.(ある|らしい|や|なり)/.test(y)) return true;
    if (/^X\./.test(y)) return !(v.test(x) || te || true);
    if (/^VS/.test(y)) return false;
    if (/^VH/.test(y)) return te ? /x$/.test(y) : !/^V/.test(x);
    if (/^NAI/.test(y))
        return !(te || /^(A|NAI|X)[^.]*\..*連用テ/.test(x) || /じゃ$/.test(x) || /^X\.(だ|じゃ)/.test(x) || (/^NAIH/.test(y) && /^V/.test(x)));
    if (/^AH/.test(y)) return !/^V/.test(x);
    if (/^AS/.test(y)) return false;
    if (/^P\.接続助\.(て|で|ば|ちゃ|ながら)$/.test(y)) return !v.test(x) || cop;
    if (/^P\.並立助\.たり$/.test(y)) return false;
    if (/^N\.接尾/.test(y)) return false;
    if (x === '接頭詞') return false;
    if (/^V.\.(連用)$/.test(x) && /^V/.test(y)) return false;
    if (/^A/.test(y) && /^V.\.連用$/.test(x)) return false;
    if (/^(N\.一般|U\.)/.test(x) && /^(N\.一般|U\.)/.test(y)) return true;
    if (/^U\.k1/.test(x) || /^U\.k1/.test(y)) return !(/^U\.[kK]/.test(x) && /^U\.[kK]/.test(y));
    return true;
};
export const build = (extra = []) => {
    const lex = [],
        idx = new Map(),
        dic = new Map(),
        C = new Map(),
        ci = k => C.get(k) ?? (C.set(k, C.size), C.size - 1);
    ci('BOS');
    ci('U.S');
    ci('U.-');
    for (const k of ['U.K1', 'U.k1', 'U.K2', 'U.A', 'U.E', 'U.H1', 'U.H2', 'U.H3']) ci(k);
    const rep = new Map();
    let max = 0;
    const add = e => {
        const k = lexkey(e);
        let j = idx.get(k);
        if (j === undefined) {
            j = lex.length;
            idx.set(k, j);
            lex.push({ k, forms: [], sum: 0 });
        }
        const c = ci(cls(e));
        lex[j].sum += e.c;
        lex[j].forms.push([e.w, c]);
        (rep.get(c) ?? rep.set(c, new Map()).get(c)).set(e.l, (rep.get(c).get(e.l) ?? 0) + 1);
        const a = dic.get(e.w) ?? dic.set(e.w, []).get(e.w);
        if (!a.some(x => x.c === c && x.j === j)) a.push({ w: e.w, j, c, pc: /^P\.(係助詞\.は|格助詞\.へ)$/.test(cls(e)) });
        max = Math.max(max, e.w.length);
    };
    for (const e of rows) if (keep(e)) add(e);
    for (const e of extra) add(e);
    const names = [...C.keys()],
        n = names.length,
        sp = new Uint8Array(n * n);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) sp[a * n + b] = +space(names[a], names[b]);
    // 初值：IPADIC 連接成本取各類別代表 id 的平均
    const U = { BOS: 0, 'U.S': 5 },
        W = names.map((k, c) => (rep.has(c) ? [...rep.get(c)].sort((x, y) => y[1] - x[1]).slice(0, 6) : [[U[k] ?? 1285, 1]]));
    const conn = new Float64Array(n * n);
    for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) {
            let s = 0,
                t = 0;
            for (const [i, x] of W[a])
                for (const [j, y] of W[b]) {
                    s += mat[i * L + j] * x * y;
                    t += x * y;
                }
            conn[a * n + b] = s / t / 1000;
        }
    const wl = new Float64Array(lex.length);
    lex.forEach((l, j) => (wl[j] = l.sum / l.forms.length / 1000));
    const wu = Float64Array.from([4.5, 5, 6, 7.5, 3, 3, 0, 9, 10, 11, 12.5, 14, 15.5, 5]); // K1 K2 K3 K4+ A E S H1..H6
    return { lex, dic, names, n, sp, conn, wl, wu, max };
};
const UK = { S: 6, A: 4, E: 5 };
export const lattice = (M, t) => {
    const N = t.length,
        ks = [...Array(N)].map((_, i) => kind(t[i])),
        at = [];
    const { names } = M,
        ci = (M.ci ??= Object.fromEntries(names.map((k, i) => [k, i])));
    for (let i = 0; i < N; i++) {
        const o = [];
        if (i && /[ーぁぃぅぇぉゃゅょゎ～]/.test(t[i]) && /[ぁ-ヿ]/.test(t[i - 1])) {
            let r = i + 1;
            while (r < N && /[ーぁぃぅぇぉ～]/.test(t[r])) r++;
            at.push([[ci['U.-'], r, -1, 4, false]]);
            continue;
        }
        for (let j = i + 1; j <= Math.min(N, i + M.max); j++) {
            const a = M.dic.get(t.slice(i, j));
            if (a) for (const e of a) o.push([e.c, j, e.j, -1, e.pc]);
        }
        const k = ks[i];
        let r = i + 1;
        while (r < N && ks[r] === k) r++;
        if (k === 'K')
            for (let j = i + 1; j <= Math.min(r, i + 8); j++) o.push([ci[j - i > 1 ? 'U.K2' : 'U.K1'], j, -1, Math.min(j - i, 4) - 1, false]);
        if (k === 'K') o.push([ci['U.k1'], i + 1, -1, 13, false]);
        else if (k === 'H') for (let j = i + 1; j <= Math.min(r, i + 6); j++) o.push([ci['U.H' + Math.min(j - i, 3)], j, -1, 6 + j - i, false]);
        else o.push([ci['U.' + k], r, -1, UK[k], false]);
        at.push(o);
    }
    return at;
};
// 解碼；b 為標籤時只走相容的路（need = true）或加上間隔（aug）
export const decode = (M, t, lat, b, wa, need, aug = 0) => {
    const N = t.length,
        { n, sp, conn, wl, wu } = M,
        end = Array.from({ length: N + 1 }, () => []);
    end[0].push({ c: 0, s: 0, p: null });
    for (let i = 0; i < N; i++) {
        const pr = end[i];
        if (!pr.length) continue;
        const y = b ? b[i] : '-';
        for (const [c, j, l, u, pc] of lat[i]) {
            let bad = 0;
            if (b) {
                for (let k = i + 1; k < j; k++) if (b[k] === '1') bad++;
                for (let k = i; k < j; k++) if (k in wa && wa[k] !== (pc && k === i)) bad++;
                if (need && bad) continue;
            }
            let bs = Infinity,
                bp = null;
            for (const p of pr) {
                let s = p.s + conn[p.c * n + c];
                if (y !== '-' && i) {
                    const g = sp[p.c * n + c];
                    if (g !== +y) {
                        if (need) continue;
                        s -= aug;
                    }
                }
                if (s < bs) {
                    bs = s;
                    bp = p;
                }
            }
            if (bp) end[j].push({ c, s: bs + (l >= 0 ? wl[l] : wu[u]) - bad * aug, p: bp, i, j, l, u, pc });
        }
    }
    let bs = Infinity,
        bp = null;
    for (const p of end[N]) {
        const s = p.s + conn[p.c * n];
        if (s < bs) {
            bs = s;
            bp = p;
        }
    }
    const o = [];
    for (let q = bp; q?.p; q = q.p) o.push(q);
    return bp && o.reverse();
};
export const segment = (M, t) => {
    const o = decode(M, t, lattice(M, t)),
        cuts = [],
        particles = [];
    let p = 0;
    for (const q of o) {
        if (q.i && M.sp[p * M.n + q.c]) cuts.push(q.i);
        if (q.pc) particles.push(q.i);
        p = q.c;
    }
    return { cuts, particles, o };
};
