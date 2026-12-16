import assert from "node:assert/strict";
import { URL, fileURLToPath } from "node:url";
import { test } from "node:test";
import { main } from "./agents-md-budget.mjs";

test("AGENTS.md stays within its byte budget in .github/agents-md-budget.json, so it grows only by a pull request that raises the budget and says why", () => {
  const lines = [];
  const root = fileURLToPath(new URL("..", import.meta.url));
  assert.equal(main(["--root", root], { log: (line) => lines.push(line) }), 0, lines.join("\n"));
});
