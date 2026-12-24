// Differential test: run identical scenarios against two builds and compare every observable output.
// Observables: GM storage, requests (method+path+body), tabs, redirects, console.warn, toast layer DOM, panel DOM.
// Randomness (Math.random, crypto) and the clock are seeded/fixed per scenario so both builds see the same inputs.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const [A_PATH, B_PATH] = process.argv.slice(2);
const SRC = { A: fs.readFileSync(A_PATH, 'utf8'), B: fs.readFileSync(B_PATH, 'utf8') };
const ORIGIN = 'https://webapp.yuntech.edu.tw';
const createHTML = `<!doctype html><html><body><div id="page-wrapper"><form action="/workstudy/StudWorkRecord/ApplyAction" method="post">
<select name="DateContract"><option value="2026/11/05,111111">x</option><option value="2026/11/03,111111">x</option><option value="2026/11/02,111111">x</option></select></form><div id="last">w</div></div></body></html>`;
const listHTML = '<!doctype html><html><body><div id="page-wrapper"><div>head</div><div id="list">table here</div></div></body></html>';
const recHTML = `<table id="mainTable"><thead><tr><th>契約者</th><th>聘用類別</th><th>計畫</th><th>a</th></tr></thead>
<tbody><tr><td>x</td><td>x</td><td>
            計畫甲-助理
        </td><td><a href="/workstudy/StudWorkRecord/WorkRecordList?ContractId=111111&Month=2026/11/1">a</a></td></tr>
<tr><td>x</td><td>x</td><td>計畫乙</td><td><a href="/workstudy/StudWorkRecord/WorkRecordList?ContractId=333333&Month=2026/11/1">a</a></td></tr></tbody></table>`;
const conHTML = `<table id="mainTable"><thead><tr><th>開始日期</th><th>結束日期</th><th>計畫名稱</th></tr></thead>
<tbody><tr><td>x</td><td>x</td><td>計畫甲-助理</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=222">a</a></td></tr>
<tr><td>x</td><td>x</td><td>計畫乙</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=444">a</a></td></tr><tr><td colspan="4">合計</td></tr></tbody></table>`;
const jobText = { 222: '一、工作內容：\r\n    整理"教學"資料\r\n二、其他', 444: '一、工作內容：\r\n    櫃台服務與資料建檔超過二十個字的描述會被截斷\r\n' };
const calNormal = [
  { title: '計畫甲-助理by王', start: '2026-11-02T10:00:00', end: '2026-11-02T12:00:00', backgroundColor: null },
  { title: '計畫甲-助理by王', start: '2026-11-03T13:00:00', end: '2026-11-03T17:00:00', backgroundColor: null },
  { title: '計畫乙by李', start: '2026-11-05T12:00:00', end: '2026-11-05T21:00:00', backgroundColor: null },
  { title: '計畫甲-助理by王', start: '2026-11-12T13:00:00', end: '2026-11-12T20:00:00', backgroundColor: null },
  { title: '假日', start: '2026-11-11T00:00:00', end: '2026-11-11T23:59:00', backgroundColor: '#f00' },
  { title: '計畫丙by陳', start: '2026-10-30T09:00:00', end: '2026-10-30T12:00:00', backgroundColor: null },
];
const calMonthly = [{ title: '月保:計畫甲-助理', start: '2026-11-03T08:00:00', end: '2026-11-03T17:00:00', backgroundColor: '#0a0' }];
const ssoPage = '<!doctype html><body><form><input name=u><input type=password></form></body>';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

function run(which, { href, now, store, loggedIn = true, sso = null, html, seed = 1, cal = calNormal, net = 'ok', postReply = '<div>填寫完成</div>' }) {
  const session = { in: loggedIn };
  const isLog = href.includes('/workstudy/StudWorkRecord');
  const dom = new JSDOM(html ?? (isLog ? createHTML : '<!doctype html><body>other</body>'), { url: href, pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.matchMedia = () => ({ matches: false });
  const RD = w.Date; let t = now;
  class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const FakeMath = Object.create(Math); FakeMath.random = rnd;
  let c = 7; const crypto = { getRandomValues: (arr) => { for (let i = 0; i < arr.length; i++) { c = (c * 48271) % 2147483647; arr[i] = c; } return arr; } };
  const map = store;
  const trace = { req: [], tabs: [], replace: [], warn: [] };
  const GM = {
    GM_getValue: (k, d) => (map.has(k) ? JSON.parse(JSON.stringify(map.get(k))) : d),
    GM_setValue: (k, v) => map.set(k, JSON.parse(JSON.stringify(v))),
    GM_deleteValue: (k) => map.delete(k), GM_listValues: () => [...map.keys()],
    GM_addValueChangeListener: () => 1,
    GM_openInTab: (u, opt) => {
      trace.tabs.push(`${opt.active ? 'active' : 'bg'} ${u}`);
      if (opt.active === false && sso) setTimeout(() => {
        if (sso === 'valid') { session.in = true; map.delete('v3.login'); }
        if (sso === 'needs') map.set('v3.login', { ...map.get('v3.login'), needsLogin: true });
      }, 300);
      return { close() { trace.tabs.push('closed'); } };
    },
    GM_xmlhttpRequest: (d) => {
      const u = new URL(d.url);
      trace.req.push(`${d.method} ${u.pathname}${u.search} ${d.data ?? ''}`);
      if (net === 'down') { setTimeout(() => d.onerror({}), 1); return; }
      let text = ''; let finalUrl = d.url; let status = 200;
      if (!session.in) finalUrl = ORIGIN + '/YuntechSSO/Account/Login';
      else if (d.method === 'POST') text = typeof postReply === 'function' ? postReply(d.data) : postReply;
      else if (u.pathname.endsWith('/StudWorkRecord/ContractList')) text = recHTML;
      else if (u.pathname.endsWith('/Stud/ContractList')) text = conHTML;
      else if (u.pathname.endsWith('/JobContractInfo')) text = jobText[u.searchParams.get('ApplyId')] ?? '';
      else if (u.pathname.endsWith('/CalendarData')) text = JSON.stringify(cal);
      else if (u.pathname.endsWith('/Create')) text = createHTML;
      else status = 404;
      setTimeout(() => d.onload({ status, finalUrl, responseText: text }), 1);
    },
  };
  const loc = new URL(href);
  const location = { hostname: loc.hostname, pathname: loc.pathname, href, replace: (u) => trace.replace.push(u) };
  const console = { warn: (...a) => trace.warn.push(a.map((x) => (x instanceof Error ? `Error:${x.message}` : String(x))).join(' ')), log() {}, error() {} };
  let api;
  const f = new Function(...Object.keys(GM), 'location', 'Date', 'Math', 'document', 'DOMParser', 'crypto', 'window', 'console', '__WORKLOG_TEST__', SRC[which]);
  f(...Object.values(GM), location, FD, FakeMath, w.document, w.DOMParser, crypto, w, console, (a) => { api = a; });
  const shadow = (sel) => w.document.querySelector(sel)?.shadowRoot ?? null;
  return { w, map, trace, api, shadow, setNow: (v) => { t = v; } };
}

// DOM snapshot without <style> (CSS is compared by pixel diff). Normalizations are listed and reported.
const LEGEND = { '#1E7B4E': 'var(--ok)', '#E8ECFA': 'var(--tint)', '#FFE27A': 'var(--due)', '#C23A2B': 'var(--bad)' };
const NORMALIZE = [
  [/ class=""/g, '', 'empty class attribute (button without kind)'],
  [/待送出/g, '已到期', 'queue wording 已到期 → 待送出 (intentional)'],
  [/立即送出 (\d+) 筆日誌？/g, '立即送出 $1 筆已到期日誌？', 'confirm title (intentional)'],
  [/立即送出 (\d+) 筆</g, '立即送出已到期 $1 筆<', 'send-now button text (intentional)'],
  [/--c:(#[0-9A-F]{6})/g, (_, hex) => `--c:${LEGEND[hex] ?? hex}`, 'legend colour literal ↔ CSS variable'],
];
const used = new Set();
function domOf(root) {
  if (!root) return null;
  let html = [...root.children].filter((el) => el.tagName !== 'STYLE').map((el) => el.outerHTML).join('\n');
  for (const [re, rep, label] of NORMALIZE) { const before = html; html = html.replace(re, rep); if (before !== html) used.add(label); }
  return html;
}
function observe(p) {
  return {
    store: JSON.stringify([...p.map.entries()].sort(([a], [b]) => a.localeCompare(b))),
    req: p.trace.req.join('\n'), tabs: p.trace.tabs.join('\n'), replace: p.trace.replace.join('\n'), warn: p.trace.warn.join('\n'),
    toasts: domOf(p.shadow('[data-yt-worklog=toasts]')), panel: domOf(p.shadow('[data-yt-worklog=panel]')),
    panelAfter: p.w.document.querySelector('[data-yt-worklog=panel]')?.previousElementSibling?.outerHTML.slice(0, 60) ?? null,
  };
}

const click = (root, text) => {
  const b = [...root.querySelectorAll('button')].find((x) => x.textContent.startsWith(text));
  if (!b) throw new Error(`button not found: ${text}`);
  b.click();
};
const toastRoot = (p) => p.shadow('[data-yt-worklog=toasts]');
const panelRoot = (p) => p.shadow('[data-yt-worklog=panel]');

const NOW = T(2026, 11, 8, 17);
const plan = (date, start, end, extra = {}) => ({ id: `id-${date}-${start}`, key: `${date}|計畫甲-助理|${start}`, plan: '計畫甲-助理', contractId: '111111', date, start, end,
  desc: '整理資料', status: 'pending', error: null, at: null, ...extra });
const queueStore = (items) => ({ 'v3.queue': items, 'v3.months': [...new Set(items.map((i) => i.date.slice(0, 7)))], 'v3.nextDue': T(2026, 11, 2, 12, 1) });
const legacy = {
  workQueue: [
    { state: '🕐待填寫', planName: '計畫甲-助理', date: '2026/11/06', start: '09:56', end: '12:03', hour: '2', desc: 'x"y' },
    { state: '✅填寫完成', planName: '計畫甲-助理', date: '2026/11/04', start: '09:56', end: '12:03', hour: '2', desc: 'done', fillTime: '2026/11/4 下午12:04:00' },
    { state: '❌填寫錯誤', planName: '計畫乙', date: '2026/11/03', start: '13:00', end: '17:00', hour: '4', desc: 'bad', errorMessage: '已有紀錄' },
    { state: '🕐待填寫', planName: '計畫丁', date: '2026/11/20', start: '09:00', end: '12:00', hour: '3', desc: 'future' },
  ],
  workQueueTimeout: T(2026, 12, 1), SCRIPT_CONTROL_STATE: null, dont_notify: 0,
  '計畫甲-助理': { id: '111111', desc: 'x', timeout: T(2026, 12, 1) }, 計畫乙: { id: '333333', desc: 'y', timeout: T(2026, 12, 1) },
};
const mixed = [
  plan('2026/11/02', '10:00', '12:00', { status: 'done', at: T(2026, 11, 2, 12, 3) }),
  plan('2026/11/03', '13:00', '17:00', { status: 'error', error: '該時段已有工作紀錄', at: T(2026, 11, 3, 17, 2) }),
  plan('2026/11/05', '12:00', '16:00'),
  plan('2026/11/06', '09:00', '12:00', { status: 'sending', at: T(2026, 11, 8, 16, 59) }),
  plan('2026/10/29', '09:00', '12:00'),
  plan('2026/11/12', '13:00', '17:00'),
  plan('2026/11/30', '09:00', '12:00'),
];

// Each scenario is (which) => observable snapshots[]; the same steps run on both builds.
const SCENARIOS = {
  'fresh install, other site: nag': async (v) => { const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map() }); await sleep(10); return [observe(p)]; },
  'nag → 前往規劃 (no panel: force login + tab)': async (v) => { const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map() }); click(toastRoot(p), '前往規劃'); await sleep(10); return [observe(p)]; },
  'nag → 延後一天': async (v) => { const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map() }); click(toastRoot(p), '延後一天'); await sleep(10); return [observe(p)]; },
  'nag → 本月不再提醒 → 取消 → 確定': async (v) => {
    const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map() });
    click(toastRoot(p), '本月不再提醒'); await sleep(5); const a = observe(p);
    click(toastRoot(p).querySelector('.dialog'), '取消'); await sleep(500); const b = observe(p);
    click(toastRoot(p), '本月不再提醒'); await sleep(5); click(toastRoot(p).querySelector('.dialog'), '確定'); await sleep(500);
    return [a, b, observe(p)];
  },
  'nag across month end (11/30 23:59 → snooze clicked 12/01 00:00)': async (v) => {
    const p = run(v, { href: 'https://example.com/', now: T(2026, 11, 30, 23, 59), store: new Map() });
    p.setNow(T(2026, 12, 1, 0, 0)); click(toastRoot(p), '本月不再提醒'); await sleep(5); click(toastRoot(p).querySelector('.dialog'), '確定'); await sleep(500);
    return [observe(p)];
  },
  'legacy 2.x migration + due send': async (v) => { const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map(Object.entries(legacy)) }); await sleep(900); return [observe(p)]; },
  'legacy stuck in login state': async (v) => { const p = run(v, { href: 'https://news.example.com/', now: NOW, store: new Map(Object.entries({ ...legacy, SCRIPT_CONTROL_STATE: 'checking_login' })) }); await sleep(20); return [observe(p)]; },
  'mixed queue, logged in, other site: stale/expired/due/send': async (v) => { const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map(Object.entries(queueStore(mixed))) }); await sleep(900); return [observe(p)]; },
  'POST rejected with reason': async (v) => {
    const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map(Object.entries(queueStore([plan('2026/11/05', '12:00', '16:00')]))),
      postReply: '<div class="alert"><button>×</button> 該日期不在可填寫範圍 </div>' });
    await sleep(700); return [observe(p)];
  },
  'missing contractId → loads contracts / noContract': async (v) => {
    const items = [plan('2026/11/05', '12:00', '16:00', { contractId: null }), plan('2026/11/06', '09:00', '12:00', { contractId: null, plan: '不存在的計畫' })];
    const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map(Object.entries(queueStore(items))) }); await sleep(900); return [observe(p)];
  },
  'logged out, SSO valid → background login → send': async (v) => { const p = run(v, { href: 'https://example.com/', now: NOW, store: new Map(Object.entries(queueStore([plan('2026/11/05', '12:00', '16:00')]))), loggedIn: false, sso: 'valid' }); await sleep(450); const a = observe(p); await sleep(1300); return [a, observe(p)]; },
  'logged out, needs login → force → redirect → SSO page → workstudy': async (v) => {
    const store = new Map(Object.entries(queueStore([plan('2026/11/05', '12:00', '16:00')])));
    const p = run(v, { href: 'https://example.com/', now: NOW, store, loggedIn: false, sso: 'needs' }); await sleep(1500);
    const q = run(v, { href: 'https://news.example.com/x', now: NOW + 60_000, store });
    const r = run(v, { href: `${ORIGIN}/YuntechSSO/Account/Login?ReturnUrl=x`, now: NOW + 60_000, store, html: ssoPage });
    const s = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/ContractList`, now: NOW + 120_000, store, html: listHTML }); await sleep(900);
    return [observe(p), observe(q), observe(r), observe(s)];
  },
  'auto flow: other site untouched, SSO form reports needsLogin': async (v) => {
    const store = new Map(Object.entries({ ...queueStore([plan('2026/11/05', '12:00', '16:00')]), 'v3.login': { mode: 'auto', until: NOW + 30_000 } }));
    const a = run(v, { href: 'https://example.com/', now: NOW, store }); await sleep(10);
    const b = run(v, { href: `${ORIGIN}/YuntechSSO/Account/Login`, now: NOW, store, html: ssoPage }); await sleep(10);
    return [observe(a), observe(b)];
  },
  'network down → cooldown → next page skips': async (v) => {
    const store = new Map(Object.entries(queueStore([plan('2026/11/05', '12:00', '16:00')])));
    const a = run(v, { href: 'https://example.com/', now: NOW, store, net: 'down' }); await sleep(500);
    const b = run(v, { href: 'https://example.org/', now: NOW + 60_000, store, net: 'down' }); await sleep(500);
    const c = run(v, { href: 'https://example.net/', now: NOW + 180_000, store, net: 'down' }); await sleep(500);
    return [observe(a), observe(b), observe(c)];
  },
  'log page (Create): queue view, retry, clear': async (v) => {
    const store = new Map(Object.entries({ ...queueStore(mixed), 'v3.nextDue': T(2026, 11, 30, 12, 1) }));
    const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/Create`, now: NOW, store }); await sleep(20); const a = observe(p);
    click(panelRoot(p), '重試失敗'); await sleep(5); const b = observe(p);
    click(panelRoot(p), '清空佇列'); await sleep(5); click(toastRoot(p).querySelector('.dialog'), '清空佇列'); await sleep(500);
    return [a, b, observe(p)];
  },
  'log page (ContractList): panel anchor + send now': async (v) => {
    const store = new Map(Object.entries({ ...queueStore([plan('2026/11/05', '12:00', '16:00'), plan('2026/11/20', '09:00', '12:00')]), 'v3.retryAfter': NOW + 60_000 }));
    const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/ContractList?date=2026/11/8`, now: NOW, store, html: listHTML }); await sleep(20); const a = observe(p);
    click(panelRoot(p), '立即送出'); await sleep(5); click(toastRoot(p).querySelector('.dialog'), '立即送出'); await sleep(900);
    return [a, observe(p)];
  },
  'planner: jitter, edits, enqueue': async (v) => {
    const store = new Map(Object.entries(queueStore([plan('2026/11/02', '10:00', '12:00', { status: 'done', key: '2026/11/02|計畫甲-助理|10:00' })])));
    const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/Create`, now: NOW, store, seed: 11 }); await sleep(20);
    click(panelRoot(p), '規劃'); await sleep(80); const a = observe(p);
    const root = panelRoot(p);
    const box = [...root.querySelectorAll('.toolbar label')].find((l) => l.textContent.includes('隨機偏移')).querySelector('input');
    box.click(); await sleep(5); const b = observe(p);
    box.click(); await sleep(5);
    const bulk = root.querySelector('input[aria-label=統一工作內容]'); bulk.value = '統一內容'; click(root, '套用到已選'); await sleep(5);
    const first = root.querySelector('input[data-col=start]:not(:disabled)'); first.value = '25:00'; first.dispatchEvent(new p.w.Event('input')); first.dispatchEvent(new p.w.Event('blur'));
    const c = observe(p);
    first.value = '9'; first.dispatchEvent(new p.w.Event('blur'));
    root.querySelector('thead input[type=checkbox]').click(); await sleep(5);
    root.querySelector('thead input[type=checkbox]').click(); await sleep(5);
    click(root, '排入'); await sleep(20);
    return [a, b, c, observe(p)];
  },
  'planner: 月保 calendar': async (v) => { const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/Create`, now: NOW, store: new Map(), cal: calMonthly }); await sleep(20); click(panelRoot(p), '規劃'); await sleep(80); return [observe(p)]; },
  'planner: 月保 calendar, Dec (1st is a Tuesday)': async (v) => {
    const cal = [{ title: '月保:計畫甲-助理', start: '2026-12-02T08:00:00', end: '2026-12-02T17:00:00', backgroundColor: '#0a0' }];
    const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/Create`, now: T(2026, 12, 8, 17), store: new Map(), cal }); await sleep(20); click(panelRoot(p), '規劃'); await sleep(80); return [observe(p)];
  },
  'planner: calendar load error':async (v) => { const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/Create`, now: NOW, store: new Map(), cal: '{bad' }); await sleep(20); click(panelRoot(p), '規劃'); await sleep(80); return [observe(p)]; },
};
for (const [label, at] of [['Jan 1', T(2027, 1, 1, 9)], ['Feb 29 leap', T(2028, 2, 29, 18)], ['Dec 31 night', T(2026, 12, 31, 23, 30)]]) {
  SCENARIOS[`log page at ${label}`] = async (v) => {
    const p = run(v, { href: `${ORIGIN}/workstudy/StudWorkRecord/Create`, now: at, store: new Map(Object.entries(queueStore(mixed))) }); await sleep(900); return [observe(p)];
  };
}

(async () => {
  let fails = 0; let fields = 0;
  for (const [name, fn] of Object.entries(SCENARIOS).filter(([n]) => !n.startsWith('planner:'))) {
    const a = await fn('A');
    const b = await fn('B');
    const diffs = [];
    a.forEach((snap, i) => { for (const k of Object.keys(snap)) { fields++; if (snap[k] !== b[i][k]) diffs.push(`#${i}.${k}`); } });
    console.log(`${diffs.length ? 'DIFF' : 'SAME'} ${name}${diffs.length ? ` → ${diffs.join(', ')}` : ''}  (${a.length} snapshot${a.length > 1 ? 's' : ''}, req ${a.map((x) => x.req.split('\n').filter(Boolean).length).join('/')})`);
    if (diffs.length) {
      fails++;
      const [i, k] = diffs[0].slice(1).split('.');
      const x = String(a[i][k]); const y = String(b[i][k]);
      let j = 0; while (j < x.length && x[j] === y[j]) j++;
      console.log('   A:', x.slice(Math.max(0, j - 120), j + 160).replace(/\n/g, '⏎'));
      console.log('   B:', y.slice(Math.max(0, j - 120), j + 160).replace(/\n/g, '⏎'));
    }
  }
  console.log(`\n${Object.keys(SCENARIOS).filter((n) => !n.startsWith('planner:')).length} scenarios (4 planner scenarios → plan.js), ${fields} compared fields, ${fails} with differences`);
  console.log('normalizations applied:', [...used].join('; ') || 'none');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
