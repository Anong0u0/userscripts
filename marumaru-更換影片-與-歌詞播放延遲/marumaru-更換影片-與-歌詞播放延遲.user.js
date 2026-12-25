// ==UserScript==
// @name           marumaru 更換影片 與 歌詞播放延遲
// @namespace      Anong0u0
// @version        1.0.0
// @description    可更換 marumaru 片源為你指定的 youtube 影片，並且提供更精確的校時
// @author         Anong0u0
// @match          https://www.marumaru-x.com/*-song/play-*
// @icon           https://www.google.com/s2/favicons?sz=64&domain=marumaru-x.com
// @grant          GM_getValue
// @grant          GM_setValue
// @run-at         document-start
// @noframes
// @license        Beerware
// ==/UserScript==

'use strict';

const song = location.pathname.match(/\/(play-[\w-]+)\/?$/)?.[1];

const parseVideo = text => text.trim().match(/(?:^|\/|[?&]v=)([\w-]{11})(?![\w-])/)?.[1];

// Resolves to undefined when the video does not exist or cannot be embedded.
const fetchTitle = id => fetch('https://www.youtube.com/oembed?format=json&url=https://youtu.be/' + id)
    .then(response => response.json())
    .then(data => data.title, () => {});

async function showTitle(link, id) {
    link.textContent = await fetchTitle(id) ?? link.textContent;
}

const read = key => GM_getValue(key, {})[song];

function save(key, value) {
    GM_setValue(key, { ...GM_getValue(key, {}), [song]: value });
}

function panel(markup) {
    const root = document.createElement('span').attachShadow({ mode: 'open' });
    root.innerHTML = markup;
    return root;
}

// Both native dropdowns use the same element. Only the active menu owns it.
function bindClock(replaced) {
    const root = panel(clockUI);
    const input = root.querySelector('input');
    const label = root.querySelector('strong');
    const menus = document.querySelectorAll('.dropdown-menu:has(.evt-lyrics-early-time)');
    let seconds = read('delayNum') ?? 0;

    // Seeking ignores lyricsEarlyTime, so a replaced video needs the lyrics themselves shifted.
    function apply() {
        if (typeof $player === 'undefined') return;
        $player.lyricsEarlyTime = replaced ? 0 : seconds;
        if (!replaced) return;
        for (const lyric of $player.lyrics) {
            lyric.start ??= lyric.StartTime;
            lyric.end ??= lyric.EndTime;
            lyric.StartTime = (lyric.start - seconds).toFixed(3);
            lyric.EndTime = (lyric.end - seconds).toFixed(3);
        }
    }

    function render(editing) {
        if (!editing) input.value = seconds;
        label.textContent = (seconds > 0 ? '提早' : seconds < 0 ? '延後' : '校時') + '（秒）';
        for (const menu of menus) {
            menu.parentElement.querySelector('.dropdown-toggle').classList.toggle('active', seconds !== 0);
            for (const preset of menu.querySelectorAll('.evt-lyrics-early-time')) {
                preset.classList.toggle('active', Number(preset.dataset.value) === seconds);
            }
        }
    }

    function update(value, editing = false) {
        if (!Number.isFinite(value)) return;
        seconds = value;
        apply();
        render(editing);
        // The site skips the redraw when the line index stays the same.
        $player.curLyries = -1;
        $player.stopLyrics();
        $player.playLyrics();
        save('delayNum', seconds);
    }

    input.oninput = () => update(input.valueAsNumber, true);
    input.onblur = () => render();
    input.onkeydown = event => {
        if (event.key === 'Enter') input.blur();
        if (!['Escape', 'Tab'].includes(event.key)) event.stopPropagation();
    };
    root.host.onclick = event => {
        event.stopPropagation();
        const button = event.composedPath().find(el => el.dataset?.step);
        if (!button) return;
        const delta = Number(button.dataset.step);
        update(delta ? Math.round((seconds + delta) * 1000) / 1000 : 0);
    };

    for (const menu of menus) {
        const group = menu.parentElement;
        group.querySelector('.dropdown-toggle').addEventListener('click', () => {
            const width = document.documentElement.clientWidth;
            const size = Math.min(288, width - 24);
            menu.style.width = size + 'px';
            menu.style.marginLeft = Math.min(0, width - 12 - size - group.getBoundingClientRect().left) + 'px';
            if (root.host.parentElement !== menu) menu.prepend(root.host);
        });
        menu.addEventListener('click', event => {
            const preset = event.target.closest('.evt-lyrics-early-time');
            if (preset) update(Number(preset.dataset.value));
        });
    }

    render();
    apply();
    // The site fetches the lyrics once the player is ready.
    $(document).on('ajaxComplete', apply);
}

function bindSource(original, replacement) {
    const root = panel(sourceUI);
    const get = id => root.getElementById(id);
    const dialog = get('editor');
    const field = get('video');
    const error = get('error');

    const source = document.querySelector('.mr-alert.green a[href*="youtu"]');
    source.after(root.host);
    showTitle(source, original);
    if (replacement) {
        source.style.opacity = 0.6;
        const link = get('current');
        link.href = link.textContent = 'https://youtu.be/' + replacement;
        link.parentElement.hidden = false;
        showTitle(link, replacement);
    }

    field.defaultValue = original;
    get('original').textContent = '原始 ID　' + original;
    get('swap').onclick = () => {
        field.value = replacement || original;
        error.textContent = '';
        dialog.showModal();
        field.select();
    };
    get('cancel').onclick = () => dialog.close();
    dialog.onkeydown = event => event.stopPropagation();
    field.form.oninput = field.form.onreset = () => { error.textContent = ''; };
    field.form.onsubmit = async event => {
        event.preventDefault();
        const next = parseVideo(field.value);
        if (!next) {
            error.textContent = '請輸入有效的 YouTube 網址或 11 碼影片 ID。';
            return;
        }
        const id = next === original ? '' : next;
        if (id !== replacement) {
            if (id && !await fetchTitle(id)) {
                error.textContent = '找不到這部影片，或它不允許嵌入。';
                return;
            }
            save('id', id);
            location.reload();
        }
        dialog.close();
    };
}

// Runs before the site's own ready handler reads data-video-id.
function start() {
    const player = document.getElementById('player');
    const original = player.dataset.videoId;
    const replacement = read('id') ?? '';
    if (replacement) player.dataset.videoId = replacement;
    bindClock(replacement);
    bindSource(original, replacement);
}

const baseStyle = `
    * { box-sizing:border-box }
    :host { display:block }
    :host,dialog { font:500 15px/1.4 system-ui,sans-serif; color:#233745 }
    button,input { font:inherit; color:inherit; background:#fff; border:1px solid #c8d5dc;
        border-radius:8px; padding:7px 12px; min-height:38px }
    button { cursor:pointer; touch-action:manipulation }
    button:hover { background:#eff6f7; border-color:#719197 }
    button:active { background:#dcebed }
    :focus-visible { outline:2px solid #228596; outline-offset:1px }
    input { min-width:0; font-variant-numeric:tabular-nums }
    [hidden],output:empty { display:none }
    output { color:#a43728; display:block; font-size:14px; margin-top:6px }
`;

const clockUI = `
    <style>
        ${baseStyle}
        :host { padding:0 10px 10px; margin-bottom:5px; border-bottom:1px solid #dae3e7 }
        header { display:flex; justify-content:space-between; align-items:center; margin-bottom:4px }
        header button { min-height:28px; padding:0 5px; color:#18616b; border:0 }
        div { display:grid; grid-template-columns:1fr 1.2fr 1.8fr 1.2fr 1fr; gap:3px }
        div>* { padding:0; min-width:0; text-align:center; font-size:14px }
        input { appearance:textfield; font-size:16px; font-weight:600; color:#11545c; background:#eff8f8 }
        input::-webkit-inner-spin-button { appearance:none }
    </style>
    <header><strong>校時（秒）</strong><button data-step="0">歸零</button></header>
    <div role="group" aria-label="歌詞校時">
        <button data-step="-1" title="延後 1 秒">−1</button>
        <button data-step="-0.1" title="延後 0.1 秒">−0.1</button>
        <input aria-label="校時秒數，正值提早，負值延後" type="number" step="0.1" autocomplete="off">
        <button data-step="0.1" title="提早 0.1 秒">+0.1</button>
        <button data-step="1" title="提早 1 秒">+1</button>
    </div>`;

const sourceUI = `
    <style>
        ${baseStyle}
        :host { display:inline; font:inherit; color:inherit; word-break:normal; overflow-wrap:anywhere }
        div { margin-top:6px }
        #submit,#swap { background:#205b62; border-color:#205b62; color:white }
        #submit:hover,#swap:hover { background:#17454b }
        #swap { margin:3px 0 }
        a { color:inherit }
        dialog { width:min(425px,94vw); max-height:90dvh; border:none; border-radius:18px;
            background:#fff; padding:clamp(16px,4vw,24px);
            box-shadow:0 14px 60px #14243333; color-scheme:light }
        dialog::backdrop { background:#10212c70 }
        h2 { font-size:21px; margin:0 0 18px }
        p { font-size:14px; margin:8px 0 0; color:#536675 }
        #video { width:100%; margin-top:6px }
        footer { display:flex; align-items:center; flex-wrap:wrap; gap:12px; margin-top:22px }
        [type=reset] { margin-right:auto; padding-inline:2px; border-color:transparent; color:#20646b }
    </style>
    &emsp;<button id="swap" aria-haspopup="dialog">更換影片</button>
    <div hidden>替換片源：<a id="current" target="_blank" rel="noopener noreferrer"></a></div>
    <dialog id="editor" aria-labelledby="heading">
        <form novalidate>
            <h2 id="heading">更換影片</h2>
            <label for="video">YouTube 網址或影片 ID</label>
            <input id="video" autocomplete="off" spellcheck="false" placeholder="https://youtu.be/…">
            <p id="original"></p>
            <output id="error" role="alert"></output>
            <footer>
                <button type="reset">還原片源</button>
                <button type="button" id="cancel">取消</button>
                <button type="submit" id="submit">套用並重新整理</button>
            </footer>
        </form>
    </dialog>`;

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
