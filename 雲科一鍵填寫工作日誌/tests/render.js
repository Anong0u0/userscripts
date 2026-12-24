// Renders the real script in Chromium with synthetic data (no network). Usage: node render.js old.js new.js outDir
// 1) toasts + dialog: old vs new must be byte-identical PNGs
// 2) queue panel: new vs old-with-only-the-wording-swapped must be byte-identical (isolates CSS/DOM changes from the copy change)
// 3) planner: screenshots at the user's real panel width (770), wide (1100), phone (380), 12-plan stress; layout checks; drag check
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const [OLD, NEW, OUT] = process.argv.slice(2);
fs.mkdirSync(OUT, { recursive: true });
const SRC = { old: fs.readFileSync(OLD, 'utf8'), neu: fs.readFileSync(NEW, 'utf8') };
SRC.oldWorded = [['已到期', '待送出'], ['筆待送出日誌？', '筆日誌？'], ['`立即送出待送出 ${due.length} 筆`', '`立即送出 ${due.length} 筆`']]
  .reduce((s, [a, b]) => s.split(a).join(b), SRC.old);

const site = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:16px/1.7 system-ui,"Noto Sans CJK TC",sans-serif;background:#f6f7f9;color:#222}
header{background:#b3261e;color:#fff;padding:14px 28px;font-weight:700}main{max-width:760px;margin:26px auto;padding:0 26px}.ph{height:14px;background:#e2e5e9;border-radius:7px;margin:13px 0}</style></head>
<body><header>任意網站（示意）</header><main>${'<div class="ph"></div>'.repeat(12)}</main></body></html>`;
const workPage = (width) => `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font:14px/1.5 system-ui,"Noto Sans CJK TC",sans-serif;background:#f3f3f4;color:#333}.nav{background:#2f4050;color:#fff;padding:12px 24px;font-weight:700}
#page-wrapper{width:${width}px;max-width:calc(100vw - 24px);margin:0 auto;padding:16px 0}.panel{background:#fff;border:1px solid #ddd;border-radius:4px}
.panel-heading{padding:10px 15px;border-bottom:1px solid #ddd;background:#f5f5f5;font-weight:700}.panel-body{padding:15px}</style></head><body><div class="nav">工作日誌系統（示意外框）</div>
<div id="page-wrapper"><form action="/workstudy/StudWorkRecord/ApplyAction" method="post" class="panel"><div class="panel-heading">填寫工作日誌</div><div class="panel-body">日期與合約
<select name="DateContract"><option value="2026/11/09,111111">x</option><option value="2026/11/04,222222">x</option><option value="2026/11/03,111111">x</option></select></div></form></div></body></html>`;

const plans2 = { '智慧校園計畫-研究助理': ['111111', '資料標註與系統測試'], 資訊管理系: ['222222', '系辦文書處理'] };
const many = [['AI 教學助理-電資學院', '課程助教與作業批改'], ['圖書館流通櫃台', '借還書與櫃台服務'], ['體育室場地管理', '場地借用登記'], ['國際事務處接待', '外籍生接待與導覽'],
  ['資工系實驗室管理', '實驗室設備維護'], ['學務處活動組', '活動場佈與報到'], ['研發處計畫行政', '計畫經費核銷'], ['工程學院招生宣傳', '招生活動支援'],
  ['語言中心課程助教', '線上課程助教'], ['學生諮商中心行政', '行政文書處理'], ['環安中心實驗室巡檢', '實驗室安全巡檢'], ['管理學院系辦', '一二三四五六七八九十一二三四五六七八九十']];
const plans12 = Object.fromEntries(many.map(([n, d], i) => [n, [String(300001 + i), d]]));
const ev = (plan, d, s, e) => ({ title: `${plan}by王`, start: `2026-11-${String(d).padStart(2, '0')}T${s}:00`, end: `2026-11-${String(d).padStart(2, '0')}T${e}:00`, backgroundColor: null });
const A = '智慧校園計畫-研究助理'; const B = '資訊管理系';
const cal2 = [ev(A, 2, '10:00', '12:00'), ev(A, 3, '13:00', '17:00'), ev(B, 4, '13:00', '17:00'), ev(A, 5, '12:00', '21:00'), ev(A, 9, '09:00', '12:00'), ev(A, 10, '13:00', '17:00'),
  ev(B, 12, '12:00', '21:00'), ev(A, 16, '09:00', '12:00'), ev(B, 17, '13:00', '17:00'), ev(A, 19, '13:00', '17:00'), ev(A, 23, '09:00', '12:00'), ev(A, 24, '13:00', '17:00')];
const cal12 = []; let k = 0;
const slots = [[['08:00', '12:00'], ['09:00', '12:00'], ['10:00', '12:00']], [['13:00', '17:00'], ['13:00', '16:00'], ['14:00', '17:00']], [['18:00', '21:00'], ['18:00', '20:00']]];
for (let d = 2; d <= 27; d++) {
  if (new Date(2026, 10, d).getDay() % 6 === 0) continue;
  for (let j = 0; j < 1 + (d % 3 === 0 ? 2 : d % 2); j++) { const [s, e] = slots[j][(d + j) % slots[j].length]; cal12.push(ev(many[k++ % 12][0], d, s, e)); }
}
const NOW = new Date(2026, 10, 9, 18, 30).getTime();
const done = (date, plan, base, start, end, desc) => ({ id: `d${date}${base}`, key: `2026/11/${date}|${plan}|${base}`, plan, contractId: '111111', date: `2026/11/${date}`, start, end, desc, status: 'done', error: null, at: NOW - 864e5 });
const doneStore = [done('02', A, '10:00', '09:58', '12:03', '資料標註與系統測試'), done('03', A, '13:00', '12:57', '17:02', '資料標註與系統測試'), done('05', A, '12:00', '11:56', '16:03', '測試報告撰寫'), done('05', A, '17:00', '16:58', '21:02', '測試報告撰寫')];

async function boot(page, { url, html, src, now = NOW, store = {}, plans = plans2, cal = cal2 }) {
  await page.route(url, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
  await page.goto(url);
  await page.evaluate(({ src, now, store, plans, cal }) => {
    const map = new Map(Object.entries(store));
    const RD = Date;
    class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } }
    const names = Object.keys(plans);
    const table = (cols, rows) => `<table id="mainTable"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    const rec = table(['契約者', '聘用類別', '計畫', 'a'], names.map((n) => `<tr><td>x</td><td>x</td><td>${n}</td><td><a href="/x?ContractId=${plans[n][0]}">a</a></td></tr>`));
    const con = table(['開始日期', '結束日期', '計畫名稱'], names.map((n, i) => `<tr><td>x</td><td>x</td><td>${n}</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=${i}">a</a></td></tr>`));
    const GM = {
      GM_getValue: (key, d) => (map.has(key) ? JSON.parse(JSON.stringify(map.get(key))) : d),
      GM_setValue: (key, v) => map.set(key, JSON.parse(JSON.stringify(v))), GM_deleteValue: (key) => map.delete(key), GM_listValues: () => [...map.keys()],
      GM_addValueChangeListener: () => 1, GM_openInTab: () => ({ close() {} }),
      GM_xmlhttpRequest: (d) => {
        const u = new URL(d.url); let text = '';
        if (u.pathname.endsWith('/StudWorkRecord/ContractList')) text = rec;
        else if (u.pathname.endsWith('/Stud/ContractList')) text = con;
        else if (u.pathname.endsWith('/JobContractInfo')) text = `一、工作內容：\r\n    ${plans[names[u.searchParams.get('ApplyId')]][1]}\r\n`;
        else if (u.pathname.endsWith('/CalendarData')) text = JSON.stringify(cal);
        setTimeout(() => d.onload({ status: 200, finalUrl: d.url, responseText: text }), 10);
      },
    };
    window.__errors = [];
    window.addEventListener('error', (e) => window.__errors.push(e.message));
    new Function(...Object.keys(GM), 'Date', '__WORKLOG_TEST__', src)(...Object.values(GM), FD, (api) => { window.api = api; });
    window.__store = map;
  }, { src, now, store, plans, cal });
}
const shadow = 'document.querySelector("[data-yt-worklog=panel]").shadowRoot';

async function toastPng(browser, src, kind) {
  const page = await browser.newPage({ viewport: { width: 560, height: kind === 'dialog' ? 360 : 980 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await boot(page, { url: 'https://news.example.com/', html: site, src, store: { 'v3.queue': [], 'v3.nextDue': null, 'v3.months': ['2026/11'], 'v3.snoozeUntil': NOW + 864e5 } });
  await page.evaluate((kind) => {
    const { toast, confirmDialog } = window.api;
    if (kind === 'dialog') { confirmDialog({ title: '11 月之內不再提醒？', body: '這個月都不會再提醒你排程；沒有排程的日誌不會自動送出。', ok: '確定，本月不再提醒' }); return; }
    toast({ tone: 'warn', stub: { big: '11', small: '月' }, title: '11 月還沒排程自動填寫', body: '排好之後，到期的日誌會自動送出。', closable: false, timeout: 0, actions: [['前往規劃', () => {}, 'primary'], ['關閉', () => {}], ['延後一天提醒', () => {}]] });
    toast({ tone: 'info', icon: 'spin', title: '重新登入中', body: '背景分頁重新登入中。', timeout: 0 });
    toast({ tone: 'success', stub: { top: '11 月', big: '05', small: '星期四' }, title: '16:57–21:04', body: '資料標註與系統測試', stamp: '已填寫', timeout: 0 });
    toast({ tone: 'error', stub: { big: '3', small: '筆' }, title: '自動填寫：完成 2 筆、失敗 1 筆', body: '每筆結果都記在填寫佇列。', timeout: 0, actions: [['查看填寫佇列', () => {}, 'primary']] });
  }, kind);
  await page.waitForTimeout(300);
  const png = await page.screenshot();
  await page.close();
  return png;
}

async function queuePng(browser, src) {
  const q = [...doneStore, { ...doneStore[0], id: 'e', key: '2026/11/04|資訊管理系|13:00', plan: B, date: '2026/11/04', status: 'error', error: '該日已有工作紀錄' },
    { ...doneStore[0], id: 'p1', key: '2026/11/09|x|09:00', date: '2026/11/09', start: '08:57', end: '12:02', status: 'pending', at: null },
    { ...doneStore[0], id: 'p2', key: '2026/11/16|x|09:00', date: '2026/11/16', start: '08:56', end: '12:03', status: 'pending', at: null }];
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await boot(page, { url: 'https://webapp.yuntech.edu.tw/workstudy/StudWorkRecord/Create', html: workPage(770), src, store: { 'v3.queue': q, 'v3.nextDue': NOW + 864e7, 'v3.months': ['2026/11'], 'v3.snoozeUntil': NOW + 864e5 } });
  await page.waitForTimeout(400);
  const png = await page.locator('[data-yt-worklog=panel]').screenshot();
  await page.close();
  return png;
}

async function openPlanner(page) {
  await page.evaluate(`[...${shadow}.querySelectorAll('button')].find((b) => b.textContent.startsWith('規劃')).click()`);
  await page.waitForTimeout(400);
}
// Layout facts: horizontal overflow, clipped work content, overlapping fields, ticks alignment with tracks.
const facts = (page) => page.evaluate(`(() => {
  const r = ${shadow};
  const card = r.querySelector('.card');
  const visible = (el) => el.getClientRects().length > 0;
  const jobs = [...r.querySelectorAll('.srow .job')].filter(visible);
  const clipped = jobs.filter((j) => j.scrollHeight > j.clientHeight + 1).length;
  const rows = [...r.querySelectorAll('.srow')].filter(visible);
  const overflowRows = rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length;
  const week = r.querySelector('.week:not(.past)');
  const t = week.querySelector('.ticks').getBoundingClientRect(); const tr = week.querySelector('.srow:not(.done) .track').getBoundingClientRect();
  return { panelWidth: Math.round(card.getBoundingClientRect().width), panelOverflow: card.scrollWidth - card.clientWidth, rows: rows.length, clipped, overflowRows,
    ticksVsTrack: [Math.round(t.left - tr.left), Math.round(t.right - tr.right)], errors: window.__errors, height: Math.round(card.getBoundingClientRect().height),
    instructional: r.querySelectorAll('kbd, .hint').length };
})()`);

async function plannerShot(browser, name, { width, viewport = { width: width + 260, height: 900 }, plans, cal, store = doneStore, after }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await boot(page, { url: 'https://webapp.yuntech.edu.tw/workstudy/StudWorkRecord/Create', html: workPage(width), src: SRC.neu, plans, cal, store: { 'v3.queue': store, 'v3.months': ['2026/11'], 'v3.nextDue': NOW + 864e7, 'v3.snoozeUntil': NOW + 864e5 } });
  await page.waitForTimeout(200);
  await openPlanner(page);
  if (after) await after(page);
  const f = await facts(page);
  await page.locator('[data-yt-worklog=panel]').screenshot({ path: path.join(OUT, `${name}.png`) });
  await page.close();
  return f;
}

async function dragCheck(browser) {
  const page = await browser.newPage({ viewport: { width: 1030, height: 900 }, deviceScaleFactor: 1 });
  await boot(page, { url: 'https://webapp.yuntech.edu.tw/workstudy/StudWorkRecord/Create', html: workPage(770), src: SRC.neu, store: { 'v3.queue': doneStore, 'v3.months': ['2026/11'], 'v3.nextDue': NOW + 864e7, 'v3.snoozeUntil': NOW + 864e5 } });
  await page.waitForTimeout(200);
  await openPlanner(page);
  const grip = page.locator('[data-yt-worklog=panel] .srow:not(.done) .grip.end').first();
  const row = page.locator('[data-yt-worklog=panel] .srow:not(.done)').first();
  await grip.scrollIntoViewIfNeeded();
  const box = await grip.boundingBox();
  const read = () => row.evaluate((el) => ({ end: el.querySelector('.tf[data-field=end]').value, hrs: el.querySelector('.hrs').textContent, when: el.querySelector('.when').textContent,
    tip: el.querySelector('.tip')?.textContent ?? null, width: el.querySelector('.bar').style.width }));
  const before = await read();
  const x = box.x + box.width / 2; const y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  const steps = [];
  for (const dx of [0.4, 0.8, 1.3, 1.7, 2.1, 2.6, 3.2]) { await page.mouse.move(x + dx, y); steps.push((await read()).end); } // fine: sub-pixel moves
  await page.mouse.move(x + 40, y); const coarse = await read();
  await page.mouse.move(x + 41, y); await page.mouse.move(x + 42, y); const fine = await read();
  await page.mouse.up();
  const after = await read();
  await page.close();
  return { before, fineSteps: steps, coarse, fine, after, integerMinutes: [...steps, coarse.end, fine.end, after.end].every((v) => /^\d\d:\d\d$/.test(v)) };
}

(async () => {
  const browser = await chromium.launch();
  const res = {};
  for (const kind of ['toasts', 'dialog']) {
    const [a, b] = [await toastPng(browser, SRC.old, kind), await toastPng(browser, SRC.neu, kind)];
    fs.writeFileSync(path.join(OUT, `${kind}.png`), b);
    res[`${kind} old≡new`] = Buffer.compare(a, b) === 0;
  }
  const [qa, qb] = [await queuePng(browser, SRC.oldWorded), await queuePng(browser, SRC.neu)];
  fs.writeFileSync(path.join(OUT, 'queue.png'), qb);
  res['queue old(wording swapped)≡new'] = Buffer.compare(qa, qb) === 0;
  res.planner770 = await plannerShot(browser, 'planner_770', { width: 770 });
  res.planner770done = await plannerShot(browser, 'planner_770_done_edit', { width: 770, after: async (p) => {
    await p.evaluate(`${shadow}.querySelector('.donebtn').click()`);
    await p.evaluate(`[...${shadow}.querySelectorAll('.cday.has')].find((b) => b.firstChild.textContent === '16').click()`);
    await p.evaluate(`${shadow}.querySelectorAll('.srow:not(.done) .pen')[2].click()`);
    await p.waitForTimeout(100);
  } });
  res.planner1100 = await plannerShot(browser, 'planner_1100', { width: 1100, viewport: { width: 1180, height: 900 } });
  res.planner380 = await plannerShot(browser, 'planner_380', { width: 380, viewport: { width: 404, height: 860 } });
  res.planner12 = await plannerShot(browser, 'planner_770_12plans', { width: 770, plans: plans12, cal: cal12, store: [] });
  res.drag = await dragCheck(browser);
  await browser.close();
  console.log(JSON.stringify(res, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
