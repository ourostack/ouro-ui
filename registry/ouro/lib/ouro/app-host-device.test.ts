import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserDevice, deviceChanges, deviceNow, timeZoneAround } from "./app-host-device";
import { FOLD_INPUT_EVENT } from "./use-fold-posture";

const HOUR = 3_600_000;
const YEAR = 366 * 24 * HOUR;
const NOW = Date.parse("2026-06-15T12:34:56.789Z");
const devices: BrowserDevice[] = [];
afterEach(() => {
  devices.splice(0).forEach((device) => device.close());
  delete (window as { ouroFoldInput?: unknown }).ouroFoldInput;
  document.documentElement.style.fontSize = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function open() {
  const changed = vi.fn();
  const device = new BrowserDevice(changed);
  devices.push(device);
  return { device, changed };
}
/** Makes the browser say it's in this time zone. */
function moveTo(timeZone: string | undefined) {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) {
    return { ...real.call(this), timeZone: timeZone as string };
  });
}

describe("a browser's time zone", () => {
  it.each(["America/New_York", "Europe/London", "Africa/Casablanca", "Australia/Lord_Howe", "Asia/Kathmandu", "America/Sao_Paulo", "UTC"])(
    "gives %s the offset the browser has at every hour, with no change left out", { timeout: 60_000 }, (name) => {
      const zone = timeZoneAround(NOW, name);
      expect(Number(zone.from)).toBeLessThanOrEqual(NOW - 5 * YEAR);
      expect(Number(zone.until)).toBeGreaterThanOrEqual(NOW + YEAR);
      const shown = new Intl.DateTimeFormat("en-US", { timeZone: name, timeZoneName: "longOffset" });
      const wrong: string[] = [];
      let offset = zone.offsetSeconds, next = 0;
      for (let at = Number(zone.from); at < Number(zone.until); at += HOUR) {
        while (next < zone.transitions.length && Number(zone.transitions[next]!.at) <= at) offset = zone.transitions[next++]!.offsetSeconds;
        const words = shown.formatToParts(at).find((part) => part.type === "timeZoneName")!.value;
        const [, sign, hours, minutes] = /^GMT(?:([+-])(\d\d):(\d\d))?$/.exec(words)!;
        const expected = sign ? (sign === "-" ? -1 : 1) * (Number(hours) * 3_600 + Number(minutes) * 60) : 0;
        if (offset !== expected) wrong.push(new Date(at).toISOString());
      }
      expect(wrong).toEqual([]);
      expect(next, "every change is inside what it covers").toBe(zone.transitions.length);
    });

  it("has each change at its own second", () => {
    const { transitions } = timeZoneAround(NOW, "America/New_York");
    expect(transitions.filter(({ at }) => new Date(Number(at)).getUTCFullYear() === 2026)).toEqual([
      { at: Date.parse("2026-03-08T07:00:00Z"), offsetSeconds: -14_400 }, { at: Date.parse("2026-11-01T06:00:00Z"), offsetSeconds: -18_000 },
    ]);
  });

  it("leaves out a change at the very moment it ends", () => {
    // Morocco put its clocks forward at midnight UTC.
    const change = Date.parse("2008-06-01T00:00:00Z");
    const around = (until: number) => timeZoneAround(until - 2 * YEAR, "Africa/Casablanca");
    expect(around(change)).toMatchObject({ until: change, transitions: [] });
    expect(around(change + 24 * HOUR).transitions).toEqual([{ at: change, offsetSeconds: 3_600 }]);
  });

  it.each([undefined, "Etc/Unknown"])("is UTC when the browser says %s", (name) => {
    moveTo(name);
    expect(open().device.read().timeZone).toMatchObject({ name: "UTC", offsetSeconds: 0, transitions: [] });
  });

  it("is worked out again only for a new zone, or once it no longer covers five years back and one ahead", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    moveTo("Europe/London");
    const { device } = open();
    const first = device.read().timeZone;
    vi.setSystemTime(Number(first.until) - YEAR);
    expect(device.read().timeZone).toBe(first);
    vi.setSystemTime(Number(first.until) - YEAR + 1);
    const second = device.read().timeZone;
    expect(second).not.toBe(first);
    vi.setSystemTime(Number(second.from) + 5 * YEAR);
    expect(device.read().timeZone).toBe(second);
    vi.setSystemTime(Number(second.from) + 5 * YEAR - 1);
    const third = device.read().timeZone;
    expect(third).not.toBe(second);
    vi.restoreAllMocks();
    moveTo("Asia/Tokyo");
    expect(device.read().timeZone.name).toBe("Asia/Tokyo");
  });
});

describe("a browser's week", () => {
  it.each([
    [["en-US"], 7], [["en-GB", "en-US"], 1], [["en", "de-DE"], 1], [["ar-EG"], 6], [["en"], 7], [["de"], 1], [["en-US@posix", "en-GB"], 1],
  ])("starts for %o on day %i", (languages, day) => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
    vi.spyOn(navigator, "language", "get").mockReturnValue(languages[0]!);
    expect(open().device.read().firstDayOfWeek).toBe(day);
  });

  it("is the browser's own when it lists no language that can be read", () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US@posix"]);
    vi.spyOn(navigator, "language", "get").mockReturnValue("en-US@posix");
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) { return { ...real.call(this), locale: "de-DE" }; });
    expect(open().device.read().firstDayOfWeek).toBe(1);
  });
});

describe("a browser's fold", () => {
  const report = (kind: string) => ({ hinge: kind === "partiallyOpen" ? { kind, angleDegrees: 90 } : { kind }, regions: [] });
  const say = (detail: unknown) => window.dispatchEvent(new CustomEvent(FOLD_INPUT_EVENT, { detail }));

  it("isn't shut without a report, however narrow the window", () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(200);
    expect(open().device.read().foldedShut).toBe(false);
  });

  it.each([["closed", true], ["fullyOpen", false], ["partiallyOpen", false], ["none", false]])("with a hinge that is %s is shut: %s", (kind, shut) => {
    const { device, changed } = open();
    say(report(kind));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(device.read().foldedShut).toBe(shut);
    (window as { ouroFoldInput?: unknown }).ouroFoldInput = report(kind);
    expect(open().device.read().foldedShut, "said before the page loaded").toBe(shut);
  });

  it("keeps the last report it could read", () => {
    const { device, changed } = open();
    say(report("closed"));
    say({ hinge: "open" });
    (window as { ouroFoldInput?: unknown }).ouroFoldInput = { hinge: "open" };
    expect(changed).toHaveBeenCalledTimes(1);
    expect(device.read().foldedShut).toBe(true);
  });
});

it("looks again when a person comes back or changes the browser's language, until it's closed", () => {
  const { device, changed } = open();
  const all = () => {
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("languagechange"));
    document.dispatchEvent(new Event("visibilitychange"));
  };
  all();
  expect(changed).toHaveBeenCalledTimes(3);
  device.close();
  all();
  window.dispatchEvent(new CustomEvent(FOLD_INPUT_EVENT, { detail: { hinge: { kind: "closed" }, regions: [] } }));
  expect(changed).toHaveBeenCalledTimes(3);
});

describe("what an app hears about the device", () => {
  it("is what the browser says now", () => {
    expect(deviceNow(true)).toEqual({
      language: navigator.language, network: "online", textSize: 1, reducedMotion: true,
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
