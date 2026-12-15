// ==UserScript==
// @name                 B站增强点赞投币记录
// @name:zh-CN           B站增强点赞投币记录
// @name:zh-TW           B站增強點讚投幣記錄
// @name:en              Bilibili Enhanced Like & Coin History
// @namespace            Anong0u0
// @version              1.0.0
// @description          把点赞、投币记录变成原生收藏夹，可翻页、搜索、排序，并在本地持续累积。
// @description:zh-CN    把点赞、投币记录变成原生收藏夹，可翻页、搜索、排序，并在本地持续累积。
// @description:zh-TW    把點讚、投幣記錄變成原生收藏夾，可翻頁、搜尋、排序，並在本機持續累積。
// @description:en       Browse liked and coined videos as native favorites folders with paging, search and sorting, plus a growing local archive.
// @author               Anong0u0
// @license              MIT
// @icon                 https://www.bilibili.com/favicon.ico
// @match                https://space.bilibili.com/*
// @match                https://www.bilibili.com/*
// @connect              app.bilibili.com
// @run-at               document-start
// @noframes
// @grant                GM.xmlHttpRequest
// @grant                GM_addStyle
// @grant                GM_getValue
// @grant                GM_setValue
// @grant                GM_deleteValue
// @grant                GM_registerMenuCommand
// @grant                unsafeWindow
// ==/UserScript==

'use strict';

const MESSAGES = {
    'zh-CN': {
        like: '点赞的视频',
        coin: '投币的视频',
        published: '发布于{$0}',
        coined: '投币于{$0}',
        more: '查看更多',
        signIn: '登录 App 端，同步更多点赞',
        signInTitle: '登录 App 端',
        signOut: '退出 App 端登录',
        loadingQr: '正在获取二维码…',
        scan: '用手机 B 站扫码并确认',
        confirm: '已扫码，请在手机上确认',
        signedIn: '登录成功，正在载入…',
        wrongAccount: '扫码账号与网页登录的不同',
        noLikes: 'App 端没有返回点赞记录',
        failed: '登录失败：',
        readOnly: '此收藏夹为只读',
    },
    'zh-TW': {
        like: '點讚的影片',
        coin: '投幣的影片',
        published: '發布於{$0}',
        coined: '投幣於{$0}',
        more: '查看更多',
        signIn: '登入 App 端，同步更多點讚',
        signInTitle: '登入 App 端',
        signOut: '登出 App 端',
        loadingQr: '正在取得 QR Code…',
        scan: '用手機 B 站掃碼並確認',
        confirm: '已掃碼，請在手機上確認',
        signedIn: '登入成功，正在載入…',
        wrongAccount: '掃碼帳號與網頁登入的不同',
        noLikes: 'App 端沒有傳回點讚記錄',
        failed: '登入失敗：',
        readOnly: '此收藏夾為唯讀',
    },
    en: {
        like: 'Liked videos',
        coin: 'Coined videos',
        published: 'Published {$0}',
        coined: 'Coined {$0}',
        more: 'View more',
        signIn: 'Sign in to the app API to sync more likes',
        signInTitle: 'Sign in to the app API',
        signOut: 'Sign out of the app API',
        loadingQr: 'Loading QR code…',
        scan: 'Scan with the Bilibili app and confirm',
        confirm: 'Scanned. Confirm on your phone',
        signedIn: 'Signed in, loading…',
        wrongAccount: 'The scanned account differs from the one signed in here',
        noLikes: 'The app API returned no liked videos',
        failed: 'Sign-in failed: ',
        readOnly: 'This folder is read-only',
    },
};

function pickLocale(languages) {
    const chinese = languages.find((l) => /^zh\b/i.test(l));
    if (!chinese) return 'en';
    return /^zh-(tw|hk|mo|hant)\b/i.test(chinese) ? 'zh-TW' : 'zh-CN';
}

const t = MESSAGES[pickLocale(navigator.languages)];

// 負數 id 不會和真實收藏夾衝突
const FOLDERS = {
    '-1': {
        kind: 'like',
        title: t.like,
        label: t.published,
        icon: '<foreignObject width="20" height="20"><i class="vui_icon sic-BDC-hand_thumbsup_line"></i></foreignObject>',
    },
    '-2': {
        kind: 'coin',
        title: t.coin,
        label: t.coined,
        icon: '<g fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="10" cy="10" r="7.3"/><path d="M7 7.3h6M10 7.3v5.9"/></g>',
    },
};
const DEFAULT_POSITIONS = { '-1': 1, '-2': 2 };
const SYNC_INTERVAL = 30 * 60e3;
const APP_PAGE = 20;
const APP_BATCH = 6;
const INVALID_TITLE = '已失效视频'; // B 站回傳的固定字串
// TV 端金鑰，access_key 只認簽發它的那一組
const APP_KEY = '4409e2ce8ffd12b8';
const APP_SEC = '59b43e04ad6965f34319062b478f83dd';

const nativeFetch = fetch;
const onSpace = location.hostname === 'space.bilibili.com';
const ownMid = () => document.cookie.match(/\bDedeUserID=(\d+)/)?.[1];
const pageMid = () => location.pathname.match(/^\/(\d+)/)?.[1];
const isOwn = (mid) => mid === ownMid();
const warn = (e) => console.warn(`[${GM_info.script.name}]`, e);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function memo(fn) {
    const cache = new Map();
    return (key) => {
        if (!cache.has(key)) {
            const value = fn(key);
            cache.set(key, value);
            value.catch?.(() => cache.delete(key));
        }
        return cache.get(key);
    };
}

// ---------- API ----------

function unwrap({ code, message, data }) {
    if (code !== 0) throw Object.assign(new Error(message), { code });
    return data;
}

async function api(path, params) {
    const res = await nativeFetch(`https://api.bilibili.com${path}?${new URLSearchParams(params)}`, { credentials: 'include' });
    return unwrap(await res.json());
}

const MD5_SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const MD5_CONSTS = Int32Array.from({ length: 64 }, (_, i) => Math.abs(Math.sin(i + 1)) * 2 ** 32);

// Web Crypto 不支援 MD5，簽名又需要它
function md5(text) {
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
            const mix = i < 16 ? (b & c) | (~b & d) : i < 32 ? (d & b) | (~d & c) : i < 48 ? b ^ c ^ d : c ^ (b | ~d);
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
}

function sign(params) {
    const query = new URLSearchParams({ ...params, appkey: APP_KEY, ts: Math.floor(Date.now() / 1000) });
    query.sort();
    query.append('sign', md5(query + APP_SEC));
    return query;
}

function getToken(mid) {
    const token = GM_getValue('token');
    return token && token.mid === mid && token.expires > Date.now() ? token.key : null;
}

async function likeArc(mid, pn) {
    const params = { vmid: mid, pn, ps: APP_PAGE };
    const token = getToken(mid);
    const query = token ? sign({ ...params, access_key: token }) : new URLSearchParams(params);
    const { response } = await GM.xmlHttpRequest({
        url: `https://app.bilibili.com/x/v2/space/likearc?${query}`,
        responseType: 'json',
        anonymous: true,
    });
    const { count, item } = unwrap(response);
    return {
        count,
        records: (item ?? []).filter((v) => v.goto === 'av').map((v) => ({
            id: +v.param, title: v.title, author: v.author, cover: v.cover, pubtime: v.ctime, play: v.play,
        })),
    };
}

async function fetchLikes(load, known = new Set()) {
    const likes = [];
    for (let pn = 1; ; pn += APP_BATCH) {
        const pages = await Promise.all(Array.from({ length: APP_BATCH }, (_, i) => load(pn + i)));
        likes.push(...pages.flatMap((p) => p.records));
        const ended = (pn + APP_BATCH - 1) * APP_PAGE >= pages[0].count;
        if (ended || likes.some((r) => known.has(r.id))) return likes;
    }
}

const fromWeb = (v) => ({
    id: v.aid, title: v.title, author: v.owner.name, cover: v.pic, pubtime: v.pubdate, play: v.stat.view,
});

async function fetchLatestLikes(mid) {
    const { list } = await api('/x/space/like/video', { vmid: mid });
    return (list ?? []).map(fromWeb);
}

async function fetchCoins(mid) {
    const coins = await api('/x/space/coin/video', { vmid: mid });
    return (coins ?? []).map((v) => ({ ...fromWeb(v), rank: v.time }));
}

// ---------- 儲存 ----------

const promisify = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
});

const openDb = memo((mid) => {
    const request = indexedDB.open(`records-${mid}`, 1);
    request.onupgradeneeded = () => {
        for (const { kind } of Object.values(FOLDERS)) {
            request.result.createObjectStore(kind, { keyPath: 'id' }).createIndex('rank', 'rank');
        }
        GM_deleteValue(`head:${mid}`); // 資料庫是空的，下次要完整同步
    };
    return promisify(request);
});

const openStore = async (mid, kind) => (await openDb(mid)).transaction(kind).objectStore(kind);

// 影片失效後 API 只給佔位標題，不能蓋掉已留存的資料
const merge = (old, record) => (old && record.title === INVALID_TITLE ? { ...old, rank: record.rank } : record);

function dedupe(records) {
    const byId = new Map();
    for (const record of records) byId.set(record.id, merge(byId.get(record.id), record));
    return [...byId.values()];
}

async function save(mid, batch) {
    const tx = (await openDb(mid)).transaction(Object.keys(batch), 'readwrite');
    for (const [kind, records] of Object.entries(batch)) {
        const store = tx.objectStore(kind);
        for (const record of records) {
            store.get(record.id).onsuccess = (e) => store.put(merge(e.target.result, record));
        }
    }
    await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
    });
}

// IndexedDB 依網域隔離：主站先存進 GM 暫存區，到空間網域再併入
async function store(mid, likes, coins = []) {
    const now = Date.now();
    const pending = GM_getValue(`pending:${mid}`, { like: [], coin: [] });
    const batch = {
        // API 不給點讚時間，用同步時間保留先後順序
        like: dedupe([...pending.like, ...likes.map((r, i) => ({ ...r, rank: now - i }))]),
        coin: dedupe([...pending.coin, ...coins]),
    };
    if (onSpace) {
        await save(mid, batch);
        GM_deleteValue(`pending:${mid}`);
    } else {
        GM_setValue(`pending:${mid}`, batch);
    }
}

const setHead = (mid, likes) => GM_setValue(`head:${mid}`, likes.slice(0, APP_PAGE).map((r) => r.id));

// 首次同步完成前，自己的點讚也逐頁向 App 端載入
let firstSync = false;

async function backfill(mid, known) {
    firstSync = !known.size;
    try {
        const likes = await (firstSync ? publicSource.like(mid).all() : fetchLikes((pn) => likeArc(mid, pn), known));
        await store(mid, likes);
        setHead(mid, likes);
        firstSync = false;
    } catch (e) {
        if (e.code === -101) { // 登入已失效
            GM_deleteValue('token');
            firstSync = false;
        }
        warn(e);
    }
}

async function sync(mid) {
    GM_setValue(`synced:${mid}`, Date.now());
    if (onSpace) await openDb(mid);
    const [likes, coins] = await Promise.all([fetchLatestLikes(mid), fetchCoins(mid)]);
    await store(mid, likes, coins);

    // 最新 20 筆接得上上次的記錄，就不必問較慢的 App 端
    const known = new Set(GM_getValue(`head:${mid}`));
    if (likes.some((r) => known.has(r.id))) setHead(mid, likes);
    else if (getToken(mid)) backfill(mid, known); // 不等它完成，以免擋住畫面
}

let refreshed = { at: 0 };

function refresh(mid) {
    if (Date.now() - refreshed.at > 60e3) {
        refreshed = { at: Date.now(), done: sync(mid).catch(warn) };
    }
    return refreshed.done;
}

// ---------- 資料來源 ----------

const paged = (all) => ({
    all,
    count: async () => (await all()).length,
    page: async (pn, ps) => (await all()).slice((pn - 1) * ps, pn * ps),
});

const ownSource = (mid, kind) => ({
    ...paged(async () => (await promisify((await openStore(mid, kind)).index('rank').getAll())).reverse()),
    count: async () => promisify((await openStore(mid, kind)).count()),
});

const publicSource = {
    like: memo((mid) => {
        const load = memo((pn) => likeArc(mid, pn));
        return {
            all: memo(() => fetchLikes(load)),
            count: async () => (await load(1)).count,
            // B 站的每頁筆數隨視窗寬度變動，不一定是 APP_PAGE 的倍數
            async page(pn, ps) {
                const start = (pn - 1) * ps;
                const end = start + ps;
                const first = Math.floor(start / APP_PAGE);
                const length = Math.ceil(end / APP_PAGE) - first;
                const pages = await Promise.all(Array.from({ length }, (_, i) => load(first + i + 1)));
                return pages.flatMap(({ records }, i) => records.filter((_, j) => {
                    const at = (first + i) * APP_PAGE + j;
                    return at >= start && at < end;
                }));
            },
        };
    }),
    coin: memo((mid) => paged(memo(() => fetchCoins(mid).catch(() => [])))),
};

function getSource(mid, kind) {
    const local = isOwn(mid) && !(firstSync && kind === 'like');
    return local ? ownSource(mid, kind) : publicSource[kind](mid);
}

async function query(source, { pn, ps, order, keyword }) {
    if (!keyword && order === 'mtime') {
        const [total, records] = await Promise.all([source.count(), source.page(pn, ps)]);
        return { total, records };
    }
    const needle = keyword.toLowerCase();
    const matched = (await source.all()).filter((r) => `${r.title} ${r.author}`.toLowerCase().includes(needle));
    const field = { view: 'play', pubtime: 'pubtime' }[order];
    if (field) matched.sort((a, b) => b[field] - a[field]);
    return { total: matched.length, records: matched.slice((pn - 1) * ps, pn * ps) };
}

// ---------- 虛擬收藏夾 ----------

const folderInfo = (mid, id, media_count) => ({
    id: +id,
    fid: +id,
    mid: +mid,
    attr: isOwn(mid) ? 23 : 22, // 最低位為 1 表示私密
    title: FOLDERS[id].title,
    fav_state: 0,
    media_count,
});

// 徹底刪除的影片查不到資料，用本機記錄補上
const lostMedia = (r) => ({
    id: r.id,
    type: 2,
    title: r.title,
    cover: r.cover,
    intro: '',
    page: 1,
    duration: 0,
    upper: { mid: 0, name: r.author, face: '' },
    attr: 9,
    cnt_info: { collect: 0, play: r.play, danmaku: 0 },
    link: '',
    pubtime: r.pubtime,
    bvid: '',
});

let searchAllId;

async function folderList(mid, request) {
    const own = isOwn(mid);
    const [json] = await Promise.all([request.then((res) => res.json()), own && refresh(mid)]);
    const folders = await Promise.all(Object.entries(FOLDERS).map(async ([id, { kind }]) => (
        folderInfo(mid, id, await getSource(mid, kind).count().catch(() => 0))
    )));
    const visible = folders.filter((f) => own || f.media_count);
    const positions = (own && GM_getValue(`positions:${mid}`)) || DEFAULT_POSITIONS;

    json.data ??= { count: 0 };
    const list = json.data.list ??= [];
    searchAllId = list[0]?.id;
    for (const folder of visible.sort((a, b) => positions[a.id] - positions[b.id])) {
        list.splice(positions[folder.id], 0, folder);
    }
    json.data.count += visible.length;
    return json;
}

async function resourceList(mid, id, params) {
    const { kind } = FOLDERS[id];
    const pn = +params.get('pn');
    const ps = +params.get('ps');
    // 翻頁時不同步，避免清單錯位
    if (isOwn(mid) && pn === 1) await refresh(mid);

    const { total, records } = await query(getSource(mid, kind), {
        pn, ps, order: params.get('order'), keyword: params.get('keyword') ?? '',
    });
    const infos = records.length
        ? await api('/x/v3/fav/resource/infos', { resources: records.map((r) => `${r.id}:2`).join(), platform: 'web' })
        : [];
    const byId = new Map(infos.map((m) => [m.id, m]));
    const medias = records.map((r) => {
        const media = byId.get(r.id) ?? lostMedia(r);
        return {
            ...media,
            ...(media.attr && { title: r.title, cover: r.cover }), // attr 非 0 表示已失效
            fav_time: kind === 'coin' ? r.rank : media.pubtime,
        };
    });
    return {
        info: {
            ...folderInfo(mid, id, total),
            cover: medias[0]?.cover ?? '',
            upper: { mid: +mid, name: '', face: '' },
            cnt_info: { collect: 0, play: 0, thumb_up: 0, share: 0 },
            type: 11,
            intro: '',
        },
        medias,
        has_more: pn * ps < total,
    };
}

const vueApp = () => document.querySelector('#app')?.__vue_app__?.config.globalProperties;
const LABEL_KEY = 'space.fav.list.fav_at';
let nativeLabel;

// 以網址為準：快速切換時，較慢的舊回應才不會蓋掉目前的收藏夾
function applyFolder() {
    const folder = FOLDERS[new URLSearchParams(location.search).get('fid')];
    document.documentElement.dataset.records = folder?.kind ?? '';
    const i18n = vueApp()?.$i18n;
    const texts = i18n?.services?.resourceStore?.data?.[i18n.language]?.PlatformFreshSpaceStatic;
    if (!texts) return;
    nativeLabel ??= texts[LABEL_KEY];
    texts[LABEL_KEY] = folder?.label ?? nativeLabel;
}

async function route(request) {
    const mid = pageMid();
    const url = new URL(request.url);
    const params = url.searchParams;

    // 自己的空間用 list-all，別人的用分頁的 list
    const listPath = `/x/v3/fav/folder/created/${isOwn(mid) ? 'list-all' : 'list'}`;
    if (url.pathname === listPath && location.pathname.endsWith('/favlist')
        && params.get('up_mid') === mid && (params.get('pn') ?? '1') === '1') {
        return Response.json(await folderList(mid, nativeFetch(request)));
    }

    if (url.pathname === '/x/v3/fav/resource/list') {
        const id = params.get('media_id');
        const folder = FOLDERS[id];
        const searchAll = params.get('type') === '1';
        if (folder && !searchAll) {
            const data = await resourceList(mid, id, params);
            applyFolder();
            return Response.json({ code: 0, message: 'OK', ttl: 1, data });
        }
        // 搜尋全部收藏夾也要帶一個真實的 id
        if (folder) params.set('media_id', searchAllId);
        const res = await nativeFetch(new Request(url, request));
        applyFolder();
        return res;
    }

    if (url.pathname === '/x/v3/fav/folder/sort') {
        const ids = params.get('sort').split(',');
        GM_setValue(`positions:${mid}`, Object.fromEntries(Object.keys(FOLDERS).map((id) => [id, ids.indexOf(id)])));
        params.set('sort', ids.filter((id) => !FOLDERS[id]).join());
        return nativeFetch(new Request(url, request));
    }

    if (request.method === 'POST') {
        const body = await request.clone().formData().catch(() => new FormData());
        const values = [...params.values(), ...body.values()];
        if (values.some((v) => String(v).split(',').some((id) => FOLDERS[id]))) {
            return Response.json({ code: -1, message: t.readOnly });
        }
    }
    return nativeFetch(request);
}

// ---------- QR Code ----------

function gfMultiply(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >> 7) * 0x11d) ^ (((y >> i) & 1) * x);
    return z;
}

// 固定用版本 6、容錯 L、遮罩 0，最多 134 bytes；登入網址是 107 bytes
function drawQr(canvas, text) {
    const size = 41;
    const bytes = [...new TextEncoder().encode(text)];
    if (bytes.length > 134) throw new Error('QR Code: text too long');

    const nibbles = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0];
    const data = Array.from({ length: nibbles.length / 2 }, (_, i) => (nibbles[i * 2] << 4) | nibbles[i * 2 + 1]);
    for (let pad = 0xec; data.length < 136; pad ^= 0xfd) data.push(pad);

    let generator = [...Array(17).fill(0), 1];
    for (let i = 0, root = 1; i < 18; i++, root = gfMultiply(root, 2)) {
        generator = generator.map((g, j) => gfMultiply(g, root) ^ (generator[j + 1] ?? 0));
    }
    const parity = (block) => block.reduce((rest, byte) => (
        generator.map((g, i) => gfMultiply(g, byte ^ rest[0]) ^ (rest[i + 1] ?? 0))
    ), Array(18).fill(0));
    const interleave = (a, b) => a.flatMap((byte, i) => [byte, b[i]]);
    const [first, second] = [data.slice(0, 68), data.slice(68)];
    const codewords = [...interleave(first, second), ...interleave(parity(first), parity(second))];

    const grid = Array.from({ length: size }, () => Array(size));
    const drawSquare = (cx, cy, radius, lightRings) => {
        for (let y = Math.max(0, cy - radius); y <= Math.min(size - 1, cy + radius); y++) {
            for (let x = Math.max(0, cx - radius); x <= Math.min(size - 1, cx + radius); x++) {
                grid[y][x] = !lightRings.includes(Math.max(Math.abs(x - cx), Math.abs(y - cy)));
            }
        }
    };
    for (let i = 0; i < size; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
    drawSquare(3, 3, 4, [2, 4]);
    drawSquare(37, 3, 4, [2, 4]);
    drawSquare(3, 37, 4, [2, 4]);
    drawSquare(34, 34, 2, [1]);
    for (let i = 0; i < 15; i++) {
        const dark = ((0x77c4 >> i) & 1) === 1;
        grid[i < 6 ? i : i < 8 ? i + 1 : size - 15 + i][8] = dark;
        grid[8][i < 8 ? size - 1 - i : i < 9 ? 7 : 14 - i] = dark;
    }
    grid[size - 8][8] = true;

    let index = 0;
    for (let right = size - 1; right > 0; right -= right === 8 ? 3 : 2) {
        for (let step = 0; step < size; step++) {
            const up = right > 6 ? right % 4 === 0 : right % 4 === 1;
            const y = up ? size - 1 - step : step;
            for (const x of [right, right - 1]) {
                if (grid[y][x] !== undefined) continue;
                const bit = (codewords[index >> 3] >> (7 - (index & 7))) & 1;
                grid[y][x] = bit !== (x + y + 1) % 2;
                index++;
            }
        }
    }

    const margin = 2;
    canvas.width = canvas.height = size + margin * 2;
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#000';
    grid.forEach((row, y) => row.forEach((dark, x) => dark && context.fillRect(x + margin, y + margin, 1, 1)));
}

// ---------- 登入 App 端 ----------

async function passport(path, params) {
    const res = await nativeFetch(`https://passport.bilibili.com/x/passport-tv-login/qrcode/${path}`, {
        method: 'POST',
        body: sign({ ...params, local_id: 0 }),
    });
    return res.json();
}

function openDialog() {
    const root = document.createElement('div');
    root.className = 'vui_dialog--root';
    root.innerHTML = `
        <div class="vui_dialog--mask"></div>
        <div class="vui_dialog--wrapper">
            <div class="vui_dialog--content" style="width: 320px">
                <div class="vui_dialog--close">
                    <svg viewBox="0 0 20 20" width="20" height="20"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
                </div>
                <div class="vui_dialog--header"><div class="vui_dialog--title">${t.signInTitle}</div></div>
                <div class="vui_dialog--body records-qr"><canvas></canvas><p>${t.loadingQr}</p></div>
            </div>
        </div>`;
    root.querySelector('.vui_dialog--close').addEventListener('click', () => root.remove());
    document.body.append(root);
    return root;
}

async function waitForScan(auth_code, dialog, tip) {
    while (dialog.isConnected) {
        await sleep(1000);
        const res = await passport('poll', { auth_code });
        if (res.code === 86039) continue; // 未掃碼
        if (res.code !== 86090) return unwrap(res);
        tip.textContent = t.confirm;
    }
}

async function login() {
    const mid = ownMid();
    const dialog = openDialog();
    const tip = dialog.querySelector('p');
    try {
        const { url, auth_code } = unwrap(await passport('auth_code'));
        drawQr(dialog.querySelector('canvas'), url);
        tip.textContent = t.scan;

        const token = await waitForScan(auth_code, dialog, tip);
        if (!token) return;
        if (String(token.mid) !== mid) throw new Error(t.wrongAccount);
        tip.textContent = t.signedIn;
        GM_setValue('token', { key: token.access_token, mid, expires: Date.now() + token.expires_in * 1000 });
        if (!(await likeArc(mid, 1)).count) throw new Error(t.noLikes);
        location.reload();
    } catch (e) {
        GM_deleteValue('token');
        tip.textContent = t.failed + e.message;
    }
}

// ---------- 入口 ----------

function mountHome() {
    for (const [fid, { kind }] of Object.entries(FOLDERS)) {
        const header = document.querySelector(`.${kind}-section .section-wrap__header`);
        if (!header || header.querySelector('.btns')) continue;
        const path = `/${pageMid()}/favlist?fid=${fid}&ftype=create`;
        header.insertAdjacentHTML('beforeend', `<div class="btns"><a class="vui_button" href="${path}"><span>${t.more}</span><i class="vui_icon sic-BDC-arrow_forward_right_line icon"></i></a></div>`);
        header.lastElementChild.addEventListener('click', (e) => {
            const router = vueApp()?.$router;
            if (!router || e.ctrlKey || e.metaKey || e.shiftKey) return;
            e.preventDefault();
            router.push(path);
        });
    }
}

function mountIcons() {
    for (const item of document.querySelectorAll('.fav-sidebar-item')) {
        const title = item.querySelector('.vui_ellipsis')?.textContent.trim();
        const folder = Object.values(FOLDERS).find((f) => f.title === title);
        const svg = folder && item.querySelector('svg.fav-sidebar-item__icon');
        if (!svg || svg.querySelector('.records-icon')) continue;
        svg.insertAdjacentHTML('beforeend', `<g class="records-icon">${folder.icon}</g>`);
    }
}

function mountLogin() {
    const play = document.querySelector('.favlist-info-detail__actions .playall-btn');
    if (!play || document.querySelector('.records-login') || !isOwn(pageMid()) || getToken(ownMid())) return;
    const button = play.cloneNode(true);
    button.classList.replace('playall-btn', 'records-login');
    button.querySelector('i')?.remove();
    button.querySelector('span').textContent = t.signIn;
    button.addEventListener('click', login);
    play.after(button);
}

function mount() {
    applyFolder();
    mountHome();
    mountIcons();
    mountLogin();
}

if (onSpace) {
    unsafeWindow.fetch = (input, init) => {
        const url = input?.url ?? String(input);
        return url.includes('/x/v3/fav/') ? route(new Request(input, init)) : nativeFetch(input, init);
    };
    GM_addStyle(`
        :is(.like-section, .coin-section) .btns { margin-left: auto; }
        :is(.like-section, .coin-section) .btns .vui_button { display: flex; align-items: center; }
        html:is([data-records="like"], [data-records="coin"]) .favlist-info-detail__actions > :not(.records-login) { display: none; }
        html:not([data-records="like"]) .records-login { display: none; }
        .vui_button.records-login { width: auto; padding: 0 16px; }
        svg:has(> .records-icon) > :not(.records-icon) { display: none; }
        .records-icon .vui_icon { display: block; font-size: 20px; line-height: 20px; }
        .records-qr { display: grid; justify-items: center; gap: 16px; padding: 16px 0 24px; }
        .records-qr canvas { width: 225px; height: 225px; border-radius: 8px; image-rendering: pixelated; }
    `);
    let frame = 0;
    new MutationObserver(() => {
        frame ||= requestAnimationFrame(() => {
            frame = 0;
            mount();
        });
    }).observe(document, { childList: true, subtree: true });
    navigator.storage.persist();
    if (getToken(ownMid())) {
        GM_registerMenuCommand(t.signOut, () => {
            GM_deleteValue('token');
            location.reload();
        });
    }
} else {
    addEventListener('load', () => requestIdleCallback(() => {
        const mid = ownMid();
        if (!mid || Date.now() - GM_getValue(`synced:${mid}`, 0) < SYNC_INTERVAL) return;
        sync(mid).catch(warn);
    }), { once: true });
}
