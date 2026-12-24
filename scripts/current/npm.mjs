import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { promisify } from "node:util";
import { isAfter } from "./rules.mjs";

const run = promisify(execFile);
const locks = { "pnpm-lock.yaml": "pnpm", "package-lock.json": "npm", "yarn.lock": "yarn", "bun.lock": "bun", "bun.lockb": "bun" };
const groups = ["dependencies", "devDependencies", "optionalDependencies"];
const range = /^([~^]?)(\d+\.\d+\.\d+)$/;

// Current runs without node_modules. Read only the direct resolutions in pnpm's root importer,
// never a matching package in another importer or a transitive copy under packages.
function resolutions(lock, text) {
  const versions = new Map();
  if (lock === "package-lock.json") {
    let packages;
    try {
      ({ packages } = JSON.parse(text));
    } catch (error) {
      if (error instanceof SyntaxError) return null;
      throw error;
    }
    if (!packages) return null;
    for (const [path, entry] of Object.entries(packages)) {
      if (path.startsWith("node_modules/")) versions.set(path.slice("node_modules/".length), entry.version);
    }
  } else if (lock === "pnpm-lock.yaml") {
    const importers = text.split(/^importers:\r?$/m)[1]?.split(/^\S/m)[0];
    if (!importers || !/^ {2}\.:\r?$/m.test(importers) || /^ {2}(?!\.:\r?$)\S/m.test(importers)) return null;
    for (const match of importers.matchAll(/^ {6}['"]?([^'"\s:]+)['"]?:\r?\n {8}specifier: .*\r?\n {8}version: ['"]?(\d+\.\d+\.\d+)(?=['"(\s]|$)/gm)) {
      versions.set(match[1], match[2]);
    }
  } else return null;
  return versions;
}

// The registry publishes stable caret ranges. Keep an app's newer resolution, including an
// exact pin, rather than replacing it with the release's lower bound.
function satisfies(version, wanted, floorOnly) {
  if (!version || !/^\d+\.\d+\.\d+$/.test(version) || isAfter(wanted, version)) return false;
  if (floorOnly) return true;
  const [major, minor] = wanted.split(".");
  if (major !== "0") return version.startsWith(`${major}.`);
  return minor !== "0" ? version.startsWith(`0.${minor}.`) : version === wanted;
}

// Never regenerate a lock as a different project. The app's build approval list does not
// affect a lock-only install, but workspace catalogs, patches and resolution settings do.
function customResolution(consumer, dir) {
  const workspace = consumer.get(`${dir}pnpm-workspace.yaml`)?.toString("utf8") ?? "";
  const npmrc = consumer.get(`${dir}.npmrc`)?.toString("utf8") ?? "";
  return /^(?!allowBuilds:)[^\s#]/m.test(workspace) || /^\s*(?:auto-install-peers|legacy-peer-deps|resolution-mode|exclude-links-from-lockfile)\s*=/m.test(npmrc) || consumer.has(`${dir}.pnpmfile.cjs`);
}

async function resolveLock(lock, pkg, text, consumer, dir, exec = run) {
  const cwd = await mkdtemp(join(tmpdir(), "ouro-current-lock-"));
  try {
    // No consumer hooks, npmrc, app credentials or source tree go to the package manager.
    const env = { PATH: process.env.PATH, HOME: cwd, CI: "true", npm_config_ignore_scripts: "true", npm_config_audit: "false" };
    let args = ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"];
    if (lock === "pnpm-lock.yaml") {
      const version = /^pnpm@(\d+\.\d+\.\d+)(?:\+sha\d+\.[a-f0-9]+)?$/.exec(pkg.packageManager)?.[1];
      if (pkg.packageManager && !version) return null;
      args = ["exec", "--yes", "--ignore-scripts", `--package=pnpm@${version ?? "10"}`, "--", "pnpm", "install", "--lockfile-only", "--ignore-scripts", "--ignore-pnpmfile", "--no-frozen-lockfile"];
      for (const path of Object.values(pkg.pnpm?.patchedDependencies ?? {})) {
        if (!/^patches\/[\w@.+/-]+\.patch$/.test(path) || posix.normalize(path) !== path || !consumer.has(dir + path)) return null;
        await mkdir(dirname(join(cwd, path)), { recursive: true });
        await writeFile(join(cwd, path), consumer.get(dir + path));
      }
    }
    await writeFile(join(cwd, "package.json"), JSON.stringify(pkg));
    await writeFile(join(cwd, lock), text);
    await exec("npm", args, { cwd, env, timeout: 90_000 });
    const updated = await readFile(join(cwd, lock), "utf8");
    if (lock === "pnpm-lock.yaml" && text.split(/^importers:/m)[0] !== updated.split(/^importers:/m)[0]) return null;
    return updated;
  } catch (error) {
    // Don't copy package-manager output or private registry details to a pull request.
    if (error.code || error.killed) return null;
    throw error;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

/** Move a web install's npm requirements and lock together, or leave a precise repair in the PR. */
export async function updatePackages(registry, wanted, dir, consumer, files, notes, exec) {
  const requests = new Set();
  for (const item of registry.items ?? []) {
    if (!wanted.has(item.name)) continue;
    for (const dependency of item.dependencies ?? []) requests.add(dependency);
    for (const [name, minimum] of Object.entries(item.meta?.requires ?? {})) requests.add(`${name}@${minimum}`);
  }
  if (!requests.size) return false;
  const path = `${dir}package.json`;
  const text = (files[path] ?? consumer.get(path))?.toString("utf8");
  const pkg = JSON.parse(text ?? "{}");
  const found = Object.keys(locks).filter((file) => consumer.has(dir + file));
  const lock = found.length === 1 ? found[0] : null;
  const rootLock = Object.keys(locks).find((file) => consumer.has(file));
  const manager = /^(pnpm|npm|yarn|bun)@/.exec(pkg.packageManager)?.[1] ?? locks[lock] ?? locks[rootLock] ?? "npm";
  const before = lock && consumer.get(dir + lock).toString("utf8");
  const versions = lock && resolutions(lock, before);
  const moves = [];
  let canWrite = Boolean(text && versions && locks[lock] === manager && !pkg.workspaces && !customResolution(consumer, dir));
  for (const request of requests) {
    const match = /^((?:@[\w.-]+\/)?[\w.-]+)@(\^|>=)(\d+\.\d+\.\d+)$/.exec(request);
    if (!match) throw new Error(`Unexpected Ouro UI registry dependency: ${request}`);
    const [, name, operator, minimum] = match;
    const floorOnly = operator === ">=";
    const group = groups.find((key) => Object.hasOwn(pkg[key] ?? {}, name)) ?? (floorOnly ? "devDependencies" : "dependencies");
    const declared = pkg[group]?.[name];
    const [, prefix = "^", base] = range.exec(declared) ?? [];
    const version = versions?.get(name);
    if (declared && satisfies(version, minimum, floorOnly)) continue;
    if ((declared && (!base || isAfter(base, minimum))) || (version && isAfter(version, minimum))) canWrite = false;
    const spec = `${prefix}${minimum}`;
    (pkg[group] ??= {})[name] = spec;
    const flag = group === "devDependencies" ? " -D" : group === "optionalDependencies" ? " -O" : "";
    moves.push({ name, minimum, floorOnly, command: `${manager} ${manager === "npm" ? "install" : "add"}${flag} ${name}@${spec}` });
  }
  if (!moves.length) return false;
  if (canWrite) {
    const next = await resolveLock(lock, pkg, before, consumer, dir, exec);
    const resolved = next && resolutions(lock, next);
    if (resolved && moves.every(({ name, minimum, floorOnly }) => satisfies(resolved.get(name), minimum, floorOnly))) {
      const indent = /^([ \t]+)"/m.exec(text)?.[1];
      files[path] = JSON.stringify(pkg, null, indent) + (text.endsWith("\n") ? "\n" : "");
      files[dir + lock] = next;
      notes.push(`Updates ${moves.map(({ name }) => `\`${name}\``).join(", ")} in \`${path}\` and \`${dir + lock}\`.`);
      return false;
    }
  }
  for (const { command } of moves) notes.push(`Ouro Current could not update the lockfile for \`${path}\`. Run \`${command}\`${dir ? ` in \`${dir}\`` : ""} and commit the package and lockfile before merging.`);
  return true;
}
