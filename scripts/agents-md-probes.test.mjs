import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";

test("probe guidance uses a build and gives release build and preview commands", () => {
  const text = readFileSync(new URL("../AGENTS.md", import.meta.url), "utf8");
  assert.match(text, /https:\/\/github\.com\/ourostack\/\.github\/blob\/main\/agents\/scratch-runs-end-green\.md/);
  assert.match(text, /A probe opens a build, not the live site/);
  assert.match(text, /behaviour on a build of the released version; open the live site only to see that version has arrived, in one or two page loads/);
  for (const command of [
    'git fetch --depth=1 origin "refs/tags/$tag:refs/tags/$tag"',
    'git worktree add --detach /tmp/ouro-ui-release "$tag"',
    "cd /tmp/ouro-ui-release",
    "corepack pnpm install --frozen-lockfile",
    "corepack pnpm site:build",
    "corepack pnpm site:preview --host 127.0.0.1",
  ]) assert.ok(text.includes(command), command);
});
