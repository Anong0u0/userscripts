// ==UserScript==
// @name                 B站搜索：屏蔽无关推荐 + 恢复分区筛选
// @name:zh-CN           B站搜索：屏蔽无关推荐 + 恢复分区筛选
// @name:zh-TW           B站搜尋：過濾無關推薦 + 恢復分區篩選
// @name:en              Bilibili Search: Block Unrelated Recommendations + Restore Category Filter
// @namespace            Anong0u0
// @version              1.1.0
// @description          让B站搜索不再混入个性化推荐，找回被移除的分区筛选，可隐藏标题没有关键词高亮的结果。控制项整合在「更多筛选」中。
// @description:zh-CN    让B站搜索不再混入个性化推荐，找回被移除的分区筛选，可隐藏标题没有关键词高亮的结果。控制项整合在「更多筛选」中。
// @description:zh-TW    讓B站搜尋不再混入個人化推薦，找回被移除的分區篩選，可隱藏標題沒有關鍵字高亮的結果。控制項整合在「更多筛选」中。
// @description:en       Stops Bilibili search from padding results with personalized recommendations, restores the removed category filter, and can hide results without a keyword highlight. Controls blend into the native filter panel.
// @author               Anong0u0
// @license              MIT
// @icon                 https://www.bilibili.com/favicon.ico
// @match                https://search.bilibili.com/*
// @run-at               document-start
// @noframes
// @grant                none
// ==/UserScript==

// @ts-check
// 腳本管理器會把整份腳本包在函式裡執行，頂層宣告不會外洩到頁面，所以不需要 IIFE。

/** @typedef {{ id: number, name: string, subs: [number, string][] }} Partition */
/** @typedef {'zh-CN' | 'zh-TW' | 'en'} Locale */
/** @typedef {'pubtime' | 'hide' | 'strict'} Toggle */
/** @typedef {{ pubtime: boolean, hide: boolean, strict: boolean }} Settings */
/** @typedef {{ main: number, sub: number, hide: boolean }} PartitionState */

const MESSAGES = {
  'zh-CN': {
    name: 'B站搜索：屏蔽无关推荐 + 恢复分区筛选',
    pubtime: '屏蔽无关推荐',
    pubtimeTip: '自动加上「发布时间：全部」筛选，B站就不会再用推荐补满结果',
    hide: '隐藏无高亮',
    hideTip: '隐藏标题没有关键词高亮的卡片（选择分区时单独记忆，默认关闭）',
    strict: '严格匹配',
    strictTip: '只看标题：需命中全部关键词',
    loopStopped: '网站似乎移除了时间筛选，已停止自动重新加载',
    saveFailed: '无法保存设置',
    noWbiKey: '找不到 WBI 签名密钥，本次请求未套用分区筛选',
  },
  'zh-TW': {
    name: 'B站搜尋：過濾無關推薦 + 恢復分區篩選',
    pubtime: '過濾無關推薦',
    pubtimeTip: '自動加上「發布時間：全部」篩選，B站就不會再用推薦補滿結果',
    hide: '隱藏無高亮',
    hideTip: '隱藏標題沒有關鍵字高亮的卡片（選擇分區時另外記憶，預設關閉）',
    strict: '嚴格比對',
    strictTip: '只看標題：需命中全部關鍵字',
    loopStopped: '網站似乎移除了時間篩選，已停止自動重新載入',
    saveFailed: '無法儲存設定',
    noWbiKey: '找不到 WBI 簽章金鑰，這次請求沒有套用分區篩選',
  },
  en: {
    name: 'Bilibili Search: Block Unrelated Recommendations + Restore Category Filter',
    pubtime: 'Block recommendations',
    pubtimeTip: 'Adds an all-time publish-date filter so Bilibili stops mixing in recommendations',
    hide: 'Hide unhighlighted',
    hideTip:
      'Hide cards whose title has no keyword highlight (remembered separately and off by default when a category is selected)',
    strict: 'Strict match',
    strictTip: 'Titles only: every keyword must be highlighted',
    loopStopped: 'The site seems to strip the date filter; stopped reloading to avoid a loop',
    saveFailed: 'Could not save settings',
    noWbiKey: 'WBI signing key not found; the category filter was not applied to this request',
  },
};

/**
 * @param {readonly string[]} languages
 * @returns {Locale}
 */
const pickLocale = (languages) => {
  const chinese = languages.find((language) => /^zh\b/i.test(language));
  if (!chinese) return 'en';
  return /^zh-(?:tw|hk|mo|hant)\b/i.test(chinese) ? 'zh-TW' : 'zh-CN';
};

// 2009-01-01，早於 B 站最早仍可見的影片 av7（2009-06-26）
const BEGIN_S = 1230739200;
const SEARCH_PATH = /^\/(?:all|video)\/?$/;

/**
 * 結束時間設太遠（例如 2100 年）B 站會回傳 0 筆，所以只到今天結束。
 * @param {number} nowMs
 */
const endOfDay = (nowMs) => new Date(nowMs).setHours(23, 59, 59, 0) / 1000;

/**
 * @param {string} href
 * @param {number} nowMs
 */
const withPubtime = (href, nowMs) => {
  const url = new URL(href);
  if (!SEARCH_PATH.test(url.pathname) || !url.searchParams.get('keyword')) return null;
  const begin = Number(url.searchParams.get('pubtime_begin_s'));
  const end = Number(url.searchParams.get('pubtime_end_s'));
  const hasFilter = begin > 0 && end > 0;
  const isOwnAndExpired = begin === BEGIN_S && end < nowMs / 1000;
  if (hasFilter && !isOwnAndExpired) return null;
  url.searchParams.set('pubtime_begin_s', String(BEGIN_S));
  url.searchParams.set('pubtime_end_s', String(endOfDay(nowMs)));
  return url.href;
};

/**
 * @param {string} href
 */
const withoutPubtime = (href) => {
  const url = new URL(href);
  if (Number(url.searchParams.get('pubtime_begin_s')) !== BEGIN_S) return null;
  url.searchParams.delete('pubtime_begin_s');
  url.searchParams.delete('pubtime_end_s');
  return url.href;
};

/**
 * @param {string} keyword
 */
const segmentCount = (keyword) =>
  keyword.normalize('NFKC').match(/\p{sc=Han}+|[[\p{L}\p{N}]--\p{sc=Han}]+/gv)?.length ?? 0;

/**
 * 比數量而不比文字：輸入繁體「不讓」時，B 站高亮的是簡體「不让」。
 * @param {string[]} terms
 * @param {number} need
 */
const isPartial = (terms, need) =>
  need > 1 && terms.length > 0 && new Set(terms.map((t) => t.normalize('NFKC').toLowerCase())).size < need;

/**
 * @param {string} text
 * @returns {Partition[]}
 */
const parsePartitions = (text) =>
  text
    .trim()
    .split('\n')
    .map((line) => {
      const [main, ...subs] = line.split('|').map((item) => {
        const space = item.indexOf(' ');
        return /** @type {[number, string]} */ ([Number(item.slice(0, space)), item.slice(space + 1)]);
      });
      return { id: main[0], name: main[1], subs };
    });

// 取自 B 站搜尋頁前端程式碼。2025 年取消二級分區後，搜尋 API 仍只認這些舊 ID（tid_v2 無效）。
const PARTITIONS = parsePartitions(`
1 动画|24 MAD·AMV|25 MMD·3D|47 短片·手书|257 配音|210 手办·模玩|86 特摄|253 动漫杂谈|27 综合
13 番剧|32 完结动画|33 连载动画|51 资讯|152 官方延伸
167 国创|153 国产动画|168 国产原创相关|169 布袋戏|195 动态漫·广播剧|170 资讯
3 音乐|28 原创音乐|31 翻唱|59 演奏|30 VOCALOID·UTAU|29 音乐现场|193 MV|243 乐评盘点|244 音乐教学|130 音乐综合
129 舞蹈|20 宅舞|198 街舞|199 明星舞蹈|200 国风舞蹈|255 手势·网红舞|154 舞蹈综合|156 舞蹈教程
4 游戏|17 单机游戏|171 电子竞技|172 手机游戏|65 网络游戏|173 桌游棋牌|121 GMV|136 音游|19 Mugen
36 知识|201 科学科普|124 社科·法律·心理|228 人文历史|207 财经商业|208 校园学习|209 职业职场|229 设计·创意|122 野生技能协会
188 科技|95 数码|230 软件应用|231 计算机技术|232 科工机械|233 极客DIY
234 运动|235 篮球|249 足球|164 健身|236 竞技体育|237 运动文化|238 运动综合
223 汽车|258 汽车知识科普|227 购车攻略|247 新能源车|245 赛车|246 改装玩车|240 摩托车|248 房车|176 汽车生活
160 生活|138 搞笑|254 亲子|250 出行|251 三农|239 家居房产|161 手工|162 绘画|21 日常
211 美食|76 美食制作|212 美食侦探|213 美食测评|214 田园美食|215 美食记录
217 动物圈|218 喵星人|219 汪星人|222 小宠异宠|221 野生动物|220 动物二创|75 动物综合
119 鬼畜|22 鬼畜调教|26 音MAD|126 人力VOCALOID|216 鬼畜剧场|127 教程演示
155 时尚|157 美妆护肤|252 仿妆cos|158 穿搭|159 时尚潮流
202 资讯|203 热点|204 环球|205 社会|206 综合
5 娱乐|241 娱乐杂谈|262 CP安利|263 颜值安利|242 粉丝创作|264 娱乐资讯|137 明星综合|71 综艺
181 影视|182 影视杂谈|183 影视剪辑|260 影视整活|259 AI影像|85 小剧场|256 短片|184 预告·资讯|261 影视综合
177 纪录片|37 人文·历史|178 科学·探索·自然|179 军事|180 社会·美食·旅行
23 电影|147 国产电影|145 欧美电影|146 日本电影|83 其他国家
11 电视剧|185 国产剧|187 海外剧
`);

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_CONSTS = Int32Array.from({ length: 64 }, (_, i) => Math.abs(Math.sin(i + 1)) * 2 ** 32);

/**
 * Web Crypto 不提供 MD5，WBI 簽章又需要它。
 * @param {string} text
 */
const md5 = (text) => {
  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const words = new Int32Array(padded.buffer);
  words[words.length - 2] = bytes.length * 8;
  const state = Int32Array.of(0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476);
  for (let offset = 0; offset < words.length; offset += 16) {
    let [a, b, c, d] = state;
    for (let i = 0; i < 64; i++) {
      const mix =
        i < 16 ? (b & c) | (~b & d) : i < 32 ? (d & b) | (~d & c) : i < 48 ? b ^ c ^ d : c ^ (b | ~d);
      const pick = i < 16 ? i : i < 32 ? 5 * i + 1 : i < 48 ? 3 * i + 5 : 7 * i;
      const sum = (a + mix + MD5_CONSTS[i] + words[offset + (pick & 15)]) | 0;
      const shift = MD5_SHIFTS[((i >> 4) << 2) | (i & 3)];
      a = d;
      d = c;
      c = b;
      b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
    }
    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
  }
  return Array.from(new Uint8Array(state.buffer), (v) => v.toString(16).padStart(2, '0')).join('');
};

const MIXIN_ORDER = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39,
  12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63,
  57, 62, 11, 36, 20, 34, 44, 52,
];

/**
 * @param {string} imgKey
 * @param {string} subKey
 */
const mixinKey = (imgKey, subKey) =>
  MIXIN_ORDER.map((i) => (imgKey + subKey)[i])
    .join('')
    .slice(0, 32);

/**
 * @param {URL} url
 * @param {string} key
 */
const signWbi = (url, key) => {
  const signed = new URL(url);
  signed.searchParams.delete('w_rid');
  signed.searchParams.set('wts', String(Math.round(Date.now() / 1000)));
  const query = [...signed.searchParams.keys()]
    .sort()
    .map(
      (k) =>
        `${encodeURIComponent(k)}=${encodeURIComponent((signed.searchParams.get(k) ?? '').replace(/[!'()*]/g, ''))}`,
    )
    .join('&');
  signed.searchParams.set('w_rid', md5(query + key));
  return signed;
};

const t = MESSAGES[pickLocale(navigator.languages)];
const LOG = `[${t.name}]`;
const SETTINGS_KEY = 'bsc-settings';
const PARTITION_KEY = 'bsc-partition';
const REDIRECT_KEY = 'bsc-redirect';
const CELL = '.video-list > div';
const CARD = '.bili-video-card';
const HIGHLIGHT = '.bili-video-card__info--tit em.keyword';
const html = document.documentElement;

/**
 * @param {Storage} storage
 * @param {string} key
 * @returns {Record<string, unknown>}
 */
const read = (storage, key) => {
  try {
    return JSON.parse(storage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

/**
 * @param {Storage} storage
 * @param {string} key
 * @param {unknown} value
 */
const write = (storage, key, value) => {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(LOG, t.saveFailed, err);
  }
};

/** @type {Settings} */
const settings = { pubtime: true, hide: true, strict: false, ...read(localStorage, SETTINGS_KEY) };
// 分區內強相關結果少，「隱藏無高亮」另外記憶且預設關閉，否則頁面會被藏到只剩幾張
/** @type {PartitionState} */
const partition = { main: 0, sub: 0, hide: false, ...read(sessionStorage, PARTITION_KEY) };
const activeTids = () => partition.sub || partition.main;
/** @param {Toggle} key */
const isOn = (key) => (key === 'hide' && activeTids() ? partition.hide : settings[key]);

/**
 * 同一網址 5 秒內只導一次，避免網站拿掉參數時無限重新載入。
 * @param {string | null} target
 */
const go = (target) => {
  if (!target) return false;
  const last = read(sessionStorage, REDIRECT_KEY);
  if (last.href === target && Date.now() - Number(last.t) < 5000) {
    console.warn(LOG, t.loopStopped);
    return false;
  }
  write(sessionStorage, REDIRECT_KEY, { href: target, t: Date.now() });
  // 先停掉即將被取代的頁面：不再解析、渲染舊結果，也不執行 B 站腳本，畫面只會出現一次
  window.stop();
  location.replace(target);
  return true;
};

const SEARCH_API = /\/x\/web-interface\/wbi\/search\/(type|all\/v2)(?=\?|$)/;
/** @param {string} name */
const storedKey = (name) => (localStorage.getItem(name) ?? '').split('/').pop()?.split('.')[0] ?? '';
const wbiKey = () => mixinKey(storedKey('wbi_img_url'), storedKey('wbi_sub_url'));

/**
 * 先備好、等 B 站啟動時來拿的回應，各用一次。
 * @type {Map<string, { params: string[][], response: Promise<Response | null> }>}
 */
const prepared = new Map();
let warnedNoKey = false;
const nativeFetch = window.fetch;

/**
 * B 站前端會丟掉 tids，後端仍支援：在 B 站自己的請求加上 tids 並重新簽章，結果照樣由 B 站渲染。
 * @param {string} api
 * @param {URL} url
 * @param {RequestInfo | URL} input
 * @param {RequestInit} [init]
 */
const fetchSearch = async (api, url, input, init) => {
  const tids = activeTids();
  if (tids && (api === 'all/v2' || url.searchParams.get('search_type') === 'video')) {
    const key = wbiKey();
    if (key.length === 32) {
      url.searchParams.set('tids', String(tids));
      const signed = signWbi(url, key).href;
      input = input instanceof Request ? new Request(signed, input) : signed;
    } else if (!warnedNoKey) {
      warnedNoKey = true;
      console.warn(LOG, t.noWbiKey);
    }
  }
  const ready = prepared.get(api);
  prepared.delete(api);
  const matches = ready?.params.every(([name, value]) => url.searchParams.get(name) === value);
  return (matches && (await ready?.response)) || nativeFetch.call(window, input, init);
};

window.fetch = (input, init) => {
  const address = input instanceof Request ? input.url : String(input);
  const api = SEARCH_API.exec(address)?.[1];
  return api
    ? fetchSearch(api, new URL(address, location.href), input, init)
    : nativeFetch.call(window, input, init);
};

let serverRendered = true;

/**
 * 直接打開的搜尋頁，第 1 頁由伺服器渲染、沒有篩選。重新載入要再等一整頁，所以改成搶先請求正確的結果，
 * 並丟掉頁面內嵌的舊結果，B 站啟動時就會重新請求並拿到它。條件不符或 B 站改版時退回重新載入。
 * @param {string | null} target
 */
const openFiltered = (target) => {
  if (!target) return;
  const { pathname, searchParams } = new URL(target);
  const key = wbiKey();
  const isPlain =
    pathname === '/all' && !['page', 'order', 'duration'].some((name) => searchParams.has(name));
  if (!isPlain || key.length !== 32 || '__pinia' in window) {
    go(target);
    return;
  }

  const api = new URL('https://api.bilibili.com/x/web-interface/wbi/search/type');
  const tids = activeTids();
  const keyword = searchParams.get('keyword') ?? '';
  api.search = new URLSearchParams({
    search_type: 'video',
    keyword,
    page: '1',
    page_size: '42',
    ad_resource: '5654',
    pubtime_begin_s: searchParams.get('pubtime_begin_s') ?? '',
    pubtime_end_s: searchParams.get('pubtime_end_s') ?? '',
    ...(tids && { tids: String(tids) }),
  }).toString();
  const response = nativeFetch
    .call(window, signWbi(api, key).href, { credentials: 'include' })
    .then(async (res) => ((await res.clone().json()).data?.result ? res : null))
    .catch(() => null);
  prepared.set('type', { params: [...api.searchParams], response });

  history.replaceState(history.state, '', target);
  html.toggleAttribute('data-bsc-stale', true);
  /** @type {any} */
  let state;
  Object.defineProperty(window, '__pinia', {
    configurable: true,
    get: () => state,
    set: (value) => {
      state = value;
      const data = value?.searchResponse?.searchAllResponse;
      if (!data || !value.searchTypeResponse) {
        go(target);
        return;
      }
      // all/v2 本來就不帶時間篩選，內容跟內嵌的相同，不用再請求一次
      prepared.set('all/v2', {
        params: [['keyword', keyword]],
        response: Promise.resolve(Response.json({ code: 0, message: 'OK', ttl: 1, data })),
      });
      delete value.searchResponse;
      delete value.searchTypeResponse;
      serverRendered = false;
      document.querySelector('.search-page')?.replaceChildren();
      html.removeAttribute('data-bsc-stale');
    },
  });
};
if (settings.pubtime) openFiltered(withPubtime(location.href, Date.now()));

const NO_HIGHLIGHT = `${CELL}:has(${CARD}):not(:has(${HIGHLIGHT}))`;
const style = document.createElement('style');
style.textContent = `html[data-bsc-hide] ${NO_HIGHLIGHT}, html[data-bsc-strict] ${NO_HIGHLIGHT},
  html[data-bsc-strict] [data-bsc-partial] { display: none !important; }
  html[data-bsc-stale] .search-page { visibility: hidden; }
  .more-conditions > .search-condition-row:has(> .search-channel-item) { display: none !important; }
  /* 虛線底線是「滑鼠移上去有說明」的慣例提示 */
  .bsc-row > [aria-pressed] { text-decoration: underline dotted; text-underline-offset: 4px; }`;
html.append(style);

const markPartial = () => {
  const need = segmentCount(new URL(location.href).searchParams.get('keyword') ?? '');
  for (const card of document.querySelectorAll(CARD)) {
    const terms = Array.from(card.querySelectorAll(HIGHLIGHT), (em) => em.textContent ?? '');
    (card.closest(CELL) ?? card).toggleAttribute('data-bsc-partial', isPartial(terms, need));
  }
};

const researchInPage = () =>
  /** @type {HTMLElement | null} */ (document.querySelector('.search-button'))?.click();

/**
 * @param {string} label
 * @param {boolean} active
 * @param {() => void} onClick
 * @param {string} [title]
 */
const nativeButton = (label, active, onClick, title) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `vui_button vui_button--tab${active ? ' vui_button--active' : ''} mt_sm mr_sm`;
  button.textContent = label;
  if (title) button.title = title;
  button.addEventListener('click', onClick);
  return button;
};

/** @param {HTMLButtonElement[]} buttons */
const conditionRow = (buttons) => {
  const row = document.createElement('div');
  row.className = 'search-condition-row bsc-row';
  row.append(...buttons);
  return row;
};

/**
 * @param {number} main
 * @param {number} sub
 */
const setPartition = (main, sub) => {
  if (partition.main === main && partition.sub === sub) return;
  Object.assign(partition, { main, sub });
  write(sessionStorage, PARTITION_KEY, partition);
  renderFilterRows();
  applyModes();
  researchInPage();
};

/** @param {Toggle} key */
const toggle = (key) => {
  const value = !isOn(key);
  if (key === 'hide' && activeTids()) {
    partition.hide = value;
    write(sessionStorage, PARTITION_KEY, partition);
  } else {
    settings[key] = value;
    write(localStorage, SETTINGS_KEY, settings);
  }
  // 網址帶著本腳本的時間篩選時，B 站會一直沿用，只能重新載入拿掉；其他情況頁內重搜即可
  if (key === 'pubtime' && !value) {
    write(sessionStorage, REDIRECT_KEY, {}); // 手動切換不受防重導限制
    if (go(withoutPubtime(location.href))) return;
  }
  renderFilterRows();
  applyModes();
  if (key === 'pubtime') researchInPage();
};

/**
 * @param {string} label
 * @param {Toggle} key
 * @param {string} title
 */
const toggleButton = (label, key, title) => {
  const button = nativeButton(label, isOn(key), () => toggle(key), title);
  button.setAttribute('aria-pressed', String(isOn(key)));
  return button;
};

// 「用户」等分頁也有篩選區，篩選列只放在「綜合／影片」分頁。
// 分區列屬於 B 站原生篩選，跟頁面一樣只用簡體；只有本腳本自己的開關做翻譯。
const renderFilterRows = () => {
  const container = document.querySelector('.more-conditions');
  if (!container) return;
  for (const old of container.querySelectorAll(':scope > .bsc-row')) old.remove();
  if (!SEARCH_PATH.test(location.pathname)) return;
  const selected = PARTITIONS.find((p) => p.id === partition.main);
  const rows = [
    conditionRow([
      nativeButton('全部分区', !partition.main, () => setPartition(0, 0)),
      ...PARTITIONS.map((p) => nativeButton(p.name, p.id === partition.main, () => setPartition(p.id, 0))),
    ]),
  ];
  if (selected) {
    rows.push(
      conditionRow([
        nativeButton('全部', !partition.sub, () => setPartition(selected.id, 0)),
        ...selected.subs.map(([id, name]) =>
          nativeButton(name, id === partition.sub, () => setPartition(selected.id, id)),
        ),
      ]),
    );
  }
  rows.push(
    conditionRow([
      toggleButton(t.pubtime, 'pubtime', t.pubtimeTip),
      toggleButton(t.hide, 'hide', t.hideTip),
      toggleButton(t.strict, 'strict', t.strictTip),
    ]),
  );
  container.append(...rows);
};

// 換到「用户」等分頁再回來時，B 站會重建篩選區
let queued = false;
const sync = () => {
  queued = false;
  const shown = Boolean(document.querySelector('.more-conditions > .bsc-row'));
  if (shown !== SEARCH_PATH.test(location.pathname)) renderFilterRows();
  if (settings.strict) markPartial();
};
const scheduleSync = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(sync);
};
const observer = new MutationObserver(scheduleSync);

const applyModes = () => {
  html.toggleAttribute('data-bsc-hide', isOn('hide'));
  html.toggleAttribute('data-bsc-strict', settings.strict);
  if (document.readyState === 'loading') return;
  // 搜尋列本身不會被重建；只有嚴格模式需要跟著結果重新標記，才監看整頁
  observer.disconnect();
  const target = settings.strict ? document.getElementById('app') : document.querySelector('.search-header');
  observer.observe(target ?? html, { childList: true, subtree: true });
  if (settings.strict) markPartial();
};
applyModes();

// 頁內換關鍵字、換分頁時，B 站會先換成不帶時間篩選的網址再搜尋。在路由守衛把篩選補回網址，
// B 站就照自己的邏輯改送有篩選的搜尋：不用重新載入，也不會先閃過混入推薦的結果。
const guardRoutes = () => {
  /** @type {any} */
  const app = document.getElementById('app');
  app?.__vue_app__?.config?.globalProperties?.$router?.beforeEach((/** @type {{ fullPath: string }} */ to) =>
    settings.pubtime
      ? withPubtime(location.origin + to.fullPath, Date.now())?.slice(location.origin.length)
      : undefined,
  );
};

// 守衛沒裝上時（例如 B 站改版）的保底：網址掉了篩選就重新導向
globalThis.navigation?.addEventListener('currententrychange', () => {
  if (settings.pubtime && go(withPubtime(location.href, Date.now()))) return;
  scheduleSync();
});

/**
 * @param {() => void} fn
 * @param {number} [tries]
 */
const whenVueReady = (fn, tries = 100) => {
  if ('__vue_app__' in (document.getElementById('app') ?? {})) fn();
  else if (tries > 0) setTimeout(() => whenVueReady(fn, tries - 1), 50);
};

const onReady = () => {
  // 內嵌資料一直沒出現，代表 B 站改版了
  if (html.hasAttribute('data-bsc-stale') && go(location.href)) return;
  renderFilterRows();
  applyModes();
  whenVueReady(() => {
    guardRoutes();
    // 第 1 頁由伺服器渲染、不帶分區，讓 B 站在頁內重搜一次
    if (serverRendered && activeTids() && SEARCH_PATH.test(location.pathname)) researchInPage();
  });
};
// 腳本管理器偶爾會在 DOMContentLoaded 之後才注入
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', onReady);
} else {
  onReady();
}
