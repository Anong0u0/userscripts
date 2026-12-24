// Local smoke test (3.5.0 planner) with synthetic data only.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');
const ORIGIN = 'https://webapp.yuntech.edu.tw';
const createHTML = `<!doctype html><html><body><div id="page-wrapper"><form action="/workstudy/StudWorkRecord/ApplyAction" method="post">
<select name="DateContract"><option value="2026/11/05,111111">x</option><option value="2026/11/03,111111">x</option><option value="2026/11/02,111111">x</option></select></form><div id="last">w</div></div></body></html>`;
const recHTML = `<table id="mainTable"><thead><tr><th>契約者</th><th>聘用類別</th><th>計畫</th><th>a</th></tr></thead>
<tbody><tr><td>x</td><td>x</td><td>計畫甲-助理</td><td><a href="/workstudy/StudWorkRecord/WorkRecordList?ContractId=111111&Month=2026/11/1">a</a></td></tr></tbody></table>`;
const conHTML = `<table id="mainTable"><thead><tr><th>開始日期</th><th>結束日期</th><th>計畫名稱</th></tr></thead>
<tbody><tr><td>x</td><td>x</td><td>計畫甲-助理</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=222">a</a></td></tr></tbody></table>`;
const jobText = '一、工作內容：\r\n    整理"教學"資料\r\n二、其他';
const cal = [
  { title: '計畫甲-助理by王', start: '2026-11-02T10:00:00', end: '2026-11-02T12:00:00', backgroundColor: null },
  { title: '計畫甲-助理by王', start: '2026-11-03T13:00:00', end: '2026-11-03T17:00:00', backgroundColor: null },
  { title: '計畫甲-助理by王', start: '2026-11-05T12:00:00', end: '2026-11-05T21:00:00', backgroundColor: null },
  { title: '計畫甲-助理by王', start: '2026-11-12T13:00:00', end: '2026-11-12T20:00:00', backgroundColor: null },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, cond, extra = '') => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) failures++; };

function run({ href, now, store = {}, loggedIn = true, sso = null, html, seed = 1 }) {
  const session = { in: loggedIn };
  const isLog = href.includes('/workstudy/StudWorkRecord');
  const dom = new JSDOM(html ?? (isLog ? createHTML : '<!doctype html><body>other</body>'), { url: href, pretendToBeVisual: true });
  const w = dom.window;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.matchMedia = () => ({ matches: false }); // jsdom 沒有 matchMedia；所有瀏覽器都有
  const RD = w.Date; let t = now;
  class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(t); } static now() { return t; } }
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const FakeMath = Object.create(Math); FakeMath.random = rnd;
  const map = store instanceof Map ? store : new Map(Object.entries(JSON.parse(JSON.stringify(store))));
  const trace = { req: [], tabs: [], replace: [], posts: [] };
  const GM = {
    GM_getValue: (k, d) => (map.has(k) ? JSON.parse(JSON.stringify(map.get(k))) : d),
    GM_setValue: (k, v) => map.set(k, JSON.parse(JSON.stringify(v))),
    GM_deleteValue: (k) => map.delete(k), GM_listValues: () => [...map.keys()],
    GM_addValueChangeListener: () => 1,
    GM_openInTab: (u, opt) => {
      trace.tabs.push((opt && opt.active ? 'active ' : 'bg ') + new URL(u).pathname);
      if (opt && opt.active === false && sso) setTimeout(() => {
        if (sso === 'valid') { session.in = true; map.delete('v3.login'); } // 背景分頁抵達工作日誌
        if (sso === 'needs') map.set('v3.login', { ...map.get('v3.login'), needsLogin: true }); // 背景分頁停在登入表單
      }, 300);
      return { close() { trace.tabs.push('closed'); } };
    },
    GM_xmlhttpRequest: (d) => {
      const u = new URL(d.url);
      trace.req.push(d.method + ' ' + u.pathname);
      let text = ''; let finalUrl = d.url;
      if (!session.in) finalUrl = ORIGIN + '/YuntechSSO/Account/Login';
      else if (d.method === 'POST') { text = '<div>填寫完成</div>'; trace.posts.push(d.data); }
      else if (u.pathname.endsWith('/StudWorkRecord/ContractList')) text = recHTML;
      else if (u.pathname.endsWith('/Stud/ContractList')) text = conHTML;
      else if (u.pathname.endsWith('/JobContractInfo')) text = jobText;
      else if (u.pathname.endsWith('/CalendarData')) text = JSON.stringify(cal);
      else if (u.pathname.endsWith('/Create')) text = createHTML;
      setTimeout(() => d.onload({ status: 200, finalUrl, responseText: text }), 1);
    },
  };
  const loc = new URL(href);
  const location = { hostname: loc.hostname, pathname: loc.pathname, href, replace: (u) => trace.replace.push(u) };
  let api;
  const f = new Function(...Object.keys(GM), 'location', 'Date', 'Math', 'document', 'DOMParser', 'crypto', 'window', '__WORKLOG_TEST__', src);
  f(...Object.values(GM), location, FD, FakeMath, w.document, w.DOMParser, require('crypto').webcrypto, w, (a) => { api = a; });
  const layer = () => w.document.querySelector('[data-yt-worklog=toasts]')?.shadowRoot;
  const toasts = () => [...(layer()?.querySelectorAll('.toast:not(.out)') ?? [])].map((el) => ({ title: el.querySelector('.title').textContent, buttons: [...el.querySelectorAll('.actions button')].map((b) => b.textContent), el }));
  return { w, map, trace, api, toasts, layer, setNow: (v) => { t = v; } };
}

(async () => {
  const NOW = new Date(2026, 10, 8, 17, 0).getTime();
  // 1) 未排程提醒：做出決定前每頁都跳；延後一天後不跳；本月不再提醒需二次確認，取消會重新顯示
  const shared = new Map();
  const p1 = run({ href: 'https://example.com/', now: NOW, store: shared });
  const n1 = p1.toasts();
  check('nag page 1 shown', n1.length === 1 && n1[0].title.includes('11 月還沒排程'), n1.map((x) => x.title).join());
  check('nag has 4 buttons, no ×', n1[0]?.buttons.join('|') === '前往規劃|關閉|延後一天提醒|本月不再提醒' && !n1[0].el.querySelector('.x'), n1[0]?.buttons.join('|'));
  n1[0].el.querySelectorAll('.actions button')[1].click(); // 關閉
  const p2 = run({ href: 'https://example.org/', now: NOW + 60_000, store: shared });
  check('nag page 2 shown again after 關閉', p2.toasts().length === 1);
  p2.toasts()[0].el.querySelectorAll('.actions button')[3].click(); // 本月不再提醒
  await sleep(5);
  const dlg = p2.layer().querySelector('.dialog');
  check('month-snooze asks for confirmation', !!dlg && dlg.querySelector('.title').textContent.includes('不再提醒'));
  [...dlg.querySelectorAll('button')].find((b) => b.textContent === '取消').click();
  await sleep(200);
  check('cancel re-shows nag, no snooze', p2.toasts().filter((x) => x.title.includes('還沒排程')).length === 1 && !shared.has('v3.snoozeUntil'));
  p2.toasts().find((x) => x.title.includes('還沒排程')).el.querySelectorAll('.actions button')[2].click(); // 延後一天
  check('snooze = tomorrow 00:00', shared.get('v3.snoozeUntil') === new Date(2026, 10, 9).getTime());
  const p3 = run({ href: 'https://example.net/', now: NOW + 120_000, store: shared });
  check('no nag after 延後一天 same day', p3.toasts().length === 0);
  const p4 = run({ href: 'https://example.net/', now: new Date(2026, 10, 9, 8).getTime(), store: shared });
  check('nag back next day', p4.toasts().length === 1);
  p4.toasts()[0].el.querySelectorAll('.actions button')[3].click();
  await sleep(5);
  [...p4.layer().querySelectorAll('.dialog button')].find((b) => b.textContent.startsWith('確定')).click();
  await sleep(5);
  check('confirm → snooze to next month', shared.get('v3.snoozeUntil') === new Date(2026, 11, 1).getTime());

  // 2) 規劃（3.5.0 融合版）：隨機偏移預設開啟；時間欄可鍵盤輸入；引號保留；月曆、計畫卡、鉛筆、已完成展開
  const a = run({ href: ORIGIN + '/workstudy/StudWorkRecord/Create', now: NOW, seed: 7, store: { 'v3.queue': [{ id: 'd', key: '2026/11/02|計畫甲-助理|10:00', plan: '計畫甲-助理', contractId: '111111', date: '2026/11/02', start: '09:58', end: '12:03', desc: '送出的內容', status: 'done', error: null, at: 1 }] } });
  await sleep(20);
  const root = a.w.document.querySelector('[data-yt-worklog=panel]').shadowRoot;
  const empty = run({ href: ORIGIN + '/workstudy/StudWorkRecord/Create', now: NOW, seed: 7 });
  check('nag also on work-log page (queue empty)', empty.toasts().some((x) => x.title.includes('還沒排程')));
  const fire = (el, type, init) => el.dispatchEvent(type === 'keydown' ? new a.w.KeyboardEvent(type, { bubbles: true, ...init }) : new a.w.Event(type, { bubbles: true }));
  [...root.querySelectorAll('button')].find((b) => b.textContent.startsWith('規劃')).click();
  await sleep(60);
  const jitterBox = root.querySelector('.switch input');
  check('jitter default ON', jitterBox.checked === true);
  const startFields = () => [...root.querySelectorAll('.tf[data-field=start]')];
  check('jittered times differ from shift start', startFields().some((i) => !i.value.endsWith(':00')), startFields().map((i) => i.value).join(','));
  check('time inputs are text (keyboard)', [...root.querySelectorAll('input.tf')].every((i) => i.type === 'text'));
  check('plan card keeps quotes', root.querySelector('.pcard input').value === '整理"教學"資料');
  check('row content shows plan content', [...root.querySelectorAll('.srow:not(.done) .job')].every((j) => j.textContent === '整理"教學"資料'));
  check('done shift: hidden row with the sent content and sent times', root.querySelector('.srow.done .job').textContent === '送出的內容' && root.querySelector('.srow.done .ttext').textContent === '09:58–12:03');
  check('done rows hidden until toggled', !root.querySelector('.list').classList.contains('show-done'));
  root.querySelector('.donebtn').click();
  check('done toggle reveals them', root.querySelector('.list').classList.contains('show-done') && root.querySelector('.donebtn').getAttribute('aria-expanded') === 'true');
  const first = startFields()[0];
  first.focus(); first.value = '930'; fire(first, 'input'); first.blur();
  check('type 930 → 09:30', first.value === '09:30');
  first.focus(); fire(first, 'keydown', { key: 'ArrowUp', shiftKey: true });
  check('Shift+↑ → 09:40', first.value === '09:40');
  fire(first, 'keydown', { key: 'Enter' });
  check('Enter moves focus to next start field', root.activeElement === startFields()[1]);
  first.focus(); first.value = '25:00'; fire(first, 'input'); first.blur();
  check('invalid 25:00 reverts to last valid time', first.value === '09:40');
  const end0 = root.querySelectorAll('.tf[data-field=end]')[0];
  end0.focus(); end0.value = '0900'; fire(end0, 'input'); end0.blur();
  check('end before start flagged and blocks 排入', end0.classList.contains('invalid') && root.querySelector('.srow:not(.done) .when .pill.bad')?.textContent === '時間錯誤'
    && [...root.querySelectorAll('button')].find((b) => b.textContent.startsWith('排入')).disabled);
  end0.focus(); end0.value = '12:00'; end0.blur();
  const bar0 = root.querySelector('.srow:not(.done) .bar:not(.done)');
  check('bar follows typed times', bar0.style.left !== '' && Number.parseFloat(bar0.style.width) > 0, `${bar0.style.left} ${bar0.style.width}`);
  jitterBox.click();
  await sleep(5);
  check('jitter can be turned off (times on the hour)', startFields().every((i) => i.value.endsWith(':00')), startFields().map((i) => i.value).join(','));
  check('jitter pref remembered', a.map.get('v3.prefs')?.jitter === false);
  jitterBox.click(); await sleep(5);
  check('jittered 4h chunks not flagged (system hours = 4)', !root.textContent.includes('超過單筆 4 小時'));
  const day5 = [...root.querySelectorAll('.cday.has')].find((b) => b.firstChild.textContent === '5');
  day5.click();
  const row5 = [...root.querySelectorAll('.srow')].find((r) => r.querySelector('.dnum b').textContent === '5');
  check('calendar day click excludes that day', day5.getAttribute('aria-pressed') === 'false' && row5.classList.contains('off') && !row5.querySelector(':scope > .chk').checked);
  row5.querySelectorAll('.seg .chk')[0].click();
  check('one segment back → day and row show partial', day5.getAttribute('aria-pressed') === 'mixed' && row5.querySelector(':scope > .chk').indeterminate);
  const card = root.querySelector('.pcard input');
  card.value = '新內容'; fire(card, 'input');
  check('plan content syncs live to rows', [...root.querySelectorAll('.srow:not(.done) .job')].every((j) => j.textContent === '新內容'));
  row5.querySelector('.pen').click();
  const edit = row5.querySelector('.content input');
  check('pen opens an inline editor with the content', !!edit && edit.value === '新內容');
  edit.value = '這班不一樣'; fire(edit, 'keydown', { key: 'Enter' });
  check('override shown in its own colour, others untouched', row5.querySelector('.job.custom')?.textContent === '這班不一樣'
    && [...root.querySelectorAll('.srow:not(.done) .job:not(.custom)')].every((j) => j.textContent === '新內容'));
  card.value = '再改一次'; fire(card, 'input');
  check('override survives a plan content change', row5.querySelector('.job').textContent === '這班不一樣');
  check('no instructional text in the planner', !root.querySelector('kbd, .hint') && !/可直接打|跳到下一列|可連選/.test(root.textContent));
  check('summary counts', /^已選 \d+ \/ \d+ 筆，共 [\d.]+ 小時$/.test(root.querySelector('footer .muted').textContent), root.querySelector('footer .muted').textContent);
  [...root.querySelectorAll('button')].find((b) => b.textContent.startsWith('排入')).click();
  await sleep(10);
  check('months key written', JSON.stringify(a.map.get('v3.months')) === '["2026/11"]');
  const store = Object.fromEntries(a.map);
  delete store['v3.snoozeUntil'];

  // 3) 已登入，到期：每筆一則通知＋總結（與舊版相同的堆疊）
  const due = new Date(2026, 10, 8, 18, 0).getTime();
  const b = run({ href: 'https://example.com/', now: due, store });
  await sleep(700);
  const bt = b.toasts();
  const posts = b.trace.req.filter((r) => r.startsWith('POST')).length;
  check('one toast per submitted entry + summary', bt.length === posts + 1 && bt.at(-1).title.startsWith('自動填寫完成'), `${posts} POST, toasts: ${bt.map((x) => x.title).join(' / ')}`);
  check('no nag when month planned', !bt.some((x) => x.title.includes('還沒排程')));

  // 4) session 逾時、單一入口有效：背景分頁＋本頁「重新登入中」提示，完成後送出
  const c = run({ href: 'https://example.com/', now: due, store, loggedIn: false, sso: 'valid' });
  await sleep(450);
  check('status toast while background login', c.toasts().some((x) => x.title.includes('重新登入中')));
  await sleep(1200);
  check('bg tab opened & closed, no active tab', c.trace.tabs.join('|') === 'bg /workstudy/StudWorkRecord/ContractList|closed', c.trace.tabs.join('|'));
  check('status toast closed, results shown', !c.toasts().some((x) => x.title.includes('重新登入中') && !x.el.classList.contains('out')) && c.trace.posts.length > 0);

  // 5) 需要手動登入：背景分頁回報登入表單 → 立刻開前景分頁、進入強制登入
  const d = run({ href: 'https://example.com/', now: due, store, loggedIn: false, sso: 'needs' });
  await sleep(1500);
  check('needs-login detected fast → active tab', d.trace.tabs.join('|') === 'bg /workstudy/StudWorkRecord/ContractList|closed|active /workstudy/StudWorkRecord/ContractList', d.trace.tabs.join('|'));
  check('force flag set', d.map.get('v3.login')?.mode === 'force');
  check('error toast tells user', d.toasts().some((x) => x.title.includes('需要登入單一入口')));
  // 強制登入：之後開的任何網站都導去工作日誌（舊版行為）
  const e = run({ href: 'https://news.example.com/x', now: due + 60_000, store: d.map });
  check('force mode redirects other sites', e.trace.replace.length === 1 && e.trace.replace[0].includes('/workstudy/StudWorkRecord/ContractList?date=2026%2F11%2F1'));
  const ssoPage = '<!doctype html><body><form><input name=u><input type=password></form></body>';
  const f2 = run({ href: ORIGIN + '/YuntechSSO/Account/Login?ReturnUrl=x', now: due + 60_000, store: d.map, html: ssoPage });
  check('SSO page shows login prompt (top)', f2.layer()?.querySelector('.stack.top .toast .title')?.textContent === '請登入單一入口' && f2.trace.replace.length === 0);
  const g = run({ href: ORIGIN + '/workstudy/StudWorkRecord/ContractList', now: due + 120_000, store: d.map });
  check('arriving at work log clears force flag', !g.map.has('v3.login'));
  await sleep(900);
  check('and submits there after login', g.trace.posts.length > 0, `${g.trace.posts.length} POST`);

  // 6) 背景登入中（auto）不會導走其他網站；auto 分頁停在登入表單會回報
  const autoStore = { ...store, 'v3.login': { mode: 'auto', until: due + 30_000 } };
  const h1 = run({ href: 'https://example.com/', now: due, store: autoStore });
  check('auto mode does not redirect other sites', h1.trace.replace.length === 0);
  const h2 = run({ href: ORIGIN + '/YuntechSSO/Account/Login', now: due, store: autoStore, html: ssoPage });
  check('auto tab on login form reports needsLogin', h2.map.get('v3.login')?.needsLogin === true);

  // 7) 舊版資料遷移（含卡住的登入狀態）
  const legacy = { workQueue: [{ state: '🕐待填寫', planName: '計畫甲-助理', date: '2026/11/02', start: '09:56', end: '12:03', hour: '2', desc: 'x' }], workQueueTimeout: new Date(2026, 11, 1).getTime(), SCRIPT_CONTROL_STATE: 'checking_login', dont_notify: 0, '計畫甲-助理': { id: '111111', desc: 'x', timeout: new Date(2026, 11, 1).getTime() } };
  const m = run({ href: ORIGIN + '/workstudy/Stud/AnnualLeaveList', now: NOW, store: legacy });
  await sleep(20);
  check('legacy keys migrated', [...m.map.keys()].every((k) => k.startsWith('v3.')), [...m.map.keys()].join(','));

  // 8) 純函式
  const api = a.api;
  const cases = [['0930', '09:30'], ['930', '09:30'], ['9:30', '09:30'], ['9：30', '09:30'], ['17', '17:00'], ['7', '07:00'], ['2400', null], ['12:60', null], ['abc', null]];
  check('parseTime cases', cases.every(([i, o]) => api.parseTime(i) === o), cases.map(([i]) => `${i}→${api.parseTime(i)}`).join(' '));
  check('no stray text nodes in toasts', [...p1.layer().querySelectorAll('.toast')].every((t) => [...t.childNodes].every((n) => n.nodeType === 1)));
  check('addMinutes wraps', api.addMinutes('23:55', 10) === '00:05' && api.addMinutes('00:03', -10) === '23:53');
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASS');
  process.exit(failures ? 1 : 0);
})().catch((err) => { console.error('CRASH', err); process.exit(2); });
