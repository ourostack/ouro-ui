import { describe, expect, it } from "vitest";
import {
  APP_HOST_VERSION,
  JOB_ERRORS_BY_KIND,
  STORE_JOBS,
  messageProblems,
  parseAppHostJson,
  replyProblems,
  replyTreeProblems,
  stringifyAppHostJson,
} from "../../../../test/fixtures/app-host/core-v1.17.25/src/app-host.mts";
import { screenCatalog, screenEventProblems } from "../../../../test/fixtures/app-host/core-v1.17.25/src/screen.mts";
import casesText from "../../../../test/fixtures/app-host/core-v1.17.25.cases.json?raw";
import { newAppHostModel, stepAppHostModel, type AppHostModel, type AppHostProtocol } from "./app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type Example = {
  id: string;
  steps: { input: Input; expect: { effects: unknown; state?: Partial<AppHostModel> } }[];
};
const cases = parseAppHostJson(casesText) as { version: string; parts: Record<string, unknown>; cases: Example[] };
const protocol = {
  version: APP_HOST_VERSION,
  storeJobs: STORE_JOBS,
  jobKinds: Object.keys(JOB_ERRORS_BY_KIND),
  makeCatalog: screenCatalog,
  checkMessage: messageProblems,
  checkReplyPart: replyProblems,
  checkReplyTree: replyTreeProblems,
  checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
} as unknown as AppHostProtocol;

describe("app host core replay", () => {
  it("loads every core case and step", () => {
    expect(cases.version).toBe("1.0.0");
    expect(cases.cases).toHaveLength(116);
    expect(cases.cases.reduce((count, item) => count + item.steps.length, 0)).toBe(836);
    expect(new Set(cases.cases.map((item) => item.id)).size).toBe(cases.cases.length);
  });

  it.each(cases.cases)("$id", (example) => {
    let host = newAppHostModel(protocol, cases.parts);
    for (const [index, step] of example.steps.entries()) {
      const result = stepAppHostModel(host, step.input, protocol);
      const effects = result.effects.map(({ generation: _generation, ...effect }) =>
        effect.type === "report" ? { type: "report" } : effect);
      expect(result.effects.some((effect) => effect.type === "report" && effect.reason === "invalid input or protocol data"),
        `${example.id}[${index}] internal exception`).toBe(false);
      expect(protocol.stringifyJson(effects), `${example.id}[${index}] effects`)
        .toBe(protocol.stringifyJson(step.expect.effects));
      for (const [key, expected] of Object.entries(step.expect.state ?? {})) {
        expect(protocol.stringifyJson(result.host[key as keyof AppHostModel]), `${example.id}[${index}] state.${key}`)
          .toBe(protocol.stringifyJson(expected));
      }
      host = result.host;
    }
  });
});
