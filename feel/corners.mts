// Ouro Feel's corner measure: does an engine without corner-shape draw Ouro HX's squircle corners as an engine with it does?
// For every component story, in rest, hover, focus, active and disabled, light and dark, at each scale, it pictures the page
// twice in one engine, once with the engine's own corner-shape (the reference) and once on squircleCorners()' fallback, the
// branch Safari and WKWebView take without corner-shape, and compares each squircle corner pixel by pixel (feel/README.md).
//
//   node feel/corners.mts                          (Playwright's WebKit at 1x, 2x and 3x)
//   node feel/corners.mts --story button --scale 2   (one component; --story button/Playground for one story)
//   node feel/corners.mts --engine wkwebview       (the system's own WebKit, at its screen's scale)
//   node feel/corners.mts --scale 3 --shard 2/3    (the second of three even shares of the stories)
//   node feel/corners.mts --pages 1                (one story at a time, instead of one for each core, up to four)
//
// It takes each component's first story, or every story with --all. It writes corners-report.json, corners-report.md and a
// picture of each corner with a gap (reference, fallback, difference) to --out (.tmp/feel/corners), and exits 1 when a
// story's corners have more gap pixels than its budget in --known (feel/corners-known.json; a story it does not list has
// none), or none was measured. --write-known writes this run's totals into that file.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { gaps } from "./gaps.mts";
import { judge as judgeKnown, readKnown, storiesToMeasure, totals, writeKnown, type Verdict } from "./corners-known.mts";
import { buildAll, engineNames, open, work, type EngineName, type Opened } from "./engines.mts";
import { serveWithProbe, type ProbeService } from "./service.mts";
import type { Corner, CornerMode, CornerState } from "./fixture/corners.tsx";

/**
 * Stories measured beside each component's first one, because the first leaves a state out: Button's first story is
 * Disabled, so without TonesAndVariants no pressed, enabled button is measured.
 */
const alsoMeasured = ["button/TonesAndVariants"];

const states: CornerState[] = ["rest", "hover", "focus", "active", "disabled"];
const schemes = ["light", "dark"] as const;
/** How far past the box a corner's crop reaches, in CSS pixels: a focus ring's offset and width, and most of a shadow. */
const OUTSIDE = 8;
/** A pixel differs when a channel moves by more than this, out of 255: the two branches of one engine draw the same corner to within 1. */
const CHANNEL = 8;

const { values } = parseArgs({
  options: {
    engine: { type: "string", default: "webkit" },
    scale: { type: "string", multiple: true },
    story: { type: "string", multiple: true },
    out: { type: "string", default: join(work, "corners") },
    all: { type: "boolean", default: false },
    shard: { type: "string", default: "1/1" },
    pages: { type: "string" },
    // Pictures the engine's own corners twice instead of against the fallback: the two must match, so the measure sees no noise.
    "noise-check": { type: "boolean", default: false },
    // Opens the page with the measure's own test fixtures, which no real run pictures.
    fixtures: { type: "boolean", default: false },
    width: { type: "string", default: "900" },
    height: { type: "string", default: "700" },
    known: { type: "string", default: "feel/corners-known.json" },
    "write-known": { type: "boolean", default: false },
    // Reports gaps over a budget without failing on them; an error or a run that measured nothing still fails.
    "report-only": { type: "boolean", default: false },
  },
});
const engine = values.engine as EngineName;
if (!engineNames.includes(engine)) throw new Error(`--engine must be ${engineNames.join(", ")}, not "${values.engine}".`);
const scales = (values.scale ?? (engine === "wkwebview" ? ["0"] : ["1", "2", "3"])).map(Number);
const [shardIndex, shardCount] = values.shard.split("/").map(Number) as [number, number];
if (!(shardCount >= 1 && shardIndex >= 1 && shardIndex <= shardCount)) throw new Error(`--shard takes <index>/<count>, such as 2/3, not "${values.shard}".`);
// Most of a picture's time is the page waiting for frames, so several pages wait at once, each with its own stories. The WKWebView
// host is one window that writes one info file, so it stays alone.
const pageCount = engine === "wkwebview" ? 1 : Number(values.pages ?? Math.min(4, availableParallelism()));
if (!(Number.isInteger(pageCount) && pageCount >= 1)) throw new Error(`--pages takes a whole number of at least 1, not "${values.pages}".`);
const out = resolve(values.out);
const size = { width: Number(values.width), height: Number(values.height) };
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "crops"), { recursive: true });

/** One corner that differs between the reference and the fallback. */
export interface CornerFinding {
  story: string;
  element: string;
  corner: Corner["corner"];
  state: CornerState;
  scheme: (typeof schemes)[number];
  scale: number;
  /** Device pixels in the corner's crop that differ by more than CHANNEL: the corner's antialiasing, and its gaps. */
  pixels: number;
  /** Device pixels the other picture cannot explain by an edge one pixel off (feel/gaps.mts): background inside the edge, a seam, an edge two pixels off. */
  gaps: number;
  /** The largest channel difference in the crop, out of 255. */
  most: number;
  crop?: string;
}

interface Raw {
  data: Buffer;
  width: number;
  height: number;
}
/** The largest channel difference between pixel `i` of `a` and pixel `j` of `b`, out of 255. */
const channelDelta = (a: Buffer, i: number, b: Buffer, j: number) => Math.max(Math.abs(a[i]! - b[j]!), Math.abs(a[i + 1]! - b[j + 1]!), Math.abs(a[i + 2]! - b[j + 2]!));

const raw = async (path: string): Promise<Raw> => {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
};

type Crop = { x: number; y: number; width: number; height: number };

/** A corner's crop in device pixels: OUTSIDE past the box and the radius plus 2 into it, clamped to the picture. */
function cropOf({ box, radius, corner }: Corner, scale: number, image: Raw): Crop {
  const left = corner === "tl" || corner === "bl";
  const top = corner === "tl" || corner === "tr";
  const x0 = left ? box.x - OUTSIDE : box.x + box.width - radius - 2;
  const y0 = top ? box.y - OUTSIDE : box.y + box.height - radius - 2;
  const side = OUTSIDE + radius + 2;
  const x = Math.max(0, Math.floor(x0 * scale)), y = Math.max(0, Math.floor(y0 * scale));
  return { x, y, width: Math.min(image.width, Math.ceil((x0 + side) * scale)) - x, height: Math.min(image.height, Math.ceil((y0 + side) * scale)) - y };
}

/** Counts the pixels of `crop` that differ between the two pictures, and the largest difference. */
function compare(a: Raw, b: Raw, crop: Crop, cropB: Crop) {
  let pixels = 0, most = 0;
  const dx = cropB.x - crop.x, dy = cropB.y - crop.y;
  for (let y = crop.y; y < crop.y + crop.height; y++) {
    for (let x = crop.x; x < crop.x + crop.width; x++) {
      const i = (y * a.width + x) * 4;
      const j = ((y + dy) * b.width + x + dx) * 4;
      if (x + dx < 0 || y + dy < 0 || x + dx >= b.width || y + dy >= b.height) {
        pixels++;
        most = 255;
        continue;
      }
      const delta = channelDelta(a.data, i, b.data, j);
      if (delta > CHANNEL) pixels++;
      most = Math.max(most, delta);
    }
  }
  return { pixels, most, gaps: gaps(a, b, crop, cropB, CHANNEL) };
}

/** Writes the reference, the other picture and their difference side by side, enlarged so a person sees each device pixel. */
async function writeCrop(path: string, a: Raw, b: Raw, crop: Crop, cropB: Crop): Promise<void> {
  const zoom = Math.max(2, Math.round(96 / Math.max(crop.width, crop.height)));
  const w = crop.width * zoom, h = crop.height * zoom, gap = 4;
  const pieceOf = (image: Raw, at: Crop) => {
    const data = Buffer.alloc(crop.width * crop.height * 4);
    for (let y = 0; y < crop.height; y++) {
      for (let x = 0; x < crop.width; x++) {
        const sx = at.x + x, sy = at.y + y, o = (y * crop.width + x) * 4;
        if (sx < 0 || sy < 0 || sx >= image.width || sy >= image.height) continue;
        image.data.copy(data, o, (sy * image.width + sx) * 4, (sy * image.width + sx) * 4 + 4);
      }
    }
    return data;
  };
  const pa = pieceOf(a, crop), pb = pieceOf(b, cropB);
  const diff = Buffer.alloc(pa.length);
  for (let i = 0; i < pa.length; i += 4) {
    const delta = channelDelta(pa, i, pb, i);
    diff.set(delta > CHANNEL ? [255, 0, 64, 255] : [delta * 16, delta * 16, delta * 16, 255], i);
  }
  const big = (data: Buffer) => sharp(data, { raw: { width: crop.width, height: crop.height, channels: 4 } }).resize(w, h, { kernel: "nearest" }).png().toBuffer();
  await sharp({ create: { width: w * 3 + gap * 2, height: h, channels: 4, background: "#808080" } })
    .composite([{ input: await big(pa), left: 0, top: 0 }, { input: await big(pb), left: w + gap, top: 0 }, { input: await big(diff), left: (w + gap) * 2, top: 0 }])
    .png()
    .toFile(path);
}

/** Calls one of the corner page's functions through the probe service. */
async function call<T>(service: ProbeService, name: string, ...args: unknown[]): Promise<T> {
  const reply = await service.send({ type: "call", name, args });
  if (!reply.ok) throw new Error(`corners.${name} failed in the page: ${reply.error}`);
  return reply.value as T;
}

const slug = (text: string) => text.replace(/[^\w-]+/g, "_");

/** One picture of a story in a state, scheme and mode, and the squircle corners it shows. */
interface Shot {
  story: string;
  state: CornerState;
  scheme: (typeof schemes)[number];
  path: string;
  corners: Corner[];
}

/** The corner page open in an engine, with the service that drives it. */
interface CornerPage {
  opened: Opened;
  service: ProbeService;
  info: { stories: string[]; native: boolean; dpr: number };
  close(): Promise<void>;
}

/** Opens the corner page in `name` behind a service of its own, since a service drives one page. */
async function openPage(name: EngineName, requested: number): Promise<CornerPage> {
  const service = await serveWithProbe(join(work, "page"), probe);
  let opened: Opened | undefined;
  const close = async () => {
    service.close();
    await opened?.close();
  };
  try {
    const hello = service.hello();
    // An engine that fails to open closes the service, which rejects this too; the engine's own error is the one to report.
    hello.catch(() => undefined);
    opened = await open({ engine: name, url: `${service.url}corners.html${values.fixtures ? "?fixtures" : ""}`, service, size, ...(requested ? { scale: requested } : {}) });
    await hello;
    return { opened, service, info: await call(service, "info"), close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Pictures `story` in each state and scheme, once per mode. A state other than rest is pictured only for a story with controls. */
async function picture({ opened, service, info }: CornerPage, name: EngineName, story: string, modes: CornerMode[], only?: Set<string>): Promise<[string, Shot][]> {
  const shots: [string, Shot][] = [];
  await call(service, "mount", story);
  for (const scheme of schemes) {
    for (const state of states) {
      for (const mode of modes) {
        if (only && !only.has(`${story} ${state} ${scheme}`)) continue;
        const { corners, controls } = await call<{ corners: Corner[]; controls: number }>(service, "set", state, scheme, mode);
        if (corners.length === 0 || (state !== "rest" && controls === 0)) break;
        const path = join(work, "shots", `${slug(`${name}-${story}-${scheme}-${state}-${info.dpr}x-${mode}`)}.png`);
        await opened.shoot(path);
        shots.push([`${story} ${state} ${scheme} ${mode}`, { story, state, scheme, path, corners }]);
      }
    }
  }
  console.log(`${story} in ${name} at ${info.dpr}x: pictured`);
  return shots;
}

/** Pictures each chosen story in `name`, sharing the stories out among up to `pageCount` pages as each comes free. */
async function sweep(name: EngineName, requested: number, modes: CornerMode[], only?: Set<string>) {
  const first = await openPage(name, requested);
  const { info, opened } = first;
  const firsts = storiesToMeasure(info.stories, budgets, name, alsoMeasured, !!values.all);
  // --story takes a story (`button/Playground`) or a component's stories file (`button`).
  const named = values.story?.length ? info.stories.filter((story) => values.story!.some((part) => story === part || (firsts.includes(story) && story.split("/")[0] === part))) : firsts;
  const chosen = named.filter((_, i) => i % shardCount === shardIndex - 1);
  const used = info.native ? modes : modes.filter((mode) => mode !== "fallback");
  // Kept by the story's place, so the report reads the same however the pages shared the stories.
  const pictured: [string, Shot][][] = [];
  const pages: CornerPage[] = [];
  let next = 0, failure: { error: unknown } | undefined;
  const takeStories = async (opening: CornerPage | Promise<CornerPage>) => {
    try {
      const page = await opening;
      pages.push(page);
      try {
        while (next < chosen.length && !failure) {
          const at = next++;
          pictured[at] = await picture(page, name, chosen[at]!, used, only);
        }
      } finally {
        await page.close();
      }
    } catch (error) {
      // The first failure ends the run: closing the services rejects what the other pages wait for, so they close too.
      failure ??= { error };
      for (const page of pages) page.service.close();
    }
  };
  const others = Math.max(0, Math.min(pageCount, chosen.length) - 1);
  await Promise.all([takeStories(first), ...Array.from({ length: others }, () => takeStories(openPage(name, requested)))]);
  if (failure) throw (failure as { error: unknown }).error;
  return { shots: new Map(pictured.flat()), native: info.native, scale: info.dpr, engineVersion: opened.engineVersion, os: opened.os };
}

/** Compares each corner of `test` with the same element's corner in `reference`, each cropped at its own box, and pictures the worst. */
async function judgeShot(reference: Shot, test: Shot, scale: number): Promise<void> {
  const [a, b] = await Promise.all([raw(reference.path), raw(test.path)]);
  const theirs = new Map(test.corners.map((corner) => [`${corner.element} ${corner.corner}`, corner]));
  let worst: { finding: CornerFinding; crop: Crop; cropB: Crop } | undefined;
  const seen = judged.get(scale) ?? new Set<string>();
  judged.set(scale, seen.add(reference.story));
  for (const corner of reference.corners) {
    measured++;
    const other = theirs.get(`${corner.element} ${corner.corner}`);
    const crop = cropOf(corner, scale, a);
    if (crop.width <= 0 || crop.height <= 0) continue;
    // The other picture's own box for the corner where it reads one, else the same place (in one engine the boxes are the same).
    const cropB = other ? cropOf(other, scale, b) : crop;
    const finding: CornerFinding = { story: reference.story, element: corner.element, corner: corner.corner, state: reference.state, scheme: reference.scheme, scale, ...compare(a, b, crop, cropB) };
    if (finding.pixels > 0) differing++;
    if (finding.gaps === 0) continue;
    findings.push(finding);
    if (!worst || finding.gaps > worst.finding.gaps) worst = { finding, crop, cropB };
  }
  // One picture for each story, state and scheme: its worst corner.
  if (worst) {
    worst.finding.crop = `crops/${slug(`${reference.story}-${reference.state}-${reference.scheme}-${scale}x-${worst.finding.corner}`)}.png`;
    await writeCrop(join(out, worst.finding.crop), a, b, worst.crop, worst.cropB);
  }
}

const budgets = readKnown(resolve(values.known));
mkdirSync(join(work, "shots"), { recursive: true });
const probe = await buildAll();
const findings: CornerFinding[] = [];
/** The stories whose corners were compared, by scale. */
const judged = new Map<number, Set<string>>();
let measured = 0;
/** Corners that differ from the reference by any pixel, most of them by antialiasing a person cannot see. */
let differing = 0;
let engineVersion = "", os = "", against = "";
for (const requested of scales) {
  // The engine's own corner-shape is the reference where it has one; the fallback is then forced in the same engine.
  const own = await sweep(engine, requested, ["own", values["noise-check"] ? "again" : "fallback"]);
  ({ engineVersion, os } = own);
  if (own.native) {
    against = "its own corner-shape";
    for (const [key, shot] of own.shots) if (key.endsWith(" own")) {
      const fallback = own.shots.get(key.replace(/ own$/, values["noise-check"] ? " again" : " fallback"));
      // One engine lays the page out the same both times, so both pictures are cropped at the reference's boxes.
      if (fallback) await judgeShot(shot, { ...fallback, corners: shot.corners }, own.scale);
    }
    continue;
  }
  // An engine without corner-shape, such as an older system WKWebView, draws the fallback itself. Playwright's WebKit,
  // which has corner-shape, draws the reference at the same scale.
  against = "Playwright's WebKit's corner-shape";
  const pictured = new Set([...own.shots.values()].map((shot) => `${shot.story} ${shot.state} ${shot.scheme}`));
  const reference = await sweep("webkit", own.scale, ["own"], pictured);
  if (!reference.native) throw new Error(`Neither ${engine} nor Playwright's WebKit ${reference.engineVersion} draws corner-shape, so there is no reference.`);
  for (const [key, shot] of reference.shots) {
    const test = own.shots.get(key);
    if (test) await judgeShot(shot, test, own.scale);
  }
}

const line = (f: CornerFinding) => `| ${f.story} | \`${f.element}\` | ${f.corner} | ${f.state} | ${f.scheme} | ${f.scale}x | ${f.gaps} | ${f.pixels} | ${f.most} | ${f.crop ? `[crop](${f.crop})` : ""} |`;
const table = (rows: CornerFinding[]) => ["| Story | Element | Corner | State | Scheme | Scale | Gaps | Pixels | Most | Crop |", "| --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |", ...rows.map(line)].join("\n");
const knownPath = resolve(values.known);
const found = totals(findings);
// The budgets are read after they are written, so a run with --write-known passes against its own totals.
if (values["write-known"]) writeKnown(knownPath, engine, judged, found);
const known = readKnown(knownPath);
const verdict = judgeKnown(known, engine, judged, found);
const pass = verdict.over.length === 0;
const budgetRow = (r: Verdict["over"][number]) => `| ${r.story} | ${r.scale}x | ${r.gaps} | ${r.budget} |`;
const budgetTable = (rows: Verdict["over"]) => ["| Story | Scale | Gap pixels | Budget |", "| --- | --- | ---: | ---: |", ...rows.map(budgetRow)].join("\n");
const md = [
  `## Ouro Feel corners: ${pass ? "pass" : "fail"}`,
  "",
  `${engine} ${engineVersion} on ${os}: ${measured} squircle corners measured, ${findings.length} show a gap against ${against} (background inside its edge, a seam, or an edge more than one device pixel off), ${findings.reduce((sum, f) => sum + f.gaps, 0)} gap pixels in all; ${differing} differ by more than ${CHANNEL}/255 in any pixel.`,
  "",
  verdict.over.length ? `Over their budget in \`${values.known}\` (a story it does not list has none): fix the corners, or, for a gap the fallback cannot close, raise the budget with the reason in the pull request.\n\n${budgetTable(verdict.over)}\n` : "",
  verdict.under.length ? `Under their budget, which can come down (\`node feel/corners.mts --write-known\`):\n\n${budgetTable(verdict.under)}\n` : "",
  known.issue ? `The known gaps: ${known.reason} (ourostack/ouro-ui#${known.issue}).\n` : "",
  findings.length ? `The worst corner of each story, state and scheme, with its picture (all ${findings.length} are in corners-report.json):\n\n${table(findings.filter((f) => f.crop).slice(0, 300))}\n` : "",
].filter(Boolean).join("\n");
writeFileSync(join(out, "corners-report.json"), `${JSON.stringify({ engine, engineVersion, os, measured, differing, pass, over: verdict.over, under: verdict.under, findings }, null, 2)}\n`);
writeFileSync(join(out, "corners-report.md"), md);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, md, { flag: "a" });
console.log(md);
if (measured === 0) {
  console.error("No squircle corner was measured, so nothing was compared.");
  process.exitCode = 1;
} else process.exitCode = pass || values["report-only"] ? 0 : 1;
