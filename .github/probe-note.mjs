// Shows a log's telling lines as an annotation, which a public run page prints without a sign-in.
import { appendFileSync, readFileSync } from "node:fs";
const [, , title, file] = process.argv;
const text = readFileSync(file, "utf8").replace(/\u001b\[[0-9;]*m/g, "");
const lines = text.split("\n").filter((l) => l.trim());
const telling = lines.filter((l) => /✓|✘|FAIL|×|Tests |Test Files|passed|failed|flaky|AssertionError|Error:|surviv|Survived|mutants|score|unmeasured|incomplete|lost|->|fell/i.test(l));
const body = [...telling.slice(0, 45), "-- end --", ...lines.slice(-10)].join("\n").slice(0, 3800);
console.log(`::notice title=${title}::${body.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${title}\n\n\`\`\`\n${body}\n\`\`\`\n`);
