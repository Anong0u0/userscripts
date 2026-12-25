// 讀原始 IPADIC：詞條、連接成本、字種
import fs from 'node:fs';
const D = new URL('node_modules/mecab-ipadic-seed/lib/dict/', import.meta.url);
const read = f => fs.readFileSync(new URL(f, D), 'utf8').split('\n').filter(Boolean);
export const rows = fs
    .readdirSync(D)
    .filter(f => f.endsWith('.csv'))
    .flatMap(read)
    .map(l => {
        const c = l.split(',');
        return {
            w: c[0],
            l: +c[1],
            r: +c[2],
            c: +c[3],
            pos: c[4],
            d1: c[5],
            d2: c[6],
            d3: c[7],
            ct: c[8],
            cf: c[9],
            base: c[10],
            read: c[11],
            pron: c[12],
        };
    });
const M = read('matrix.def');
const [R, L] = M[0].split(' ').map(Number);
export const mat = new Int16Array(R * L);
for (let i = 1; i < M.length; i++) {
    const [a, b, c] = M[i].split(' ');
    mat[a * L + +b] = c;
}
export { L, R };
export const kind = c =>
    /[一-鿿㐀-䶿々〆ヶ]/.test(c) ? 'K' : /[ぁ-ゟ]/.test(c) ? 'H' : /[ァ-ヿ]/.test(c) ? 'A' : /[0-9０-９A-Za-zＡ-Ｚａ-ｚ'’]/.test(c) ? 'E' : 'S';
