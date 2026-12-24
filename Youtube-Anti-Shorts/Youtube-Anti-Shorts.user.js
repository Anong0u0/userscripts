// ==UserScript==
// @name                Youtube Anti Shorts
// @name:zh             Youtube Anti Shorts 反短片
// @namespace           Anong0u0
// @version             0.8.2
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
const REDIRECTED = "anti-shorts-redirected";
const settings = {
    Redirect_Shorts_URL: GM_getValue("Redirect_Shorts_URL", true),
};

// Since 2026-12 some accounts get a 303 from /watch?v=<Short> back to /shorts/. Redirecting it again would loop.
const bounced = location.pathname.startsWith(SHORTS_PATH) && sessionStorage.getItem(REDIRECTED);
sessionStorage.removeItem(REDIRECTED);

if (redirectShorts()) return;

function redirectShorts() {
    if (!settings.Redirect_Shorts_URL) return false;
    const url = document.URL;
    const path = url.indexOf("/", 8);
    if (!url.startsWith(SHORTS_PATH, path)) return false;
    const [, id, query, hash = ""] = url.slice(path).match(SHORTS_URL) ?? [];
    if (!id || id === bounced) return false;
    sessionStorage.setItem(REDIRECTED, id);
    location.replace(`/watch?v=${id}${query ? "&" + query : ""}${hash}`);
    return true;
}

if (!CSS.supports("selector(:has(*))")) {
    alert(`[Anti Shorts] Warning:
Your browser does not support :has().
Please update or change your browser.`);
}

const SHORTS_LINK = `a[href^="${SHORTS_PATH}"]`;

// rule latest update at live YouTube (2026-12-25)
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
                yt-lockup-view-model,                       /* desktop: watch */
                ytm-rich-item-renderer,                     /* mobile: hashtag */
                ytm-compact-video-renderer,                 /* mobile: history, channel search */
                .ytwHorizontalShelfViewModelItems > *,      /* mobile: You */
                ytm-video-with-context-renderer             /* mobile: search */
            ):has(${SHORTS_LINK}),
            ytm-shorts-lockup-view-model,                   /* tiles whose card is not listed above */
            ytm-shorts-lockup-view-model-v2,
            /* Channel Shorts tab: with every tile hidden, its loader stays in view and fetches the whole tab. */
            [is-shorts-grid] ytd-continuation-item-renderer,
            .is-shorts ytm-continuation-item-renderer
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

// Same as YouTube's own video links. Without rootVe the video loads but does not start.
function watchEndpoint(videoId) {
    const url = `/watch?v=${videoId}`;
    return {
        commandMetadata: { webCommandMetadata: { url, webPageType: "WEB_PAGE_TYPE_WATCH", rootVe: 3832 } },
        watchEndpoint: { videoId },
    };
}

// Desktop: a clicked Short opens as a normal video. No page load, so it is fast and no 303 applies.
document.addEventListener("yt-navigate", ({ detail }) => {
    const id = detail?.endpoint?.reelWatchEndpoint?.videoId;
    if (id && settings.Redirect_Shorts_URL) detail.endpoint = watchEndpoint(id);
}, true);

// Desktop: a bounced Short. YouTube drops a navigation sent before its own first one finishes.
if (bounced) document.addEventListener("yt-navigate-finish", () => {
    if (!settings.Redirect_Shorts_URL || !location.pathname.startsWith(SHORTS_PATH + bounced)) return;
    const detail = { endpoint: watchEndpoint(bounced) };
    document.querySelector("ytd-app")?.dispatchEvent(new CustomEvent("yt-navigate", { detail }));
});

if (window.navigation) window.navigation.addEventListener("currententrychange", redirectShorts);
else document.addEventListener("yt-navigate-finish", redirectShorts);
