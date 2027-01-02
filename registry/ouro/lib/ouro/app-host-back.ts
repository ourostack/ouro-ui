const KEY = "ouroApp";

/** Where the page stands in the tab's history: on the app's own entry, or on the one added after it. */
type Place = "base" | "guard";

/**
 * A browser answers a move within a few frames. One that goes nowhere, such as past the end, gets no answer.
 *
 * @claim "such as past the end, gets no answer" registry/ouro/lib/ouro/app-host-back.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-back.test.ts::an app's hold on the browser's back > adds its entry again when the one it goes forward to isn't there)
 */
const MOVE_MS = 500;

/**
 * The one that minds back for each app, so one that ends leaves the history to the one that took its place.
 *
 * @claim "leaves the history to the one that took its place" registry/ouro/lib/ouro/app-host-back.ts verify:fileLine(registry/ouro/lib/ouro/app-host-back.ts, /if \(minding\.get\(this\.name\) !== this\) return;/)
 */
const minding = new Map<string, AppBack>();

/**
 * Gives an app the browser's back while it has somewhere to go back to, and leaves it alone otherwise.
 *
 * A page can't stop a back. So while the app wants it, one more entry stands after the app's own. A back then lands on
 * the app's own entry, the app is told, and the page moves forward again. Once the app no longer wants it, the page moves
 * back to its own entry, so the added one doesn't use up a back.
 *
 * A router's own state is kept in both entries, and both have the page's address.
 *
 * Use the browser's back directly for an ordinary page.
 *
 * @internal
 */
export class AppBack {
  private readonly name: string;
  private readonly onBack: () => void;
  private wanted = false;
  private leaving = false;
  /** Where the page last stood, to tell a back from a move that only passes by. */
  private last: Place | null = null;
  /** Whether the entry after the app's own is known to be the added one. */
  private guardAhead = false;
  /** Runs while the browser moves for us. Until it has, nothing else is moved. */
  private moving: ReturnType<typeof setTimeout> | undefined;

  constructor(name: string, onBack: () => void) {
    this.name = name;
    this.onBack = onBack;
    this.last = this.place();
    minding.set(name, this);
    addEventListener("popstate", this.moved);
  }

  /** Who has back now: the app, or the browser. */
  give(toApp: boolean): void {
    this.wanted = toApp;
    this.settle();
  }

  /**
   * The app had a back it has no use for, so the browser takes it.
   *
   * @claim "so the browser takes it" registry/ouro/lib/ouro/app-host-back.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-back.test.ts::an app's hold on the browser's back > goes back for the app when it had no use for a back after all)
   */
  leave(): void {
    this.leaving = true;
    this.settle();
  }

  /** Puts the history right. Call it once the app is on the screen: after a reload the page can stand on the added entry. */
  settle(): void {
    if (this.moving !== undefined || minding.get(this.name) !== this) return;
    const at = this.last = this.place();
    if (this.leaving) {
      this.leaving = false;
      this.move(at === "guard" ? -2 : -1);
    } else if (this.wanted) {
      if (at === "base" && this.guardAhead) this.move(1);
      else if (at !== "guard") this.add(at);
    } else if (at === "guard") this.move(-1);
  }

  end(): void {
    removeEventListener("popstate", this.moved);
    clearTimeout(this.moving);
    // After a link or a router has added its own entry, or another app of this name has begun.
    setTimeout(() => {
      if (minding.get(this.name) !== this) return;
      minding.delete(this.name);
      if (this.place() === "guard") history.go(-1);
    });
  }

  private add(at: Place | null): void {
    const own = { ...(history.state as object | null) };
    if (at === null) history.replaceState({ ...own, [KEY]: { name: this.name, at: "base" } }, "");
    history.pushState({ ...own, [KEY]: { name: this.name, at: "guard" } }, "");
    this.last = "guard";
  }

  private move(by: number): void {
    this.moving = setTimeout(() => {
      this.guardAhead = false;
      this.arrived();
    }, MOVE_MS);
    history.go(by);
  }

  private arrived(): void {
    clearTimeout(this.moving);
    this.moving = undefined;
    // Past the app's own entries the page is somebody else's.
    if (this.place() !== null) this.settle();
  }

  private readonly moved = (): void => {
    const from = this.last;
    const at = this.last = this.place();
    if (at === "base" && from === "guard") this.guardAhead = true;
    // Ours, unless a person's own back came first. Then ours follows, and is handled as it lands.
    if (this.moving !== undefined) return this.arrived();
    if (at === "base" && from === "guard" && this.wanted) this.onBack();
    if (at !== null) this.settle();
  };

  private place(): Place | null {
    const { name, at } = ((history.state as { [KEY]?: { name?: unknown; at?: unknown } } | null)?.[KEY] ?? {});
    return name === this.name && (at === "base" || at === "guard") ? at : null;
  }
}
