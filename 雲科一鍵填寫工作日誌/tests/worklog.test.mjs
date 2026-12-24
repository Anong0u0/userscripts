// 全部使用模擬資料，不會連到學校系統。刻意改變行為時，在 diff.js 或 plan.js 的 NORMALIZE 加一條說明。
// render.js（版面截圖）和 perf.js（互動成本）要另外裝 Playwright，手動執行。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const script = "../雲科一鍵填寫工作日誌.user.js";
const baseline = "baseline-v3.4.0.user.js";

for (const [name, ...args] of [
    ["純函式和對照版輸出相同", "fuzz.js", baseline, script],
    ["面板以外的行為和對照版相同", "diff.js", baseline, script],
    ["規劃面板排入的資料和對照版相同", "plan.js", baseline, script],
    ["提醒、規劃、送出、登入、舊資料遷移", "smoke.js", script],
]) {
    test(name, () => {
        const { status, stdout, stderr } = spawnSync(process.execPath, args, { cwd: import.meta.dirname, encoding: "utf8" });
        assert.equal(status, 0, stdout + stderr);
    });
}
