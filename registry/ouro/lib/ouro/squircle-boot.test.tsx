import { expect, it, vi } from "vitest";
import { bootSquircle } from "@/registry/ouro/lib/ouro/squircle-boot";

it("loads nothing where corner-shape is supported", async () => {
  const style = document.createElement("style");
  style.textContent = ":root { --sq-hosts: .sq-probe }";
  document.head.append(style);
  const host = document.body.appendChild(document.createElement("div"));
  host.className = "sq-probe";
  host.style.cssText = "width:80px;height:20px";
  const supports = vi.spyOn(CSS, "supports").mockReturnValue(true);
  bootSquircle();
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
  bootSquircle();
  supports.mockRestore();
  await expect.poll(() => host.style.getPropertyValue("--sq-m")).toBe("10px");
  style.remove();
  host.remove();
});
