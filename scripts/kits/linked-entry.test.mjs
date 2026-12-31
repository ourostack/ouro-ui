/* global URL */
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "node:test";
import * as compare from "../../registry/ouro/census/census-compare.mjs";
import * as merge from "../../registry/ouro/census/census-merge.mjs";
import * as update from "../../registry/ouro/census/census-update.mjs";
import * as rules from "../../registry/ouro/source-rules/source-rules.mjs";
import { scratchDir } from "../scratch.mjs";
import { expect } from "./expect.mjs";

const registry = new URL("../../registry/ouro/", import.meta.url);
const linked = join(scratchDir("ouro-linked-entry-"), "linked");
symlinkSync(fileURLToPath(registry), linked, "junction");

for (const [file, { isCliEntry }] of Object.entries({
    "census/census-compare.mjs": compare,
    "census/census-merge.mjs": merge,
    "census/census-update.mjs": update,
    "source-rules/source-rules.mjs": rules,
})) {
    it(`${file} knows itself through a linked folder, and nothing else`, () => {
        const url = new URL(file, registry).href;
        expect(isCliEntry(url, join(linked, file))).toBe(true);
        expect(isCliEntry(url, join(linked, "check/check.ts"))).toBe(false);
        // As in `node --eval`, where there is no script. undefined would fall back to this test's own path.
        expect(isCliEntry(url, null)).toBe(false);
    });
}
