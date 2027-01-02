import {
  EARLY_ANSWER,
  EARLY_CONTROLS,
  EARLY_FIELDS,
  EARLY_PATIENCE,
  EARLY_POINTS,
  keepEarlyInput as keepSharedEarlyInput,
  earlyInputScript as buildEarlyInputScript,
  type EarlyInputOptions,
  type EarlyInputWindow,
} from "@/registry/ouro/lib/ouro/early-input";

export {
  EARLY_ANSWER,
  EARLY_CONTROLS,
  EARLY_FIELDS,
  EARLY_PATIENCE,
  EARLY_POINTS,
  type EarlyInputOptions,
  type EarlyInputWindow,
};

/** The site renders the page in #root, and keeps only the last press made before hydration. */
export const EARLY_SCOPE = "#root";

export function keepEarlyInput(
  page: EarlyInputWindow,
  controls: string,
  points: string,
  fields: string,
  scope: string,
  patience: number,
  answerWithin: number,
  options: EarlyInputOptions = {},
): void {
  keepSharedEarlyInput(page, controls, points, fields, scope, patience, answerWithin, {
    mode: "last",
    keepText: true,
    keepPoints: true,
    holdFormSends: true,
    ...options,
  });
}

/**
 * Writes the site's own choices into the script where it reads its options, so the minifier drops the branches the site
 * never takes: every page carries this script before it can paint (site/scripts/home-document.mjs). A read it does not
 * find stays as it is, and the options the script is called with answer it the same.
 */
export function foldOptions(script: string): string {
  return script
    .replace(/options\.mode === "last"/, "true")
    .replace(/options\.(?:keepText|keepPoints|holdFormSends) \?\? true/g, "true")
    .replace(/options\.nativeChoices \?\? false/, "false");
}

/** The inline script for <head>. */
export const earlyInputScript = foldOptions(
  buildEarlyInputScript({
    scope: EARLY_SCOPE,
    mode: "last",
    keepText: true,
    keepPoints: true,
    holdFormSends: true,
    patience: EARLY_PATIENCE,
    answerWithin: EARLY_ANSWER,
  }),
);
