import { describe, expect, it, vi } from "vitest";
import { boundedCache } from "@/registry/ouro/lib/ouro/bounded-cache";

describe("boundedCache", () => {
  it("makes a value once per key and gives the same one back, falsy values too", () => {
    const get = boundedCache<string>(3);
    const make = vi.fn(() => "");
    expect(get("a", make)).toBe("");
    expect(get("a", make)).toBe("");
    expect(make).toHaveBeenCalledTimes(1);
    expect(get("b", () => "B")).toBe("B");
  });

  it("holds exactly its limit, and the next new key starts it again", () => {
    const get = boundedCache<number>(3);
    const made = vi.fn();
    const make = (n: number) => () => (made(), n);
    for (const key of ["a", "b", "c"]) get(key, make(1));
    expect(made).toHaveBeenCalledTimes(3);
    for (const key of ["a", "b", "c"]) get(key, make(2));
    expect(made).toHaveBeenCalledTimes(3);
    get("d", make(3));
    expect(made).toHaveBeenCalledTimes(4);
    expect(get("a", make(9))).toBe(9);
    expect(get("d", make(8))).toBe(3);
  });
});
