// ==UserScript==
// @name               Youtube 封面
// @name:en            Youtube Cover
// @name:zh-CN         Youtube 封面
// @namespace          http://tampermonkey.net/
// @version            1.5.0
// @description        獲取影片封面！
// @description:en     Get the cover of youtube video！
// @description:zh-CN  获取视频封面！
// @author             Anong0u0
// @match              *://*.youtube.com/*
// @icon               https://www.google.com/s2/favicons?sz=64&domain=youtube.com
// @grant              GM_getValue
// @grant              GM_setValue
// @grant              GM_registerMenuCommand
// @noframes
// @license            MIT License
// ==/UserScript==

'use strict';

// ─────────────────────────────── setting ───────────────────────────────

const SIZES = [
  ['1280x720+', 'maxres'],
  ['640x480', 'sd'],
  ['480x360', 'hq'],
  ['320x180', 'mq'],
  ['120x90', ''],
];
const VARIANTS = ['default', '1', '2', '3'];

const MOUNT = {
  start: 'ytd-masthead #start',
  end: 'ytd-masthead #end',
};

const I18N = {
  en: { cover: 'Cover', preview: 'Preview', on: 'On', off: 'Off', switchPosition: 'Switch Button Position' },
  tc: { cover: '封面', preview: '圖片預覽', on: '開', off: '關', switchPosition: '切換按鈕位置' },
  sc: { cover: '封面', preview: '图片预览', on: '开', off: '关', switchPosition: '切换按钮位置' },
};

const settings = {
  get previewOn() { return GM_getValue('previewOn', false); },
  set previewOn(value) { GM_setValue('previewOn', value); },
  get atEnd() { return GM_getValue('switchButton', false); },
  set atEnd(value) { GM_setValue('switchButton', value); },
};

const CSS = `
  #ytc-root {
    --ytc-text: #0f0f0f;
    --ytc-bg: #fff;
    --ytc-hover: rgb(0 0 0 / 0.05);

    position: relative;
    margin-inline: clamp(10px, 3.5vw - 17.5px, 30px);
    color: var(--ytc-text);
    font-family: Roboto, Arial, sans-serif;
  }
  html[dark] #ytc-root {
    --ytc-text: #f1f1f1;
    --ytc-bg: #212121;
    --ytc-hover: rgb(255 255 255 / 0.1);
  }
  #ytc-root[hidden],
  #ytc-root [hidden] { display: none !important; }

  .ytc-trigger {
    font-size: 20px;
    font-weight: bold;
    cursor: default;
  }

  .ytc-menu {
    display: none;
    position: absolute;
    z-index: 1;
    padding: 4px 0;
    border-radius: 8px;
    background: var(--ytc-bg);
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.2);
    font-size: 15px;
    line-height: 36px;
    white-space: nowrap;
  }
  #ytc-root > .ytc-menu { top: 100%; left: 0; }
  .ytc-group > .ytc-menu { top: -5px; left: 100%; }
  #ytc-root:hover > .ytc-menu,
  .ytc-group:hover > .ytc-menu { display: block; }

  .ytc-item {
    display: block;
    box-sizing: border-box;
    width: 100%;
    padding: 0 16px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
  }
  .ytc-item:hover { background: var(--ytc-hover); }
  .ytc-group { position: relative; cursor: default; }
  .ytc-on { color: #2ba640; }
  .ytc-off { color: #e53935; }

  .ytc-preview {
    position: fixed;
    top: 50vh;
    left: 50vw;
    transform: translate(-50%, -50%);
    box-sizing: border-box;
    min-width: 40vw;
    max-width: 100vw;
    max-height: 65vh;
    border: 3px solid #fff;
    pointer-events: none;
  }
`;

// ─────────────────────────────── tool ───────────────────────────────

const logError = (error) => console.error('[Youtube Cover]', error);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(selector, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const element = document.querySelector(selector);
    if (element) return element;
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${selector}`);
}

function h(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}

const thumbnailUrl = (videoId, name) => `https://i.ytimg.com/vi/${videoId}/${name}.jpg`;

const imageExists = (url, signal) =>
  fetch(url, { method: 'HEAD', signal }).then((response) => response.ok, () => false);

const VIDEO_URL = /^https?:\/\/[^/]+\/(?:watch\?(?:[^#]*&)?v=|shorts\/)([\w-]{11})(?![\w-])/;

const getVideoId = () => location.href.match(VIDEO_URL)?.[1] ?? null;

function getLocale() {
  const { lang } = document.documentElement;
  if (!/^zh/i.test(lang)) return 'en';
  return /cn|hans/i.test(lang) ? 'sc' : 'tc';
}

// ─────────────────────────────── UI ───────────────────────────────

function createCoverMenu(t) {
  const preview = h('img', { className: 'ytc-preview', hidden: true });
  const showPreview = (url) => {
    if (!settings.previewOn) return;
    preview.src = url;
    preview.hidden = false;
  };
  const hidePreview = () => { preview.hidden = true; };

  const links = [];
  const groups = SIZES.map(([label, prefix]) => {
    const group = h('div', { className: 'ytc-item ytc-group' }, label);
    const submenu = h('div', { className: 'ytc-menu' });
    for (const variant of VARIANTS) {
      const name = prefix + variant;
      const anchor = h('a', {
        className: 'ytc-item',
        textContent: name,
        target: '_blank',
        onmouseenter: (event) => showPreview(event.currentTarget.href),
        onmouseleave: hidePreview,
      });
      submenu.append(anchor);
      links.push({ name, anchor, group });
    }
    group.append(submenu);
    return group;
  });

  const previewState = h('b');
  const renderPreviewState = () => {
    const on = settings.previewOn;
    previewState.textContent = on ? t.on : t.off;
    previewState.className = on ? 'ytc-on' : 'ytc-off';
  };
  renderPreviewState();

  const previewToggle = h('button', {
    className: 'ytc-item',
    onclick: () => {
      settings.previewOn = !settings.previewOn;
      renderPreviewState();
    },
  }, `${t.preview}: `, previewState);

  const root = h('div', { id: 'ytc-root', hidden: true },
    h('span', { className: 'ytc-trigger', textContent: t.cover }),
    h('div', { className: 'ytc-menu' }, ...groups, previewToggle),
    preview,
  );

  let controller;

  function setVideo(videoId) {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;

    root.hidden = !videoId;
    if (!videoId) return;

    for (const group of groups) group.hidden = true;
    for (const { name, anchor, group } of links) {
      anchor.href = thumbnailUrl(videoId, name);
      anchor.hidden = true;
      imageExists(anchor.href, signal).then((ok) => {
        if (!ok || signal.aborted) return;
        anchor.hidden = false;
        group.hidden = false;
      });
    }
  }

  return { root, setVideo };
}

// ─────────────────────────────── main ───────────────────────────────

async function main() {
  const t = I18N[getLocale()];
  const menu = createCoverMenu(t);
  document.head.append(h('style', { textContent: CSS }));

  const mount = async () => {
    const atEnd = settings.atEnd;
    const container = await waitFor(atEnd ? MOUNT.end : MOUNT.start);
    if (atEnd) container.prepend(menu.root);
    else container.append(menu.root);
  };

  let currentVideoId;
  const onNavigate = () => {
    const videoId = getVideoId();
    if (videoId === currentVideoId) return;
    currentVideoId = videoId;
    menu.setVideo(videoId);
  };

  GM_registerMenuCommand(t.switchPosition, () => {
    settings.atEnd = !settings.atEnd;
    mount().catch(logError);
  });

  await mount();
  onNavigate();

  window.navigation?.addEventListener('currententrychange', onNavigate);
  document.addEventListener('yt-navigate-finish', onNavigate);
}

main().catch(logError);


