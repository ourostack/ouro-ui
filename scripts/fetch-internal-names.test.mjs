// The internal-names guard's download (#7225): one of GitHub's hosts being down does not fail the check, and no route working does.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "fetch-internal-names.sh");
const guard = `// The guard, as far as the download asks: --hash <word>.
import { createHash } from "node:crypto";
console.log(createHash("sha256").update(process.argv[3]).digest("hex"));
`;
const list = `# the list\n${"a".repeat(64)}\n`;

/** Runs the script with each host up, down, or answering 200 with `answer` in place of the file `cut`. */
function fetchGuard({ raw = "down", api = "down", git = "down", answer = "", cut = "hashes.txt" } = {}) {
  const dir = scratchDir("ouro-internal-names-");
  try {
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const calls = join(dir, "calls");
    writeFileSync(calls, "");
    writeFileSync(join(dir, "check.mjs"), guard);
    writeFileSync(join(dir, "hashes.txt"), list);
    writeFileSync(join(dir, "wrong"), answer);
    const serve = (state) => `case "$*" in *check.mjs*) file=check.mjs ;; *) file=hashes.txt ;; esac
case "${state}" in down) exit 22 ;; wrong) [ "$file" != ${cut} ] || file=wrong ;; esac`;
    const fakes = {
      curl: `${serve(raw)}\nwhile [ "$1" != -o ]; do shift; done\ncp "${dir}/$file" "$2"`,
      gh: `${serve(api)}\ncat "${dir}/$file"`,
      git: `[ "$1" != clone ] || { [ "${git}" != down ]; exit; }\n${serve(git)}\ncat "${dir}/$file"`,
      timeout: 'shift\nexec "$@"',
      sleep: ":",
    };
    for (const [name, body] of Object.entries(fakes)) {
      writeFileSync(join(bin, name), `#!/bin/bash\necho "${name} $*" >> "${calls}"\n${body}\n`);
      chmodSync(join(bin, name), 0o755);
    }
    const out = join(dir, "out");
    const { status, stdout, stderr } = spawnSync("bash", [script, out], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env["PATH"]}` } });
    const files = existsSync(out) ? ["check.mjs", "hashes.txt"].map((file) => readFileSync(join(out, file), "utf8")) : [];
    return { status, stdout, stderr, files, calls: readFileSync(calls, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the internal-names guard is read from raw.githubusercontent.com, and from GitHub's API or git when that host is down", () => {
  const first = fetchGuard({ raw: "up" });
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.doesNotMatch(first.calls, /^(gh|git|sleep) /m);
  for (const [route, up] of [["api", { api: "up" }], ["git", { git: "up" }]]) {
    const { status, stdout, stderr, files, calls } = fetchGuard(up);
    assert.equal(status, 0, stdout + stderr);
    assert.match(stdout, new RegExp(`main \\(${route}\\)\\.$`, "m"));
    assert.equal(files[1], list);
    assert.doesNotMatch(calls, /^sleep /m);
  }
});

test("the internal-names guard's download fails when no route works, after three tries with a longer wait each time", () => {
  const { status, stdout, files, calls } = fetchGuard();
  assert.equal(status, 1);
  assert.match(stdout, /^::error title=Internal names::.*nothing was checked/m);
  assert.deepEqual(files, []);
  assert.deepEqual(calls.match(/^sleep .*$/gm), ["sleep 10", "sleep 30"]);
  assert.equal(calls.match(/^curl /gm).length, 3);
});

test("an answer without the internal-names list, or with the guard cut short, counts as a failed download, because it would pass any text", () => {
  for (const [cut, answer] of [["hashes.txt", ""], ["hashes.txt", "<html>503</html>\n"], ["hashes.txt", "# only a comment\n"], ["check.mjs", ""], ["check.mjs", guard.split("\n")[0]]]) {
    const next = fetchGuard({ raw: "wrong", api: "up", answer, cut });
    assert.equal(next.status, 0, next.stdout + next.stderr);
    assert.equal(next.files[1], list);
    const none = fetchGuard({ raw: "wrong", api: "wrong", git: "wrong", answer, cut });
    assert.equal(none.status, 1, `${cut}: ${answer}`);
    assert.deepEqual(none.files, []);
  }
});
