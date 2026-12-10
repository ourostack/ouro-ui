// Probe only (#5808): sweeps image-cropper in Chromium once, keeping each "visually hidden" skip's box, popup state and screenshot.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
const out = resolve("diag-out", String(Date.now()));
mkdirSync(out, { recursive: true });
spawnSync(process.execPath, ["feel/motion.mts", "--engine", "chromium", "--story", "image-cropper", "--story-timeout", "120", "--out", out], { stdio: "ignore" });
const dir = join(out, "diag");
const found = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".json")) : [];
for (const name of found) {
  const { story, motion, target, diag } = JSON.parse(readFileSync(join(dir, name), "utf8"));
  if (!target.includes("dialog:close")) continue;
  console.log(`${story} ${motion}: ${JSON.stringify({ button: diag.chain[0], popup: diag.chain.find((n) => n.ouro === "dialog" || n.role === "dialog"), animations: diag.allAnimations })}`);
}
process.exit(found.some((name) => name.includes("image-cropper")) ? 1 : 0);
