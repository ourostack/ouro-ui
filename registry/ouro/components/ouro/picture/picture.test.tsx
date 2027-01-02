import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Picture } from "@/registry/ouro/components/ouro/picture/picture";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { AppFilesProvider, type AppFiles } from "@/registry/ouro/lib/ouro/app-files";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pictures, plainPng, shownPicture } from "@/registry/ouro/lib/ouro/testing/pictures";

/** Files that answer a read only when the test says so, when `held` is on. */
function appFiles() {
  const kept = new Map<string, Uint8Array>();
  const watchers = new Set<Parameters<AppFiles["watch"]>[0]>();
  const waiting: (() => void)[] = [];
  const tell: Parameters<AppFiles["watch"]>[0] = (path, change) => watchers.forEach((watcher) => watcher(path, change));
  const files = {
    held: false,
    read: vi.fn(async (path: string) => {
      const bytes = kept.get(path);
      if (files.held) await new Promise<void>((resolve) => waiting.push(resolve));
      if (!bytes) throw new Error("missing");
      return bytes;
    }),
    watch(changed: Parameters<AppFiles["watch"]>[0]) { watchers.add(changed); return () => { watchers.delete(changed); }; },
    write(path: string, bytes: Uint8Array) { kept.set(path, bytes); tell(path, "written"); },
    delete(path: string) { kept.delete(path); tell(path, "deleted"); },
    answer() { waiting.splice(0).forEach((resolve) => resolve()); },
  };
  return files;
}

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
async function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(element));
  return { host, root };
}
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
});

const image = (host: HTMLElement) => host.querySelector("img");
const shown = async (host: HTMLElement) => {
  await expect.poll(() => image(host)?.complete).toBe(true);
  return shownPicture(image(host)!);
};
/** Long enough for a read and a decode that should change nothing to have changed it. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
const face = <Picture label="A drawing from Sam" file="face" emoji="👀" paper="#f4e6d0" />;

describe("Picture", () => {
  it("draws the emoji under its label until the file is written, then the picture on its paper, in the same place", async () => {
    const files = appFiles();
    const { host } = await mount(<AppFilesProvider files={files}>Before {face} after</AppFilesProvider>);
    const root = host.querySelector<HTMLElement>('[role="img"]')!;
    expect(root.getAttribute("aria-label")).toBe("A drawing from Sam");
    const place = () => [root, host].map((element) => JSON.stringify(element.getBoundingClientRect()));
    const before = place();
    expect(root.textContent).toBe("👀");
    expect(root.querySelector('[data-slot="picture-emoji"]')!.getAttribute("aria-hidden")).toBe("true");
    expect(root.querySelector('[data-slot="picture-drawing"]')).toBeNull();
    files.write("face", await plainPng("red"));
    expect(await shown(host)).toEqual({ size: [16, 16], start: "red", end: "red" });
    expect(root.textContent).toBe("");
    const paper = root.querySelector<HTMLElement>('[data-slot="picture-drawing"]')!;
    expect(getComputedStyle(paper).backgroundColor).toBe("rgb(244, 230, 208)");
    expect(paper.getAttribute("aria-hidden")).toBe("true");
    expect(image(host)!.alt).toBe("");
    expect(image(host)!.draggable).toBe(false);
    expect((await (await fetch(image(host)!.src)).blob()).type).toBe("image/png");
    expect(place()).toEqual(before);
    expect(image(host)!.getBoundingClientRect().width).toBe(root.getBoundingClientRect().width);
  });

  it("has no paper unless it is given one", async () => {
    const files = appFiles();
    files.write("face", await plainPng("red"));
    const { host } = await mount(<AppFilesProvider files={files}><Picture label="Face" file="face" emoji="👀" /></AppFilesProvider>);
    await shown(host);
    expect(getComputedStyle(host.querySelector('[data-slot="picture-drawing"]')!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("keeps the first picture through later writes, in every place that draws the file and after it is drawn again", async () => {
    const files = appFiles();
    files.write("face", await plainPng("red"));
    const { host, root } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await shown(host);
    const { src } = image(host)!;
    files.write("face", await plainPng("blue"));
    await settle();
    expect(image(host)!.src).toBe(src);
    await act(async () => root.render(<AppFilesProvider files={files}>{null}</AppFilesProvider>));
    files.write("face", await plainPng("blue"));
    await act(async () => root.render(<AppFilesProvider files={files}>{face}<Reaction label="Face" emoji="👀" picture="face" /></AppFilesProvider>));
    // There at once: no emoji first, and no second look at the file.
    expect([...host.querySelectorAll("img")].map((drawn) => drawn.src)).toEqual([src, src]);
    expect(files.read).toHaveBeenCalledTimes(1);
    expect((await shown(host)).start).toBe("red");
  });

  it("goes back to the emoji when the file is deleted, and shows what is written next", async () => {
    const files = appFiles();
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    files.write("face", await plainPng("red"));
    const { host } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await shown(host);
    const { src } = image(host)!;
    await act(async () => files.delete("face"));
    expect(image(host)).toBeNull();
    expect(host.textContent).toBe("👀");
    expect(revoked.mock.calls).toEqual([[src]]);
    files.write("face", await plainPng("blue"));
    expect((await shown(host)).start).toBe("blue");
  });

  it("stays the emoji for a file it can't show, and shows the picture written over it", async () => {
    const files = appFiles();
    const png = await plainPng("red");
    const broken = pictures.turnedJpeg.slice();
    // Everything is there, and its tables are nonsense.
    broken.fill(0xfe, broken.findIndex((byte, at) => byte === 0xff && broken[at + 1] === 0xc4) + 4, broken.findIndex((byte, at) => byte === 0xff && broken[at + 1] === 0xc4) + 24);
    const wrong: Record<string, Uint8Array> = {
      "missing.png": new Uint8Array(),
      "short.png": png.slice(0, -1),
      "wide.png": await plainPng("red", 1025, 4),
      "words.png": new TextEncoder().encode("Not a picture"),
      "broken.jpeg": broken,
    };
    for (const [path, bytes] of Object.entries(wrong)) if (bytes.length) files.write(path, bytes);
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    const { host } = await mount(<AppFilesProvider files={files}>{Object.keys(wrong).map((path) => <Picture key={path} label={path} file={path} emoji="👀" paper="#f4e6d0" />)}</AppFilesProvider>);
    await settle();
    expect(host.textContent).toBe("👀👀👀👀👀");
    expect(host.querySelector('img, [data-slot="picture-drawing"]')).toBeNull();
    expect(files.read).toHaveBeenCalledTimes(5);
    expect(revoked).toHaveBeenCalledTimes(1);
    for (const path of Object.keys(wrong)) files.write(path, png);
    await expect.poll(() => host.querySelectorAll("img").length).toBe(5);
    expect(host.textContent).toBe("");
  });

  it("looks again when the file is written during a look, and not when it is only drawn again", async () => {
    const files = appFiles();
    files.held = true;
    const { host, root } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await act(async () => root.render(<AppFilesProvider files={files}>{null}</AppFilesProvider>));
    await act(async () => root.render(<AppFilesProvider files={files}>{face}</AppFilesProvider>));
    expect(files.read).toHaveBeenCalledTimes(1);
    files.write("face", await plainPng("blue"));
    expect(files.read).toHaveBeenCalledTimes(1);
    files.held = false;
    files.answer();
    expect((await shown(host)).start).toBe("blue");
    expect(files.read).toHaveBeenCalledTimes(2);
    files.write("other", await plainPng("blue"));
    await settle();
    expect(files.read).toHaveBeenCalledTimes(2);
  });

  it("shows a file written while it was off the page, when the look it began there is still going", async () => {
    const files = appFiles();
    files.held = true;
    const { host, root } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await act(async () => root.render(<AppFilesProvider files={files}>{null}</AppFilesProvider>));
    files.write("face", await plainPng("blue"));
    await act(async () => root.render(<AppFilesProvider files={files}>{face}</AppFilesProvider>));
    files.held = false;
    files.answer();
    expect((await shown(host)).start).toBe("blue");
    expect(files.read).toHaveBeenCalledTimes(2);
  });

  it("looks once when it is drawn again during a look that finds nothing, and not at a write after it has gone", async () => {
    const files = appFiles();
    files.held = true;
    const { root } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await act(async () => root.render(<AppFilesProvider files={files}><div>{face}</div></AppFilesProvider>));
    files.held = false;
    files.answer();
    await settle();
    expect(files.read).toHaveBeenCalledTimes(1);
    await act(async () => root.render(null));
    files.write("face", await plainPng("red"));
    await settle();
    expect(files.read).toHaveBeenCalledTimes(1);
  });

  it("goes on hearing of writes when another place that drew the same file has gone", async () => {
    const files = appFiles();
    const { host, root } = await mount(<AppFilesProvider files={files}>{face}<Reaction label="Face" emoji="👀" picture="face" /></AppFilesProvider>);
    await settle();
    await act(async () => root.render(<AppFilesProvider files={files}>{face}</AppFilesProvider>));
    files.write("face", await plainPng("red"));
    expect((await shown(host)).start).toBe("red");
  });

  it("draws the new file when it is given another, and no file for a reaction without one", async () => {
    const files = appFiles();
    files.write("one", await plainPng("red"));
    files.write("two", await plainPng("blue"));
    const draw = (file: string) => <AppFilesProvider files={files}><Picture label="Face" file={file} emoji="👀" /><Reaction label="Like" emoji="👍" /></AppFilesProvider>;
    const { host, root } = await mount(draw("one"));
    expect((await shown(host)).start).toBe("red");
    await act(async () => root.render(draw("two")));
    await expect.poll(() => image(host) && shownPicture(image(host)!).start).toBe("blue");
    expect(files.read.mock.calls).toEqual([["one"], ["two"]]);
  });

  it("forgets a file deleted after its picture has gone, or during a look that finds nothing, without an error", async () => {
    const files = appFiles();
    const errors: unknown[] = [];
    const hear = (event: PromiseRejectionEvent) => { event.preventDefault(); errors.push(event.reason); };
    window.addEventListener("unhandledrejection", hear);
    files.write("face", await plainPng("red"));
    const { host, root } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await shown(host);
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    await act(async () => root.render(null));
    expect(() => files.delete("face")).not.toThrow();
    expect(revoked).toHaveBeenCalledTimes(1);
    files.held = true;
    await act(async () => root.render(<AppFilesProvider files={files}>{face}</AppFilesProvider>));
    await act(async () => files.delete("face"));
    files.answer();
    await settle();
    window.removeEventListener("unhandledrejection", hear);
    expect(errors).toEqual([]);
    expect(host.textContent).toBe("👀");
  });

  it("looks once more only once for a write during a look that finds nothing", async () => {
    const files = appFiles();
    files.held = true;
    await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    files.write("face", new Uint8Array([1]));
    files.held = false;
    files.answer();
    await settle();
    expect(files.read).toHaveBeenCalledTimes(2);
  });

  it("never shows a picture that was deleted while it was being read", async () => {
    const files = appFiles();
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    files.write("face", await plainPng("red"));
    files.held = true;
    const { host } = await mount(<AppFilesProvider files={files}>{face}</AppFilesProvider>);
    await act(async () => files.delete("face"));
    files.answer();
    await settle();
    expect(host.textContent).toBe("👀");
    expect(image(host)).toBeNull();
    expect(revoked).toHaveBeenCalledTimes(1);
    files.held = false;
    files.write("face", await plainPng("blue"));
    expect((await shown(host)).start).toBe("blue");
  });

  it("turns a JPEG the way it says, and shows the picture and not the thumbnail kept in it", async () => {
    const files = appFiles();
    files.write("turned", pictures.turnedJpeg);
    files.write("thumbnail", new Uint8Array([...pictures.thumbnailJpeg, ...new TextEncoder().encode("and more")]));
    const { host } = await mount(<AppFilesProvider files={files}><p><Picture label="Turned" file="turned" emoji="👀" /></p><section><Picture label="Thumbnail" file="thumbnail" emoji="👀" /></section></AppFilesProvider>);
    expect(await shown(host.querySelector("p")!)).toEqual({ size: [16, 32], start: "red", end: "blue" });
    expect(await shown(host.querySelector("section")!)).toEqual({ size: [16, 16], start: "blue", end: "blue" });
  });

  it("holds a moving picture at its first frame, and shows a still WebP as it is", async () => {
    const files = appFiles();
    const closed = vi.spyOn(ImageBitmap.prototype, "close");
    const draw = (["movingPng", "movingWebp", "lossyWebp"] as const).map((name) => { files.write(name, pictures[name]); return <p key={name}><Picture label={name} file={name} emoji="👀" /></p>; });
    const { host } = await mount(<AppFilesProvider files={files}>{draw}</AppFilesProvider>);
    await Promise.all([...host.querySelectorAll("p")].map((place) => shown(place)));
    expect(closed).toHaveBeenCalledTimes(2);
    // Two of its frames' time, so one that still moved would be past its red.
    await settle();
    await settle();
    const drawn = await Promise.all([...host.querySelectorAll("p")].map((place) => shown(place)));
    expect(drawn.map(({ start }) => start)).toEqual(["red", "red", "blue"]);
    // A file with one frame can't move.
    const types = await Promise.all([...host.querySelectorAll("img")].slice(0, 2).map(async ({ src }) => new TextDecoder("latin1").decode(await (await fetch(src)).arrayBuffer())));
    for (const bytes of types) expect(bytes).not.toMatch(/acTL|ANIM/);
  });

  it("fits the whole picture in its square, smaller than itself or larger, without cropping", async () => {
    const files = appFiles();
    files.write("wide", await plainPng("red", 1000, 500));
    files.write("tiny", await plainPng("red", 2, 4));
    const { host } = await mount(<AppFilesProvider files={files}><Picture label="Wide" file="wide" emoji="👀" /><Picture label="Tiny" file="tiny" emoji="👀" /></AppFilesProvider>);
    await expect.poll(() => host.querySelectorAll("img").length).toBe(2);
    for (const drawn of host.querySelectorAll("img")) {
      const { width, height } = drawn.getBoundingClientRect();
      expect([width, height, getComputedStyle(drawn).objectFit]).toEqual([26, 26, "contain"]);
    }
  });

  it("stays the emoji with no files around it, and on the server", async () => {
    const files = appFiles();
    files.write("face", await plainPng("red"));
    const { host } = await mount(<AppFilesProvider>{face}<Reaction label="Face" emoji="👍" picture="face" /></AppFilesProvider>);
    await settle();
    expect(host.textContent).toBe("👀👍");
    expect(files.read).not.toHaveBeenCalled();
    expect(renderToString(<AppFilesProvider files={files}>{face}</AppFilesProvider>)).toContain("👀");
  });

  it("reads another app's file of the same name from that app, and the files around it reach through one without any", async () => {
    const [mine, theirs] = [appFiles(), appFiles()];
    mine.write("face", await plainPng("red"));
    theirs.write("face", await plainPng("blue"));
    const { host } = await mount(<AppFilesProvider files={mine}><p><AppFilesProvider>{face}</AppFilesProvider></p><section><AppFilesProvider files={theirs}>{face}</AppFilesProvider></section></AppFilesProvider>);
    expect((await shown(host.querySelector("p")!)).start).toBe("red");
    expect((await shown(host.querySelector("section")!)).start).toBe("blue");
  });
});

describe("Reaction with a picture", () => {
  it("draws the picture on its paper in place of the emoji, and its button stays as it is", async () => {
    const files = appFiles();
    const press = vi.fn();
    const { host } = await mount(<AppFilesProvider files={files}><Reaction label="Cat" emoji="🐱" picture="cat" paper="#f4e6d0" onPress={press} /></AppFilesProvider>);
    const button = host.querySelector("button")!;
    const before = JSON.stringify(button.getBoundingClientRect());
    expect(button.textContent).toBe("🐱");
    expect(host.querySelector('[data-slot="picture-drawing"]')).toBeNull();
    files.write("cat", await plainPng("red"));
    await shown(host);
    expect(button.textContent).toBe("");
    expect(button.getAttribute("aria-label")).toBe("Cat");
    expect(JSON.stringify(button.getBoundingClientRect())).toBe(before);
    const paper = host.querySelector('[data-slot="picture-drawing"]')!;
    expect(getComputedStyle(paper).backgroundColor).toBe("rgb(244, 230, 208)");
    expect(paper.getBoundingClientRect().width).toBe(36);
    await act(async () => button.click());
    expect(press).toHaveBeenCalledTimes(1);
  });
});
