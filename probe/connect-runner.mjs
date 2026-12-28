// One mutation runner, as Stryker makes it, whose first run starts when its parent says so.
import { DryRunStatus } from "@stryker-mutator/api/test-runner";
import { VitestBrowserRunner } from "../scripts/mutation/plugins.mjs";

const began = Date.now();
const runner = new VitestBrowserRunner({ info() {}, debug() {} });
await runner.init();
process.send({ ready: Date.now() - began });
process.on("message", async (message) => {
  if (message === "stop") {
    await runner.dispose();
    process.exit(0);
  }
  const from = Date.now();
  const result = await runner.dryRun({ timeout: 170_000 });
  process.send({ status: result.status, error: result.errorMessage?.slice(0, 1500), tests: result.tests?.length, ms: Date.now() - from, ok: result.status === DryRunStatus.Complete });
});
