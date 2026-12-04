import { useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { Prototype } from "../.storybook/prototype";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

function Counter({ name }: { name: string }) {
  const [count, setCount] = useState(0);
  return <button onClick={() => setCount(count + 1)}>{name}: {count}</button>;
}

it("compares interactive variants and switches to one full-size view", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const variants = [
    { name: "Quiet", render: () => <Counter name="Quiet" /> },
    { name: "Bold", render: () => <Counter name="Bold" /> },
    { name: "Compact", render: () => <Counter name="Compact" /> },
  ];
  try {
    await act(async () => root.render(<Prototype variants={variants} />));
    const buttons = () => [...host.querySelectorAll("button")];
    const button = (text: string) => buttons().find((item) => item.textContent === text)!;
    expect(button("Compare").getAttribute("aria-pressed")).toBe("true");
    expect(button("Quiet: 0")).toBeTruthy();
    expect(button("Bold: 0")).toBeTruthy();
    expect(button("Compact: 0")).toBeTruthy();
    await act(async () => button("Quiet: 0").click());
    expect(button("Quiet: 1")).toBeTruthy();
    expect(button("Bold: 0")).toBeTruthy();
    button("Bold").focus();
    await act(async () => button("Bold").click());
    expect(document.activeElement).toBe(button("Bold"));
    expect(button("Bold").getAttribute("aria-pressed")).toBe("true");
    expect(button("Compare").getAttribute("aria-pressed")).toBe("false");
    expect(button("Quiet: 1")).toBeUndefined();
    expect(button("Bold: 0")).toBeTruthy();
    await act(async () => button("Bold: 0").click());
    expect(button("Bold: 1")).toBeTruthy();
    await act(async () => button("Compare").click());
    expect(button("Quiet: 0")).toBeTruthy();
    expect(button("Bold: 0")).toBeTruthy();
    expect(button("Compact: 0")).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
