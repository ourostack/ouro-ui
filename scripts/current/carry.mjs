// What Ouro Current does with the commits other people pushed to an update that can no longer merge (#7525): each one
// whose change still applies goes on top of the current update, and the rest are linked from the pull request.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asBytes } from "./pins.mjs";

/** What the update's commit message says before the commits it carries or links, so the next update finds them too. */
const KEPT = "Commits others pushed to this pull request:";

export const keptLine = (shas) => (shas.length ? `\n\n${KEPT} ${shas.join(", ")}.` : "");

export function keptIn(message) {
  const line = String(message ?? "").split("\n").find((item) => item.startsWith(KEPT));
  return line?.match(/\b[0-9a-f]{40}\b/g) ?? [];
}

const isFile = (entry) => Boolean(entry) && entry.type === "blob" && entry.mode.startsWith("100");

/** Git's own three-way merge of one file, or null when it conflicts or is not text. */
function mergeText(now, before, after) {
  const dir = mkdtempSync(join(tmpdir(), "ouro-current-carry-"));
  try {
    const paths = [now, before, after].map((bytes, index) => {
      const path = join(dir, String(index));
      writeFileSync(path, bytes);
      return path;
    });
    return execFileSync("git", ["merge-file", "-p", "--quiet", ...paths], { maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch (error) {
    // merge-file exits with the number of conflicts, or 255 for a file it cannot merge.
    if (error.status) return null;
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Applies each commit's change to the update: `files` on top of the default branch's tree. A commit applies whole or not
 * at all, and one whose change is already there is dropped.
 *
 * @returns the commits to remember, the tree entries to write (null deletes), and a note for each commit
 */
export async function carryCommits(gh, repo, shas, { base, treeSha, files, inWorkflows }) {
  const kept = [];
  const entries = new Map();
  const notes = [];
  if (!shas.length) return { kept, entries, notes };
  const treeOf = async (sha) => {
    const { tree, truncated } = await gh.get(`repos/${repo}/git/trees/${sha}?recursive=1`);
    return truncated ? null : new Map(tree.filter((entry) => entry.type !== "tree").map(({ path, mode = "100644", type, sha: blob }) => [path, { mode, type, sha: blob }]));
  };
  const bytes = async (entry) => Buffer.from((await gh.get(`repos/${repo}/git/blobs/${entry.sha}`)).content, "base64");
  const upload = async (content, mode) => ({ mode, type: "blob", sha: (await gh.post(`repos/${repo}/git/blobs`, { content: asBytes(content).toString("base64"), encoding: "base64" })).sha });
  const main = await treeOf(treeSha);
  const current = async (path) => {
    if (entries.has(path)) return entries.get(path);
    const there = main.get(path) ?? null;
    if (!(path in files)) return there;
    return files[path] === null ? null : upload(files[path], there?.mode ?? "100644");
  };
  /** The entries one commit changes on top of the update, or why it cannot be carried. */
  const apply = async (commit) => {
    const [before, after] = [await treeOf((await gh.get(`repos/${repo}/git/commits/${commit.parents[0].sha}`)).tree.sha), await treeOf(commit.tree.sha)];
    if (!main || !before || !after) return { reason: "the repository is too large to compare" };
    const next = new Map();
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const [old, new_] = [before.get(path) ?? null, after.get(path) ?? null];
      if (old?.sha === new_?.sha && old?.mode === new_?.mode) continue;
      if (inWorkflows(path)) return { reason: "it changes a workflow, which Ouro Current may not write" };
      const now = await current(path);
      if (now?.sha === new_?.sha && now?.mode === new_?.mode) continue;
      if (now?.sha === old?.sha) {
        next.set(path, new_);
        continue;
      }
      const merged = isFile(now) && isFile(old) && isFile(new_) ? mergeText(await bytes(now), await bytes(old), await bytes(new_)) : null;
      if (!merged) return { reason: "it no longer applies on top of this update" };
      next.set(path, await upload(merged, new_.mode));
    }
    return { next };
  };
  for (const sha of new Set(shas)) {
    let commit;
    try {
      commit = await gh.get(`repos/${repo}/git/commits/${sha}`);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    const { next, reason } = commit ? await apply(commit) : { reason: "GitHub no longer has it" };
    if (next?.size === 0) continue;
    kept.push(sha);
    for (const [path, entry] of next ?? []) entries.set(path, entry);
    const subject = String(commit?.message ?? "").split("\n")[0].replaceAll("`", "'").trim();
    const link = `[\`${sha.slice(0, 7)}\`](https://github.com/${repo}/commit/${sha})${subject ? ` (\`${subject}\`)` : ""}`;
    notes.push(next
      ? `Carries over ${link}, which someone else pushed to this pull request before it stopped merging into \`${base}\`.`
      : `Leaves out ${link}, which someone else pushed to this pull request before it stopped merging into \`${base}\`, because ${reason}.`);
  }
  return { kept, entries, notes };
}
