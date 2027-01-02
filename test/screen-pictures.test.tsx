import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { OuroScreen } from "@/registry/ouro/components/ouro/ouro-screen/ouro-screen";
import { screenCatalog, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import { BrowserStore } from "@/registry/ouro/lib/ouro/app-host-browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import screensText from "@/test/fixtures/a2ui/screen/screens.cases.json?raw";
import { plainPng, shownPicture } from "@/registry/ouro/lib/ouro/testing/pictures";

const node = (id: string, component: string, props: ComposedNode["props"] = {}, children: ComposedNode[] = []): ComposedNode => ({ id, component, props, children });
const picture = (id: string, extra: ComposedNode["props"] = {}) => node(id, "Screen.Picture", { label: "A drawing from Sam", file: "pictures/face.png", emoji: "👀", paper: "#f4e6d0", ...extra });
const catalog = screenCatalog();
const live = new AbortController().signal;
const cleanups: (() => unknown)[] = [];

/** An app's real saved files, and a write or delete as the app's own code makes one. */
function savedFiles() {
  const name = `test-${crypto.randomUUID()}`;
  const store = new BrowserStore(name);
  cleanups.push(() => new Promise((resolve, reject) => {
    store.close();
    const request = indexedDB.deleteDatabase(`ouro-app:${name}`);
    request.onsuccess = resolve;
    request.onerror = reject;
  }));
  return {
    files: store.files,
    write: (path: string, bytes: Uint8Array) => store.perform({ id: "write", kind: "file-write", input: { path, bytes } }, live),
  };
}

async function mount(element: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  const root: Root = createRoot(host);
  cleanups.push(async () => { await act(async () => root.unmount()); host.remove(); });
  await act(async () => root.render(element));
  return { host, root };
}
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
});

const places = (host: HTMLElement) => [...host.querySelectorAll('[data-slot="picture"], [data-ouro="item"], [data-ouro="text"], button')].map((element) => JSON.stringify(element.getBoundingClientRect()));
const shown = (element: Element) => shownPicture(element.querySelector("img")!);

describe("OuroScreen pictures", () => {
  it("shows a picture written after the tree is drawn, moves nothing for it, and keeps it when another is written", async () => {
    const { files, write } = savedFiles();
    const tree = node("root", "Stack", {}, [
      picture("alone"),
      node("row", "Screen.Item", { title: "Sam", description: "Sent a drawing", media: "face", mediaSize: "lg" }, [picture("face")]),
      node("after", "Text", { text: "After" }),
      node("cat", "Screen.Reaction", { label: "Cat", emoji: "🐱", picture: "pictures/face.png", paper: "#f4e6d0" }),
    ]);
    const report = vi.fn();
    const screen = <OuroScreen catalog={catalog} tree={tree} files={files} onEvent={() => tree} onProblems={report} />;
    const { host, root } = await mount(screen);
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain("👀");
    const before = places(host);
    expect(before.length).toBeGreaterThanOrEqual(5);
    await write("pictures/face.png", await plainPng("red"));
    await expect.poll(() => host.querySelectorAll("img").length).toBe(3);
    expect(host.textContent).not.toMatch(/👀|🐱/u);
    expect(shown(host).start).toBe("red");
    expect(places(host)).toEqual(before);
    const sources = [...host.querySelectorAll("img")].map(({ src }) => src);
    await write("pictures/face.png", await plainPng("blue"));
    await act(async () => root.render(screen));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
    expect([...host.querySelectorAll("img")].map(({ src }) => src)).toEqual(sources);
    expect(places(host)).toEqual(before);
    expect(report).not.toHaveBeenCalled();
  });

  it("fills an item's place for media, whichever size the item gives it", async () => {
    const { files, write } = savedFiles();
    await write("pictures/face.png", await plainPng("red"));
    const tree = node("root", "Stack", {}, [
      node("small", "Screen.Item", { title: "Small", media: "one" }, [picture("one")]),
      node("large", "Screen.Item", { title: "Large", media: "two", mediaSize: "lg" }, [picture("two")]),
    ]);
    const { host } = await mount(<OuroScreen catalog={catalog} tree={tree} files={files} onEvent={() => tree} onProblems={() => {}} />);
    await expect.poll(() => host.querySelectorAll("img").length).toBe(2);
    const pairs = [...host.querySelectorAll<HTMLElement>('[data-slot="picture"]')].map((element) => [element.getBoundingClientRect().width, element.parentElement!.clientWidth]);
    expect(pairs[0]![0]).toBe(pairs[0]![1]);
    expect(pairs[1]![0]).toBe(pairs[1]![1]);
    expect(pairs[1]![0]).toBeGreaterThan(pairs[0]![0]!);
    // The item rounds its media's corners, and a picture is never cropped.
    for (const drawn of host.querySelectorAll("img")) {
      for (let element = drawn.parentElement!; element.dataset.ouro !== "item"; element = element.parentElement!) expect(getComputedStyle(element).overflow).toBe("visible");
    }
  });

  it("draws a ring's pictures in its opened choices", async () => {
    const { files, write } = savedFiles();
    await write("pictures/face.png", await plainPng("red"));
    const tree = node("ring", "Screen.ReactionRing", { label: "React", open: true }, [
      node("cat", "Screen.Reaction", { label: "Cat", emoji: "🐱", picture: "pictures/face.png", paper: "#f4e6d0" }),
      node("like", "Screen.Reaction", { label: "Like", emoji: "👍" }),
    ]);
    const report = vi.fn();
    await mount(<OuroScreen catalog={catalog} tree={tree} files={files} onEvent={() => tree} onProblems={report} />);
    const cat = page.getByRole("button", { name: "Cat" }).element();
    await expect.poll(() => cat.querySelector("img")).not.toBeNull();
    expect(shown(cat).start).toBe("red");
    expect(getComputedStyle(cat.querySelector('[data-slot="picture-drawing"]')!).backgroundColor).toBe("rgb(244, 230, 208)");
    expect(page.getByRole("button", { name: "Like" }).element().textContent).toBe("👍");
    expect(report).not.toHaveBeenCalled();
  });

  it("draws each of core's good screens with a picture, first its emoji and then its file", async () => {
    const drawn = (JSON.parse(screensText) as { trees: { why: string; tree: ComposedNode; problems: unknown[] }[] }).trees
      .filter(({ tree, problems }) => !problems.length && /\.png/.test(JSON.stringify(tree)) && !JSON.stringify(tree).includes("Screen.ReactedBy"));
    expect(drawn.map(({ why }) => why)).toEqual(["A picture somebody sent, before a row's words", "A drawing on the app's own paper", "A reaction that is a picture", "A welcome page with its title and words in the middle, and a card under them"]);
    for (const { why, tree } of drawn) {
      const [, path] = /"([^"]+\.png)"/.exec(JSON.stringify(tree))!;
      const emoji = path === "pals/hand.png" ? "👋" : "👀";
      const { files, write } = savedFiles();
      const report = vi.fn();
      const { host, root } = await mount(<OuroScreen catalog={catalog} tree={tree} files={files} onEvent={() => tree} onProblems={report} />);
      if (tree.component === "Screen.ReactionRing") await act(async () => host.querySelector("button")!.click());
      const all = () => [host, ...document.querySelectorAll('[role="dialog"]')];
      expect(all().some((place) => place.textContent.includes(emoji)), why).toBe(true);
      await write(path!, await plainPng("red"));
      await expect.poll(() => all().some((place) => place.querySelector("img")), { message: why }).toBe(true);
      expect(all().some((place) => place.textContent.includes(emoji)), why).toBe(false);
      expect(report, why).not.toHaveBeenCalled();
      await act(async () => root.render(null));
    }
  });

  it("names a picture as the tree says, and draws it on no paper when the tree gives none", async () => {
    const { files, write } = savedFiles();
    await write("bare", await plainPng("red"));
    const tree = node("root", "Stack", {}, [picture("named", { "@label": "A drawing from Sam, of a cat" }), node("bare", "Screen.Picture", { label: "Bare", file: "bare", emoji: "👀" })]);
    const { host } = await mount(<OuroScreen catalog={catalog} tree={tree} files={files} onEvent={() => tree} onProblems={() => {}} />);
    await expect.element(page.getByRole("img", { name: "A drawing from Sam, of a cat" })).toHaveTextContent("👀");
    await expect.poll(() => host.querySelectorAll("img").length).toBe(1);
    expect(getComputedStyle(page.getByRole("img", { name: "Bare" }).element().querySelector('[data-slot="picture-drawing"]')!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });
});
