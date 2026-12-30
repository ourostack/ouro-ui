// The agent quickstart (docs/guides/agent-quickstart.md) gives an agent every file and command for a
// new Vite app. This installs what its add commands name, from registry.json, the way the shadcn CLI
// lays files out, writes the guide's own files beside them with create-vite's tsconfig.node.json and
// type-checks the app as `npm run build` does (`tsc -b`), so a file the guide gives can't drift from
// the components' types. It does so twice: with main's registry, and with the newest release's, which
// the @ouro namespace in the guide serves while Pages publishes the guide from main.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { scratchDir } from "./scratch.mjs";
import { chromium, expect } from "@playwright/test";
import { serve } from "../registry/ouro/check/serve.ts";
import { launchBrowser } from "./chromium-launch.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const guide = read("docs/guides/agent-quickstart.md");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
/** The newest release tag, which CI's script shards fetch and the @ouro namespace serves. */
const newestRelease = git("tag", "--list", "v*", "--sort=-v:refname").split("\n")[0];
/** Reads a file from the checkout, or from a release tag. */
const reader = (tag) => (path) => (tag ? git("show", `${tag}:${path}`) : read(path));

/** create-vite 9's react-ts tsconfig.node.json, which `tsc -b` builds vite.config.ts with. */
const nodeConfig = {
  compilerOptions: {
    tsBuildInfoFile: "./node_modules/.tmp/tsconfig.node.tsbuildinfo",
    target: "es2023",
    lib: ["ES2023"],
    types: ["node"],
    skipLibCheck: true,
    module: "nodenext",
    allowImportingTsExtensions: true,
    verbatimModuleSyntax: true,
    moduleDetection: "force",
    noEmit: true,
    noUnusedLocals: true,
    noUnusedParameters: true,
    erasableSyntaxOnly: true,
    noFallthroughCasesInSwitch: true,
  },
  include: ["vite.config.ts"],
};
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");

/** The guide's code blocks, each with the file it names on the line before it. */
const blocks = [...guide.matchAll(/(?:^|\n)([^\n]*)\n\n```(\w+)\n([\s\S]*?)```/g)].map(([, lead, language, body]) => ({
  file: lead.match(/`([^`]+\.(?:css|ts|tsx|json|html))`/)?.[1],
  language,
  body,
}));
const file = (name) => {
  const block = blocks.find((each) => each.file === name);
  assert.ok(block, `the guide gives ${name} whole`);
  return block.body;
};
const commands = blocks.filter((each) => each.language === "sh").flatMap((each) => each.body.split("\n"));
const added = commands.filter((line) => line.startsWith("npx shadcn@latest add ")).flatMap((line) => [...line.matchAll(/@ouro\/([a-z0-9-]+)/g)].map((match) => match[1]));

/** Every item `names` brings, through their registryDependencies. */
function closure(registry, names) {
  const byName = new Map(registry.items.map((item) => [item.name, item]));
  const seen = new Set();
  const visit = (name) => {
    if (seen.has(name)) return;
    const item = byName.get(name);
    assert.ok(item, `the guide adds @ouro/${name}, which is no registry item`);
    seen.add(name);
    for (const dependency of item.registryDependencies ?? []) visit(dependency.replace(/^ourostack\/ouro-ui\//, "").replace(/#.*$/, ""));
  };
  names.forEach(visit);
  return [...seen].map((name) => byName.get(name));
}

/** Where the CLI puts a registry file in an app with src/, and the import that reaches it. */
const installed = (target) => target.replace(/^@components\//, "src/components/").replace(/^@lib\//, "src/lib/").replace(/^~\//, "");
const withoutExtension = (path) => path.replace(/\.(tsx?|css)$/, "");

/** Installs the guide's adds from `tag`'s registry (the checkout's without one) and builds its types as `npm run build` does. */
async function typeCheck(tag, checkPages = false) {
  const source = reader(tag);
  const registry = JSON.parse(source("registry.json"));
  assert.ok(added.includes("ouro-base"), "the guide adds ouro-base");
  const files = closure(registry, [...added, ...(checkPages ? ["settings-page", "list-detail-page"] : [])]).flatMap((item) => item.files ?? []).filter((entry) => entry.target);
  const app = scratchDir("ouro-quickstart-types-");
  try {
    symlinkSync(join(root, "node_modules"), join(app, "node_modules"), "dir");
    writeFileSync(join(app, "package.json"), JSON.stringify({ type: "module", imports: { "#ouro-ax/*": "./src/lib/ouro/ax/*" } }));
    // Imports between registry files read @/registry/…; installed, they read the app's @/components and @/lib.
    const imports = new Map(files.map((entry) => [`@/${withoutExtension(entry.path)}`, `@/${withoutExtension(installed(entry.target)).replace(/^src\//, "")}`]));
    for (const entry of files) {
      const to = join(app, installed(entry.target));
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, source(entry.path).replace(/(["'])(@\/registry\/[^"']+)\1/g, (whole, quote, specifier) => (imports.has(specifier) ? `${quote}${imports.get(specifier)}${quote}` : whole)));
    }
    writeFileSync(join(app, "tsconfig.node.json"), JSON.stringify(nodeConfig, null, 2));
    for (const name of ["index.html", "src/index.css", "src/main.tsx", "src/App.tsx", "vite.config.ts", "tsconfig.json", "tsconfig.app.json"]) {
      mkdirSync(dirname(join(app, name)), { recursive: true });
      writeFileSync(join(app, name), file(name));
    }
    // The icon the guide's index.html links, which npm create vite puts there.
    mkdirSync(join(app, "public"));
    writeFileSync(join(app, "public/favicon.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1H0z" /></svg>\n');
    // Each module the guide's files import is one the adds installed.
    for (const name of ["src/main.tsx", "src/App.tsx", "vite.config.ts"]) {
      for (const [, specifier] of file(name).matchAll(/from "((?:@|\.\/src)\/(?:components|lib)\/ouro\/[^"]+)"/g)) {
        const path = withoutExtension(specifier.replace(/^@\//, "src/").replace(/^\.\/src\//, "src/"));
        assert.ok(files.some((entry) => withoutExtension(installed(entry.target)) === path), `${name} imports ${specifier}, which no add in the guide installs`);
      }
    }
    const appConfig = JSON.parse(file("tsconfig.app.json"));
    assert.deepEqual(appConfig.compilerOptions.paths, { "@/*": ["./src/*"] });
    assert.deepEqual(JSON.parse(file("tsconfig.json")).compilerOptions.paths, { "@/*": ["./src/*"] });
    // Ouro check runs from where the item puts check.ts, with the package.json import line its install message gives.
    const check = registry.items.find((item) => item.name === "ouro-check");
    const run = commands.find((line) => /^node \S*check\.ts /.test(line));
    const checkTs = check.files.find((entry) => entry.path.endsWith("/check/check.ts"));
    assert.equal(run?.split(" ")[1], installed(checkTs.target), "the guide runs Ouro check from where the ouro-check item installs it");
    const importLine = check.docs.match(/npm pkg set "[^"]+"/)?.[0];
    if (importLine) assert.ok(commands.includes(importLine), `the guide runs the line ouro-check's install message gives: ${importLine}`);
    assert.match(file("vite.config.ts"), /from "\.\/src\/lib\/ouro\/color-scheme-script\.ts";/, "vite.config.ts imports the script with .ts, as tsconfig.node.json's nodenext needs");
    const result = spawnSync(process.execPath, [tsc, "-b", join(app, "tsconfig.json"), "--pretty", "false"], { cwd: app, encoding: "utf8" });
    assert.equal(result.status, 0, `the quickstart's app fails to type-check with ${tag ?? "main"}'s registry:\n${result.stdout}${result.stderr}`);
    if (checkPages) {
      console.log("Quickstart page check: using the checkout's registry and install fixture (shadcn init unavailable).");
      writeFileSync(join(app, "src/index.css"), read("app.css")
        .replaceAll('"./registry/', `"${root}/registry/`)
        .replace(/@source [^;]+;/g, "")
        + '\n@source "./";\n');
      const failures = [];
      for (const pattern of [undefined, "settings-page", "list-detail-page"]) {
        if (pattern) {
          const component = pattern === "settings-page" ? "SettingsPage" : "ListDetailPage";
          writeFileSync(join(app, "src/App.tsx"), `import { ${component} } from "@/components/patterns/${pattern}";\nexport default function App() { return <${component} />; }\n`);
        }
        const build = spawnSync(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), "build"], { cwd: app, encoding: "utf8" });
        assert.equal(build.status, 0, `${build.stdout}${build.stderr}`);
        const checked = spawnSync(process.execPath, run.split(" ").slice(1), { cwd: app, encoding: "utf8" });
        console.log(`${pattern ?? "quickstart"}:\n${checked.stdout}${checked.stderr}`);
        if (checked.status !== 0) failures.push(`${pattern ?? "quickstart"}:\n${checked.stdout}${checked.stderr}`);
        if (!pattern) await quickstartFeedback(app);
      }
      assert.deepEqual(failures, []);
    }
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
}

test("the agent quickstart's app type-checks against the registry, with the files and commands it gives", async () => {
  await typeCheck(undefined);
  assert.ok(newestRelease, "no release tag: fetch the newest (git fetch origin 'refs/tags/v*:refs/tags/v*')");
  await typeCheck(newestRelease);
});

test("the agent quickstart and both page patterns pass Ouro check with the checkout's install fixture", async () => {
  await typeCheck(undefined, true);
});

async function quickstartFeedback(app) {
  const server = await serve(join(app, "dist"));
  let browser;
  try {
    browser = await launchBrowser(chromium);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(server.origin);
    await expect(page).toHaveTitle("Settings");
    await page.getByLabel("Display name", { exact: true }).fill("Ada");
    await page.getByLabel("Email", { exact: true }).fill("ada@example.com");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("Settings saved.");
    await page.getByLabel("Display name", { exact: true }).fill("A");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("");
    await expect(page.getByLabel("Display name", { exact: true })).toHaveAttribute("aria-invalid", "true");
  } finally {
    await browser?.close();
    await server.close();
  }
}

test("the agent quickstart is short enough for an agent's first fetch, and llms.txt points to it first", () => {
  // An agent's fetch tool returns the start of a page, often 5,000 to 20,000 characters: the whole guide fits.
  assert.ok(guide.length <= 10_000, `the quickstart is ${guide.length} characters, past the 10,000 an agent reads in one fetch`);
  const llms = read("site/public/llms.txt");
  const pointer = llms.indexOf("https://ui.ouroboros.bot/docs/agent-quickstart.md");
  assert.ok(pointer > 0 && pointer < 2_000, "llms.txt links the agent quickstart in its first 2,000 characters");
});

test("the agent quickstart's commands build and pass Ouro check from an empty folder, including both page patterns", async () => {
  const scratch = scratchDir("ouro-quickstart-");
  const registry = join(scratch, "registry.json");
  // Use the checkout's registry so this test covers unreleased fixes, through the real shadcn CLI.
  const exec = promisify(execFile);
  const shell = async (command, cwd) => {
    try {
      const result = await exec("bash", ["-euc", command], { cwd, maxBuffer: 16 * 1024 * 1024 });
      return result.stdout;
    } catch (error) {
      assert.fail(`${command}\n${error.stdout ?? ""}${error.stderr ?? ""}`);
    }
  };
  await shell(`node scripts/registry.mts --out "${registry}" --deps '@ouro/{name}'`, root);
  await shell(`npx --yes shadcn@latest build "${registry}" --output "${scratch}/r"`, root);
  const server = createServer((request, response) => {
    const name = request.url?.match(/^\/r\/([a-z0-9-]+)\.json$/)?.[1];
    if (!name) {
      response.writeHead(404).end();
      return;
    }
    response.setHeader("Content-Type", "application/json");
    response.end(readFileSync(join(scratch, "r", `${name}.json`)));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = `http://127.0.0.1:${server.address().port}/r/{name}.json`;
    console.log("Quickstart command test: using this checkout's registry.");
    await shell(commands.find((line) => line.startsWith("npm create vite@")), scratch);
    const app = join(scratch, "my-app");
    await shell(commands.find((line) => line.startsWith("npm install ")), app);
    for (const block of blocks.filter((each) => each.file)) {
      mkdirSync(dirname(join(app, block.file)), { recursive: true });
      writeFileSync(join(app, block.file), block.body);
    }
    for (const command of commands.filter((line) => /^(npx shadcn@|node -e |npm pkg set |rm -rf )/.test(line))) {
      await shell(command.replace("https://ui.ouroboros.bot/r/{name}.json", address).replace("npx shadcn@", "npx --yes shadcn@"), app);
    }
    for (const pattern of [undefined, "settings-page", "list-detail-page"]) {
      if (pattern) {
        assert.ok(guide.includes(`@ouro/${pattern}`), `the guide offers ${pattern}`);
        await shell(`npx --yes shadcn@latest add @ouro/${pattern} --yes`, app);
        const component = pattern === "settings-page" ? "SettingsPage" : "ListDetailPage";
        writeFileSync(join(app, "src/App.tsx"), `import { ${component} } from "@/components/patterns/${pattern}";\nexport default function App() { return <${component} />; }\n`);
      }
      await shell(commands.find((line) => line === "npm run build"), app);
      const icon = readFileSync(join(app, "dist/index.html"), "utf8").match(/<link rel="icon"[^>]* href="\/([^"]+)"/)?.[1];
      assert.ok(icon && existsSync(join(app, "dist", icon)), `the page links the app's icon, and the build has it: ${icon}`);
      const output = await shell(commands.find((line) => /^node \S*check\.ts /.test(line)), app);
      console.log(`${pattern ?? "quickstart"}:\n${output}`);
      assert.match(output, /\b0 finding\(s\)/);
      if (!pattern) await quickstartFeedback(app);
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
