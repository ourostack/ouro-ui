// Ouro UI's bar, for every agent that works in a repository Ouro Current keeps: a few lines in the repository's
// AGENTS.md, between markers, which each update brings in step with BAR, and the `the-bar` skill the block points at,
// which agents load when they scope or design and each update brings in step with Ouro UI's own copy. The rest of
// AGENTS.md is the repository's own and is never touched. A repository that wants its AGENTS.md left alone lists it
// under `ignore` in .github/ouro-current.json, which leaves the skill alone too; one with no AGENTS.md gets neither.

import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { URL } from "node:url";

export const AGENTS_PATH = "AGENTS.md";
/** The byte budgets ourostack's agents-md-budget.mjs holds AGENTS.md to, which the block's bytes move with. */
export const BUDGET_PATH = ".github/agents-md-budget.json";
/** Where agents' hosts (GitHub Copilot, Codex and others) look for a repository's skills, here and in each repository. */
export const SKILL_PATH = ".agents/skills/the-bar/SKILL.md";
export const SKILL = readFileSync(new URL(`../../${SKILL_PATH}`, import.meta.url), "utf8");
const START = "<!-- ouro-ui:bar -->";
const END = "<!-- /ouro-ui:bar -->";

export const BAR = [
  "**The bar, for people and agents alike** ([design craft](https://ui.ouroboros.bot/docs/design-craft/#the-bar)): would the people who made the Mac and the iPhone ship it? Whenever you scope or design something a person or an agent meets (a screen, a menu, a setting, a command, an action, a tool, a line of output):",
  "",
  "1. Start from the jobs people do, in their words. Read a reference product's items, a service's functions or an API's fields as evidence of jobs, never as the list to build.",
  "2. Make the first cut restraint: for each thing, name the job it serves and ask what breaks if it goes; if nothing does, leave it out and say why. Give each job one way in, not one per item or function, and extend the one that exists before adding another.",
  "3. Build what is left well, the basics people use daily among it, for the person and for agents, with a result that says what it did.",
  "4. Write how fresh people or fresh agents doing a real job will prove it, and rerun them after each small change.",
  `5. Before you show a scope or design, follow the [\`the-bar\` skill](${SKILL_PATH}): a fresh agent that didn't write it checks every item against these steps, and you fix what it finds.`,
  "6. Never write a page's own layout: start from [Ouro UI's start](https://ui.ouroboros.bot/docs/installing/#start-a-new-app), whose page brings its column, margins and type, and give it your brand through tokens. Before you open a pull request, run [Ouro check](https://ui.ouroboros.bot/docs/guardrails/#the-screen-check) on every page you touched, at a phone's sizes first, and fix what it finds instead of waiving it.",
].join("\n");

/** The owners whose new apps start with ourostack's defaults. Any other owner's repository gets the bar alone. */
const OURS = new Set(["ourostack", "spoonjoy", "arimendelow"]);

/** In our repositories only: agents read AGENTS.md but not every page it links, so the pointer itself is here (ourostack/.github#1106). */
export const NEW_APP =
  "**Asked to create a new app, site or service, separate from this repository's own?** Open [what a new app starts with](https://github.com/ourostack/.github/blob/main/agents/new-app-stack.md) before you answer. In your first reply, name the choices it lists and say which of them, if any, it marks as still open, even if you also have to ask what the app does or where it goes; leave out only the parts you know it won't have. A new app doesn't take this repository's stack by default. Running, changing or splitting up what is already here isn't a new app.";

const blockFor = (owner) => `${START}\n${BAR}${OURS.has(owner?.toLowerCase()) ? `\n\n${NEW_APP}` : ""}\n${END}`;

/**
 * AGENTS.md with the block in step: replaced where its markers are; otherwise added after the paragraph that points at
 * ourostack's "Interfaces follow Ouro UI" rule, which it belongs beside, or at the end. Null when it is already in step.
 */
export function withBar(text, owner) {
  const block = blockFor(owner);
  const start = text.indexOf(START);
  const end = start === -1 ? -1 : text.indexOf(END, start);
  if (end !== -1) {
    const next = text.slice(0, start) + block + text.slice(end + END.length);
    return next === text ? null : next;
  }
  const lines = text.split("\n");
  let at = lines.findIndex((line) => line.includes("interfaces-follow-ouro-ui"));
  if (at === -1) return `${text.replace(/\s*$/, "")}\n\n${block}\n`;
  while (at + 1 < lines.length && lines[at + 1].trim() !== "") at++;
  lines.splice(at + 1, 0, "", block);
  return lines.join("\n");
}

/** The files and notes that bring AGENTS.md's block and the skill in step, with its byte budget moved by what the block adds. */
export async function agentsBar(read, owner) {
  const text = await read(AGENTS_PATH);
  if (text === null) return { files: {}, notes: [] };
  const files = {};
  const notes = [];
  const next = withBar(text, owner);
  if (next !== null) {
    files[AGENTS_PATH] = next;
    notes.push("Brings Ouro UI's bar for people and agents into `AGENTS.md`, between `ouro-ui:bar` markers that Ouro Current keeps in step; to leave `AGENTS.md` alone, add it to `ignore` in `.github/ouro-current.json`.");
    const budgetText = await read(BUDGET_PATH);
    const budgets = budgetText === null ? null : JSON.parse(budgetText);
    if (typeof budgets?.[AGENTS_PATH] === "number") {
      budgets[AGENTS_PATH] += Buffer.byteLength(next) - Buffer.byteLength(text);
      files[BUDGET_PATH] = `${JSON.stringify(budgets, null, 2)}\n`;
      notes.push("Its budget in `.github/agents-md-budget.json` moves by the block's bytes alone, so the rest of the file keeps the room it had.");
    }
  }
  if ((await read(SKILL_PATH)) !== SKILL) {
    files[SKILL_PATH] = SKILL;
    notes.push(`Brings the \`the-bar\` skill to \`${SKILL_PATH}\`, which agents load when they scope or design and the bar in \`AGENTS.md\` points at; Ouro Current keeps it in step with Ouro UI's.`);
  }
  return { files, notes };
}
