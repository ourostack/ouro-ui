import { expect, it } from "vitest";
import { caught, hangs, late, leaves, missed } from "@/registry/ouro/lib/ouro/probe-mutation";

it("probe 1873 catches the arithmetic", () => {
  expect(caught(1)).toBe(2);
});

it("probe 1873 only calls the branch it never checks", () => {
  expect(missed(1)).toHaveLength(5);
});

it("probe 1873 counts up in a loop", () => {
  expect(hangs(3)).toBe(3);
});

it("probe 1873 passes while an error is raised beside it", async () => {
  expect(late(1)).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 100));
});

it("probe 1873 passes unless its page closes", async () => {
  expect(leaves(1)).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 1000));
});
