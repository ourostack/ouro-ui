import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Message } from "@/registry/ouro/components/ouro/message/message";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

const gif = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
const clear = "rgba(0, 0, 0, 0)";

const cases: [string, "default" | "chat", React.ReactNode, Record<string, unknown>][] = [
  ["a worded chat bubble", "chat", "Count me in.", {}],
  ["a worded default bubble", "default", "Count me in.", {}],
  ["a quoted primary bubble", "chat", "Count me in.", { quote: { author: "Ana", excerpt: "Lunch?" } }],
  ["a bubble-less body", "chat", null, { attachments: <img alt="Picture" width={120} height={80} src={gif} /> }],
];

describe("Message arrival mark", () => {
  it.each(cases)("tints %s's real tint target alone while on, and fades it once off", async (_name, variant, children, props) => {
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-arrived", "on");
    document.body.append(wrapper);
    hosts.push(wrapper);
    const root = createRoot(wrapper);
    roots.push(root);
    await act(async () =>
      root.render(
        <Message variant={variant} role="assistant" name="Mara" {...props}>
          {children}
        </Message>,
      ),
    );
    const targets = [...wrapper.querySelectorAll<HTMLElement>("[data-ouro-arrival-target]")];
    expect(targets).toHaveLength(1);
    const tinted = [...wrapper.querySelectorAll<HTMLElement>("*")].filter((element) => getComputedStyle(element, "::after").backgroundColor !== clear);
    expect(tinted).toEqual(targets);
    expect(getComputedStyle(targets[0]!, "::after").boxShadow).toBe("none");
    wrapper.setAttribute("data-arrived", "off");
    expect(getComputedStyle(targets[0]!, "::after").transitionDuration).toBe("1s");
  });
});
