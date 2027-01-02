// The Ouro Feel critic: a vision model reviews a recording's frames against Ouro's own design craft ("Judge a screen" in
// docs/guides/design-craft.md) and the defect classes in classes.json. It finds what no measure names yet; each class it
// confirms gets a deterministic Ouro Feel check (the class's `detector`), so the model only hunts for classes nothing
// guards. It never gates a merge: it takes minutes, so it runs beside a pull request's checks and posts what it finds.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import type { lookAtSite, readSite, SiteLook } from "./site.mts";

export interface DefectClass {
  id: string;
  title: string;
  ask: string;
  /** The deterministic check that guards the class, or null while nothing does. */
  detector: string | null;
  /** The part of the class the check guards, when it doesn't guard all of it: only a finding the model marks as that part has the detector. */
  detects?: string;
}

export interface Frame {
  id: string;
  source: string;
  input: string;
  file: string;
  atMs: number | null;
}

export interface Finding {
  flow: string;
  step: string;
  check: "critic";
  pass: false;
  class: string;
  suggestedClass?: string;
  title: string;
  measured: string;
  evidence: string;
  frame: number;
  frameAtMs?: number;
  frames: string[];
  fix?: string;
  confidence?: number;
  detector?: string;
}

interface Item {
  class?: unknown;
  title?: unknown;
  frames?: unknown;
  observation?: unknown;
  fix?: unknown;
  confidence?: unknown;
  suggestedClass?: unknown;
  detected?: unknown;
}

export interface Expectation {
  id: string;
  text: string;
}

interface Answer {
  id?: unknown;
  findings?: unknown;
  note?: unknown;
}

export type Model = (call: { prompt: string; images: string[]; cmd?: string | undefined; model?: string | undefined; timeoutMs?: number | undefined; code?: string | undefined }) => Promise<string>;

const here = fileURLToPath(new URL(".", import.meta.url));
export const CLASSES = (JSON.parse(readFileSync(join(here, "classes.json"), "utf8")) as { schema: string; classes: DefectClass[]; notDefects?: string[] });
/** What a website's review reports: somebody who arrives is let down. */
const VISITOR = "visitor-let-down";
const CLASS_IDS = new Set([...CLASSES.classes.map((c) => c.id), VISITOR]);
const VIDEO = /\.(mov|mp4|m4v|webm|mkv)$/i;
const IMAGE = /\.(jpe?g|png|webp)$/i;
const GUIDE = join(here, "../../docs/guides/design-craft.md");

/** Ouro's own principles for judging a screen, or a website, read from the design-craft guide, so there is one rubric. */
export function principles(guide = GUIDE, section = "Judge a screen"): string {
  const text = readFileSync(guide, "utf8");
  const start = text.indexOf(`## ${section}`);
  const end = text.indexOf("\n## ", start + 1);
  if (start < 0) throw new Error(`${guide} has no "${section}" section; the critic reads its principles from there`);
  return text
    .slice(start, end < 0 ? undefined : end)
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .trim();
}

/** The index and time, in ms, of a video's last decodable frame, read from the video itself; fails if it has none. */
function finalFrame(input: string, ffmpeg: string): { n: number; ms: number } {
  const r = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "info", "-i", input, "-map", "0:v:0", "-vf", "showinfo", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${input}: ${(r.stderr || r.error?.message || "").trim().split("\n").pop()}`);
  const last = [...(r.stderr ?? "").matchAll(/showinfo.*?\bn:\s*(\d+).*?pts_time:\s*([0-9.]+)/g)].at(-1);
  if (!last) throw new Error(`${input} has no decodable video frame`);
  return { n: Number(last[1]), ms: Math.round(Number(last[2]) * 1000) };
}

/** Frames from each input: a video keeps a frame wherever the picture changes by more than `scene` (0 to 1; 0 turns this off) and at least one every `everyMs` while it is still; the video's last frame is always kept, at its own time; a folder's images are taken in name order, with numbers in number order (2 before 10). */
export function collectFrames(inputs: string[], framesDir: string, { everyMs = 2000, scene = 0.02, width = 1600, ffmpeg = "ffmpeg", settleMs = 400 } = {}): Frame[] {
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });
  const frames: Frame[] = [];
  inputs.forEach((input, i) => {
    const source = `s${i + 1}`;
    if (statSync(input).isDirectory()) {
      readdirSync(input)
        .filter((f) => IMAGE.test(f))
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
        .forEach((f, n) => frames.push({ id: `${source}-f${String(n + 1).padStart(3, "0")}`, source, input, file: join(input, f), atMs: null }));
    } else if (VIDEO.test(input)) {
      const pattern = join(framesDir, `${source}-f%03d.jpg`);
      const gap = everyMs / 1000;
      const pick = scene > 0 ? `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${gap})+gt(scene,${scene})*gte(t-prev_selected_t,0.25)',showinfo` : `fps=1000/${everyMs},showinfo`;
      const r = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "info", "-y", "-i", input, "-vf", `${pick},scale='min(${width},iw)':-2`, "-fps_mode", "vfr", "-q:v", "3", pattern], { encoding: "utf8", maxBuffer: 1 << 28 });
      if (r.status !== 0) throw new Error(`ffmpeg could not read ${input}: ${(r.stderr || r.error?.message || "").trim().split("\n").pop()}`);
      const times = [...(r.stderr ?? "").matchAll(/showinfo.*?pts_time:\s*([0-9.]+)/g)].map((m) => Math.round(Number(m[1]) * 1000));
      const names = readdirSync(framesDir)
        .filter((f) => f.startsWith(`${source}-f`))
        .sort();
      const caught = names.map((f, n) => ({ file: join(framesDir, f), ms: times[n] ?? n * everyMs }));
      const final = finalFrame(input, ffmpeg);
      const take = (file: string, args: string[], ms: number) => {
        const r2 = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args, "-map", "0:v:0", "-frames:v", "1", "-q:v", "3", file], { encoding: "utf8" });
        if (r2.status !== 0 || !existsSync(file)) throw new Error(`ffmpeg could not read a frame of ${input}, at ${ms} ms`);
      };
      const have = new Set(caught.map((c) => c.ms));
      const extra: { file: string; ms: number }[] = [];
      // A change is caught on its first frame, which is mid-crossfade or mid-paint: a frame a beat later, once the picture has settled, sits beside it, so a one-frame flash is kept and the model also sees what a person sees. A settled time never passes the last frame.
      const want = scene > 0 && settleMs > 0 ? caught.map((c) => Math.min(c.ms + settleMs, final.ms)) : [];
      if ((caught.at(-1)?.ms ?? -1) < final.ms) want.push(final.ms);
      for (const ms of want) {
        if (have.has(ms)) continue;
        have.add(ms);
        const file = join(framesDir, `${source}-x${extra.length}.jpg`);
        if (ms >= final.ms) take(file, ["-i", input, "-vf", `select=eq(n\\,${final.n}),scale='min(${width},iw)':-2`, "-fps_mode", "vfr"], ms);
        else take(file, ["-ss", String(ms / 1000), "-i", input, "-vf", `scale='min(${width},iw)':-2`], ms);
        extra.push({ file, ms });
      }
      [...caught, ...extra]
        .sort((x, y) => x.ms - y.ms)
        .map((e, k) => {
          const tmp = join(framesDir, `${source}-g${k}.jpg`);
          renameSync(e.file, tmp);
          return { tmp, ms: e.ms };
        })
        .forEach((e, k) => {
          const id = `${source}-f${String(k + 1).padStart(3, "0")}`;
          const file = join(framesDir, `${id}.jpg`);
          renameSync(e.tmp, file);
          frames.push({ id, source, input, file, atMs: e.ms });
        });
    } else throw new Error(`${input} is not a video (${VIDEO.source}) or a folder of images`);
  });
  if (!frames.length) throw new Error("no frames to review");
  return frames;
}

/** Ordered batches per source; each repeats the last frame of the one before, so a transition on a seam is seen whole. */
export function batchFrames(frames: Frame[], size = 8): Frame[][] {
  if (!Number.isInteger(size) || size < 2) throw new Error(`--batch must be a whole number of at least 2, not ${size}`);
  const out: Frame[][] = [];
  for (const source of [...new Set(frames.map((f) => f.source))]) {
    const mine = frames.filter((f) => f.source === source);
    for (let at = 0; at < mine.length; at += size - 1) {
      out.push(mine.slice(at, at + size));
      if (at + size >= mine.length) break;
    }
  }
  return out;
}

export interface Reference {
  /** Approved pictures of how the app should look, attached before the frames. */
  images: string[];
  /** The team's decided rules, in words. */
  rules?: string | undefined;
}

const PLACE_PICTURE = /^place-(.+)\.(?:png|jpe?g|webp)$/i;

/** Approved pictures named place-<name>.png belong to that Place; the rest apply everywhere. */
export function splitReference(reference: Reference | undefined): { general: Reference | undefined; places: Map<string, string> } {
  const places = new Map<string, string>();
  const general: string[] = [];
  for (const f of reference?.images ?? []) {
    const m = PLACE_PICTURE.exec(basename(f));
    if (m?.[1]) places.set(m[1].toLowerCase(), f);
    else general.push(f);
  }
  return { general: reference ? { ...reference, images: general } : undefined, places };
}

export function placePrompt(batch: Frame[], places: string[]): string {
  const list = batch.map((f, i) => `${i + 1}. ${f.id}`).join("\n");
  return `Each attached image is a frame from a screen recording of one app. Say which Place of the app it shows. Places: ${places.join(", ")}. Use "other" when it is none of these (boot, sign-in, a dialog over nothing, a blank screen).
${list}
Answer with only a JSON array, no prose: [{"frame": "<frame id>", "place": "<one of the places or other>"}]`;
}

/** Frames grouped by the Place the model named for them; a frame it did not place goes to "other". */
export function groupByPlace(frames: Frame[], items: unknown[], places: string[]): Map<string, Frame[]> {
  const said = new Map<string, string>();
  for (const it of items) {
    const o = it as { frame?: unknown; place?: unknown };
    if (typeof o?.frame === "string" && typeof o.place === "string") said.set(o.frame, o.place.toLowerCase().trim());
  }
  const out = new Map<string, Frame[]>();
  for (const f of frames) {
    const p = said.get(f.id);
    const place = p && places.includes(p) ? p : "other";
    out.set(place, [...(out.get(place) ?? []), f]);
  }
  return out;
}

/** Where a batch sits in a longer run, so the model doesn't take the batch's ends for the run's; empty when the batch is the whole run, or its frames don't follow one another. */
export function whereInRun(batch: Frame[], frames: Frame[]): string {
  const run = frames.filter((f) => f.source === batch[0]?.source).map((f) => f.id);
  const from = run.indexOf(batch[0]?.id ?? "");
  if (from < 0 || batch.length === run.length || batch.some((f, i) => f.id !== run[from + i])) return "";
  const to = from + batch.length;
  return `These are frames ${from + 1} to ${to} of ${run.length} in one run.${from > 0 ? " It started before the first of them." : ""}${to < run.length ? " It goes on after the last of them." : ""}`;
}

export function promptFor(batch: Frame[], { note, where, craft = principles(), reference, place }: { note?: string | undefined; where?: string | undefined; craft?: string; reference?: Reference | undefined; place?: string | undefined } = {}): string {
  const classes = CLASSES.classes.map((c) => `- ${c.id}: ${c.title}. ${c.ask}${c.detects ? ` When ${c.detects}, add "detected": true to the item.` : ""}`).join("\n");
  const quiet = CLASSES.notDefects?.length ? `\nThese are not defects; do not report them:\n${CLASSES.notDefects.map((n) => `- ${n}`).join("\n")}\n` : "";
  const rules = reference?.rules ? `\nThe team's decided rules:\n${reference.rules.trim()}\n` : "";
  const refs = reference?.images.length
    ? `\nThe first ${reference.images.length} attached images (${reference.images.map((f, i) => `R${i + 1} ${basename(f)}`).join(", ")}) are the approved design, not frames to review. A frame that departs from them is a defect; never cite R images as frames.${place ? `\nEvery frame below shows the ${place} Place. Set each frame beside the approved picture of it and say what differs: what is where, what is missing, what takes the space, how things are grouped and labelled.` : ""}`
    : "";
  const list = batch.map((f, i) => `${i + 1}. ${f.id}${f.atMs === null ? "" : ` (${(f.atMs / 1000).toFixed(1)} s)`}`).join("\n");
  return `You are a design critic reviewing ordered frames from a screen recording of an app, as a person who made the Mac and the iPhone would. Look at every attached image, in order:
${list}
${where ? `\n${where}\n` : ""}${note ? `\nContext: ${note}\n` : ""}${refs}${rules}${quiet}
Judge by Ouro's design craft:

${craft}

Start from what the person was trying to do, and ask whether the screen made it easy. The incumbent's shape (the platform's own app for the job) is the starting point: where the app departs from it, the departure has to earn its place.

Report every distinct visual, layout, motion, information-architecture or interaction defect you can see, small ones too, but nothing a person would shrug at: if the app would be right to ship it, leave it out. Compare frames to catch what changes between them (things that jump, vanish, pop in, or lag). Frames are sampled when the picture changes, so some are caught mid-motion: a control whose marker sits one step behind the content it selects, or a pane half way in, is moving, not stuck. Call it a defect only if the next frame still shows it. The same goes for a crossfade between two places (two sidebars or headers drawn together, text of two screens overlapping), a panel or sidebar sliding open or shut, a row cut by the edge of the scrolling area it sits in, and a placeholder branch or build name from a sample setup. The capture's browser draws no blur behind a floating header, so text under a floating head (a calendar day head, a place head, a mail or chat band) shows faintly; the real window blurs it. That is not a defect. Name none of these. Judge cold-launch, boot and loading frames, from the first one, by the same bar as a settled screen: a loading skeleton on its own is not a defect, but words on it are (a status line saying the app is starting or loading, which the skeleton already says), and so is a skeleton shaped unlike the screen that replaces it. Use these classes; use "other" with a "suggestedClass" only when none fits:
${classes}

Answer with only a JSON array, no prose. Each item: {"class": "<id>", "title": "<short>", "frames": ["<frame id>", ...], "observation": "<what is wrong, with positions or text you read>", "fix": "<what a good app does>", "confidence": 0 to 1}. One item per distinct defect; cite only frame ids from the list; say only what you can see.`;
}

interface ReaderQuote {
  quote: string;
  why: string;
  /** On a confusing line: the reader would have done the wrong thing because of it, or still didn't know what it meant after every screen it was given. */
  stopped?: boolean;
  /** On a confusing line: a title, heading or button that, read first, gave the reader the wrong idea or none, even if the words under it put them right. */
  misled?: boolean;
  frames: string[];
}

interface ReaderAnswer {
  source: string;
  /** The frames this answer is about: the whole flow, or a part of one too long to read at once. */
  frames: string[];
  happened: string;
  confusing: ReaderQuote[];
  unnecessary: ReaderQuote[];
  /** Lines true only for now, each with what will make it wrong. */
  forNow: ReaderQuote[];
  /** Lines that don't agree with the rest of the one thing they belong to, such as a recipe's title and its ingredients. */
  disagree: ReaderQuote[];
  questions: string[];
}

/** A reader gets the flow, not the critic's rubric, references, notes or findings. */
export function readerPrompt(frames: Frame[], app = "an app", purpose = "its purpose is not specified", readerContext?: string, where = ""): string {
  const list = frames.map((f, i) => `${i + 1}. ${f.id}`).join("\n");
  return `You are somebody who uses ${app}, ${purpose}.${readerContext ? ` You are ${readerContext}.` : ""} You have never seen these screens and nobody has explained them. Look at every attached image in order:
${list}
${where ? `${where}\n` : ""}
Answer plainly, without praise:
1. What happened, in two sentences?
2. Quote every word or line that is odd, confusing, or that you had to read twice, and say why. Mark it stopped if you'd have done the wrong thing because of it, even if a later screen put you right, or if you still don't know what it means after seeing every screen here. A line you worked out before it could mislead you is not stopped.${where ? " You have only part of the run, so don't mark a line stopped when a screen you weren't given could explain it." : ""} Mark it misled if it's the title of a screen or card, a heading or a button, and when you'd read only that line you took it to be about something else, or couldn't tell what it was about, even though the words under it put you right: people read the title and the buttons first, and often nothing else. A name, a joke or a playful line isn't misled when your first idea of it was right, or when it only made you smile or pause.
3. Quote every line, switch or label that could be deleted with nothing lost, and say why. Then look for whatever the app put in front of you that you didn't open it for: a card, a question, a notice, a banner. If it had never been there, would you miss it? Quote the title of each one you wouldn't, and say what it stood in front of.
4. What would you wonder that the screens do not answer?
5. Quote every line that only says how things stand for now, which its own makers already expect to change: what's coming, what isn't ready yet, which version this is, where something has got to. For each, say what will make it wrong. Leave out anything that would need somebody else to change something, or the makers to change their minds. Leave out what changes as people use it, such as a list that's empty until something is added, a count, or a message that something is loading. If there are none, just say none.
6. When these screens show one whole thing, such as a recipe, an order or a trip, go back over all of it at once: its title, its parts, its steps, its totals and its notes. Quote every line that the rest of it doesn't bear out, and say what's missing or different: something the title or a note promises that no part or step has, something a step uses that isn't among the parts, a part no step uses, or two amounts, times or names that can't both be right. Go by what is written, not by what you think a good one would have: a total that adds up is right even if you'd expect more, something only suggested or optional needn't be among the parts, and different words for the same thing agree.${where ? " You have only part of the run, so don't say something is missing when it could be on a screen you weren't given." : ""}

Do not invent problems: leave a list empty when nothing belongs there. Give every quote the frames it's on, and cite only the listed frames. Answer with only a JSON array containing one object: [{"happened":"<two sentences>","confusing":[{"quote":"<exact words>","why":"<why>","stopped":<true or false>,"misled":<true or false>,"frames":["<frame id>"]}],"unnecessary":[{"quote":"<exact words>","why":"<why>","frames":["<frame id>"]}],"questions":["<question>"],"for_now":[{"quote":"<exact words>","why":"<what will make it wrong>","frames":["<frame id>"]}],"disagree":[{"quote":"<exact words>","why":"<what doesn't bear it out>","frames":["<frame id>"]}]}]. An empty list is how you say none.`;
}

function readerAnswer(items: unknown[] | null, frames: Frame[]): Omit<ReaderAnswer, "source" | "frames"> | null {
  if (!items || items.length !== 1 || !items[0] || typeof items[0] !== "object") return null;
  const item = items[0] as Record<string, unknown>;
  const ids = new Set(frames.map((f) => f.id));
  const quotes = (value: unknown): value is ReaderQuote[] => Array.isArray(value) && value.every((q) =>
    q && typeof q === "object" && typeof q.quote === "string" && q.quote.trim() && typeof q.why === "string" && q.why.trim()
    && Array.isArray(q.frames) && q.frames.length > 0 && q.frames.every((id: unknown) => typeof id === "string" && ids.has(id)),
  );
  if (typeof item.happened !== "string" || !item.happened.trim() || !quotes(item.confusing) || !item.confusing.every((q) => typeof q.stopped === "boolean" && typeof q.misled === "boolean") || !quotes(item.unnecessary) || !quotes(item.for_now) || !quotes(item.disagree)
    || !Array.isArray(item.questions) || !item.questions.every((q) => typeof q === "string" && q.trim())) return null;
  return { happened: item.happened, confusing: item.confusing, unnecessary: item.unnecessary, forNow: item.for_now, disagree: item.disagree, questions: item.questions };
}

/** Asks about a whole website at once: who turns up, and where each of them is let down. */
export function sitePrompt({ pictures, left, dark }: SiteLook, { note, craft = principles(GUIDE, "Judge a website") }: { note?: string | undefined; craft?: string } = {}): string {
  const list = pictures.map((p, i) => `${i + 1}. ${p.id}: ${p.address}, "${p.title}", on a ${p.device}${p.dark ? " in dark mode" : ""}${p.cut ? ", cut off before its end" : ""}${p.device === "laptop" ? `\n   Links: ${p.links.join("; ")}` : ""}`).join("\n");
  const hosts = new Set(pictures.map((p) => new URL(p.address.split(",")[0] ?? p.address).host));
  return `Each attached picture is one page of a website, from its top to its end unless its line says it is cut off; don't say what a cut page lacks below that. A long page is cut into columns: read down the first, then down the next. In order:
${list}
${left.length ? `\nPages found and not pictured, so don't say what is on them: ${left.join(", ")}\n` : ""}${dark ? "" : "\nThe site looks the same in dark mode.\n"}${note ? `\nContext: ${note}\n` : ""}
You are not its designer or its critic. You are the people who arrive on it. Judge it this way:

${craft}

Report what really costs somebody who turns up. Take the visitors you listed one at a time, the rare one as seriously as the common one, and go through what each has to do from the page they land on. Before you keep a fault, finish this sentence as that visitor: "Because of this, I ...". Keep it when the honest ending is that you left without what you came for, did the wrong thing, went away believing something untrue that matters to you, couldn't tell the site was for you, lost your place or your way back, reached a page that has nothing for you to do next, had to get past what the site says about itself to reach what most people came for, or were shown a page plainly not meant for the screen you're holding. Drop it when the ending is only that you'd have liked more, would have put it another way, or found it a moment later. Drop what the site already answers one obvious step away, somebody it plainly isn't for, what is on a page you weren't shown, such as one outside the site that a button leads to, and taste. A drawing is a fault only when it stands in for the very thing people are deciding whether they want. Look at the whole before the parts, and put what costs people most first. Most sites that serve their visitors well have something you could still improve; that is not a fault. Such a site has no findings, and an empty list of them is a good answer.

Answer with only a JSON array, no prose. Its first item is what you saw as them, before you judge it: {"visitors": [{"who": "<who, and what brought them>", "came_for": "<what>", "first_screen": "<the page they land on, and what the top of it says to them>", "way_there": "<what they pass, page by page and how far down each, before they have it>", "leaves_with": "<what they really leave with>"}], "whole": {"starts_from": "<which of those visitors the first screen speaks to, which it doesn't, and what those have to pass>", "one_place": "<what stays and what changes in the name, menu and look between ${hosts.size > 1 ? `${[...hosts].join(" and ")}, and how somebody who crosses gets back` : "its pages"}>", "phone": "<how the pages use a phone's screen>", "laptop": "<how much of a laptop's width the text and pictures use, and what the rest is>"}}. Read that first item back: whatever in it costs one of them something is a fault to report, and whatever costs nobody anything is not. Then one item per distinct fault: {"class": "${VISITOR}", "title": "<short>", "frames": ["<picture id>", ...], "observation": "<who is let down, where, and what they see instead>", "cost": "<Because of this, I ...>", "fix": "<what would serve them>", "confidence": 0 to 1, how sure you are that the visitor it names really meets it}. Cite only picture ids from the list, and say only what you can see.`;
}

/** The model's items from its text: a JSON array, bare or fenced, the last one in the text. */
export function parseItems(text: string): unknown[] | null {
  const fenced = [...String(text).matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1] ?? "");
  for (const candidate of [...fenced.reverse(), String(text)]) {
    const end = candidate.lastIndexOf("]") + 1;
    // The Copilot CLI may print an answer more than once, so an array may also start where another has just ended, the last first.
    const starts = [...candidate.matchAll(/(?<=\]\s*)\[/g)].map((m) => m.index).reverse();
    for (const start of [candidate.indexOf("["), ...starts]) {
      if (start < 0 || end <= start) continue;
      const body = candidate.slice(start, end);
      // It also hard-wraps its output, which puts line breaks inside strings; a break is a space.
      for (const attempt of [body, body.replace(/\s*\n\s*/g, " ")]) {
        try {
          const v: unknown = JSON.parse(attempt);
          if (Array.isArray(v)) return v;
        } catch {
          /* try the next */
        }
      }
    }
  }
  return null;
}

/** Runs the model once: `cmd` (a shell command; the prompt on stdin, the image paths in OURO_FEEL_CRITIC_IMAGES) or the Copilot CLI. With `code`, a folder, it runs there, and the Copilot CLI may read and search that folder; without it, the CLI has no tools. */
export const runModel: Model = ({ prompt, images, cmd, model, timeoutMs = 240000, code }) =>
  new Promise((done, fail) => {
    // COPILOT_ALLOW_ALL=true would trust the code's folder, and with it the hooks and tools its files set up.
    const env = { ...process.env, OURO_FEEL_CRITIC_IMAGES: images.join("\n"), ...(code ? { COPILOT_ALLOW_ALL: undefined } : {}) };
    const at = code ? { cwd: code } : {};
    const tools = code ? ["--no-custom-instructions", "--disallow-temp-dir", "--available-tools", "view", "grep", "glob"] : ["--available-tools", ""];
    const child = cmd
      ? spawn(cmd, { shell: true, env, ...at, stdio: ["pipe", "pipe", "pipe"] })
      : spawn(process.env["OURO_FEEL_COPILOT"] ?? "copilot", ["-p", prompt, "-s", "--no-ask-user", ...tools, ...(model ? ["--model", model] : []), ...images.flatMap((p) => ["--attachment", p])], { env, ...at, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      fail(new Error(`the model took over ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stdout?.on("data", (d) => {
      out += d;
    });
    child.stderr?.on("data", (d) => {
      err += d;
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      fail(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) done(out);
      else fail(new Error(`the model command exited ${code}: ${err.trim().replace(/\b(gh[a-z]_|github_pat_)\w+/g, "$1…").replace(/\s+/g, " ").slice(0, 600)}`));
    });
    if (cmd) {
      child.stdin?.on("error", () => {});
      child.stdin?.end(prompt);
    }
  });

/** Turns the model's items into findings, dropping (and counting) any that cite frames not in the batch or an unknown class. */
export function toFindings(items: unknown[], batch: Frame[], { flow = "recording" } = {}): { findings: Finding[]; rejected: number } {
  const byId = new Map(batch.map((f) => [f.id, f]));
  const findings: Finding[] = [];
  let rejected = 0;
  for (const raw of items) {
    const it = (raw ?? {}) as Item;
    const frames = (Array.isArray(it.frames) ? it.frames : []).filter((id): id is string => typeof id === "string" && byId.has(id));
    const cls = typeof it.class === "string" && (CLASS_IDS.has(it.class) || it.class === "other") ? it.class : null;
    const first = frames[0] === undefined ? undefined : byId.get(frames[0]);
    if (!cls || !first || typeof it.observation !== "string" || !it.observation.trim()) {
      rejected++;
      continue;
    }
    const known = CLASSES.classes.find((c) => c.id === cls);
    findings.push({
      flow,
      step: frames.join(","),
      check: "critic",
      pass: false,
      class: cls,
      ...(cls === "other" && it.suggestedClass ? { suggestedClass: String(it.suggestedClass) } : {}),
      title: String(it.title ?? known?.title ?? cls),
      measured: it.observation.trim(),
      evidence: first.file,
      frame: Number(first.id.match(/(\d+)$/)?.[1] ?? 0),
      ...(first.atMs === null ? {} : { frameAtMs: first.atMs }),
      frames,
      ...(it.fix ? { fix: String(it.fix) } : {}),
      ...(typeof it.confidence === "number" ? { confidence: it.confidence } : {}),
      ...(known?.detector && (!known.detects || it.detected === true) ? { detector: known.detector } : {}),
    });
  }
  return { findings, rejected };
}

/** The prompt that asks a model which findings cover each expectation; it judges from the findings' words, strictly. */
export function matchPrompt(findings: Finding[], expectations: Expectation[]): string {
  const f = findings.map((x, i) => `${i + 1}. [${x.class}] ${x.title}: ${x.measured}`).join("\n");
  const e = expectations.map((x) => `- ${x.id}: ${x.text}`).join("\n");
  return `A critic wrote the numbered findings below. For each expected defect, say which findings describe that same defect. A finding covers an expectation only when it names the defect itself, in its own words; a related or neighbouring defect does not count, and an expectation nothing covers gets an empty list. Answer with only a JSON array: [{"id": "<expectation id>", "findings": [numbers], "note": "<why, in a few words>"}], one item per expectation.

Expected defects:
${e}

Findings:
${f}`;
}

/** Whether an answer to matchPrompt has one item per expectation, each naming only findings that exist. */
export function matchesAll(answer: unknown[], expectations: Expectation[], findings: number): boolean {
  const left = new Set(expectations.map((e) => e.id));
  return answer.every((raw) => {
    const item = (raw ?? {}) as Answer;
    return typeof item.id === "string" && left.delete(item.id) && Array.isArray(item.findings)
      && item.findings.every((n) => /^\d+$/.test(String(n)) && Number(n) >= 1 && Number(n) <= findings);
  }) && !left.size;
}

/** Recall against an expectation list, from a model's answer to matchPrompt. */
export function recall(findings: Finding[], expectations: Expectation[], answer: unknown[] | null) {
  const byId = new Map((answer ?? []).map((a) => (a ?? {}) as Answer).filter((a) => typeof a.id === "string").map((a) => [a.id as string, a]));
  const used = new Set<number>();
  const results = expectations.map((e) => {
    const said = byId.get(e.id)?.findings;
    const nums = (Array.isArray(said) ? said : []).map((n) => (typeof n === "string" && /^\d+$/.test(n) ? Number(n) : n)).filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= findings.length);
    nums.forEach((n) => used.add(n));
    return { id: e.id, text: e.text, found: nums.length > 0, by: nums.map((n) => findings[n - 1]?.step ?? ""), findings: nums, note: byId.get(e.id)?.note };
  });
  const found = results.filter((r) => r.found).length;
  return { expected: results.length, found, recall: results.length ? found / results.length : 1, missed: results.filter((r) => !r.found), unmatchedFindings: findings.length - used.size, results };
}

export interface CritiqueOptions {
  inputs: string[];
  out?: string;
  everyMs?: number;
  /** Change between frames (0 to 1) that keeps a frame; 0 samples at a fixed rate. */
  scene?: number;
  /** Findings the model is less sure of than this (0 to 1) are set aside and counted. */
  minConfidence?: number;
  batchSize?: number;
  cmd?: string | undefined;
  model?: string | undefined;
  note?: string | undefined;
  /** The app's name, purpose and reader's situation, the only context the fresh reader receives. */
  app?: string | undefined;
  purpose?: string | undefined;
  /** A neutral description of who the reader is in this flow, not what to find. */
  readerContext?: string | undefined;
  reference?: Reference | undefined;
  expect?: Expectation[] | undefined;
  concurrency?: number;
  /** Seconds one model call may take before it is stopped and tried again. */
  timeoutS?: number;
  /** Tries per batch; a timeout or an unreadable answer is tried again, never dropped on the first miss. */
  attempts?: number;
  /** Milliseconds before a failed model command is tried again, twice as long each time. No request waits after one has used all its tries, until the model answers. */
  pauseMs?: number;
  flow?: string | undefined;
  models?: Model;
  /** Runs the fresh reader and nothing else: no design review, and no guide or reference is read. */
  only?: "reader";
  /** Takes a website's pictures; tests replace it. */
  look?: typeof lookAtSite;
  /** Reads a website's words; tests replace it. */
  read?: typeof readSite;
}

const isAddress = (input: string) => /^https?:\/\//.test(input);

/** Loaded only for a website, because it needs a browser installed and an app's recording doesn't. */
const openSite: typeof lookAtSite = async (...args) => (await import("./site.mts")).lookAtSite(...args);
const openPages: typeof readSite = async (...args) => (await import("./site.mts")).readSite(...args);

/** A batch whose every item was rejected got no usable answer, so it can't read as clean. */
function answered(r: { findings: Finding[]; rejected: number }, batch: number) {
  return r.findings.length === 0 && r.rejected > 0 ? { ...r, batch, error: `${r.rejected} items cited no frame shown or no listed class` } : { ...r, batch };
}

const words = (t: string) => new Set((t ?? "").toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
/** Share of the shorter title's words that the other title also has. */
function wordOverlap(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  const common = [...x].filter((w) => y.has(w)).length;
  return Math.min(x.size, y.size) ? common / Math.min(x.size, y.size) : 0;
}

/** One finding per defect: the same class on the same or neighbouring frames of one recording, or with nearly the same title anywhere in it, is one finding (kept at its best confidence), and findings below `minConfidence` are set aside. */
export function settle(findings: Finding[], minConfidence = 0.5): { kept: Finding[]; merged: number; lowConfidence: number } {
  const source = (f: Finding) => f.frames[0]?.split("-")[0] ?? "";
  const ranked = [...findings].sort((a, b) => (b.confidence ?? 1) - (a.confidence ?? 1));
  const kept: Finding[] = [];
  let merged = 0;
  let lowConfidence = 0;
  for (const f of ranked) {
    if ((f.confidence ?? 1) < minConfidence) {
      lowConfidence++;
      continue;
    }
    const n = (id: string) => Number(id.split("-f")[1]);
    const near = (k: Finding) => k.frames.some((a) => f.frames.some((b) => Math.abs(n(a) - n(b)) <= 1));
    const sameWords = (k: Finding) => wordOverlap(k.title, f.title) >= 0.6;
    const twin = kept.find((k) => k.class !== "other" && k.class === f.class && source(k) === source(f) && (near(k) || sameWords(k)));
    if (twin) {
      twin.frames = [...new Set([...twin.frames, ...f.frames])];
      merged++;
    } else kept.push({ ...f, frames: [...f.frames] });
  }
  return { kept: kept.sort((a, b) => a.frame - b.frame), merged, lowConfidence };
}

/** Asks for groups of findings that report the same defect, whatever their class or frames, and merges each group (within one recording; findings of different recordings never merge) into its most confident member. A bad answer merges nothing. */
export function mergeGroups(findings: Finding[], answer: unknown[] | null): { kept: Finding[]; merged: number } {
  const taken = new Set<number>();
  const groups: number[][] = [];
  for (const g of answer ?? []) {
    const ids = Array.isArray(g) ? g : (g as { ids?: unknown })?.ids;
    if (!Array.isArray(ids)) continue;
    const ok = [...new Set(ids.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < findings.length && !taken.has(i)))];
    if (ok.length < 2) continue;
    const bySource = new Map<string, number[]>();
    for (const i of ok) {
      const key = (findings[i] as Finding).frames[0]?.split("-")[0] ?? "";
      bySource.set(key, [...(bySource.get(key) ?? []), i]);
    }
    for (const part of bySource.values()) if (part.length >= 2) {
      groups.push(part);
      part.forEach((i) => taken.add(i));
    }
  }
  const drop = new Set<number>();
  for (const g of groups) {
    const best = g.reduce((a, b) => ((findings[b]?.confidence ?? 1) > (findings[a]?.confidence ?? 1) ? b : a));
    const keep = findings[best] as Finding;
    for (const i of g) if (i !== best) {
      keep.frames = [...new Set([...keep.frames, ...((findings[i] as Finding).frames)])];
      drop.add(i);
    }
  }
  return { kept: findings.filter((_, i) => !drop.has(i)), merged: drop.size };
}

export function dedupePrompt(findings: Finding[]): string {
  return `Below are numbered findings from a UI critic. Group the ones that report the same defect (the same thing wrong in the same place), even if worded differently, on different frames or filed under different classes. Do not group findings that are merely related. Answer only with a JSON array of groups, each an array of numbers, for example [[0,4],[2,7,9]]. Leave out findings that have no duplicate.\n\n${findings.map((f, i) => `${i}. [${f.class}] ${f.title}`).join("\n")}`;
}

/** Asks a model, trying again when it fails or its answer can't be read. */
export function caller({ out, models, cmd, model, timeoutS, attempts, pauseMs = 15000 }: { out: string; models: Model; cmd?: string | undefined; model?: string | undefined; timeoutS: number; attempts: number; pauseMs?: number }) {
  // A command that failed, at sign-in for one, often fails again at once. An answer that can't be read needs no wait.
  // Once a request has used all its tries, the next ones don't wait either, until the model answers again.
  let gaveUp = false;
  const ask: Model = async (request) => {
    const text = await models(request);
    gaveUp = false;
    return text;
  };
  const pause = async (attempt: number) => {
    if (attempt >= attempts) gaveUp = true;
    else if (!gaveUp) await sleep(pauseMs * 2 ** (attempt - 1));
  };
  const call = async (prompt: string, images: string[], file: string, whole: (items: unknown[]) => boolean = () => true) => {
    let last = "the model did not answer with a JSON array";
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const text = await ask({ prompt, images, cmd, model, timeoutMs: timeoutS * 1000 });
        mkdirSync(join(out, "raw"), { recursive: true });
        writeFileSync(join(out, "raw", file), text);
        const items = parseItems(text);
        if (items && whole(items)) return { items };
        if (items) last = "the model left out part of what it was asked for";
      } catch (e) {
        last = (e as Error).message;
        await pause(attempt);
      }
    }
    return { error: `${last} (after ${attempts} tries)` };
  };
  return { ask, pause, call };
}
export type Caller = ReturnType<typeof caller>;

/** Reviews inputs end to end and writes the critic's files to `out`. */
export async function critique({ inputs, out = "critic", everyMs, scene, batchSize = 8, minConfidence, cmd, model, note, app, purpose, readerContext, reference, expect, concurrency = 6, timeoutS = 240, attempts = 3, pauseMs = 15000, flow, only, models = runModel, look = openSite, read: readPages = openPages }: CritiqueOptions) {
  mkdirSync(out, { recursive: true });
  const clear = () => { for (const file of ["critic-findings.jsonl", "critic-report.json", "critic-summary.md", "reader-report.json", "reader-summary.md"]) rmSync(join(out, file), { force: true }); };
  // Before it reads anything, so a reader-only run that can't finish leaves no older clean result to be taken for its own.
  if (only) clear();
  if (only && inputs.some(isAddress)) throw new Error("--only reader goes with an app's recording; a website's one look already answers as its visitors, so leave --only out");
  if (inputs.some(isAddress) && !inputs.every(isAddress)) throw new Error("review a website's addresses and an app's recordings in separate runs");
  if (inputs.some(isAddress) && reference) throw new Error("a reference goes with an app's recording; a website is judged by its visitors, so leave --reference out");
  if (inputs.some(isAddress) && (app ?? purpose ?? readerContext) !== undefined) throw new Error("--app, --purpose and --reader go with an app's recording; a website's visitors are worked out from its pages, so put what they can't show in --note");
  const site = inputs.some(isAddress) ? await look(inputs, join(out, "frames")) : undefined;
  const frames = site ? site.pictures.map((p): Frame => ({ id: p.id, source: "site", input: p.address, file: p.file, atMs: null })) : collectFrames(inputs, join(out, "frames"), { ...(everyMs === undefined ? {} : { everyMs }), ...(scene === undefined ? {} : { scene }) });
  const craft = only ? "" : principles();
  const split = splitReference(reference);
  const placeNames = [...split.places.keys()];
  const { ask, pause, call } = caller({ out, models, cmd, model, timeoutS, attempts, pauseMs });
  const placeErrors: { batch: number | null; frames: string[]; error: string }[] = [];
  let jobs: { batch: Frame[]; reference: Reference | undefined; place?: string | undefined }[];
  if (only) jobs = [];
  else if (placeNames.length) {
    const tagBatches: Frame[][] = [];
    for (let at = 0; at < frames.length; at += 12) tagBatches.push(frames.slice(at, at + 12));
    const tagged: unknown[] = [];
    let t = 0;
    await Promise.all(
      Array.from({ length: Math.min(concurrency, tagBatches.length) }, async () => {
        while (t < tagBatches.length) {
          const i = t++;
          const b = tagBatches[i] ?? [];
          const r = await call(placePrompt(b, placeNames), b.map((f) => resolve(f.file)), `places-${String(i + 1).padStart(2, "0")}.txt`);
          if ("items" in r) {
            tagged.push(...r.items);
            const placed = new Set(r.items.map((it) => (it as { frame?: unknown })?.frame));
            const unplaced = b.filter((f) => !placed.has(f.id));
            if (unplaced.length) placeErrors.push({ batch: null, frames: unplaced.map((f) => f.id), error: "placing frames: the model named no Place for these frames, so they were judged without a Place picture" });
          } else placeErrors.push({ batch: null, frames: b.map((f) => f.id), error: `placing frames: ${r.error}` });
        }
      }),
    );
    jobs = [...groupByPlace(frames, tagged, placeNames)].flatMap(([place, group]) =>
      batchFrames(group, batchSize).map((batch) => {
        const picture = split.places.get(place);
        return { batch, place: picture ? place : undefined, reference: split.general && picture ? { ...split.general, images: [...split.general.images, picture] } : split.general };
      }),
    );
  } else jobs = (site ? [frames] : batchFrames(frames, batchSize)).map((batch) => ({ batch, reference }));
  let visitors: unknown[] | undefined;
  let whole: Record<string, string> | undefined;
  const batches = jobs.map((j) => j.batch);
  const results: { findings: Finding[]; rejected: number; error?: string; batch: number }[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, batches.length) }, async () => {
      while (next < batches.length) {
        const i = next++;
        const job = jobs[i];
        const batch = job?.batch ?? [];
        const flowName = flow ?? basename(batch[0]?.input ?? "recording");
        // A batch the model cannot answer (it times out or never gives JSON) is halved and each half reviewed, so one heavy batch leaves no hole in the review.
        const review = async (part: Frame[], file: string): Promise<{ findings: Finding[]; rejected: number; error?: string }> => {
          const prompt = site ? sitePrompt(site, { note }) : promptFor(part, { note, where: whereInRun(part, frames), craft, reference: job?.reference, place: job?.place });
          const images = [...(job?.reference?.images ?? []).map((f) => resolve(f)), ...part.map((f) => resolve(f.file))];
          const r = await call(prompt, images, file);
          if ("items" in r && site) {
            const seen = r.items as ({ visitors?: unknown[]; whole?: Record<string, string> } | null)[];
            visitors = seen.flatMap((it) => it?.visitors ?? []);
            whole = seen.find((it) => it?.whole)?.whole;
          }
          if ("items" in r) return toFindings(site ? r.items.filter((it) => !(it as { visitors?: unknown })?.visitors) : r.items, part, { flow: flowName });
          if (site || part.length < 2) return { findings: [], rejected: 0, error: r.error };
          const mid = Math.ceil(part.length / 2);
          const [first, second] = await Promise.all([review(part.slice(0, mid), file.replace(/\.txt$/, "a.txt")), review(part.slice(mid), file.replace(/\.txt$/, "b.txt"))]);
          const error = first.error ?? second.error;
          return { findings: [...first.findings, ...second.findings], rejected: first.rejected + second.rejected, ...(error ? { error: `${r.error}; ${error}` } : {}) };
        };
        const r = await review(batch, `batch-${String(i + 1).padStart(2, "0")}.txt`);
        results[i] = r.error ? { ...r, batch: i } : answered(r, i);
      }
    }),
  );
  const found = results.flatMap((r) => r.findings);
  // A website is judged in one answer, worst first, so it keeps that order, repeats nothing to merge, and keeps what the reader was less sure of.
  const sure = found.filter((f) => (f.confidence ?? 1) >= (minConfidence ?? 0.3));
  const settled = site ? { kept: sure, merged: 0, lowConfidence: found.length - sure.length } : settle(found, minConfidence);
  let findings = settled.kept;
  if (!site && findings.length > 1) {
    try {
      const grouped = mergeGroups(findings, parseItems(await ask({ prompt: dedupePrompt(findings), images: [], cmd, model, timeoutMs: timeoutS * 1000 })));
      findings = grouped.kept;
      settled.merged += grouped.merged;
    } catch {
      // The model pass is a refinement; without it the settled findings stand.
    }
  }
  const errors: { batch: number | null; frames: string[]; error: string }[] = [...placeErrors, ...results.flatMap((r) => (r.error ? [{ batch: r.batch, frames: (batches[r.batch] ?? []).map((f) => f.id), error: r.error }] : []))];
  // The pictures are judged visitor by visitor, which misses a fact two pages state differently, so the words are read once more, side by side.
  let words: { id: string; address: string; file: string }[] | undefined;
  let unread: string[] = [];
  let setAside: { title: string; why: string }[] = [];
  if (site) {
    try {
      const { comparePages, missing } = await import("./pages.mts");
      const { pages, left } = await readPages(inputs, join(out, "words"));
      const compared = await comparePages(pages, { call, note });
      words = pages.map(({ id, address, file }) => ({ id, address, file: relative(out, file) }));
      unread = [...left, ...compared.unread];
      ({ setAside } = compared);
      findings = [...findings, ...compared.findings];
      const error = missing({ ...compared, unread });
      if (error) errors.push({ batch: null, frames: [], error });
    } catch (e) {
      errors.push({ batch: null, frames: [], error: `reading the pages' words: ${(e as Error).message}` });
    }
  }
  const reader: ReaderAnswer[] = [];
  const readerErrors: typeof errors = [];
  // Read whole, because words make sense or not in order; a flow the model can't answer for is halved, like a batch.
  const read = async (part: Frame[], source: string, file: string): Promise<void> => {
    let error = "the model did not answer all six questions in the requested format";
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const text = await ask({ prompt: readerPrompt(part, app, purpose, readerContext, whereInRun(part, frames)), images: part.map((f) => resolve(f.file)), cmd, model, timeoutMs: timeoutS * 1000 });
        mkdirSync(join(out, "raw"), { recursive: true });
        writeFileSync(join(out, "raw", `${file}.txt`), text);
        const answer = readerAnswer(parseItems(text), part);
        if (answer) {
          reader.push({ source, frames: part.map((f) => f.id), ...answer });
          return;
        }
      } catch (e) {
        error = (e as Error).message;
        await pause(attempt);
      }
    }
    if (part.length < 2) {
      readerErrors.push({ batch: null, frames: part.map((f) => f.id), error: `fresh reader for ${source}, which left ${part.map((f) => f.id).join(", ")} unread: ${error} (after ${attempts} tries)` });
      return;
    }
    const mid = Math.ceil(part.length / 2);
    await read(part.slice(0, mid), source, `${file}a`);
    await read(part.slice(mid), source, `${file}b`);
  };
  // A website's one look already answers as its visitors.
  if (!site) for (const source of new Set(frames.map((f) => f.source))) await read(frames.filter((f) => f.source === source), source, `reader-${source}`);
  // Nothing else looks at a reader-only run's inputs, so one with no pictures in it is said, not passed over.
  if (only) for (const [i, input] of inputs.entries()) if (!frames.some((f) => f.source === `s${i + 1}`)) readerErrors.push({ batch: null, frames: [], error: `fresh reader: ${basename(input)} has no pictures, so nobody read it` });
  errors.push(...readerErrors);
  const rel = (p: string) => relative(out, p);
  // An answer that can't be read says nothing about what was found, so it is asked for again and then reported, never scored as a miss.
  const match = async (list: Finding[], whose: string, file: string): Promise<ReturnType<typeof recall> | null> => {
    if (!expect) return null;
    if (!list.length) return recall([], expect, null);
    let error = "";
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const text = await ask({ prompt: matchPrompt(list, expect), images: [], cmd, model, timeoutMs: timeoutS * 1000 });
        mkdirSync(join(out, "raw"), { recursive: true });
        writeFileSync(join(out, "raw", `${file}.txt`), text);
        const answer = parseItems(text);
        if (answer && matchesAll(answer, expect, list.length)) return recall(list, expect, answer);
        error = "the model did not match every expectation with a findings list";
      } catch (e) {
        error = (e as Error).message;
        await pause(attempt);
      }
    }
    errors.push({ batch: null, frames: [], error: `matching ${whose}expectations: ${error} (after ${attempts} tries)` });
    return null;
  };
  const scored = only ? null : await match(findings, "", "match-critic");
  const readerScored = site || readerErrors.length ? null : await match(
    reader.flatMap((r) => toFindings([...r.confusing, ...r.unnecessary, ...r.forNow, ...r.disagree].map((q) => ({ class: "other", title: q.quote, observation: q.why, frames: q.frames })), frames).findings),
    "reader ",
    "match-reader",
  );
  const report = {
    schema: only ? "ouro-feel-reader/0" : "ouro-feel-critic/0",
    ...(only ? { only } : {}),
    classes: CLASSES.schema,
    // Which input each source id stands for, by its file or folder name, so a report reads without the command line that
    // made it. The model never sees these: its prompts name frames by id only.
    sources: site ? { site: inputs.join(", ") } : Object.fromEntries([...new Map(frames.map((f) => [f.source, basename(f.input)]))]),
    frames: frames.map((f) => ({ id: f.id, source: f.source, file: rel(f.file), atMs: f.atMs, ...(site ? { address: f.input, cut: site.pictures.find((p) => p.id === f.id)?.cut } : {}) })),
    ...(site ? { visitors, whole, left: site.left, words, unread, setAside } : {}),
    batches: batches.length,
    findings: findings.length,
    merged: settled.merged,
    lowConfidence: settled.lowConfidence,
    rejected: results.reduce((n, r) => n + r.rejected, 0),
    incomplete: errors.length > 0,
    errors,
    reader,
    // Flows the reader was given a part at a time, so it never compared the whole of them.
    readInParts: [...new Set(reader.filter((r) => r.frames.length < frames.filter((f) => f.source === r.source).length).map((r) => r.source))],
    byClass: Object.fromEntries([...new Set(findings.map((f) => f.class))].sort().map((c) => [c, findings.filter((f) => f.class === c).length])),
    unguarded: [...new Set(findings.filter((f) => !f.detector).map((f) => f.class))].sort(),
    ...(scored ? { recall: scored } : {}),
    ...(readerScored ? { readerRecall: readerScored } : {}),
  };
  // Each kind of run replaces the other's files. A reader-only run's have no design fields: a count of no findings
  // there would read as a clean design review that nobody did.
  clear();
  if (only) {
    const design = new Set(["classes", "batches", "findings", "merged", "lowConfidence", "rejected", "byClass", "unguarded"]);
    const read = Object.fromEntries(Object.entries(report).filter(([field]) => !design.has(field)));
    writeFileSync(join(out, "reader-report.json"), `${JSON.stringify(read, null, 2)}\n`);
    writeFileSync(join(out, "reader-summary.md"), summary(report, findings));
    return { report, findings };
  }
  writeFileSync(join(out, "critic-findings.jsonl"), findings.map((f) => `${JSON.stringify({ ...f, evidence: rel(f.evidence) })}\n`).join(""));
  writeFileSync(join(out, "critic-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(out, "critic-summary.md"), summary(report, findings));
  return { report, findings };
}

function summary(report: { only?: "reader"; findings: number; frames: { id: string; source: string; address?: string }[]; visitors?: unknown[] | undefined; whole?: Record<string, string> | undefined; left?: string[]; words?: { id: string; address: string }[] | undefined; unread?: string[]; sources: Record<string, string>; readInParts: string[]; incomplete: boolean; errors: { error: string }[]; batches: number; reader: ReaderAnswer[]; recall?: ReturnType<typeof recall>; readerRecall?: ReturnType<typeof recall>; unguarded: string[] }, findings: Finding[]): string {
  const lines = [report.only ? `# Fresh reader only: ${report.frames.length} frames, not reviewed for design` : `# Critic: ${report.findings} findings from ${report.frames.length} frames`, ""];
  if (report.incomplete) lines.push(`**Incomplete:** ${report.errors.length} review errors (${report.errors.map((e) => e.error).join("; ")}). This is not a clean review.`, "");
  if (report.recall) lines.push(`Recall against the expectation list: ${report.recall.found} of ${report.recall.expected} (${(report.recall.recall * 100).toFixed(0)}%); ${report.recall.unmatchedFindings} findings matched no expectation. Missed: ${report.recall.missed.map((m) => m.id).join(", ") || "none"}.`, "");
  if (report.readerRecall) lines.push(`Fresh reader recall against the expectation list: ${report.readerRecall.found} of ${report.readerRecall.expected} (${(report.readerRecall.recall * 100).toFixed(0)}%); ${report.readerRecall.unmatchedFindings} observations matched no expectation. Missed: ${report.readerRecall.missed.map((m) => m.id).join(", ") || "none"}.`, "");
  if (report.unguarded.length) lines.push(`Classes no deterministic check guards yet: ${report.unguarded.join(", ")}.`, "");
  for (const v of (report.visitors ?? []) as { who?: string; came_for?: string; leaves_with?: string }[]) lines.push(`- ${v.who} came for ${v.came_for} and leaves with ${v.leaves_with}`);
  for (const [what, seen] of Object.entries(report.whole ?? {})) lines.push(`- ${what.replaceAll("_", " ")}: ${seen}`);
  if (report.left?.length) lines.push(`- Not looked at: ${report.left.join(", ")}`);
  if (report.unread?.length) lines.push(`- Words not read: ${report.unread.join(", ")}`);
  if (report.visitors) lines.push("");
  const page = (f: Finding) => (report.visitors ? ` on ${[...new Set(f.frames.map((id) => [...report.frames, ...(report.words ?? [])].find((x) => x.id === id)?.address))].join(" and ")}` : "");
  for (const f of findings) lines.push(`- **${f.class}**${report.visitors && (f.confidence ?? 1) < 0.5 ? " (less sure)" : ""}, ${f.step}${page(f)}${f.frameAtMs === undefined ? "" : ` (${(f.frameAtMs / 1000).toFixed(1)} s)`}: ${f.title}. ${f.measured}${f.fix ? ` Fix: ${f.fix}` : ""}`);
  for (const answer of report.reader) {
    const part = report.readInParts.includes(answer.source);
    lines.push("", `## Fresh reader: ${report.sources[answer.source] ?? answer.source}${part ? `, ${answer.frames[0]} to ${answer.frames.at(-1)}` : ""}`, "", answer.happened, "", "### Stopped the reader", "");
    const said = (q: ReaderQuote) => `- “${q.quote}” (${q.frames.join(", ")}): ${q.why}`;
    const stopped = answer.confusing.filter((q) => q.stopped);
    const misled = answer.confusing.filter((q) => q.misled && !q.stopped);
    const workedOut = answer.confusing.filter((q) => !q.stopped && !q.misled);
    lines.push(...(stopped.length ? stopped.map(said) : ["Nothing did."]), "", "### Title or button that gave the wrong idea", "", ...(misled.length ? ["Reword each one so it says what it's about without the words under it.", "", ...misled.map(said)] : ["None did."]));
    lines.push("", "### Doesn't agree with the rest", "", ...(part ? ["The reader had only part of this flow at a time, so nobody compared the whole of it.", ""] : []), ...(answer.disagree.length ? answer.disagree.map(said) : part ? [] : ["Nothing found."]));
    lines.push("", "### Took a second look", "", ...workedOut.map(said));
    lines.push("", "### Wouldn't be missed", "");
    for (const q of answer.unnecessary) lines.push(`- “${q.quote}” (${q.frames.join(", ")}): ${q.why}`);
    lines.push("", "### Questions", "");
    for (const q of answer.questions) lines.push(`- ${q}`);
    lines.push("", "### Only true for now", "");
    if (answer.forNow.length) lines.push("Take each line out, or have the page read it from where it changes. Leave a line the page already takes away by itself, and say so where you report this review.", "");
    for (const q of answer.forNow) lines.push(`- “${q.quote}” (${q.frames.join(", ")}): ${q.why}`);
  }
  return `${lines.join("\n")}\n`;
}

const USAGE = `usage: node feel/critic/critic.mts <videos, frame folders or a website's addresses> [--out critic] [--every seconds] [--batch frames] [--model name] [--cmd shell] [--expect file] [--note text] [--app name] [--purpose text] [--reader context] [--reference folder] [--rules file] [--scene change] [--min-confidence 0-1] [--workers n] [--timeout seconds] [--tries n] [--only reader]
exit: 0 nothing found, 1 findings, 2 bad input, 3 a batch got no usable answer`;

/** The command line: `node feel/critic/critic.mts`. Returns the exit code. */
export async function main(argv: string[], models: Model = runModel): Promise<number> {
  const flags: Record<string, string> = {};
  const inputs: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (a.startsWith("--")) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) {
        console.error(`--${a.slice(2)} needs a value.\n${USAGE}`);
        return 2;
      }
      flags[a.slice(2)] = v;
      i++;
    }
    else inputs.push(a);
  }
  const bad = Object.keys(flags).filter((f) => !["out", "every", "batch", "model", "cmd", "expect", "note", "app", "purpose", "reader", "reference", "rules", "workers", "timeout", "tries", "scene", "min-confidence", "only"].includes(f));
  if (!inputs.length || bad.length) {
    console.error(bad.length ? `unknown flag --${bad[0]}.\n${USAGE}` : `Name a recording, a folder of frames or a website's address to review.\n${USAGE}`);
    return 2;
  }
  const every = flags["every"] === undefined ? 1 : Number(flags["every"]);
  if (!(every > 0)) {
    console.error(`--every must be a number of seconds above 0.\n${USAGE}`);
    return 2;
  }
  const ranges: [string, number, number, boolean][] = [["workers", 1, 64, true], ["timeout", 1, 3600, false], ["tries", 1, 10, true], ["scene", 0, 1, false], ["min-confidence", 0, 1, false]];
  for (const [name, lo, hi, whole] of ranges) {
    const v = flags[name];
    if (v !== undefined && !(Number(v) >= lo && Number(v) <= hi && (!whole || Number.isInteger(Number(v))))) {
      console.error(`--${name} must be ${whole ? "a whole number" : "a number"} from ${lo} to ${hi}.\n${USAGE}`);
      return 2;
    }
  }
  if (flags["only"] !== undefined && flags["only"] !== "reader") {
    console.error(`--only takes "reader".\n${USAGE}`);
    return 2;
  }
  const design = ["batch", "note", "reference", "rules", "min-confidence"].find((f) => flags["only"] && flags[f] !== undefined);
  if (design) {
    console.error(`--${design} is for the design review, so it can't go with --only reader.\n${USAGE}`);
    return 2;
  }
  if (flags["rules"] && !flags["reference"]) {
    console.error(`--rules goes with --reference.\n${USAGE}`);
    return 2;
  }
  try {
    const { report } = await critique({
      inputs,
      out: flags["out"] ?? "critic",
      ...(flags["every"] ? { everyMs: Number(flags["every"]) * 1000 } : {}),
      ...(flags["batch"] ? { batchSize: Number(flags["batch"]) } : {}),
      ...(flags["scene"] !== undefined ? { scene: Number(flags["scene"]) } : {}),
      ...(flags["min-confidence"] !== undefined ? { minConfidence: Number(flags["min-confidence"]) } : {}),
      ...(flags["workers"] ? { concurrency: Number(flags["workers"]) } : {}),
      ...(flags["timeout"] ? { timeoutS: Number(flags["timeout"]) } : {}),
      ...(flags["tries"] ? { attempts: Number(flags["tries"]) } : {}),
      ...(flags["only"] ? { only: "reader" as const } : {}),
      model: flags["model"],
      cmd: flags["cmd"],
      note: flags["note"],
      app: flags["app"],
      purpose: flags["purpose"],
      readerContext: flags["reader"],
      reference: flags["reference"] ? { images: readdirSync(flags["reference"]).filter((f) => IMAGE.test(f)).sort().map((f) => join(flags["reference"] ?? "", f)), rules: flags["rules"] ? readFileSync(flags["rules"], "utf8") : undefined } : undefined,
      expect: flags["expect"] ? (JSON.parse(readFileSync(flags["expect"], "utf8")) as Expectation[]) : undefined,
      models,
    });
    const readerFindings = report.reader.reduce((n, r) => n + r.confusing.length + r.unnecessary.length + r.forNow.length + r.disagree.length + r.questions.length, 0);
    const stopped = report.reader.reduce((n, r) => n + r.confusing.filter((q) => q.stopped).length, 0);
    const misled = report.reader.reduce((n, r) => n + r.confusing.filter((q) => q.misled && !q.stopped).length, 0);
    const disagree = report.reader.reduce((n, r) => n + r.disagree.length, 0);
    console.log(`${report.incomplete ? "Incomplete, not a clean review: " : ""}${report.only ? "" : `${report.findings} critic findings and `}${readerFindings} reader observations (${stopped} stopped the reader, ${misled} gave the wrong idea at first, ${disagree} didn't agree with the rest${report.readInParts.length ? `; ${report.readInParts.map((id) => report.sources[id] ?? id).join(", ")} read in parts, so nobody compared the whole` : ""}) from ${report.frames.length} frames; wrote ${flags["out"] ?? "critic"}/${report.only ?? "critic"}-summary.md${report.recall ? `; critic recall ${report.recall.found} of ${report.recall.expected}` : ""}${report.readerRecall ? `; reader recall ${report.readerRecall.found} of ${report.readerRecall.expected}` : ""}`);
    if (report.incomplete) {
      console.error(`Incomplete: ${report.errors.length} review errors. Run again, or check --model and --cmd.`);
      return 3;
    }
    return report.findings || readerFindings ? 1 : 0;
  } catch (e) {
    console.error(`${(e as Error).message}\n${USAGE}`);
    return 2;
  }
}

// Not awaited here: a website's look loads pages.mts, which imports this file and would wait for it to end.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) void main(process.argv.slice(2)).then((code) => (process.exitCode = code));
