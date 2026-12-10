import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { snap } from "../../registry/ouro/check/run.ts";

const stalled = () => Object.assign(new Error("page.screenshot: Timeout 30000ms exceeded"), { name: "TimeoutError" });
const fake = (shot: () => Promise<Buffer>, ask: () => Promise<string>) => ({ screenshot: shot, evaluate: ask }) as never;

describe("snap", () => {
  test("returns the shot", async () => {
    assert.equal((await snap(fake(async () => Buffer.from("ok"), async () => ""), {})).toString(), "ok");
  });

  test("a timed-out capture names the animations the page still ran", async () => {
    await assert.rejects(snap(fake(async () => Promise.reject(stalled()), async () => "1 running: transform on div.card"), {}), /Timeout 30000ms exceeded\. The page had 1 running: transform on div\.card\./);
  });

  test("says so when the page cannot answer, and never retries", async () => {
    let shots = 0;
    await assert.rejects(snap(fake(async () => (shots++, Promise.reject(stalled())), async () => Promise.reject(new Error("closed"))), {}), /The page had the page did not answer\./);
    assert.equal(shots, 1);
  });

  test("any other error passes through untouched", async () => {
    await assert.rejects(snap(fake(async () => Promise.reject(new Error("Target closed")), async () => "x"), {}), (error: Error) => error.message === "Target closed");
  });
});
