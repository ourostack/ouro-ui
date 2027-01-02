import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, type JSX, type ReactNode } from "react";
import { Item } from "@/registry/ouro/components/ouro/item/item";
import { Picture } from "@/registry/ouro/components/ouro/picture/picture";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";
import { AppFilesProvider, type AppFiles } from "@/registry/ouro/lib/ouro/app-files";

/** A photo of a sunset, and a cat drawn in dark ink on nothing. */
const saved: Record<string, string> = {
  "sunset.png": "iVBORw0KGgoAAAANSUhEUgAAAHgAAABaBAMAAACBLo/cAAAAMFBMVEX+2Y73smv2smv1smvrnGfueFyoeGyEYW5KVHlKVHhKU3hFUXcpR1cmRlMmRlIlRlKTSPQ0AAACb0lEQVR42u2UzW7TQBCAx/zc42wIV5xFnNl11V6p2qiKegEED9Aj+FRxzAsgcWwObP0EgXvLJq+QiifgGXgBVFg71PbsztrYBYmDR5YjZf3p29mdGXh9i4Ae7uEe7uEm+NUAIJh2g19AHqMu8Ev4HQ86wFDEtDX8vITvtYYBmtXQLAa43xJ+VIWhJYxY376h9o4b9g1/kLL3vD3wMwwHreABhqEVDH8Tnv4D+NCK8al5Hdjw40MqYIIiEskFMz82PJxQYcF8tEpPpPm7CyxmWhk17wLzUarUcl9y+54lxcbgiFW6YBMLDiiWh+CIldJCPsXwHQoWTxAs9nQGp++Yddx3CVaO5lWYs7nK4zKUGCY3/VaDKzbqU3xiRMpcHGkFhNiomWhIWYzXqgrHD/UNnJ7Eg9qLikeZqIR5VIiVKZSo7rh4+EYjWJbiTC0LdSCJhFcKwaIiVucLVpwZlXBeDyXMxxWxKZR9uXUH3E2YzZcYFkmVVemZaY8oDIexL+EKbInNbQmyGbKE99YKw5Y4KxRGwzcJl7AjNuoh3Ycs0RYsjpfKUUuypGelBqq9iOOC2rfYXSsLFjPtwvkwc/qwagGvmFLzMNE2TIrzYWax0RH6EHAv4n0vmH1Ln5UNF0PADo0LZduHGPaJ82HmT3gLe8X5MMODx4a58InzYUaVZQmjIeCoWSVhpwgBTR9/oZR9iOA6cVEopg9X7iI4vUiqiYQzeFwrzobZdvBQn0GyrIXNMIvjmEo4g7+8r48PZ2EY7q4/Umtw/qk+9OXBzk6qVtQabJri62Zz9YNegp9NcW2e7/QSfLtF9HAP9/B/Bf8CpVcNtS5llZ4AAAAASUVORK5CYII=",
  "cat.png": "iVBORw0KGgoAAAANSUhEUgAAAGAAAABgBAMAAAAQtmoLAAAAHlBMVEUrJBwrJBwrJBwrJBwAAAAAAAAAAAAAAAAAAAAAAAAIRu3bAAAACHRSTlMA/a0pAAAAANsdRv0AAAIDSURBVHja7VdRjoQgDK16AQsXAOcCKPe/2wICi9gWJ9lkfySZxKm8Ukr7eAK84x3Dsbjv7GCVY+yMI0RN2Q9E2tGMiIb0Q5kzgFjcsoDo6h5UdCMB+nBPowTogtoFAKR3+LkFxGUpALS9vl3i/0MCdJmKAX0mFmBDjvY24hMeTMADljao83kSAcmrbgICcQXVnuyS97OjEgHpOAJKFeQIUHJfC4UH5DdHB7ADQDP/PHYJgJeAchXxgJjwdA64eQC/5TKydCNmQMy98k0laRng43x3qT2HLGBO+W+LP50d4soD+iY9UyYC1J0CZIB5zAEh4rhlgmU+HFVGd5pI3cqy8U6sviB70Gn5h0aJjXeWA+IWVtJq+NJwaYYpU41wC/wuXss5P1gBoDJjOmge7Kine4BEAvqSx/zA81Le3VwIPD9MAhmfWfXF4EteB4D7QfwjQAsFwKeV5Dfp4MJSa6zDOTt+AtAhjPBzAGNuTVP0jvEHA0DdXUCqvbTmIjKfqZ1Uu2nmWeDXV5RaRW5NfMdBJYgo2opws3xPk/0u0sxE6yUNAs8ogpYMSExm7iJKUK4TJbC0JHV7bp9RjOjUI53AUrKavlyKggS9LFEQ6RJVI8Ge7rl05xwWxwtUqbFtiKTwpYOqQ8GDrwjbzHePvjuO7+ZDETLq883XjfcO3vGOd/z1+AFvs0S08AsYoAAAAABJRU5ErkJggg==",
};
const files: AppFiles = {
  read: async (path) => {
    if (!saved[path]) throw new Error("There is no such file.");
    return Uint8Array.from(atob(saved[path]), (letter) => letter.charCodeAt(0));
  },
  watch: () => () => {},
};

const meta = {
  title: "Display/Picture",
  component: Picture,
  args: { label: "A sunset from Sam", file: "sunset.png", emoji: "🌅" },
  decorators: [(Story) => <AppFilesProvider files={files}><Story /></AppFilesProvider>],
} satisfies Meta<typeof Picture>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

/** The emoji, while the file isn't there yet. */
export const Emoji: Story = { args: { file: "later.png" } };

/** A drawing in dark ink on a see-through background, on paper that stays light in dark mode. */
export const OnPaper: Story = { args: { label: "A cat from Sam", file: "cat.png", emoji: "🐱", paper: "#f4e6d0" } };

function Rows(): JSX.Element {
  return (
    <div className="grid w-80 max-w-full gap-2 p-4">
      <Item media={<Picture label="A cat" file="later.png" emoji="🐱" paper="#f4e6d0" />} title="Maya" description="On its way" />
      <Item media={<Picture label="A sunset" file="sunset.png" emoji="🌅" />} title="Sam" description="Sent a photo" />
      <Item media={<Picture label="A cat" file="cat.png" emoji="🐱" paper="#f4e6d0" />} title="Priya" description="Sent a drawing" />
      <div className="flex gap-2">
        <Reaction label="Cat, not here yet" emoji="🐱" picture="later.png" paper="#f4e6d0" />
        <Reaction label="Sunset" emoji="🌅" picture="sunset.png" />
        <Reaction label="Cat" emoji="🐱" picture="cat.png" paper="#f4e6d0" mine />
      </div>
    </div>
  );
}

/** The emoji, a photo and a drawing on paper, in rows and as reactions. */
export const InRows: Story = {
  render: () => <Rows />,
  parameters: { screenshot: { name: "picture-in-rows", forcedColors: true } },
};

function LargestText({ children }: { children: ReactNode }): ReactNode {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const before = style.fontSize;
    style.fontSize = "200%";
    return () => { style.fontSize = before; };
  }, []);
  return children;
}

/** The same rows at the largest text size. */
export const InRowsLargestText: Story = {
  render: () => <LargestText><Rows /></LargestText>,
  parameters: { screenshot: { name: "picture-in-rows-largest-text" } },
};
