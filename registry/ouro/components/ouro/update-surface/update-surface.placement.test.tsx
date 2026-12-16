import { createRoot, type Root } from "react-dom/client";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "@/registry/ouro/components/ouro/dialog/dialog";
import { AlertDialogRoot, DialogPopup, DialogPortal, DialogTitle, DialogViewport } from "@/registry/ouro/components/ouro/dialog/dialog-parts";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { UpdateChit, UpdateSurface } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { updatePlacementProblem } from "@/registry/ouro/lib/ouro/update-placement";

let root: Root;
let host: HTMLElement;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  vi.restoreAllMocks();
});
async function render(node: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(node));
}
const none = () => {};
// A ResizeObserver reports in the frame after it observes, so two frames cover its first report.
const frames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
const wrappers: Record<string, (children: ReactNode) => ReactNode> = {
  "aria-modal": (children) => <div role="dialog" aria-modal="true">{children}</div>,
  "native modal dialog": (children) => <dialog ref={(node) => { node?.showModal(); }}>{children}</dialog>,
  Dialog: (children) => <Dialog title="Updates" open onOpenChange={none} presentation="dialog">{children}</Dialog>,
  AlertDialog: (children) => <AlertDialogRoot open onOpenChange={none}><DialogPortal><DialogViewport><DialogPopup><DialogTitle>Updates</DialogTitle>{children}</DialogPopup></DialogViewport></DialogPortal></AlertDialogRoot>,
  "modal Sheet": (children) => <Sheet title="Updates" open onOpenChange={none}>{children}</Sheet>,
};
const controls = {
  UpdateSurface: <UpdateSurface state="current" appName="Tandem" />,
  UpdateChit: <UpdateChit state="readyToRelaunch" onOpen={none} />,
};

describe("Update placement", () => {
  for (const [component, child] of Object.entries(controls)) {
    for (const [kind, wrap] of Object.entries(wrappers)) {
      it(`names the non-blocking fix for ${component} inside ${kind}`, async () => {
        await render(wrap(child));
        await expect.poll(() => warn.mock.calls.flat().join("\n")).toContain(`[ouro-ui] ${component}: an update must not block`);
        const messages = warn.mock.calls.filter(([text]: unknown[]) => String(text).startsWith(`[ouro-ui] ${component}:`));
        expect(messages).toHaveLength(1);
        expect(messages[0]![0]).toContain("Fix: give the update its own compact window");
        expect(messages[0]![0]).toContain("announceUpdated({ appName, version })");
      });
    }

    it(`names the own-window fix for ${component} in a non-modal Sheet, and not on a page`, async () => {
      await render(<>{child}</>);
      expect(warn).not.toHaveBeenCalled();
      await act(async () => root.render(<Sheet title="Updates" modal={false} open onOpenChange={none}>{child}</Sheet>));
      await expect.poll(() => warn.mock.calls.flat().join("\n")).toContain(`[ouro-ui] ${component}: an update must not fill a Sheet`);
      expect(warn.mock.calls.flat().join("\n")).toContain("its own compact window");
    });

    it(`leaves ${component} in a non-modal native dialog without a placement message`, async () => {
      await render(<dialog ref={(node) => { node?.show(); }}>{child}</dialog>);
      expect(warn).not.toHaveBeenCalled();
    });

    it(`detects a native dialog opened after ${component} mounts, once per instance`, async () => {
      await render(<dialog>{child}</dialog>);
      expect(warn).not.toHaveBeenCalled();
      const dialog = host.querySelector("dialog")!;
      await act(async () => dialog.showModal());
      await expect.poll(() => warn.mock.calls.length).toBe(1);
      await act(async () => { dialog.close(); dialog.showModal(); });
      expect(warn).toHaveBeenCalledOnce();
    });
  }

  it("warns when the update sits alone in a container over twice its height, and not for a window or a snug container", async () => {
    await render(<div style={{ height: 120 }}><UpdateSurface state="current" appName="Tandem" /></div>);
    await expect.poll(() => warn.mock.calls.flat().join("\n")).toContain("an update is in a container much taller than itself");
    await act(async () => root.render(<div style={{ height: 800 }}><UpdateSurface state="current" appName="Tandem" presentation="window" /></div>));
    await act(async () => root.render(<div><UpdateSurface state="current" appName="Tandem" /></div>));
    await act(async () => root.render(<div style={{ height: 800 }}><UpdateSurface state="current" appName="Tandem" /><p>More settings</p></div>));
    expect(warn).toHaveBeenCalledOnce();
  });

  it("re-checks the container when it resizes", async () => {
    await render(<div id="box"><UpdateSurface state="current" appName="Tandem" /></div>);
    expect(warn).not.toHaveBeenCalled();
    await act(async () => { host.querySelector<HTMLElement>("#box")!.style.height = "900px"; });
    await expect.poll(() => warn.mock.calls.length).toBe(1);
  });

  it("checks a chit that becomes visible after mounting and preserves its ref", async () => {
    const ref = { current: null as (HTMLButtonElement & HTMLSpanElement) | null };
    await render(<div aria-modal="true"><UpdateChit state="current" onOpen={none} ref={ref} /></div>);
    expect(warn).not.toHaveBeenCalled();
    await act(async () => root.render(<div aria-modal="true"><UpdateChit state="readyToRelaunch" onOpen={none} ref={ref} /></div>));
    expect(warn).toHaveBeenCalledOnce();
    expect(ref.current?.textContent).toBe("Update ready");
    await act(async () => root.render(<div aria-modal="true"><UpdateChit state="updateAvailable" onOpen={none} ref={ref} /></div>));
    expect(warn).toHaveBeenCalledOnce();
  });

  it("detects an ancestor that becomes modal after rendering", async () => {
    await render(<div role="dialog" aria-modal="false">{controls.UpdateSurface}</div>);
    await frames();
    expect(warn).not.toHaveBeenCalled();
    await act(async () => host.firstElementChild!.setAttribute("aria-modal", "true"));
    expect(warn).toHaveBeenCalledOnce();
  });

  it("stops watching ancestors when the update unmounts", async () => {
    await render(<div role="dialog" aria-modal="false">{controls.UpdateSurface}</div>);
    const dialog = host.firstElementChild!;
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    await act(async () => root.render(<div role="dialog" aria-modal="false" />));
    expect(disconnect).toHaveBeenCalled();
    await act(async () => dialog.setAttribute("aria-modal", "true"));
    expect(warn).not.toHaveBeenCalled();
  });

  it("stays silent for a window in a tall container, even after the container resizes", async () => {
    await render(<div id="box" style={{ height: 800 }}><UpdateSurface state="current" appName="Tandem" presentation="window" /></div>);
    await frames();
    await act(async () => { host.querySelector<HTMLElement>("#box")!.style.height = "900px"; });
    await frames();
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns when a chit sits alone in a tall container", async () => {
    await render(<div style={{ height: 800 }}><UpdateChit state="readyToRelaunch" onOpen={none} /></div>);
    await expect.poll(() => warn.mock.calls.flat().join("\n")).toContain("UpdateChit: an update is in a container much taller than itself");
  });

  it("stops watching the container when the update unmounts", async () => {
    await render(<div>{controls.UpdateSurface}</div>);
    const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
    await act(async () => root.render(<div />));
    expect(disconnect).toHaveBeenCalled();
  });

  it("judges height unless told the node is in a window of its own", async () => {
    await render(<div style={{ height: 800 }}><p style={{ height: 20 }}>Update</p></div>);
    const node = host.querySelector("p")!;
    expect(updatePlacementProblem(node)).toBe("tall");
    expect(updatePlacementProblem(node, true)).toBeNull();
  });

  it("leaves a container exactly twice the update's height alone", async () => {
    await render(<div style={{ height: 40 }}><p style={{ height: 20, margin: 0 }}>Update</p></div>);
    expect(updatePlacementProblem(host.querySelector("p")!)).toBeNull();
  });
});
