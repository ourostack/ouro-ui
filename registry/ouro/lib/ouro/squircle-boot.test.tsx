import { expect, it, vi } from "vitest";

it("loads nothing where corner-shape is supported", async () => {
  const style = document.createElement("style");
  style.textContent = ":root { --sq-hosts: .sq-probe }";
  document.head.append(style);
  const host = document.body.appendChild(document.createElement("div"));
  host.className = "sq-probe";
  host.style.cssText = "width:80px;height:20px";
  const supports = vi.spyOn(CSS, "supports").mockReturnValue(true);
  // A query makes the browser evaluate the module again, since components already loaded the plain one.
  // @ts-expect-error -- TypeScript cannot resolve a query string
  await import("@/registry/ouro/lib/ouro/squircle-boot?supported");
  supports.mockRestore();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(host.style.getPropertyValue("--sq-m")).toBe("");
  style.remove();
  host.remove();
});

it("loads the squircle size watcher when the boot module loads, only where corner-shape is missing", async () => {
  const style = document.createElement("style");
  style.textContent = ":root { --sq-hosts: .sq-probe }";
  document.head.append(style);
  const host = document.body.appendChild(document.createElement("div"));
  host.className = "sq-probe";
  host.style.cssText = "width:80px;height:20px";
  const supports = vi.spyOn(CSS, "supports").mockReturnValue(false);
  // @ts-expect-error -- TypeScript cannot resolve a query string
  await import("@/registry/ouro/lib/ouro/squircle-boot?missing");
  supports.mockRestore();
  await expect.poll(() => host.style.getPropertyValue("--sq-m")).toBe("10px");
  style.remove();
  host.remove();
});
