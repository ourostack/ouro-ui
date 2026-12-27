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
      ["<p>Now it sees all the screen.</p>", "<p>Now it sees all the&nbsp;screen.</p>"],
      ['<li class="x">Read <a href="/x">nearly all of the <em>chapter</em></a>.</li>', '<li class="x">Read <a href="/x">nearly all of the&nbsp;<em>chapter</em></a>.</li>'],
      ["<P>\n  Now it sees all the\n  screen.\n</P>", "<P>\n  Now it sees all the&nbsp;screen.\n</P>"],
      ["<ul><li>Now it sees all the screen.</li><li>Short one</li></ul>", "<ul><li>Now it sees all the&nbsp;screen.</li><li>Short one</li></ul>"],
      ["<blockquote><p>Now it sees all the screen.</p></blockquote>", "<blockquote><p>Now it sees all the&nbsp;screen.</p></blockquote>"],
      ["<p>Run <code>a b</code> to see it &amp; stopped</p>", "<p>Run <code>a b</code> to see it &amp;&nbsp;stopped</p>"],
      ["<p>It costs just a < b tonight</p>", "<p>It costs just a < b&nbsp;tonight</p>"],
      // A > in an attribute, as Tailwind writes one, ends no tag; an icon, a comment and an unclosed block before it end no text.
      ['<p class="[&>a]:underline mt-2 flex text-sm">Now it sees all <b class="[&>svg]:size-4 inline">the screen.</b></p>', '<p class="[&>a]:underline mt-2 flex text-sm">Now it sees all <b class="[&>svg]:size-4 inline">the&nbsp;screen.</b></p>'],
      ["<!doctype html><p>Now it sees all the screen<svg><title>An arrow to follow</title><svg/><svg></svg></svg>.<!-- the end --></p>", "<!doctype html><p>Now it sees all the&nbsp;screen<svg><title>An arrow to follow</title><svg/><svg></svg></svg>.<!-- the end --></p>"],
      ["<p>Never closed<p>Now it sees all the screen.</p>", "<p>Never closed<p>Now it sees all the&nbsp;screen.</p>"],
      ["<p>Run <code>a</code></p><p>Now it sees all the screen.</p><p", "<p>Run <code>a</code></p><p>Now it sees all the&nbsp;screen.</p><p"],
      // The longest pair held is a word of 12 characters and one of 14, and an entity is one of them.
      ["<p>It has one real abcdefghijk&amp; abcdefghijklmn</p>", "<p>It has one real abcdefghijk&amp;&nbsp;abcdefghijklmn</p>"],
    ] as const) {
      assert.equal(holdLastWords(html), held);
      assert.equal(holdLastWords(held), held, "a second run changes nothing");
    }
  });

  test("a few words, a long pair, a break of the writer's own, code, headings, scripts, comments and islands are left alone", () => {
    for (const html of [
      "<p>Read the stories</p>",
      "<p>This can't be undone.</p>",
      "<p>Now it sees all the &amp;tale</p>",
      "<p></p>",
      "<p>It has one real abcdefghijklm abcdefghijklmn</p>",
      "<p>It has one real abcdefghijkl abcdefghijklmno</p>",
      "<p>Now it sees all<br>the <br>screen.</p>",
      "<p>To see all of it, run <code>npm testing</code></p>",
      "<p>Now it sees all the&#160;screen.</p>",
      "<p>Now it sees all the <i> </i>screen.</p>",
      "<h2>Now it sees all the screen.</h2>",
      "<pre><p>Now it sees all the screen.</p></pre>",
      '<script>x = "<p>Now it sees all the screen.</p>"</script>',
      "<!-- <p>Now it sees all the screen.</p> -->",
      "<astro-island><p>Now it sees all the screen.</p></astro-island>",
      "<p>Now it sees all the screen.",
      "<p>Now it sees all the screen.<!-- never closed </p>",
      "<p>Now it sees all the screen.<script></p>",
      '<p>Now it sees all the screen.<b class="never closed</p>',
      "<p>Now it sees all the screen.<",
      "<p>Now it sees all <code>the screen</code></p>",
      "<p>Now it sees all the <astro-island>x</astro-island></p>",
      '<div data-html="<p>Now it sees all the screen.</p>"></div>',
      "<astro-island><astro-island></astro-island><p>Now it sees all the screen.</p></astro-island>",
      "<div>Now it sees all the screen.</div>",
    ])
      assert.equal(holdLastWords(html), html);
  });

  test("a file that never closes a tag, or has a comment after each of many blocks, is read in one pass", () => {
    const many = "<p>Now it sees all the screen.</p><!-- one -->".repeat(40_000);
    const started = performance.now();
    assert.equal(holdLastWords(many).split("&nbsp;").length, 40_001);
    for (const html of ["<p".repeat(200_000), "<!--".repeat(200_000), "<p>".repeat(200_000), "<svg>".repeat(200_000), `<p>${"x".repeat(400_000)}</p>`]) assert.equal(holdLastWords(html), html);
    // A tenth of a second on a laptop; looking for each tag's end more than once took minutes.
    assert.ok(performance.now() - started < 30_000);
  });

  test("the hold-words command changes a folder's HTML in place, says how much, and changes nothing the second time", async () => {
    const site = dir("hold-words");
    mkdirSync(join(site, "about"));
    mkdirSync(join(site, "node_modules"));
    const page = "<p>Now it sees all the screen.</p><p>And it runs all the terminal.</p>";
    for (const name of ["index.html", "about/index.html", "node_modules/index.html", "notes.txt"]) writeFileSync(join(site, name), page);
    writeFileSync(join(site, "404.html"), "<p>Not found</p>");
    mkdirSync(join(site, "folder.html"));
    // A page in another encoding: its é is one byte, which UTF-8 can't read, so it is left as it is and named.
    const latin = Buffer.from("<p>Now it sees all the caf\u00e9teria.</p>", "latin1");
    writeFileSync(join(site, "latin.html"), latin);
    const first = await run(["hold-words", site, join(site, "index.html")]);
    assert.equal(first.code, 0);
    assert.match(first.out, /Held the last two words together in 4 block\(s\) of 2 file\(s\), of 4 read\. Left alone, not UTF-8: .*latin\.html\./);
    const held = "<p>Now it sees all the&nbsp;screen.</p><p>And it runs all the&nbsp;terminal.</p>";
    for (const [name, text] of [["index.html", held], ["about/index.html", held], ["node_modules/index.html", page], ["notes.txt", page]] as const) assert.equal(readFileSync(join(site, name), "utf8"), text, name);
    assert.match((await run(["hold-words", site])).out, /in 0 block\(s\) of 0 file\(s\), of 4 read/);

    assert.deepEqual(readFileSync(join(site, "latin.html")), latin);

    // With every page readable, the summary ends at the count and names none left alone.
    assert.match((await run(["hold-words", join(site, "index.html")])).out, /in 0 block\(s\) of 0 file\(s\), of 1 read\.(?! Left alone)/);

    const missing = await run(["hold-words", "missing"], { cwd: site });
    assert.equal(missing.code, 2);
    assert.match(missing.err, /missing.* is not a folder or a file/);
  });
});
