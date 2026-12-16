import { beforeEach, inject } from "vitest";
import { commands } from "vitest/browser";

// Loaded before each test file only in a mutation run (OURO_MUTATION=1, vitest.config.ts): turns on
// the mutant scripts/mutation/plugins.mjs is running, which Stryker wrote into the source behind a
// check of `globalThis.__stryker__.activeMutant`.

declare module "vitest" {
  export interface ProvidedContext {
    /** The quarantined tests that apply now (scripts/mutation.mjs): each one's project, file and full title, `*` for its whole file. */
    ouroQuarantined: { project: string; file: string; title: string }[];
  }
}

declare module "vitest/browser" {
  interface BrowserCommands {
    ouroMutant: () => Promise<string | undefined>;
  }
}

const stryker = ((globalThis as { __stryker__?: { activeMutant?: string } }).__stryker__ ??= {});
stryker.activeMutant = (await commands.ouroMutant()) ?? undefined;

// A Stryker dry run aborts on any failure, so a quarantined test (an open issue, an unexpired entry) cannot be forgiven after it,
// as a browser shard's is (scripts/quarantine.mjs shard): it is skipped, which scripts/mutation.mjs warns of, and any other failure
// still ends the run. A mutant that only a skipped test would kill survives, as any survivor does.
const quarantined = inject("ouroQuarantined");
if (quarantined.length > 0) {
  beforeEach(({ task, skip }) => {
    // A browser project's name carries its browser, "ouro-chromium (chromium)"; an entry names the project alone.
    const project = task.file.projectName?.replace(/ \(\w+\)$/, "");
    const named = quarantined.some((entry) => entry.project === project && entry.file === task.file.name && (entry.title === "*" || entry.title === task.fullTestName));
    if (named) skip();
  });
}
