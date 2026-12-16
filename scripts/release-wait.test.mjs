import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMIT_MINUTES, inProgressReleaseShas, landed, pendingWait, pullMergedAt } from "./release-wait.mjs";

// The commits, their change lines and the clock are passed in: no git, no network.
const NOW = Date.UTC(2026, 10, 17, 12, 0, 0);
const at = (minutesAgo) => Math.floor(NOW / 1000) - minutesAgo * 60;
const isoAt = (minutesAgo) => new Date(NOW - minutesAgo * 60_000).toISOString();
const TAG_LINES = ["- Released: an earlier change"];
const linesFrom = (commits) => (commit) => commits.find((c) => c.sha === commit.sha).lines;

test("release wait: a fresh change ten minutes old, after a pin-only commit two hours old, reads 10 minutes and is under", () => {
  const commits = [
    { sha: "pin", time: at(120), lines: [] },
    { sha: "fresh", time: at(10), lines: ["- New: a change"] },
  ];
  assert.deepEqual(pendingWait(commits, TAG_LINES, linesFrom(commits), NOW), { sha: "fresh", minutes: 10, over: false });
});

test("release wait: a fresh change over an hour old is over the limit", () => {
  assert.equal(LIMIT_MINUTES, 60);
  const commits = [
    { sha: "change", time: at(61), lines: ["- New: a change"] },
    { sha: "later", time: at(5), lines: [] },
  ];
  assert.deepEqual(pendingWait(commits, TAG_LINES, linesFrom(commits), NOW), { sha: "change", minutes: 61, over: true });
});

test("release wait: no commit brings a fresh change line, so nothing is waiting", () => {
  const commits = [
    { sha: "pin", time: at(120), lines: TAG_LINES },
    { sha: "ci", time: at(30), lines: [] },
  ];
  assert.equal(pendingWait(commits, TAG_LINES, linesFrom(commits), NOW), null);
  assert.equal(pendingWait([], TAG_LINES, () => [], NOW), null);
});

test("release wait: a queued commit counts from when it landed on main, whatever its committer time", () => {
  const commits = [{ sha: "queued", time: NOW / 1000 - 71 * 60 }];
  const runs = [{ sha: "queued", createdAt: isoAt(4) }];
  assert.deepEqual(pendingWait(commits, TAG_LINES, () => ["- New: x"], NOW, LIMIT_MINUTES, runs), { sha: "queued", minutes: 4, over: false });
  assert.equal(pendingWait(commits, TAG_LINES, () => ["- New: x"], NOW).minutes, 71, "with no push run the committer time stands");
  assert.deepEqual(landed(commits[0], [{ sha: "other", createdAt: "2026-01-01T00:00:00Z" }]), commits[0]);
});

test("release wait: a batched merge-queue commit with no push run of its own counts from its PR merged_at or its batch tip's push run", () => {
  const commits = [
    { sha: "a", time: at(360), lines: ["- New: batched change"] },
    { sha: "b", time: at(359), lines: ["- New: batched change"] },
    { sha: "c", time: at(347), lines: ["- New: batched change"] },
  ];
  // PR merged_at dates the commit directly, even with no push run on `a` and before a later batch (`c`) lands.
  assert.deepEqual(
    pendingWait(commits, TAG_LINES, linesFrom(commits), NOW, LIMIT_MINUTES, [], { mergedAt: isoAt(10) }),
    { sha: "a", minutes: 10, over: false },
  );
  // A truly stale PR merged 90 minutes ago stays over even if a later batch (`b`) got a push run 5 minutes ago.
  assert.deepEqual(
    pendingWait(commits, TAG_LINES, linesFrom(commits), NOW, LIMIT_MINUTES, [{ sha: "b", createdAt: isoAt(5) }], { mergedAt: isoAt(90) }),
    { sha: "a", minutes: 90, over: true },
  );
  // Without PR merged_at, the earliest descendant push run (`b`, the batch tip) dates when `a` landed on main.
  assert.deepEqual(
    pendingWait(commits, TAG_LINES, linesFrom(commits), NOW, LIMIT_MINUTES, [{ sha: "c", createdAt: isoAt(4) }, { sha: "b", createdAt: isoAt(10) }]),
    { sha: "a", minutes: 10, over: false },
  );
});

test("release wait: an in-progress Release run covers its target commit and everything before it, leaving only later changes pending", () => {
  const commits = [
    { sha: "old", time: at(360), lines: ["- New: first"] },
    { sha: "tip", time: at(350), lines: ["- New: first", "- New: second"] },
  ];
  // When the in-progress Release is already releasing `tip`, neither `old` nor `tip` is still waiting.
  assert.equal(pendingWait(commits, TAG_LINES, linesFrom(commits), NOW, LIMIT_MINUTES, [], { releasing: ["tip"] }), null);
  // A newer change after the in-progress Release's target still counts from its own landing time.
  const withAfter = [...commits, { sha: "after", time: at(12), lines: ["- New: first", "- New: second", "- New: third"] }];
  assert.deepEqual(
    pendingWait(withAfter, TAG_LINES, linesFrom(withAfter), NOW, LIMIT_MINUTES, [], { releasing: ["tip"] }),
    { sha: "after", minutes: 12, over: false },
  );
  // A commit after the in-progress Release's target that brings no new change line is not waiting.
  const ciOnlyAfter = [...commits, { sha: "ci", time: at(90), lines: ["- New: first", "- New: second"] }];
  assert.equal(pendingWait(ciOnlyAfter, TAG_LINES, linesFrom(ciOnlyAfter), NOW, LIMIT_MINUTES, [], { releasing: ["tip"] }), null);
});

test("release wait: inProgressReleaseShas reads explicit run-name SHAs and manual-dispatch heads, skipping afterId and unlabelled runs", () => {
  const shaA = "a".repeat(40);
  const shaB = "b".repeat(40);
  const shaC = "c".repeat(40);
  assert.deepEqual(
    inProgressReleaseShas(
      [
        { databaseId: 10, displayTitle: `Release v1.3.1019 (${shaA})`, headSha: shaB },
        { databaseId: 11, displayTitle: `Release v1.3.1020 (${shaB})`, headSha: shaC },
        { databaseId: 12, displayTitle: "Release v1.3.1021", headSha: shaC },
        { databaseId: 13, displayTitle: "Release", headSha: shaC },
      ],
      10,
    ),
    [shaB, shaC],
  );
});

test("release wait: pullMergedAt picks the earliest main merge timestamp, preferring an exact merge_commit_sha match", () => {
  assert.equal(pullMergedAt([], "abc"), null);
  assert.equal(pullMergedAt([{ base: { ref: "feature" }, merged_at: isoAt(5), merge_commit_sha: "abc" }], "abc"), null);
  assert.equal(pullMergedAt([{ base: { ref: "main" }, merged_at: null, merge_commit_sha: "abc" }], "abc"), null);
  assert.equal(
    pullMergedAt(
      [
        { base: { ref: "main" }, merged_at: isoAt(30), merge_commit_sha: "other" },
        { base: { ref: "main" }, merged_at: isoAt(10), merge_commit_sha: "abc" },
      ],
      "abc",
    ),
    at(10),
  );
});
