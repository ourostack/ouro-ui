# Agent quickstart

A new Vite and React app with Ouro UI: a settings form, select, switch, dark mode toggle and destructive-action confirmation. Run the steps in order and copy the files whole; tests install the components, type-check the files, build and run Ouro check.[^quickstart] Then change the page to what you are building. For Next.js, see [Installing](installing.md#nextjs).

## 1. Create the app

```sh
npm create vite@latest my-app -- --template react-ts
cd my-app
npm install -D tailwindcss @tailwindcss/vite @types/node
```

To build in the current folder, write `.` for `my-app` and leave out `cd my-app`.

## 2. Write the setup files

Replace these four files whole.

`src/index.css`:

```css
@import "tailwindcss";
```

`vite.config.ts`, with Tailwind's plugin, the `@` alias, the initial color scheme and Safari's fragment-focus protection (`.ts` on the imports: `tsconfig.node.json` resolves imports as Node does):

```ts
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { colorSchemeScript } from "./src/lib/ouro/color-scheme-script.ts";
import { fragmentFocusScript } from "./src/lib/ouro/fragment-focus-script.ts";

const colorScheme = {
  name: "color-scheme",
  transformIndexHtml: () => [{ tag: "script", children: colorSchemeScript(), injectTo: "head-prepend" as const }],
};
const fragmentFocus = {
  name: "fragment-focus",
  transformIndexHtml: () => [{ tag: "script", children: fragmentFocusScript(), injectTo: "body-prepend" as const }],
};

export default defineConfig({
  plugins: [react(), tailwindcss(), colorScheme, fragmentFocus],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
```

`tsconfig.json`:

```json
{
  "files": [],
  "references": [{ "path": "./tsconfig.app.json" }, { "path": "./tsconfig.node.json" }],
  "compilerOptions": { "paths": { "@/*": ["./src/*"] } }
}
```

`tsconfig.app.json`, the template's with the alias:

```json
{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "target": "es2023",
    "lib": ["ES2023", "DOM"],
    "module": "esnext",
    "types": ["vite/client"],
    "allowArbitraryExtensions": true,
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "moduleDetection": "force",
    "noEmit": true,
    "jsx": "react-jsx",
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "erasableSyntaxOnly": true,
    "noFallthroughCasesInSwitch": true,
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src"]
}
```

## 3. Install Ouro UI

Set up shadcn/ui and the `@ouro` namespace (the newest release),[^namespace] then add the theme, base tokens and components:

```sh
npx shadcn@latest init --base base --preset nova --yes --no-monorepo
node -e "const fs=require('fs');const c=JSON.parse(fs.readFileSync('components.json','utf8'));c.registries={'@ouro':'https://ui.ouroboros.bot/r/{name}.json'};fs.writeFileSync('components.json',JSON.stringify(c,null,2))"
npx shadcn@latest add @ouro/ouro-theme --yes
npx shadcn@latest add @ouro/ouro-base @ouro/lib-fragment-focus-script @ouro/page-header @ouro/stack @ouro/form @ouro/text-field @ouro/select @ouro/switch @ouro/button @ouro/confirm-dialog @ouro/color-scheme-toggle @ouro/ouro-check --yes
npm pkg set "imports.#ouro-ax/*=./src/lib/ouro/ax/*"
```

Add other components the same way, `@ouro/<item>`; [llms.txt](https://ui.ouroboros.bot/llms.txt) lists them all.

## 4. Write the app

`index.html` gives the tab its title:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Settings</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`src/main.tsx` wraps the app in `ColorSchemeProvider`:

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ColorSchemeProvider } from "@/lib/ouro/color-scheme";
import App from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ColorSchemeProvider>
      <App />
    </ColorSchemeProvider>
  </StrictMode>,
);
```

Building a settings page, a dashboard or a list beside its detail? Install its [page pattern](patterns.md) instead of writing `App.tsx`: `npx shadcn@latest add @ouro/settings-page --yes` (or `@ouro/dashboard-page`, `@ouro/list-detail-page`), then make `src/App.tsx` render `<SettingsPage />` from `@/components/patterns/settings-page`, and go on to step 5.

Otherwise, start with this whole `src/App.tsx` and change its fields. Find props at `https://ui.ouroboros.bot/docs/<item>.md` and in the installed source's JSDoc, `src/components/ouro/<item>/<item>.tsx`.

```tsx
import { useRef, useState } from "react";
import { Button } from "@/components/ouro/button/button";
import { ColorSchemeToggle } from "@/components/ouro/color-scheme-toggle/color-scheme-toggle";
import { ConfirmDialog } from "@/components/ouro/dialog/confirm-dialog";
import { Form } from "@/components/ouro/form/form";
import { PageHeader } from "@/components/ouro/page-header/page-header";
import { Select } from "@/components/ouro/select/select";
import { Stack } from "@/components/ouro/stack/stack";
import { Switch } from "@/components/ouro/switch/switch";
import { Text } from "@/components/ouro/text/text";
import { TextField } from "@/components/ouro/text-field/text-field";
import { formErrors, type FormErrors } from "@/lib/ouro/form-answer";

const languages = [
  { value: "en", label: "English" },
  { value: "es", label: "Español" },
  { value: "fr", label: "Français" },
];

export default function App() {
  const [answer, setAnswer] = useState<{ errors: FormErrors }>();
  const [saved, setSaved] = useState(false);
  const frame = useRef(0);

  return (
    <main className="mx-auto w-full max-w-xl px-4 py-10">
      <Stack gap="lg">
        <PageHeader title="Settings" description="Your profile and how we reach you." actions={<ColorSchemeToggle />} />
        <Form
          errors={formErrors(answer, answer?.errors)}
          onSubmit={(event) => {
            event.preventDefault();
            cancelAnimationFrame(frame.current);
            setSaved(false);
            const name = String(new FormData(event.currentTarget).get("name")).trim();
            setAnswer({ errors: name.length < 2 ? { name: "Use at least 2 letters." } : {} });
            if (name.length >= 2) frame.current = requestAnimationFrame(() => setSaved(true));
          }}
        >
          <Stack gap="md">
            <TextField label="Display name" name="name" required autoComplete="nickname" />
            <TextField label="Email" name="email" type="email" required autoComplete="email" />
            <Select label="Language" name="language" defaultValue="en" options={languages} />
            <Switch label="Email notifications" name="notifications" defaultChecked />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit">Save</Button>
              <Text role="status" size="sm" tone="muted">{saved ? "Settings saved." : ""}</Text>
            </div>
          </Stack>
        </Form>
        <div>
          <ConfirmDialog
            title="Delete your account?"
            description="This deletes your profile and settings. It can't be undone."
            confirmLabel="Delete account"
            tone="destructive"
            onConfirm={() => {
              cancelAnimationFrame(frame.current);
              setSaved(false);
              setAnswer(undefined);
            }}
            trigger={<Button tone="destructive" variant="soft">Delete account</Button>}
          />
        </div>
      </Stack>
    </main>
  );
}
```

Ouro's components paint themselves from theme variables.[^tokens] For a different look, see [Mix your own paint](theming.md#mix-your-own-paint). Keep `className` for layout.

Remove what only the template's page used:

```sh
rm -rf src/App.css src/assets public/icons.svg
```

## 5. Build and check

```sh
npm run build
node scripts/ouro/check/check.ts dist --sizes 390x844,1440x900
```

Ouro check checks both sizes, light and dark; omit `--sizes` for all sizes.[^sizes] It downloads Chromium on its first run.

Finish when the build passes and Ouro check reports `0 finding(s)`. Keep this setup for page patterns too: findings can name missing setup, theme or layout problems. Add `@ouro/<item>-tests` for component tests; write tests for your own logic.

## Next

- Component APIs: `https://ui.ouroboros.bot/docs/<item>.md`, including [Form](../Form.md) and [ConfirmDialog](../ConfirmDialog.md).
- Errors from a server, a router's action and the order of checks: [Forms](forms.md).
- A list, navigation, a table or a toast: [llms.txt](https://ui.ouroboros.bot/llms.txt)'s Common needs.
- A component that needs a change: [Changing a component](installing.md#changing-a-component).

[^quickstart]: scripts/agent-quickstart.test.mjs verify:testExists(scripts/agent-quickstart.test.mjs::the agent quickstart's commands build and pass Ouro check from an empty folder, including both page patterns)
[^namespace]: test:scripts/registry.test.mjs::--from rewrites a released registry.json for the @ouro namespace, keeping its version and docs (Pages serves the newest tag) verify:testExists(scripts/registry.test.mjs::--from rewrites a released registry.json for the @ouro namespace, keeping its version and docs (Pages serves the newest tag))
[^tokens]: test/action-token.test.tsx verify:testExists(test/action-token.test.tsx::the action token > repaints the solid primary Button, as a button and as a link, and leaves every selection on --primary)
[^sizes]: registry/ouro/check/run.ts verify:fileLine(registry/ouro/check/run.ts, /sizes = SIZES, themes = \["light", "dark"\]/)
