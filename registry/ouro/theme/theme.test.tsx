import { spring } from "motion";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { PageShell } from "@/registry/ouro/components/ouro/page-shell/page-shell";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";
import { pageCss } from "@/registry/ouro/lib/ouro/testing/page-css";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import ouroPlain from "./ouro-plain.css?inline";

// The Ouro look (ouro-theme.css) over ouro-base.css, both loaded through app.css, which vitest.config.ts loads before every test.
// Colors are read through getComputedStyle, so the browser really evaluates the
// variables. Elements are painted with the variables themselves, not utilities, so a
// pair no component uses yet (`card`) is still checked; `soft` mixes the tone the way
// Tailwind compiles `bg-primary/10`.

// ouro-plain.css is an app's choice, so app.css leaves it out; the classes' tests below load it themselves.
const plainSheet = document.createElement("style");
plainSheet.textContent = ouroPlain;
document.head.append(plainSheet);

type Rgb = [number, number, number];
/** Tones whose text sits on their own soft tint (`variant="soft"`) and on the page. */
const tones = ["primary", "secondary", "destructive", "success", "warning"] as const;

const canvas = document.createElement("canvas");
canvas.width = canvas.height = 1;
const context = canvas.getContext("2d", { willReadFrequently: true })!;

/** Resolves any CSS color to sRGB, composited over `over` when it has alpha. */
function toRgb(color: string, over: Rgb = [255, 255, 255]): Rgb {
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = `rgb(${over.join(",")})`;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!];
}

const luminance = ([r, g, b]: Rgb) => {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

let mounted: Element[] = [];
function mount(html: string) {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  mounted.push(host);
  return host;
}
afterEach(() => {
  for (const node of mounted) node.remove();
  mounted = [];
  document.documentElement.classList.remove("dark");
});

/** The computed background of an element painted with `value` (a CSS color expression). */
const paint = (value: string) =>
  getComputedStyle(mount(`<i style="background-color: ${value}"></i>`).firstElementChild!).backgroundColor;
const color = (name: string) => paint(`var(--${name})`);
const soft = (tone: string) => paint(`color-mix(in oklab, var(--${tone}) 10%, transparent)`);

for (const scheme of ["light", "dark"] as const) {
  describe(`contrast (${scheme})`, () => {
    const surfaces = () => {
      document.documentElement.classList.toggle("dark", scheme === "dark");
      return { background: toRgb(color("background")), popover: toRgb(color("popover")) };
    };

    it.each(tones)("%s-foreground text on the solid tone is at least 4.5:1", (tone) => {
      surfaces();
      const solid = toRgb(color(tone));
      expect(ratio(toRgb(color(`${tone}-foreground`), solid), solid)).toBeGreaterThanOrEqual(4.5);
    });

    it.each(tones.filter((tone) => tone !== "secondary"))(
      "%s text on its soft tint is at least 4.5:1 over the page and a popover",
      (tone) => {
        for (const surface of Object.values(surfaces())) {
          const tint = toRgb(soft(tone), surface);
          expect(ratio(toRgb(color(tone), tint), tint)).toBeGreaterThanOrEqual(4.5);
        }
      },
    );

    it("secondary-foreground text on the soft secondary surface is at least 4.5:1 over the page and a popover", () => {
      for (const surface of Object.values(surfaces())) {
        const tint = toRgb(paint("color-mix(in oklab, var(--secondary) 50%, transparent)"), surface);
        expect(ratio(toRgb(color("secondary-foreground"), tint), tint)).toBeGreaterThanOrEqual(4.5);
      }
    });

    // Secondary is a surface (shadcn's meaning), never text on the page.
    it.each(tones.filter((tone) => tone !== "secondary"))("%s text on the page and a popover is at least 4.5:1 (Text tones, plain and outline buttons)", (tone) => {
      for (const surface of Object.values(surfaces())) {
        expect(ratio(toRgb(color(tone), surface), surface)).toBeGreaterThanOrEqual(4.5);
      }
    });

    // Chart series are graphics, which need 3:1 against what they are drawn on.
    it.each([1, 2, 3, 4, 5])("chart-%i is at least 3:1 on the page and a card", (index) => {
      surfaces();
      for (const surface of ["background", "card"]) {
        const behind = toRgb(color(surface));
        expect(ratio(toRgb(color(`chart-${index}`), behind), behind)).toBeGreaterThanOrEqual(3);
      }
    });

    it.each([
      ["foreground", "background"],
      ["popover-foreground", "popover"],
      ["card-foreground", "card"],
      ["muted-foreground", "muted"],
      ["muted-foreground", "background"],
      ["muted-foreground", "popover"],
      ["accent-foreground", "accent"],
    ])("%s on %s is at least 4.5:1", (text, surface) => {
      surfaces();
      const behind = toRgb(color(surface));
      expect(ratio(toRgb(color(text), behind), behind)).toBeGreaterThanOrEqual(4.5);
    });
  });
}

describe("dark mode", () => {
  it("switches the variables under a .dark ancestor, and nowhere else", () => {
    const host = mount('<i class="bg-primary"></i><div class="dark"><i class="bg-primary"></i></div>');
    const [light, dark] = [...host.querySelectorAll("i")].map((element) => getComputedStyle(element).backgroundColor);
    expect(light).not.toBe(dark);
    expect(toRgb(dark!)).toEqual([41, 151, 255]);
  });

  it("ignores the OS color scheme: only the .dark class switches", async () => {
    const before = color("background");
    await commands.emulateMedia({ colorScheme: "dark" });
    try {
      expect(matchMedia("(prefers-color-scheme: dark)").matches).toBe(true);
      expect(color("background")).toBe(before);
    } finally {
      await commands.emulateMedia({ colorScheme: "light" });
    }
  });
});

describe("nested corners and floating surfaces", () => {
  const native = CSS.supports("corner-shape", "squircle");
  const radius = (element: Element) => {
    const style = getComputedStyle(element);
    return Number.parseFloat(native ? style.borderTopLeftRadius : style.getPropertyValue("--sq-tl"));
  };

  it("nests a control and a frame by their own radii less the inset, down to zero, as squircles", () => {
    const host = mount(`
      <div class="rounded-ouro-control" id="capsule" style="height:var(--ouro-size-11);width:calc(var(--ouro-size-11)*4);--ouro-control-h:var(--ouro-size-11);--ouro-control-radius:var(--ouro-size-11);--ouro-fr:var(--ouro-control-r);--ouro-fi:var(--ouro-size-1_5)">
        <div class="rounded-ouro-inner" id="capsule-inner" style="height:var(--ouro-size-8);width:var(--ouro-size-16)"></div>
      </div>
      <div class="rounded-ouro-control" id="wide-inset" style="height:var(--ouro-size-11);width:calc(var(--ouro-size-11)*4);--ouro-control-h:var(--ouro-size-11);--ouro-control-radius:var(--ouro-size-11);--ouro-fr:var(--ouro-control-r);--ouro-fi:var(--ouro-size-2_5)">
        <div class="rounded-ouro-inner" id="wide-inset-inner" style="height:var(--ouro-size-6);width:var(--ouro-size-16)"></div>
      </div>
      <div class="rounded-ouro-lg" id="frame" style="height:var(--ouro-size-16);width:var(--ouro-size-16);--ouro-fr:var(--radius-ouro-lg);--ouro-fi:var(--ouro-size-2)">
        <div class="rounded-ouro-inner" id="frame-inner" style="height:var(--ouro-size-12);width:var(--ouro-size-12)"></div>
      </div>
      <div style="--ouro-fr:var(--ouro-size-2);--ouro-fi:var(--ouro-size-3)">
        <div class="rounded-ouro-inner" id="small" style="height:var(--ouro-size-8);width:var(--ouro-size-8)"></div>
      </div>`);
    const capsule = host.querySelector("#capsule")!;
    const capsuleInner = host.querySelector("#capsule-inner")!;
    const frame = host.querySelector("#frame")!;
    const frameInner = host.querySelector("#frame-inner")!;
    expect(radius(capsule)).toBeCloseTo(22);
    expect(radius(capsuleInner)).toBeCloseTo(16);
    expect(radius(host.querySelector("#wide-inset-inner")!)).toBeCloseTo(12);
    expect(radius(frameInner)).toBeCloseTo(radius(frame) - 8);
    expect(radius(host.querySelector("#small")!)).toBe(0);
    for (const element of [capsuleInner, frameInner]) {
      const style = getComputedStyle(element);
      if (native) expect(style.getPropertyValue("corner-shape")).toMatch(/squircle|superellipse\(2\)/);
      else expect(style.clipPath).not.toBe("none");
    }
  });

  it("nests a frame against the control around it, not the frame the control sits in", () => {
    const host = mount(`
      <div style="--ouro-fr:40px;--ouro-fi:8px">
        <div class="rounded-ouro-control" style="--ouro-control-radius:20px;--ouro-radius-scale:1;--ouro-fi:4px;width:100px;height:60px">
          <div class="rounded-ouro-inner" style="width:60px;height:40px"></div>
        </div>
      </div>`);
    expect(radius(host.querySelector(".rounded-ouro-inner")!)).toBeCloseTo(16);
  });

  it("nests a frame by the inset an app gives its control, from any layer or a style", () => {
    const sheet = document.createElement("style");
    sheet.textContent = `
      @layer base { .inset-base { --ouro-fi: 8px; } }
      @layer components { .inset-components { --ouro-fi: 8px; } }
      .inset-unlayered { --ouro-fi: 8px; }`;
    document.head.append(sheet);
    try {
      const control = (className: string, style = "") => `
        <div class="rounded-ouro-control ${className}" style="--ouro-control-radius:14px;--ouro-radius-scale:1;width:100px;height:60px;${style}">
          <div class="rounded-ouro-inner" style="width:60px;height:40px"></div>
        </div>`;
      const host = mount(
        control("inset-base") + control("inset-components") + control("inset-unlayered") + control("", "--ouro-fi:8px"),
      );
      const corners = [...host.querySelectorAll(".rounded-ouro-inner")].map(radius);
      expect(corners).toHaveLength(4);
      for (const corner of corners) expect(corner).toBeCloseTo(6);
    } finally {
      sheet.remove();
    }
  });

  it("nests a frame against its scoped theme's radius", () => {
    const host = mount(`
      <div style="--radius:32px;--ouro-radius-scale:1">
        <div class="rounded-ouro-lg" style="--ouro-fr:calc(var(--radius)*var(--ouro-radius-scale,1));--ouro-fi:var(--ouro-size-2);width:100px;height:100px">
          <div class="rounded-ouro-inner" style="width:60px;height:60px"></div>
        </div>
      </div>`);
    const frame = host.querySelector(".rounded-ouro-lg")!;
    const inner = host.querySelector(".rounded-ouro-inner")!;
    expect(radius(frame)).toBeCloseTo(32);
    expect(radius(inner)).toBeCloseTo(radius(frame) - 8);
  });

  it("rounds as the md step with no frame around it, in a scoped theme too", () => {
    const host = mount(`
      <div style="--radius:32px;--ouro-radius-scale:1">
        <div class="rounded-ouro-md" style="width:100px;height:100px"></div>
        <div class="rounded-ouro-inner" style="width:100px;height:100px"></div>
      </div>`);
    const inner = host.querySelector(".rounded-ouro-inner")!;
    expect(radius(inner)).toBeCloseTo(25.6);
    expect(radius(inner)).toBeCloseTo(radius(host.querySelector(".rounded-ouro-md")!));
  });

  it("keeps a nested corner in its outer control's shape inside an Ouro subtree", () => {
    const host = mount(`
      <div data-ouro="example">
        <div class="rounded-ouro-control" style="--ouro-control-corner-shape:superellipse(1.05);--ouro-fr:20px;--ouro-fi:4px">
          <div class="rounded-ouro-inner"></div>
        </div>
      </div>`);
    const outer = getComputedStyle(host.querySelector(".rounded-ouro-control")!);
    const inner = getComputedStyle(host.querySelector(".rounded-ouro-inner")!);
    expect(inner.getPropertyValue("--corner-shape")).toBe(outer.getPropertyValue("--corner-shape"));
    if (native) expect(inner.getPropertyValue("corner-shape")).toBe(outer.getPropertyValue("corner-shape"));
  });

  it("rounds a picture by its own size, matching a person's Avatar in either engine", async () => {
    const host = mount('<div class="rounded-ouro-picture" style="width:32px;height:32px"></div>');
    const picture = host.firstElementChild!;
    const avatarHost = mount("");
    const root = createRoot(avatarHost);
    try {
      await act(async () => root.render(<Avatar name="Ada Lovelace" />));
      const surface = avatarHost.querySelector("[data-ouro-avatar-surface]")!;
      const pictureStyle = getComputedStyle(picture);
      expect(pictureStyle.borderTopLeftRadius).toBe(getComputedStyle(surface).borderTopLeftRadius);
      if (native) expect(pictureStyle.getPropertyValue("corner-shape")).toMatch(/squircle|superellipse\(2\)/);
      else expect(pictureStyle.clipPath).not.toBe("none");
      picture.setAttribute("style", "width:64px;height:64px");
      expect(getComputedStyle(picture).borderTopLeftRadius).toBe(getComputedStyle(surface).borderTopLeftRadius);
    } finally {
      await act(async () => root.unmount());
    }
  });

  it("paints a floating band from the local theme with the theme's lift and readable text over light and dark content", () => {
    const host = mount('<div class="ouro-floating-surface">Light</div><div class="dark"><div class="ouro-floating-surface">Dark</div></div>');
    const [light, dark] = [...host.querySelectorAll(".ouro-floating-surface")];
    expect(getComputedStyle(light!).backgroundColor).not.toBe(getComputedStyle(dark!).backgroundColor);
    for (const element of [light!, dark!]) {
      const style = getComputedStyle(element);
      const probe = document.createElement("i");
      probe.style.cssText = "background:var(--card);color:var(--card-foreground);box-shadow:var(--shadow-sm)";
      element.append(probe);
      const themed = getComputedStyle(probe);
      expect(style.backgroundColor).not.toBe(themed.backgroundColor);
      expect(style.color).toBe(themed.color);
      expect(style.boxShadow).toBe(themed.boxShadow);
      expect(style.boxShadow).not.toBe("none");
      expect(style.backdropFilter).toMatch(/^blur\(/);
      for (const behind of [[0, 0, 0], [255, 255, 255]] as Rgb[]) {
        const surface = toRgb(style.backgroundColor, behind);
        expect(ratio(toRgb(style.color, surface), surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("distinguishes a dark floating band from a matching card beneath it", () => {
    const host = mount('<div class="dark"><div class="ouro-floating-surface"></div></div>');
    const band = host.querySelector(".ouro-floating-surface")!;
    const probe = document.createElement("i");
    probe.style.backgroundColor = "var(--card)";
    band.append(probe);
    const behind = toRgb(getComputedStyle(probe).backgroundColor);
    const surface = toRgb(getComputedStyle(band).backgroundColor, behind);
    expect(ratio(surface, behind)).toBeGreaterThan(1.1);
  });

  it("distinguishes a light floating band from the muted surface beneath it", () => {
    const host = mount('<div class="ouro-floating-surface"></div>');
    const band = host.querySelector(".ouro-floating-surface")!;
    const probe = document.createElement("i");
    probe.style.backgroundColor = "var(--muted)";
    band.append(probe);
    const behind = toRgb(getComputedStyle(probe).backgroundColor);
    const surface = toRgb(getComputedStyle(band).backgroundColor, behind);
    expect(ratio(surface, behind)).toBeGreaterThan(1.04);
  });

  it("uses the card and foreground overridden in a nested theme", () => {
    const host = mount(`
      <div style="--card:#000;--card-foreground:#fff"><div class="ouro-floating-surface">Dark card</div></div>
      <div class="dark" style="--card:#fff;--card-foreground:#000"><div class="ouro-floating-surface">Light card</div></div>`);
    for (const band of host.querySelectorAll(".ouro-floating-surface")) {
      const style = getComputedStyle(band);
      for (const behind of [[0, 0, 0], [255, 255, 255]] as Rgb[]) {
        const surface = toRgb(style.backgroundColor, behind);
        expect(ratio(toRgb(style.color, surface), surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("makes the floating band solid without blur under reduced transparency, overriding utility paint", () => {
    const host = mount('<style>@layer utilities { .glass-override { background-color: transparent; backdrop-filter: blur(3px); } }</style><div class="ouro-floating-surface glass-override"></div>');
    const band = host.querySelector(".ouro-floating-surface")!;
    const css = pageCss();
    const reduced = document.createElement("style");
    reduced.textContent = css.replace(/@media ?\(prefers-reduced-transparency: ?reduce\)/g, "@media all");
    expect(reduced.textContent).not.toBe(css);
    document.head.append(reduced);
    try {
      for (const scheme of ["light", "dark"]) {
        document.documentElement.classList.toggle("dark", scheme === "dark");
        expect(getComputedStyle(band).backgroundColor, scheme).toBe(color("card"));
        expect(getComputedStyle(band).backdropFilter, scheme).toBe("none");
      }
    } finally {
      reduced.remove();
    }
  });

  it("makes the floating band solid with a visible edge under more contrast and forced colours", async () => {
    const host = mount('<style>@layer utilities { .glass-override { background-color: transparent; border-color: transparent; backdrop-filter: blur(3px); } }</style><div class="ouro-floating-surface glass-override"></div>');
    const band = host.querySelector(".ouro-floating-surface")!;
    const before = band.getBoundingClientRect();
    await commands.emulateMedia({ contrast: "more" });
    try {
      for (const scheme of ["light", "dark"]) {
        document.documentElement.classList.toggle("dark", scheme === "dark");
        const style = getComputedStyle(band);
        expect(style.backgroundColor, scheme).toBe(color("card"));
        expect(style.backdropFilter, scheme).toBe("none");
        expect(style.borderTopStyle, scheme).toBe("solid");
        expect(ratio(toRgb(style.borderTopColor), toRgb(style.backgroundColor)), scheme).toBeGreaterThanOrEqual(3);
        expect(band.getBoundingClientRect().toJSON(), scheme).toEqual(before.toJSON());
      }
    } finally {
      await commands.emulateMedia({ contrast: "no-preference" });
    }
    await commands.emulateMedia({ forcedColors: "active" });
    try {
      for (const scheme of ["light", "dark"]) {
        document.documentElement.classList.toggle("dark", scheme === "dark");
        const style = getComputedStyle(band);
        expect(style.backdropFilter, scheme).toBe("none");
        expect(style.borderTopStyle, scheme).toBe("solid");
        expect(style.borderTopColor, scheme).not.toBe(style.backgroundColor);
        expect(ratio(toRgb(style.color), toRgb(style.backgroundColor)), scheme).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      await commands.emulateMedia({ forcedColors: "none" });
    }
  });
});

describe("wide-screen type", () => {
  const rootPx = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize);

  it("grows the root a step at 2400px and another at 3200px, then stops at 20px, so a 4K screen at 1x reads at a laptop's size", async () => {
    const seen: number[] = [];
    try {
      for (const width of [1440, 2399, 2400, 3199, 3200, 3840, 5120]) {
        await page.viewport(width, 900);
        await expect.poll(() => window.innerWidth).toBe(width);
        seen.push(rootPx());
      }
    } finally {
      await page.viewport(414, 896);
    }
    expect(seen).toEqual([16, 16, 18, 18, 20, 20, 20]);
  });
});

describe("text wrapping", () => {
  it("leaves text to flow: no text-wrap on Ouro's copy, headings or row titles, and an app's own still applies", () => {
    const host = document.createElement("div");
    host.setAttribute("data-ouro", "text");
    host.innerHTML = '<p>copy</p><h2>title</h2><p data-slot="item-title">row</p><p class="text-nowrap">own</p>';
    const outside = document.createElement("p");
    document.body.append(host, outside);
    try {
      const wrap = (element: Element) => getComputedStyle(element).textWrapStyle;
      for (const selector of ["p", "h2", "[data-slot=item-title]"]) expect(wrap(host.querySelector(selector)!), selector).toBe("auto");
      expect(getComputedStyle(host.querySelector(".text-nowrap")!).textWrapMode).toBe("nowrap");
      expect(wrap(outside)).toBe("auto");
    } finally {
      host.remove();
      outside.remove();
    }
  });
});

describe("sheet shadows", () => {
  it.each([
    ["bottom", "up", (x: number, y: number) => x === 0 && y < 0],
    ["top", "down", (x: number, y: number) => x === 0 && y > 0],
    ["left", "right", (x: number, y: number) => x > 0 && y === 0],
    ["right", "left", (x: number, y: number) => x < 0 && y === 0],
  ] as const)("--ouro-shadow-sheet-%s casts its soft shadow %s, onto the page", (side, _direction, toward) => {
    const element = mount(`<i style="box-shadow: var(--ouro-shadow-sheet-${side})"></i>`).firstElementChild!;
    const layers = getComputedStyle(element).boxShadow.split(/,\s*(?![^(]*\))/);
    // The last layer is the soft shadow: its color, then x, y and a blur of 32px.
    const [, x, y, blur] = layers.at(-1)!.match(/\) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/) ?? [];
    expect(toward(Number(x), Number(y))).toBe(true);
    expect(Number(blur)).toBe(32);
  });
});

describe("float shadow", () => {
  it("--ouro-shadow-float draws three layers, deeper under .dark", () => {
    const host = mount('<i style="box-shadow: var(--ouro-shadow-float)"></i><div class="dark"><i style="box-shadow: var(--ouro-shadow-float)"></i></div>');
    const [light, dark] = [...host.querySelectorAll("i")].map((element) => getComputedStyle(element).boxShadow);
    expect(light!.split(/,\s*(?![^(]*\))/)).toHaveLength(3);
    expect(dark).not.toBe(light);
  });
});

describe("motion tokens", () => {
  const root = () => getComputedStyle(document.documentElement);

  it("are Motion's spring(0.4, 0.15) as a CSS duration and linear() easing", () => {
    const transition = String(spring(0.4, 0.15));
    const split = transition.indexOf(" ");
    expect(root().getPropertyValue("--ouro-spring-duration").trim()).toBe(transition.slice(0, split));
    expect(root().getPropertyValue("--ouro-ease-spring").trim()).toBe(transition.slice(split + 1));
  });

  it("runs the spring at least as long as its visual duration", () => {
    expect(Number.parseFloat(root().getPropertyValue("--ouro-spring-duration"))).toBeGreaterThanOrEqual(400);
  });

  it("defines the three easing curves under the --ouro- prefix, leaving Tailwind's own ease-out alone", () => {
    expect(root().getPropertyValue("--ouro-ease-out").trim()).toBe("cubic-bezier(0.23, 1, 0.32, 1)");
    expect(root().getPropertyValue("--ouro-ease-in-out").trim()).toBe("cubic-bezier(0.77, 0, 0.175, 1)");
    expect(root().getPropertyValue("--ouro-ease-drawer").trim()).toBe("cubic-bezier(0.32, 0.72, 0, 1)");
    // Tailwind's own `ease-out` class keeps Tailwind's curve in an app that installs the theme.
    const tailwind = getComputedStyle(mount('<i class="ease-out"></i>').firstElementChild!);
    expect(tailwind.transitionTimingFunction).toBe("cubic-bezier(0, 0, 0.2, 1)");
  });

  it("defines the durations: press 160ms, fast 150ms, base 200ms, draw 240ms, slow 300ms, sheet 500ms, bounce 650ms", () => {
    const durations = Object.fromEntries(
      ["press", "fast", "base", "draw", "slow", "sheet", "bounce"].map((name) => [name, root().getPropertyValue(`--ouro-duration-${name}`).trim()]),
    );
    expect(durations).toEqual({ press: "160ms", fast: "150ms", base: "200ms", draw: "240ms", slow: "300ms", sheet: "500ms", bounce: "650ms" });
  });

  it("defines --ouro-ease-bounce as a fixed curve, not read from Motion at runtime, bouncier than the retiring --ouro-ease-spring", () => {
    // A damping 0.6, response 0.35s spring, sampled the same way --ouro-ease-spring was: a fixed
    // linear() curve under the --ouro- prefix, a new easing rather than a revival of the spring
    // tokens above it (no component, nor this test, calls the `motion` package for it).
    const bounce = root().getPropertyValue("--ouro-ease-bounce").trim();
    expect(bounce).toBe(
      "linear(0, 0.1221, 0.3776, 0.6454, 0.8608, 1.002, 1.074, 1.0947, 1.0845, 1.0608, 1.0352, 1.0144, 1.0005, 0.9933, 0.991, 0.9919, 0.9941, 0.9965, 0.9985, 0.9999, 1.0006, 1)",
    );
    const peakOf = (curve: string) => Math.max(...curve.match(/-?[\d.]+/g)!.map(Number));
    expect(peakOf(bounce)).toBeGreaterThan(peakOf(root().getPropertyValue("--ouro-ease-spring")));
  });
});

describe("fixed sizes", () => {
  const root = () => getComputedStyle(document.documentElement);

  it("defines each step as a quarter rem, with a dot written as an underscore", () => {
    expect(root().getPropertyValue("--ouro-size-0_5").trim()).toBe("0.125rem");
    expect(root().getPropertyValue("--ouro-size-2_5").trim()).toBe("0.625rem");
    expect(root().getPropertyValue("--ouro-size-8").trim()).toBe("2rem");
    expect(root().getPropertyValue("--ouro-size-144").trim()).toBe("36rem");
  });

  it("lets an app theme a fixed size by its token, which the named utility reads", () => {
    const themed = mount('<div style="--ouro-size-8: 2.25rem"><i class="block size-ouro-8"></i></div>').firstElementChild!;
    expect(getComputedStyle(themed.firstElementChild!).width).toBe("36px");
  });

  it("keeps a fixed size at its step under a compact --spacing, where a spacing-scale size shrinks", () => {
    const widths = (element: Element) => [...element.children].map((child) => Number.parseFloat(getComputedStyle(child).width));
    const roomy = mount('<div><i class="block size-8"></i><i class="block size-ouro-8"></i></div>').firstElementChild!;
    expect(widths(roomy)).toEqual([32, 32]);
    const compact = mount('<div style="--spacing: 0.2rem"><i class="block size-8"></i><i class="block size-ouro-8"></i></div>').firstElementChild!;
    // WebKit rounds the spacing-scale width to a sixty-fourth of a pixel, so it is compared to a tenth.
    const [spaced, fixed] = widths(compact);
    expect(spaced).toBeCloseTo(25.6, 1);
    expect(fixed).toBe(32);
  });
});

describe("default transition easing", () => {
  it("is the ease-out token inside an Ouro component, so Tailwind's transition utilities use Ouro's own curve", () => {
    const inside = mount('<div data-ouro="x"><span class="transition-colors"></span></div>').querySelector("span")!;
    expect(getComputedStyle(inside).transitionTimingFunction).toBe("cubic-bezier(0.23, 1, 0.32, 1)");
  });
});

describe("press utility", () => {
  it("scales in and out in 160ms on the ease-out token, and changes colors at once", () => {
    const style = getComputedStyle(mount('<button class="press"></button>').firstElementChild!);
    const properties = style.transitionProperty.split(", ");
    const durations = style.transitionDuration.split(", ");
    const easings = style.transitionTimingFunction.split(/, (?=cubic-bezier|ease|linear)/);
    const at = (property: string) => properties.indexOf(property);
    expect(at("scale")).toBeGreaterThanOrEqual(0);
    expect(durations[at("scale")]).toBe("0.16s");
    expect(easings[at("scale")]).toBe("cubic-bezier(0.23, 1, 0.32, 1)");
    expect(durations[at("opacity")]).toBe("0.15s");
    for (const property of ["background-color", "border-color", "color", "all"]) expect(at(property), property).toBe(-1);
  });

  it("fades the state layer's wash over --ouro-duration-fast, and with reduced motion changes it at once", async () => {
    const wash = () => {
      const style = getComputedStyle(mount('<button class="press"></button>').firstElementChild!);
      return style.transitionDuration.split(", ")[style.transitionProperty.split(", ").indexOf("--ouro-state")];
    };
    expect(wash()).toBe("0.15s");
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      expect(wash()).toBe("0s");
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("draws a selected row's background on the frame it is selected, and takes it off the row it left on that frame", () => {
    const host = mount(
      '<div><button class="press aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground" aria-current="true">A</button><button class="press aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground">B</button></div>',
    );
    const [left, picked] = [...host.firstElementChild!.children] as [HTMLElement, HTMLElement];
    const selected = getComputedStyle(left).backgroundColor;
    const plain = getComputedStyle(picked).backgroundColor;
    expect(selected).not.toBe(plain);
    left.removeAttribute("aria-current");
    picked.setAttribute("aria-current", "true");
    // Read in the same frame, before any transition could run: each is already at its end.
    expect(getComputedStyle(picked).backgroundColor).toBe(selected);
    expect(getComputedStyle(left).backgroundColor).toBe(plain);
    expect([...left.getAnimations(), ...picked.getAnimations()]).toHaveLength(0);
  });
});

describe("focus and row classes for plain markup", () => {
  const outline = (element: Element) => {
    const style = getComputedStyle(element);
    return [style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset].join(" ");
  };

  it("draws the ring Ouro's controls draw on keyboard focus: ouro-focus-ring outside the box, ouro-focus-ring-inset inside it", async () => {
    const host = mount(
      '<button id="start">Start</button>' +
        '<button class="outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid">Control</button>' +
        '<li class="ouro-focus-ring" tabindex="0">Row</li>' +
        '<li class="ouro-focus-ring-inset" tabindex="0">Cell</li>',
    );
    const [, control, ring, inset] = [...host.children] as HTMLElement[];
    expect(getComputedStyle(ring!).outlineStyle).toBe("none");
    host.querySelector<HTMLElement>("#start")!.focus();
    await pressTab();
    const controlRing = outline(control!);
    await pressTab();
    expect(document.activeElement).toBe(ring);
    expect(outline(ring!)).toBe(controlRing);
    await pressTab();
    expect(document.activeElement).toBe(inset);
    expect(outline(inset!)).toBe(controlRing.replace(/ 2px$/, " -2px"));
  });

  it("tints a row while a mouse rests on it, and more while it is pressed", async () => {
    await commands.parkPointer();
    const row = mount('<div class="ouro-row" style="padding: 12px">Open the customer</div>').firstElementChild as HTMLElement;
    const settled = () => expect.poll(() => row.getAnimations().length).toBe(0);
    expect(getComputedStyle(row).cursor).toBe("pointer");
    const rest = getComputedStyle(row).backgroundColor;
    await userEvent.hover(row);
    await settled();
    expect(toRgb(getComputedStyle(row).backgroundColor, toRgb(color("background")))).toEqual(toRgb(paint("color-mix(in oklab, var(--foreground) 3%, transparent)"), toRgb(color("background"))));
    expect(getComputedStyle(row).backgroundColor).not.toBe(rest);
    row.id = "pressed-row";
    await commands.pointerPress({ selector: "#pressed-row", action: "down" });
    try {
      await settled();
      expect(getComputedStyle(row).backgroundColor).toBe(paint("color-mix(in oklab, var(--foreground) 6%, transparent)"));
    } finally {
      await commands.pointerPress({ action: "up" });
    }
  });
});

describe("the page column class for plain markup", () => {
  it.each([390, 700, 900, 1440, 2200])("matches PageShell's column and gutter at %ipx", async (width) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 900);
    try {
      const host = mount('<div class="ouro-page">Page</div><div id="shell"></div>');
      const root = createRoot(host.querySelector("#shell")!);
      await act(async () => root.render(<PageShell>Page</PageShell>));
      const box = (el: Element) => {
        const { left, right } = el.getBoundingClientRect();
        const { paddingLeft, paddingRight } = getComputedStyle(el);
        return { left, right, paddingLeft, paddingRight };
      };
      expect(box(host.firstElementChild!)).toEqual(box(host.querySelector('[data-ouro="page-shell"]')!));
      expect(parseFloat(box(host.firstElementChild!).paddingLeft)).toBeGreaterThanOrEqual(20);
      await act(async () => root.unmount());
    } finally {
      await page.viewport(size.width, size.height);
    }
  });

  it("keeps its gutter when the page's own padding shorthand would take it away, and takes its width and gutter from the theme", () => {
    const host = mount(
      '<style>.article { padding: 3rem 0 4rem }</style><div class="ouro-page article">A</div>' +
        '<div style="--ouro-page-column: 100px; --ouro-page-gutter: 40px"><div class="ouro-page">B</div></div>',
    );
    const [article, own] = [...host.querySelectorAll(".ouro-page")].map((el) => getComputedStyle(el));
    expect(article!.paddingTop).toBe("48px");
    expect(parseFloat(article!.paddingLeft)).toBeGreaterThanOrEqual(20);
    expect([own!.paddingLeft, own!.paddingRight, own!.maxWidth]).toEqual(["40px", "40px", "180px"]);
  });
});

describe("the classes for a site of plain pages", () => {
  it("draw a main action as Button draws one", async () => {
    const host = mount('<a class="ouro-button" href="#a">Start</a><div id="button"></div>');
    const root = createRoot(host.querySelector("#button")!);
    await act(async () => root.render(<Button href="#b" size="lg">Start</Button>));
    const look = (el: Element) => {
      const { backgroundColor, color, borderRadius, fontWeight, textDecorationLine } = getComputedStyle(el);
      return { backgroundColor, color, borderRadius, fontWeight, textDecorationLine };
    };
    expect(look(host.querySelector(".ouro-button")!)).toEqual(look(host.querySelector('[data-ouro="button"]')!));
    expect(host.querySelector(".ouro-button")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await act(async () => root.unmount());
  });

  it("keep the footer at the bottom of a short page", () => {
    const host = mount('<div class="ouro-site"><main class="ouro-page">Words</main><footer class="ouro-site-foot">Foot</footer></div>');
    const site = host.firstElementChild!.getBoundingClientRect();
    expect(site.height).toBeCloseTo(window.innerHeight, 0);
    expect(host.querySelector("footer")!.getBoundingClientRect().bottom).toBeCloseTo(site.bottom, 0);
  });

  it("let one class of the page's own win over the type they set", () => {
    const host = mount('<style>.quiet { font-size: 14px }</style><div class="ouro-site"><h1 class="quiet">A</h1><h1>B</h1></div>');
    const [own, set] = [...host.querySelectorAll("h1")].map((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(own).toBe(14);
    expect(set).toBeGreaterThanOrEqual(28);
  });

  it("fit a heading to a narrow box it sits in, and keep the page's title larger than a section's", () => {
    const host = mount('<div class="ouro-site"><div style="width: 280px; container-type: inline-size"><h1>A</h1></div><h1>B</h1><h2>C</h2></div>');
    const [boxed, page, section] = [...host.querySelectorAll("h1, h2")].map((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(boxed).toBeLessThan(page!);
    expect(boxed).toBeGreaterThan(section!);
  });
});

describe("the classes for a conversation on a plain page", () => {
  const talk = (messages: string) =>
    `<div class="ouro-site"><main class="ouro-page ouro-full-view" style="--ouro-seen-height: 480px"><header class="ouro-full-view-head"><h1>Studio</h1></header><div class="ouro-messages"><div class="ouro-messages-log">${messages}</div><form class="ouro-composer"><textarea class="ouro-field" rows="4"></textarea><button class="ouro-button">Send</button></form></div></main></div>`;
  const box = (host: HTMLElement, selector: string) => host.querySelector(selector)!.getBoundingClientRect();

  it("fill the height left above a phone's keyboard, with the composer inside it", () => {
    const host = mount(talk('<p class="ouro-message">Hi</p>'));
    expect(box(host, "main").height).toBeCloseTo(480, 0);
    expect(box(host, "form").bottom).toBeLessThanOrEqual(box(host, "main").bottom);
    expect(box(host, ".ouro-field").height).toBeGreaterThanOrEqual(44);
    expect(parseFloat(getComputedStyle(host.querySelector(".ouro-field")!).fontSize)).toBeGreaterThanOrEqual(16);
  });

  it("scroll the messages under the title and the composer, and clear both at each end", () => {
    const host = mount(talk('<p class="ouro-message">Words</p>'.repeat(40)));
    const list = host.querySelector(".ouro-messages")!;
    expect(box(host, ".ouro-message").top).toBeGreaterThanOrEqual(box(host, "header").bottom);
    list.scrollTop = list.scrollHeight;
    expect(list.scrollTop).toBeGreaterThan(0);
    expect(box(host, ".ouro-message:last-child").bottom).toBeLessThanOrEqual(box(host, "form").top);
  });

  it("put your own messages at the end and the others at the start", () => {
    const host = mount(talk('<p class="ouro-message" data-from="me">Hi</p><p class="ouro-message" data-from="agent">Hello</p>'));
    const [mine, theirs] = [...host.querySelectorAll(".ouro-message")].map((el) => el.getBoundingClientRect());
    expect(mine!.left).toBeGreaterThan(theirs!.right);
  });
});

describe("the classes for a phone app on a plain page", () => {
  const row = (words: string) => `<button class="ouro-list-row ouro-row"><span class="ouro-list-words"><span>${words}</span><span>Awake</span></span><svg width="8" height="14"></svg></button>`;
  const list = (rows: string) => `<div class="ouro-site ouro-grouped" style="width: 320px"><div class="ouro-list">${rows}</div></div>`;

  it("give each row a thumb's height, and cut a long name short before its chevron", () => {
    const host = mount(list(row("Studio") + row("A Mac with a name far too long for the width of a phone, however it is held")));
    for (const el of host.querySelectorAll(".ouro-list-row")) {
      const box = el.getBoundingClientRect();
      const chevron = el.querySelector("svg")!.getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(chevron.right).toBeLessThanOrEqual(box.right - 16 + 0.5);
      expect(el.querySelector(".ouro-list-words")!.getBoundingClientRect().right).toBeLessThanOrEqual(chevron.left);
    }
  });

  it("set the cards apart from the ground in light and in dark, and hide an empty one", () => {
    const host = mount(list(row("Studio")) + `<div class="dark">${list(row("Studio"))}</div><div class="ouro-list"></div>`);
    for (const ground of host.querySelectorAll(".ouro-grouped")) expect(getComputedStyle(ground).backgroundColor).not.toBe(getComputedStyle(ground.querySelector(".ouro-list")!).backgroundColor);
    expect(host.querySelector(".ouro-list:empty")!.getBoundingClientRect().height).toBe(0);
  });

  it("keep the title in the middle, whatever its length, with Back a thumb wide", () => {
    for (const title of ["Studio", "A Mac with a name far too long for the width of a phone, however it is held"]) {
      const host = mount(`<div class="ouro-site"><main class="ouro-page ouro-full-view"><header class="ouro-full-view-head"><button class="ouro-back" aria-label="Back"></button><h1>${title}</h1></header></main></div>`);
      const head = host.querySelector("header")!.getBoundingClientRect();
      const box = host.querySelector("h1")!.getBoundingClientRect();
      expect((box.left + box.right) / 2).toBeCloseTo((head.left + head.right) / 2, 0);
      expect(host.querySelector("button")!.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
    }
  });
});

describe("disclosure classes for pages with no script", () => {
  const disclosure =
    '<button id="start">Start</button>' +
    '<button class="outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid">Control</button>' +
    '<span class="rounded-ouro-md">Corner</span>' +
    '<details class="ouro-disclosure"><summary class="ouro-disclosure-summary">Why it matters</summary><div class="ouro-disclosure-panel">Because</div></details>';
  const parts = (host: HTMLElement) => ({
    control: host.children[1] as HTMLElement,
    corner: host.children[2] as HTMLElement,
    details: host.querySelector("details")!,
    summary: host.querySelector("summary")!,
    panel: host.querySelector<HTMLElement>(".ouro-disclosure-panel")!,
  });
  const chevron = (summary: Element) => {
    const style = getComputedStyle(summary, "::after");
    return [style.rotate, style.translate].join(" ");
  };
  const settled = () => expect.poll(() => document.getAnimations().length).toBe(0);

  it("draws the title as Collapsible does, with no browser marker, and opens on Enter with no script, turning the chevron over", async () => {
    const host = mount(disclosure);
    const { control, corner, details, summary, panel } = parts(host);
    const text = document.createRange();
    text.selectNodeContents(summary);
    expect(text.getClientRects()[0]!.left).toBeCloseTo(summary.getBoundingClientRect().left, 0);
    expect(getComputedStyle(summary).borderRadius).toBe(getComputedStyle(corner).borderRadius);
    const fine = matchMedia("(min-width: 640px) and (pointer: fine)").matches;
    expect(summary.getBoundingClientRect().height).toBeGreaterThanOrEqual(fine ? 36 : 44);
    expect(getComputedStyle(summary, "::after").borderRightColor).toBe(color("muted-foreground"));
    expect(chevron(summary)).toBe("45deg 0px -20%");
    expect(panel.checkVisibility()).toBe(false);
    host.querySelector<HTMLElement>("#start")!.focus();
    await pressTab();
    const ring = [getComputedStyle(control).outlineStyle, getComputedStyle(control).outlineWidth, getComputedStyle(control).outlineColor, getComputedStyle(control).outlineOffset].join(" ");
    await pressTab();
    expect(document.activeElement).toBe(summary);
    expect([getComputedStyle(summary).outlineStyle, getComputedStyle(summary).outlineWidth, getComputedStyle(summary).outlineColor, getComputedStyle(summary).outlineOffset].join(" ")).toBe(ring);
    await userEvent.keyboard("{Enter}");
    expect(details.open).toBe(true);
    await settled();
    expect(panel.checkVisibility()).toBe(true);
    expect(chevron(summary)).toBe("225deg 0px 20%");
  });

  it("turns the chevron on the motion tokens, and snaps it under reduced motion", async () => {
    const { details, summary } = parts(mount(disclosure));
    expect(chevron(summary)).toMatch(/^45deg /);
    details.open = true;
    expect(document.getAnimations().map((animation) => (animation as CSSTransition).transitionProperty).sort()).toEqual(["rotate", "translate"]);
    expect(getComputedStyle(summary, "::after").transitionDuration).toBe("0.2s, 0.2s");
    await settled();
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      details.open = false;
      expect(document.getAnimations()).toHaveLength(0);
      expect(chevron(summary)).toMatch(/^45deg /);
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });
});

describe("skip link, focus target, focus ring within and reveal classes for plain markup", () => {
  const ring = (element: Element) => {
    const style = getComputedStyle(element);
    return [style.outlineStyle, style.outlineWidth, style.outlineColor, style.outlineOffset].join(" ");
  };
  const control = '<button class="outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid">Control</button>';

  const linkTabIndex = async () => {
    const host = mount('<input aria-label="First"><button>Button</button><a href="#last">Link</a><input id="last" aria-label="Last">');
    const [first, button, link, last] = [...host.children] as HTMLElement[];
    try {
      first!.focus();
      await pressTab();
      expect(document.activeElement).toBe(button);
      await pressTab();
      if (document.activeElement === link) return "";
      expect(document.activeElement).toBe(last);
      // Calibrate on bare markup, not on the skip link: an explicit tabindex bypasses
      // WebKit's native-link policy, but cannot repair a hidden or inert skip link.
      link!.tabIndex = 0;
      button!.focus();
      await pressTab();
      expect(document.activeElement).toBe(link);
      return ' tabindex="0"';
    } finally {
      host.remove();
    }
  };

  it("hides the skip link until it has focus, then shows it with the ring, and its target takes focus with no outline, with no script", async () => {
    const host = mount(
      `<button id="start">Start</button>${control}<a class="ouro-skip-link" href="#plain-main"${await linkTabIndex()}>Skip to main content</a><main id="plain-main" tabindex="-1" class="ouro-focus-target">Recipes</main>`,
    );
    const [, button, link, main] = [...host.children] as HTMLElement[];
    expect(link!.getBoundingClientRect().width).toBe(1);
    expect(getComputedStyle(link!).clipPath).toBe("inset(50%)");
    host.querySelector<HTMLElement>("#start")!.focus();
    await pressTab();
    const controlRing = ring(button!);
    await pressTab();
    expect(document.activeElement).toBe(link);
    expect(ring(link!)).toBe(controlRing);
    expect(getComputedStyle(link!).clipPath).toBe("none");
    expect(link!.getBoundingClientRect().height).toBeGreaterThanOrEqual(36);
    expect(getComputedStyle(link!).position).toBe("fixed");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement).toBe(main);
    expect(getComputedStyle(main!).outlineStyle).toBe("none");
    history.replaceState(null, "", location.pathname + location.search);
  });

  it.each(["tabindex", "hidden", "inert"])("cannot tab to a skip link made unreachable with %s", async (attribute) => {
    const host = mount(
      `<button>Start</button><a class="ouro-skip-link" href="#plain-main"${await linkTabIndex()}>Skip to main content</a><main id="plain-main" tabindex="-1">Recipes</main><input aria-label="After">`,
    );
    const [button, link, , after] = [...host.children] as HTMLElement[];
    button!.focus();
    await pressTab();
    expect(document.activeElement).toBe(link);
    link!.setAttribute(attribute, attribute === "tabindex" ? "-1" : "");
    button!.focus();
    await pressTab();
    expect(document.activeElement).toBe(after);
  });

  it("rings a label around a visually hidden radio while the radio has keyboard focus, as TextField rings its box", async () => {
    const host = mount(
      `<button id="start">Start</button>${control}` +
        '<label class="ouro-focus-ring-within" style="display: inline-block; padding: 4px"><input type="radio" name="who" style="position: absolute; opacity: 0" /><span>Mine</span></label>',
    );
    const label = host.querySelector("label")!;
    expect(getComputedStyle(label).outlineStyle).toBe("none");
    host.querySelector<HTMLElement>("#start")!.focus();
    await pressTab();
    const controlRing = ring(host.children[1]!);
    await pressTab();
    expect(document.activeElement).toBe(host.querySelector("input"));
    expect(ring(label)).toBe(controlRing);
  });

  it("shows what it reveals to a mouse only while the pointer rests on its host or focus is in it, keeping its room", async () => {
    await commands.parkPointer();
    const host = mount(
      '<ul><li class="ouro-reveal-host" style="padding: 12px">Customer <span class="ouro-reveal"><button>Archive</button></span></li><li style="padding: 12px">Other</li></ul>',
    );
    const row = host.querySelector("li")!;
    const actions = host.querySelector<HTMLElement>(".ouro-reveal")!;
    const settled = () => expect.poll(() => actions.getAnimations().length).toBe(0);
    expect(getComputedStyle(actions).opacity).toBe("0");
    expect(actions.getBoundingClientRect().width).toBeGreaterThan(0);
    await userEvent.hover(row);
    await settled();
    expect(getComputedStyle(actions).opacity).toBe("1");
    await commands.parkPointer();
    await settled();
    expect(getComputedStyle(actions).opacity).toBe("0");
    actions.querySelector("button")!.focus();
    await settled();
    expect(getComputedStyle(actions).opacity).toBe("1");
  });
});

describe("current, toggle, segment and option classes for plain markup", () => {
  it("draws links as Link in the text colour, and marks the current one as Link's current does, semibold with a 2px primary underline", () => {
    const host = mount('<a class="ouro-nav-link" href="#a" aria-current="page">Today</a><a class="ouro-nav-link" href="#b">Customers</a><a class="ouro-nav-link" href="#c" aria-current="false">Lab</a>');
    const [current, other, off] = [...host.children].map((link) => getComputedStyle(link));
    expect(current!.fontWeight).toBe("600");
    expect(current!.color).toBe(color("foreground"));
    expect(current!.textDecorationColor).toBe(color("primary"));
    expect(current!.textDecorationThickness).toBe("2px");
    expect(other!.fontWeight).toBe("400");
    expect(other!.color).toBe(color("foreground"));
    expect(other!.textDecorationColor).toBe(paint("color-mix(in oklab, var(--foreground) 40%, transparent)"));
    expect(off!.textDecorationColor).not.toBe(color("primary"));
  });

  it("draws a pressed toggle as Toggle's outline variant does, tinted with the primary colour", () => {
    const host = mount('<button class="ouro-toggle" aria-pressed="true">Mine</button><button class="ouro-toggle" aria-pressed="false">All</button>');
    const [pressed, unpressed] = [...host.children].map((button) => getComputedStyle(button));
    expect(pressed!.backgroundColor).toBe(paint("color-mix(in oklab, var(--primary) 10%, transparent)"));
    expect(pressed!.color).toBe(paint("color-mix(in oklab, var(--primary) 80%, var(--foreground))"));
    expect(unpressed!.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(unpressed!.borderTopColor).toBe(color("border"));
  });

  it("selects the segment whose radio is checked, by click or arrow key, and rings it on keyboard focus", async () => {
    const host = mount(
      '<button id="start">Start</button><div class="ouro-segmented"><label class="ouro-segment"><input type="radio" name="who" checked /> Mine</label><label class="ouro-segment"><input type="radio" name="who" /> Everyone</label></div>',
    );
    const [mine, everyone] = [...host.querySelectorAll("label")];
    const settled = () => expect.poll(() => document.getAnimations().length).toBe(0);
    await settled();
    // A segment's corner nests in its group's at any --radius: the group's, less the padding between them.
    const group = mine!.parentElement!;
    group.style.setProperty("--radius-ouro-lg", "20px");
    expect(getComputedStyle(group).borderTopLeftRadius).toBe("20px");
    expect(getComputedStyle(mine!).borderTopLeftRadius).toBe("18px");
    group.style.removeProperty("--radius-ouro-lg");
    expect(getComputedStyle(mine!).backgroundColor).toBe(paint("var(--ouro-segment-selected)"));
    expect(getComputedStyle(everyone!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.click(everyone!);
    await settled();
    expect(everyone!.querySelector("input")!.checked).toBe(true);
    expect(getComputedStyle(everyone!).backgroundColor).toBe(paint("var(--ouro-segment-selected)"));
    host.querySelector<HTMLElement>("#start")!.focus();
    await pressTab();
    expect(document.activeElement).toBe(everyone!.querySelector("input"));
    expect(getComputedStyle(everyone!).outlineStyle).toBe("solid");
    await userEvent.keyboard("{ArrowLeft}");
    await settled();
    expect(mine!.querySelector("input")!.checked).toBe(true);
    expect(getComputedStyle(mine!).backgroundColor).toBe(paint("var(--ouro-segment-selected)"));
  });

  it("highlights the selected option as Command does", () => {
    const host = mount('<div role="listbox" aria-label="Customers"><div role="option" class="ouro-option" aria-selected="true">Contoso</div><div role="option" class="ouro-option" aria-selected="false">Fabrikam</div></div>');
    const [selected, other] = [...host.querySelectorAll(".ouro-option")].map((option) => getComputedStyle(option));
    expect(selected!.backgroundColor).toBe(color("accent"));
    expect(selected!.color).toBe(color("accent-foreground"));
    expect(other!.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });
});

describe("arrival classes", () => {
  it("fade an arrival in on the ease-out token, and with reduced motion only fade it, over the fast duration on that token", async () => {
    const root = getComputedStyle(document.documentElement);
    const easeOut = root.getPropertyValue("--ouro-ease-out").trim();
    const read = (classes: string) => {
      const style = getComputedStyle(mount(`<div class="${classes}"></div>`).firstElementChild!);
      return { name: style.animationName, duration: parseDuration(style.animationDuration), easing: style.animationTimingFunction };
    };
    expect(read("ouro-arrive")).toEqual({ name: "ouro-composer-fade-in", duration: parseDuration(root.getPropertyValue("--ouro-duration-base")), easing: easeOut });
    expect(read("ouro-arrive ouro-fade motion-safe:ouro-rise").name).toBe("ouro-rise");
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      const fast = parseDuration(root.getPropertyValue("--ouro-duration-fast"));
      expect(read("ouro-arrive")).toEqual({ name: "ouro-composer-fade-in", duration: fast, easing: easeOut });
      expect(read("ouro-arrive ouro-fade motion-safe:ouro-rise")).toEqual({ name: "ouro-fade", duration: fast, easing: easeOut });
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });
});

describe("a message's arrival mark", () => {
  it("tints the bubble alone while on: no outline, no edge, and fades over a second once it is off", () => {
    const host = document.createElement("div");
    host.innerHTML = '<article data-arrived="on"><div data-ouro-arrival-target="">Hi</div></article>';
    document.body.append(host);
    try {
      const bubble = host.querySelector<HTMLElement>("[data-ouro-arrival-target]")!;
      const layer = getComputedStyle(bubble, "::after");
      expect(layer.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      expect(layer.boxShadow).toBe("none");
      expect(layer.outlineStyle).toBe("none");
      host.firstElementChild!.setAttribute("data-arrived", "off");
      expect(getComputedStyle(bubble, "::after").transitionDuration).toBe("1s");
    } finally {
      host.remove();
    }
  });
});
