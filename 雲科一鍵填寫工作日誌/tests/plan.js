// Planner equivalence: drive the old (3.4.0 table) and new (3.5.0 fused) planner through the same user intents with the same
// seeded Math.random / crypto / clock, then compare what each build writes: v3.queue (all fields), v3.prefs, v3.months, v3.nextDue,
// every request, and the enqueue toast. Each intent has one implementation per planner UI (3.4.0 table / 3.5.0 fused); the UI is detected per build,
// so any two builds ≥3.4.0 can be compared (e.g. 3.5.0 vs a 3.5.x fix).
const { JSDOM } = require('jsdom');
const fs = require('fs');
const [A_PATH, B_PATH] = process.argv.slice(2);
const SRC = { A: fs.readFileSync(A_PATH, 'utf8'), B: fs.readFileSync(B_PATH, 'utf8') };
const ORIGIN = 'https://webapp.yuntech.edu.tw';
const fillOpts = ['2026/11/08,111111', '2026/11/05,111111', '2026/11/03,111111', '2026/11/02,111111'];
const createHTML = (opts) => `<!doctype html><html><body><div id="page-wrapper"><form action="/workstudy/StudWorkRecord/ApplyAction" method="post">
<select name="DateContract">${opts.map((o) => `<option value="${o}">x</option>`).join('')}</select></form><div id="last">w</div></div></body></html>`;
const listHTML = '<!doctype html><html><body><div id="page-wrapper"><div>head</div><div id="list">table here</div></div></body></html>';
const recHTML = `<table id="mainTable"><thead><tr><th>契約者</th><th>聘用類別</th><th>計畫</th><th>a</th></tr></thead>
<tbody><tr><td>x</td><td>x</td><td>計畫甲-助理</td><td><a href="/workstudy/StudWorkRecord/WorkRecordList?ContractId=111111&Month=2026/11/1">a</a></td></tr>
<tr><td>x</td><td>x</td><td>計畫乙</td><td><a href="/workstudy/StudWorkRecord/WorkRecordList?ContractId=333333&Month=2026/11/1">a</a></td></tr></tbody></table>`;
const conHTML = `<table id="mainTable"><thead><tr><th>開始日期</th><th>結束日期</th><th>計畫名稱</th></tr></thead>
<tbody><tr><td>x</td><td>x</td><td>計畫甲-助理</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=222">a</a></td></tr>
<tr><td>x</td><td>x</td><td>計畫乙</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=444">a</a></td></tr></tbody></table>`;
const jobText = { 222: '一、工作內容：\r\n    整理"教學"資料 \r\n二、其他', 444: '一、工作內容：\r\n    櫃台服務與資料建檔超過二十個字的描述會被截斷\r\n' };
const ev = (title, d, s, e, bg = null) => ({ title, start: `2026-11-${d}T${s}:00`, end: `2026-11-${d}T${e}:00`, backgroundColor: bg });
// entries order (index → segment):
// 0 11/02 甲 10–12 (done in store) · 1 11/03 甲 13–17 · 2,3 11/05 乙 12–16,17–21 · 4,5 11/08 甲 08–12,13–17 · 6 11/09 丙 09–12 (no contract)
// 7,8 11/12 甲 13–17,18–20 · 9 11/20 乙 18–22
const cal = [
  ev('計畫甲-助理by王', '02', '10:00', '12:00'), ev('計畫甲-助理by王', '03', '13:00', '17:00'), ev('計畫乙by李', '05', '12:00', '21:00'),
  ev('計畫甲-助理by王', '08', '08:00', '17:00'), ev('計畫丙by陳', '09', '09:00', '12:00'), ev('假日', '11', '00:00', '23:59', '#f00'),
  ev('計畫甲-助理by王', '12', '13:00', '20:00'), ev('計畫乙by李', '20', '18:00', '22:00'),
  { title: '計畫丙by陳', start: '2026-10-30T09:00:00', end: '2026-10-30T12:00:00', backgroundColor: null },
];
const calMonthly = [{ title: '月保:計畫甲-助理', start: '2026-11-03T08:00:00', end: '2026-11-03T17:00:00', backgroundColor: '#0a0' }];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const doneItem = { id: 'd1', key: '2026/11/02|計畫甲-助理|10:00', plan: '計畫甲-助理', contractId: '111111', date: '2026/11/02', start: '09:57', end: '12:04',
  desc: '已送出的內容', status: 'done', error: null, at: T(2026, 11, 2, 12, 5) };
const oldPending = { ...doneItem, id: 'p1', key: '2026/11/20|計畫乙|18:00', plan: '計畫乙', date: '2026/11/20', status: 'pending', at: null, desc: '舊排程' };
const octItem = { ...doneItem, id: 'o1', key: '2026/10/30|計畫丙|09:00', date: '2026/10/30', status: 'pending', at: null };

function run(which, { href, now, store, seed = 1, cal: calendar = cal, createOk = true }) {
  const dom = new JSDOM(href.includes('/Create') ? createHTML(fillOpts) : listHTML, { url: href, pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.matchMedia = () => ({ matches: false });
  const RD = w.Date; const t = now;
  class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const FakeMath = Object.create(Math); FakeMath.random = rnd;
  let c = 7; const crypto = { getRandomValues: (arr) => { for (let i = 0; i < arr.length; i++) { c = (c * 48271) % 2147483647; arr[i] = c; } return arr; } };
  const map = new Map(Object.entries(JSON.parse(JSON.stringify(store))));
  const trace = { req: [] };
  const GM = {
    GM_getValue: (k, d) => (map.has(k) ? JSON.parse(JSON.stringify(map.get(k))) : d),
    GM_setValue: (k, v) => map.set(k, JSON.parse(JSON.stringify(v))),
    GM_deleteValue: (k) => map.delete(k), GM_listValues: () => [...map.keys()],
    GM_addValueChangeListener: () => 1, GM_openInTab: () => ({ close() {} }),
    GM_xmlhttpRequest: (d) => {
      const u = new URL(d.url);
      trace.req.push(`${d.method} ${u.pathname}${u.search} ${d.data ?? ''}`);
      let text = ''; let status = 200;
      if (u.pathname.endsWith('/StudWorkRecord/ContractList')) text = recHTML;
      else if (u.pathname.endsWith('/Stud/ContractList')) text = conHTML;
      else if (u.pathname.endsWith('/JobContractInfo')) text = jobText[u.searchParams.get('ApplyId')] ?? '';
      else if (u.pathname.endsWith('/CalendarData')) text = JSON.stringify(calendar);
      else if (u.pathname.endsWith('/Create') && createOk) text = createHTML(fillOpts);
      else status = 404;
      setTimeout(() => d.onload({ status, finalUrl: d.url, responseText: text }), 1);
    },
  };
  const loc = new URL(href);
  const location = { hostname: loc.hostname, pathname: loc.pathname, href, replace() {} };
  const console = { warn() {}, log() {}, error() {} };
  new Function(...Object.keys(GM), 'location', 'Date', 'Math', 'document', 'DOMParser', 'crypto', 'window', 'console', '__WORKLOG_TEST__', SRC[which])(
    ...Object.values(GM), location, FD, FakeMath, w.document, w.DOMParser, crypto, w, console, () => {});
  const root = () => w.document.querySelector('[data-yt-worklog=panel]').shadowRoot;
  const toasts = () => [...(w.document.querySelector('[data-yt-worklog=toasts]')?.shadowRoot.querySelectorAll('.toast') ?? [])].map((el) => el.textContent);
  return { w, map, trace, root, toasts };
}

const button = (root, prefix) => [...root.querySelectorAll('button')].find((b) => b.textContent.startsWith(prefix));
const fire = (w, el, type, init) => el.dispatchEvent(type === 'keydown' ? new w.KeyboardEvent(type, { bubbles: true, ...init }) : new w.Event(type, { bubbles: true }));
// One implementation of each user intent per planner UI. i = entry index (see table above).
const UI = {
  table: {
    row: (p, i) => p.root().querySelectorAll('tbody tr')[i],
    toggleSeg(p, i) { this.row(p, i).querySelector('input[type=checkbox]').click(); },
    toggleShift(p, ...is) { for (const i of is) this.toggleSeg(p, i); },
    toggleDay(p, ...is) { this.toggleShift(p, ...is); },
    time(p, i, field, value) { const el = this.row(p, i).querySelector(`input[data-col=${field}]`); el.focus(); el.value = value; fire(p.w, el, 'input'); fire(p.w, el, 'blur'); },
    arrow(p, i, field, init) { const el = this.row(p, i).querySelector(`input[data-col=${field}]`); fire(p.w, el, 'keydown', init); },
    planDesc(p, is, text) { for (const i of is) { const el = this.row(p, i).querySelector('input.text'); el.value = text; fire(p.w, el, 'input'); } },
    shiftDesc(p, is, text) { this.planDesc(p, is, text); },
    jitter(p) { [...p.root().querySelectorAll('.toolbar label')].find((l) => l.textContent.includes('隨機偏移')).querySelector('input').click(); },
  },
  fused: {
    seg: (p, i) => p.root().querySelectorAll('.srow .seg')[i],
    toggleSeg(p, i) { this.seg(p, i).querySelector('.chk').click(); },
    toggleShift(p, i) { this.seg(p, i).closest('.srow').querySelector(':scope > .chk').click(); },
    toggleDay(p, i) { const date = this.seg(p, i).closest('.srow').querySelector('.dnum b').textContent; [...p.root().querySelectorAll('.cday.has')].find((b) => b.firstChild.textContent === date).click(); },
    time(p, i, field, value) { const el = this.seg(p, i).querySelector(`.tf[data-field=${field}]`); el.focus(); el.value = value; fire(p.w, el, 'input'); fire(p.w, el, 'blur'); },
    arrow(p, i, field, init) { const el = this.seg(p, i).querySelector(`.tf[data-field=${field}]`); el.focus(); fire(p.w, el, 'keydown', init); el.blur(); },
    planDesc(p, plan, text) { const el = p.root().querySelector(`.pcard input[aria-label="${plan} 工作內容"]`); el.value = text; fire(p.w, el, 'input'); },
    shiftDesc(p, i, text) { this.seg(p, i).closest('.srow').querySelector('.pen').click(); const el = this.seg(p, i).closest('.srow').querySelector('.content input'); el.value = text; fire(p.w, el, 'blur'); },
    jitter(p) { p.root().querySelector('.switch input').click(); },
  },
};
const NOW = T(2026, 11, 8, 17);
const base = { 'v3.queue': [doneItem, oldPending, octItem], 'v3.months': ['2026/11', '2026/10'], 'v3.nextDue': T(2026, 10, 30, 12, 1), 'v3.snoozeUntil': T(2027, 1, 1) };
const page = { create: `${ORIGIN}/workstudy/StudWorkRecord/Create`, list: `${ORIGIN}/workstudy/StudWorkRecord/ContractList?date=2026/11/8` };

// Each scenario: options + steps(ui, p) using per-build intent implementations. Steps return nothing; the harness snapshots before/after 排入.
const SCENARIOS = {
  'default (exclude 丙 which has no contract)': { steps: (ui, p) => { ui.toggleShift(p, 6); } },
  'jitter off': { steps: (ui, p) => { ui.jitter(p); ui.toggleShift(p, 6); } },
  'jitter off → on (RNG consumed again)': { steps: (ui, p) => { ui.jitter(p); ui.jitter(p); ui.toggleShift(p, 6); } },
  'exclude a day via calendar / both rows': { steps: (ui, p) => { if (ui === UI.table) ui.toggleDay(p, 4, 5); else ui.toggleDay(p, 4); ui.toggleShift(p, 6); } },
  'exclude one segment of a split shift': { steps: (ui, p) => { ui.toggleSeg(p, 8); ui.toggleShift(p, 6); } },
  'edit times: type 930, Shift+↑ on end': { steps: (ui, p) => { ui.time(p, 4, 'start', '930'); ui.arrow(p, 8, 'end', { key: 'ArrowUp', shiftKey: true }); ui.time(p, 9, 'end', '2215'); ui.toggleShift(p, 6); } },
  'invalid typed time (25:00) then valid': { steps: (ui, p) => { ui.time(p, 7, 'start', '25:00'); ui.time(p, 7, 'start', '13:20'); ui.toggleShift(p, 6); } },
  'change one plan’s content': { steps: (ui, p) => { if (ui === UI.table) ui.planDesc(p, [9], ' 櫃台值班 '); else ui.planDesc(p, '計畫乙', ' 櫃台值班 '); ui.toggleShift(p, 6); } },
  'override one shift’s content': { steps: (ui, p) => { if (ui === UI.table) ui.shiftDesc(p, [7, 8], '整理會議紀錄'); else ui.shiftDesc(p, 7, '整理會議紀錄'); ui.toggleShift(p, 6); } },
  'blocked: 丙 left in → 排入 disabled': { steps: () => {}, blocked: true },
  '11/12 18:00: include late 11/03 and unlisted 11/05': { now: T(2026, 11, 12, 18), steps: (ui, p) => { if (ui === UI.table) ui.toggleShift(p, 2, 3); else ui.toggleShift(p, 2); ui.toggleShift(p, 1); } },
  'fillable unreadable (Create 404) on ContractList page': { href: page.list, createOk: false, steps: (ui, p) => { ui.toggleShift(p, 6); } },
  '月保 calendar': { cal: calMonthly, steps: () => {} },
  '月保, Dec (1st is a Tuesday)': { now: T(2026, 12, 8, 17), cal: [{ ...calMonthly[0], start: '2026-12-02T08:00:00', end: '2026-12-02T17:00:00' }], steps: () => {} },
};

const NORMALIZE = [[/筆待送出：/g, '筆已到期：', 'toast copy 已到期 → 待送出 (intentional)']];
const used = new Set();
const norm = (text) => NORMALIZE.reduce((acc, [re, rep, label]) => { const out = acc.replace(re, rep); if (out !== acc) used.add(label); return out; }, text);

async function play(which, sc) {
  const p = run(which, { href: sc.href ?? page.create, now: sc.now ?? NOW, store: base, seed: 11, cal: sc.cal ?? cal, createOk: sc.createOk ?? true });
  await sleep(20);
  button(p.root(), '規劃').click();
  await sleep(80);
  sc.steps(p.root().querySelector('.body.plan') ? UI.fused : UI.table, p);
  const btn = button(p.root(), '排入');
  const before = { button: btn.textContent, disabled: btn.disabled };
  btn.click();
  await sleep(20);
  const get = (k) => JSON.stringify(p.map.get(k) ?? null);
  return {
    ...before,
    queue: JSON.stringify(p.map.get('v3.queue')), prefs: get('v3.prefs'), months: get('v3.months'), nextDue: get('v3.nextDue'),
    keys: JSON.stringify([...p.map.keys()].sort()), req: p.trace.req.join('\n'), toast: norm(p.toasts().join(' | ')),
    queued: (p.map.get('v3.queue') ?? []).length,
  };
}

(async () => {
  let fails = 0; let fields = 0;
  for (const [name, sc] of Object.entries(SCENARIOS)) {
    const a = await play('A', sc);
    const b = await play('B', sc);
    const diffs = Object.keys(a).filter((k) => { fields++; return a[k] !== b[k]; });
    if (sc.blocked && !(a.disabled && b.disabled)) diffs.push('expected disabled');
    console.log(`${diffs.length ? 'DIFF' : 'SAME'} ${name} — ${a.button}${a.disabled ? ' (disabled)' : ''}, queue ${a.queued} items${diffs.length ? ` → ${diffs.join(', ')}` : ''}`);
    for (const k of diffs.slice(0, 2)) { console.log('   A:', String(a[k]).slice(0, 600)); console.log('   B:', String(b[k]).slice(0, 600)); }
    if (diffs.length) fails++;
  }
  console.log(`\n${Object.keys(SCENARIOS).length} scenarios, ${fields} compared fields, ${fails} with differences`);
  console.log('normalizations applied:', [...used].join('; ') || 'none');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
