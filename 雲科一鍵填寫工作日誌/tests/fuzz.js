// Any two builds ≥3.4.0. Fuzz the pure functions exposed by the test hook: identical inputs → identical outputs in both builds.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const load = (path) => {
  const w = new JSDOM('<!doctype html><body></body>', { url: 'https://example.com/' }).window;
  w.matchMedia = () => ({ matches: false });
  const map = new Map([['v3.snoozeUntil', 9e15], ['v3.months', []], ['v3.nextDue', null], ['v3.queue', []]]);
  let api;
  new Function('GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_listValues', 'GM_addValueChangeListener', 'GM_openInTab', 'GM_xmlhttpRequest',
    'location', 'document', 'DOMParser', 'window', '__WORKLOG_TEST__', fs.readFileSync(path, 'utf8'))(
    (k, d) => (map.has(k) ? map.get(k) : d), () => {}, () => {}, () => [...map.keys()], () => 1, () => ({ close() {} }), () => {},
    { hostname: 'example.com', pathname: '/' }, w.document, w.DOMParser, w, (a) => { api = a; });
  return { api, w };
};
const A = load(process.argv[2]);
const B = load(process.argv[3]);
let seed = 12345;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const iso = (y, m, d, h, mi) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:00`;
const counts = {};
let diffs = 0;
const cmp = (name, fa, fb) => {
  counts[name] = (counts[name] ?? 0) + 1;
  let x; let y;
  try { x = JSON.stringify(fa()); } catch (e) { x = `throws ${e.constructor.name}`; }
  try { y = JSON.stringify(fb()); } catch (e) { y = `throws ${e.constructor.name}`; }
  if (x !== y) { diffs++; if (diffs <= 5) console.log('DIFF', name, '\n A', x?.slice(0, 300), '\n B', y?.slice(0, 300)); }
};
for (let i = 0; i < 4000; i++) {
  const y = pick([2026, 2027, 2028]);
  const m = int(1, 12);
  const events = Array.from({ length: int(0, 12) }, () => {
    const em = pick([m - 1, m, m, m, m + 1]);
    const ey = em < 1 ? y - 1 : em > 12 ? y + 1 : y;
    const mm = ((em + 11) % 12) + 1;
    const d = pick([1, 1, 2, int(1, 28), 28, 29, 30, 31].filter((x) => x <= new Date(ey, mm, 0).getDate()));
    const h = pick([0, 8, 9, 12, 13, int(0, 22)]);
    const len = pick([1, 2, 3.5, 4, 5, 8, 9, int(1, 12)]);
    const start = new Date(ey, mm - 1, d, h, pick([0, 0, 30, int(0, 59)]));
    const end = new Date(start.getTime() + len * 3600e3);
    const monthly = rnd() < 0.08;
    return { title: monthly ? `月保:計畫${pick('甲乙')}` : `${pick(['計畫甲-助理', '計畫乙', 'X by Y'])}by${pick('王李')}`, start: iso(start.getFullYear(), start.getMonth() + 1, start.getDate(), start.getHours(), start.getMinutes()),
      end: iso(end.getFullYear(), end.getMonth() + 1, end.getDate(), end.getHours(), end.getMinutes()), backgroundColor: monthly ? '#0a0' : pick([null, null, null, '', '#f00']) };
  });
  const now = new Date(y, m - 1, int(1, 28), int(0, 23), int(0, 59));
  const s = int(1, 1e6);
  const opts = (seedv) => { let t = seedv; return { jitter: rnd() < 0.7, random: () => { t = (t * 48271) % 2147483647; return t / 2147483647; } }; };
  const jit = rnd() < 0.7;
  const mk = () => { let t = s; return { jitter: jit, random: () => { t = (t * 48271) % 2147483647; return t / 2147483647; } }; };
  // ≤3.4.0 exports planEntries; ≥3.5.0 exports planShifts (entries grouped per shift). Compare the flat entry list either way.
  const entriesOf = (api, n) => (api.planEntries ? api.planEntries(events, n, mk()) : api.planShifts(events, n, mk()).flatMap((x) => x.entries));
  cmp('plan entries (Date now)', () => entriesOf(A.api, now), () => entriesOf(B.api, now));
  cmp('plan entries (ms now)', () => entriesOf(A.api, new Date(now.getTime())), () => entriesOf(B.api, now.getTime()));
  if (B.api.planShifts) cmp('shift bounds cover entries', () => true, () => B.api.planShifts(events, now, mk()).every((x) => x.entries.length > 0 && x.entries.every((e) => e.date === x.date && e.plan === x.plan)));
  cmp('pickShifts', () => A.api.pickShifts(events, now), () => B.api.pickShifts(events, now));
  void opts;
  const a = int(0, 1e12); const b = a + int(0, 20) * 1800e3;
  cmp('splitShift', () => A.api.splitShift(a, b), () => B.api.splitShift(a, b));
  const t1 = `${int(0, 25)}:${String(int(0, 61)).padStart(2, '0')}`; const t2 = `${int(0, 25)}:${String(int(0, 61)).padStart(2, '0')}`;
  cmp('hoursOf', () => A.api.hoursOf(t1, t2), () => B.api.hoursOf(t1, t2));
  const raw = pick(['', ' ', '9', '930', '0930', '9:3', '9：30', '9.30', '12:60', '2400', '23:59', 'abc', `${int(0, 30)}${int(0, 70)}`, ` ${int(0, 9)}:${int(0, 9)}${int(0, 9)} `]);
  cmp('parseTime', () => A.api.parseTime(raw), () => B.api.parseTime(raw));
  const tv = `${String(int(0, 23)).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}`; const delta = int(-2000, 2000);
  cmp('addMinutes', () => A.api.addMinutes(tv, delta), () => B.api.addMinutes(tv, delta));
  const dd = new Date(int(0, 2e12));
  cmp('fmtDate', () => A.api.fmtDate(dd), () => B.api.fmtDate(dd));
  cmp('fmtTime', () => A.api.fmtTime(dd), () => B.api.fmtTime(dd));
  const row = { date: '2026/11/05', contractId: pick(['111', null, '']), start: tv, end: t2, desc: pick(['', '  ', '整理"教學"資料&a=1', 'x']) };
  cmp('formBody', () => A.api.formBody(row), () => B.api.formBody(row));
  cmp('problemsOf', () => A.api.problemsOf(row), () => B.api.problemsOf(row));
  cmp('planNameOf', () => A.api.planNameOf(events[0]?.title ?? 'a by b'), () => B.api.planNameOf(events[0]?.title ?? 'a by b'));
}
const html = `<table id="mainTable"><thead><tr><th>契約者</th><th>聘用類別</th><th> 計畫 </th></tr></thead><tbody>
<tr><td>a</td><td>b</td><td>\n 計畫甲 \n</td><td><a href="/x?ContractId=1">a</a></td></tr><tr><td>a</td><td>b</td><td>計畫乙</td><td><a href="/x?ContractId=2">a</a></td></tr></tbody></table>`;
for (const variant of [html, html.replace(' id="mainTable"', ''), html.replace('<th> 計畫 </th>', '<th>名稱</th>'), `<div>x</div>${html.replace(' id="mainTable"', '')}`]) {
  cmp('tableRows', () => A.api.tableRows(new A.w.DOMParser().parseFromString(variant, 'text/html')), () => B.api.tableRows(new B.w.DOMParser().parseFromString(variant, 'text/html')));
}
console.log(Object.entries(counts).map(([k, v]) => `${k} ×${v}`).join(', '));
console.log(diffs ? `${diffs} DIFFERENCES` : 'ALL IDENTICAL');
process.exit(diffs ? 1 : 0);
