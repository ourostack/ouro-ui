import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { keepClear } from "@/registry/ouro/lib/ouro/keep-clear";

// An element fixed at the bottom end of the window, as the toasts' viewport is: at 1280px wide its
// column runs from 896px to 1256px, 24px above the window's bottom. Its resting place comes from a
// style sheet, so taking its inline `bottom` away puts it back.

const added: Element[] = [];
const releases: (() => void)[] = [];
let element: HTMLElement;

function add<T extends Element>(node: T, parent: Element = document.body): T {
  parent.append(node);
  if (parent === document.body) added.push(node);
  return node;
}

/** A control fixed near the bottom end of the window, such as a call's Join button, inside a part of the page. */
function control(css = "") {
  const part = add(document.createElement("section"));
  const button = add(document.createElement("button"), part);
  button.textContent = "Join";
  button.setAttribute("data-keep-clear", "");
  button.style.cssText = `position: fixed; bottom: 16px; right: 16px; width: 140px; height: 44px; ${css}`;
  return button;
}

function start(selector = "[data-keep-clear]") {
  const release = keepClear(element, selector);
  releases.push(release);
  return release;
}

/** How far the element's bottom sits above the window's. */
const bottom = () => Math.round(document.documentElement.clientHeight - element.getBoundingClientRect().bottom);
/** How far the element's bottom sits above a control's top. */
const above = (button: HTMLElement) => Math.round(button.getBoundingClientRect().top - element.getBoundingClientRect().bottom);

beforeEach(async () => {
  await page.viewport(1280, 800);
  const sheet = add(document.createElement("style"));
  sheet.textContent = ".kept { position: fixed; bottom: 24px; right: 24px; width: 360px; height: 60px; }";
  element = add(document.createElement("div"));
  element.className = "kept";
});

afterEach(() => {
  for (const release of releases.splice(0)) release();
  for (const node of added.splice(0)) node.remove();
});

describe("keepClear", () => {
  it("lifts the element above a matched control under it, and lets it back down when the control goes", async () => {
    const join = control();
    start();
    expect(above(join)).toBe(8);
    join.style.display = "none";
    await expect.poll(bottom).toBe(24);
    join.style.display = "";
    await expect.poll(() => above(join)).toBe(8);
    join.parentElement!.remove();
    await expect.poll(bottom).toBe(24);
    const late = control();
    await expect.poll(() => above(late)).toBe(8);
  });

  it("sits above the highest of the matched controls under it", async () => {
    control();
    const high = control("bottom: 120px");
    start();
    expect(above(high)).toBe(8);
  });

  it("follows a changed resting position while an obstruction remains", async () => {
    control();
    start();
    expect(bottom()).toBe(68);
    const sheet = add(document.createElement("style"));
    sheet.textContent = ".kept { bottom: 120px; }";
    await expect.poll(bottom).toBe(120);
  });

  it("measures to the pixel: a control that ends where the column starts, starts where it ends, can't be seen or sits in the window's top half is clear of it, and one at the window's middle is under it", async () => {
    const clear = [
      control("right: auto; left: 756px"),
      control("right: 0; width: 24px"),
      control("visibility: hidden"),
      control("opacity: 0"),
      control("bottom: auto; top: 399px"),
    ];
    start();
    expect(bottom()).toBe(24);
    for (const button of clear) button.parentElement!.remove();
    const middle = control("bottom: auto; top: 400px");
    await expect.poll(() => above(middle)).toBe(8);
  });

  it("leaves the element where it is for selectors nothing matches", async () => {
    control();
    start("[data-call]");
    expect(bottom()).toBe(24);
  });

  it("reads no layout when it starts with nothing matched, and measures when a match is already there", async () => {
    let reads = 0;
    const read = element.getBoundingClientRect.bind(element);
    element.getBoundingClientRect = () => (reads++, read());
    start("[data-call]");
    expect(reads).toBe(0);
    control();
    start();
    expect(reads).toBeGreaterThan(0);
  });

  it("measures when the page changes in the same moment as the element does", async () => {
    const join = control("display: none");
    start();
    element.setAttribute("data-seen", "");
    join.style.display = "";
    await expect.poll(() => above(join)).toBe(8);
  });

  it("writes the lift only when an obstruction changes it", async () => {
    const join = control();
    start();
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(element, { attributes: true, attributeFilter: ["style"] });
    try {
      join.setAttribute("data-unrelated", "");
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(mutations).toHaveLength(0);

      join.style.bottom = "100px";
      await expect.poll(() => above(join)).toBe(8);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(mutations).toHaveLength(1);

      join.setAttribute("data-unrelated", "again");
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(mutations).toHaveLength(1);
      const part = join.parentElement!;
      join.remove();
      await expect.poll(bottom).toBe(24);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(mutations).toHaveLength(2);
      part.setAttribute("data-unrelated", "clear");
      dispatchEvent(new Event("resize"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(mutations).toHaveLength(2);
    } finally {
      observer.disconnect();
    }
  });

  it("keeps a fractional lift stable across repeated measurements", async () => {
    const sheet = add(document.createElement("style"));
    sheet.textContent = ".kept { bottom: 0; }";
    const join = control();
    const box = join.getBoundingClientRect();
    let offset = 4.345;
    join.getBoundingClientRect = () => new DOMRect(box.x, document.documentElement.clientHeight - offset, box.width, box.height);
    start();
    expect(parseFloat(element.style.bottom)).toBeCloseTo(12.345, 3);
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(element, { attributes: true, attributeFilter: ["style"] });
    try {
      for (let i = 0; i < 3; i++) {
        offset += 0.001;
        join.setAttribute("data-unrelated", String(i));
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      expect(mutations).toHaveLength(0);
      offset += 0.02;
      join.setAttribute("data-unrelated", "changed");
      await expect.poll(() => parseFloat(element.style.bottom)).toBeCloseTo(8 + offset, 3);
      expect(mutations).toHaveLength(1);
    } finally {
      observer.disconnect();
    }
  });

  it("remeasures class and ancestor positions with a hidden, removed probe", async () => {
    const host = add(document.createElement("section"));
    host.append(element);
    const sheet = add(document.createElement("style"));
    sheet.textContent = ".kept { bottom: var(--rest, 24px); } .kept.high, .high-parent .kept { bottom: 120px; }";
    control();
    start();
    expect(element.style.bottom).toBe("68px");
    const insert = vi.spyOn(host, "insertBefore");
    const visibility: string[] = [];
    insert.mockImplementation((node, before) => {
      const result = Node.prototype.insertBefore.call(host, node, before);
      visibility.push(getComputedStyle(node as Element).visibility);
      return result;
    });
    try {
      host.style.setProperty("--rest", "40px");
      await expect.poll(() => insert.mock.calls.length).toBeGreaterThan(0);
      expect(element.style.bottom).toBe("68px");
      expect(host.children).toHaveLength(1);
      expect(visibility.every((value) => value === "hidden")).toBe(true);

      element.classList.add("high");
      await expect.poll(bottom).toBe(120);
      expect(element.style.bottom).toBe("");
      element.classList.remove("high");
      await expect.poll(bottom).toBe(68);
      expect(element.style.bottom).toBe("68px");
      host.classList.add("high-parent");
      await expect.poll(bottom).toBe(120);
      host.classList.remove("high-parent");
      await expect.poll(bottom).toBe(68);
      host.style.setProperty("--rest", "140px");
      await expect.poll(bottom).toBe(140);
      expect(element.style.bottom).toBe("");
      expect(host.children).toHaveLength(1);
    } finally {
      insert.mockRestore();
    }
  });

  it("keeps the parent and element unchanged on unrelated updates while lifted", async () => {
    const host = add(document.createElement("section"));
    host.append(element);
    element.style.bottom = "300px";
    const join = control();
    start();
    expect(element.style.bottom).toBe("68px");
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((changes) => records.push(...changes));
    observer.observe(host, { childList: true, subtree: true, attributes: true });
    try {
      join.setAttribute("data-unrelated", "changed");
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(records).toHaveLength(0);
      const child = document.createElement("span");
      element.append(child);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(records.filter((record) => record.target === host)).toHaveLength(0);
    } finally {
      observer.disconnect();
    }
  });

  it("leaves an equal resting position alone and moves after a significant fractional change", async () => {
    const join = control();
    const box = join.getBoundingClientRect();
    let offset = 16;
    join.getBoundingClientRect = () => new DOMRect(box.x, document.documentElement.clientHeight - offset, box.width, box.height);
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((changes) => records.push(...changes));
    observer.observe(element, { attributes: true, attributeFilter: ["style"] });
    try {
      start();
      expect(element.style.bottom).toBe("");
      join.setAttribute("data-change", "equal");
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(records).toHaveLength(0);
      offset = 56;
      join.setAttribute("data-change", "lift");
      await expect.poll(() => element.style.bottom).toBe("64px");
      offset += 0.010001;
      join.setAttribute("data-change", "fraction");
      await expect.poll(() => parseFloat(element.style.bottom)).toBeCloseTo(64.01, 3);
      expect(records).toHaveLength(2);
      join.remove();
      await expect.poll(() => element.style.bottom).toBe("");
      const count = records.length;
      dispatchEvent(new Event("resize"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(records).toHaveLength(count);
    } finally {
      observer.disconnect();
    }
  });

  it("responds to stylesheet edits and nested additions and removals while lifted", async () => {
    const sheet = add(document.createElement("style"));
    sheet.textContent = ".kept { bottom: 30px; }";
    control();
    start();
    expect(element.style.bottom).toBe("68px");
    sheet.firstChild!.nodeValue = ".kept { bottom: 120px; }";
    await expect.poll(bottom).toBe(120);
    expect(element.style.bottom).toBe("");
    sheet.textContent = ".kept { bottom: 30px; }";
    await expect.poll(bottom).toBe(68);
    const container = document.createElement("section");
    const nested = document.createElement("style");
    nested.textContent = ".kept { bottom: 140px; }";
    container.append(nested);
    add(container);
    await expect.poll(bottom).toBe(140);
    container.remove();
    await expect.poll(bottom).toBe(68);
    const addedSheet = add(document.createElement("style"));
    addedSheet.textContent = ".kept { bottom: 150px; }";
    await expect.poll(bottom).toBe(150);
    addedSheet.remove();
    await expect.poll(bottom).toBe(68);
  });

  it("follows stylesheet links added and removed alone or inside a container", async () => {
    control();
    start();
    for (const nested of [false, true]) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "data:text/css,.kept%20%7B%20bottom%3A%20130px%3B%20%7D";
      const loaded = new Promise<void>((resolve, reject) => {
        link.onload = () => resolve();
        link.onerror = () => reject(new Error("stylesheet failed to load"));
      });
      const container = document.createElement("section");
      if (nested) container.append(link);
      add(nested ? container : link);
      await loaded;
      await expect.poll(bottom).toBe(130);
      expect(element.style.bottom).toBe("");
      (nested ? container : link).remove();
      await expect.poll(bottom).toBe(68);
    }
  });

  it("ignores probe and internal mutations but measures external child-list changes", async () => {
    const join = control();
    start();
    const geometry = vi.spyOn(join, "getBoundingClientRect");
    try {
      element.append(document.createElement("span"));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(geometry).not.toHaveBeenCalled();
      const outside = add(document.createElement("section"));
      await expect.poll(() => geometry.mock.calls.length).toBeGreaterThan(0);
      const afterExternal = geometry.mock.calls.length;
      element.classList.add("another-class");
      await expect.poll(() => geometry.mock.calls.length).toBeGreaterThan(afterExternal);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const afterRefresh = geometry.mock.calls.length;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      expect(geometry).toHaveBeenCalledTimes(afterRefresh);
      outside.remove();
      await expect.poll(() => geometry.mock.calls.length).toBeGreaterThan(afterRefresh);
    } finally {
      geometry.mockRestore();
    }
  });

  it("refreshes the resting position after a viewport resize while lifted", async () => {
    const sheet = add(document.createElement("style"));
    sheet.textContent = ".kept { bottom: 24px; } @media (max-width: 700px) { .kept { bottom: 120px; } }";
    control();
    start();
    expect(element.style.bottom).toBe("68px");
    await page.viewport(600, 800);
    await expect.poll(bottom).toBe(120);
    expect(element.style.bottom).toBe("");
    await page.viewport(1280, 800);
    await expect.poll(bottom).toBe(68);
  });

  it("refreshes on stylesheet loads but not other loads or loads after release", async () => {
    const sheet = add(document.createElement("style"));
    sheet.textContent = ".kept { bottom: var(--rest, 24px); }";
    control();
    const release = start();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    add(link);
    const image = add(document.createElement("img"));
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      document.documentElement.style.setProperty("--rest", "120px");
      image.dispatchEvent(new Event("load"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(element.style.bottom).toBe("68px");
      link.dispatchEvent(new Event("load"));
      await expect.poll(bottom).toBe(120);
      document.documentElement.style.setProperty("--rest", "24px");
      link.dispatchEvent(new Event("load"));
      await expect.poll(bottom).toBe(68);
      release();
      document.documentElement.style.setProperty("--rest", "140px");
      link.dispatchEvent(new Event("load"));
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(element.style.bottom).toBe("68px");
    } finally {
      document.documentElement.style.removeProperty("--rest");
    }
  });

  it("measures again when the window resizes", async () => {
    const join = control("right: auto; left: 16px");
    start();
    expect(bottom()).toBe(24);
    await page.viewport(390, 844);
    // At 390px the column runs from 6px to 366px, over the control.
    await expect.poll(() => above(join)).toBe(8);
  });

  it("lets go of the page and the window when released", async () => {
    const join = control("display: none");
    const release = start();
    release();
    join.style.display = "";
    const wide = control("right: auto; left: 16px");
    await page.viewport(390, 844);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(bottom()).toBe(24);
    expect(above(wide)).toBeLessThan(8);
  });
});
