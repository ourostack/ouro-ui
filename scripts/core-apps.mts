// The files apps install that are core's (ouro-ui-core): its A2UI module, joined into registry/ouro/lib/ouro/a2ui-core.ts by
// scripts/core-bundle.mts, and its accessible-name rule, which Ouro check ships. Their cases, which web's tests run, come with
// them. Core pin (core-pin.yml) runs this, so a change in core reaches apps through a pull request those tests gate (#7272).
//
//   node scripts/core-apps.mts --write   network: when core's newest release changes any of these files, takes them all from it,
//                                        names it in both core.json files and, when a file apps install changed, adds the
//                                        release note: core's own titles for the changes. When it changes none, writes nothing
//
//   A file that differs only in the core version stamped in it is no change, or every core release would open a pull request.
//   Exits as scripts/core-specs.mjs does: 2 when GitHub can't be read, 1 when a copy was edited here or core dropped a file.
import { Buffer } from "node:buffer";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";
import { A2UI_MODULES, build, type Core, type Pin } from "./core-bundle.mts";
import { runTaker, sha256 } from "./core-specs.mjs";
import { REPOS, coreDistAsset } from "./current/pins.mjs";

const A2UI = "test/fixtures/a2ui/core.json";
const NAMES = "test/fixtures/accessible-name/core.json";
/** Core's source of each file apps install, for the titles of what changed in it. */
const SOURCES: Record<string, string[]> = {
  "registry/ouro/lib/ouro/a2ui-core.ts": A2UI_MODULES,
  "registry/ouro/check/ouro-accessible-name.mts": ["src/accessible-name.mts"],
};
/** What a release note calls each, and the test that proves the copy is core's. */
const NOTES: Record<string, { name: string; test: string }> = {
  "registry/ouro/lib/ouro/a2ui-core.ts": { name: "`a2ui-core`", test: "test/a2ui.test.ts::A2UI files vendored from core > are byte for byte the files core.json pins, and every case core pinned is here" },
  "registry/ouro/check/ouro-accessible-name.mts": { name: "Ouro check's `accessible-name` rule", test: "scripts/check/check-accessible-name.test.mts::accessible-name vendored from core > matches core.json's SHA-256 pins byte for byte and passes every core conformance case" },
};

type Commit = { sha: string; commit: { message: string } };
type From = {
  tag: string;
  read: (path: string) => Buffer | null;
  sources: { tarball: (follows: string, tag: string) => Promise<Map<string, Buffer>>; assetFiles: (follows: string, tag: string, asset: string, paths: string[]) => Promise<Map<string, Buffer>> };
  github: { get: (path: string) => Promise<Commit[]> };
};

const unstamped = (text: string) => text.replace(/^(\/\/ Vendored from \S+ )v[\d.]+(?=:)/m, "$1").replace(/("generator": "ouro-a2ui )[\d.]+(?=")/g, "$1");
const isCase = (from: string) => /\/(?:cases|updates)\/[^/]+\.json$/.test(from);

/** The titles of core's commits between two releases that changed any of `paths`, newest first, less those at the older one. */
async function titles(github: From["github"], paths: string[], before: string, after: string): Promise<string[]> {
  const at = async (path: string, tag: string) => github.get(`repos/${REPOS.core}/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(tag)}&per_page=100`);
  const found = new Map<string, string>();
  for (const path of paths) {
    const old = new Set((await at(path, before)).map((commit) => commit.sha));
    for (const commit of await at(path, after)) if (!old.has(commit.sha)) found.set(commit.sha, commit.commit.message.split("\n")[0]!);
  }
  return [...found.values()];
}

/** What core's release changes here: `files`, a Map of path to bytes, or null for a case core dropped, and `problems`, why nothing may be written. */
export async function takeApps({ tag, read, sources, github }: From): Promise<{ files: Map<string, Buffer | null>; problems: string[] }> {
  const a2ui = JSON.parse(String(read(A2UI))) as Core;
  const names = JSON.parse(String(read(NAMES))) as Core;
  const problems: string[] = [];
  for (const [path, pin] of [...Object.entries(a2ui.files), ...Object.entries(names.files)]) {
    const here = read(path);
    if (!here || sha256(here) !== pin.sha256) problems.push(`${path} is not the file its core.json records. Fix: put core's file back; a change to it belongs in ${REPOS.core}.`);
  }

  const tree = await sources.tarball("core", tag);
  const asset = coreDistAsset(tag);
  const inAsset = (from: string) => from.replace(/^dist\//, "");
  const built = await sources.assetFiles("core", tag, asset, ["dist-manifest.json", ...Object.values(names.files).map((pin) => inAsset(pin.from))]);
  if (!built.has("dist-manifest.json")) throw new Error(`${asset} of core ${tag} has no dist-manifest.json`);
  const shipped = JSON.parse(String(built.get("dist-manifest.json"))).files as Record<string, string>;

  // Web's tests run every case in core's case folders, so a case core adds or drops comes and goes with the release.
  const pinned: Record<string, Pin> = {};
  const folders = new Map<string, string>();
  for (const [path, pin] of Object.entries(a2ui.files)) {
    if (isCase(pin.from)) folders.set(posix.dirname(pin.from), posix.dirname(path));
    if (!isCase(pin.from) || tree.has(pin.from)) pinned[path] = pin;
  }
  for (const from of [...tree.keys()].filter(isCase).sort()) {
    const folder = folders.get(posix.dirname(from));
    if (folder) pinned[`${folder}/${posix.basename(from)}`] ??= { from, sha256: "" };
  }

  const gone = new Set<string>();
  const need = (bytes: Buffer | undefined, from: string) => {
    if (!bytes && !gone.has(from)) problems.push(`core ${tag} no longer has ${from}, which web copies. Fix: take what replaced it, or remove the copy, its line in core.json and what reads it.`);
    if (!bytes) gone.add(from);
    return bytes ?? Buffer.from("");
  };
  for (const from of [...A2UI_MODULES, ...Object.values(pinned).map((pin) => pin.from)]) need(tree.get(from), from);
  const next = new Map<string, { text: string; record: string }>();
  for (const { from } of Object.values(names.files)) {
    const bytes = need(built.get(inAsset(from)), from);
    if (!gone.has(from) && sha256(bytes) !== shipped[from]) problems.push(`${from} in ${asset} is not the file its dist-manifest.json lists.`);
  }
  if (problems.length) return { files: new Map(), problems };

  const bundle = await build({ ...a2ui, files: pinned }, tag, async (from) => String(tree.get(from)));
  for (const [path, text] of Object.entries(bundle.files)) next.set(path, { text, record: A2UI });
  for (const [path, { from }] of Object.entries(names.files)) next.set(path, { text: String(built.get(inAsset(from))), record: NAMES });

  const dropped = Object.keys(a2ui.files).filter((path) => !pinned[path]);
  const changed = [...next].filter(([path, { text }]) => unstamped(String(read(path) ?? "")) !== unstamped(text)).map(([path]) => path);
  if (changed.length === 0 && dropped.length === 0) return { files: new Map(), problems };

  const files = new Map<string, Buffer | null>(dropped.map((path) => [path, null]));
  for (const [path, { text }] of next) if (String(read(path) ?? "") !== text) files.set(path, Buffer.from(text));
  const record = (core: Core, pins: Record<string, Pin>) => Buffer.from(`${JSON.stringify({ ...core, coreTag: tag, files: pins }, null, 2)}\n`);
  files.set(A2UI, record(a2ui, bundle.pins));
  files.set(NAMES, record(names, Object.fromEntries(Object.entries(names.files).map(([path, pin]) => [path, { ...pin, sha256: sha256(next.get(path)!.text) }]))));

  const lines: string[] = [];
  for (const path of changed.filter((file) => NOTES[file])) {
    const { name, test } = NOTES[path]!;
    const before = (next.get(path)!.record === A2UI ? a2ui : names).coreTag;
    const what = (await titles(github, SOURCES[path]!, before, tag)).map((title) => title.replace(/ \(#(\d+)\)$/, ` ([core #$1](https://github.com/${REPOS.core}/pull/$1))`));
    lines.push(`- Changed: ${name} is [core's newer version](${path} "verify:testExists(${test})")${what.length ? `. In core: ${what.join("; ")}` : ""}.`);
  }
  if (lines.length) files.set(`changes/core-apps-${tag}.md`, Buffer.from(`${lines.join("\n")}\n`));
  return { files, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--write") process.exitCode = await runTaker(takeApps);
  else {
    console.error("usage: node scripts/core-apps.mts --write");
    process.exitCode = 1;
  }
}
