import { readFileSync, writeFileSync } from "node:fs";
import { lowered, totalsChanged, withOverrides } from "./motion-actions.mjs";
const read = (name) => JSON.parse(readFileSync(`out/${name}.json`, "utf8"));
const [old, main, mine] = ["old", "main", "new"].map(read);
const views = ["shared", "chromium", "webkit"];
const view = (b, v) => (v === "shared" ? b.stories : withOverrides(b.stories, b.engines ?? {}, v));
let text = "";
for (const [title, a, b] of [["old to main", old, main], ["main to new", main, mine], ["old to new", old, mine]]) for (const v of views) {
  const low = lowered(view(a, v), view(b, v));
  const totals = totalsChanged(view(a, v), view(b, v));
  const falls = totals.filter((t) => t.after < t.before);
  text += `## ${title}, ${v}: ${low.length} controls lowered, ${falls.length} totals fell, ${totals.length - falls.length} rose\n`;
  text += falls.map((t) => `FALL ${v} ${t.key} ${t.action} ${t.before} -> ${t.after}`).join("\n") + "\n";
  if (title === "main to new") text += low.map((l) => `LOW ${v} ${l}`).join("\n") + "\n";
}
writeFileSync("out/ab.log", text);
console.log(text.split("\n").filter((l) => l.startsWith("##")).join("\n"));
