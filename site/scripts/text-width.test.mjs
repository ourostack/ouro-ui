import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { URL, fileURLToPath } from "node:url";
import { treeFiles } from "../../scripts/tree.mjs";

const src = fileURLToPath(new URL("../src", import.meta.url));

/** The boxes that keep a width of their own: a picture, or a panel of controls, never a page's running text. */
const kept = {
  "apple/apple.css .apple-angler": "a drawing",
  "apple/apple.css .apple-showcase:nth-child(2) > .apple-loop": "a recording, no wider than its own pixels",
  "apple/apple.css .apple-dots": "a grid of dots",
  "apple/feel-reins.css .reins-terminal": "a terminal the reader types in",
  "apple/feel-reins.css .reins-race": "two bars that race",
  "parts/parts.css .composed-stage": "a card as an app would show it",
  "components/story-world.css .story-world": "a scene",
  "voyage/stage/stage.css .stage-porthole": "the porthole",
  "voyage/voyage.css .site-hero-side": "the look switcher and the hand-off, beside the hero's words",
  "voyage/voyage.css .site-proof": "a grid of short facts",
  "components/container.tsx max-w-[79rem]": "the page itself",
};

/** Every width of 25rem or more, or in characters, that a file caps a box at: `selector` in CSS, the class in TSX. */
function caps(file, text) {
  if (!file.endsWith(".css")) return [...text.matchAll(/max-w-(?:prose|\[[^\]\s]*?(\d+(?:\.\d+)?)(ch|rem|px)[^\]\s]*\])|maxWidth: *["'`][^"'`]*?(\d+(?:\.\d+)?)(ch|rem)/g)].filter(([, a, unitA, b, unitB]) => wide(a ?? b, unitA ?? unitB)).map(([cap]) => cap);
  const found = [];
  const open = [];
  for (const [, selector, value, close] of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{|max-width:([^;{}]+)(?=[;}])|(\})/g)) {
    if (selector) open.push(selector.trim().replace(/\s+/g, " "));
    else if (close) open.pop();
    else if ([...value.matchAll(/(\d+(?:\.\d+)?)(ch|rem|px)/g)].some(([, size, unit]) => wide(size, unit))) found.push(open.findLast((name) => !name.startsWith("@")));
  }
  return found;
}
const wide = (size, unit) => size === undefined || unit === "ch" || Number(size) >= (unit === "px" ? 400 : 25);

test("no box on the site caps the width of its text: each one that keeps a width is a picture or a panel, and says so (#7319)", () => {
  const found = treeFiles(src)
    .filter((file) => /\.(css|tsx?)$/.test(file) && !/\.test\.tsx?$/.test(file))
    .flatMap((file) => caps(file, readFileSync(join(src, file), "utf8")).map((cap) => `${file} ${cap}`));
  assert.deepEqual([...new Set(found)].sort(), Object.keys(kept).sort(), "let the text flow: drop the max-width, or name the box in `kept` with what it holds");
});

test("a cap on a box's width is read from CSS and from TSX, and a media query's width is not one (#7319)", () => {
  assert.deepEqual(caps("a.css", "@media (max-width: 40rem) { .a { max-width: 60ch; } } .b { max-width: min(100%, 44rem) } .c { max-width: 18rem; } .d { max-width: none; }"), [".a", ".b"]);
  assert.deepEqual(caps("a.tsx", '<p className="max-w-prose"><p className="max-w-[65ch]"><p className="max-w-[12rem]"><p style={{ maxWidth: "46rem" }}>'), ["max-w-prose", "max-w-[65ch]", 'maxWidth: "46rem']);
});
