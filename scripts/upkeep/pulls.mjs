import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { median } from "./measure.mjs";

export const repos = {
  kits: { web: "ourostack/ouro-ui", apple: "ourostack/ouro-ui-apple", windows: "ourostack/ouro-ui-windows", android: "ourostack/ouro-ui-android" },
  spoonjoy: { web: "spoonjoy/spoonjoy-v2", apple: "spoonjoy/spoonjoy-apple" },
};

const PULLS = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 100, after: $after, orderBy: {field: CREATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes { number createdAt mergedAt closedAt changedFiles additions deletions labels(first: 20) { nodes { name } } }
    }
  }
}`;

const CHECKS = `query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { __typename ... on CheckRun { startedAt completedAt conclusion } }
      } } } } }
    }
  }
}`;

function graphql(query, variables) {
  const flags = Object.entries(variables).flatMap(([key, value]) => (value === null ? [] : ["-F", `${key}=${value}`]));
  return JSON.parse(execFileSync("gh", ["api", "graphql", "-f", `query=${query}`, ...flags], { encoding: "utf8", maxBuffer: 1 << 28 })).data.repository;
}

/** The pull requests opened from `from` up to, not including, `to`, without the probes, which are not for merging. */
export function pullsBetween(repo, from, to, ask = graphql) {
  const [owner, name] = repo.split("/");
  const found = [];
  let after = null;
  do {
    const { nodes, pageInfo } = ask(PULLS, { owner, name, after }).pullRequests;
    found.push(...nodes.filter((pull) => pull.createdAt >= from && pull.createdAt < to));
    after = pageInfo.hasNextPage && nodes.at(-1).createdAt >= from ? pageInfo.endCursor : null;
  } while (after);
  return found.filter((pull) => !pull.labels.nodes.some((label) => label.name === "probe"));
}

/** The machine minutes of a pull request's checks on its last commit, each job counted for as long as it ran; skipped jobs count nothing. */
export function jobMinutes(repo, number, ask = graphql) {
  const [owner, name] = repo.split("/");
  let ms = 0;
  let after = null;
  do {
    const contexts = ask(CHECKS, { owner, name, number, after }).pullRequest.commits.nodes[0]?.commit.statusCheckRollup?.contexts;
    if (!contexts) return null;
    for (const run of contexts.nodes) {
      if (run.__typename !== "CheckRun" || run.conclusion === "SKIPPED" || !run.startedAt || !run.completedAt) continue;
      ms += Math.max(0, Date.parse(run.completedAt) - Date.parse(run.startedAt));
    }
    after = contexts.pageInfo.hasNextPage ? contexts.pageInfo.endCursor : null;
  } while (after);
  return ms / 60_000;
}

const tenth = (value) => (value === null ? null : Math.round(value * 10) / 10);

export function summarize(kit, pulls, minutes) {
  const merged = pulls.filter((pull) => pull.mergedAt);
  return {
    kit,
    opened: pulls.length,
    merged: merged.length,
    closedUnmerged: pulls.filter((pull) => !pull.mergedAt && pull.closedAt).length,
    open: pulls.filter((pull) => !pull.closedAt).length,
    medianMinutesToMerge: tenth(median(merged.map((pull) => (Date.parse(pull.mergedAt) - Date.parse(pull.createdAt)) / 60_000))),
    medianFiles: median(merged.map((pull) => pull.changedFiles)),
    medianLines: median(merged.map((pull) => pull.additions + pull.deletions)),
    jobsSampled: minutes.filter((value) => value !== null).length,
    medianJobMinutes: tenth(median(minutes)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")));
  const chosen = repos[args.of ?? "kits"];
  if (!args.from || !args.to || !chosen) {
    console.error("Usage: node scripts/upkeep/pulls.mjs [--of=<kits|spoonjoy>] --from=<YYYY-MM-DD> --to=<YYYY-MM-DD> [--jobs=<how many merged pull requests to time, 30>] [--out=<file>]");
    process.exit(1);
  }
  const summary = Object.entries(chosen).map(([kit, repo]) => {
    const pulls = pullsBetween(repo, args.from, args.to);
    const newest = pulls.filter((pull) => pull.mergedAt).slice(0, Number(args.jobs ?? 30));
    return summarize(kit, pulls, newest.map((pull) => jobMinutes(repo, pull.number)));
  });
  const out = JSON.stringify({ from: args.from, to: args.to, readAt: new Date().toISOString(), summary }, null, 2) + "\n";
  if (args.out) writeFileSync(args.out, out);
  else process.stdout.write(out);
}
