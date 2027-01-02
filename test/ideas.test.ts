import { describe, expect, it } from "vitest";
import { ideasCaseDifferences, type IdeasCases } from "./fixtures/ideas/ouro-ideas.mts";
import * as webIdeas from "@/registry/ouro/lib/ouro/ideas-page";
import core from "./fixtures/ideas/core.json";
import file from "./fixtures/ideas/ideas.cases.json";

const raw: Record<string, string> = import.meta.glob("/test/fixtures/ideas/*", { query: "?raw", import: "default", eager: true });
const { words, cases } = file as unknown as IdeasCases;

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("Idea board files vendored from core", () => {
  it("are byte for byte the files their core.json pins", async () => {
    for (const [path, pin] of Object.entries(core.files))
      expect(await sha256(raw[`/${path}`]!), `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: take the release's file, never edit it, and update core.json.`).toBe(pin.sha256);
  });

  it("give the board's own copy of the rule its words", () => {
    for (const [name, own] of Object.entries(webIdeas.ideasWords)) expect(own, name).toBe(words[name]!.replace("{device}", "device"));
  });

  it.each(cases.map((one) => [one.why, one] as const))("idea board: %s", (_why, one) => {
    expect(ideasCaseDifferences(one)).toEqual([]);
    expect(ideasCaseDifferences(one, webIdeas)).toEqual([]);
  });
});
