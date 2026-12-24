import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkLockAge } from "./lockfile-age.mjs";

const read = (file) => readFileSync(join(import.meta.dirname, "..", file), "utf8");

/** Every host the lockfile names, and the packages that name a tarball of their own, which pnpm would fetch from there whatever the registry. */
function lockfileHosts(lockfile) {
  const hosts = new Set([...lockfile.matchAll(/\b[a-z][a-z+.-]*:\/\/([^/\s,'"}]+)/gi)].map((match) => match[1].toLowerCase()));
  const tarballs = [...lockfile.matchAll(/^ {2}'?([^\s'][^']*?)'?:\n {4}resolution: \{[^}]*\btarball: ([^,}\s]+)/gm)].map((match) => `${match[1]} (${match[2]})`);
  return { hosts: [...hosts].sort(), tarballs };
}

test("pnpm-lock.yaml installs every package from registry.npmjs.org and names no other registry or tarball host", () => {
  const { hosts, tarballs } = lockfileHosts(read("pnpm-lock.yaml"));
  const fix = "Fix: delete each `tarball:` field and run `pnpm install --lockfile-only --registry=https://registry.npmjs.org/`, keeping every version.";
  assert.deepEqual(hosts.filter((host) => host !== "registry.npmjs.org"), [], `pnpm-lock.yaml names another registry host. ${fix}`);
  assert.deepEqual(tarballs.filter((tarball) => !tarball.includes("https://registry.npmjs.org/")), [], `pnpm-lock.yaml pins packages to a tarball off registry.npmjs.org. ${fix}`);
  assert.match(read(".npmrc"), /^registry=https:\/\/registry\.npmjs\.org\/$/m, ".npmrc must set registry=https://registry.npmjs.org/");
});

test("lockfileHosts finds a corporate feed's tarball and host, and passes a lockfile that names none", () => {
  const feed = "https://ms-feed-25.pkgs.visualstudio.com/1es-public/_packaging/npm-public/npm/registry/@adobe/css-tools/-/css-tools-4.5.0.tgz";
  const leaked = `packages:\n\n  '@adobe/css-tools@4.5.0':\n    resolution: {integrity: sha1-tbcaJaTRavokglkt36YvzMYLx9E=, tarball: ${feed}}\n`;
  assert.deepEqual(lockfileHosts(leaked), { hosts: ["ms-feed-25.pkgs.visualstudio.com"], tarballs: [`@adobe/css-tools@4.5.0 (${feed})`] });
  assert.deepEqual(lockfileHosts("packages:\n\n  '@adobe/css-tools@4.5.0':\n    resolution: {integrity: sha512-abc==}\n"), { hosts: [], tarballs: [] });
});

const week = "minimumReleaseAge: 10080\n";
const now = Date.parse("2026-12-24T12:00:00Z");
const before = "packages:\n  kept@1.0.0: {}\n";

test("lock age checks new transitive versions even in a frozen lock and accepts the exact seven-day boundary", async () => {
  const after = `${before}  '@scope/lib@1.0.0': {}\n  '@scope/lib@1.0.1-beta.1': {}\n`;
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    return globalThis.Response.json({ time: { "1.0.0": "2026-12-17T12:00:00Z", "1.0.1-beta.1": "2026-12-17T12:00:00.001Z" } });
  };
  await assert.rejects(checkLockAge({ before, after, workspace: week, now, fetch }), /@scope\/lib@1\.0\.1-beta\.1.*2026-12-24T12:00:00\.001Z/);
  assert.deepEqual(urls, ["https://registry.npmjs.org/@scope%2flib"]);
  await checkLockAge({ before, after, workspace: week, now: now + 1, fetch });
});

test("lock age exempts only an exact locked version with a security reference", async () => {
  const after = `${before}  'lib@1.0.0': {}\n  lib@1.0.1: {}\n`;
  const policy = (exception) => `${week}minimumReleaseAgeExclude:\n  - ${exception}\n`;
  const link = " # https://github.com/ourostack/ouro-ui/pull/7070";
  const fetch = async () => globalThis.Response.json({ time: { "1.0.0": "2026-12-24T00:00:00Z", "1.0.1": "2026-12-24T01:00:00Z" } });
  await assert.rejects(checkLockAge({ before, after, workspace: policy(`lib@1.0.0${link}`), now, fetch }), /lib@1\.0\.1/);
  for (const entry of ["lib", "'*'", "lib@^1.0.0", "lib@1.0.0 || 1.0.1", "lib@9.0.0"]) {
    await assert.rejects(checkLockAge({ before: after, after, workspace: policy(entry + link), now, fetch }), /minimumReleaseAgeExclude/);
  }
  await assert.rejects(checkLockAge({ before: after, after, workspace: policy("lib@1.0.0"), now, fetch }), /advisory or pull request/);
  await checkLockAge({ before, after: `${before}  lib@1.0.0: {}\n`, workspace: policy(`lib@1.0.0${link}`), now, fetch: assert.fail });
});

test("lock age makes no request for unchanged packages and fails closed on missing evidence or a weaker policy", async () => {
  await checkLockAge({ before, after: before, workspace: week, now, fetch: assert.fail });
  await assert.rejects(checkLockAge({ before, after: before, workspace: "minimumReleaseAge: 1440", now }), /10080/);
  await assert.rejects(checkLockAge({ before: "{}", after: before, workspace: week, now }), /packages/);
  const after = `${before}  lib@1.0.0: {}\n`;
  for (const response of [new globalThis.Response("", { status: 404 }), globalThis.Response.json({ time: {} }), globalThis.Response.json({ time: { "1.0.0": "bad" } })]) {
    await assert.rejects(checkLockAge({ before, after, workspace: week, now, fetch: async () => response }), /lib@1\.0\.0/);
  }
});
