import assert from "node:assert/strict";
import test from "node:test";
import { jobMinutes, pullsBetween, retried, spread, summarize } from "./pulls.mjs";

const pull = (number, createdAt, extra = {}) => ({ number, createdAt, mergedAt: null, closedAt: null, changedFiles: 1, additions: 1, deletions: 0, labels: { nodes: [] }, ...extra });

test("upkeep pulls: the window holds its first day, not its last, reads the pages it needs and leaves probes out", () => {
  const pages = [
    [pull(5, "2026-12-22T00:00:00Z"), pull(4, "2026-12-21T23:59:59Z")],
    [pull(3, "2026-12-01T00:00:00Z", { labels: { nodes: [{ name: "probe" }] } }), pull(2, "2026-11-20T00:00:00Z"), pull(1, "2026-11-19T23:59:59Z")],
    [pull(0, "2026-11-01T00:00:00Z")],
  ];
  const asked = [];
  const ask = (_, { after }) => {
    asked.push(after);
    const page = after === null ? 0 : Number(after);
    return { pullRequests: { nodes: pages[page], pageInfo: { hasNextPage: page < 2, endCursor: String(page + 1) } } };
  };
  assert.deepEqual(pullsBetween("kit", "2026-11-20", "2026-12-22", ask).map((found) => found.number), [4, 2]);
  assert.deepEqual(asked, [null, "1"]);
});

test("upkeep pulls: job minutes add up the jobs that finished, over both pages, without skipped or cancelled ones, and are null with no checks", () => {
  const run = (minutes, extra = {}) => ({ __typename: "CheckRun", conclusion: "SUCCESS", startedAt: "2026-12-01T00:00:00Z", completedAt: `2026-12-01T00:0${minutes}:00Z`, ...extra });
  const pages = [[run(3), run(9, { conclusion: "SKIPPED" }), run(8, { conclusion: "CANCELLED" }), { __typename: "StatusContext" }], [run(4), run(5, { completedAt: null })]];
  const answer = (contexts) => ({ pullRequest: { commits: { nodes: [{ commit: { statusCheckRollup: contexts && { contexts } } }] } } });
  const ask = (_, { after }) => answer({ nodes: pages[after === null ? 0 : 1], pageInfo: { hasNextPage: after === null, endCursor: "1" } });
  assert.equal(jobMinutes("kit", 1, ask), 7);
  assert.equal(jobMinutes("kit", 1, () => answer(null)), null);
});

test("upkeep pulls: the summary takes its medians from merged pull requests and counts the rest", () => {
  const merged = (minutes, files, lines) => pull(1, "2026-12-01T00:00:00Z", { mergedAt: `2026-12-01T00:${minutes}:00Z`, closedAt: `2026-12-01T00:${minutes}:00Z`, changedFiles: files, additions: lines, deletions: 1 });
  const pulls = [merged("10", 2, 9), merged("20", 4, 19), pull(2, "2026-12-01T00:00:00Z", { closedAt: "2026-12-02T00:00:00Z", changedFiles: 99 }), pull(3, "2026-12-01T00:00:00Z")];
  assert.deepEqual(summarize("kit", pulls, [6, null, 8]), {
    kit: "kit",
    opened: 4,
    merged: 2,
    closedUnmerged: 1,
    open: 1,
    medianMinutesToMerge: 15,
    medianFiles: 3,
    medianLines: 15,
    jobsSampled: 2,
    medianJobMinutes: 7,
  });
});

test("upkeep pulls: the timed sample is spread evenly from the first merged pull request to the last", () => {
  assert.deepEqual(spread([0, 1, 2, 3, 4, 5, 6, 7, 8], 3), [0, 4, 8]);
  assert.deepEqual(spread([0, 1], 3), [0, 1]);
});

test("upkeep pulls: a request that fails is asked again, and one that keeps failing stops the count", () => {
  let asked = 0;
  const failing = (times) => () => {
    asked++;
    if (asked <= times) throw new Error("connection dropped");
    return "read";
  };
  assert.equal(retried(failing(2), 3), "read");
  assert.equal(asked, 3);
  asked = 0;
  assert.throws(() => retried(failing(9), 3), /connection dropped/);
  assert.equal(asked, 3);
});
