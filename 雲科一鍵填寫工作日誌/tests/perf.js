// Planner interaction cost in Chromium: open (planner build + layout after the last response), one time-field step (= one drag step: same ctx.changed path),
// one plan-content keystroke, jitter toggle, calendar day toggle. 2-plan and 12-plan data, 30 warm-up + 200 measured, median and p95, forced layout per step.
const { chromium } = require('playwright');
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');
const r35 = fs.readFileSync(require('path').join(__dirname, 'render.js'), 'utf8');
const fixtures = r35.slice(r35.indexOf('const plans2'), r35.indexOf('\n', r35.indexOf('const NOW =')));
const { plans2, plans12, cal2, cal12, NOW } = new Function(`${fixtures}; return { plans2, plans12, cal2, cal12, NOW };`)();
(async () => {
  const browser = await chromium.launch();
  const out = {};
  for (const [label, plans, cal] of [['2 plans / 12 shifts', plans2, cal2], ['12 plans / 41 shifts', plans12, cal12]]) {
    const page = await browser.newPage({ viewport: { width: 1030, height: 900 } });
    const url = 'https://webapp.yuntech.edu.tw/workstudy/StudWorkRecord/Create';
    await page.route(url, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body><div id="page-wrapper" style="width:770px"><form action="/workstudy/StudWorkRecord/ApplyAction"><select name="DateContract"><option value="2026/11/09,111111">x</option></select></form></div></body>' }));
    await page.goto(url);
    out[label] = await page.evaluate(async ({ src, plans, cal, NOW }) => {
      const map = new Map(Object.entries({ 'v3.queue': [], 'v3.months': ['2026/11'], 'v3.nextDue': null, 'v3.snoozeUntil': NOW + 864e5 }));
      const RD = Date;
      class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }
      const names = Object.keys(plans);
      const table = (cols, rows) => `<table id="mainTable"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
      const rec = table(['契約者', '聘用類別', '計畫', 'a'], names.map((n) => `<tr><td>x</td><td>x</td><td>${n}</td><td><a href="/x?ContractId=${plans[n][0]}">a</a></td></tr>`));
      const con = table(['開始日期', '結束日期', '計畫名稱'], names.map((n, i) => `<tr><td>x</td><td>x</td><td>${n}</td><td><a href="/workstudy/Stud/JobContractInfo?ApplyId=${i}">a</a></td></tr>`));
      let pendingReq = 0; const opens = [];
      const GM = {
        GM_getValue: (k, d) => (map.has(k) ? JSON.parse(JSON.stringify(map.get(k))) : d), GM_setValue: (k, v) => map.set(k, JSON.parse(JSON.stringify(v))),
        GM_deleteValue: (k) => map.delete(k), GM_listValues: () => [...map.keys()], GM_addValueChangeListener: () => 1, GM_openInTab: () => ({ close() {} }),
        GM_xmlhttpRequest: (d) => {
          const u = new URL(d.url); let text = '';
          if (u.pathname.endsWith('/StudWorkRecord/ContractList')) text = rec; else if (u.pathname.endsWith('/Stud/ContractList')) text = con;
          else if (u.pathname.endsWith('/JobContractInfo')) text = `一、工作內容：\r\n    ${plans[names[u.searchParams.get('ApplyId')]][1]}\r\n`;
          else if (u.pathname.endsWith('/CalendarData')) text = JSON.stringify(cal);
          pendingReq++;
          setTimeout(() => {
            const t0 = performance.now();
            d.onload({ status: 200, finalUrl: d.url, responseText: text });
            pendingReq--;
            if (!pendingReq) setTimeout(() => { const r = document.querySelector('[data-yt-worklog=panel]').shadowRoot; if (r.querySelector('.list')) { void r.querySelector('.card').offsetHeight; opens.push(performance.now() - t0); } }, 0);
          }, 5);
        },
      };
      new Function(...Object.keys(GM), 'Date', '__WORKLOG_TEST__', src)(...Object.values(GM), FD, () => {});
      const root = document.querySelector('[data-yt-worklog=panel]').shadowRoot;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const stats = (xs) => { const s = [...xs].sort((a, b) => a - b); return { med: +s[Math.floor(s.length / 2)].toFixed(3), p95: +s[Math.floor(s.length * 0.95)].toFixed(3) }; };
      for (let i = 0; i < 12; i++) { // open/close the planner: last request → planner built and laid out
        [...root.querySelectorAll('button')].find((b) => b.textContent.startsWith('規劃')).click();
        while (!root.querySelector('.list')) await sleep(5);
        await sleep(30);
        if (i < 11) root.querySelector('footer button.ghost').click();
      }
      const measure = (fn) => { const xs = []; for (let i = 0; i < 230; i++) { const t = performance.now(); fn(i); void root.querySelector('.card').offsetHeight; if (i >= 30) xs.push(performance.now() - t); } return stats(xs); };
      const tf = root.querySelector('.srow:not(.done) .tf[data-field=end]');
      tf.focus();
      const step = measure((i) => { tf.value = i % 2 ? '17:10' : '17:20'; tf.dispatchEvent(new Event('input')); });
      tf.blur();
      const card = root.querySelector('.pcard input');
      const key = measure((i) => { card.value = i % 2 ? '內容甲' : '內容乙'; card.dispatchEvent(new Event('input')); });
      const jit = root.querySelector('.switch input');
      const jitter = measure(() => jit.click());
      const day = root.querySelector('.cday.has:not(:disabled)');
      const dayToggle = measure(() => day.click());
      return { shifts: root.querySelectorAll('.srow').length, open: stats(opens.slice(2)), 'time step / drag step': step, 'plan content keystroke': key, 'jitter toggle': jitter, 'calendar day toggle': dayToggle };
    }, { src, plans, cal, NOW });
    await page.close();
  }
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
