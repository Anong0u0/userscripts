// ==UserScript==
// @name          雲科一鍵填寫工作日誌
// @namespace     Anong0u0
// @version       3.4.0
// @description   😎輕鬆一鍵自動填寫
// @author        Anong0u0
// @match         *://*/*
// @icon          https://www.google.com/s2/favicons?sz=64&domain=www.yuntech.edu.tw
// @grant         GM_getValue
// @grant         GM_setValue
// @grant         GM_deleteValue
// @grant         GM_listValues
// @grant         GM_addValueChangeListener
// @grant         GM_openInTab
// @grant         GM_xmlhttpRequest
// @connect       webapp.yuntech.edu.tw
// @noframes
// @license       Beerware
// ==/UserScript==

'use strict';

// ─── 設定 ──────────────────────────────────────────────────────────────
const ORIGIN = 'https://webapp.yuntech.edu.tw';
const HOST = new URL(ORIGIN).hostname;
const SSO_LOGIN = /\/YuntechSSO\/Account\/Login/i;
const PATH = {
  app: '/workstudy/',
  log: '/workstudy/StudWorkRecord',
  apply: '/workstudy/StudWorkRecord/ApplyAction',
  create: '/workstudy/StudWorkRecord/Create',
  calendar: '/workstudy/Stud/CalendarData',
  contracts: '/workstudy/Stud/ContractList',
  jobInfo: '/workstudy/Stud/JobContractInfo',
};
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_CHUNK_H = 4;
const BREAK_H = 1;
const DUE_GRACE = MINUTE;
const FILL_WINDOW_DAYS = 7;
const DESC_MAX = 20;
const AUTO_LOGIN_WAIT = 20_000;
const LOCK_TTL = MINUTE;
const LOCK_SETTLE = 300;
const SENDING_STALE = 2 * MINUTE;
const RETRY_COOLDOWN = 2 * MINUTE;
const KEEP_DAYS = 40;
const NAG_MS = 10_000;
const RESULT_MS = 30_000;
const SUMMARY_MS = 45_000;
const EXIT_MS = 220;
const KEY = {
  queue: 'v3.queue', contracts: 'v3.contracts', prefs: 'v3.prefs', snooze: 'v3.snoozeUntil', months: 'v3.months',
  login: 'v3.login', lock: 'v3.lock', retry: 'v3.retryAfter', nextDue: 'v3.nextDue',
};
const STATUS = { pending: 'pending', sending: 'sending', done: 'done', error: 'error' };
const MSG = {
  stale: '送出途中中斷，結果不明：請先到系統確認，再決定是否重試',
  expired: `已超過 ${FILL_WINDOW_DAYS} 天填寫期限（未送出）`,
  noContract: '找不到此計畫的合約編號',
};

// ─── 時間工具（不依賴 locale 格式） ─────────────────────────────────────
const WEEKDAYS = '日一二三四五六';
const pad = (n) => String(n).padStart(2, '0');
const fmtDate = (d) => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtStamp = (ms) => {
  const d = new Date(ms);
  return `${fmtDate(d).slice(5)} ${fmtTime(d)}`;
};
const parseDate = (date, time = '00:00') => {
  const [y, m, d] = date.split('/').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm);
};
const weekday = (date) => WEEKDAYS[parseDate(date).getDay()];
const startOfDay = (ms) => new Date(ms).setHours(0, 0, 0, 0);
function monthOf(t) {
  const d = new Date(t);
  const y = d.getFullYear();
  const m = d.getMonth();
  return {
    y, m, num: m + 1, day: d.getDate(), key: `${y}/${pad(m + 1)}`, days: new Date(y, m + 1, 0).getDate(),
    start: new Date(y, m, 1).getTime(), next: new Date(y, m + 1, 1).getTime(),
  };
}
const minutes = (t) => (/^\d{1,2}:\d{2}$/.test(t) ? t.split(':').reduce((acc, m) => acc * 60 + Number(m), 0) : NaN);
// 同系統 GetHours()：以 0.5 小時為單位無條件捨去
const hoursOf = (start, end) => {
  const m = minutes(end) - minutes(start);
  return m > 0 ? Math.floor(m / 30) / 2 : NaN;
};
function parseTime(text) {
  const t = text.trim().replace(/[：.]/g, ':');
  const m = t.match(/^(\d{1,2}):(\d{1,2})$/) ?? t.match(/^(\d{1,2})(\d{2})$/) ?? t.match(/^(\d{1,2})$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2] ?? 0);
  return hh < 24 && mm < 60 ? `${pad(hh)}:${pad(mm)}` : null;
}
const addMinutes = (time, delta) => {
  const m = (((minutes(time) + delta) % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

// ─── 純邏輯：班表 → 日誌段落 ─────────────────────────────────────────────
const planNameOf = (title) => title.split('by')[0].trim();

function pickShifts(events, now) {
  const { start, next } = monthOf(now);
  const inMonth = (e) => {
    const t = Date.parse(e.start);
    return t > start && t < next;
  };
  const shifts = events.filter((e) => (!e.backgroundColor || e.title?.startsWith('月保:')) && inMonth(e));
  return shifts[0]?.title.startsWith('月保:') ? monthlyShifts(shifts[0].title.replace('月保:', ''), now) : shifts;
}

function monthlyShifts(title, now) {
  const { y, m, days } = monthOf(now);
  const out = [];
  for (let d = 2; d <= days; d++) {
    const day = new Date(y, m, d, 8);
    if (day.getDay() % 6 !== 0) out.push({ title, start: day.toISOString(), end: new Date(y, m, d, 17).toISOString() });
  }
  return out;
}

function splitShift(startMs, endMs) {
  const parts = [];
  let offset = 0;
  let remain = (endMs - startMs) / HOUR;
  while (remain > 0) {
    const len = Math.min(remain, MAX_CHUNK_H);
    parts.push([startMs + offset * HOUR, startMs + (offset + len) * HOUR]);
    offset += len;
    remain -= len;
    if (len === MAX_CHUNK_H) { offset += BREAK_H; remain -= BREAK_H; }
  }
  return parts;
}

function planEntries(events, now, { jitter = true, random = Math.random } = {}) {
  const shift = () => (jitter ? Math.ceil(random() * 5) * MINUTE : 0);
  const at = (ms) => fmtTime(new Date(ms));
  return pickShifts(events, now).flatMap((ev) => {
    const s = Date.parse(ev.start);
    const plan = planNameOf(ev.title);
    const date = fmtDate(new Date(s));
    return splitShift(s, Date.parse(ev.end)).map(([a, b]) => ({ key: `${date}|${plan}|${at(a)}`, plan, date, start: at(a - shift()), end: at(b + shift()) }));
  });
}

function problemsOf(row) {
  const p = [];
  const hrs = hoursOf(row.start, row.end);
  if (Number.isNaN(hrs)) p.push(['error', '時間錯誤']);
  else if (hrs > MAX_CHUNK_H) p.push(['warn', '超過單筆 4 小時']);
  if (!row.desc.trim()) p.push(['error', '缺工作內容']);
  if (!row.contractId) p.push(['error', '找不到合約']);
  return p;
}

const monthKeyOf = (date) => date.slice(0, 7);
const byTime = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
const dueTime = (e) => parseDate(e.date, e.end).getTime() + DUE_GRACE;
const isDue = (it, now) => it.status === STATUS.pending && now >= dueTime(it);
const windowStart = (now) => startOfDay(now) - FILL_WINDOW_DAYS * DAY;
const inWindow = (date, now) => parseDate(date).getTime() >= windowStart(now);

// ─── 網路（一律絕對網址；只有 ApplyAction 是寫入） ───────────────────────
class LoginRequired extends Error {}
// 必帶 date：不帶參數的 ContractList 回 HTTP 500（實測）
const contractListPath = (month) => `${PATH.log}/ContractList?date=${encodeURIComponent(`${month.y}/${month.num}/1`)}`;
const fillUrl = () => ORIGIN + contractListPath(monthOf(Date.now()));
const openLog = (active) => GM_openInTab(fillUrl(), { active });
const loggedOut = (r, url) => !new URL(r.finalUrl || url).pathname.startsWith(PATH.app);

const request = (method, path, data) => new Promise((resolve, reject) => {
  const url = new URL(path, ORIGIN).href;
  GM_xmlhttpRequest({
    method, url, data, timeout: 20_000,
    headers: data ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {},
    onload: (r) => (loggedOut(r, url) ? reject(new LoginRequired('需要登入單一入口')) : resolve(r)),
    onerror: () => reject(new Error('網路錯誤')),
    ontimeout: () => reject(new Error('連線逾時')),
  });
});
async function getText(path) {
  const r = await request('GET', path);
  if (r.status !== 200) throw new Error(`讀取失敗（HTTP ${r.status}）`);
  return r.responseText;
}
const getDoc = async (path) => new DOMParser().parseFromString(await getText(path), 'text/html');
const matchId = (text, name) => text.match(new RegExp(`${name}=(\\d+)`))?.[1];

function tableRows(doc) {
  const table = doc.querySelector('#mainTable') ?? doc.querySelector('table'); // 只有 StudWorkRecord/ContractList 實測過有 #mainTable、「計畫」在第 3 欄
  const col = [...table.querySelectorAll('thead th')].findIndex((th) => th.textContent.trim().startsWith('計畫'));
  return [...table.querySelectorAll('tbody > tr')].flatMap((tr) => {
    const link = tr.querySelector('a[href]');
    return link ? [{ plan: tr.cells[col < 0 ? 2 : col].textContent.trim(), link: link.getAttribute('href') }] : [];
  });
}

// 同一 session 的並行請求在伺服器端互等（實測 ~60 ms → ~580 ms），所以一律循序
async function loadContracts(now, { fresh = false } = {}) {
  const month = monthOf(now);
  const cached = GM_getValue(KEY.contracts);
  if (!fresh && cached?.month === month.key) return cached.plans;
  const current = tableRows(await getDoc(contractListPath(month)));
  const applies = tableRows(await getDoc(PATH.contracts));
  const plans = {};
  for (const r of current) {
    const id = matchId(r.link, 'ContractId');
    if (id) plans[r.plan] = { id, desc: '' };
  }
  for (const [name, plan] of Object.entries(plans)) {
    const apply = applies.find((a) => a.plan === name);
    const applyId = apply && matchId(apply.link, 'ApplyId');
    if (!applyId) continue;
    const info = await getText(`${PATH.jobInfo}?ApplyId=${applyId}`);
    plan.desc = (info.match(/工作內容：\s*([^\r\n]+)/)?.[1].trim() ?? '').slice(0, DESC_MAX);
  }
  GM_setValue(KEY.contracts, { month: month.key, plans });
  return plans;
}

async function loadFillable() {
  const options = (doc) => new Set([...doc.querySelectorAll('select[name="DateContract"] option')].map((o) => o.value));
  return document.querySelector('select[name="DateContract"]') ? options(document) : options(await getDoc(PATH.create));
}

const formBody = ({ date, contractId, start, end, desc }) => {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  return `DateContract=${encodeURIComponent(`${date},${contractId}`)}&StartHour=${sh}&StartMin=${sm}&EndHour=${eh}&EndMin=${em}` +
    `&IsAnnualLeave=false&WorkContent=${encodeURIComponent(desc)}&Hours=${hoursOf(start, end)}`;
};

async function submit(entry) {
  const r = await request('POST', PATH.apply, formBody(entry));
  if (r.responseText.includes('填寫完成')) return { ok: true };
  return { ok: false, error: r.responseText.match(/(?<=×<\/button>)[^<]+/)?.[0].trim() || '未知錯誤（可能已超過填寫期限）' };
}

// ─── 儲存與佇列（含舊版 2.x 資料遷移） ──────────────────────────────────
const uid = () => [...crypto.getRandomValues(new Uint32Array(2))].map((n) => n.toString(36)).join('');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setIfChanged(key, value) {
  if (JSON.stringify(GM_getValue(key)) !== JSON.stringify(value)) GM_setValue(key, value);
}

function legacyStatus(state) {
  if (state.includes('完成')) return STATUS.done;
  if (state.includes('錯誤')) return STATUS.error;
  return STATUS.pending;
}

function migrateLegacy(now) {
  const plans = {};
  for (const k of GM_listValues()) {
    const v = GM_getValue(k);
    if (v && typeof v === 'object' && 'id' in v && 'timeout' in v) plans[k] = v;
  }
  const alive = GM_getValue('workQueueTimeout', 0) > now;
  const items = (alive ? GM_getValue('workQueue', []) : []).map((w) => ({
    id: uid(), key: `${w.date}|${w.planName}|legacy-${w.start}`,
    plan: w.planName, contractId: plans[w.planName]?.id ?? null,
    date: w.date, start: w.start, end: w.end, desc: w.desc,
    status: legacyStatus(w.state), error: w.errorMessage, at: Date.parse(w.fillTime) || null,
  }));
  const snooze = GM_getValue('dont_notify', 0);
  const forcing = GM_getValue('SCRIPT_CONTROL_STATE', null) != null;
  for (const k of GM_listValues()) if (!k.startsWith('v3.')) GM_deleteValue(k);
  if (snooze > now) GM_setValue(KEY.snooze, snooze);
  if (forcing) GM_setValue(KEY.login, { mode: 'force', since: now });
  return items;
}

function dueAt(it) {
  if (it.status === STATUS.pending) return dueTime(it);
  if (it.status === STATUS.sending) return it.at + SENDING_STALE;
  return Infinity;
}
function saveQueue(items) {
  GM_setValue(KEY.queue, items);
  const next = Math.min(...items.map(dueAt));
  setIfChanged(KEY.nextDue, next === Infinity ? null : next);
  setIfChanged(KEY.months, [...new Set(items.map((it) => monthKeyOf(it.date)))]);
}

function loadQueue(now = Date.now()) {
  let items = GM_getValue(KEY.queue);
  if (items === undefined) saveQueue((items = migrateLegacy(now)));
  const kept = items.filter((it) => parseDate(it.date).getTime() > now - KEEP_DAYS * DAY);
  if (kept.length !== items.length) saveQueue(kept);
  return kept;
}

function patchItems(patches) {
  const q = loadQueue();
  for (const it of q) if (patches[it.id]) Object.assign(it, patches[it.id]);
  saveQueue(q);
}

async function withLock(fn) {
  const me = uid();
  const held = GM_getValue(KEY.lock);
  if (held && held.until > Date.now()) return false;
  GM_setValue(KEY.lock, { owner: me, until: Date.now() + LOCK_TTL });
  await sleep(LOCK_SETTLE);
  if (GM_getValue(KEY.lock)?.owner !== me) return false;
  const renew = () => GM_setValue(KEY.lock, { owner: me, until: Date.now() + LOCK_TTL });
  try { await fn(renew); return true; } finally { if (GM_getValue(KEY.lock)?.owner === me) GM_deleteValue(KEY.lock); }
}

// ─── 到期自動送出（任何網頁載入時） ─────────────────────────────────────
const cooldown = () => GM_setValue(KEY.retry, Date.now() + RETRY_COOLDOWN);

async function processDue({ force = false } = {}) {
  const now = Date.now();
  const next = GM_getValue(KEY.nextDue); // undefined＝首次執行（需遷移）；null＝沒有待處理
  if (next !== undefined && (next === null || now < next)) return;
  if (!loadQueue(now).some((it) => isDue(it, now) || it.status === STATUS.sending)) return;
  if (!force && now < GM_getValue(KEY.retry, 0)) return;
  const results = [];
  await withLock((renew) => sendBatch(renew, results));
  if (results.length) notifySummary(results);
}

async function sendBatch(renew, results) {
  const now = Date.now();
  const q = loadQueue(now);
  const mine = {}; // 每次寫入都重套本批全部變更，跨分頁延遲同步的舊值蓋不掉
  const commit = (id, patch) => { mine[id] = { ...mine[id], ...patch }; patchItems(mine); };
  const fail = (it, error, at = Date.now()) => {
    commit(it.id, { status: STATUS.error, error, at });
    notifyItem(it, { ok: false, error });
    results.push({ ...it, ok: false });
  };
  for (const it of q.filter((x) => x.status === STATUS.sending && now - x.at > SENDING_STALE)) commit(it.id, { status: STATUS.error, error: MSG.stale, at: now });
  const due = q.filter((it) => isDue(it, now));
  for (const it of due.filter((x) => !inWindow(x.date, now))) fail(it, MSG.expired, now);
  const todo = due.filter((it) => inWindow(it.date, now));
  if (!todo.length) return;
  let current = null;
  try {
    if (!(await ensureLoggedIn(renew))) { cooldown(); return; }
    await fillContractIds(todo, commit);
    for (const it of todo) {
      renew();
      if (!it.contractId) { fail(it, MSG.noContract); continue; }
      current = it.id;
      commit(it.id, { status: STATUS.sending, at: Date.now() }); // 先標記送出中，中斷後不會重送
      const r = await submit(it).catch((e) => (e instanceof LoginRequired ? Promise.reject(e) : { ok: false, error: `${e.message}：結果不明，請到系統確認` }));
      commit(it.id, r.ok ? { status: STATUS.done, error: null, at: Date.now() } : { status: STATUS.error, error: r.error, at: Date.now() });
      notifyItem(it, r);
      results.push({ ...it, ...r });
      current = null;
    }
  } catch (e) {
    cooldown();
    if (!(e instanceof LoginRequired)) throw e;
    if (current) commit(current, { status: STATUS.pending }); // 被導去登入＝伺服器沒處理，可安全退回
  }
}

async function fillContractIds(todo, commit) {
  if (todo.every((it) => it.contractId)) return;
  const plans = await loadContracts(parseDate(todo[0].date));
  for (const it of todo) {
    if (it.contractId) continue;
    it.contractId = plans[it.plan]?.id ?? null;
    commit(it.id, { contractId: it.contractId });
  }
}

function notifyItem(it, r) {
  const d = parseDate(it.date);
  toast({
    tone: r.ok ? 'success' : 'error',
    stub: { top: `${d.getMonth() + 1} 月`, big: pad(d.getDate()), small: `星期${WEEKDAYS[d.getDay()]}` },
    title: [h('span', { class: 'num' }, `${it.start}–${it.end}`), h('span', { class: 'hrs' }, `${hoursOf(it.start, it.end)} 小時`)],
    body: [h('div', {}, it.desc), h('div', {}, it.plan), !r.ok && h('div', { class: 'why' }, r.error)],
    stamp: r.ok ? '已填寫' : '失敗',
    timeout: RESULT_MS,
  });
}

function notifySummary(results) {
  const ok = results.filter((r) => r.ok).length;
  const bad = results.length - ok;
  toast({
    tone: bad ? 'error' : 'info',
    stub: { big: String(results.length), small: '筆' },
    title: bad ? `自動填寫：完成 ${ok} 筆、失敗 ${bad} 筆` : `自動填寫完成 ${ok} 筆`,
    body: '已觸發自動填寫，每筆結果都記在填寫佇列。',
    actions: [['查看填寫佇列', () => openLog(true), 'primary']],
    timeout: SUMMARY_MS,
  });
}

// ─── 登入流程 ──────────────────────────────────────────────────────────
// auto：背景分頁自動走單一入口；force：刻意設計，登入前開啟的任何網頁都導去工作日誌
function loginFlow() {
  const f = GM_getValue(KEY.login);
  return f && (f.mode === 'force' || f.until > Date.now()) ? f : null;
}
const markAuto = () => GM_setValue(KEY.login, { mode: 'auto', until: Date.now() + AUTO_LOGIN_WAIT + 10_000 });
function forceLogin() {
  GM_setValue(KEY.login, { mode: 'force', since: Date.now() });
  openLog(true);
}

// 工作日誌 session 比單一入口先逾時，跳轉頁只有真正的分頁導覽才會執行，所以開背景分頁走一次
async function ensureLoggedIn(renew) {
  const ok = () => request('HEAD', fillUrl()).then(() => true, (e) => { if (e instanceof LoginRequired) return false; throw e; });
  if (await ok()) return true;
  if (loginFlow()) return false;
  const status = toast({ tone: 'info', icon: 'spin', title: '重新登入中', body: '工作日誌登入逾時，正在背景分頁透過單一入口重新登入，不會切換你的畫面。', timeout: 0 });
  markAuto();
  const tab = openLog(false);
  const deadline = Date.now() + AUTO_LOGIN_WAIT;
  const waiting = () => { const f = GM_getValue(KEY.login); return f?.mode === 'auto' && !f.needsLogin; };
  while (waiting() && Date.now() < deadline) { renew(); await sleep(400); }
  tab.close();
  status.close();
  if (!GM_getValue(KEY.login) && (await ok())) return true;
  forceLogin();
  toast({ tone: 'error', icon: 'key', title: '需要登入單一入口', body: '已開啟登入分頁。登入前，開啟的網頁都會先帶你去登入；登入後會自動送出到期的日誌。', timeout: RESULT_MS });
  return false;
}

function continueLogin(flow, onWebapp) {
  if (onWebapp && location.pathname.startsWith(PATH.app)) {
    GM_deleteValue(KEY.login);
    GM_deleteValue(KEY.retry);
    return false;
  }
  if (onWebapp && SSO_LOGIN.test(location.pathname)) {
    if (flow.mode !== 'auto') {
      toast({ position: 'top', tone: 'warn', icon: 'key', title: '請登入單一入口', body: '工作日誌有到期的紀錄等著送出，登入後會回到工作日誌並自動送出。', timeout: NAG_MS });
    } else if (document.querySelector('input[type="password"]')) {
      GM_setValue(KEY.login, { ...flow, needsLogin: true });
    }
    return true;
  }
  if (flow.mode === 'force' || onWebapp) {
    location.replace(fillUrl());
    return true;
  }
  return false;
}

// ─── 未排程提醒：與舊版相同，使用者做出決定前每次載入網頁都提醒 ─────────────
function maybeRemind(planHere) {
  const now = Date.now();
  if (now < GM_getValue(KEY.snooze, 0)) return;
  const month = monthOf(now);
  const months = GM_getValue(KEY.months) ?? loadQueue(now).map((it) => monthKeyOf(it.date));
  if (!months.includes(month.key)) showNag(month.num, planHere);
}

function showNag(m, planHere) {
  const snoozeTo = (until, title) => { GM_setValue(KEY.snooze, until); toast({ tone: 'success', title }); };
  const askMonth = async () => {
    const yes = await confirmDialog({ title: `${m} 月之內不再提醒？`, body: '這個月都不會再提醒你排程；沒有排程的日誌不會自動送出。', ok: '確定，本月不再提醒' });
    if (yes) snoozeTo(monthOf(Date.now()).next, '本月之內將不再提醒');
    else showNag(m, planHere);
  };
  toast({
    tone: 'warn', stub: { big: String(m), small: '月' }, title: `${m} 月還沒排程自動填寫`, closable: false, timeout: NAG_MS,
    body: '排好之後，到期的日誌會自動送出。做出選擇之前，每開一個網頁都會再提醒。',
    actions: [
      ['前往規劃', planHere ?? forceLogin, 'primary'],
      ['關閉', () => {}],
      ['延後一天提醒', () => snoozeTo(startOfDay(Date.now()) + DAY, '已延後到明天提醒')],
      ['本月不再提醒', askMonth],
    ],
  });
}

// ─── UI 工具 ───────────────────────────────────────────────────────────
const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'indeterminate']);
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (PROPS.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}
const cx = (...names) => names.filter(Boolean).join(' ');

const ICONS = {
  success: 'M5 12.5l4.2 4.2L19 7', error: 'M7 7l10 10M17 7 7 17', warn: 'M12 6.5v7.5M12 18v.01', info: 'M12 10.5v7M12 6.5v.01',
  spin: 'M12 3a9 9 0 1 0 9 9', key: 'M12 16a4 4 0 1 1-8 0a4 4 0 1 1 8 0M10.8 13.2 20 4M17 7l2.5 2.5M14.5 9.5l2 2',
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ─── 視覺：疊紙 ──────────────────────────────────────────────────────────
const FONT = 'system-ui, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
const NUM_FONT = '"Bahnschrift", "DIN Alternate", "Roboto Condensed", "Arial Narrow", system-ui, sans-serif';
const INK_VARS = '--ink: #1D2742; --soft: #59637D; --paper: #fff; --shadow: #1D2742; --due: #FFE27A;';
const TONE_CSS = `
  .info { --tone: #3149C4; --tint: #E8ECFA; } .success { --tone: #1E7B4E; --tint: #E2F2E9; }
  .warn { --tone: #B26A00; --tint: #FBEFD9; } .error { --tone: #C23A2B; --tint: #FBE5E2; }`;
const TONE_CSS_DARK = '.info { --tint: #252E57; } .success { --tint: #1B3A2C; } .warn { --tint: #3D2E12; } .error { --tint: #44201D; }';
const BUTTON_CSS = `
  button { font: 700 12.5px/1.1 ${FONT}; padding: 7px 12px; border: 2px solid var(--ink); border-radius: 8px; background: var(--paper); color: var(--ink);
    box-shadow: 2px 2px 0 var(--shadow); cursor: pointer; transition: transform .08s ease, box-shadow .08s ease; }
  button:hover:not(:disabled) { transform: translate(-1px, -1px); box-shadow: 3px 3px 0 var(--shadow); }
  button:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: 0 0 0 var(--shadow); }
  button.primary { background: var(--tone); color: #fff; }
  button:focus-visible { outline: 2px solid var(--tone); outline-offset: 3px; }
  button:disabled { opacity: .45; cursor: not-allowed; }`;

const layerCss = () => `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .stack { position: fixed; z-index: 2147483646; display: flex; flex-direction: column; gap: 12px; pointer-events: none; font: 14px/1.5 ${FONT}; }
  .stack.br { right: 16px; bottom: 16px; align-items: flex-end; }
  .stack.top { top: 16px; left: 50%; transform: translateX(-50%); align-items: center; }
  .toast { ${INK_VARS} --stub: 62px;
    position: relative; width: min(400px, calc(100vw - 32px)); padding: 0 7px 7px 0; color: var(--ink); pointer-events: auto;
    animation: slide .45s cubic-bezier(.2, 1.2, .35, 1) both; }
  .toast.wide { width: min(490px, calc(100vw - 32px)); }
  .toast::before { content: ""; position: absolute; inset: 7px 0 0 7px; border-radius: 14px; background: var(--tone);
    animation: plate .32s .2s cubic-bezier(.2, 1.4, .4, 1) both; }
  ${TONE_CSS}
  .card { position: relative; display: grid; grid-template-columns: var(--stub) 1fr; min-height: 72px; border: 2px solid var(--ink); border-radius: 14px;
    overflow: hidden; background: var(--paper); }
  .stub { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 8px 2px; text-align: center;
    background: var(--tint); color: var(--tone); border-right: 2px solid var(--ink); }
  .stub svg { width: 26px; height: 26px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; stroke-linejoin: round; }
  .stub.spin svg { animation: rot .9s linear infinite; }
  .big { font: 700 24px/1 ${NUM_FONT}; font-variant-numeric: tabular-nums; }
  .small { font-size: 10.5px; font-weight: 800; letter-spacing: .1em; text-indent: .1em; white-space: nowrap; }
  .main { min-width: 0; padding: 12px 40px 17px 14px; }
  .title { font-weight: 800; font-size: 15px; line-height: 1.35; }
  .title .num { font: 700 18px/1.2 ${NUM_FONT}; font-variant-numeric: tabular-nums; }
  .title .hrs { margin-left: .6em; }
  .body { color: var(--soft); font-size: 12.5px; line-height: 1.55; margin-top: 2px; }
  .why { color: var(--tone); font-weight: 700; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  ${BUTTON_CSS}
  button.x { position: absolute; top: 7px; right: 7px; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 8px; background: transparent; box-shadow: none;
    color: #8A93A8; font: 400 20px/1 ${FONT}; }
  button.x:hover:not(:disabled) { transform: none; box-shadow: none; background: rgba(29, 39, 66, .07); }
  button.x:active:not(:disabled) { transform: none; }
  .stamp { position: absolute; right: 42px; top: 11px; padding: 3px 8px; border: 2px solid var(--ink); border-radius: 6px; background: var(--due); color: #1D2742;
    font: 900 13px/1.1 ${FONT}; letter-spacing: .14em; text-indent: .14em; transform: rotate(5deg); box-shadow: 2px 2px 0 var(--shadow); pointer-events: none;
    animation: stick .42s .3s cubic-bezier(.3, 1.6, .5, 1) both; }
  .error .stamp { background: #FFC9C1; }
  .bar { position: absolute; left: 0; right: 0; bottom: 0; height: 5px; background: var(--tone); transform-origin: left; animation: drain linear forwards; }
  .toast:hover .bar, .toast:focus-within .bar, .toast.paused .bar { animation-play-state: paused; }
  .top .toast { animation-name: drop; }
  .toast.out { animation: leave ${EXIT_MS}ms ease-in forwards; transition: height .2s ease, margin .2s ease; overflow: hidden; }
  .top .toast.out { animation-name: lift; }
  .toast.gone { height: 0 !important; margin-top: -12px; }
  .scrim { position: fixed; inset: 0; z-index: 2147483647; display: grid; place-items: center; padding: 16px; background: rgba(15, 22, 40, .45);
    -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px); font: 14px/1.5 ${FONT}; animation: fade .18s ease-out both; }
  .scrim.out { animation: fade .16s ease-in reverse forwards; }
  .scrim .toast { width: min(440px, 100%); animation-name: pop; }
  .scrim .main { padding: 18px 20px 16px 16px; }
  .scrim .title { font-size: 16.5px; }
  .scrim .actions { justify-content: flex-end; margin-top: 18px; }
  @keyframes slide { from { opacity: 0; transform: translateX(60px) rotate(2deg); } }
  @keyframes plate { from { transform: translate(-7px, -7px); } }
  @keyframes drop { from { opacity: 0; transform: translateY(-26px); } }
  @keyframes pop { from { opacity: 0; transform: translateY(10px) scale(.95); } }
  @keyframes leave { to { opacity: 0; transform: translateX(80px) rotate(2deg); } }
  @keyframes lift { to { opacity: 0; transform: translateY(-22px); } }
  @keyframes stick { 0% { opacity: 0; transform: rotate(5deg) scale(1.7); } 100% { transform: rotate(5deg); } }
  @keyframes drain { to { transform: scaleX(0); } }
  @keyframes rot { to { transform: rotate(360deg); } }
  @keyframes fade { from { opacity: 0; } }
  @media (prefers-color-scheme: dark) {
    .toast { --ink: #D9DFEC; --paper: #1B2131; --soft: #A7B0C6; --shadow: #080B12; }
    ${TONE_CSS_DARK}
    button.x { color: #8E98AF; }
    button.x:hover:not(:disabled) { background: rgba(255, 255, 255, .08); }
  }
  @media (prefers-reduced-motion: reduce) {
    .toast, .toast::before, .top .toast, .scrim, .scrim .toast, .stamp, .toast.out, .stub.spin svg { animation: none; transition: none; }
  }
`;

let layer = null;
function layerRoot() {
  if (layer?.host.isConnected) return layer;
  const host = h('div', { 'data-yt-worklog': 'toasts' });
  layer = host.attachShadow({ mode: 'open' });
  layer.append(h('style', {}, layerCss()),
    h('div', { class: 'stack br', role: 'region', 'aria-label': '工作日誌通知' }),
    h('div', { class: 'stack top', role: 'region', 'aria-label': '工作日誌登入提示' }));
  document.documentElement.append(host);
  return layer;
}

function stubOf(stub, iconName) {
  if (!stub) return h('div', { class: cx('stub', iconName === 'spin' && 'spin') }, icon(iconName), h('span', { class: 'small' }, '工作日誌'));
  const small = (text) => text && h('span', { class: 'small' }, text);
  return h('div', { class: 'stub' }, small(stub.top), h('span', { class: 'big' }, stub.big), small(stub.small));
}
const actionsOf = (actions, close) => actions.length > 0 && h('div', { class: 'actions' },
  actions.map(([label, fn, kind]) => h('button', { type: 'button', class: kind, onclick: () => { close(); fn(); } }, label)));

function toast({ title, body, tone = 'info', icon: iconName, stub, stamp, actions = [], timeout = 8000, closable = true, position = 'br' }) {
  if (!document.body) return { close() {} }; // XML／SVG 文件無法掛 shadow root
  let closed = false;
  const el = h('div', { class: cx('toast', tone, actions.length > 2 && 'wide'), role: tone === 'error' ? 'alert' : 'status' });
  const close = () => {
    if (closed) return;
    closed = true;
    if (reduceMotion()) { el.remove(); return; }
    el.style.height = `${el.offsetHeight}px`;
    el.classList.add('out');
    setTimeout(() => el.classList.add('gone'), EXIT_MS - 20);
    setTimeout(() => el.remove(), EXIT_MS + 220);
  };
  el.append(h('div', { class: 'card' },
    stubOf(stub, iconName ?? tone),
    h('div', { class: 'main' }, h('div', { class: 'title' }, title), body && h('div', { class: 'body' }, body), actionsOf(actions, close)),
    stamp && h('div', { class: 'stamp' }, stamp),
    closable && h('button', { type: 'button', class: 'x', 'aria-label': '關閉通知', title: '關閉', onclick: close }, '×'),
    timeout > 0 && h('div', { class: 'bar', style: `animation-duration:${timeout}ms`, onanimationend: close })));
  if (timeout > 0 && document.hidden) {
    el.classList.add('paused');
    document.addEventListener('visibilitychange', () => el.classList.remove('paused'), { once: true });
  }
  layerRoot().querySelector(`.stack.${position}`).append(el);
  return { close };
}

function confirmDialog({ title, body, ok, cancel = '取消' }) {
  return new Promise((resolve) => {
    const root = layerRoot();
    const no = h('button', { type: 'button', onclick: () => done(false) }, cancel);
    const yes = h('button', { type: 'button', class: 'primary', onclick: () => done(true) }, ok);
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); }
      if (e.key === 'Tab') { e.preventDefault(); (root.activeElement === no ? yes : no).focus(); }
    };
    const scrim = h('div', { class: 'scrim' },
      h('div', { class: 'toast warn dialog', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'ytw-dialog-title', 'aria-describedby': 'ytw-dialog-body' },
        h('div', { class: 'card' }, stubOf(null, 'warn'),
          h('div', { class: 'main' },
            h('div', { class: 'title', id: 'ytw-dialog-title' }, title),
            h('div', { class: 'body', id: 'ytw-dialog-body' }, body),
            h('div', { class: 'actions' }, no, yes)))));
    function done(value) {
      document.removeEventListener('keydown', onKey, true);
      scrim.classList.add('out');
      setTimeout(() => scrim.remove(), reduceMotion() ? 0 : 160);
      resolve(value);
    }
    root.append(scrim);
    document.addEventListener('keydown', onKey, true);
    no.focus();
  });
}

// ─── 工作日誌頁面上的面板 ───────────────────────────────────────────────
const panelCss = () => `
  :host { all: initial; display: block; --tone: #3149C4; --tint: #E8ECFA; ${INK_VARS} --wash: #F5F7FA;
    --ok: #1E7B4E; --bad: #C23A2B; font: 14px/1.55 ${FONT}; color: var(--ink); }
  * { box-sizing: border-box; font: inherit; }
  .frame { position: relative; margin: 20px 8px 28px 0; }
  .frame::before { content: ""; position: absolute; inset: 8px -8px -8px 8px; border-radius: 16px; background: #C9D3F6; }
  .card { position: relative; background: var(--paper); border: 2px solid var(--ink); border-radius: 16px; overflow: hidden; }
  header { display: grid; grid-template-columns: 84px 1fr auto; border-bottom: 2px solid var(--ink); }
  .stub { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 12px 4px;
    background: var(--tint); color: var(--tone); border-right: 2px solid var(--ink); }
  .stub .big { font: 700 32px/1 ${NUM_FONT}; }
  .stub .small { font-size: 11px; font-weight: 800; letter-spacing: .12em; text-indent: .12em; }
  .htext { padding: 14px 20px; align-self: center; min-width: 0; }
  h2 { margin: 0; font-size: 17px; font-weight: 800; line-height: 1.3; }
  .sub { color: var(--soft); font-size: 12.5px; margin-top: 2px; }
  .hact { display: flex; align-items: center; padding: 0 20px; }
  .grow { flex: 1; }
  .body { padding: 18px 20px 20px; }
  .muted { color: var(--soft); }
  .strip { display: grid; gap: 5px; }
  .day { height: 34px; border-radius: 8px; display: grid; place-items: center; font: 600 12.5px/1 ${NUM_FONT}; font-variant-numeric: tabular-nums;
    color: #8C95AB; background: var(--paper); border: 1.5px solid #CDD4E2; }
  .day.wkend { background: repeating-linear-gradient(135deg, #EEF1F6 0 4px, #F8F9FB 4px 8px); border-color: #E1E5EE; color: #AAB2C3; }
  .day.sched { background: var(--tint); color: var(--tone); border-color: var(--tone); }
  .day.due { background: var(--due); color: var(--ink); border-color: var(--ink); }
  .day.ok { background: var(--ok); color: #fff; border-color: var(--ink); }
  .day.bad { background: var(--bad); color: #fff; border-color: var(--ink); }
  .day.today { border-color: var(--ink); box-shadow: 2px 2px 0 var(--shadow); transform: translate(-1px, -1px); }
  .strip.intro .day { animation: rise .3s calc(var(--i) * 12ms) cubic-bezier(.2, 1.3, .35, 1) both; }
  .meta { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; margin: 14px 2px; font-size: 13px; }
  .key { display: inline-flex; align-items: center; gap: 7px; color: var(--soft); }
  .key b { color: var(--ink); font: 700 14px/1 ${NUM_FONT}; }
  .key::before { content: ""; width: 12px; height: 12px; border-radius: 4px; background: var(--c); border: 1.5px solid var(--ink); }
  .pill { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 6px; border: 1.5px solid var(--ink); background: #F1F3F7; color: var(--ink);
    font-size: 12px; font-weight: 800; letter-spacing: .04em; white-space: nowrap; }
  .pill.ok { background: #DDF1E5; } .pill.warn { background: #FFE9A6; } .pill.bad { background: #FFD3CC; } .pill.info { background: #E3E8FA; }
  ${BUTTON_CSS}
  button { font-size: 13.5px; padding: 8px 15px; border-radius: 10px; }
  button.ghost { border-color: transparent; background: transparent; box-shadow: none; color: var(--soft); }
  button.ghost:hover:not(:disabled), button.ghost:active:not(:disabled) { transform: none; box-shadow: none; background: rgba(29, 39, 66, .06); }
  button.danger { color: var(--bad); }
  .scroll { overflow: auto; max-height: 62vh; border: 2px solid var(--ink); border-radius: 12px; }
  table { border-collapse: separate; border-spacing: 0; width: 100%; min-width: 640px; }
  th { position: sticky; top: 0; z-index: 1; background: var(--wash); color: var(--soft); font-size: 12px; font-weight: 700; text-align: left; padding: 9px 12px;
    border-bottom: 2px solid var(--ink); white-space: nowrap; }
  td { padding: 8px 12px; border-bottom: 1px solid #E6EAF1; vertical-align: middle; }
  tr:last-child td { border-bottom: 0; }
  tbody tr:hover td { background: #F6F8FD; }
  tr.off td { opacity: .45; }
  tr.off td:first-child { opacity: 1; }
  .date { white-space: nowrap; font: 600 14px/1.2 ${NUM_FONT}; font-variant-numeric: tabular-nums; }
  .date small { font: 500 12px/1 ${FONT}; color: var(--soft); margin-left: 5px; }
  .num { font: 600 14px/1.2 ${NUM_FONT}; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .desc { max-width: 300px; }
  .clip { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .clip.sub { margin-top: 2px; font-size: 12px; color: var(--soft); }
  .times { display: flex; align-items: center; gap: 6px; white-space: nowrap; color: var(--soft); }
  input[type=text] { border: 1.5px solid #9AA4BC; border-radius: 8px; padding: 5px 8px; background: var(--paper); color: var(--ink);
    transition: border-color .12s, box-shadow .12s; }
  input[type=text]:focus { border-color: var(--ink); box-shadow: 2px 2px 0 var(--tone); outline: none; }
  input.time { width: 4.4em; text-align: center; font: 600 15px/1.2 ${NUM_FONT}; letter-spacing: .02em; }
  input.text { width: 100%; min-width: 150px; }
  input.invalid { border-color: var(--bad); background: #FFF6F5; }
  input:disabled { background: var(--wash); color: var(--soft); border-color: #D5DBE6; }
  input[type=checkbox] { width: 16px; height: 16px; accent-color: var(--tone); cursor: pointer; }
  .issues { display: flex; gap: 4px; flex-wrap: wrap; }
  .toolbar { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
  .toolbar label { display: inline-flex; align-items: center; gap: 7px; cursor: pointer; font-weight: 700; font-size: 13px; }
  .bulk { display: inline-flex; gap: 8px; align-items: center; }
  .bulk input { width: 200px; }
  .hint { color: var(--soft); font-size: 12px; margin-top: 10px; }
  kbd { font: 700 11px/1 ${FONT}; padding: 2px 5px; border: 1.5px solid var(--ink); border-radius: 5px; background: var(--paper); box-shadow: 1px 1px 0 var(--shadow); }
  footer { display: flex; align-items: center; gap: 10px; padding: 14px 20px; border-top: 2px solid var(--ink); background: var(--wash); flex-wrap: wrap; }
  .empty { text-align: center; padding: 18px 12px 4px; }
  .empty p { margin: 4px 0; }
  .err { color: var(--bad); }
  .skeleton { height: 12px; border-radius: 6px; margin: 10px 0; background: linear-gradient(90deg, #EEF1F6 25%, #F7F9FC 50%, #EEF1F6 75%);
    background-size: 200% 100%; animation: sh 1.2s infinite linear; }
  @keyframes sh { to { background-position: -200% 0; } }
  @keyframes rise { from { opacity: 0; transform: translateY(6px) scale(.85); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;

const VIEW = {
  done: { pill: 'ok', label: '已完成', day: 'ok', rank: 1 },
  pending: { pill: '', label: '排程中', day: 'sched', rank: 2 },
  due: { pill: 'warn', label: '已到期', day: 'due', rank: 3 },
  sending: { pill: 'info', label: '送出中', day: 'due', rank: 3 },
  error: { pill: 'bad', label: '失敗', day: 'bad', rank: 4 },
};
const DAY_KIND = {
  ok: { label: '已完成', color: 'var(--ok)' }, sched: { label: '排程中', color: 'var(--tint)' },
  due: { label: '已到期', color: 'var(--due)' }, bad: { label: '失敗', color: 'var(--bad)' },
};
const viewOf = (it, now) => VIEW[isDue(it, now) ? 'due' : it.status];

const statusPill = (it) => h('span', { class: cx('pill', it.view.pill), title: it.error }, it.view.label);
function recordText(it) {
  if (it.status === STATUS.error) return it.error;
  return it.at ? fmtStamp(it.at) : '–';
}

function monthStrip(items, now, intro) {
  const month = monthOf(now);
  const cells = new Map();
  for (const it of items) {
    if (monthKeyOf(it.date) !== month.key) continue;
    const day = Number(it.date.slice(8));
    const prev = cells.get(day);
    cells.set(day, { view: prev && prev.view.rank >= it.view.rank ? prev.view : it.view, n: (prev?.n ?? 0) + 1 });
  }
  return h('div', { class: cx('strip', intro && 'intro'), style: `grid-template-columns:repeat(${month.days},1fr)`, role: 'img', 'aria-label': `${month.num} 月每日狀態` },
    Array.from({ length: month.days }, (_, i) => {
      const n = i + 1;
      const cell = cells.get(n);
      const wd = new Date(month.y, month.m, n).getDay();
      const summary = cell ? `${cell.n} 筆，${DAY_KIND[cell.view.day].label}` : '';
      return h('span', { class: cx('day', cell?.view.day, !cell && wd % 6 === 0 && 'wkend', n === month.day && 'today'), style: `--i:${i}`,
        title: `${month.num}/${n}（${WEEKDAYS[wd]}）${summary}` }, String(n));
    }));
}

function timeField(r, field, onChange) {
  const input = h('input', {
    type: 'text', class: 'time', value: r[field], inputmode: 'numeric', maxlength: 5, autocomplete: 'off', spellcheck: 'false', placeholder: 'HH:MM',
    'data-col': field, disabled: r.locked, 'aria-label': field === 'start' ? '開始時間' : '結束時間',
  });
  const commit = () => {
    const t = parseTime(input.value);
    r[field] = t ?? input.value;
    if (t) input.value = t;
    onChange();
  };
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', () => { const t = parseTime(input.value); if (t) { r[field] = t; onChange(); } });
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    const step = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (step && parseTime(input.value)) {
      e.preventDefault();
      input.value = addMinutes(parseTime(input.value), step * (e.shiftKey ? 10 : 1));
      commit();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      const col = [...input.closest('tbody').querySelectorAll(`input[data-col="${field}"]:not(:disabled)`)];
      col[col.indexOf(input) + (e.shiftKey ? -1 : 1)]?.focus();
    }
  });
  return input;
}

function queueView(ui) {
  const now = Date.now();
  const items = loadQueue(now).sort(byTime).map((it) => ({ ...it, view: viewOf(it, now) }));
  const strip = monthStrip(items, now, ui.intro);
  if (!items.length) {
    return [h('div', { class: 'body' }, strip, h('div', { class: 'empty' },
      h('p', {}, h('b', {}, '這個月還沒有排程')),
      h('p', { class: 'muted' }, '按「規劃」從班表產生本月日誌，確認後排入；到期後開啟任何網頁都會自動送出。')))];
  }
  const due = items.filter((it) => it.view === VIEW.due && inWindow(it.date, now));
  const failed = items.filter((it) => it.view === VIEW.error && inWindow(it.date, now));
  const next = items.find((it) => it.view === VIEW.pending);
  const legend = Object.entries(DAY_KIND).map(([day, { label, color }]) =>
    h('span', { class: 'key', style: `--c:${color}` }, label, h('b', {}, String(items.filter((it) => it.view.day === day).length))));
  const clearAll = async () => {
    if (await confirmDialog({ title: '清空整個佇列？', body: '包含已完成的紀錄；已經送到系統的日誌不受影響。', ok: '清空佇列' })) { saveQueue([]); ui.render(); }
  };
  const retry = () => { patchItems(Object.fromEntries(failed.map((it) => [it.id, { status: STATUS.pending, error: null }]))); ui.render(); };
  const sendNow = async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog({ title: `立即送出 ${due.length} 筆已到期日誌？`, body: '會馬上送到工作日誌系統，每筆結果都會通知。', ok: '立即送出' }))) return;
    btn.disabled = true;
    btn.textContent = '送出中…';
    await processDue({ force: true }).catch((err) => toast({ tone: 'error', title: '送出失敗', body: err.message, timeout: RESULT_MS }));
    ui.render();
  };
  return [
    h('div', { class: 'body' }, strip,
      h('div', { class: 'meta' }, legend, h('span', { class: 'grow' }),
        h('span', { class: 'muted' }, next ? `下一筆 ${next.date.slice(5)} ${next.end} 後自動送出` : '')),
      h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, ['狀態', '日期', '時段', '時數', '工作內容 / 計畫', '紀錄'].map((t) => h('th', {}, t)))),
        h('tbody', {}, items.map((it) => h('tr', {},
          h('td', {}, statusPill(it)),
          h('td', { class: 'date' }, it.date.slice(5), h('small', {}, weekday(it.date))),
          h('td', { class: 'num' }, `${it.start}–${it.end}`),
          h('td', { class: 'num' }, String(hoursOf(it.start, it.end))),
          h('td', { class: 'desc', title: it.plan }, h('span', { class: 'clip' }, it.desc), h('span', { class: 'clip sub' }, it.plan)),
          h('td', { class: it.status === STATUS.error ? 'err' : 'muted' }, recordText(it)))))))),
    h('footer', {},
      h('button', { class: 'danger ghost', onclick: clearAll }, '清空佇列'),
      h('span', { class: 'grow' }),
      failed.length > 0 && h('button', { onclick: retry }, `重試失敗 ${failed.length} 筆`),
      due.length > 0 && h('button', { class: 'primary', onclick: sendNow }, `立即送出已到期 ${due.length} 筆`)),
  ];
}

function plannerTag(e, contractId, { doneKeys, fillable, now }) {
  if (doneKeys.has(e.key)) return ['ok', '已完成'];
  if (!inWindow(e.date, now)) return ['', '已逾期'];
  if (now < dueTime(e)) return ['info', '排程'];
  return fillable && !fillable.has(`${e.date},${contractId}`) ? ['', '系統未列出'] : ['warn', '已到期'];
}

function plannerView(ui, { events, plans, fillable, now }) {
  const prefs = { jitter: true, ...GM_getValue(KEY.prefs) };
  const entries = () => planEntries(events, now, prefs);
  const ctx = { doneKeys: new Set(loadQueue(now).filter((it) => it.status === STATUS.done).map((it) => it.key)), fillable, now };
  const rows = entries().map((e) => {
    const { id: contractId = null, desc = '' } = plans[e.plan] ?? {};
    const tag = plannerTag(e, contractId, ctx);
    return { ...e, contractId, desc, include: tag[0] === 'warn' || tag[0] === 'info', tag, locked: tag[0] === 'ok' };
  });
  const tbody = h('tbody');
  const summary = h('span', { class: 'muted' });
  const enqueueBtn = h('button', { class: 'primary', onclick: enqueue });
  const all = h('input', { type: 'checkbox', 'aria-label': '全選' });
  const editable = () => rows.filter((r) => !r.locked);
  let lastClicked = -1;

  function refresh() {
    const chosen = rows.filter((r) => r.include);
    const blocked = chosen.filter((r) => problemsOf(r).some(([t]) => t === 'error')).length;
    const hours = chosen.reduce((s, r) => s + (hoursOf(r.start, r.end) || 0), 0);
    summary.textContent = `已選 ${chosen.length} / ${rows.length} 筆，共 ${hours} 小時${blocked ? `，${blocked} 筆需修正` : ''}`;
    enqueueBtn.textContent = `排入自動填寫 ${chosen.length} 筆`;
    enqueueBtn.disabled = !chosen.length || blocked > 0;
    all.checked = editable().length > 0 && editable().every((r) => r.include);
    all.indeterminate = !all.checked && editable().some((r) => r.include);
  }

  function rowEl(r, i) {
    const issues = h('span', { class: 'issues' });
    const hoursCell = h('td', { class: 'num' });
    const tr = h('tr', {});
    const update = () => {
      const hrs = hoursOf(r.start, r.end);
      const bad = Number.isNaN(hrs);
      hoursCell.textContent = bad ? '—' : String(hrs);
      issues.replaceChildren(h('span', { class: `pill ${r.tag[0]}` }, r.tag[1]),
        ...problemsOf(r).map(([t, m]) => h('span', { class: `pill ${t === 'error' ? 'bad' : 'warn'}` }, m)));
      start.classList.toggle('invalid', bad);
      end.classList.toggle('invalid', bad);
      desc.classList.toggle('invalid', !r.desc.trim());
      tr.classList.toggle('off', !r.include);
      refresh();
    };
    const toggle = (e) => {
      const range = e.shiftKey && lastClicked >= 0 ? rows.slice(Math.min(lastClicked, i), Math.max(lastClicked, i) + 1) : [r];
      for (const x of range) if (!x.locked) x.include = e.target.checked;
      lastClicked = i;
      redrawRows();
    };
    const box = h('input', { type: 'checkbox', checked: r.include, disabled: r.locked, 'aria-label': `納入 ${r.date} ${r.start}`, onclick: toggle });
    const start = timeField(r, 'start', update);
    const end = timeField(r, 'end', update);
    const desc = h('input', { type: 'text', class: 'text', value: r.desc, maxlength: DESC_MAX, disabled: r.locked, 'aria-label': '工作內容', placeholder: '工作內容（必填）',
      oninput: (e) => { r.desc = e.target.value; update(); } });
    tr.append(
      h('td', {}, box),
      h('td', { class: 'date' }, r.date.slice(5), h('small', {}, weekday(r.date))),
      h('td', {}, h('span', { class: 'times' }, start, '–', end)), hoursCell,
      h('td', { class: 'desc', title: r.plan }, desc, h('span', { class: 'clip sub' }, r.plan)),
      h('td', {}, issues));
    update();
    return tr;
  }
  function redrawRows() { tbody.replaceChildren(...rows.map(rowEl)); refresh(); }

  all.addEventListener('change', () => { for (const r of editable()) r.include = all.checked; redrawRows(); });
  const bulk = h('input', { type: 'text', class: 'text', maxlength: DESC_MAX, placeholder: '統一工作內容…', 'aria-label': '統一工作內容' });
  const applyBulk = () => {
    const text = bulk.value.trim();
    if (!text) { bulk.focus(); return; }
    for (const r of editable()) if (r.include) r.desc = text;
    redrawRows();
  };
  const jitter = h('input', { type: 'checkbox', checked: prefs.jitter, onchange: () => {
    prefs.jitter = jitter.checked;
    GM_setValue(KEY.prefs, prefs);
    const fresh = new Map(entries().map((e) => [e.key, [e.start, e.end]]));
    for (const r of editable()) [r.start, r.end] = fresh.get(r.key);
    redrawRows();
  } });

  function enqueue() {
    const keep = loadQueue(now).filter((it) => monthKeyOf(it.date) !== ui.month.key || it.status === STATUS.done);
    const items = editable().filter((r) => r.include).map(({ key, plan, contractId, date, start, end, desc }) => (
      { id: uid(), key, plan, contractId, date, start, end, desc: desc.trim(), status: STATUS.pending, error: null, at: null }));
    saveQueue([...keep, ...items]);
    const dueNow = items.filter((it) => isDue(it, Date.now())).length;
    toast({ tone: 'success', stub: { big: String(items.length), small: '筆' }, title: '已排入自動填寫',
      body: dueNow ? `其中 ${dueNow} 筆已到期：可按「立即送出」，或等下次開啟任何網頁時自動送出。` : '到期後開啟任何網頁時會自動送出。' });
    ui.closePlanner();
  }

  redrawRows();
  const range = `${fmtDate(new Date(windowStart(now))).slice(5)}–${fmtDate(new Date(now)).slice(5)}`;
  const kbd = (t) => h('kbd', {}, t);
  return [
    h('div', { class: 'body' },
      h('div', { class: 'toolbar' },
        h('span', { class: 'pill info' }, `系統可填期間 ${range}`),
        fillable == null && h('span', { class: 'pill warn' }, '無法讀取系統可填清單'),
        h('span', { class: 'grow' }),
        h('label', { title: '開始提早、結束延後 1–5 分鐘（與舊版相同）' }, jitter, '時間隨機偏移'),
        h('span', { class: 'bulk' }, bulk, h('button', { onclick: applyBulk }, '套用到已選'))),
      rows.length
        ? [h('div', { class: 'scroll' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, all), ...['日期', '時段', '時數', '工作內容 / 計畫', '狀態'].map((t) => h('th', {}, t)))),
          tbody)),
        h('div', { class: 'hint' }, '時間可直接打 ', kbd('0930'), '、', kbd('930'), ' 或 ', kbd('9:30'), '；', kbd('↑'), kbd('↓'), ' 調 1 分，加 ', kbd('Shift'),
          ' 調 10 分；', kbd('Enter'), ' 跳到下一列。勾選時按住 ', kbd('Shift'), ' 可連選。')]
        : h('div', { class: 'empty' }, h('p', {}, h('b', {}, '本月班表沒有可填的工作')))),
    h('footer', {}, h('button', { class: 'ghost', onclick: ui.closePlanner }, '取消'), summary, h('span', { class: 'grow' }), enqueueBtn),
  ];
}

function mountPanel() {
  const anchor = document.querySelector(`form[action='${PATH.apply}']`) ?? document.querySelector('#page-wrapper > :last-child');
  const host = h('div', { 'data-yt-worklog': 'panel' });
  anchor.after(host);
  const root = host.attachShadow({ mode: 'open' });
  const card = h('section', { class: 'card', 'aria-label': '工作日誌自動填寫' });
  root.append(h('style', {}, panelCss()), h('div', { class: 'frame' }, card));
  const month = monthOf(Date.now());
  let planner = null;

  const ui = {
    month, intro: true,
    render() {
      const header = h('header', {},
        stubOf({ big: String(month.num), small: '月' }),
        h('div', { class: 'htext' }, h('h2', {}, '工作日誌自動填寫'),
          h('div', { class: 'sub' }, planner ? '確認時段與工作內容，排入後到期會自動送出' : `${month.y} 年 ${month.num} 月，到期後開啟任何網頁就會自動送出`)),
        h('div', { class: 'hact' }, !planner && h('button', { class: 'primary', onclick: openPlanner }, `規劃 ${month.num} 月日誌`)));
      card.replaceChildren(header, ...(planner ?? queueView(ui)));
      ui.intro = false;
    },
    closePlanner() { planner = null; ui.render(); },
  };

  async function openPlanner() {
    planner = [h('div', { class: 'body', 'aria-busy': 'true' }, h('p', { class: 'muted' }, '讀取班表與合約…'), [1, 2, 3].map(() => h('div', { class: 'skeleton' })))];
    ui.render();
    try {
      const now = Date.now();
      const events = JSON.parse(await getText(PATH.calendar));
      const plans = await loadContracts(now, { fresh: true });
      const fillable = await loadFillable().catch(() => null);
      planner = plannerView(ui, { events, plans, fillable, now });
    } catch (e) {
      planner = [h('div', { class: 'body' }, h('p', { class: 'err' }, `讀取失敗：${e.message}`), h('button', { onclick: ui.closePlanner }, '返回'))];
    }
    ui.render();
  }

  ui.render();
  GM_addValueChangeListener(KEY.queue, (_k, _old, _new, remote) => { if (remote && !planner) ui.render(); });
  return {
    render: ui.render,
    plan: () => { host.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' }); if (!planner) openPlanner(); },
  };
}

// ─── 進入點：閒置的網頁只讀 4 個小值（登入、延後、有排程的月份、下次到期） ─────
function main() {
  const onWebapp = location.hostname === HOST;
  const flow = loginFlow();
  if (flow && continueLogin(flow, onWebapp)) return;
  const panel = onWebapp && location.pathname.startsWith(PATH.log) ? mountPanel() : null;
  if (!flow) maybeRemind(panel?.plan);
  processDue().then(() => panel?.render(), (e) => console.warn('[工作日誌] 自動送出暫停，下次載入網頁會再試：', e));
}

if (typeof __WORKLOG_TEST__ === 'function') {
  __WORKLOG_TEST__({
    planEntries, splitShift, pickShifts, planNameOf, formBody, hoursOf, tableRows, problemsOf, fmtDate, fmtTime, parseTime, addMinutes, toast, confirmDialog,
  });
}
main();
