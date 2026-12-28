// One dropped connection to GitHub ended an install shard, because its git fetch had no second try (#7533).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const scripts = dirname(fileURLToPath(import.meta.url));
/** Run by a person on their own machine, who sees the failure and runs it again. */
const local = ["lane.sh"];

/** Each git fetch in a shell script's text that does not go through scripts/retry.sh. */
const bareFetches = (text) =>
  text.split("\n").filter((line) => !/^\s*#/.test(line)).flatMap((line) => [...line.matchAll(/(\S+\s+)?\bgit (?:-C \S+ )?fetch\b/g)].filter((match) => !/retry\.sh"?\s+$/.test(match[1] ?? "")).map(() => line.trim()));

test("every git fetch a CI script makes goes through scripts/retry.sh, so one dropped connection fails no job", () => {
  const found = readdirSync(scripts).filter((file) => file.endsWith(".sh") && !local.includes(file)).flatMap((file) => bareFetches(readFileSync(join(scripts, file), "utf8")).map((line) => `${file}: ${line}`));
  assert.deepEqual(found, [], "put scripts/retry.sh before the git fetch");
});

test("bareFetches finds a git fetch with no retry, after || and with -C too, and passes a retried or commented one", () => {
  assert.equal(bareFetches('  git fetch --quiet origin main\ncheck || git -C "$root" fetch origin').length, 2);
  assert.deepEqual(bareFetches('"$root/scripts/retry.sh" git -C "$root" fetch origin\nbash scripts/retry.sh git fetch origin\n# git fetch origin'), []);
});
