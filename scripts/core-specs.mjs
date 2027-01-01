// The files web's tests take from core (ouro-ui-core) byte for byte: its component specs, behaviour cases and comparisons.
// Each folder in FOLDERS keeps a core.json that names the core release and, for every file, its path in core and SHA-256.
// Core pin (core-pin.yml) runs this, so a spec core changes reaches web's tests through a pull request those tests gate (#7265).
//
//   node scripts/core-specs.mjs --write   network: when core's newest release changes any of these files, takes them all from
//                                         it and names it in every core.json; when it changes none, writes nothing
//
//   Exits 2 when GitHub can't be read, which is no drift, and 1 when a file isn't the one its core.json records or the release
//   no longer has it: writing nothing, and naming the file. A component spec core has and web doesn't is a warning, since a
//   test has to be written to read it.
//
// The folders whose files also ship to apps are left out, since a change there needs a release note: scripts/core-apps.mts
// takes a2ui and accessible-name, and scripts/core-actions.mjs the ouro-actions generator (#7272).
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { ReleaseUnreadable, latestRelease } from "./apple-release.mjs";
import { createSources } from "./current/current.mjs";
import { GitHubError, createGitHub } from "./current/github.mjs";
import { REPOS, coreDistAsset } from "./current/pins.mjs";

export const FOLDERS = ["hx-components", "behaviour", "same-screen", "same-tree", "turn", "ideas", "action-reports"].map((name) => `test/fixtures/${name}`);
const SPECS = "dist/hx/components/";

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const inDist = (from) => from.startsWith("dist/");
const inAsset = (from) => from.replace(/^dist\//, "");

/**
 * What core's release `tag` changes in the folders: `files`, a Map of path to bytes (empty when it changes no copied file),
 * `problems`, why nothing may be written, and `unread`, the component specs core has that web keeps no copy of. `read`
 * returns a repository file's bytes, or null; `sources` is Ouro Current's reader of core's releases.
 */
export async function takeSpecs({ tag, read, sources }) {
  const records = FOLDERS.map((folder) => ({ path: `${folder}/core.json`, core: JSON.parse(read(`${folder}/core.json`).toString("utf8")) }));
  const pins = records.flatMap(({ core }) => Object.entries(core.files).map(([path, pin]) => ({ path, ...pin })));
  const asset = coreDistAsset(tag);
  const built = await sources.assetFiles("core", tag, asset, ["dist-manifest.json", ...new Set(pins.map((pin) => pin.from).filter(inDist).map(inAsset))]);
  const manifest = built.get("dist-manifest.json");
  if (!manifest) throw new Error(`${asset} of core ${tag} has no dist-manifest.json`);
  const shipped = JSON.parse(manifest.toString("utf8")).files;
  const tree = pins.every((pin) => inDist(pin.from)) ? new Map() : await sources.tarball("core", tag);

  const problems = [];
  const files = new Map();
  const next = new Map();
  for (const { path, from, sha256: recorded } of pins) {
    const here = read(path);
    if (!here || sha256(here) !== recorded) problems.push(`${path} is not the file its core.json records. Fix: put core's file back; a change to it belongs in ${REPOS.core}.`);
    const bytes = inDist(from) ? built.get(inAsset(from)) : tree.get(from);
    if (!bytes) {
      problems.push(`core ${tag} no longer has ${from}, which ${path} copies. Fix: remove the copy, its line in core.json and what reads it.`);
      continue;
    }
    if (inDist(from) && sha256(bytes) !== shipped[from]) problems.push(`${from} in ${asset} is not the file its dist-manifest.json lists.`);
    next.set(path, sha256(bytes));
    if (!here?.equals(bytes)) files.set(path, bytes);
  }
  const copied = new Set(pins.map((pin) => pin.from));
  const unread = Object.keys(shipped).filter((from) => from.startsWith(SPECS) && posix.basename(from).endsWith(".spec.json") && !copied.has(from)).sort();
  if (problems.length) return { files: new Map(), problems, unread };
  if (files.size) {
    for (const { path, core } of records) {
      const moved = { ...core, coreTag: tag, files: Object.fromEntries(Object.entries(core.files).map(([file, pin]) => [file, { ...pin, sha256: next.get(file) }])) };
      files.set(path, Buffer.from(`${JSON.stringify(moved, null, 2)}\n`));
    }
  }
  return { files, problems, unread };
}

/**
 * Runs one of Core pin's takers: reads core's newest release, hands `take` its tag, a reader of the repository's files and
 * Ouro Current's reader of core's releases, and writes what it returns. The exit code: 0, 1 with every problem named and
 * nothing written, or 2 when GitHub can't be read.
 */
export async function runTaker(take, { root = join(dirname(fileURLToPath(import.meta.url)), ".."), token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN } = {}) {
  const read = (path) => {
    try {
      return readFileSync(join(root, path));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
  };
  try {
    const github = createGitHub({ token });
    const tag = `v${(await latestRelease({ token, repository: REPOS.core })).version}`;
    const { files, problems, warnings = [] } = await take({ tag, read, sources: createSources(github), github });
    for (const warning of warnings) console.log(`::warning::${warning}`);
    for (const problem of problems) console.log(`::error::${problem}`);
    if (problems.length) return 1;
    for (const [path, bytes] of files) {
      if (bytes) writeFileSync(join(root, path), bytes);
      else rmSync(join(root, path));
    }
    console.log(files.size ? `Took core ${tag}: ${[...files.keys()].join(", ")}.` : `Core ${tag} changes none of these files.`);
    return 0;
  } catch (error) {
    if (!(error instanceof ReleaseUnreadable || error instanceof GitHubError)) throw error;
    console.log(`::warning::${error.message}`);
    return 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--write") {
    process.exitCode = await runTaker(async (from) => {
      const { unread, ...taken } = await takeSpecs(from);
      return { ...taken, warnings: unread.map((path) => `Core ${from.tag} has ${path}, which none of web's tests reads. Copy it into ${FOLDERS[0]}, record it in core.json and render its cases in test/hx-components.test.tsx.`) };
    });
  } else {
    console.error("usage: node scripts/core-specs.mjs --write");
    process.exitCode = 1;
  }
}
