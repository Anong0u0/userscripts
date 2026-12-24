// 每支腳本推送前的共同檢查。推送後 Greasy Fork 會立刻更新，@version 沒加的話使用者收不到。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const PUBLISHED = "origin/main";
const git = (...args) => spawnSync("git", args, { encoding: "utf8" });
const meta = (code, key) => code.match(new RegExp(`^// @${key}\\s+(\\S.*)$`, "m"))?.[1].trim();

for (const dir of readdirSync(".")) {
    const file = `${dir}/${dir}.user.js`;
    if (!existsSync(file)) continue;
    test(dir, () => {
        const code = readFileSync(file, "utf8");
        for (const key of ["name", "description", "version", "match", "license"]) {
            assert.ok(meta(code, key), `缺少 @${key}`);
        }
        if (git("diff", "--quiet", PUBLISHED, "--", file).status === 1) {
            const { stdout } = git("show", `${PUBLISHED}:${file}`);
            assert.notEqual(meta(code, "version"), meta(stdout, "version"), "內容改了，但 @version 沒加");
        }
    });
}
