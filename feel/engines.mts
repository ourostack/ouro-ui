// Ouro Feel's engines: builds the probe and the pages, and opens a page in an engine through the probe service, so every measure
// (the cases in run.mts, the corners in corners.mts) drives the same hosts the same way (feel/README.md).
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { launchBrowser } from "../scripts/chromium-launch.mjs";
import type { ProbeService } from "./service.mts";

export const repo = fileURLToPath(new URL("..", import.meta.url));
export const work = resolve(repo, process.env.OURO_FEEL_WORK ?? ".tmp/feel");
export type EngineName = "wkwebview" | "webkit" | "chromium";
export const engineNames: EngineName[] = ["wkwebview", "webkit", "chromium"];

/** Builds the probe as one plain script any host can put first in a page, and the pages it runs in. */
export async function buildAll(): Promise<string> {
  await build({
    configFile: false,
    logLevel: "warn",
    build: {
      outDir: join(work, "probe"),
      emptyOutDir: true,
      minify: false,
      lib: { entry: join(repo, "feel/probe/entry.ts"), formats: ["iife"], name: "ouroFeelProbe", fileName: () => "ouro-feel-probe.js" },
    },
  });
  await build({ configFile: join(repo, "feel/fixture/vite.config.ts"), mode: "production" });
  return join(work, "probe/ouro-feel-probe.js");
}

/** A page open in an engine: it can picture itself and close. */
export interface Opened {
  engineVersion: string;
  os: string;
  /** Pictures the page's view into `path` as PNG. */
  shoot(path: string): Promise<void>;
  close(): Promise<void>;
}

export interface OpenOptions {
  engine: EngineName;
  url: string;
  service: ProbeService;
  size: { width: number; height: number };
  /** Device pixels per CSS pixel; Playwright's engines only. The WKWebView host draws at its screen's scale. */
  scale?: number;
  /** The WKWebView host's binary, built when missing. */
  host?: string;
}

/** Waits for `path` to appear, for the WKWebView host's picture. */
async function fileAppears(path: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(path)) {
    if (Date.now() > deadline) throw new Error(`${path} never appeared.`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** Opens the page in the bare WKWebView host, which knows nothing of Ouro Feel but a picture on request. */
async function openWkWebView({ url, service, size, host: hostPath }: OpenOptions): Promise<Opened> {
  const host = resolve(hostPath ?? join(work, "ouro-feel-wkwebview"));
  if (!existsSync(host)) {
    const built = spawnSync("sh", [join(repo, "feel/hosts/wkwebview/build.sh"), host], { stdio: "inherit" });
    if (built.status !== 0) throw new Error("Could not build the WKWebView host (feel/hosts/wkwebview/build.sh).");
  }
  const info = join(work, "host-info.json");
  rmSync(info, { force: true });
  const child: ChildProcess = spawn(host, ["--url", url, "--width", String(size.width), "--height", String(size.height), "--info", info], { stdio: ["ignore", "inherit", "inherit"] });
  const exited = new Promise<number | null>((done) => child.on("exit", done));
  await fileAppears(info, 30_000);
  const { engineVersion, os } = JSON.parse(readFileSync(info, "utf8")) as { engineVersion: string; os: string };
  return {
    engineVersion,
    os,
    async shoot(path) {
      // The host pictures its web view when the page's title asks it to, into the folder it names.
      rmSync(path, { force: true });
      const reply = await service.send({ type: "title", title: `ouro-feel:shot:${path}` });
      if (!reply.ok) throw new Error(reply.error);
      await fileAppears(path, 30_000);
    },
    async close() {
      child.kill();
      await exited;
    },
  };
}

/** Opens the page in Playwright's WebKit or Chromium. The probe comes from the service, as it does in every engine. */
async function openPlaywright({ engine, url, service, size, scale = 1 }: OpenOptions): Promise<Opened> {
  const playwright = await import("playwright");
  const browser = await launchBrowser(playwright[engine as "webkit" | "chromium"]);
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // A page that is gone never answers, so what waits for its answer fails now.
  let closing = false;
  page.on("crash", () => service.close(`The page crashed in ${engine}.`));
  browser.on("disconnected", () => {
    if (!closing) service.close(`${engine} ended while its page was open.`);
  });
  await page.goto(url);
  return {
    engineVersion: browser.version(),
    os: process.platform,
    async shoot(path) {
      await page.screenshot({ path, animations: "disabled", caret: "hide" });
      if (errors.length > 0) throw new Error(`The page threw: ${errors.join("; ")}`);
    },
    close: () => {
      closing = true;
      return browser.close();
    },
  };
}

/** Opens `url` in `engine`. */
export function open(options: OpenOptions): Promise<Opened> {
  return options.engine === "wkwebview" ? openWkWebView(options) : openPlaywright(options);
}
