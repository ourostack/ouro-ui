import { readFileSync } from "node:fs";
import { compile } from "tailwindcss";
import { comments } from "./source-rules.mjs";
import { treeFiles } from "./tree.mjs";

// Tailwind's scanner reads every word of the files it scans, comments included, so a comment word
// that is also a utility's name (`antialiased`, `outline`, `table`) compiles into the CSS of every
// page and every app that scans the file. A word used as a class somewhere costs nothing more; one
// that only a comment spells is a rule nothing applies. ourostack/ouro-ui#5570.

/** The shipped runtime sources Tailwind scans for the site and for apps: registry and site code, no tests, stories or specs. */
export function scannedFiles(root = ".") {
  const runtime = (path) => /\.(tsx?|mts)$/.test(path) && !/\.(test|test-d|stories)\.tsx?$|\.spec\.ts$|(^|\/)(e2e|testing)\//.test(path);
  return [
    ...treeFiles(`${root}/registry/ouro`).filter(runtime).map((path) => `registry/ouro/${path}`),
    ...treeFiles(`${root}/site/src`).filter(runtime).map((path) => `site/src/${path}`),
  ];
}

/** The words the site's stylesheet keeps out of its build with `@source not inline("{a,b,…}")`. */
export function excludedWords(css) {
  return new Set([...css.matchAll(/@source\s+not\s+inline\("\{(.*?)\}"\)/g)].flatMap((match) => match[1].split(",")));
}

// A comment's prose: an `@example` shows real class names on purpose, and a claim's check is a pattern, not prose.
const prose = (comment) => comment.split("@example")[0].replace(/@claim .*$/gm, "");
// Words as Tailwind would take them from prose: split on spaces and quotes, with sentence punctuation trimmed.
const words = (text) => text.split(/[\s"'`]+/).map((word) => word.replace(/^[(*/]+|[.,;:!?)*/]+$/g, "")).filter((word) => /^[!-]?[a-z@[]/.test(word));
// Tokens a class name can be in code: anything between quotes, spaces, braces, brackets of calls and commas.
const tokens = (text) => text.split(/[\s"'`{}();,]+/);

const escape = (name) => name.replace(/^-?\d|[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);

/**
 * Words in the files' comments that Tailwind compiles to a rule, that no file uses outside a comment, and that `excluded`
 * does not keep out, each with the files whose comments spell it.
 *
 * @param {{ path: string, text: string }[]} files
 * @param {Set<string>} excluded
 */
export async function commentUtilities(files, excluded = new Set()) {
  const used = new Set();
  const spelled = new Map();
  for (const { path, text } of files) {
    const found = comments(path, text);
    let code = text;
    for (const comment of found) code = code.replace(comment, " ");
    for (const token of tokens(code)) used.add(token);
    for (const comment of found) {
      for (const word of words(prose(comment))) {
        if (!spelled.has(word)) spelled.set(word, new Set());
        spelled.get(word).add(path);
      }
    }
  }
  const candidates = [...spelled.keys()].filter((word) => !used.has(word) && !excluded.has(word));
  const compiler = await compile(`${readFileSync(new URL("../node_modules/tailwindcss/theme.css", import.meta.url), "utf8")}\n@tailwind utilities;`);
  const css = compiler.build(candidates);
  return candidates
    .filter((word) => new RegExp(`\\.${escape(word).replace(/[\\[\]().*+?^$|]/g, "\\$&")}(?=[\\s{:,])`).test(css))
    .sort()
    .map((word) => ({ word, files: [...spelled.get(word)].sort() }));
}
