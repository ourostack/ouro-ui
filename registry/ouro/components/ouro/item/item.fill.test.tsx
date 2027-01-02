import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Alert } from "@/registry/ouro/components/ouro/alert/alert";
import { Avatar } from "@/registry/ouro/components/ouro/avatar/avatar";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Card } from "@/registry/ouro/components/ouro/card/card";
import { Checkbox } from "@/registry/ouro/components/ouro/checkbox/checkbox";
import { ColorField } from "@/registry/ouro/components/ouro/color-field/color-field";
import { Combobox } from "@/registry/ouro/components/ouro/combobox/combobox";
import { FileField } from "@/registry/ouro/components/ouro/file-field/file-field";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { ItemGroup } from "@/registry/ouro/components/ouro/item/item-group";
import { NumberField } from "@/registry/ouro/components/ouro/number-field/number-field";
import { OtpField } from "@/registry/ouro/components/ouro/otp-field/otp-field";
import { RadioGroup } from "@/registry/ouro/components/ouro/radio-group/radio-group";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { ReactionRing } from "@/registry/ouro/components/ouro/reaction-ring/reaction-ring";
import { NativeSelect } from "@/registry/ouro/components/ouro/select/native-select";
import { Select } from "@/registry/ouro/components/ouro/select/select";
import { Separator } from "@/registry/ouro/components/ouro/separator/separator";
import { Skeleton } from "@/registry/ouro/components/ouro/skeleton/skeleton";
import { SwipeActions } from "@/registry/ouro/components/ouro/swipe-actions/swipe-actions";
import { Switch } from "@/registry/ouro/components/ouro/switch/switch";
import { TextArea } from "@/registry/ouro/components/ouro/text-field/text-area";
import { TextField } from "@/registry/ouro/components/ouro/text-field/text-field";
import { fillColors } from "@/registry/ouro/lib/ouro/fill";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, item: host.querySelector<HTMLElement>('[data-ouro="item"]')! };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  document.documentElement.classList.remove("dark");
  await commands.emulateMedia({ forcedColors: "none", contrast: "no-preference" });
  vi.restoreAllMocks();
  await page.viewport(1280, 800);
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const green = "rgb(78, 172, 99)";
const black = "rgb(0, 0, 0)";
const slate = "rgb(81, 85, 77)";
const white = "rgb(255, 255, 255)";
const style = (element: Element) => getComputedStyle(element);
const named = (host: Element, name: string) => host.querySelector<HTMLElement>(`[data-testid="${name}"]`)!;

describe("Item with a fill", () => {
  it.each([["#4eac63", green, black], ["#51554d", slate, white]])("draws its words, symbols and lines in black or white, whatever their tone", async (fill, under, on) => {
    const { host, item } = await render(
      <Item fill={fill} title="Maya" description="6 minutes ago" onSelect={() => {}}
        content={<><Badge variant="outline" tone="success" data-testid="badge">Quiet</Badge><Button variant="plain" tone="destructive" data-testid="plain">Hide</Button></>}
        actions={<Button variant="outline" data-testid="outline">Reply</Button>} />,
    );
    expect(style(item).backgroundColor).toBe(under);
    for (const words of [item.querySelector('[data-slot="item-title"]')!, item.querySelector('[data-slot="item-description"]')!, named(host, "badge"), named(host, "plain"), named(host, "outline")]) {
      expect(style(words).color, words.outerHTML).toBe(on);
    }
    expect(style(named(host, "badge")).borderTopColor).toBe(on);
    expect(style(named(host, "outline")).borderTopColor).toBe(on);
  });

  const ring = <ReactionRing label="React" reactions={[{ id: "fire", label: "Fire", emoji: "🔥", mine: true }]} />;

  it("draws core's filled case: a tile and a shut ring's button in the words' colour", async () => {
    const { host, item } = await render(<Item fill="#4eac63" title="Maya" description="6 minutes ago" media="M" mediaSize="icon" actions={ring} />);
    expect([style(item).backgroundColor, style(item).color]).toEqual([green, black]);
    for (const part of ['[data-slot="item-media"]', '[data-ouro="reaction-ring"]']) {
      expect([style(host.querySelector(part)!).backgroundColor, style(host.querySelector(part)!).color], part).toEqual([black, green]);
    }
    const button = host.querySelector('[data-ouro="reaction-ring"]')!;
    expect([style(button).borderTopColor, style(button).outlineColor]).toEqual(["rgba(0, 0, 0, 0)", black]);
    await userEvent.hover(button);
    await expect.poll(() => style(button).boxShadow).toBe(`${green} 0px 0px 0px 1px inset`);
    expect([style(button).borderTopColor, style(button).backgroundColor]).toEqual([green, black]);
  });

  it("draws core's filled-with-card case: a card in the words' colour, with its badge and outline button in the row's", async () => {
    const { host, item } = await render(
      <Item fill="#51554d" title="Leo" description="2 hours ago" content={<Card variant="outline" data-testid="card">Still water<Badge data-testid="badge">Lakeside</Badge><Button variant="outline" data-testid="like">Like</Button></Card>} />,
    );
    expect([style(item).backgroundColor, style(item).color]).toEqual([slate, white]);
    expect([style(named(host, "card")).backgroundColor, style(named(host, "card")).color]).toEqual([white, slate]);
    expect([style(named(host, "badge")).backgroundColor, style(named(host, "badge")).color]).toEqual([slate, white]);
    expect([style(named(host, "like")).borderTopColor, style(named(host, "like")).color]).toEqual([slate, slate]);
  });

  it("keeps the theme's colours on an open ring and its close button", async () => {
    const { host } = await render(<><Item fill="#4eac63" title="Maya" actions={ring} /><div data-testid="theme" className="bg-popover text-popover-foreground" /></>);
    await userEvent.click(host.querySelector('[data-ouro="reaction-ring"]')!);
    const theme = [style(named(host, "theme")).backgroundColor, style(named(host, "theme")).color];
    for (const part of ["reaction-ring-surface", "reaction-ring-close"]) {
      const drawn = style(document.querySelector(`[data-slot="${part}"]`)!);
      expect([drawn.backgroundColor, drawn.color], part).toEqual(theme);
    }
  });

  it("draws the person's own reaction as a surface, and edges either kind under a pointer", async () => {
    const { host } = await render(<Item fill="#4eac63" title="Maya" actions={<><Reaction label="Fire" emoji="🔥" mine /><Reaction label="Clap" emoji="👏" /></>} />);
    const [mine, other] = [...host.querySelectorAll('[data-ouro="reaction"]')];
    expect([style(mine!).backgroundColor, style(other!).backgroundColor]).toEqual([black, "rgba(0, 0, 0, 0)"]);
    await userEvent.hover(mine!);
    await expect.poll(() => style(mine!).boxShadow).toBe(`${green} 0px 0px 0px 2px inset`);
    await userEvent.hover(other!);
    await expect.poll(() => style(other!).boxShadow).toBe(`${black} 0px 0px 0px 2px inset`);
  });

  it("swaps the two colours on a surface, and swaps them back on a surface inside one", async () => {
    const { host, item } = await render(
      <Item fill="#4eac63" title="Maya" media="M" mediaSize="icon"
        content={
          <>
            <Badge tone="success" data-testid="s1">Solid</Badge>
            <Badge variant="soft" tone="warning" data-testid="s2">Soft</Badge>
            <Alert tone="destructive" title="Shut" data-testid="s3" />
            <Card variant="outline" data-testid="s4">
              <Button data-testid="b1">Read</Button>
              <Card variant="outline" data-testid="b2"><Badge data-testid="s5">Deep</Badge></Card>
            </Card>
            <Button data-testid="s6">Go</Button>
            <Button variant="soft" tone="destructive" data-testid="s7">Drop</Button>
            <Avatar name="Leo Park" data-testid="avatar" />
          </>
        } />,
    );
    for (const id of ["s1", "s2", "s3", "s4", "s5", "s6", "s7"]) {
      expect([style(named(host, id)).backgroundColor, style(named(host, id)).color], id).toEqual([black, green]);
    }
    for (const id of ["b1", "b2"]) expect([style(named(host, id)).backgroundColor, style(named(host, id)).color], id).toEqual([green, black]);
    const tile = item.querySelector('[data-slot="item-media"]')!;
    expect([style(tile).backgroundColor, style(tile).color]).toEqual([black, green]);
  });

  it("takes its own shades under a pointer and rests at the pressed one when it is the one shown", async () => {
    const { item } = await render(<Item fill="#4eac63" title="Maya" onSelect={() => {}} />);
    const button = item.querySelector("button")!;
    await userEvent.hover(button);
    await expect.poll(() => style(item).backgroundColor).toBe("rgb(72, 158, 91)");
    expect(style(button).color).toBe(black);
    expect(getComputedStyle(button, "::after").backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await userEvent.unhover(button);
    await expect.poll(() => style(item).backgroundColor).toBe(green);
    const { item: shown } = await render(<Item fill="#4eac63" title="Leo" selected onSelect={() => {}} />);
    expect(style(shown).backgroundColor).toBe("rgb(66, 144, 83)");
  });

  it("draws an edge in its words' colour on a control under the pointer, and leaves the row and the control's fill as they are", async () => {
    const { host, item } = await render(<Item fill="#4eac63" title="Maya" onSelect={() => {}} actions={<Button data-testid="act">React</Button>} />);
    await userEvent.hover(named(host, "act"));
    await expect.poll(() => style(named(host, "act")).boxShadow).toMatch(/0px 0px 0px 1px inset$/);
    // The mix that keeps the border opaque writes the same green as color(srgb …).
    expect(style(named(host, "act")).borderTopColor).toMatch(/^(rgb\(78, 172, 99\)|color\(srgb 0\.305\d* 0\.674\d* 0\.388\d*\))$/);
    expect(style(named(host, "act")).backgroundColor).toBe(black);
    expect(style(item).backgroundColor).toBe(green);
  });

  it("fills a plain row edge to edge with square corners, and an outline one's box, with 16px beside the words", async () => {
    const { item: plain } = await render(<Item fill="#4eac63" title="Maya" selected onSelect={() => {}} />);
    expect([style(plain).borderTopLeftRadius, style(plain).paddingLeft, plain.getBoundingClientRect().width]).toEqual(["0px", "16px", 480]);
    const { item: outline } = await render(<Item fill="#4eac63" variant="outline" title="Maya" />);
    expect([style(outline).borderTopWidth, style(outline).paddingLeft]).toEqual(["0px", "16px"]);
    expect(style(outline).borderTopLeftRadius).not.toBe("0px");
  });

  it("lines up every row's words and the label with a filled row's in a group", async () => {
    const { host } = await render(
      <ItemGroup label="Rows"><Item fill="#4eac63" title="Maya" onSelect={() => {}} /><Item title="Leo" /><Item title="Ana" onSelect={() => {}} /></ItemGroup>,
    );
    const lefts = [...host.querySelectorAll('[data-slot="item-title"]')].map((title) => title.getBoundingClientRect().left);
    expect(new Set(lefts).size).toBe(1);
    expect(lefts[0]! - host.getBoundingClientRect().left).toBe(16);
  });

  it("has no line above or below it in a divided group", async () => {
    const { host } = await render(
      <ItemGroup variant="divided"><Item title="A" /><Item title="B" /><Item fill="#4eac63" title="C" /><Item title="D" /><Item title="E" /></ItemGroup>,
    );
    const rows = [...host.querySelectorAll("li")];
    expect(rows.map((row) => style(row).borderBottomWidth)).toEqual(["1px", "1px", "0px", "1px", "0px"]);
    expect(rows[2]!.firstElementChild!.getBoundingClientRect().top).toBe(rows[1]!.getBoundingClientRect().bottom - 1);
  });

  it("covers the lines around it, and fills its cell, in a divided group with columns", async () => {
    const { host } = await render(
      <ItemGroup variant="divided" columns={2}><Item title="A" /><Item title="B" /><Item fill="#4eac63" title="C" /><Item title="D" description="Two lines" /><Item title="E" /></ItemGroup>,
    );
    const cells = [...host.querySelectorAll("li")];
    expect(cells.map((cell) => style(cell).borderTopWidth)).toEqual(["0px", "0px", "0px", "1px", "1px"]);
    const row = cells[2]!.firstElementChild!.getBoundingClientRect();
    expect(row.top).toBe(cells[3]!.getBoundingClientRect().top);
    expect(row.bottom).toBe(cells[4]!.getBoundingClientRect().top + 1);
  });

  it("uses the shades with more contrast when a person asks for it", async () => {
    await commands.emulateMedia({ contrast: "more" });
    const { item } = await render(<Item fill="#1d8a99" title="Maya" />);
    const more = fillColors("#1d8a99", true)!;
    expect(more.fill).not.toBe("#1d8a99");
    expect(style(item).getPropertyValue("--ouro-fill").trim()).toBe(more.fill);
  });

  it("has no fill under forced colours", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    const { item } = await render(<Item fill="#4eac63" title="Maya" />);
    expect(style(item).getPropertyValue("--ouro-on")).toBe("");
    expect(style(item).backgroundColor).not.toBe(green);
  });

  it("runs under a swiped row's actions button, which takes the words' colour", async () => {
    const { host, item } = await render(
      <SwipeActions label="Maya" trailing={[{ label: "Delete", tone: "destructive", onClick: () => {} }]}><Item fill="#51554d" title="Maya" onSelect={() => {}} actions={<Button size="sm" data-testid="act">React</Button>} /></SwipeActions>,
    );
    const menu = host.querySelector('[data-ouro-swipe-actions-menu] button')!;
    expect(item.getBoundingClientRect().width).toBe(480);
    expect(style(menu).color).toBe(white);
    expect(named(host, "act").getBoundingClientRect().right).toBeLessThanOrEqual(menu.getBoundingClientRect().left);
  });

  it("draws no fill for a colour it cannot read, and says so in development", async () => {
    const { item } = await render(<Item fill="green" title="Maya" />);
    expect(item.hasAttribute("data-ouro-item-fill")).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('fill="green" is not a colour Item can read'));
  });

  it("keeps the app's own style beside the fill's", async () => {
    const { item } = await render(<Item fill="#4eac63" title="Maya" style={{ order: 3 }} />);
    expect([style(item).order, style(item).backgroundColor]).toEqual(["3", green]);
  });

  it("draws its chevron and a line in it in the words' colour", async () => {
    const { host, item } = await render(<Item fill="#51554d" title="Maya" chevron href="#maya" content={<div data-testid="line"><Separator /></div>} />);
    expect(style(item.querySelector('[data-slot="item-chevron"]')!).color).toBe(white);
    expect(style(named(host, "line").firstElementChild!).backgroundColor).toBe(white);
  });

  it.each(["light", "dark"])("draws a switch in its two colours, and a glass button as a surface, in %s", async (scheme) => {
    document.documentElement.classList.toggle("dark", scheme === "dark");
    const { host } = await render(
      <Item fill="#4eac63" title="Maya" content={<><Switch name="off" label="Off" /><Switch name="on" label="On" defaultChecked /><Button variant="glass" data-testid="glass">Go</Button></>} />,
    );
    const drawn = [...host.querySelectorAll('[role="switch"]')].map((track) => [style(track).backgroundColor, style(track).borderTopColor, style(track.querySelector('[data-slot="switch-thumb"]')!).backgroundColor]);
    expect(drawn).toEqual([[green, black, black], [black, black, green]]);
    expect([style(named(host, "glass")).backgroundColor, style(named(host, "glass")).color]).toEqual([black, green]);
  });

  it.each(["rect", "circle", "text", "row", "card"] as const)("tints a %s placeholder's shapes and leaves its gaps, on the row and on a card on it", async (shape) => {
    const { host } = await render(<Item fill="#4eac63" title="Maya" content={<><Skeleton shape={shape} /><Card variant="outline"><Skeleton shape={shape} /></Card></>} />);
    const [onRow, onCard] = [...host.querySelectorAll('[data-ouro="skeleton"]')].map((root) => [root, ...root.querySelectorAll("*")].map((part) => style(part).backgroundColor).filter((color) => color !== "rgba(0, 0, 0, 0)"));
    const tints = (colors: string[]) => colors.filter((color) => /0\.2\)$/.test(color));
    expect(tints(onRow!).length).toBe({ rect: 1, circle: 1, text: 1, row: 3, card: 4 }[shape]);
    expect(tints(onRow!)[0]).not.toBe(tints(onCard!)[0]);
    expect(onRow!.filter((color) => !/0\.2\)$/.test(color))).toEqual(shape === "card" ? [green] : []);
  });

  it("outlines a linked card on it under a pointer, with no tint, and rings it outside", async () => {
    const { host, item } = await render(<Item fill="#4eac63" title="Maya" content={<Card variant="outline" title="Ribs" href="#ribs" data-testid="card" />} />);
    const card = named(host, "card");
    const link = card.querySelector<HTMLElement>("[data-card-link]")!;
    await userEvent.hover(link);
    await expect.poll(() => style(card).boxShadow).toContain("0px 0px 0px 2px inset");
    expect(style(card).boxShadow).toContain(green);
    expect(getComputedStyle(link, "::after").backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style(item).backgroundColor).toBe(green);
    expect([style(card).outlineColor, style(card).outlineOffset]).toEqual([black, "2px"]);
  });

  it("leaves a row around it, its group's lines and its actions button as they are", async () => {
    const inside = <Item fill="#51554d" title="Inside" />;
    const { host } = await render(
      <ItemGroup variant="divided">
        <Item title="A" />
        <SwipeActions label="B" trailing={[{ label: "Delete", tone: "destructive", onClick: () => {} }]}><Item title="B" content={inside} /></SwipeActions>
        <Item title="C" />
      </ItemGroup>,
    );
    expect([...host.querySelectorAll("li")].map((row) => style(row).borderBottomWidth)).toEqual(["1px", "1px", "0px"]);
    const menu = host.querySelector("[data-ouro-swipe-actions-menu]")!;
    expect(style(menu).position).not.toBe("absolute");
    expect(style(menu.querySelector("button")!).color).not.toBe(white);
  });

  it("widens no row in a group for a colour it cannot read", async () => {
    const { host } = await render(<ItemGroup><Item fill="green" title="Maya" /><Item title="Leo" /></ItemGroup>);
    expect([...host.querySelectorAll('[data-ouro="item"]')].map((row) => style(row).paddingLeft)).toEqual(["0px", "0px"]);
  });

  it("keeps the lines around it under forced colours", async () => {
    await commands.emulateMedia({ forcedColors: "active" });
    const { host } = await render(<ItemGroup variant="divided"><Item title="A" /><Item fill="#4eac63" title="B" /><Item title="C" /></ItemGroup>);
    expect([...host.querySelectorAll("li")].map((row) => style(row).borderBottomWidth)).toEqual(["1px", "1px", "0px"]);
  });

  it("fills its cell in a group with columns when it can be swiped", async () => {
    const { host } = await render(
      <ItemGroup columns={2}>
        <SwipeActions label="Maya" trailing={[{ label: "Delete", tone: "destructive", onClick: () => {} }]}><Item fill="#4eac63" title="Maya" /></SwipeActions>
        <Item title="Leo" description="Two lines" content={<p>And a third</p>} />
      </ItemGroup>,
    );
    const [cell] = host.querySelectorAll("li");
    expect(cell!.querySelector('[data-ouro="item"]')!.getBoundingClientRect().height).toBe(cell!.getBoundingClientRect().height);
  });

  it("edges a switch under a pointer in the colour that shows on it", async () => {
    const { host } = await render(<Item fill="#4eac63" title="Maya" content={<><Switch name="off" label="Off" /><Switch name="on" label="On" defaultChecked /></>} />);
    const [off, on] = [...host.querySelectorAll<HTMLElement>('[role="switch"]')];
    await userEvent.hover(off!);
    await expect.poll(() => style(off!).boxShadow).toBe(`${black} 0px 0px 0px 1px inset`);
    await userEvent.hover(on!);
    await expect.poll(() => style(on!).boxShadow).toBe(`${green} 0px 0px 0px 2px inset`);
  });

  const fields = (
    <>
      <TextField name="text" label="Text" />
      <TextArea name="area" label="Area" />
      <NumberField name="number" label="Number" />
      <OtpField name="code" label="Code" />
      <ColorField name="colour" label="Colour" />
      <FileField name="file" label="File" />
      <Combobox name="combo" label="Combo" items={["A"]} />
      <Select name="select" label="Select" options={[{ value: "a", label: "A" }]} />
      <NativeSelect name="native" label="Native" options={[{ value: "a", label: "A" }]} />
      <Checkbox name="off" label="Off" />
      <Checkbox name="on" label="On" defaultChecked />
      <RadioGroup name="pick" legend="Pick" options={[{ value: "a", label: "A" }]} />
    </>
  );
  const boxes = ["text-field-group", "textarea", "number-field-group", "otp-field-slot", "color-field-group", "file-field-drop-zone", "combobox-input-group", "select-trigger", "native-select", "checkbox", "radio-group-item"];

  it("leaves a field's box clear in the dark theme, so its words keep their contrast", async () => {
    document.documentElement.classList.add("dark");
    const { host } = await render(<Item fill="#4eac63" title="Maya" content={fields} />);
    for (const box of boxes) {
      const drawn = style(host.querySelector(`[data-slot="${box}"]`)!);
      expect([drawn.backgroundColor, drawn.borderTopColor], box).toEqual(["rgba(0, 0, 0, 0)", black]);
    }
    expect(style(host.querySelector('[data-slot="checkbox"][data-checked]')!).backgroundColor).toBe(black);
  });

  it("edges a field's box under a pointer in the colour that shows on it", async () => {
    const { host } = await render(<Item fill="#4eac63" title="Maya" content={fields} />);
    for (const box of boxes) {
      const drawn = host.querySelector(`[data-slot="${box}"]`)!;
      await userEvent.hover(drawn);
      await expect.poll(() => [style(drawn).borderTopColor, style(drawn).boxShadow], { message: box }).toEqual([black, `${black} 0px 0px 0px 1px inset`]);
    }
    const checked = host.querySelector('[data-slot="checkbox"][data-checked]')!;
    await userEvent.hover(checked);
    await expect.poll(() => [style(checked).borderTopColor, style(checked).boxShadow]).toEqual([green, `${green} 0px 0px 0px 1px inset`]);
  });

  it("adds no tint to a linked card's picture", async () => {
    const { host } = await render(<Item fill="#4eac63" title="Maya" content={<Card title="Ribs" href="#ribs" data-testid="card" backdrop={<div style={{ height: 80 }} />} />} />);
    const card = named(host, "card");
    const tint = [...card.querySelectorAll<HTMLElement>("*")].find((part) => part.style.transition.startsWith("background-color"))!;
    await userEvent.hover(card.querySelector("[data-card-link]")!);
    await expect.poll(() => tint.style.backgroundColor).toContain("--ouro-tint-hover");
    await expect.poll(() => style(tint).backgroundColor).toMatch(/[/,] 0\)$/);
    expect(style(card).outlineOffset).toBe("2px");
  });

  it("starts its own two colours when it is on another filled row's card", async () => {
    const { host } = await render(
      <Item fill="#4eac63" title="Maya" content={<Card variant="outline"><Item fill="#51554d" title="Leo" data-testid="inner" content={<><Badge data-testid="badge">New</Badge><Card variant="outline"><Badge data-testid="deep">Deep</Badge></Card></>} /></Card>} />,
    );
    const drawn = (name: string) => [style(named(host, name)).backgroundColor, style(named(host, name)).color];
    expect([drawn("inner"), drawn("badge"), drawn("deep")]).toEqual([[slate, white], [white, slate], [slate, white]]);
  });

  it("keeps its own shade while a filled row around it is held at the pressed one", async () => {
    const { host } = await render(<Item fill="#4eac63" title="Maya" selected onSelect={() => {}} content={<Item fill="#51554d" title="Leo" data-testid="inner" />} />);
    expect(style(named(host, "inner")).backgroundColor).toBe(slate);
  });

  it("covers its lines in a group that is on another row", async () => {
    const { host } = await render(
      <Item title="Thread" content={<ItemGroup variant="divided"><Item title="A" /><Item fill="#4eac63" title="B" /><Item title="C" /></ItemGroup>} />,
    );
    const rows = [...host.querySelectorAll("li")];
    expect(rows.map((row) => style(row).borderBottomWidth)).toEqual(["1px", "0px", "0px"]);
    expect(rows[1]!.getBoundingClientRect().top).toBe(rows[0]!.getBoundingClientRect().bottom - 1);
  });

  it("keeps its actions button over its end when a row on it holds another colour", async () => {
    const { host } = await render(
      <SwipeActions label="Maya" trailing={[{ label: "Delete", tone: "destructive", onClick: () => {} }]}>
        <Item fill="#4eac63" title="Maya" content={<Item title="Leo" content={<Item fill="#51554d" title="Ana" />} />} />
      </SwipeActions>,
    );
    const menu = host.querySelector("[data-ouro-swipe-actions-menu]")!;
    expect(style(menu).position).toBe("absolute");
    expect(style(menu.querySelector("button")!).color).toBe(black);
  });

  it("is its group's and its swiped row's own through the elements an app or a composed screen puts around it", async () => {
    const { host } = await render(
      <ItemGroup variant="divided">
        <Item title="A" />
        <SwipeActions label="Maya" trailing={[{ label: "Delete", tone: "destructive", onClick: () => {} }]}>
          <div><div className="contents"><Item fill="#4eac63" title="Maya" data-testid="row" content={<Item fill="#51554d" title="Ana" data-testid="on-row" />} /></div></div>
        </SwipeActions>
        <Item title="C" />
      </ItemGroup>,
    );
    expect([...host.querySelectorAll("li")].map((row) => style(row).borderBottomWidth)).toEqual(["1px", "0px", "0px"]);
    const menu = host.querySelector("[data-ouro-swipe-actions-menu]")!;
    expect(style(menu).position).toBe("absolute");
    expect(style(menu.querySelector("button")!).color).toBe(black);
    expect([style(named(host, "row")).paddingInlineEnd, style(named(host, "on-row")).paddingInlineEnd]).toEqual(["56px", "16px"]);
  });
});
