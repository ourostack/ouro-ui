// A release candidate (#6855): the release commit release.yml makes, with every same-repo registryDependency moved from
// the release's tag (#v<x.y.z>, which does not exist until the tag) to a candidate branch, so `shadcn add
// ourostack/ouro-ui/<item>#<branch>` installs exactly what the tag will publish before it is published. Nothing else
// changes: no other path, and nothing else in registry.json.
//
//   node scripts/release-candidate.mjs make <x.y.z> <branch>                 rewrite ./registry.json for the candidate
//   node scripts/release-candidate.mjs verify <release> <candidate> <x.y.z> <branch>
//                                                                            check the candidate commit against the release commit
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const REPO = "ourostack/ouro-ui/";
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A branch name a candidate may use: one segment, no `#`, `"` or whitespace, and not a release tag's name. */
export function checkBranch(branch) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(branch) || /^v\d/.test(branch)) throw new Error(`"${branch}" is no candidate branch name: one segment of letters, digits, ".", "_" and "-", not starting with v and a digit.`);
}

/** Every same-repo registryDependency of a registry, as [item, dependency]. */
const sameRepo = (registry) => registry.items.flatMap((item) => (item.registryDependencies ?? []).filter((dep) => dep.startsWith(REPO)).map((dep) => [item.name, dep]));

/**
 * The candidate's registry.json text from the release's: each same-repo dependency's `#v<version>` becomes `#<branch>`,
 * and nothing else changes. Refuses a registry with no same-repo dependency, or one that is not pinned to the release.
 */
export function candidateRegistry(text, version, branch) {
  checkBranch(branch);
  if (text.includes(branch)) throw new Error(`registry.json already names ${branch}.`);
  const deps = sameRepo(JSON.parse(text));
  if (deps.length === 0) throw new Error("registry.json has no same-repo registryDependency to point at the candidate.");
  const pinned = new RegExp(`^${escape(REPO)}[\\w-]+#v${escape(version)}$`);
  const unpinned = deps.filter(([, dep]) => !pinned.test(dep));
  if (unpinned.length > 0) throw new Error(`registry.json is not released at v${version}: ${unpinned.slice(0, 3).map(([item, dep]) => `${item} -> ${dep}`).join(", ")}`);
  let count = 0;
  const out = text.replace(new RegExp(`("${escape(REPO)}[\\w-]+)#v${escape(version)}"`, "g"), (_, head) => {
    count++;
    return `${head}#${branch}"`;
  });
  if (count !== deps.length) throw new Error(`rewrote ${count} references, but registry.json has ${deps.length} same-repo dependencies.`);
  return out;
}

/**
 * What is wrong with a candidate's registry.json text against the release's, as sentences; none when every item and
 * field is the same but each same-repo dependency, which names the same item at `#<branch>` instead of `#v<version>`,
 * and the text maps back to the release's byte for byte.
 */
export function registryProblems(releaseText, candidateText, version, branch) {
  const problems = [];
  const release = JSON.parse(releaseText);
  const candidate = JSON.parse(candidateText);
  const { items: releaseItems, ...releaseHead } = release;
  const { items: candidateItems, ...candidateHead } = candidate;
  if (JSON.stringify(releaseHead) !== JSON.stringify(candidateHead)) problems.push("a top-level field differs");
  if (releaseItems.length !== candidateItems.length) problems.push(`${candidateItems.length} items, not ${releaseItems.length}`);
  const tag = new RegExp(`^${escape(REPO)}([\\w-]+)#v${escape(version)}$`);
  const moved = new RegExp(`^${escape(REPO)}([\\w-]+)#${escape(branch)}$`);
  let deps = 0;
  releaseItems.forEach((item, index) => {
    const other = candidateItems[index];
    if (!other) return;
    const { registryDependencies: a, ...restA } = item;
    const { registryDependencies: b, ...restB } = other;
    if (JSON.stringify(restA) !== JSON.stringify(restB)) problems.push(`${item.name} differs beyond its registryDependencies`);
    if ((a ?? []).length !== (b ?? []).length) problems.push(`${item.name} has ${(b ?? []).length} registryDependencies, not ${(a ?? []).length}`);
    (a ?? []).forEach((dep, at) => {
      const now = (b ?? [])[at];
      if (!dep.startsWith(REPO)) {
        if (now !== dep) problems.push(`${item.name}'s ${dep} became ${now}`);
        return;
      }
      deps++;
      const was = tag.exec(dep);
      const is = moved.exec(now ?? "");
      if (!was || !is || was[1] !== is[1]) problems.push(`${item.name}'s ${dep} became ${now}, not ${was ? `${REPO}${was[1]}#${branch}` : "a release pin"}`);
    });
  });
  if (deps === 0) problems.push("no same-repo registryDependency to compare");
  const back = candidateText.replace(new RegExp(`("${escape(REPO)}[\\w-]+)#${escape(branch)}"`, "g"), `$1#v${version}"`);
  if (back !== releaseText) problems.push("registry.json does not map back to the release's byte for byte");
  if (candidateText.includes(`#v${version}"`)) problems.push(`registry.json still names #v${version}`);
  return problems;
}

// A release's registry.json is over a megabyte (1,261,663 bytes at v1.3.1288), past execFileSync's default 1 MiB.
const MAX_BUFFER = 64 * 1024 * 1024;
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: MAX_BUFFER }).trim();

/** What is wrong with the candidate commit: it must be one commit on the release commit, changing registry.json alone. */
export function commitProblems(release, candidate, version, branch) {
  const problems = [];
  const parents = git("rev-list", "--parents", "-n", "1", candidate).split(" ").slice(1);
  if (parents.length !== 1 || parents[0] !== git("rev-parse", `${release}^{commit}`)) problems.push(`${candidate} is not one commit on ${release} (its parents: ${parents.join(" ") || "none"})`);
  const paths = git("diff", "--name-only", release, candidate).split("\n").filter(Boolean);
  if (paths.length !== 1 || paths[0] !== "registry.json") problems.push(`the candidate changes ${paths.length === 0 ? "nothing" : paths.join(", ")}, not registry.json alone`);
  const show = (commit) => execFileSync("git", ["show", `${commit}:registry.json`], { encoding: "utf8", maxBuffer: MAX_BUFFER });
  return [...problems, ...registryProblems(show(release), show(candidate), version, branch)];
}

function main([command, ...args]) {
  if (command === "make" && args.length === 2) {
    const [version, branch] = args;
    writeFileSync("registry.json", candidateRegistry(readFileSync("registry.json", "utf8"), version, branch));
    return 0;
  }
  if (command === "verify" && args.length === 4) {
    const [release, candidate, version, branch] = args;
    checkBranch(branch);
    const problems = commitProblems(release, candidate, version, branch);
    for (const problem of problems) process.stderr.write(`release-candidate: ${problem}\n`);
    return problems.length === 0 ? 0 : 1;
  }
  process.stderr.write("usage: release-candidate.mjs make <x.y.z> <branch> | verify <release> <candidate> <x.y.z> <branch>\n");
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`release-candidate: ${error.message}\n`);
    process.exitCode = 1;
  }
}
