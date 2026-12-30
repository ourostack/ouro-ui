// The checksums of the files `pnpm install` writes and git ignores, for each commit on main, published on the
// `install-outputs` branch by .github/workflows/install-outputs.yml. Main commits no such list, because two queued pull
// requests that change a generated file would conflict in it (scripts/generated-files.mjs, #7356). Housesitter reads the
// lists to tell a finished worktree's generated files from unsaved work, so a list names only what a clean install wrote.
//
//   node scripts/install-outputs.mjs list [folder]               the list for an installed checkout
//   node scripts/install-outputs.mjs plan [--days n] [--limit n] the commits on main with no proven list, newest first, as JSON
//       --commit <commit>                                        only this one, even when it has a list already
//   node scripts/install-outputs.mjs build <out> <commit> <newest>
//                                                                install one commit afresh and write its list; <newest> is main's
//                                                                newest commit, the only one whose failure fails the job
//   node scripts/install-outputs.mjs gather <artifacts> <out> <commits>
//                                                                keep each planned commit's list from its own job, and nothing else
//   node scripts/install-outputs.mjs publish <out> <bundle>      commit the lists in <out> to the branch, each with the signed proof
//                                                                that this workflow on main made it: <bundle>, whose subjects name them
import { Buffer } from "node:buffer";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export const branch = "install-outputs";
const remoteBranch = `refs/remotes/origin/${branch}`;

/** Where the branch keeps `sha`'s list. */
export const listPath = (sha) => `${sha.slice(0, 2)}/${sha}.sha256`;

/** Where the branch keeps the proof that the workflow made `sha`'s list. */
export const proofPath = (sha) => `${sha.slice(0, 2)}/${sha}.sigstore.json`;

const git = (cwd, args, options = {}) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options });

/** The list for `root`, a checkout whose only ignored files are the ones its install wrote: `<sha256>  <path>` lines in byte order. */
export function checksums(root) {
  const paths = git(root, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"])
    .split("\0")
    .filter((path) => path && !path.split("/").includes("node_modules"));
  const lines = paths.map((path) => {
    if (/[\n\\]/.test(path)) throw new Error(`${JSON.stringify(path)} can't be listed: a path has no newline or backslash.`);
    if (!lstatSync(join(root, path)).isFile()) throw new Error(`${path} can't be listed: it isn't a regular file.`);
    return { path, line: `${createHash("sha256").update(readFileSync(join(root, path))).digest("hex")}  ${path}\n` };
  });
  return lines
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)))
    .map(({ line }) => line)
    .join("");
}

/** Whether `proof`, an attestation bundle's text, names `sha`'s list with exactly these bytes. */
function covers(proof, sha, text) {
  const { subject } = JSON.parse(Buffer.from(JSON.parse(proof).dsseEnvelope.payload, "base64").toString());
  const digest = createHash("sha256").update(text).digest("hex");
  return subject.some((one) => one.name === `${sha}.sha256` && one.digest.sha256 === digest);
}

/** The commits in `shas` whose list on the branch has a proof that names it. A list without one is made again. */
function proven(root, shas) {
  if (git(root, ["for-each-ref", remoteBranch]).trim() === "") return new Set();
  const paths = new Set(git(root, ["ls-tree", "-r", "-z", "--name-only", remoteBranch]).split("\0"));
  const listed = shas.filter((sha) => paths.has(listPath(sha)) && paths.has(proofPath(sha)));
  if (listed.length === 0) return new Set();
  // One checkout, so a clone without file contents fetches them all at once.
  const dir = join(mkdtempSync(join(tmpdir(), "install-outputs-")), "lists");
  git(root, ["worktree", "add", "--quiet", "--detach", "--no-checkout", dir, remoteBranch]);
  try {
    git(dir, ["checkout", "--quiet", "HEAD", "--pathspec-from-file=-"], { input: listed.flatMap((sha) => [listPath(sha), proofPath(sha)]).join("\n") });
    return new Set(
      listed.filter((sha) => {
        try {
          return covers(readFileSync(join(dir, proofPath(sha)), "utf8"), sha, readFileSync(join(dir, listPath(sha))));
        } catch {
          return false;
        }
      }),
    );
  } finally {
    git(root, ["worktree", "remove", "--force", dir]);
  }
}

/** The commits on main's first-parent history in the last `days` days that the branch has no proven list for, newest first, or just `commit`. */
export function unlisted(root, { days, limit, commit }) {
  if (commit) {
    // Its proof is not looked at, so a list that a reader refuses can be made again.
    if (!git(root, ["rev-list", "--first-parent", "refs/remotes/origin/main"]).split("\n").includes(commit)) throw new Error(`${commit} is not a commit on main's first-parent history.`);
    return [commit];
  }
  const shas = git(root, ["log", "--first-parent", `--since=${days} days ago`, "--format=%H", "refs/remotes/origin/main"]).split("\n").filter(Boolean);
  const done = proven(root, shas);
  return shas.filter((sha) => !done.has(sha)).slice(0, limit);
}

const install = (dir) => spawnSync("pnpm", ["i", "--frozen-lockfile"], { cwd: dir, stdio: "inherit" }).status === 0;

/** `sha`'s list, from a clean checkout and install of it, or null when its install fails twice. */
export function installAndList(root, sha, run = install) {
  // The registry's feed answers some installs with HTTP 429 (#1914). Each try has its own checkout, so a file that a failed
  // install left behind is never listed.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const dir = join(mkdtempSync(join(tmpdir(), "install-outputs-")), "checkout");
    git(root, ["worktree", "add", "--quiet", "--detach", dir, sha]);
    try {
      if (run(dir)) return checksums(dir);
    } finally {
      git(root, ["worktree", "remove", "--force", dir]);
    }
  }
  return null;
}

/** Writes `sha`'s list under `out`. Fails only for `newest`, main's newest commit when the run was planned, so a broken install is seen and an old one is just skipped. */
export function build(root, out, sha, newest, list = installAndList) {
  let text = null;
  let why = "it did not install or wrote no files";
  try {
    text = list(root, sha);
  } catch (error) {
    why = error.message.split("\n")[0];
  }
  if (text) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${sha}.sha256`), text);
    return;
  }
  console.log(`::warning title=No install list::${sha} has no list, so its worktrees are kept: ${why}`);
  if (sha === newest) process.exitCode = 1;
}

/**
 * Copies each planned commit's list to `out` from the artifact its own job uploaded, `install-list-<sha>`. Any other file is
 * left out, so what one commit's install writes can't stand in for another commit's list. Returns how many it kept.
 * When one artifact is all there is, as after a usual push, download-artifact leaves its file without that folder.
 */
export function gather(artifacts, out, shas) {
  mkdirSync(out, { recursive: true });
  const alone = existsSync(artifacts) && readdirSync(artifacts).length === 1;
  const source = (sha) => [join(artifacts, `install-list-${sha}`, `${sha}.sha256`), ...(alone ? [join(artifacts, `${sha}.sha256`)] : [])].find((path) => existsSync(path));
  const found = shas.filter(source);
  for (const sha of found) {
    const text = readFileSync(source(sha), "utf8");
    if (!/^(?:[0-9a-f]{64} {2}[^\n]+\n)+$/.test(text)) throw new Error(`${sha}'s list isn't in the form this script writes.`);
    writeFileSync(join(out, `${sha}.sha256`), text);
  }
  return found.length;
}

const ghApi = (path, body, method = "POST") => {
  const args = body ? ["api", "-X", method, path, "--input", "-"] : ["api", path];
  return JSON.parse(execFileSync("gh", args, { input: body && JSON.stringify(body), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
};

/** Adds the lists in `out`, and `bundle`, which proves who made them, to the branch as one commit, through GitHub's API so that GitHub signs it. */
export function publish(out, bundle, repo, api = ghApi) {
  const names = readdirSync(out).filter((name) => /^[0-9a-f]{40}\.sha256$/.test(name)).sort();
  if (names.length === 0) {
    console.log("There is no new list to publish.");
    return;
  }
  const proof = readFileSync(bundle, "utf8");
  const lists = names.map((name) => ({ sha: name.slice(0, 40), content: readFileSync(join(out, name), "utf8") }));
  for (const { sha, content } of lists) {
    if (!covers(proof, sha, content)) throw new Error(`The proof does not cover ${sha}.sha256, so nothing is published.`);
  }
  // matching-refs answers with an empty list, not a 404, when the branch does not exist yet.
  const ref = api(`repos/${repo}/git/matching-refs/heads/${branch}`).find((found) => found.ref === `refs/heads/${branch}`);
  const parent = ref?.object.sha;
  const { sha: proofSha } = api(`repos/${repo}/git/blobs`, { content: proof, encoding: "utf-8" });
  const file = { mode: "100644", type: "blob" };
  const tree = lists.flatMap(({ sha, content }) => [
    { path: listPath(sha), ...file, content },
    { path: proofPath(sha), ...file, sha: proofSha },
  ]);
  const base = parent && api(`repos/${repo}/git/commits/${parent}`).tree.sha;
  const { sha: treeSha } = api(`repos/${repo}/git/trees`, { tree, ...(base && { base_tree: base }) });
  const message = `List what pnpm install writes at ${names.length === 1 ? names[0].slice(0, 9) : `${names.length} commits`}`;
  const { sha } = api(`repos/${repo}/git/commits`, { message, tree: treeSha, parents: parent ? [parent] : [] });
  if (parent) api(`repos/${repo}/git/refs/heads/${branch}`, { sha, force: false }, "PATCH");
  else api(`repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha });
  console.log(`Published ${names.length} lists to ${branch} at ${sha}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { days: { type: "string", default: "14" }, limit: { type: "string", default: "40" }, commit: { type: "string", default: "" } } });
  const [command, first, second, third] = positionals;
  const [days, limit] = [Number(values.days), Number(values.limit)];
  if (command === "list") process.stdout.write(checksums(resolve(first ?? ".")));
  else if (command === "plan" && days > 0 && limit > 0) console.log(JSON.stringify(unlisted(resolve("."), { days, limit, commit: values.commit })));
  else if (command === "build" && first && [second, third].every((sha) => /^[0-9a-f]{40}$/.test(sha ?? ""))) build(resolve("."), resolve(first), second, third);
  else if (command === "gather" && first && second && third) console.log(gather(resolve(first), resolve(second), JSON.parse(third)));
  else if (command === "publish" && first && second && process.env.GITHUB_REPOSITORY) publish(resolve(first), resolve(second), process.env.GITHUB_REPOSITORY);
  else {
    process.stderr.write("Use: node scripts/install-outputs.mjs list [folder] | plan [--days n] [--limit n] [--commit c] | build <out> <commit> <newest> | gather <artifacts> <out> <commits> | publish <out> <bundle> (with GITHUB_REPOSITORY set)\n");
    process.exitCode = 2;
  }
}
