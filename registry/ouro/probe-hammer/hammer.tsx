import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { commands } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { FamilyBar } from "@/registry/ouro/components/ouro/family-bar/family-bar";
import { Sheet } from "@/registry/ouro/components/ouro/sheet/sheet";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const sites = [
  { id: "docs", label: "Docs", href: "/docs" },
  { id: "guides", label: "Guides", href: "/guides" },
];

export function hammer(name: string, withSheet: boolean) {
  describe(`hammer ${name}`, () => {
    it(`switches forced colours on and off in a loop ${name}`, { timeout: 300_000 }, async () => {
      const host = document.createElement("div");
      document.body.append(host);
      const root = createRoot(host);
      await act(async () =>
        root.render(
          <>
            <FamilyBar links={sites} current="docs" />
            {withSheet ? (
              <Sheet title="Open" open onOpenChange={() => {}}>
                <p>Body</p>
                <Button>Ok</Button>
              </Sheet>
            ) : null}
          </>,
        ),
      );
      for (let n = 0; n < 1500; n += 1) {
        await commands.emulateMedia({ forcedColors: "active" });
        expect(getComputedStyle(document.querySelector("nav a")!).textDecorationLine).toBeTypeOf("string");
        await commands.emulateMedia({ forcedColors: "none" });
      }
      await act(async () => root.unmount());
      host.remove();
    });
  });
}
