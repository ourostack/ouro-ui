import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { useThemePreset, type ThemePresetValue } from "@/registry/ouro/lib/ouro/theme-preset";

const roots: Root[] = [];
let mounted: Element[] = [];
const html = document.documentElement;
const presets = ["pearl", "abyss", "brass"];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
}

function Probe({ seen, names = presets, storageKey }: { seen: ThemePresetValue[]; names?: string[]; storageKey?: string }) {
  seen.push(useThemePreset(names, storageKey ? { storageKey } : {}));
  return null;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  for (const meta of document.head.querySelectorAll('meta[name="theme-color"]')) meta.remove();
  for (const key of ["ouro-theme-preset", "app-look", "private-look"]) localStorage.removeItem(key);
  html.removeAttribute("data-theme");
  html.classList.remove("dark");
});

describe("useThemePreset", () => {
  it("works with no options at all", async () => {
    const seen: ThemePresetValue[] = [];
    function Bare() {
      seen.push(useThemePreset(presets));
      return null;
    }
    await render(<Bare />);
    expect(seen.at(-1)?.preset).toBe("pearl");
  });

  it("reports the first preset until a choice is kept, and a kept one after", async () => {
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} />);
    expect(seen.at(-1)!.preset).toBe("pearl");
    localStorage.setItem("ouro-theme-preset", "brass");
    await render(<Probe seen={seen} />);
    expect(seen.at(-1)!.preset).toBe("brass");
  });

  it("keeps a choice, sets data-theme and tells every reader", async () => {
    const first: ThemePresetValue[] = [];
    const second: ThemePresetValue[] = [];
    await render(<Probe seen={first} />);
    await render(<Probe seen={second} />);
    await act(async () => first.at(-1)!.setPreset("abyss"));
    expect(localStorage.getItem("ouro-theme-preset")).toBe("abyss");
    expect(html.getAttribute("data-theme")).toBe("abyss");
    expect(first.at(-1)!.preset).toBe("abyss");
    expect(second.at(-1)!.preset).toBe("abyss");
  });

  it("refuses a name that is not a preset", async () => {
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} />);
    await act(async () => seen.at(-1)!.setPreset("sepia"));
    expect(localStorage.getItem("ouro-theme-preset")).toBeNull();
    expect(html.getAttribute("data-theme")).toBe("pearl");
  });

  it("follows another tab's choice", async () => {
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} storageKey="app-look" />);
    localStorage.setItem("app-look", "abyss");
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: "app-look" })));
    expect(seen.at(-1)!.preset).toBe("abyss");
    expect(html.getAttribute("data-theme")).toBe("abyss");
  });

  it("keeps a choice when only writing to localStorage is refused", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} storageKey="quota-look" />);
    await act(async () => seen.at(-1)!.setPreset("brass"));
    expect(seen.at(-1)!.preset).toBe("brass");
  });

  it("still switches where the browser refuses localStorage", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} storageKey="private-look" />);
    await act(async () => seen.at(-1)!.setPreset("brass"));
    expect(seen.at(-1)!.preset).toBe("brass");
    expect(html.getAttribute("data-theme")).toBe("brass");
  });

  it("ignores a kept name that is not a preset, and reports an empty name for no presets", async () => {
    localStorage.setItem("ouro-theme-preset", "sepia");
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} />);
    expect(seen.at(-1)!.preset).toBe("pearl");
    const none: ThemePresetValue[] = [];
    await render(<Probe seen={none} names={[]} />);
    expect(none.at(-1)!.preset).toBe("");
  });

  it("stops listening for another tab's choice once it unmounts", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} />);
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    expect(remove).toHaveBeenCalledWith("storage", expect.any(Function));
  });

  it("writes to the key and presets it has now, not the first render's", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const seen: ThemePresetValue[] = [];
    await act(async () => root.render(<Probe seen={seen} storageKey="app-look" />));
    await act(async () => root.render(<Probe seen={seen} storageKey="private-look" names={["pearl", "sepia"]} />));
    await act(async () => seen.at(-1)!.setPreset("sepia"));
    expect(localStorage.getItem("private-look")).toBe("sepia");
    expect(localStorage.getItem("app-look")).toBeNull();
  });

  it("reads the saved choice again once storage works after refusing a write", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} storageKey="quota-look" />);
    await act(async () => seen.at(-1)!.setPreset("brass"));
    set.mockRestore();
    await act(async () => seen.at(-1)!.setPreset("abyss"));
    expect(seen.at(-1)!.preset).toBe("abyss");
    localStorage.setItem("quota-look", "pearl");
    window.dispatchEvent(new StorageEvent("storage", { key: "quota-look" }));
    await act(async () => {});
    expect(seen.at(-1)!.preset).toBe("pearl");
    localStorage.removeItem("quota-look");
  });

  it("syncs meta[name=theme-color] when switching theme presets", async () => {
    const style = document.createElement("style");
    style.textContent = `
      [data-theme="pearl"] { --background: #ffffff; }
      [data-theme="abyss"] { --background: rgb(230, 246, 244); }
      [data-theme="brass"] { --background: #f6efe0; }
      .dark[data-theme="abyss"] { --background: #031a18; }
    `;
    document.head.append(style);
    mounted.push(style);
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} />);
    const managed = () => document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-ouro-theme-color]');
    const flushFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await flushFrame();
    expect(managed()?.content).toBe("#ffffff");

    await act(async () => {
      seen.at(-1)!.setPreset("abyss");
      // Updates data-theme and theme-color synchronously before React flushes effects.
      expect(html.getAttribute("data-theme")).toBe("abyss");
      expect(managed()?.content).toBe("#e6f6f4");
    });
    expect(managed()?.content).toBe("#e6f6f4");

    await act(async () => seen.at(-1)!.setPreset("brass"));
    expect(managed()?.content).toBe("#f6efe0");

    html.classList.add("dark");
    await act(async () => seen.at(-1)!.setPreset("abyss"));
    expect(managed()?.content).toBe("#031a18");

    // Another tab's choice updates theme-color through the effect's frame too.
    html.classList.remove("dark");
    localStorage.setItem("ouro-theme-preset", "pearl");
    await act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: "ouro-theme-preset" })));
    await flushFrame();
    expect(managed()?.content).toBe("#ffffff");
  });

  it("cancels its pending theme-color frame when unmounted", async () => {
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    const seen: ThemePresetValue[] = [];
    await render(<Probe seen={seen} />);
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    expect(cancel).toHaveBeenCalled();
  });
});
