import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("measures the unchanged pattern size ceilings", () => {
  execFileSync(process.execPath, ["scripts/pattern-size.mjs"], { stdio: "inherit" });
});
