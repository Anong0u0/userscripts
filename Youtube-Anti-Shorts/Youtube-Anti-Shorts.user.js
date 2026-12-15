// ==UserScript==
// @name                Youtube Anti Shorts
// @name:zh             Youtube Anti Shorts 反短片
// @namespace           Anong0u0
// @version             0.8.1
// @description         shorts is a shit, fuck you youtube
// @description:zh      短片就是坨屎，去你的youtube
// @author              Anong0u0
// @match               *://*.youtube.com/*
// @icon                https://www.google.com/s2/favicons?sz=64&domain=youtube.com
// @grant               GM_setValue
// @grant               GM_getValue
// @grant               GM_registerMenuCommand
// @grant               GM_unregisterMenuCommand
// @run-at              document-start
// @license             MIT
// ==/UserScript==

"use strict";

const SHORTS_PATH = "/shorts/";
// "/shorts/ID[/...][?query][#hash]" -> "/watch?v=ID[&query][#hash]"
const SHORTS_URL = /^\/shorts\/([^/?#]+)[^?#]*(?:\?([^#]*))?(#.*)?/;
const settings = {
    Redirect_Shorts_URL: GM_getValue("Redirect_Shorts_URL", true),
};

if (redirectShorts()) return;

function redirectShorts() {
    if (!settings.Redirect_Shorts_URL) return false;
    const url = document.URL;
    const path = url.indexOf("/", 8);
    if (!url.startsWith(SHORTS_PATH, path)) return false;
    const [, id, query, hash = ""] = url.slice(path).match(SHORTS_URL) ?? [];
    if (!id) return false;
    location.replace(`/watch?v=${id}${query ? "&" + query : ""}${hash}`);
    return true;
}

if (!CSS.supports("selector(:has(*))")) {
    alert(`[Anti Shorts] Warning:
Your browser does not support :has().
Please update or change your browser.`);
}

const SHORTS_LINK = `a[href^="${SHORTS_PATH}"]`;

// rule latest update at live YouTube (2026-11-08)
const FEATURES = {
    Hide_Shorts_Renderer: {
        label: "Hide Shorts Renderer",
        css: `
            ytd-rich-shelf-renderer[is-shorts],             /* desktop: home, subscriptions */
            ytd-reel-shelf-renderer,                        /* desktop: history */
            grid-shelf-view-model:has(${SHORTS_LINK}),      /* search: desktop + mobile */
            ytm-rich-section-renderer:has(${SHORTS_LINK}),  /* mobile: home, subscriptions */
            ytm-reel-shelf-renderer,                        /* mobile: subscriptions */
            ytd-mini-guide-entry-renderer:has(${SHORTS_LINK}),
            ytm-pivot-bar-item-renderer:has(.pivot-shorts), /* mobile bottom bar */
            /* The full guide link has no href. Its title is localized (ja: ショート); its icon is not. */
            ytd-guide-entry-renderer:has(a[title="Shorts"], path[d^="m13.467 1.19"])
            { display: none !important; }`,
    },
    Hide_Shorts_Video: {
        label: "Hide Shorts Video",
        css: `
            :is(
                ytd-rich-item-renderer,                     /* desktop: home, subscriptions, channel */
                ytd-video-renderer,                         /* desktop: history */
                .ytGridShelfViewModelGridShelfItem,         /* search shelves: desktop + mobile */
                ytm-video-with-context-renderer             /* mobile: search */
            ):has(${SHORTS_LINK}),
            ytm-shorts-lockup-view-model,                   /* tiles with no card around them */
            ytm-shorts-lockup-view-model-v2,
            /* Channel Shorts tab: with every tile hidden, this loader stays in view and fetches the whole tab. */
            [is-shorts-grid] ytd-continuation-item-renderer
            { display: none !important; }`,
    },
    Redirect_Shorts_URL: {
        label: "Redirect Shorts URL",
    },
};

for (const key of Object.keys(FEATURES)) {
    settings[key] ??= GM_getValue(key, true);
}

const styles = Object.entries(FEATURES)
    .filter(([, { css }]) => css)
    .map(([key, { css }]) => {
        const style = document.createElement("style");
        style.textContent = css;
        document.documentElement.append(style);
        return [key, style];
    });

function applyStyles() {
    for (const [key, style] of styles) style.disabled = !settings[key];
}

let menuIds = [];
function renderMenu() {
    menuIds.forEach((id) => GM_unregisterMenuCommand(id));
    menuIds = Object.entries(FEATURES).map(([key, { label }]) =>
        GM_registerMenuCommand(`${settings[key] ? "Disable" : "Enable"} "${label}"`, () => {
            settings[key] = !settings[key];
            GM_setValue(key, settings[key]);
            if (key === "Redirect_Shorts_URL") redirectShorts();
            else applyStyles();
            renderMenu();
        }),
    );
}

applyStyles();
renderMenu();

if (window.navigation) window.navigation.addEventListener("currententrychange", redirectShorts);
else document.addEventListener("yt-navigate-finish", redirectShorts);
