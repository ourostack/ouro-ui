// The release note for a file web takes from core (ouro-ui-core), as one change fragment line: core's own titles for what changed,
// each a link to its pull request. scripts/core-apps.mts and scripts/core-actions.mjs write it.
//
// A title is written as a claim, sourced to core's pull request and checked by the test that proves the copy is core's, because
// most of core's titles state a number, a version or a rule, which the claims lint refuses without a source.
import { REPOS } from "./current/pins.mjs";

/** Core's release commits, which change only the version stamped in a file: "Release v1.17.6 (#271)", "Prepare core v1.14.6 release". */
const RELEASE = /^(?:Release v?\d|Prepare core v|\d+\.\d+\.\d+\b)/;

/** Core's commits between two of its releases that changed any of `paths`, newest first. `github` is Ouro Current's client. */
async function commitsBetween(github, paths, before, after) {
  const at = (path, tag) => github.get(`repos/${REPOS.core}/commits?path=${encodeURIComponent(path)}&sha=${encodeURIComponent(tag)}&per_page=100`);
  const found = new Map();
  for (const path of paths) {
    const old = new Set((await at(path, before)).map((commit) => commit.sha));
    for (const { sha, commit } of await at(path, after)) if (!old.has(sha)) found.set(sha, { sha, title: commit.message.split("\n")[0], date: commit.committer.date });
  }
  return [...found.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** One `- Changed:` line: `name` as a reader knows it, the copy's `path`, the `test` that proves it is core's, and core's sources. */
export async function coreNote({ github, name, path, test, sources, before, after }) {
  const commits = (await commitsBetween(github, sources, before, after)).filter(({ title }) => !RELEASE.test(title));
  const links = commits.map(({ sha, title }) => {
    const [, words, number] = /^(.*?)(?: \(#(\d+)\))?$/.exec(title);
    return `[${words.replace(/[[\]\\]/g, "\\$&")}](https://github.com/${REPOS.core}/${number ? `pull/${number}` : `commit/${sha}`} "verify:testExists(${test})")`;
  });
  return `- Changed: ${name} is [core's newer version](${path} "verify:testExists(${test})").${links.length ? ` In core: ${links.join("; ")}.` : ""}\n`;
}
