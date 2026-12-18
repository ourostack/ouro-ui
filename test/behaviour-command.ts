import type {} from "@vitest/browser-playwright";
import type { BrowserCommand } from "vitest/node";

const behaviourLine: BrowserCommand<[string]> = (_ctx, line) => {
  process.stdout.write(`${line}\n`);
};

export const behaviourCommands = { behaviourLine };

declare module "vitest/browser" {
  interface BrowserCommands {
    behaviourLine: (line: string) => Promise<void>;
  }
}
