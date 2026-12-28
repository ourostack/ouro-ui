import { readFileSync } from "node:fs";
const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
for (const a of report.attempts.filter((a) => a.interaction === "exercise")) {
  const full = (c) => c.click >= 1 && c.Enter >= 1 && c.Space >= 1;
  const names = Object.entries(a.controls ?? {});
  const more = names.filter(([n]) => /^[^⇢]*⇢[^⇢]*\[model-picker:more-models\]⇢[^⇢]*\[model-picker:option\](:\d+)?$/.test(n));
  const effort = names.filter(([n]) => n.includes("effort-option"));
  const joined = names.filter(([n]) => /\[model-picker:list\]:0>div:0>[^⇢>]*\[model-picker:option\]:3$/.test(n));
  const good = !a.error && a.incomplete.length === 0 && more.length === 3 && effort.length === 3 && joined.length === 1 && [...more, ...effort, ...joined].every(([, c]) => full(c));
  if (!a.story.startsWith("feel-reach")) console.log(`\nVERDICT ${good ? "PASS" : "FAIL"}`);
  console.log(`\n**${a.story} ${a.engine} ${a.motion}** ${a.ms} ms; More models options in full ${more.filter(([, c]) => full(c)).length}/${more.length}; Effort options in full ${effort.filter(([, c]) => full(c)).length}/${effort.length}; error ${a.error ?? "none"}\n`);
  for (const [n, c] of a.story.startsWith("feel-reach") ? names : [...more, ...effort, ...joined]) console.log(`- ${n} ${JSON.stringify(c)}`);
  for (const line of a.incomplete) console.log(`- INCOMPLETE ${line}`);
}
