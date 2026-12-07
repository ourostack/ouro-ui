import { afterEach, describe, expect, it } from "vitest";
import { cutText } from "../feel/checks/text-cut.ts";

function mount(html: string): HTMLElement {
  const host = document.createElement("div");
  host.id = "feel-text-cut";
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

afterEach(() => document.getElementById("feel-text-cut")?.remove());

describe("cut text proves it can fail", () => {
  it("reads nothing on text that is whole, scrolling, ellipsised or fading", () => {
    const host = mount(`
      <div style="height:60px;overflow:hidden"><p style="margin:0;line-height:20px">Whole line</p></div>
      <div style="height:30px;overflow:auto"><p style="margin:0;line-height:20px">One<br>Two<br>Three</p></div>
      <div style="width:40px;height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><span>A long label that ellipsises</span></div>
      <div style="height:30px;overflow:hidden;-webkit-mask-image:linear-gradient(#000 60%,transparent)"><p style="margin:0;line-height:20px">One<br>Two<br>Three</p></div>`);
    expect(cutText(host)).toEqual([]);
  });

  it("reads nothing on a list scrolled to a partial row, in a scroll box or a tall clipping pane", () => {
    const rows = Array.from({ length: 12 }, (_, i) => `<p style="margin:0;line-height:20px">Row ${i}</p>`).join("");
    const host = mount(`
      <div id="a" style="height:110px;overflow:auto">${rows}</div>
      <div id="b" style="height:110px;overflow:hidden">${rows}</div>`);
    host.querySelector<HTMLElement>("#a")!.scrollTop = 5;
    host.querySelector<HTMLElement>("#b")!.scrollTop = 5;
    expect(cutText(host)).toEqual([]);
  });

  it("finds a row a floating head hard-cuts over a scrolled list", () => {
    const rows = Array.from({ length: 12 }, (_, i) => `<p style="margin:0;line-height:20px">Row ${i}</p>`).join("");
    const host = mount(`<div style="position:relative"><div id="l" style="height:110px;overflow:auto">${rows}</div><div style="position:absolute;left:0;right:0;top:0;height:30px;background:rgb(255,255,255)">Head</div></div>`);
    host.querySelector<HTMLElement>("#l")!.scrollTop = 5;
    expect(cutText(host).map((c) => c.text)).toEqual(["Row 1"]);
  });

  it("reads nothing on a tight control, a scroll edge above a footer, or an invisible overlay", () => {
    const rows = Array.from({ length: 12 }, (_, i) => `<p style="margin:0;line-height:20px">Row ${i}</p>`).join("");
    const host = mount(`
      <div style="overflow:hidden;line-height:1;height:16px;font:12px sans-serif"><span>Label</span></div>
      <div id="l" style="height:60px;overflow:auto">${rows}</div><div style="background:#fff;height:40px">footer</div>
      <div style="position:relative"><p style="margin:0">Hello</p><div style="position:absolute;top:0;height:8px;width:200px;background:#fff;opacity:0"></div></div>`);
    host.querySelector<HTMLElement>("#l")!.scrollTop = 10;
    expect(cutText(host)).toEqual([]);
  });

  it("finds a line an overflow-hidden box cuts through", () => {
    const host = mount(`<div style="height:30px;overflow:hidden"><p style="margin:0;line-height:20px">One<br>Two<br>Three</p></div>`);
    const cut = cutText(host);
    expect(cut.map((c) => c.text)).toEqual(["Two"]);
    expect(cut[0]!.shown).toBeLessThan(0.92);
  });

  it("finds a line a clip-path polygon cuts through, the floating-header case", () => {
    const host = mount(`<div style="height:100px;clip-path:polygon(0 25px,100% 25px,100% 100%,0 100%)"><p style="margin:0;line-height:20px">One<br>Two<br>Three</p></div>`);
    expect(cutText(host).map((c) => c.text)).toEqual(["Two"]);
  });

  it("finds a line an opaque element covers part of", () => {
    const host = mount(`<div style="position:relative"><p style="margin:0;line-height:20px">Under the card</p><div style="position:absolute;left:0;top:0;width:200px;height:10px;background:rgb(255,255,255)"></div></div>`);
    expect(cutText(host).map((c) => c.text)).toEqual(["Under the card"]);
  });

  const scrolledRows = (head: string) => {
    const rows = Array.from({ length: 12 }, (_, i) => `<p style="margin:0;line-height:20px">Row ${i}</p>`).join("");
    const host = mount(`<div style="position:relative"><div id="l" style="height:110px;overflow:auto">${rows}</div>${head}</div>`);
    host.querySelector<HTMLElement>("#l")!.scrollTop = 5;
    return host;
  };
  const headStyle = "position:absolute;left:0;right:0;top:0;height:30px;background:rgba(255,255,255,0.92)";

  it("reads heavy glass over a scrolled row as a wash, not a cut", () => {
    const host = scrolledRows(`<div style="${headStyle};backdrop-filter:blur(64px);-webkit-backdrop-filter:blur(64px)">Head</div>`);
    expect(cutText(host)).toEqual([]);
  });

  it("still finds a row cut by an opaque head, and by a lightly blurred one", () => {
    expect(cutText(scrolledRows(`<div style="${headStyle}">Head</div>`)).map((c) => c.text)).toEqual(["Row 1"]);
    document.getElementById("feel-text-cut")?.remove();
    const light = scrolledRows(`<div style="${headStyle};backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)">Head</div>`);
    expect(cutText(light).map((c) => c.text)).toEqual(["Row 1"]);
  });

  it("reads nothing on a line scrolled out of its box, under a toolbar drawn over that spot", () => {
    const rows = Array.from({ length: 12 }, (_, i) => `<p style="margin:0;line-height:20px">Row ${i}</p>`).join("");
    const host = mount(`<div style="position:relative;padding-top:40px"><div style="position:absolute;left:0;right:0;top:0;height:35px;background:rgb(255,255,255)">Toolbar</div><div id="l" style="height:110px;overflow:auto">${rows}</div></div>`);
    host.querySelector<HTMLElement>("#l")!.scrollTop = 40;
    expect(cutText(host)).toEqual([]);
  });
});
