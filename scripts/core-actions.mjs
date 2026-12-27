// The ouro-actions generator web vendors from core (ouro-ui-core) in scripts/ouro-actions, with its claims and the release's
// dist-manifest.json. The registry's own agent door is generated with it, and an app without a core release downloads it from
// here (docs/guides/ax-standalone.md). Core pin (core-pin.yml) runs this, so web keeps up with core's releases (#7272).
//
//   node scripts/core-actions.mjs --write   network: when core's newest release changes the generator or its claims, takes both
//                                           and its release note, and writes every projection
//                                           again; when it changes neither, writes nothing
//
//   A generator that differs only in its version is no change, or every core release would open a pull request. Exits as
//   scripts/core-specs.mjs does: 2 when GitHub can't be read, 1 when a copy was edited here or core dropped a file.
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { coreNote } from "./core-note.mjs";
import { runTaker, sha256 } from "./core-specs.mjs";
import { REPOS, coreDistAsset } from "./current/pins.mjs";

const HOME = "scripts/ouro-actions";
const MANIFEST = `${HOME}/dist-manifest.json`;
const COPIES = { [`${HOME}/ouro-actions.mts`]: "dist/actions/ouro-actions.mts", [`${HOME}/actions.claims.json`]: "dist/ax/actions.claims.json" };

/** Every folder of projections the vendored generator writes, as the arguments that write it. */
export const PROJECTIONS = [
  ["actions/registry.actions.mts", "actions/generated"],
  ["test/ax-standalone-fixture/tasks.actions.mts", "test/ax-standalone-fixture/generated", "--targets", "web,mcp,actions"],
  ["test/incumbent-fixture/billing.actions.mts", "test/incumbent-fixture/src/generated", "--targets", "web,mcp,webmcp,actions"],
];

const unstamped = (bytes) => String(bytes).replace(/(ACTIONS_VERSION = ")[\d.]+(?=")/, "$1");

/** What core's release changes here: `files`, a Map of path to bytes, and `problems`, why nothing may be written. */
export async function takeActions({ tag, read, sources, github }) {
  const { coreTag: before, files: recorded } = JSON.parse(String(read(MANIFEST)));
  const asset = coreDistAsset(tag);
  const inAsset = (from) => from.replace(/^dist\//, "");
  const built = await sources.assetFiles("core", tag, asset, ["dist-manifest.json", ...Object.values(COPIES).map(inAsset)]);
  const manifest = built.get("dist-manifest.json");
  if (!manifest) throw new Error(`${asset} of core ${tag} has no dist-manifest.json`);
  const shipped = JSON.parse(String(manifest)).files;
  const problems = [];
  const files = new Map();
  let changed = false;
  for (const [path, from] of Object.entries(COPIES)) {
    const here = read(path);
    if (!here || sha256(here) !== recorded[from]) problems.push(`${path} is not the file ${MANIFEST} records. Fix: put core's file back; a change to it belongs in ${REPOS.core}.`);
    const bytes = built.get(inAsset(from));
    if (!bytes) {
      problems.push(`core ${tag} no longer has ${from}, which ${path} copies. Fix: take what replaced it, or remove the copy and what reads it.`);
      continue;
    }
    if (sha256(bytes) !== shipped[from]) problems.push(`${from} in ${asset} is not the file its dist-manifest.json lists.`);
    files.set(path, bytes);
    changed ||= unstamped(here) !== unstamped(bytes);
  }
  if (problems.length || !changed) return { files: new Map(), problems };
  files.set(MANIFEST, manifest);
  const note = await coreNote({
    github,
    name: "the ouro-actions generator [apps can download](docs/guides/ax-standalone.md)",
    path: `${HOME}/ouro-actions.mts`,
    test: "scripts/ouro-actions.test.mjs::the vendored generator and claim set are the release's, by hash",
    sources: ["src/actions.mts"],
    before,
    after: tag,
  });
  return { files: files.set(`changes/core-actions-${tag}.md`, Buffer.from(note)), problems };
}

/** Writes every projection with the vendored generator, which gets none of the job's tokens. Throws when it refuses one. */
export function project(root) {
  for (const args of PROJECTIONS) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [`${HOME}/ouro-actions.mts`, "generate", ...args], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH } });
    if (status !== 0) throw new Error(`The generator could not write ${args[1]}: ${stdout}${stderr}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--write") {
    let took = false;
    process.exitCode = await runTaker(async (from) => {
      const taken = await takeActions(from);
      took = taken.files.size > 0;
      return taken;
    });
    if (took) project(join(dirname(fileURLToPath(import.meta.url)), ".."));
  } else {
    console.error("usage: node scripts/core-actions.mjs --write");
    process.exitCode = 1;
  }
}
