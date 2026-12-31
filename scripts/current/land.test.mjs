import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { BRANCH, PACKAGES_HOLD, keepRepo } from "./current.mjs";
import { fakeRepo } from "./fake-github.mjs";
import { LOOKING, landAll, main } from "./land.mjs";

const SWIFT = '.package(url: "https://github.com/ourostack/ouro-ui-apple.git", exact: "0.6.0")';
const RELEASES = { apple: { tag: "v0.9.0", sha: "a".repeat(40) } };
const MINUTE = 60_000;
const PUSHED = Date.parse("2026-12-31T00:00:00Z");
const passed = { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" };
const failed = { ...passed, name: "Ouro check", conclusion: "FAILURE" };
const running = { ...passed, name: "Android", status: "IN_PROGRESS", conclusion: null };

const said = (body, { id = 1, as = "MEMBER" } = {}) => ({ url: `https://github.com/o/r/pull/1#issuecomment-${id}`, body, authorAssociation: as, author: { login: "mona" } });

/** A repository whose update is open, and `look()`, which looks at it every half minute until `until` (one look by default). */
async function opened({ state, checks = [passed], files = {}, more = async () => false, ...options } = {}) {
  const world = { checks };
  const repo = fakeRepo({ "Package.swift": SWIFT, ...files }, { checks: () => world.checks, ...options });
  await keepRepo(repo.gh, "o/r", RELEASES, {});
  repo.merging.state = state;
  repo.calls.length = 0;
  let clock = PUSHED + 5 * MINUTE;
  const log = [];
  const look = async ({ looks = 1, before = () => {}, explain = false } = {}) => {
    let count = 0;
    before(1);
    const failures = await landAll([{ gh: repo.gh, repos: [{ full_name: "o/r", private: Boolean(options.isPrivate) }] }], repo.gh, {
      more: async () => (count += 1) < looks || more(),
      now: () => clock,
      sleep: async (time) => {
        clock += time;
        if (count >= looks) throw new Error("looked enough");
        before(count + 1);
      },
      log: (line) => log.push(line),
      explain,
    }).catch((error) => {
      if (error.message !== "looked enough") throw error;
      return [];
    });
    return failures;
  };
  return { repo, pr: repo.pulls[0], world, look, log, moves: () => repo.calls.filter((call) => /^(arm|disarm) |^PUT /.test(call)) };
}

test("an update whose own check failed stays open though nothing requires that check, and one still running holds it (#7772)", async () => {
  for (const check of [failed, running]) {
    // GitHub calls it unstable while an optional check fails or runs, and may call it clean before it has noticed.
    for (const state of ["UNSTABLE", "BLOCKED", "UNKNOWN", "CLEAN"]) {
      const { pr, look, moves } = await opened({ state, checks: [passed, check] });
      await look({ looks: 4 });
      assert.equal(pr.state, "open");
      assert.deepEqual(moves(), [], `${check.name} on a ${state} pull request`);
    }
  }
});

test("an update lands at the first look after its last check passes, once", async () => {
  const { repo, pr, world, look, moves, log } = await opened({ state: "UNSTABLE", checks: [passed, running] });
  await look({
    looks: 5,
    before: (count) => {
      if (count !== 3) return;
      repo.merging.state = "CLEAN";
      world.checks = [passed];
    },
  });
  assert.equal(pr.merged, "squash");
  assert.deepEqual(moves().map((call) => call.split(" ")[0]), ["arm", "PUT"]);
  assert.deepEqual(log, ["o/r#1: waits: its checks have not all passed", "o/r#1: merged: every check passed"]);
});

test("an update that has waited over three hours is looked at once a run, and a newer one keeps the run going", async () => {
  const { repo, pr, world } = await opened({ state: "BLOCKED", checks: [running] });
  const looksFor = async (hours) => {
    let clock = Date.parse(repo.merging.committed) + hours * 60 * MINUTE;
    let looks = 1;
    const started = clock;
    await landAll([{ gh: repo.gh, repos: [{ full_name: "o/r", private: false }] }], repo.gh, {
      now: () => clock,
      sleep: async (time) => {
        looks += 1;
        clock += time;
      },
      log: () => {},
    });
    return { looks, minutes: (clock - started) / MINUTE };
  };
  const newer = await looksFor(1);
  assert.ok(newer.looks > 1 && newer.minutes >= 119 && newer.minutes <= 121, JSON.stringify(newer));
  assert.deepEqual(await looksFor(4), { looks: 1, minutes: 0 });
  assert.equal(pr.state, "open");
  world.checks = [passed];
  repo.merging.state = "CLEAN";
  await looksFor(5);
  assert.equal(pr.merged, "squash");
});

/** Runs the whole lander beside `newer`, the newer runs GitHub lists at each minute, until it leaves or `until` minutes pass. */
async function shift({ newer = () => [], until = 200, before = () => {} } = {}) {
  const { repo, pr, world } = await opened({ state: "BLOCKED", checks: [running] });
  let minute = 0;
  let tokens = 0;
  const asked = [];
  const makeGitHub = ({ token, scheme }) => {
    if (scheme) return { all: async () => { if (minute === 50) throw new Error("no answer"); return [{ id: 1 }]; }, post: async () => ({ token: `t${(tokens += 1)}` }) };
    return {
      ...repo.gh,
      all: async () => [{ full_name: "o/r", private: false }],
      graphql: (...args) => {
        if (token) asked.push({ minute, token });
        return repo.gh.graphql(...args);
      },
      get: async (path) => {
        const [, id] = path.match(/^repos\/o\/home\/actions\/runs\/(\d+)\/jobs/) ?? [];
        if (id) return { jobs: [{ steps: [{ name: LOOKING, status: newer(minute).find((run) => run.id === Number(id)).step }] }] };
        if (path.startsWith("repos/o/home/actions/workflows/ouro-current-merge.yml/runs?event=workflow_run&status=in_progress")) return { workflow_runs: newer(minute) };
        return repo.gh.get(path);
      },
    };
  };
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  const env = { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey, GITHUB_REPOSITORY: "o/home", GITHUB_RUN_ID: "50" };
  await main(env, {
    makeGitHub,
    now: () => PUSHED + (5 + minute) * MINUTE,
    sleep: async (time) => {
      minute += time / MINUTE;
      if (minute >= until) throw new Error("still looking");
      before(minute, { repo, world });
    },
    log: () => {},
  }).catch((error) => {
    if (error.message !== "still looking") throw error;
  });
  return { minute, pr, asked };
}

test("a run stays while a newer one waits for a machine or sets up, and leaves once the newer one is looking (#7772)", async () => {
  const newer = (minute) => (minute < 10 ? [] : [{ id: 51, step: minute < 12 ? "queued" : "in_progress" }]);
  assert.equal((await shift({ newer })).minute, 12);
  assert.equal((await shift({ newer: () => [{ id: 49, step: "in_progress" }, { id: 50, step: "in_progress" }], until: 20 })).minute, 20, "an older run, or itself, takes over from nobody");
});

test("a run that nobody takes over from goes on past an hour with new tokens, and lands an update that passes then", async () => {
  const { minute, pr, asked } = await shift({
    before: (now, { repo, world }) => {
      if (now !== 100) return;
      world.checks = [passed];
      repo.merging.state = "CLEAN";
    },
  });
  assert.equal(pr.merged, "squash");
  assert.ok(minute >= 100 && minute <= 101, String(minute));
  const first = new Map();
  for (const { minute: at, token } of asked) if (!first.has(token)) first.set(token, at);
  assert.deepEqual([...first], [["t1", 0], ["t2", 50.5], ["t3", 100.5]], "GitHub does not answer at minute 50, so it asks again");
});

test("an update goes through the merge queue where the branch has one", async () => {
  const { repo, pr, look, moves, log } = await opened({ state: "CLEAN" });
  repo.merging.queue = true;
  await look({ looks: 3 });
  assert.equal(pr.queued, true);
  assert.deepEqual(moves(), [`arm 1 at ${repo.refs.get(BRANCH)}`]);
  assert.equal(log.at(-1), "o/r#1: landing: in the merge queue");
});

test("a landed update's merge commit names what it moved and credits no bot, merged directly or by the queue", async () => {
  for (const queue of [false, true]) {
    const { repo, pr, look } = await opened({ state: "CLEAN" });
    repo.merging.queue = queue;
    await look();
    assert.deepEqual(pr.mergeCommit, { headline: "Update to Ouro UI for Apple v0.9.0 (#1)", body: "Ouro Current: Package.swift 0.6.0 to v0.9.0." });
  }
});

test("landing falls back to a merge method the repository allows", async () => {
  const { pr, look } = await opened({ state: "CLEAN", mergeMethods: ["MERGE"] });
  await look();
  assert.equal(pr.merged, "merge");
});

test("an update whose branch requires nothing is left for a person to merge", async () => {
  const { repo, pr, look, log } = await opened({ state: "CLEAN" });
  repo.merging.requires = false;
  await look();
  assert.equal(pr.state, "open");
  assert.match(log.at(-1), /main requires no check, so a person merges it/);
});

test("auto-merge an earlier run left on is turned off while a check fails or runs, and on again once all pass", async () => {
  const { repo, pr, world, look, moves } = await opened({ state: "UNSTABLE", checks: [passed, failed] });
  repo.merging.queue = true;
  pr.auto_merge = { merge_method: "squash" };
  await look({ looks: 2 });
  assert.equal(pr.auto_merge, null);
  repo.merging.state = "CLEAN";
  world.checks = [passed];
  await look();
  assert.deepEqual(moves().map((call) => call.split(" ")[0]), ["disarm", "arm"]);
});

test("an update somebody holds is left alone: a draft, one a review team or a package update keeps, or one whose auto-merge somebody set", async () => {
  const holds = {
    draft: (pr) => (pr.draft = true),
    packages: (pr) => (pr.body += `\n${PACKAGES_HOLD}`),
    "turned off": (pr) => (pr.turnedOff = { reasonCode: "manually_disabled", actor: { login: "mona" } }),
    "taken out of the queue": (pr) => (pr.turnedOff = { reason: "manual", createdAt: "2026-12-31T00:01:00Z", actor: { login: "mona" } }),
    "turned on": (pr) => (pr.auto_merge = { merge_method: "squash", enabled_by: { login: "mona" } }),
    waiting: (pr) => (pr.comments = [said("**Waiting on** a look at the colours, because they moved", { id: 7 }), said("No longer waiting: that was another hold <!-- ouro-hold-ended: 6 -->", { id: 8 })]),
    "another base": (pr) => (pr.base = "release"),
    review: () => {},
  };
  for (const [hold, set] of Object.entries(holds)) {
    const files = hold === "review" ? { ".github/ouro-current.json": JSON.stringify({ review: { team: "design-system" } }) } : {};
    const { pr, look, moves } = await opened({ state: "CLEAN", files });
    set(pr);
    await look();
    assert.equal(pr.state, "open", hold);
    assert.deepEqual(moves(), [], hold);
  }
});

test("a Waiting on comment stops holding an update once it is ended, and one from somebody without write access never does", async () => {
  const wait = said("Waiting on the colours, because they moved", { id: 7 });
  for (const comments of [[wait, said("No longer waiting: they are right\n\n<!-- ouro-hold-ended: 7 -->")], [wait, said("No longer waiting on the colours")], [said("Waiting on me", { as: "NONE" })], [said("I am waiting on nothing")]]) {
    const { pr, look } = await opened({ state: "CLEAN" });
    pr.comments = comments;
    await look();
    assert.equal(pr.merged, "squash", comments.at(-1).body);
  }
});

test("an update whose auto-merge Ouro Current or GitHub turned off still lands (#7213)", async () => {
  for (const turnedOff of [{ reasonCode: "manually_disabled", actor: { login: "ouro-current" } }, { reasonCode: "merge_error", actor: { login: "mona" } }]) {
    const { pr, look } = await opened({ state: "CLEAN" });
    Object.assign(pr, { turnedOff });
    await look();
    assert.equal(pr.merged, "squash");
  }
});

test("an update the merge queue threw out goes back half an hour later, not at once", async () => {
  const { repo, pr, look, moves } = await opened({ state: "CLEAN" });
  repo.merging.queue = true;
  pr.turnedOff = { reason: "failed_checks", createdAt: "2026-12-31T00:04:00Z", actor: { login: "github-merge-queue" } };
  await look({ looks: 20 });
  assert.deepEqual(moves(), []);
  await look({ looks: 50 });
  assert.equal(moves().length, 1);
});

test("a clean update waits while its checks may not have started: none listed yet, or a workflow still running", async () => {
  const none = await opened({ state: "CLEAN", checks: [] });
  none.repo.merging.committed = "2026-12-31T00:04:30Z";
  await none.look();
  assert.deepEqual(none.moves(), []);
  await none.look({ looks: 6 });
  assert.equal(none.pr.merged, "squash", "a repository with no checks on the update is not held for ever");

  const later = await opened({ state: "CLEAN" });
  later.repo.merging.running = true;
  await later.look({ looks: 6 });
  assert.deepEqual(later.moves(), []);
});

test("a private repository's update, whose checks cannot be read, lands once GitHub has called it clean for a minute, and the log never names it", async () => {
  const { repo, pr, look, log, moves } = await opened({ state: "UNSTABLE", checks: null, isPrivate: true });
  await look({ looks: 3 });
  assert.deepEqual(moves(), []);
  repo.merging.state = "CLEAN";
  await look();
  assert.deepEqual(moves(), [], "clean between two jobs is not enough");
  await look({ looks: 4 });
  assert.equal(pr.merged, "squash");
  assert.deepEqual(log.filter((line) => /o\/r/.test(line)), []);
});

test("an update behind its base has its branch updated once its checks passed, and lands when the new commit's pass", async () => {
  const red = await opened({ state: "BEHIND", checks: [passed, failed] });
  await red.look({ looks: 3 });
  assert.deepEqual(red.moves(), []);

  const { repo, pr, world, look, moves } = await opened({ state: "BEHIND" });
  await look({
    looks: 6,
    before: (count) => {
      if (count !== 2 && count !== 5) return;
      world.checks = [count === 2 ? running : passed];
      repo.merging.state = count === 2 ? "BLOCKED" : "CLEAN";
    },
  });
  assert.deepEqual(moves().map((call) => call.split(" ")[0]), ["PUT", "arm", "PUT"]);
  assert.equal(pr.merged, "squash");
  assert.equal(pr.mergeCommit.body, "Ouro Current: Package.swift 0.6.0 to v0.9.0.");
});

test("an update behind its base is left for Ouro Current's next run where its checks can't be read or GitHub refuses, never with auto-merge on", async () => {
  const unread = await opened({ state: "BEHIND", checks: null, isPrivate: true });
  await unread.look({ looks: 80 });
  assert.deepEqual(unread.moves(), []);

  const refused = await opened({ state: "BEHIND" });
  refused.repo.merging.updateRefused = true;
  refused.pr.auto_merge = { merge_method: "squash" };
  await refused.look({ looks: 4 });
  assert.deepEqual(refused.moves().map((call) => call.split(" ")[0]), ["PUT", "disarm"]);
  assert.match(refused.log.at(-1), /next run builds it on the newest one/);
});

test("auto-merge Ouro Current turned on is turned off on a clean pull request whose own check failed", async () => {
  const { repo, pr, look, moves } = await opened({ state: "CLEAN", checks: [passed, failed] });
  repo.merging.queue = true;
  pr.auto_merge = { merge_method: "squash" };
  await look();
  assert.equal(pr.auto_merge, null);
  assert.deepEqual(moves().map((call) => call.split(" ")[0]), ["disarm"]);
});

test("one quick check that passed does not land an update pushed less than a minute ago", async () => {
  const { repo, pr, look, moves } = await opened({ state: "CLEAN" });
  repo.merging.committed = "2026-12-31T00:04:45Z";
  await look();
  assert.deepEqual(moves(), []);
  await look({ looks: 3 });
  assert.equal(pr.merged, "squash");
});

test("a repository that cannot be read is looked at again, and its failure is reported when it stays so", async () => {
  const { repo, look, log } = await opened({ state: "CLEAN" });
  const { graphql } = repo.gh;
  const lines = [];
  const gh = { ...repo.gh, graphql: async () => { throw new Error("Something went wrong"); } };
  let clock = PUSHED;
  const failures = await landAll([{ gh, repos: [{ full_name: "o/r", private: false }] }], repo.gh, { now: () => clock, sleep: async (time) => (clock += time), log: (line) => lines.push(line) });
  assert.deepEqual(failures, ["o/r: Something went wrong"]);
  assert.equal(lines.length, 1);
  repo.gh.graphql = graphql;
  assert.deepEqual(await look(), []);
  assert.match(log.at(-1), /merged/);
});
