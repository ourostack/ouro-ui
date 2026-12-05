import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

function Probe({ wrong = false }: { wrong?: boolean }) {
  useDevWarnings("Probe", () => [wrong && ["wrong is not a prop", "<Probe>"]]);
  return <span>probe</span>;
}

const root = document.documentElement;
const checkAgain = () => delete (window as unknown as Record<symbol, unknown>)[Symbol.for("ouro-ui.theme-checked")];
let mounted: Root | undefined;
let warn: ReturnType<typeof vi.spyOn>;

async function render(node: React.ReactNode) {
  mounted = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => mounted!.render(node));
}

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => mounted?.unmount());
  mounted = undefined;
  vi.restoreAllMocks();
  root.style.removeProperty("--ouro-layer");
  root.removeAttribute("data-ouro-feel-fallback");
  document.body.replaceChildren();
});

describe("useDevWarnings", () => {
  it("logs each message a component collects once per instance, after render", async () => {
    await render(<Probe wrong />);
    await act(async () => mounted!.render(<Probe wrong />));
    expect(warn.mock.calls).toEqual([["[ouro-ui] Probe: wrong is not a prop. Fix: <Probe>."]]);
  });

  it("says nothing about the theme on a page that has ouro-base", async () => {
    checkAgain();
    await render(<Probe />);
    expect(warn).not.toHaveBeenCalled();
  });

  it("scales overlapping squircle radii by the tightest side ratio without inheriting it into nested hosts", async () => {
    root.setAttribute("data-ouro-feel-fallback", "");
    await render(<Probe />);
    const parent = document.createElement("div");
    parent.style.cssText = "width:100px;height:40px;font-size:24px;--sq-clip:shape(from 0 0, close);--sq-tl:1em;--sq-tr:1em;--sq-br:1em;--sq-bl:1em";
    const child = document.createElement("div");
    child.style.cssText = "width:100px;height:100px;--sq-clip:shape(from 0 0, close);--sq-tl:10px;--sq-tr:10px;--sq-br:10px;--sq-bl:10px";
    parent.append(child);
    document.body.append(parent);
    await expect.poll(() => getComputedStyle(parent).getPropertyValue("--sq-overlap")).toBe("0.83333333");
    await expect.poll(() => getComputedStyle(child).getPropertyValue("--sq-overlap")).toBe("1");
    parent.style.width = "200px";
    parent.style.height = "100px";
    await expect.poll(() => getComputedStyle(parent).getPropertyValue("--sq-overlap")).toBe("1");
  });

  it("tells a page without ouro-base the command to add it, when the first component mounts and not again", async () => {
    checkAgain();
    root.style.setProperty("--ouro-layer", "initial");
    await render(<Probe />);
    await render(<Probe />);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/^\[ouro-ui\] theme: ouro-base is not in this page's CSS .+ Fix: npx shadcn@latest add ourostack\/ouro-ui\/ouro-base#v\d+\.\d+\.\d+\.$/);
  });
});
