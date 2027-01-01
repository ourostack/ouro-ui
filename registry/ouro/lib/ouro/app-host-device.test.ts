import { afterEach, describe, expect, it, vi } from "vitest";
import { deviceChanges, deviceNow } from "./app-host-device";

afterEach(() => {
  document.documentElement.style.fontSize = "";
  vi.restoreAllMocks();
});

describe("what an app hears about the device", () => {
  it("is what the browser says now", () => {
    expect(deviceNow(true)).toEqual({
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, language: navigator.language, network: "online", textSize: 1, reducedMotion: true,
    });
    document.documentElement.style.fontSize = "24px";
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(deviceNow(false)).toMatchObject({ network: "offline", textSize: 1.5, reducedMotion: false });
  });

  it("has a text size though the page's root text is hidden", () => {
    document.documentElement.style.fontSize = "0px";
    expect(deviceNow(false).textSize).toBe(1);
  });

  it("is one change for each thing that differs", () => {
    const before = deviceNow(false);
    expect(deviceChanges(before, { ...before })).toEqual([]);
    expect(deviceChanges(before, { ...before, language: "nl", textSize: 2 })).toEqual([
      { change: "language", value: "nl" }, { change: "textSize", value: 2 },
    ]);
  });
});
