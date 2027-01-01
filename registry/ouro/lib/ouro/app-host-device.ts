import type { DeviceState } from "@/registry/ouro/lib/ouro/app-host-core";

/**
 * What the browser says about the device now.
 *
 * @internal
 */
export function deviceNow(reducedMotion: boolean): DeviceState {
  const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return {
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: navigator.language,
    network: navigator.onLine ? "online" : "offline",
    // A browser's own text size is 16 pixels. A page that hides its root text can say 0, which is no size.
    textSize: rootSize > 0 ? rootSize / 16 : 1,
    reducedMotion,
  };
}

/**
 * What differs between two looks at the device, one change for each.
 *
 * @claim "one change for each" registry/ouro/lib/ouro/app-host-device.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-device.test.ts::what an app hears about the device > is one change for each thing that differs)
 * @internal
 */
export function deviceChanges(before: DeviceState, now: DeviceState): { change: string; value: unknown }[] {
  return (Object.keys(now) as (keyof DeviceState)[])
    .filter((change) => now[change] !== before[change])
    .map((change) => ({ change, value: now[change] }));
}
