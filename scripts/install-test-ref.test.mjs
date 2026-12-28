import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { proofProblems } from "./release-proof.mjs";
import { sandboxEnv } from "./sandbox.mjs";
import { scratchDir } from "./scratch.mjs";

// install-test.sh github with OURO_GITHUB_REF (#6855), run as release.yml's prove job runs it, against a local bare
// repository as origin, with npm, npx and pnpm stubbed: what it writes to OURO_INSTALL_EVIDENCE, however it ends,
// is what scripts/release-proof.mjs judges. The stubbed tools stand for shadcn, tsc, vite and vitest; the ref
// lookups, the fetch, the stages, the exit trap and the prove step's own status are the real ones.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const release = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
const ERROR = "src/components/ouro/button/button.tsx(1,1): error TS2322: Type 'string | null' is not assignable to type 'string | undefined'.";
const identity = { GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };
const git = (cwd, ...args) => execFileSync("git", ["-c", "safe.bareRepository=all", ...args], { cwd, encoding: "utf8", env: sandboxEnv(identity) }).trim();
const write = (dir, path, text, mode) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
  if (mode) chmodSync(join(dir, path), mode);
};

/** The prove step's run block, as GitHub reads it. */
function proveStep() {
  const block = release.split(/^ {2}prove:\n/m)[1].split(/^ {2}[\w-]+:\n/m)[0];
  const lines = block.slice(block.indexOf("name: Install the pinned release and the candidate from GitHub\n")).split("        run: |\n")[1].split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join("\n");
}

const registryAt = (ref) => ({
  name: "ouro",
  items: [
    { name: "ouro-base", type: "registry:item", css: {} },
    { name: "button", type: "registry:ui", files: [{ path: "registry/ouro/components/ouro/button/button.tsx", target: "@components/ouro/button/button.tsx" }], registryDependencies: [`ourostack/ouro-ui/lib-cn#${ref}`] },
    { name: "lib-cn", type: "registry:lib", files: [{ path: "registry/ouro/lib/ouro/cn.ts", target: "@lib/ouro/cn.ts" }] },
  ],
});

/**
 * origin holds v1.0.0 (the pin, whose fixture app's type check fails with ERROR) and the candidate branch (whose
 * passes), each a tree with install-test.sh, a fixture app and an install check. The checkout, main, runs this
 * install-test.sh, has origin as its remote and neither of those commits yet. `bin` stubs npm, npx and pnpm.
 */
function fixture() {
  const dir = scratchDir("ouro-install-ref-");
  const origin = join(dir, "origin.git");
  const maker = join(dir, "maker");
  const checkout = join(dir, "checkout");
  const bin = join(dir, "bin");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(origin, "config", "uploadpack.allowAnySHA1InWant", "true");
  git(dir, "init", "-q", "-b", "main", maker);
  git(maker, "remote", "add", "origin", pathToFileURL(origin).href);
  const commit = (ref, tsc, exit) => {
    write(maker, "scripts/install-test.sh", readFileSync(join(root, "scripts/install-test.sh"), "utf8"), 0o755);
    write(maker, "scripts/install-check.mjs", 'console.log("install check: shadcn app passes (runtime)");\n');
    write(maker, "test/install-fixture/package.json", '{ "name": "fixture" }\n');
    write(maker, "test/install-fixture/tsconfig.json", '{ "compilerOptions": { "paths": { "~/*": ["./src/*"] } } }\n');
    write(maker, "test/install-fixture/tsc-result", tsc);
    write(maker, "test/install-fixture/tsc-exit", `${exit}\n`);
    write(maker, "registry.json", `${JSON.stringify(registryAt(ref), null, 2)}\n`);
    git(maker, "add", "-A");
    git(maker, "commit", "-q", "-m", ref);
    return git(maker, "rev-parse", "HEAD");
  };
  const pin = commit("v1.0.0", `${ERROR}\n`, 2);
  git(maker, "tag", "v1.0.0");
  const candidate = commit("release-candidate-v9.9.9-42-1", "", 0);
  git(maker, "push", "-q", "origin", "refs/tags/v1.0.0", `${candidate}:refs/heads/release-candidate-v9.9.9-42-1`);
  git(dir, "init", "-q", "-b", "main", checkout);
  git(checkout, "remote", "add", "origin", pathToFileURL(origin).href);
  write(checkout, "scripts/install-test.sh", readFileSync(join(root, "scripts/install-test.sh"), "utf8"), 0o755);
  write(checkout, "scripts/retry.sh", readFileSync(join(root, "scripts/retry.sh"), "utf8"), 0o755);
  for (const script of ["raw-fetch-retry.mjs", "raw-fetch-retry-preload.mjs"]) write(checkout, `scripts/${script}`, readFileSync(join(root, "scripts", script), "utf8"));
  git(checkout, "add", "-A");
  git(checkout, "commit", "-q", "-m", "main");
  // shadcn's add: the raw reads it made, as raw-fetch-retry.mjs logs them, from the commit install-test.sh pinned.
  write(
    bin,
    "reads.mjs",
    `import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expectedReads } from ${JSON.stringify(pathToFileURL(join(root, "scripts/release-proof.mjs")).href)};
const sha = process.env.OURO_EXPECT_SHA;
const registry = JSON.parse(execFileSync("git", [\`--git-dir=\${process.env.STUB_ORIGIN}\`, "show", \`\${sha}:registry.json\`], { encoding: "utf8" }));
const items = process.argv.slice(2).map((address) => address.replace(/^ourostack\\/ouro-ui\\//, "").replace(/#.*$/, ""));
const skip = new Set((process.env.STUB_SKIP ?? "").split(" ").filter(Boolean));
const targets = new Map(registry.items.flatMap((item) => (item.files ?? []).map((file) => [file.path, skip.has(item.name) ? undefined : file.target])));
for (const url of expectedReads(registry, items, sha)) {
  console.log(\`200 \${url}\`);
  // shadcn writes each file it read to its target, under the app's aliases; STUB_SKIP's items it reads but never writes.
  const target = targets.get(url.split(\`/\${sha}/\`)[1])?.replace(/^@components\\//, "src/components/").replace(/^@lib\\//, "src/lib/").replace(/^~\\//, "");
  if (target) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, "export {};\\n");
  }
}
`,
  );
  write(
    bin,
    "npx",
    `#!/usr/bin/env bash
set -euo pipefail
[ "$1" = --yes ] && shift
case "$1" in
  shadcn@*)
    if [ "$2" = init ]; then
      echo '{ "aliases": { "components": "~/components", "utils": "~/lib/utils", "lib": "~/lib" } }' > components.json
    fi
    if [ "$2" = add ]; then
      shift 3
      echo "added $*"
      node "$(dirname "$0")/reads.mjs" "$@" >> "$OURO_FETCH_LOG"
      if [ -n "\${STUB_MOVE:-}" ]; then git --git-dir="$STUB_ORIGIN" update-ref "refs/heads/$OURO_GITHUB_REF" "$STUB_MOVE"; fi
    fi ;;
  tsc) cat tsc-result; exit "$(cat tsc-exit)" ;;
  vite) echo built ;;
  vitest@*) echo "No test files found, exiting with code 0" ;;
  *) echo "npx stub: unexpected $*" >&2; exit 64 ;;
esac
`,
    0o755,
  );
  write(bin, "npm", '#!/usr/bin/env bash\nmkdir -p node_modules/@base-ui/react\necho \'{ "version": "1.10.0" }\' > node_modules/@base-ui/react/package.json\n', 0o755);
  write(bin, "pnpm", "#!/usr/bin/env bash\nexit 0\n", 0o755);
  return { dir, origin, checkout, bin, pin, candidate };
}

const CANDIDATE = "release-candidate-v9.9.9-42-1";
const incident = (f) => ({ issue: 6855, pin: "v1.0.0", sha: f.pin, baseUi: "1.10.0", errors: [ERROR] });
const reader = (dir) => (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : undefined);
const judge = (f, evidence) =>
  proofProblems({
    incident: incident(f),
    pin: "v1.0.0",
    pinSha: f.pin,
    candidateSha: f.candidate,
    readPin: reader(join(evidence, "pin")),
    readCandidate: reader(join(evidence, "candidate")),
    pinRegistry: registryAt("v1.0.0"),
    candidateRegistry: registryAt(CANDIDATE),
  });
const env = (f, extra) => sandboxEnv({ ...identity, STUB_ORIGIN: f.origin, ...extra }, [f.bin]);

/** One arm as install-test.sh runs it alone, its evidence in `<temp>/evidence/<name>`. */
function installArm(f, name, ref, sha, extra = {}) {
  const temp = scratchDir("ouro-install-ref-temp-");
  const evidence = join(temp, "evidence", name);
  const result = spawnSync("scripts/install-test.sh", ["github", join(temp, `${name}-app`)], {
    cwd: f.checkout,
    encoding: "utf8",
    env: env(f, { OURO_GITHUB_REF: ref, OURO_GITHUB_SHA: sha, OURO_INSTALL_EVIDENCE: evidence, ...extra }),
  });
  return { ...result, read: reader(evidence) };
}

test("the prove step's two installs leave evidence the proof accepts: the pin fails its type check as recorded, the candidate passes every stage", () => {
  const f = fixture();
  const temp = scratchDir("ouro-install-ref-temp-");
  // As GitHub runs a step with no shell named: bash -e, without pipefail.
  const result = spawnSync("bash", ["--noprofile", "--norc", "-e", "-c", proveStep()], {
    cwd: f.checkout,
    encoding: "utf8",
    env: env(f, { RUNNER_TEMP: temp, PIN: "v1.0.0", PIN_SHA: f.pin, CANDIDATE, CANDIDATE_SHA: f.candidate }),
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const pin = reader(join(temp, "evidence/pin"));
  assert.equal(pin("exit"), "2\n");
  assert.equal(pin("outer"), "2\n");
  assert.equal(pin("stage"), "tsc\n");
  assert.equal(pin("refs"), `before ${f.pin}\nafter ${f.pin}\n`);
  assert.equal(pin("tsc"), `${ERROR}\n`);
  assert.equal(pin("build"), undefined, "nothing ran after the failed type check");
  const candidate = reader(join(temp, "evidence/candidate"));
  assert.equal(candidate("exit"), "0\n");
  assert.equal(candidate("outer"), "0\n");
  assert.equal(candidate("stage"), "passed\n");
  assert.equal(candidate("items"), "ouro-base\nbutton\n");
  assert.equal(candidate("base-ui"), "1.10.0\n");
  assert.match(candidate("add"), new RegExp(`added ourostack/ouro-ui/ouro-base#${CANDIDATE} ourostack/ouro-ui/button#${CANDIDATE}`));
  assert.match(candidate("runtime"), /install check: shadcn app passes \(runtime\)\n[\s\S]*No test files found/);
  assert.deepEqual(judge(f, join(temp, "evidence")), []);
});

test("an install whose ref moves during the add records the commit it names after, and the proof refuses it", () => {
  const f = fixture();
  const moved = installArm(f, "candidate", CANDIDATE, f.candidate, { STUB_MOVE: f.pin });
  assert.equal(moved.status, 0, (moved.stdout + moved.stderr).slice(-3000));
  assert.equal(moved.read("refs"), `before ${f.candidate}\nafter ${f.pin}\n`);
  const problems = proofProblems({
    incident: incident(f),
    pin: "v1.0.0",
    pinSha: f.pin,
    candidateSha: f.candidate,
    readPin: () => undefined,
    readCandidate: moved.read,
    pinRegistry: registryAt("v1.0.0"),
    candidateRegistry: registryAt(CANDIDATE),
  });
  assert.ok(problems.includes(`the candidate: its ref named ${f.pin} after the install, not ${f.candidate}`), problems.join("\n"));
});

test("an install whose add reads a component but never writes it leaves evidence the proof refuses, though every download succeeded", () => {
  const f = fixture();
  const skipped = installArm(f, "candidate", CANDIDATE, f.candidate, { STUB_SKIP: "button" });
  assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
  assert.ok(skipped.read("fetches").trim().split("\n").every((line) => line.startsWith("200 ")));
  assert.doesNotMatch(skipped.read("installed"), /src\/components\/ouro\/button\/button\.tsx/);
  assert.match(skipped.read("installed"), /^\d+ src\/lib\/ouro\/cn\.ts$/m);
  const problems = proofProblems({
    incident: incident(f),
    pin: "v1.0.0",
    pinSha: f.pin,
    candidateSha: f.candidate,
    readPin: () => undefined,
    readCandidate: skipped.read,
    pinRegistry: registryAt("v1.0.0"),
    candidateRegistry: registryAt(CANDIDATE),
  });
  assert.ok(problems.includes("the candidate: button's registry/ouro/components/ouro/button/button.tsx is not installed at src/components/ouro/button/button.tsx"), problems.join("\n"));
});

test("an install whose ref names another commit, or both a tag and a branch, installs nothing and records why it ended", () => {
  const f = fixture();
  const wrong = installArm(f, "candidate", CANDIDATE, f.pin);
  assert.equal(wrong.status, 1, wrong.stdout + wrong.stderr);
  assert.match(wrong.stdout, new RegExp(`${CANDIDATE} names '${f.candidate}', not ${f.pin}: nothing is installed`));
  assert.equal(wrong.read("stage"), "fetch\n");
  assert.equal(wrong.read("exit"), "1\n");
  assert.equal(wrong.read("refs"), `before ${f.candidate}\nafter ${f.candidate}\n`);
  assert.equal(wrong.read("items"), undefined);
  git(f.dir, "-C", f.origin, "update-ref", "refs/heads/v1.0.0", f.pin);
  const both = installArm(f, "pin", "v1.0.0", f.pin);
  assert.equal(both.status, 1);
  assert.equal(both.read("refs"), "before ambiguous\nafter ambiguous\n");
  assert.equal(both.read("exit"), "1\n");
});
