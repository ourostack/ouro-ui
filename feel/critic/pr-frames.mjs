import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../../scripts/chromium-launch.mjs";

export function changedPages(files, components = (folder) =>
  JSON.parse(readFileSync(join("registry/ouro/components/ouro", folder, "component.json"), "utf8")).components) {
  const pages = new Set();
  for (const file of files) {
    const folder = file.match(/^registry\/ouro\/components\/ouro\/([a-z0-9-]+)\//)?.[1];
    const demo = file.match(/^site\/src\/docs\/demos\/([a-z0-9-]+)\.demo\.tsx$/)?.[1];
    if (folder) {
      const names = components(folder);
      if (!Array.isArray(names) || !names.length) throw new Error(`No component pages listed in ${folder}.`);
      for (const name of names) {
        if (typeof name !== "string" || !/^[a-z0-9-]+$/.test(name)) throw new Error(`Invalid component name in ${folder}.`);
        pages.add(name);
      }
    }
    if (demo) pages.add(demo);
  }
  return [...pages].sort();
}

export function prepareFrames(source, destination) {
  mkdirSync(destination, { recursive: true });
  let count = 0;
  for (const name of readdirSync(source).sort()) {
    if (!/^[a-z0-9-]+\.png$/.test(name)) continue;
    const file = join(source, name);
    if (!lstatSync(file).isFile() || statSync(file).size > 5_000_000) continue;
    if (!readFileSync(file).subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) continue;
    if (++count > 20) throw new Error("More than 20 frames: review was not started.");
    const dir = join(destination, basename(name, ".png"));
    mkdirSync(dir);
    copyFileSync(file, join(dir, "1.png"));
  }
  return count;
}

export function changedFiles(base, head, cwd = process.cwd()) {
  return execFileSync("git", ["diff", "--name-only", "-z", `${base}...${head}`], { cwd, encoding: "utf8" }).split("\0");
}

async function capture(base, head, output) {
  const pages = changedPages(changedFiles(base, head));
  if (!pages.length) {
    console.log("No changed component pages were identified; no critic review was run.");
    return;
  }
  if (pages.length > 20) throw new Error("More than 20 changed component pages; no partial review was run.");
  const { chromium } = await import("playwright");
  const staging = mkdtempSync(join(tmpdir(), "feel-critic-capture-"));
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    for (const name of pages) {
      const response = await page.goto(`http://127.0.0.1:4173/docs/${name}/`, { waitUntil: "networkidle" });
      if (!response?.ok()) throw new Error(`Could not capture the ${name} component page.`);
      const demo = page.locator("[data-site-demo-ready]");
      await demo.waitFor();
      await demo.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(staging, `${name}.png`) });
    }
    mkdirSync(output, { recursive: true });
    for (const name of pages) copyFileSync(join(staging, `${name}.png`), join(output, `${name}.png`));
  } finally {
    await browser.close();
    rmSync(staging, { recursive: true, force: true });
  }
  console.log(`Captured ${pages.length} changed component page(s) at phone width.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "capture" && args.length === 3) await capture(...args);
  else if (mode === "prepare" && args.length === 2) console.log(`Prepared ${prepareFrames(...args)} frame(s).`);
  else throw new Error("Use capture <base> <head> <output> or prepare <source> <destination>.");
}
