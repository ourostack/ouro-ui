// What Ouro Current does with work other people pushed to an update that can no longer merge (#7525): it is merged into
// the current update file by file, as git would, and the update's commit keeps their last commit as its second parent.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asBytes } from "./pins.mjs";

const MODE = "100644";
const blobSha = (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const written = (bytes, mode = MODE) => ({ mode, type: "blob", sha: blobSha(bytes), bytes });
const same = (a, b) => a?.sha === b?.sha && a?.mode === b?.mode;
const isFile = (entry) => Boolean(entry) && entry.type === "blob" && entry.mode.startsWith("100");

/** Git's own three-way merge of one file, or null when it conflicts or is not text. */
function mergeText(ours, base, theirs) {
  const dir = mkdtempSync(join(tmpdir(), "ouro-current-carry-"));
  try {
    const paths = [ours, base, theirs].map((bytes, index) => {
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
 * Merges other people's work into the update: `files` on top of the default branch's tree at `head`. Each tip, oldest
 * first, is a commit they left the branch at, with the commit of Ouro Current's it was built on (`own`), if any. Their
 * work is what the tip holds beyond that commit and the default branch, so a conflict settled inside a merge counts, and
 * what the default branch brought in does not. Where the two changed the same lines the update's own version stays.
 *
 * @returns the tree entries to write (null deletes) and the notes for the pull request, or null when a tree is too large to read
 */
export async function carryWork(gh, repo, tips, { base, head, treeSha, files, inWorkflows }) {
  const entries = new Map();
  const notes = [];
  if (!tips.length) return { entries, notes };
  const treeOf = async (sha) => {
    const { tree, truncated } = await gh.get(`repos/${repo}/git/trees/${sha}?recursive=1`);
    return truncated ? null : new Map(tree.filter((entry) => entry.type !== "tree").map(({ path, mode = MODE, type, sha: blob }) => [path, { mode, type, sha: blob }]));
  };
  const bytesOf = async (entry) => entry.bytes ?? Buffer.from((await gh.get(`repos/${repo}/git/blobs/${entry.sha}`)).content, "base64");
  /** One file merged three ways, or undefined when it conflicts. */
  const merge = async (ours, before, theirs) => {
    if (same(theirs, before) || same(theirs, ours)) return ours;
    if (same(ours, before)) return theirs;
    if (![ours, before, theirs].every(isFile)) return undefined;
    const merged = mergeText(await bytesOf(ours), await bytesOf(before), await bytesOf(theirs));
    return merged ? written(merged, theirs.mode === before.mode ? ours.mode : theirs.mode) : undefined;
  };
  const main = await treeOf(treeSha);
  if (!main) return null;
  const update = (path) => {
    if (entries.has(path)) return entries.get(path);
    if (!(path in files)) return main.get(path) ?? null;
    return files[path] === null ? null : written(asBytes(files[path]));
  };
  const left = new Map();
  for (const { tip, own } of tips) {
    const { merge_base_commit: fork } = await gh.get(`repos/${repo}/compare/${head}...${tip}`);
    const theirs = await treeOf(tip);
    const forked = await treeOf(fork.sha);
    const ownBefore = own ? await treeOf(own.parent) : new Map();
    const ownAfter = own ? await treeOf(own.sha) : new Map();
    if (!theirs || !forked || !ownBefore || !ownAfter) return null;
    for (const path of new Set([...theirs.keys(), ...forked.keys(), ...ownAfter.keys()])) {
      const at = (tree) => tree.get(path) ?? null;
      // The file as it would be with nobody else's work: the default branch's, with Ouro Current's own change.
      const before = own ? await merge(at(forked), at(ownBefore), at(ownAfter)) : at(forked);
      if (before !== undefined && same(at(theirs), before)) continue;
      const now = update(path);
      if (same(at(theirs), now)) {
        left.delete(path);
        continue;
      }
      const merged = before === undefined || inWorkflows(path) ? undefined : await merge(now, before, at(theirs));
      if (merged === undefined) {
        left.set(path, tip);
        continue;
      }
      left.delete(path);
      if (!same(merged, now)) entries.set(path, merged);
    }
  }
  const link = (sha) => `[\`${sha.slice(0, 7)}\`](https://github.com/${repo}/commit/${sha})`;
  const last = tips.at(-1).tip;
  if (entries.size) notes.push(`Carries over what someone else pushed to this pull request before it stopped merging into \`${base}\`, up to ${link(last)}.`);
  for (const tip of new Set(left.values())) {
    const paths = [...left].filter(([, sha]) => sha === tip).map(([path]) => path).sort();
    const name = (list) => list.map((path) => `\`${path}\``).join(", ");
    const [flows, rest] = [paths.filter(inWorkflows), paths.filter((path) => !inWorkflows(path))];
    if (rest.length) notes.push(`Keeps this update's own ${name(rest)}, because the change someone else made there, in ${link(tip)}, no longer applies. That commit stays in this branch's history.`);
    if (flows.length) notes.push(`Leaves out the change someone else made to ${name(flows)}, in ${link(tip)}, because Ouro Current may not write workflows. That commit stays in this branch's history.`);
  }
  return { entries, notes };
}
