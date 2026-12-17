import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("browser-deps.sh passes --auto-deconfigure to dpkg -i, prints the dpkg log on failure and marks broken caches", () => {
  const scratch = scratchDir("ouro-browser-deps-auto-");
  const bin = join(scratch, "bin");
  mkdirSync(bin);
  const log = join(scratch, "calls.log");
  writeFileSync(join(bin, "uname"), "#!/usr/bin/env bash\necho Linux\n");
  writeFileSync(join(bin, "sudo"), '#!/usr/bin/env bash\n"$@"\n');
  writeFileSync(join(bin, "tee"), `#!/usr/bin/env bash\ncat > /dev/null\n`);
  writeFileSync(
    join(bin, "dpkg"),
    `#!/usr/bin/env bash\nprintf 'dpkg %s\\n' "$*" >> "${log}"\nif [ "\${DPKG:-0}" != "0" ]; then echo "dpkg: simulated break on icu-devtools" >&2; exit "\${DPKG}"; fi\n`,
  );
  writeFileSync(join(bin, "pnpm"), `#!/usr/bin/env bash\nprintf 'pnpm %s\\n' "$*" >> "${log}"\n`);
  writeFileSync(join(bin, "apt-get"), `#!/usr/bin/env bash\nprintf 'apt-get %s\\n' "$*" >> "${log}"\n`);
  writeFileSync(join(bin, "timeout"), '#!/usr/bin/env bash\nshift\nexec "$@"\n');
  writeFileSync(join(bin, "pkill"), "#!/usr/bin/env bash\n");
  writeFileSync(join(bin, "sleep"), "#!/usr/bin/env bash\n");
  for (const name of ["uname", "sudo", "tee", "dpkg", "pnpm", "apt-get", "timeout", "pkill", "sleep"]) chmodSync(join(bin, name), 0o755);

  const run = (dir, env = {}) => {
    writeFileSync(log, "");
    const res = spawnSync("bash", [join(root, "scripts/browser-deps.sh"), dir, "chromium", "webkit"], {
      encoding: "utf8",
      env: { ...process.env, ...env, PATH: `${bin}:/usr/bin:/bin` },
    });
    return { ...res, calls: readFileSync(log, "utf8") };
  };

  const cached = join(scratch, "cached");
  mkdirSync(cached);
  writeFileSync(join(cached, "icu-devtools_74.2_amd64.deb"), "");
  writeFileSync(join(cached, "libicu-dev_74.2_amd64.deb"), "");
  const hit = run(cached);
  assert.equal(hit.status, 0, hit.stderr);
  assert.match(hit.calls, /^dpkg -i --auto-deconfigure .*icu-devtools_74\.2_amd64\.deb .*libicu-dev_74\.2_amd64\.deb$/m);
  assert.equal(existsSync(`${cached}.broken`), false, "a healthy cache hit writes no broken marker");

  const broken = run(cached, { DPKG: "1" });
  assert.equal(broken.status, 0, broken.stderr);
  assert.match(broken.stdout, /dpkg: simulated break on icu-devtools/, "surfaces the dpkg log before falling back");
  assert.equal(existsSync(`${cached}.broken`), true, "marks a cache whose dpkg -i failed so browser-cache.yml can replace it");

  // A subsequent clean miss removes any stale broken marker.
  const miss = run(cached);
  assert.equal(miss.status, 0, miss.stderr);
  assert.equal(existsSync(`${cached}.broken`), false);
});

test("browser-cache.yml deletes and re-dispatches when a cached browser-debs entry fails dpkg -i", () => {
  const text = readFileSync(join(root, ".github/workflows/browser-cache.yml"), "utf8");
  assert.match(text, /permissions:\n {6}actions: write\n {6}contents: read/);
  assert.match(text, /id: browsers\n {8}uses: \.\/\.github\/actions\/playwright-browsers/);
  assert.match(text, /ouro-browser-debs\.broken/);
  assert.match(text, /gh api -X DELETE "repos\/\$\{GITHUB_REPOSITORY\}\/actions\/caches\?key=\$\{DEBS_KEY\}&ref=refs\/heads\/main"/);
  assert.match(text, /if \[ "\$EVENT" != "workflow_dispatch" \]; then\n\s+gh workflow run browser-cache\.yml --ref main/);
});
