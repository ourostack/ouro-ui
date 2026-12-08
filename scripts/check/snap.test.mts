import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { snap } from "../../registry/ouro/check/run.ts";

const page = (outcomes: Array<Error | Buffer>) => {
  const timeouts: Array<number | undefined> = [];
  return {
    timeouts,
    shoot: {
      screenshot: async (options?: { timeout?: number }) => {
        timeouts.push(options?.timeout);
        const next = outcomes.shift()!;
        if (next instanceof Error) throw next;
        return next;
      },
    } as never,
  };
};
const stalled = () => Object.assign(new Error("page.screenshot: Timeout 10000ms exceeded"), { name: "TimeoutError" });

describe("snap", () => {
  test("takes the next shot when a capture stalls, each bounded to 10 s", async () => {
    const fake = page([stalled(), stalled(), Buffer.from("ok")]);
    assert.equal((await snap(fake.shoot, { scale: "css" })).toString(), "ok");
    assert.deepEqual(fake.timeouts, [10_000, 10_000, 10_000]);
  });

  test("fails with the stall when every try stalls", async () => {
    const fake = page([stalled(), stalled(), stalled(), Buffer.from("never")]);
    await assert.rejects(snap(fake.shoot, {}), /Timeout 10000ms/);
    assert.equal(fake.timeouts.length, 3);
  });

  test("fails at once on any other error", async () => {
    const fake = page([new Error("Target closed"), Buffer.from("never")]);
    await assert.rejects(snap(fake.shoot, {}), /Target closed/);
    assert.equal(fake.timeouts.length, 1);
  });
});
