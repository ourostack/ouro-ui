import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { holdLastWords } from "../../registry/ouro/check/hold-words.ts";
import { dir, run } from "./kit.mts";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

describe("Ouro check's hold-words", () => {
  test("a block ends on two words held together, across inline tags, a line break in the source and the space after it", () => {
    for (const [html, held] of [
      ["<p>Now it sees the screen.</p>", "<p>Now it sees the&nbsp;screen.</p>"],
      ['<li class="x">Read <a href="/x">the whole <em>story</em></a>.</li>', '<li class="x">Read <a href="/x">the whole&nbsp;<em>story</em></a>.</li>'],
      ["<P>\n  Now it sees the\n  screen.\n</P>", "<P>\n  Now it sees the&nbsp;screen.\n</P>"],
      ["<ul><li>Now it sees the screen.</li><li>Short one</li></ul>", "<ul><li>Now it sees the&nbsp;screen.</li><li>Short one</li></ul>"],
      ["<blockquote><p>Now it sees the screen.</p></blockquote>", "<blockquote><p>Now it sees the&nbsp;screen.</p></blockquote>"],
      ["<p>Run <code>a b</code> to see it &amp; stop.</p>", "<p>Run <code>a b</code> to see it &amp;&nbsp;stop.</p>"],
      ["<p>It costs a < b here</p>", "<p>It costs a < b&nbsp;here</p>"],
      // 24 characters is the longest pair held, and an entity is one of them.
      ["<p>It has real abcdefghij&amp; abcdefghijkl</p>", "<p>It has real abcdefghij&amp;&nbsp;abcdefghijkl</p>"],
    ] as const) {
      assert.equal(holdLastWords(html), held);
      assert.equal(holdLastWords(held), held, "a second run changes nothing");
    }
  });

  test("a few words, a long pair, a break of the writer's own, code, headings, scripts, comments and islands are left alone", () => {
    for (const html of [
      "<p>Read the story</p>",
      "<p></p>",
      "<p>It has real abcdefghijkl abcdefghijkl</p>",
      "<p>Now it sees<br>the <br>screen.</p>",
      "<p>To see all of it, run <code>npm test</code></p>",
      "<p>Now it sees the&#160;screen.</p>",
      "<p>Now it sees the <i> </i>screen.</p>",
      "<h2>Now it sees the screen.</h2>",
      "<pre><p>Now it sees the screen.</p></pre>",
      '<script>x = "<p>Now it sees the screen.</p>"</script>',
      "<!-- <p>Now it sees the screen.</p> -->",
      "<astro-island><p>Now it sees the screen.</p></astro-island>",
      "<p>Now it sees the screen.",
    ])
      assert.equal(holdLastWords(html), html);
  });

  test("the hold-words command changes a folder's HTML in place, says how much, and changes nothing the second time", async () => {
    const site = dir("hold-words");
    mkdirSync(join(site, "about"));
    mkdirSync(join(site, "node_modules"));
    const page = "<p>Now it sees the screen.</p><p>And it runs the tools.</p>";
    for (const name of ["index.html", "about/index.html", "node_modules/index.html", "notes.txt"]) writeFileSync(join(site, name), page);
    writeFileSync(join(site, "404.html"), "<p>Not found</p>");
    const first = await run(["hold-words", site, join(site, "index.html")]);
    assert.equal(first.code, 0);
    assert.match(first.out, /Held the last two words together in 4 block\(s\) of 2 file\(s\), of 3 read\./);
    const held = "<p>Now it sees the&nbsp;screen.</p><p>And it runs the&nbsp;tools.</p>";
    for (const [name, text] of [["index.html", held], ["about/index.html", held], ["node_modules/index.html", page], ["notes.txt", page]] as const) assert.equal(readFileSync(join(site, name), "utf8"), text, name);
    assert.match((await run(["hold-words", site])).out, /in 0 block\(s\) of 0 file\(s\), of 3 read/);

    const missing = await run(["hold-words", "missing"], { cwd: site });
    assert.equal(missing.code, 2);
    assert.match(missing.err, /missing.* is not a folder or a file/);
  });
});
