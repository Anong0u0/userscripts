import js from "@eslint/js";
import globals from "globals";

const readonly = (...names) => Object.fromEntries(names.map((name) => [name, "readonly"]));

export default [
    { ignores: ["**/tests/"] },
    js.configs.recommended,
    {
        files: ["**/*.user.js"],
        languageOptions: {
            sourceType: "script",
            parserOptions: { ecmaFeatures: { globalReturn: true } },
            globals: {
                ...globals.browser,
                ...globals.greasemonkey,
                // 網站頁面或測試提供的變數
                ...readonly("$player", "ReadParams", "st", "__WORKLOG_TEST__"),
            },
        },
        rules: { "no-unused-vars": ["warn", { args: "none" }] },
    },
    {
        // 舊寫法，能正常執行；改寫到哪支就從這裡拿掉哪支
        files: ["TronClass-Copilot", "jpmarumaru-羅馬拼音歌詞", "marumaru-更換影片-與-歌詞播放延遲", "動畫瘋評分顯示", "小說語音朗讀"].map((dir) => `${dir}/*.user.js`),
        rules: { "no-async-promise-executor": "off", "no-cond-assign": "off", "no-delete-var": "off", "no-useless-escape": "off" },
    },
    { files: ["*.mjs"], languageOptions: { globals: globals.node } },
];
