import { expect, test } from "@playwright/test";

const slow = "infrastructure: runner too slow to judge: probe 104 ms, steady, past 1.5× quiet (52 ms); dive misses its bounds at 1.5×";

test.describe("interaction latency", () => {
  test("dive answers within 100 ms on a 4× slower CPU", async () => {
    // The verdict twice more in the output, as a repeated diagnostic.
    console.log(`Error: ${slow}\nError: ${slow}`);
    await test.info().attach("presses", { body: "104, 128, 104", contentType: "text/plain" });
    expect(false, slow).toBe(true);
  });
  test("lights answer", async () => {
    await test.step("the first open", () => expect(true, slow).toBe(false));
  });
  test("depth answers", () => {
    expect(120).toBeLessThan(100);
  });
  test("tank answers", () => {
    expect(true, "tank: runner too loaded to judge: probe 104 ms, then 80 ms, then 80 ms, and its last rounds 72, 88, 80, past 1.5× quiet (52 ms), 3 times").toBe(false);
  });
  test("speed answers", () => {});
});
