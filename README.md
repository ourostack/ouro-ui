<!-- ourostack:brand:start -->
<p align="center">
  <a href="https://github.com/ourostack"><img src="https://raw.githubusercontent.com/ourostack/.github/main/brand/headers/ouro-hx.webp" alt="A person and a small robot building a green Ouro HX card together at a workbench while Ouro watches, at dawn" width="100%"></a>
</p>
<!-- ourostack:brand:end -->

# Ouro UI

**Delightful interfaces, by agents, for everyone.**[^for-everyone] A kit for agents to build interfaces people enjoy and other agents can use, on the web, Apple, Windows and Android.[^native] MIT.[^glance-licence] Web's components are in [the catalog](#components). Components by platform, including chat: https://ui.ouroboros.bot/docs/platforms/parity/

- **Ouro HX** (human experience): components. Web: copy-in source from a shadcn registry, start at https://ui.ouroboros.bot/docs/agent-quickstart.md. Apple: Swift package, start at https://ui.ouroboros.bot/apple/start/. Windows: WinUI 3,[^glance-windows] start at https://ui.ouroboros.bot/docs/platforms/windows/. Android: Compose, start at https://ui.ouroboros.bot/docs/platforms/android/. Ouro Current keeps all four up to date with one pull request per release.[^open-current]
- **Ouro AX** (agent experience): the doors agents use (CLIs, HTTP APIs, MCP servers, App Intents, AppFunctions, Windows App Actions), with a kit and an AX X-ray. Guide: https://ui.ouroboros.bot/docs/ax.md
- **Actions**: declare an action once to generate its button and its agent tools; existing MCP tools keep their names and inputs.[^open-actions] Each is a read, a write, consequential (the person confirms first) or person-only (no agent door offers it).[^person-only]
- **Composed UI**: an agent sends a card as data, checked against your app's catalog and drawn by each kit.[^composed] Sends cards to any MCP Apps host; reads A2UI.[^composed] Guide: https://ui.ouroboros.bot/docs/composed-ui.md
- **Missing a component?** Write it natively beside Ouro's and offer it back as a pull request.
- **Check your work:** Ouro check (`node scripts/ouro/check/check.ts <built folder>`) finds what's broken on every page; HX X-ray names every component on a page; AX X-ray tests every door.[^xray] Ouro Feel measures how a list feels under real input: a reader's row that jumps, blank frames, late frames.[^feel-measures] Its critic has a vision model watch a screen recording and cite the frames behind each defect it finds; it runs beside a pull request's checks and never gates one.[^feel-critic] Guide: [`feel/README.md`](feel/README.md)

**Evidence** (10 models, scored on app state): through Ouro's actions agents finished 98% of jobs and paid without the person 0 of 32 times; driving the browser, 83% and 30 of 30.[^open-benchmark] Method and every run, with where every number comes from:[^open-runs] https://ui.ouroboros.bot/docs/agent-interfaces/

**What a person gets.** Screens that pass axe in their stories,[^glance-axe] controls that hand focus on when a press removes them and announce a result once,[^person-focus] a confirmation that shows what an agent prepared before a consequential action runs,[^person-confirm] and controls that get a 44px hit area on a touch screen.[^person-touch] [Make review worth the time](docs/guides/review-volume.md) covers how to keep that confirmation worth a person's attention. The rest of this page is how an agent builds it.

**At a glance.** The short version. The sections below have the detail, and the live site is https://ui.ouroboros.bot/.

- **What it is:** accessible React components on Base UI and Tailwind CSS, with SwiftUI, WinUI and Jetpack Compose kits, for agents building apps and A2UI and MCP Apps interfaces.[^glance-what] It installs with the shadcn CLI.
- **Licence:** MIT ([LICENSE](LICENSE)). Maintained by Ari Mendelow, who holds its copyright.[^glance-licence]
- **Web** (React, this repository): the components in [the catalog](#components).
- **Apple** (SwiftUI, [ourostack/ouro-ui-apple](https://github.com/ourostack/ouro-ui-apple)): [its components](https://ui.ouroboros.bot/docs/platforms/parity/).
- **Windows** (WinUI 3, [ourostack/ouro-ui-windows](https://github.com/ourostack/ouro-ui-windows)): core's components as controls, [listed on the Windows page](docs/platforms/windows.md).[^glance-windows]
- **Android** (Compose, [ourostack/ouro-ui-android](https://github.com/ourostack/ouro-ui-android)): core's components as composables, checked on emulators in GitHub's CI and not on a real device.[^glance-android]
- **Accessibility:** every story passes axe.[^glance-axe] VoiceOver on macOS and NVDA on Windows read the components after every release's tag, on the tagged commit or a later one, and a commit that breaks them is reverted and the revert released.[^glance-sr]
- **What the checks prove:** the floor: states, focus, names, contrast, targets and motion that measurement can decide. Whether people understand a screen and finish its task shows only when you watch them do it.[^glance-floor]
- **Open questions:** outside shipping, audit or reproduction ([#2315](https://github.com/ourostack/ouro-ui/issues/2315)), and Android on real devices ([#2294](https://github.com/ourostack/ouro-ui/issues/2294)).[^glance-open]

- **Composed UI.** An agent composes a card as data in Ouro's own tree, validated against your catalog: Ouro HX's components, and buttons that can only be your declared actions. A tree that relabels a button or loosens its consent is refused, and every kit draws the rest natively, on the web, Apple, Windows and Android ([the guide](https://ui.ouroboros.bot/docs/composed-ui/)).[^composed] To change a card it shows, an agent sends only what changed, and the person's answers stay; the web, Apple, Windows and Android apply such updates today.[^composed-update]

- **One action declaration.** Declare an action once, and core's generator writes its CLI command, MCP and WebMCP tools, web control, App Intent, SwiftUI button and Reins action, with a check that fails your CI when a generated file drifts.[^one-action]
- **Consent built in.** An action declares its consent class. A consequential one asks the person to confirm what an agent prepared before it runs.[^consent-confirm] An action only the person may start, such as paying, is offered through no agent door, and each door answers an agent with a typed refusal.[^person-only]
- **X-ray checks.** `ax-xray` calls an app's CLI, HTTP API or MCP server the way an agent would and reports which claims hold, and `ouro-ax-xray` checks an app's App Intents.[^xray]

**Works with** [MCP Apps](https://github.com/modelcontextprotocol/ext-apps) and [A2UI](https://a2ui.org/), as formats of Ouro's tree.[^works-with] An agent can send the tree itself in an MCP tool result, which MCP Apps hosts show in a view an MCP server returns,[^mcp-app] or send A2UI messages, which Ouro's A2UI adapter turns into the same tree, drawn on web, Apple, Windows and Android.[^a2ui-render] Either way, each button follows its action's consent class.[^either-way]

**Where it fits.** Ouro UI does not replace your desktop shell or your agent framework. Ouro HX for web's Button, Dialog, TextField and Select worked in an app on Electron 45.8.2, on macOS, Windows and Linux ([what was tried](docs/guides/native-apps.md#electron), [the browser versions it supports](docs/guides/browser-support.md)).[^fits-shell] An agent that speaks MCP can call the tools generated from your actions.[^one-action]

See how agents do with it in the [agent benchmark](https://ui.ouroboros.bot/docs/agent-interfaces/), and what frontier models chose when they compared it with A2UI and other options in the [model reviews](https://ui.ouroboros.bot/docs/model-reviews/).

Ouro UI has a native kit for each platform, in that platform's own toolkit: React on the web (this repository), SwiftUI on Apple ([ourostack/ouro-ui-apple](https://github.com/ourostack/ouro-ui-apple)), WinUI 3 on Windows ([ourostack/ouro-ui-windows](https://github.com/ourostack/ouro-ui-windows)) and Compose on Android ([ourostack/ouro-ui-android](https://github.com/ourostack/ouro-ui-android)).[^native] There is no Flutter or React Native kit, on purpose: agents now write each platform's native app, so sharing one implementation no longer pays for the compromise in how it feels ([the decision](https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)).[^native] The Apple package is at 1.5, and its public API only grows.[^apple-1] The Windows kit's [latest release](https://github.com/ourostack/ouro-ui-windows/releases/latest) is out.[^windows-first] The Android kit's [latest release](https://github.com/ourostack/ouro-ui-android/releases/latest) is out, checked on emulators only, since nobody here owns an Android device.[^android-first] [The Windows page](docs/platforms/windows.md) and [the Android page](docs/platforms/android.md) say what the Windows and Android kits ship and what they still lack.

## Ouro AX

Ouro AX is the part of Ouro UI for agents: it is for the interfaces an agent uses, such as a CLI, an HTTP API or an MCP server, as Ouro HX is for the screens a person uses ([decision record](docs/decisions/2026-10-30-ouro-ax.md)). Its parts:

- **A standard with an X-ray.** `ax-claims` holds the standard as checkable claims about agent-facing surfaces. `ax-xray` calls an interface from outside, the way an agent would, and reports which claims hold on which command, route and tool, with the fix where one does not.
- **A kit.** With `ax-command`, one definition of a command gives its parser, its help and `help --json`, `--json` output, exit codes, one-line errors that name the fix, and the same command as an MCP tool. An action returns a typed outcome (`ax-outcome`), a wait returns a typed wait with a cursor (`ax-wait`), and `ax-work-event` records who acted for whom.
- **The evaluation gate.** A claim is `must` only when an agent evaluation shows agents failing without it, or when it guards against a stated safety, compatibility or integrity hazard.

```sh
npx shadcn@latest add ourostack/ouro-ui/ouro-ax#v1.3.1514         # the kit and the X-ray, in lib/ouro/ax/ and scripts/ouro/ax/
npx shadcn@latest add ourostack/ouro-ui/ouro-ax-tests#v1.3.1514   # with their node:test tests
```

Guides: [Ouro AX](docs/guides/ax.md), [add AX to an app you already have](docs/guides/ax-standalone.md), [make your CLI conformant](docs/guides/ax-adopt.md), [the claims](docs/guides/ax-standard.md), [the X-ray](docs/guides/ax-conformance.md), [the evaluation](docs/guides/ax-eval.md), and [what an agent harness owes its model](docs/guides/agent-harness.md). The items' pages are in [docs/ax](docs/ax/).

**Build with it, and give back what you learn.** Interfaces that an agent or person uses, in your tools and your products alike, can follow Ouro UI's guidance: Ouro HX for screens, Ouro AX for agents. When an interface teaches you something general, contribute it back here as a principle, a component or a check with a test, kept generic, so the other products and tools that use Ouro UI get it too. Only maintainers write here: if you can't, change or build the component in your own project, in a marked place, with a note of what it does and which Ouro UI release it starts from, and open a pull request from a fork or give it to a maintainer's agent to port; once a release carries it, you delete your copy. A tool that needs an instruction booklet is a design bug: put the guidance in its surface (tool descriptions, replies, errors, automatic hooks).

## Ouro HX

**React components for people, and for the agents who build them.** Designed down to the last tap and the last prop. Interactions that feel right to the humans using them. Code that's obvious to the agents building with them.

**[See it live: ui.ouroboros.bot](https://ui.ouroboros.bot/)**, with the [docs](https://ui.ouroboros.bot/docs/) and [Storybook](https://ui.ouroboros.bot/storybook/). [Spoonjoy](https://spoonjoy.app/), a recipe app, is built with it ([source](https://github.com/spoonjoy/spoonjoy-v2)); each component's docs page links to where Spoonjoy shows it.[^spoonjoy]

Ouro HX is the part of Ouro UI for the screens people use, with a kit for each platform.[^native] This repository is Ouro HX for web: React components you copy in with the shadcn CLI. **[Ouro AX](#ouro-ax)** is the part for the doors agents use.

Ouro UI has a kit for the web (this repository) and one for Apple ([ourostack/ouro-ui-apple](https://github.com/ourostack/ouro-ui-apple), a Swift package), with a side for people and a side for agents in both:

| | Web | Apple |
|---|---|---|
| People (Ouro HX) | React components you copy in, below | [SwiftUI components](https://ui.ouroboros.bot/docs/platforms/parity/), from `OuroButton` and `OuroTextField` to `.ouroSheet` and toasts, with the spring, haptics and themes[^apple-1] |
| Agents (Ouro AX) | [the kit and X-ray](#ouro-ax) for command lines, HTTP APIs and MCP servers | typed outcomes, an X-ray for an app's App Intents, and Ouro Reins to drive its screens[^apple-box] |
| Both, from one declaration | a command line, MCP and WebMCP tools and a web control | an App Intent, a SwiftUI button and a Reins action[^actions] |

[Web and Apple parity](https://ui.ouroboros.bot/apple/#parity) is a table built from ouro-ui-core's claim files, and it marks the gaps. The Apple kit is at [1.27](https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.27.0).[^apple-1] The one action model is in [ouro-ui-core](https://github.com/ourostack/ouro-ui-core/blob/main/docs/guides/actions.md): declare an action once, and its generator writes the surfaces above, with a check that fails your CI when a generated file drifts from the declaration.[^actions] Windows and Android each have a [first kit](docs/platforms/README.md).[^windows-first][^android-first]

```sh
# In an app set up with shadcn init (see Quick start):
npx shadcn@latest add ourostack/ouro-ui/ouro-base#v1.3.1514  # once per app: the tokens
npx shadcn@latest add ourostack/ouro-ui/dialog#v1.3.1514     # then any component
```

New to shadcn? [Quick start](#quick-start) has the `init` line.

Browse first with `npx shadcn@latest search 'ourostack/ouro-ui#v1.3.1514'` (list the items) and `npx shadcn@latest view 'ourostack/ouro-ui/dialog#v1.3.1514'` (read one). The same commands and the item list, for agents: [llms.txt](https://ui.ouroboros.bot/llms.txt).

Ouro HX is copy-in source in the shadcn/ui registry format: the shadcn CLI copies each component into your app, and your app's own Tailwind CSS v4 compiles its classes.[^tailwind-4] Like shadcn/ui's own items, a component item installs only the component's source; its tests are a separate, optional item. The components read shadcn's theme variables (`--primary`, `--background`, `--radius`…), so an app that already has a shadcn theme keeps it. The copied files are yours to change ([Changing a component](docs/guides/installing.md#changing-a-component)).

```tsx
import { Button } from "@/components/ouro/button/button";
import { Dialog } from "@/components/ouro/dialog/dialog";

<Dialog title="Edit recipe" trigger={<Button>Edit</Button>}>
  <RecipeForm />
</Dialog>;
```

These are the paths in your app once the CLI has installed a component, with your components alias in place of `@/components` (`aliases.components` in `components.json`). The files in this repository and the `docs/` pages use the registry source paths, `@/registry/ouro/components/ouro/button/button`, which the CLI rewrites on install. The components need `react` and `react-dom` 19; the CLI installs the rest (`@base-ui/react`, `clsx`, `tailwind-merge`).[^runtime-deps] They don't depend on the Motion library[^no-motion]: motion is CSS, and reduced motion is honored in CSS.[^reduced-motion] If your app animates with Motion, wrap it in `<MotionConfig reducedMotion="user">`.

## Install

### Quick start

```sh
# Existing Vite/Next app with Tailwind CSS v4 and an "@/*" path alias:
npx shadcn@latest init --base base --preset nova --yes --no-monorepo
# Once per app, before your first component: the tokens every component needs.
npx shadcn@latest add ourostack/ouro-ui/ouro-base#v1.3.1514
npx shadcn@latest add ourostack/ouro-ui/dialog#v1.3.1514
```

- Add `ouro-base` once, before your first component. It and two optional items are the only ones that write to your stylesheet: `ouro-theme`, Ouro's look, and `ouro-plain`, classes for markup that is not an Ouro component, such as rows built as strings.[^ouro-base-only] So no later add touches it (from v0.8.0; in v0.7.0 every component still installs it, and an add can rewrite the stylesheet).[^ouro-base-only][^v0.8.0][^v0.7.0] [Installing](docs/guides/installing.md) says what it writes.

- Pass `--base base`: Ouro HX is built on Base UI. Don't pass `-t`/`--template` in an existing app; it adds shadcn's `components/ui/button.tsx`.
- New Vite app? Add `@tailwindcss/vite`, `@import "tailwindcss";`, a Vite `@` alias, and `"paths": { "@/*": ["./src/*"] }` in both `tsconfig.json` and `tsconfig.app.json` (no `baseUrl` on TypeScript 6 or 7) before `init`. shadcn reads the root file, and `tsc -b` builds the app one.
- `--preset nova` lets `init` run without prompts. It sets shadcn's starting theme, font and icons (nova adds the Geist font, `lucide-react` and `tw-animate-css`), which Ouro components read like any shadcn theme. The install test runs `nova` and `vega`; other presets are untested.
- A GitHub source is `owner/repo#ref`; an item is `owner/repo/item#ref`. `@v1.3.1514`, `github:` and `/tree/` URLs don't work.

### Check what you built

```sh
npx shadcn@latest add ourostack/ouro-ui/ouro-check#v1.3.1514
node scripts/ouro/check/check.ts dist   # your built folder
```

Build your app, run the check on the built folder and fix what it reports: it opens every page at every screen size from 320 to 3840 wide, light and dark, and finds overlap, sideways scroll, clipped text, blurry pictures and videos, serious axe-core violations, design problems (a banner where content belongs, a heading with no room above it, a frame inside a frame, a recording's own corner inside its frame, too many text sizes, weights or shadows, grey text on colour, a heading larger than the one above it), jank as it hovers, opens, scrolls and pans each page, animations that repaint at rest, and a site that doesn't move to HTTPS, narrow text (prose a `max-width` holds well short of its column), and long lines only where you declare a measure ([Guardrails guide](https://ui.ouroboros.bot/docs/guardrails/#the-screen-check)). Long lines are opt-in, because a fixed text measure is a design choice.[^long-lines] Declare one in `ouro-check.json` only where your design or the request sets it, and don't cap text width just to quiet the check. It exits as every Ouro tool does: `0` ok, `1` error (the check stopped before it finished), `2` usage, `3` findings to fix.[^exit-codes]

### Next.js

In a Next.js App Router app, `init` writes `"rsc": true`, so the components keep their `"use client"` line and a Server Component page can render them, parts included. Pass them only what can cross from the server: elements, strings, numbers, and a server action (`"use server"`) for `ConfirmDialog`'s `onConfirm`. CI builds such an app with `next build` (`scripts/install-test.sh next`).

In a React Router app, `OuroProvider` needs a small adapter, because the router's `Link` takes `to`; [OuroProvider](docs/OuroProvider.md) has both files in full.

`OuroProvider` routes `href`s through `next/link` and groups tooltips. It comes with every component that renders links (`button`, `link`, `card`, `item`, `table` and the navigation components) and with `tooltip`.[^provider-deps] With only other components installed, such as `dialog` above, add it by name (v0.7.0 has no such item: there it comes with every component):[^v0.7.0]

```sh
npx shadcn@latest add ourostack/ouro-ui/lib-ouro-provider#v1.3.1514
```

Put it in a client file, because a Server Component can't pass `Link`, a function, to a client component. `app/providers.tsx`:

```tsx
"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { OuroProvider } from "@/lib/ouro/ouro-provider";

// A Server Component can't pass next/link's Link (a function) to a Client Component, so the
// provider gets it here, in a client file.
export function Providers({ children }: { children: ReactNode }) {
  return <OuroProvider linkComponent={Link}>{children}</OuroProvider>;
}
```

Then wrap the app in `app/layout.tsx`, which stays a Server Component:

```tsx
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "./globals.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
```

### Details

- Every install needs a release tag: `npx shadcn@latest add ourostack/ouro-ui/<item>#v1.3.1514`, or the `@ouro` namespace below.[^main-no-registry] The CLI reads `registry.json` at this repository's root at the ref you give, and only a [release](https://github.com/ourostack/ouro-ui/releases) commit has one: a tag such as `#v1.3.1514` installs the item and every Ouro dependency (`ouro-lib`, `button` and so on) at that tag.[^release-pins] Without a ref, or with a branch or a commit, the CLI stops with "did not return a root registry.json file", because `main` commits none.[^main-no-registry]
- Or add the `@ouro` namespace to `components.json` once, `"registries": { "@ouro": "https://ui.ouroboros.bot/r/{name}.json" }`, and run `npx shadcn@latest add @ouro/ouro-base @ouro/dialog` (`@ouro/ouro-base` once per app, as above). The namespace serves the newest release, the same code as `#v1.3.1514`.[^namespace]
- Components land in `components/ouro/<component>/`, beside shadcn's `components/ui/`, and the helpers they import in `lib/ouro/`, one file each: a component installs only the helpers it imports.[^lands] No component installs `ouro-base`; you add it once, as above.[^ouro-base-only] If you skip it, overlays have no backdrop or motion and fields no border, and in development the first Ouro HX component to mount logs the command to run.[^theme-check]
- `init` is shadcn's: it writes `lib/utils.ts` and adds `cn`, `class-variance-authority`, `lucide-react` and `tw-animate-css`. Ouro HX doesn't use them; keep them for shadcn components. Ouro never writes to `components/ui/`, so don't pass `--overwrite` on a first install.[^not-ui]
- Tests are optional. Each component's Vitest browser tests, type tests, stories and Playwright spec are its `-tests` item, with the tests of everything the component installs[^tests-closure]: `npx shadcn@latest add ourostack/ouro-ui/dialog#v1.3.1514 ourostack/ouro-ui/dialog-tests#v1.3.1514`. CI verifies 100% line and branch coverage of the installed runtime files for five sets: button, dialog, sheet, the forms set and their union (the [Testing guide](https://ui.ouroboros.bot/docs/testing/) lists the forms set).[^subsets] Other items receive their full test dependency closure but are not measured individually. `ouro-tests` adds every component with all of its tests in one command.[^ouro-tests] The install message of `ouro-testing` (the test kit the `-tests` items bring) lists the config files to add, then run `npx vitest run`.
- The tests need Vitest 4.1.11 or later in browser mode, Playwright 1.58.1 or later, axe-core 4.13.0 or later and Storybook 10.2.10 or later.[^minimums] Ouro HX's own CI runs them on Vitest 5 only; Vitest 4 is the stated minimum, not a tested one.[^vitest-5][^minimums] A `-tests` item names those tools without a version, so the CLI installs one only when your app lacks it and never changes a version you have.[^test-versions] v0.7.0's items still carry versions: after `add`, restore every test-tool version you had pinned (`git diff package.json`).[^v0.7.0] [Testing](docs/guides/testing.md) has the requirements, what to do on Vitest 4, and how to find Ouro HX's fields in your own tests.[^testing-guide]
- In a Vite or React Router app the components keep their `"use client";` line, which is harmless there. [Installing](docs/guides/installing.md#vite-and-react-router-apps-the-use-client-notice) says why, and how to drop Rollup's notice about it.
- For the Ouro look, add `ourostack/ouro-ui/ouro-theme#v1.3.1514`. Skip it to keep your app's shadcn theme.
- To update to the newest release, list the changed files with `npx shadcn@latest add ourostack/ouro-ui/<item>#v1.3.1514 --dry-run` (or `@ouro/<item>`), review each one marked overwrite with `--diff <path>`, then add the item again at the same ref with `--overwrite` (with its `-tests` item if you have it: `add <item> <item>-tests --overwrite`) and reapply your edits. Coming from v0.1.0? Follow [Upgrading from v0.1.0](#upgrading-from-v010) instead.
- To have updates come to you instead, install [Ouro Current](https://ui.ouroboros.bot/current/), our own Dependabot for Ouro UI: when Ouro UI, Ouro UI core or Ouro UI for Apple releases, it opens one pull request, "Update to Ouro UI vX", with auto-merge on, and your checks decide whether it merges.[^ouro-current] How it finds and moves the pins: [scripts/current](scripts/current/README.md).

### Upgrading from v0.1.0

<!-- upgrade:start -->
v0.1.0 installed each component with its tests, and v0.2.0 moves some shared helpers to new files, so update every Ouro component in one go.[^upgrade-v0.1.0][^upgrade-v0.2.0] Run the commands in your app's root, the folder with `components.json`. They find your folders the way shadcn does, from the aliases in `components.json` and the `paths` in your tsconfig (`npx shadcn@latest info` shows them), so they work in a `src/` or an `app/` layout as written.

#### What changed, by version

What an app on v0.1.0 has to know beyond these steps.[^upgrade-test] The release notes list every change.[^upgrade-releases]

- **Pending release (OuroScreen):** A hidden list returns to its kept offset when the part shows it, and a parent's own reorder keeps scroll and selection changes made just before it.[^upgrade-screen-places] A moved part's layout-effect scroll choice stays when deeper content arrives.[^upgrade-screen-effects]

- **Pending release (OuroScreen main tabs):** [Choosing a native main tab shows its page before the app answers, and going back sends another select](registry/ouro/components/ouro/ouro-screen/ouro-screen.tabs.test.tsx "verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.tabs.test.tsx::OuroScreen's main tabs > shows a choice before its answer and sends another select when going back, ignoring the older answer)"). [Pages retain scroll and typed text through switches and an omitted page](registry/ouro/components/ouro/ouro-screen/ouro-screen.tabs.test.tsx "verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.tabs.test.tsx::OuroScreen's main tabs > keeps each page's document scroll and typed text through switches and an omitted page)"). [Page footers stay above main tabs, with document padding held only by the current page](registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx "verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.footer.test.tsx::the footer of OuroScreen's page > keeps a long page's footer above its main tabs and gives document padding only to the current page)").

- **Pending release (AX X-ray):** State values moved between fields now count as unplanned writes, and the report names the changed field.[^upgrade-xray-state-fields]
- **After v1.3.1472 (corners inside a control):** a control's corner is now the frame of what nests in it, so SegmentedControl's segments follow its track.[^upgrade-control-frame] If your stylesheet still has the old `@utility rounded-ouro-control`, add `--ouro-fr: var(--ouro-control-r)` to it after `--ouro-control-r`; without it the segments take the corner of the box around the control.

- **Pending release (Composer):** Rich `editorRef.insert` takes `{ format: "markdown" }` to replace selected words with formatted text; its default still inserts text.[^upgrade-composer-shipping] `editorRef.format` applies and removes lists on the selected lines, and `format("link")` opens address entry beside the selected rich words.[^upgrade-composer-shipping] Expandable replies name their writing keys (translate them with `sendLabel` and `newLineLabel`), keep empty phone replies beside their actions and move line-broken drafts to their own writing row.[^upgrade-composer-shipping] If such a reply's `description` says how to send, take that out, or the keys are named twice.[^upgrade-composer-shipping]

- **After v1.3.1423 (Ouro check):** An app whose Ouro Feel tests never call `look()` gets a `no-feel-look` finding.[^upgrade-feel-look] Call `feel.expect(feel.look())` on each main screen.

- **After v1.3.1419 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] ReactionBar: `reaction-count` is now `reaction-bar-count`. TextArea: `field-control` is now `textarea`.

- **v1.3.1339 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] AppWindow: `actions` is now `app-window-actions`, `bar` is now `app-window-bar`, `body` is now `app-window-body`, `built-with` is now `app-window-built-with` and `title` is now `app-window-title`. Hero: `actions` is now `hero-actions`, `badge` is now `hero-badge`, `breadcrumb` is now `hero-breadcrumb`, `description` is now `hero-description`, `eyebrow` is now `hero-eyebrow`, `image` is now `hero-image`, `media` is now `hero-media` and `more` is now `hero-more`. PageHeader: `actions` is now `page-header-actions`, `breadcrumb` is now `page-header-breadcrumb`, `description` is now `page-header-description`, `eyebrow` is now `page-header-eyebrow` and `media` is now `page-header-media`. PaneHeader: `actions` is now `pane-header-actions` and `pill` is now `pane-header-pill`. SectionHeader: `actions` is now `section-header-actions` and `meta` is now `section-header-meta`.[^upgrade-part-names]

- **v1.3.1298 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] AgentHandoff: `aside` is now `agent-handoff-aside`, `caption` is now `agent-handoff-caption`, `head` is now `agent-handoff-head`, `label` is now `agent-handoff-label`, `line` is now `agent-handoff-line` and `prompt` is now `agent-handoff-prompt`.[^upgrade-part-names]

- **v1.3.1297 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] CodeBlock: `caption` is now `code-block-caption`, `code-clip` is now `code-block-clip` and `rule` is now `code-block-rule`.[^upgrade-part-names]

- **v1.3.1242 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] TimeGrid: `time-grid-hour-text` was removed.[^upgrade-part-names]

- **v1.3.1196 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] EmojiPicker: `emoji-tone-glyph` is now `emoji-picker-tone-glyph`, `emoji-tone-ring` is now `emoji-picker-tone-ring` and `emoji-tone-selected` is now `emoji-picker-tone-selected`.[^upgrade-part-names]

- **v1.3.1181 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] ModelPicker: `model-picker-effort-word` was removed, `model-picker-meter` was removed, `model-picker-search-icon` was removed and `model-picker-sizer-icon` was removed.[^upgrade-part-names]

- **v1.3.878 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] UpdateSurface: `update-surface-confirmation` was removed.[^upgrade-part-names]

- **After v1.3.820 (testing):** Concurrent `audit` calls wait for the preceding scan and its measurements to finish, even when it throws.[^upgrade-audit-serial]

- **After v1.3.816 (Resizable):** A returning panel avoids an overlapping second slide when it is shown before the next frame.[^upgrade-resizable-return]

- **After v1.3.758 (Composer):** The quoted author and excerpt have room between them, and action focus rings stay clear of their neighbors.[^upgrade-composer-clearance]

- **After v1.3.721 (surface clearance):** HX X-ray and Lightbox keep focused outlines clear of their decorations.[^upgrade-surface-outlines] FamilyBar, Tabs, Toolbar, ThemePicker, EmojiPicker and Resizable keep focused controls clear of neighboring paint.[^upgrade-surface-controls] Heading keeps wrapped display text inside its box, and ThemePicker gives wordmark descenders room.[^upgrade-surface-text]

- **After v1.3.721 (TimeGrid):** Back-to-back events have a spacing step between them, the now marker and slot outlines stay clear of each other, and the slot focus ring draws above the grid.[^upgrade-time-grid-clearance] Short events stay inside their slots, including at midnight and in forced colours.[^upgrade-time-grid-short] A crowded day's more chip stays clear of its edge, and an occupied keyboard slot shows its time in the day header instead of over the event.[^upgrade-time-grid-chip][^upgrade-time-grid-occupied]

- **After v1.3.721 (Item):** Plain linked rows keep their text clear of the focus ring.[^upgrade-item-clearance]

- **After v1.3.721 (ConversationList):** Hovered and selected rows stay apart, including after scrolling a windowed list, and title pictures stay clear of previews.[^upgrade-conversation-clearance]

- **After v1.3.688 (testing):** `measureTextContrast` measures tall text below a sticky header where it can be read, and still reports a line drawn across it.[^upgrade-sticky-contrast]

- **After v1.3.688 (Message and CodeBlock):** Message separates neighboring rich blocks and action focus rings.[^upgrade-message-clearance] CodeBlock keeps code clear of its copy button in a message.[^upgrade-code-clearance] Add `ouro-base` again (step 1) to get the utilities these changes use.[^upgrade-message-utilities]

- **After v1.3.688 (component clearance):** Accordion keeps open panel text clear of its trigger's focus ring.[^upgrade-accordion-clearance] Calendar insets a day's fill and focus ring so they stay clear of neighboring days.[^upgrade-calendar-clearance] Kbd separates adjacent keys.[^upgrade-kbd-clearance] NavigationRail insets hovered items and keeps counts clear of focus rings.[^upgrade-rail-clearance] Tooltip leaves shortcuts clear of its edges.[^upgrade-tooltip-clearance]

- **After v1.3.688 (ThreadLayout):** The conversation pane's focus ring stays above its content without taking its pointer.[^upgrade-thread-focus-ring]

- **After v1.3.688 (Message):** ThreadSummary leaves room between the repliers' faces and the reply count's focus ring.[^upgrade-thread-clearance] Attachment keeps a hovered remove button clear of its edge.[^upgrade-attachment-clearance]

- **After v1.3.688 (ThreadRail):** A spacing step separates its children, keeping a bordered composer clear of the replies surface.[^upgrade-thread-rail-clearance]

- **After v1.3.661 (nested corners):** `rounded-ouro-inner` now clamps the outer radius less its inset at zero instead of the `sm` step.[^upgrade-nested-corners] If your updated stylesheet still has the old `sm` clamp in `@utility rounded-ouro-inner`, replace its declarations with `--corner-shape: inherit`, `border-radius: max(0px, calc(var(--ouro-fr, --theme(--radius-ouro-md)) - var(--ouro-fi, 0px)))` and `corner-shape: var(--corner-shape, var(--ouro-corner-shape))`. Ouro Current may keep existing utility lines when it cannot move `ouro-base` to its own file.[^upgrade-current-utility] Ouro check also reports a fixed length mixed into a radius formula; replace it with a spacing token.[^upgrade-radius-math]

- **v1.3.546 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] CapLabel: `cap-label-text` was removed.[^upgrade-part-names]

- **v1.3.475 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] Link: `link-last-word` was removed.[^upgrade-part-names]

- **v1.3.62 (part names):** If your CSS or tests select these parts by `data-slot`, update them.[^upgrade-part-names] CodeBlock: `focus-ring` was removed.[^upgrade-part-names]

- **v0.2.0:** each component's tests became an optional `<name>-tests` item, some helpers moved to new files (step 4), and v0.1.0's self-referential theme lines can go (step 2).[^upgrade-v0.2.0]
- **v0.3.0:** sheets and dialogs stack at `--ouro-layer`, a z-index of 50 by default, instead of level 0, so an app element at z-index 1 to 49 that used to show above an open sheet or dialog now sits under it.[^upgrade-v0.3.0] Raise the token in a `:root` rule of your own if your app has fixed bars above z-50 (see "Theme" in the README), and drop any portal z-index workaround. A controlled `Dialog` opened by a touch or pen tap focuses its popup instead of its first input, and `ConfirmDialog`'s `finalFocus` applies only after a confirmed action; drop workarounds for either. Every coverage hint is `/* istanbul ignore … @preserve */`, so a build plugin that kept the hints can go.[^upgrade-hints] A `-tests` item sets Vitest to `^5`.
- **v0.3.1:** every component starts with `"use client"`, so Next.js App Router pages can render them, and the `@ouro` namespace serves the newest release instead of `main`.[^upgrade-v0.3.1]
- **After v0.7.0:** a required field's `*` is drawn with CSS on a new element around the label and is no longer a `<span data-ouro-required>` inside it, so tests that expected the label text "Email*" now find "Email".[^upgrade-v0.8.0] The clear, show-password and choose-date buttons in TextField and DatePicker are named by hidden text, not `aria-label`, so replace `button[aria-label="…"]` selectors with `[data-ouro-clear]`, `[data-ouro-show-password]` or `[data-ouro-choose-date]`. The same goes for a file's remove button in FileField (`[data-ouro-file-remove]`), Combobox's clear and chip remove buttons (`[data-ouro-combobox-clear]`, `[data-ouro-combobox-chip-remove]`) and NumberField's steppers (`[data-ouro-increment]`, `[data-ouro-decrement]`). A remove button's hidden text holds the file or item name, so a loose `getByText("pasta.png")` now finds it too; pass `{ exact: true }`. `FieldLabel`'s `className` now goes on the new element around the label, which also carries `[data-ouro-required]`, and a group's label `id` is on the inner `<span>`; `style`, `id`, `data-*` and handlers still go on the `<label>`. A numeric `size` on TextField is now a type error and a development warning; set a width with `className="w-40"`. `FormErrors` values are now `ErrorMessages | null | undefined`, so code that reads `errors.email` as `string | string[]` no longer type checks until it handles `null` and React nodes.[^upgrade-v0.8.0] For action answers, import `formErrors` from `@/lib/ouro/form-answer` and pass `errors={formErrors(actionData, actionData?.errors)}` from the initial render; this replaces the unreleased separate `result` prop. It identifies equal new answers while keeping cleared fields masked on pending/client renders and rendering current uncleared messages. Cached/reused answers need `{ key: acceptedAnswerKey }`, changed on actual acceptance, not submit start. Raw records remain compatible but content-only. Reconstruct the value beside Form after JSON/spread/cloning or server-component transport: only messages serialize, not private identity; a safely transported acceptance key can identify the locally reconstructed answer. On a phone, a Link that is not in running text is now a box at least 44px tall and wide that takes its room in the layout, so a column of links grows; pass `inline` to a link in a sentence inside your own `<div>` or `<span>`.[^upgrade-link-box] A Form's top message element exists only while there is a message. Component roots no longer set `m-0`, so a parent's `space-y-*` now spaces them; remove any margin you added to work around that.[^upgrade-v0.8.0]
- **v0.8.0:** no component installs `ouro-base`; add it once (step 1 does), and later adds leave your stylesheet alone.[^upgrade-v0.8.0] A component installs only the helpers it imports, one item per file in `lib/ouro`, and a `-tests` item brings the tests of everything its component installs.[^upgrade-v0.8.0] The `-tests` items no longer set a version for Vitest, Storybook or Playwright.[^upgrade-test-versions] The specs import `test` and `expect` from `e2e/ouro-fixtures.ts`, a file of yours (step 1).[^upgrade-v0.8.0] `lib/ouro/use-dev-warnings.ts` is now `lib/ouro/use-dev-messages.ts` (step 4).[^upgrade-v0.8.0] Earlier releases installed every helper in `lib/ouro` with any component, and an update deletes nothing: audit references before deleting unused historical helpers and their own tests (step 5).[^upgrade-v0.8.0] `OuroProvider` now comes only with the components that render links and with `tooltip`; your copy stays, and a new app adds `lib-ouro-provider` by name.

- **After v0.8.2:** `ouroTestProjects({ page })` also sizes the touch project's Playwright host, preventing Vitest 4 from scaling landscape touch frames.[^upgrade-touch-host] The logical touch viewport still starts at 390x844 with mobile/touch input, but an explicitly enlarged host changes outer-window/screen dimensions and screen orientation; do not treat those as hardware-phone measurements.[^upgrade-touch-host] Without `page`, the touch host stays 390x844.[^upgrade-touch-host] On Vitest 4, retain a host large enough for every requested test viewport, such as the Testing guide's 1600x1200 example.[^upgrade-touch-host]

- **v1.0.0:** the first stable release keeps the component APIs, theme tokens, defaults and test-tool minimums from v0.8.4.[^upgrade-v1.0.0] An app already on v0.8.4 needs no component API migration: review the update with `--dry-run` and `--diff`, then overwrite only the items it already uses and reapply its local edits.[^upgrade-v1.0.0] Runtime components and their optional `-tests` items remain separate; keep your app-owned fixtures and test configuration. Apps on older releases still need the applicable migration steps above and below.

- **After v1.0.2:** sheets, and a Menu shown as a bottom sheet, read their shadow from `--ouro-shadow-sheet-<side>`, and Checkbox's tick draws over `--ouro-duration-draw`, both of which only a fresh `ouro-base` adds (step 1 adds it again); without it a sheet draws no shadow and the tick appears at once.[^upgrade-v1.1.0] Every other shadow reads shadcn's `--shadow-*` tokens, and headings and overlay titles `--font-heading`, so a theme that sets them now restyles Ouro too.[^upgrade-v1.1.0][^upgrade-theme-tokens]

- **After v1.0.1:** `formErrors` now declares its already-frozen message arrays readonly.[^upgrade-v1.0.2] Keep mutable `FormErrors` and `ErrorMessages` for raw builders; annotate returned snapshots as `FormErrorValue` or `ReadonlyFormErrors`, or let their type infer. Form, EditSheet, field `error` props and the normalization helper accept readonly projections. This corrects a false mutation permission, so a snapshot no longer fits a mutable raw-map annotation.[^upgrade-v1.0.2] TypeScript's `Array.isArray` narrows to `any[]` and can bypass readonly; unchanged runtime freezing still rejects container mutation, without deeply freezing React nodes.

- **After v1.2.2:** `Button` accepts `reloadDocument` for a document request through an internal `href`, and its downloads use a plain anchor like `Link`'s.[^upgrade-document-download] A false or null `download` no longer forces document navigation; pass `reloadDocument` when a resource route needs it without a download.[^upgrade-document-download]

- **After v1.2.4:** Select, Menu, Combobox, Popover, Tooltip, HoverCard and NavigationMenu open their popups at the end of `<body>` unless `OuroProvider` is given a `portalContainer`, and in development each warns once when it opens outside every landmark of a page with a `<main>`.[^upgrade-portal-container] To keep popups in a landmark, make `const popups = useRef<HTMLDivElement>(null)`, wrap the app in `<OuroProvider portalContainer={popups}>` and render `<div ref={popups} />` last inside `<main>`, outside any element with a `transform`, `filter` or `contain`, which would clip or move the popups. In a Next.js App Router layout, which is a server component, put the provider and the ref in a small client component. Inside a dialog your app draws itself, wrap its content in `<OuroProvider portalContainer={null}>` so its popups open where Base UI puts them.[^upgrade-portal-null] Dialogs, sheets and toasts still open at the end of `<body>`. The landmark warning goes to `console.warn`, so a test that fails on console output fails until the popups are in a landmark. SidebarLayout's `header` now renders in a `<header>`, the page's banner, so remove a banner your page draws around SidebarLayout.[^upgrade-sidebar-header] The `testing/axe` kit has a new `audit`, which fails every violation at any impact and every result axe could not decide unless it measures it, in both color schemes.[^upgrade-audit] The `ouro-testing` item now names `axe-core` among its devDependencies, so an update adds it to an app that lacks it.[^upgrade-axe-core]

- **After v1.2.8:** the Toaster's Notifications region is no longer a live region: two live regions last inside it say each toast's message and description, the assertive one a `role="alert"`, so for its first seven seconds a toast's words are in the page twice.[^upgrade-toast-announcer] Find a toast in a test by its role and name, `getByRole("dialog", { name: "Saved" })`, or `"alertdialog"` for a destructive toast, not with `getByText`, and expect no `aria-live` on the region. Dismiss buttons and destructive toasts are no longer hidden from screen readers while the stack is collapsed.[^upgrade-toast-reachable] The `testing/axe` kit's `audit` now leaves focus, the selection and every scroll position as it found them, and throws, naming what changed, when its Tab walk closes a popup it cannot open again; audit the page before that popup opens.[^upgrade-audit-leaves]

- **After v1.2.14:** Avatar's initials take a hue from the name, from the tokens `--avatar-1` to `--avatar-8`, which only a fresh `ouro-base` adds (step 1 adds it again); without them the initials show with no tint.[^upgrade-avatar-colors] Pass `color="neutral"` to keep the plain grey. Avatar's presence dot sits over its edge, so the picture now rounds its own corners instead of the avatar clipping it.[^upgrade-avatar-dot]

- **After v1.3.3:** Avatar's initials and AvatarGroup's "+N" count are drawn with CSS from a data attribute and are no longer text in the page, so a link or button that wraps an avatar and names itself passes WCAG 2.5.3, Label in Name.[^upgrade-avatar-drawn] A test that found an avatar by its letters, `getByText("AL")`, or expected them in a row's text, now finds it by role and name, `getByRole("img", { name: "Ana Lind" })`, or reads `data-ouro-avatar-initials`.[^upgrade-avatar-drawn]

- **After v1.3.4:** `ShowMore` no longer reads `estimate`, which it keeps only so an app that passes it still compiles; drop it when you like.[^upgrade-v1.3.5]

- **After v1.3.5:** several default failure messages changed, so a test that matches the old words needs the new ones.[^upgrade-v1.3.6] `SyncStatus`'s `error` label is "Not saved: the server refused the changes". `CopyButton` and `ShareButton` show "Browser blocked copying" or "Browser blocked sharing" for two seconds, with a sentence their new `failedMessage` sets. `ImageCropper`'s `labels.openError` and `ImageField`'s refusal begin "The browser can't read". `EditSheet`'s rejected save says "Your changes were not saved: " with the error's own message, so reject `onSubmit` with a message a person can read, or pass `failureMessage`. `MessageList` draws one action bar for all its messages, on the message the pointer is over, so a test that looked for a bar inside each message finds that one; a `Message` outside a `MessageList` keeps its own.[^upgrade-v1.3.6]

- **After v1.3.6:** `Moment`'s `quiet` is words only: the compact row drops its 40px art (a loading spinner stays), and `OuroProvider`'s `quiet` sets it for the whole app; for a compact moment with art, use `size="inline"` and its 24px art instead.[^upgrade-v1.3.7] `Celebrate`'s confetti stays inside its own box, so give it room with layout classes (`h-24 w-full`) for a wider burst. At phone width `Navbar` builds its menu sheet while the page is idle and keeps it hidden between opens, so a test that finds something in the bar by its label or text alone (`getByLabelText("Menu")`, `getByText("Recipes")`) also finds its copy in the sheet: find it by its role. `Porthole`'s fresh headline reads "Up to date", not "Updated just now"; pass `labels.fresh` for other words. The site and the `@ouro` namespace moved to https://ui.ouroboros.bot/, so set `"@ouro": "https://ui.ouroboros.bot/r/{name}.json"` in `components.json`; the old host forwards until you do.[^upgrade-v1.3.7]

- **After v1.3.9:** Ouro check has new gated rules (`giant-picture`, `cramped-heading`, `nested-frame`, `baked-corner`, `type-scale`, `shadow-scale`, `grey-on-colour`, `heading-hierarchy`, `jank`, `repaint` and, for a site on the web, `https`), and `blurry-image` covers videos, so a run that passed can now report findings.[^upgrade-design-checks] Fix them, or let a rule report without failing while you do: waive it in `ouro-check.json` with the reason, and remove the waiver once its findings are fixed. `jank` walks every page at one size and theme; `"walk": false` turns it off.[^upgrade-design-checks]

- **After v1.3.570:** Ouro check reports `cut-off-edge` and `pane-edge`, and `nested-frame` finds a lighter framed surface further inside a frame, so a run that passed can now report findings.[^upgrade-edge-check][^upgrade-inset-frame] Use a step between theme surface tokens and remove the extra border. `Alert` uses a surface instead of a border.[^upgrade-alert-surface] ToolCall's output uses a surface without a second border.[^upgrade-tool-call-surface] Sidebar's column and ThreadRail use the accent surface instead of a dividing line.[^upgrade-sidebar-surface][^upgrade-thread-surface] ScrollArea and MessageList use the muted surface on a page; a message bubble uses the page surface there, and an app can set `--ouro-scroller-surface` to another fill.[^upgrade-scroller-surface] The token is now unset by default, so app CSS that reads it directly needs `var(--ouro-scroller-surface, var(--muted))` for a fallback.[^upgrade-scroller-surface] Soft badges and plain primary actions use stronger ink on scrolling surfaces to stay readable.[^upgrade-scroller-ink] A scrolling ToggleGroup and a table inside another person's chat bubble use a distinct surface where their content is clipped.[^upgrade-nested-scroll-surface] EmojiPicker's scrolling grid shares the picker surface in light and dark modes.[^upgrade-emoji-surface] ThreadLayout insets the conversation beside an open rail on wide layouts.[^upgrade-thread-inset]

- **After v1.3.9 (Navbar):** on a page below a link, `Navbar` and `NavigationMenu` mark that link `aria-current="true"`, not `"page"`, so a test that expected `"page"` on a section's link finds `"true"`; the current page is underlined in the primary colour instead of a bar at the start edge.[^upgrade-v1.3.10]

- **After v1.3.10:** Ouro check has new gated rules, `console-error` (an uncaught error, `console.error` or `console.warn` while a page loads), `failed-request` (a request to the page's own server that fails), `off-screen` (text or a control the screen cuts off), `duplicate-control` (the same control twice in view), `stray-scrollbar` (a region that scrolls by a few pixels), `leaked-value` (`undefined`, `NaN`, `[object Object]`, an id, a translation key or a `TODO:` on screen) and `odd-timestamp` (`Invalid Date`, `1 January 1970`, a raw or machine timestamp, a negative age) `stretched-image` (a picture or a video drawn out of its own shape), `focus-ring` (a control that shows no keyboard focus), `dark-miss` (a light surface left on a dark page) and `disabled-no-reason` (a disabled control with no reason tied to it), so a run that passed can now report findings.[^upgrade-text-checks] Fix them, or mark people's own words, such as a message list, with `data-ouro-allow="leaked-value odd-timestamp"` and a reason.[^upgrade-text-checks] `check.ts` imports four new files, `text-check.ts`, `layout-check.ts`, `theme-check.ts` and `interaction-check.ts`: if your app pins the check's files in a list, add `registry/ouro/check/text-check.ts`, `registry/ouro/check/layout-check.ts`, `registry/ouro/check/theme-check.ts` and `registry/ouro/check/interaction-check.ts` to it.[^upgrade-text-checks] `blurry-image` can no longer be waived: it holds a picture to exactly its file's pixels at the density, checks raster CSS backgrounds too, reports `data-ouro-allow="blurry-image"` as a finding of its own, and a waiver of it in `ouro-check.json` makes the check exit 2.[^upgrade-blurry] Give each picture it reports a larger source; `--images-report <file.json>` lists them with the width each needs. `ouro-images` refuses a picture too small to draw sharp, and exits 1 for it.[^upgrade-blurry]

- **After v1.3.84 (radii):** where the browser has no `corner-shape` (Safari and WKWebView today), the theme's radius steps shrink to 0.7 of their size, so a circular corner follows the squircle closely.[^upgrade-radius-scale] `--ouro-corner-fallback` is gone from the release after v1.3.506: see the squircles note below.[^upgrade-radius-scale] A test that expected a component's computed `border-radius` to equal `--radius` or a `rounded-*` step there now finds the smaller value: compare with the radius the theme computes for that step, or check the shape on a browser with `corner-shape`.[^upgrade-radius-scale]

- **After v1.3.87 (Button, Dialog, Card, TextField):** where the browser has no `corner-shape`, Button draws its fill, border and pressed layer on a `<span data-ouro-surface aria-hidden="true">` inside it, clipped to a squircle, and Dialog's popup, Card's `outline` variant and TextField's `outline` variant draw theirs the same way in later releases.[^upgrade-surface] A variant now sets its colours as custom properties (`--ouro-bg`, `--ouro-bd`) instead of classes such as `bg-primary` or `border border-border`, so a test that expected those classes on the button, or read the button's own `background-color` or `border-color` in Safari, now misses them.[^upgrade-surface] Test what a person sees instead: find the control by role and name, and read the computed colours from the element that paints them, `[data-ouro-surface]` where it is shown and the control itself where it is not. A test that counts a button's children finds one more, the surface span, between its touch target and its label.[^upgrade-surface]

- **After v1.3.76 (Skeleton):** Skeleton no longer sweeps a band across the placeholder: it holds still for its first second, then breathes, easing its opacity down and back on the keyframes `ouro-skeleton-breathe`, which only a fresh `ouro-base` adds (step 1 adds it again); without them it holds still.[^upgrade-shimmer] `shimmer={false}` still draws it with no breathing, and reduced motion holds it still too.[^upgrade-shimmer]

- **After v1.3.11:** `Chart` draws its legend in a row below the plot, so a chart with a legend is one row taller.[^upgrade-v1.3.12] A centered `Dialog` whose body scrolls opens with focus on the body's first control, or its close button, not on the scrolling body.[^upgrade-v1.3.12]

- **After v1.3.12:** an icon-only `Button` sizes its svg child as it sizes `startIcon`, unless the icon has a size class of its own, so an icon that kept its own fixed size now matches `startIcon`.[^upgrade-v1.3.13]

- **After v1.3.14:** the testing kit keeps each test's media emulation (reduced motion, forced colours, colour scheme and contrast) to the test that set it, so a test that relied on one before it leaving reduced motion on now sets it itself, or in its file's `beforeAll`.[^upgrade-v1.3.15]

- **After v1.3.16:** the testing kit moves the mouse off the page before each test in the mouse projects, so a test that relied on a hover left by the one before now hovers itself.[^upgrade-v1.3.17]

- **After v1.3.19 (Hero):** `Hero`'s `picture` takes `{ light, dark }`, the same scene by day and at night, and no longer a single picture, so a hero that passed one picture fails to compile until it passes both; the dark one shows while the page is in dark mode.[^upgrade-hero-dark] Ouro check has a new gated rule, `hero-dark-art` (a hero whose picture has no night art), so a run that passed can now report it.[^upgrade-hero-dark-check]

- **After v1.3.20:** `ouro-images` installs to `@lib/ouro/images/`, beside the Ouro AX kit it now runs on, where it was `~/lib/ouro/images/`, so re-adding it leaves the old copy behind: delete `lib/ouro/images/` at your project root once nothing imports it, and point any script that ran it at the new path.[^upgrade-images-ax] A refused option prints one line with the fix and exits 2.[^upgrade-images-ax]

- **After v1.3.33:** `ouro-check` installs to `@lib/ouro/check/`, beside the Ouro AX kit it now runs on, where it was `~/lib/ouro/check/`, so delete `lib/ouro/check/` at your project root once nothing imports it, and point any script that ran it at the new path.[^upgrade-check-ax] Its `--help` and `--json` come from the kit, a refused option or target prints one line with the fix and exits 2, and a flag given twice is refused, except `--ready-event`, which repeats.[^upgrade-check-ax] `ax-flows` runs on the same kit: a refused option or suite module prints one line with the fix and exits 2 (a missing suite module or X-ray report used to stop with a stack trace and exit 1), and under `--json` stdout holds the outcome alone, with each flow's line on stderr.[^upgrade-flows-ax]

- **After v1.3.34:** Ouro check has new gated rules for text that wraps by accident, `tall-heading`, `one-word-line`, `hard-break` and `narrow-heading`, and `dark-art`, a dark page that shows its light theme's hero art, so a run that passed can now report findings.[^upgrade-wrap-checks] Let a heading fill its column, give hero art a night twin, or mark a finding you keep on purpose with `data-ouro-allow` and a reason.[^upgrade-wrap-checks] `check.ts` imports a new file, `wrap-check.ts`: if your app pins the check's files in a list, add `registry/ouro/check/wrap-check.ts` to it.[^upgrade-wrap-checks]
- **After v1.3.225:** Ouro check's `clipped-text` finds more: a text block, a heading or a picture pushed partly out of a box that hides its overflow, such as a card's title, so a run that passed can now report findings.[^upgrade-clipped-text] Let the box grow to hold it, or mark a cut you keep on purpose with `data-ouro-allow` and a reason.

- **After v1.3.45:** `ax-xray` runs on the Ouro AX kit, and its `--json` report is unchanged, but under `--json` a refused option now prints its error as JSON on stdout, where it printed nothing, so a script that reads `xray.json` must gate on the exit code.[^upgrade-xray-ax]

- **After v1.3.49 (Dialog):** a `Dialog` opened from the keyboard whose body has nothing to focus now gives first focus to a field in its footer (an input, a text area or a select), where it gave it to Close, so a test that expected Close there now finds the field.[^upgrade-dialog-footer-field]
- **After v1.3.506 (squircles):** the `[data-ouro-surface]` span, `--ouro-corner-fallback` and `registerSquirclePolyfill()` are gone: one mechanism draws squircles, `squircleCorners()` in your build's PostCSS plugins (`lib-squircle-corners`; `css: { postcss: { plugins: [squircleCorners()] } }` in Vite).[^upgrade-squircles] Without it a WebKit app gets plain circular corners, and Ouro check's `squircle-missing` (`--engine webkit`) reports them. Delete a call to `registerSquirclePolyfill()` and any test that reads `[data-ouro-surface]`; read colours from the element itself.

- **ouro-plain (classes for plain markup):** the classes for markup that is not an Ouro component (`ouro-focus-ring`, `ouro-row`, `ouro-disclosure`, `ouro-skip-link`, `ouro-reveal`, `ouro-nav-link` and the rest) moved from `ouro-base` into their own item, `ouro-plain`, so an app built only from components no longer carries their CSS.[^upgrade-plain] An app that uses them adds `ouro-plain` once, after `ouro-base`: `npx shadcn@latest add ourostack/ouro-ui/ouro-plain#v1.3.1514`. Adding `ouro-base` again leaves the rules it wrote before in your stylesheet, so nothing is lost before you add `ouro-plain`, and adding `ouro-plain` merges into them.[^upgrade-plain]

- **After v1.3.239 (trigger or open):** on Dialog, ConfirmDialog, Sheet, EditSheet, Popover and EmojiPicker, `open` beside `trigger` is typed as the literal "Pass trigger, or open and onOpenChange, not both" instead of `never`, so passing both is a type error that names the fix.[^upgrade-trigger-or-open] A wrapper that reads `open` from the whole props type (`DialogProps["open"]`, or `open` destructured from `DialogProps`) now gets that literal too: read it from the controlled mode's type, `DialogControlledProps["open"]`, or narrow it with `typeof open === "boolean"`.

- **After v1.3.241:** Ouro check, Ouro images, and the X-ray, flow runner and surfaces check with their tests now install under `scripts/ouro/`, outside the app's TypeScript project, where they were `lib/ouro/check/`, `lib/ouro/images/` and `lib/ouro/ax/`.[^upgrade-scripts-ouro] Ouro Current's update moves the files it installed there and adds the package.json `imports` entry they need. Without Ouro Current, run the add again for those items, then set the entry with `npm pkg set "imports.#ouro-ax/*=./src/lib/ouro/ax/*"` (with `src/lib` your lib folder), delete the old `lib/ouro/check/`, `lib/ouro/images/` and the moved Ouro AX files at your project root once nothing imports them, and remove any tsconfig `exclude` of those folders.

- **After v1.3.244 (radius steps):** components round their corners with Ouro's own steps, `rounded-ouro-lg` (`rounded-ouro-sm` to `rounded-ouro-4xl`), which ouro-base defines from `--radius` and `--ouro-radius-scale`, so an app set up with `shadcn init` gets the scale, which shadcn's own `--radius-*` steps never carried.[^upgrade-radius-steps] Adding ouro-base again appends the `--radius-ouro-*` steps the app does not have. An app that set Ouro components' corners by overriding `--radius-sm` to `--radius-4xl` should override `--radius` or `--ouro-radius-scale` instead, or the `--radius-ouro-*` steps, since those no longer reach them.

- **After v1.3.266 (cards):** Ouro check has two new gated rules: `linked-card-dead-zone`, a linked card or row where a click on some spot opens nothing, and `reveal-reflow`, a card whose hover or focus reveal moves the page.[^upgrade-card-rules] Ouro Current records the findings an app already has as known.[^upgrade-card-known] A linked Card, Item or Table row now opens from a click anywhere on it itself, so the app can drop a click handler it added to its cards.[^upgrade-card-click]

- **After v1.3.276 (first run):** Ouro check has three new gated rules: `blank-pane`, a pane with nothing to read, press or wait for; `dismissable-step`, a modal dialog a person can put away onto a blank page, or onto a signed-out page with no way to sign in; and `signed-out-empty`, an empty state shown while signed out.[^upgrade-first-run] Ouro Current records the findings an app already has as known.[^upgrade-card-known] Mark the app's shell with `data-ouro-session="signed-in"` or `"signed-out"` so the check knows which it is looking at, and give its own words in `ouro-check.json`'s `firstRun` if they aren't English.

- **After v1.3.298 (TextArea):** TextArea's vertical padding is the `--ouro-text-area-py` variable, which `autoGrow` adds to its `rows` and `maxRows` bounds so its first frame has its final height, so an app that changed the padding with a `py-*` class on the textarea (`className="[&_textarea]:py-3"`) sets the variable instead (`className="[&_textarea]:[--ouro-text-area-py:12px]"`); in development, TextArea warns with that fix.[^upgrade-text-area-py]

- **After v1.3.313 (wide-screen type):** `ouro-base` grows the root type to 112.5% from 2400px wide and to 125% (20px) from 3200px, so a 4K display at 1x reads at a laptop's size.[^upgrade-wide-type] An app that grew its own root type for wide screens can drop that rule; one that wants another size keeps its own `html { font-size }` outside any layer, which wins.

- **After v1.3.314 (giant text):** Ouro check has a new gated rule, `giant-text`: the size most of a page's running text is drawn at is over 24px, as when an app grows its root type with the screen.[^upgrade-giant-text] Ouro Current records the findings an app already has as known.[^upgrade-card-known] To fix one, drop the app's own wide-screen root rule, or set the reading size in rem.

- **After v1.3.405 (unique file names):** Ouro AX's `command.ts` is now `ax-command.ts` and its `claims.ts` is now `ax-claims.ts`, so shadcn resolves each import to its own file.[^upgrade-unique-names] In your code, replace `#ouro-ax/command.ts` with `#ouro-ax/ax-command.ts`, and `#ouro-ax/claims.ts` with `#ouro-ax/ax-claims.ts`. Then delete the old installed files `src/lib/ouro/ax/command.ts` and `src/lib/ouro/ax/claims.ts`, which `shadcn add` leaves behind: while they are there, the old import still resolves, to stale code. Once they are gone, an old import fails type-checking and names the new path. If you installed the AX tests, they are now `scripts/ouro/ax/ax-command.test.mts`, `scripts/ouro/ax/ax-claims.test.mts` and `scripts/ouro/ax/fixtures/images-cli.mts`, so delete the old `scripts/ouro/ax/command.test.mts`, `scripts/ouro/ax/claims.test.mts` and `scripts/ouro/ax/fixtures/images.mts`. Ouro check's `scripts/ouro/check/register.ts` is now `scripts/ouro/check/check-register.ts`: delete the old file, and point what runs or copies it at the new name, such as a CI step that compares your check folder with the release's.

- **After v1.3.493 (modal Popover):** an open `Popover` holds the page, so the page behind it leaves the accessibility tree until it closes, and a test that looks up a role outside it (`getByRole`) while it is open finds nothing.[^upgrade-modal-popover] Close it before reading the page, or pass `modal={false}` to keep the page live as before.

- **After v1.3.523 (slim FamilyBar):** `FamilyBar` is a slim strip with a visible heading, "Ouro family" by default, which also names its nav when `label` is not given, so a test that finds the nav by the name "Sites" now finds "Ouro family".[^upgrade-family-bar-slim] Pass `label="Sites"` to keep the old name. The strip draws no background and no line under it, so put it on the surface of your site's bar and let that bar draw the line under both.[^upgrade-family-bar-surface]

- **After v1.3.570 (Avatar colours):** Avatar reads its tint and its letters' colour from `--ouro-avatar-tint-*` and `--ouro-avatar-ink-*`, mixed once from the `--avatar-*` hues, which only a fresh `ouro-base` adds (step 1 adds it again); until then an avatar's initials show untinted.[^upgrade-avatar-tokens] Avatar's surface, `[data-ouro-avatar-surface]`, now draws the letters and carries `data-ouro-avatar-initials` itself, with no element inside it, so a test that read the letters' box from that element reads the surface's.[^upgrade-avatar-tokens]

- **After v1.3.1457 (text flows):** Ouro's text, headings and base styles set no `text-wrap: pretty` or `balance` and hold no last words together, so each line fills before the next starts.[^upgrade-text-flow] Ouro check's `early-break` takes the place of `lone-word`: take `lone-word` out of `ouro-check.json` and `data-ouro-allow`, and `hold-words`, which now changes nothing,[^upgrade-text-flow] out of your build with the `&nbsp;` it wrote. Give a page a column wider than a reading width, or `narrow-text` reports it.
- **After v1.3.1417 (hover and press wash):** a Button, Badge, Toggle or ModelPicker with no border paints its hover and press wash in one piece.[^upgrade-one-piece-wash] Add `ouro-base` again (step 1) to get the `bdt` utility it uses; until then the wash is painted as before.

#### 0. Commit first

`--overwrite` replaces every Ouro file, including files you edited.[^upgrade-shadcn-add] Commit before you start. Afterwards, `git diff` shows your own edits being overwritten, so reapply the ones you need.

Review the diff of your Tailwind CSS file too, the one `components.json` names in `tailwind.css`, because step 1 adds `ouro-base`, the one item that writes there, and `shadcn add` rewrites more than Ouro's tokens. It adds `@custom-variant dark (&:is(.dark *));` when the file has no `@custom-variant` (shadcn@4.21.1 does this for any item with theme variables on Tailwind CSS v4), adds the tokens your file lacks to `:root`, `.dark` and `@theme inline` (among them `--input`, `--radius` and the radius scale, if your theme has none), and collapses blank lines.[^upgrade-shadcn-css] Keep the new lines and step 2's deletions, and revert the rest. After this upgrade no component add opens the file again.[^upgrade-v0.8.0]

#### 1. Update every Ouro component, with its tests

Update every Ouro component in your app, not only the items you typed: v0.1.0 added each component's dependencies too, so an app that added only `dialog` also has `button` and `sheet`. Each component is one `.tsx` file in your `components/ouro/` folder (`dialog/` holds `dialog` and `confirm-dialog`, and `text/` holds `text` and `heading`).[^upgrade-v0.1.0] Add each one as `<name>` and `<name>-tests`, plus `ouro-base`, in one command at the same ref, with `--overwrite` (without it the CLI stops to ask about each file). For the app that added only `dialog`, that is `ouro-base button button-tests dialog dialog-tests sheet sheet-tests`. No component installs `ouro-base` any more, so this is where your stylesheet gets the tokens added since v0.1.0.[^upgrade-v0.8.0]

This command finds the components, prints them and adds them. If it finds none, it stops before adding anything[^upgrade-none]; run it in the folder with `components.json`. If you use the Ouro theme, add `ourostack/ouro-ui/ouro-theme#v1.3.1514` to the `add` in it.

```sh
( p() { npx shadcn@latest info --json | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>console.log(JSON.parse(s).config.resolvedPaths[process.argv[1]]))' "$1"; }; ouro="$(p components)/ouro"; items=$(find "$ouro" -name '*.tsx' ! -name '*-parts.tsx' ! -name '*.test.tsx' ! -name '*.stories.tsx' 2>/dev/null | sed -E 's|.*/(.*)\.tsx$|\1|' | sort); [ -n "$items" ] || { echo "No Ouro components in $ouro. Run this in the folder with components.json." >&2; exit 1; }; echo "Updating: $(echo "$items" | paste -sd " " -)"; npx shadcn@latest add $(echo "$items" | sed -E 's|.*|ourostack/ouro-ui/&#v1.3.1514 ourostack/ouro-ui/&-tests#v1.3.1514|') ourostack/ouro-ui/ouro-base#v1.3.1514 --overwrite )
```

This keeps the tests v0.1.0 installed, deletes none of your files and adds no component you didn't have. shadcn may print `Skipped N files: (files might be identical, use --overwrite to overwrite)` even with `--overwrite`: those files already equal the release's, so nothing was missed.[^upgrade-shadcn-add] The `-tests` items name Vitest, Storybook and Playwright without a version, so the versions in your `package.json` stay as they are. v0.7.0's items still carry versions: after an add at v0.7.0, restore every test-tool version you had pinned (`git diff package.json`): Vitest and its companions, Playwright and Storybook.[^upgrade-v0.7.0] The tests need Vitest 4.1.11 or later, Playwright 1.58.1 or later and Storybook 10.2.10 or later; update those yourself if yours are older (the README's "Details" links the Testing page).[^upgrade-minimums] The specs in `e2e/ouro` now import `test` and `expect` from `e2e/ouro-fixtures.ts`, a file of yours: add it with the one line `export { expect, test } from "@playwright/test";`, or export your own fixtures from it.

#### 2. Remove the self-referential theme lines

v0.1.0 wrote a line into `@theme inline` for each Ouro token that points at itself, such as `--ouro-press-scale: var(--ouro-press-scale);`, and `--color-ouro-backdrop-color: var(--ouro-backdrop-color);`.[^upgrade-self-reference] Delete them from your Tailwind CSS file, the one `components.json` names in `tailwind.css`. The values stay in `:root` and `.dark`. This command finds the file and deletes the lines:

```sh
perl -i -ne 'print unless /^\s*--(color-)?ouro-[\w-]+:\s*var\(--ouro-[\w-]+\);\s*$/' "$(npx shadcn@latest info --json | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>console.log(JSON.parse(s).config.resolvedPaths[process.argv[1]]))' tailwindCss)"
```

#### 3. Optional: drop Ouro's tests

To keep only the components, delete the files Ouro owns for its tests: the test, type-test and story files in your `components/ouro/` and `lib/ouro/` folders, the test kit in `lib/ouro/testing` and the specs in `e2e/ouro`. The command stops if it can't find those folders.

```sh
( p() { npx shadcn@latest info --json | node -e 'let s="";process.stdin.on("data",c=>s+=c).on("end",()=>console.log(JSON.parse(s).config.resolvedPaths[process.argv[1]]))' "$1"; }; c="$(p components)/ouro"; l="$(p lib)/ouro"; [ -d "$c" ] && [ -d "$l" ] || { echo "No Ouro folders at $c and $l. Run this in the folder with components.json." >&2; exit 1; }; find "$c" "$l" \( -name '*.test.ts' -o -name '*.test.tsx' -o -name '*.test-d.ts' -o -name '*.stories.tsx' \) -delete; find "$l/testing" e2e/ouro -delete )
```

Then remove the `ouroTestProjects` import and call from your Vitest config. Only if Ouro's tests were the only tests using them, also delete `vitest.config.ts`, `playwright.config.ts` and `.storybook/`, and uninstall `vitest`, `@vitest/browser-playwright`, `playwright`, `@playwright/test`, `storybook` and `@storybook/react-vite` with your package manager.

#### 4. Change imports of moved helpers

If your own code imports these helpers, change the import:

- `useOuro`: from `lib/ouro/ouro-provider` to `lib/ouro/use-ouro`.
- `sheetSides`, `sideWarning`, `sheetHint`, `iosBackdrop` and `footerClass`: from `components/ouro/sheet/sheet-parts` to `components/ouro/sheet/sheet-styles`.
- `dialogSizes` and `dialogSizeWarning`: from `components/ouro/dialog/dialog-parts` to `components/ouro/dialog/dialog-styles`.
- `alignClasses` and `checkAlign`: from `components/ouro/text/text` to `components/ouro/text/text-styles`.
- `useDevWarnings`: from `lib/ouro/use-dev-warnings` to `lib/ouro/use-dev-messages`. Delete the old `lib/ouro/use-dev-warnings.ts`; nothing imports it after step 1.

#### 5. Delete the helpers nothing imports

Releases before v0.8.0 installed every helper in `lib/ouro` with any component.[^upgrade-v0.8.0] From v0.8.0 a component installs only the helpers it imports, but an update deletes nothing.[^upgrade-v0.8.0] Remove unused historical helpers rather than excluding them from coverage.

Before deleting anything, perform a read-only import/reference audit across the whole app, including scripts, tests, stories and configuration outside `src/`. Use the app's actual tsconfig and bundler aliases to resolve references to each helper's full path. Check relative imports, explicit extensions, re-exports and dynamic imports too; an importing file with the same basename is still a different file. A text search for `lib/ouro/<name>` alone cannot prove a helper is unused.

Delete a helper and its own tests only after verifying that no remaining app file or retained Ouro file references it (references from that helper's own tests do not require keeping an otherwise unused helper). Check again after each removal: another historical helper may have been used only by the one you removed. If a reference is unresolved or you cannot verify a file's use, keep it until you can. Keep `ouro-provider.tsx` if you mean to use it and have not yet, and retain ambient declarations such as `env.d.ts` that the app's type check needs even without an import.

Then type check and build your app. CI runs steps 1 to 3 on a v0.1.0 app, with these commands read from this file (`scripts/install-test.sh upgrade`).[^upgrade-test]

[^upgrade-test]: scripts/install-test.sh; scripts/upgrade-note.mjs verify:testExists(scripts/upgrade-note.test.mjs::the upgrade install test runs the note's commands and copies none) verify:ciJob(install-upgrade)
[^upgrade-releases]: https://github.com/ourostack/ouro-ui/releases; .github/workflows/release.yml; scripts/release-commit.sh verify:urlOk(https://github.com/ourostack/ouro-ui/releases) verify:fileLine(.github/workflows/release.yml, /scripts\/release-commit\.sh "\$VERSION"/) verify:fileLine(scripts/release-commit.sh, /changes\.mjs assemble/)
[^upgrade-screen-places]: registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen's places in less common moves > keeps a list hidden by its own part's state %s, as soon as it shows) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen's places in less common moves > keeps the scroll and selection a click chooses immediately before a parent's reorder)
[^upgrade-screen-effects]: registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen's places in less common moves > keeps a deeply nested list's chosen place after a move, with an effect: %s) verify:testExists(registry/ouro/components/ouro/ouro-screen/ouro-screen.test.tsx::OuroScreen's places in less common moves > keeps the outer place while tall content arrives in a later panel, with an effect: %s)
[^upgrade-v0.1.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.1.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.1.0)
[^upgrade-v0.2.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.2.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.2.0)
[^upgrade-v0.3.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.3.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.3.0) verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-layer: 50;/)
[^upgrade-v0.3.1]: https://github.com/ourostack/ouro-ui/releases/tag/v0.3.1 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.3.1)
[^upgrade-v0.7.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.7.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.7.0)
[^upgrade-v0.8.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0) verify:testExists(scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them) verify:testExists(scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports)
[^upgrade-v1.0.0]: https://github.com/ourostack/ouro-ui/releases/tag/v1.0.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.0.0)
[^upgrade-v1.0.2]: https://github.com/ourostack/ouro-ui/releases/tag/v1.0.2 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.0.2) verify:fileLine(registry/ouro/lib/ouro/form-answer.ts, /Snapshot arrays are readonly/)
[^upgrade-v1.1.0]: https://github.com/ourostack/ouro-ui/releases/tag/v1.1.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.1.0) verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-shadow-sheet-/) verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-duration-draw:/)
[^upgrade-document-download]: https://github.com/ourostack/ouro-ui/releases/tag/v1.2.2; registry/ouro/components/ouro/button/button.test.tsx; registry/ouro/components/ouro/link/link.test.tsx verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.2.2) verify:testExists(registry/ouro/components/ouro/button/button.test.tsx::link branch > uses the document for reloadDocument and downloads, retaining router navigation otherwise) verify:testExists(registry/ouro/components/ouro/link/link.test.tsx::Link > treats only a present download as document navigation, including an empty filename)
[^upgrade-hints]: scripts/source-rules.mjs verify:testExists(scripts/source-rules.test.mjs::every istanbul hint in registry/ carries @preserve, so it survives esbuild in an app)
[^upgrade-link-box]: registry/ouro/components/ouro/link/link.touch.test.tsx verify:testExists(registry/ouro/components/ouro/link/link.touch.test.tsx::gives a link on its own line a 44px box, centred on its text)
[^upgrade-touch-host]: registry/ouro/lib/ouro/testing/vitest.ts; https://github.com/ourostack/ouro-ui/releases/tag/v0.8.3 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.8.3) verify:testExists(scripts/testing-kit.test.mjs::page sizes every Playwright host while the touch frame keeps its phone viewport and input) verify:testExists(scripts/testing-kit.test.mjs::ouroTestProjects leaves the page size to Vitest unless the app sets one) verify:fileLine(registry/ouro/lib/ouro/testing/vitest.ts, /390x844/) verify:fileLine(docs/guides/testing.md, /1600/)
[^upgrade-theme-tokens]: test/theme-tokens.test.tsx verify:testExists(test/theme-tokens.test.tsx::standard shadow and font tokens > falls back to the inherited font for headings when the theme names none, and Kbd always keeps it)
[^upgrade-shadcn-add]: https://ui.shadcn.com/docs/cli verify:urlOk(https://ui.shadcn.com/docs/cli)
[^upgrade-shadcn-css]: https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/packages/registry/src/utils/updaters/update-css-vars.ts#L91-L124 verify:urlOk(https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/packages/registry/src/utils/updaters/update-css-vars.ts#L91-L124) verify:testExists(scripts/install-check.test.mjs::a complete install passes, for each variant and stage)
[^upgrade-minimums]: scripts/registry.mts verify:fileLine(scripts/registry.mts, /vitest: "4\.1\.11"/) verify:fileLine(scripts/registry.mts, /playwright: "1\.58\.1"/) verify:fileLine(scripts/registry.mts, /storybook: "10\.2\.10"/)
[^upgrade-self-reference]: https://github.com/ourostack/ouro-ui/releases/tag/v0.2.0; scripts/install-check.mjs verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.2.0) verify:testExists(scripts/install-check.test.mjs::a token that refers to itself fails)
[^upgrade-test-versions]: test:scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has verify:testExists(scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has)
[^upgrade-none]: UPGRADING.md verify:fileLine(UPGRADING.md, /\[ -n "\$items" \] \|\| \{ echo "No Ouro components/)
[^upgrade-portal-container]: registry/ouro/lib/ouro/portal-container.test.tsx verify:testExists(registry/ouro/lib/ouro/portal-container.test.tsx::usePortalContainer > leaves a popup at the end of <body>, Base UI's default, without a portalContainer) verify:testExists(registry/ouro/lib/ouro/portal-container.test.tsx::usePortalContainer > warns once, in development, when a popup opens outside every landmark of a page that has a main)
[^upgrade-portal-null]: registry/ouro/lib/ouro/portal-container.test.tsx verify:testExists(registry/ouro/lib/ouro/portal-container.test.tsx::usePortalContainer > gives popups Base UI's own place again inside an OuroProvider whose portalContainer is null, as an app's own dialog needs)
[^upgrade-sidebar-header]: registry/ouro/components/ouro/sidebar/sidebar-layout.test.tsx verify:testExists(registry/ouro/components/ouro/sidebar/sidebar-layout.test.tsx::SidebarLayout > puts the header in the page's banner landmark, and draws no empty landmark without one)
[^upgrade-audit]: registry/ouro/lib/ouro/testing/axe.test.ts verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > fails a violation whatever its impact: content outside every landmark is only moderate)
[^upgrade-control-frame]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a frame against the control around it, not the frame the control sits in verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a frame against the control around it, not the frame the control sits in)
[^upgrade-feel-look]: registry/ouro/check/repository-check.ts verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > an app whose Ouro Feel tests never call look() is found with the tests named, and one call in any of them passes)
[^upgrade-audit-serial]: registry/ouro/lib/ouro/testing/axe.test.ts verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > holds the next audit until a preceding screenshot has finished) verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > runs the next audit when the preceding audit throws)
[^upgrade-axe-core]: scripts/registry.test.mjs verify:testExists(scripts/registry.test.mjs::npm dependencies are pinned to the ranges this repository tests)
[^upgrade-toast-announcer]: registry/ouro/components/ouro/toast/toaster.test.tsx verify:testExists(registry/ouro/components/ouro/toast/toaster.test.tsx::Toaster > renders an empty Notifications landmark in a portal, which holds its own live regions)
[^upgrade-audit-leaves]: registry/ouro/lib/ouro/testing/axe.test.ts verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > fails, naming what changed, when its Tab walk closes a popup that focus leaving closes, which it cannot open again)
[^upgrade-text-checks]: registry/ouro/check/text-check.ts verify:fileLine(registry/ouro/check/run.ts, /^  "odd-timestamp": "odd timestamp",$/) verify:testExists(test/check-text-in-page.test.ts::findTextIssues: leaked-value > finds each kind of value the program meant for itself, quoting what it shows)
[^upgrade-blurry]: test:scripts/check/check-pages.test.mts::Ouro check > never waives a blurry picture, and lists each one, with the file it needs, in the images report; test:scripts/images/images.test.mts::Ouro images' refusal of pictures too small to draw sharp > writes nothing for a refused picture, and the rest as before verify:testExists(scripts/check/check-pages.test.mts::Ouro check > never waives a blurry picture, and lists each one, with the file it needs, in the images report) verify:testExists(scripts/images/images.test.mts::Ouro images' refusal of pictures too small to draw sharp > writes nothing for a refused picture, and the rest as before)
[^upgrade-design-checks]: registry/ouro/check/run.ts verify:fileLine(registry/ouro/check/run.ts, /^  "giant-picture": "giant picture",$/) verify:testExists(scripts/check/check-rules.test.mts::Ouro check's design rules > fails each seed case where a person saw it, with numbers that say why)
[^upgrade-radius-scale]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.85; https://github.com/ourostack/ouro-ui/releases/tag/v1.3.111 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.85) verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.111)
[^upgrade-nested-corners]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a control and a frame by their own radii less the inset, down to zero, as squircles verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a control and a frame by their own radii less the inset, down to zero, as squircles)
[^upgrade-current-utility]: scripts/current/pins.mjs; scripts/current/stylesheet.mjs verify:testExists(scripts/current/current.test.mjs::a utility the app has from the previous tag gains a line the new tag adds to it, once, and keeps its own lines)
[^upgrade-radius-math]: test:test/check-token-in-page.test.ts::findOffThemeIssues: off-theme > finds fixed lengths mixed into radius formulas, even through aliases, without judging token fallbacks verify:testExists(test/check-token-in-page.test.ts::findOffThemeIssues: off-theme > finds fixed lengths mixed into radius formulas, even through aliases, without judging token fallbacks)
[^upgrade-surface]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.88 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.88)
[^upgrade-shimmer]: registry/ouro/theme/ouro-base.css verify:fileLine(registry/ouro/theme/ouro-base.css, /@keyframes ouro-skeleton-breathe/) verify:testExists(registry/ouro/components/ouro/skeleton/skeleton.test.tsx::Skeleton > holds still for a second, then breathes by opacity only, and holds still with reduced motion)
[^upgrade-avatar-colors]: registry/ouro/theme/ouro-base.css verify:fileLine(registry/ouro/theme/ouro-base.css, /--avatar-8:/) verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar colors > picks the same hue for the same name, and spreads names across the hues)
[^upgrade-avatar-dot]: registry/ouro/components/ouro/avatar/avatar.test.tsx verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar shapes and icons > clips a square's picture to its corners)
[^upgrade-avatar-drawn]: registry/ouro/components/ouro/avatar/avatar.test.tsx verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar inside a link or button that has its own name > the same link around initials written as text fails the rule, so the check can fail) verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar > shows initials from the name, and the name to screen readers)
[^upgrade-toast-reachable]: registry/ouro/components/ouro/toast/toaster.test.tsx verify:testExists(registry/ouro/components/ouro/toast/toaster.test.tsx::toast() > keeps every toast, its action and its dismiss button reachable by a screen reader while the stack rests collapsed)
[^upgrade-v1.3.5]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.5 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.5)
[^upgrade-v1.3.6]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.6 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.6)
[^upgrade-v1.3.7]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.7 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.7)
[^upgrade-v1.3.10]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.10 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.10)
[^upgrade-v1.3.12]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.12 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.12)
[^upgrade-hero-dark]: registry/ouro/components/ouro/hero/hero.test-d.ts verify:testExists(registry/ouro/components/ouro/hero/hero.test.tsx::Hero > shows the dark picture only while the page is in dark mode)
[^upgrade-hero-dark-check]: test/check-theme-in-page.test.ts verify:testExists(test/check-theme-in-page.test.ts::findThemeIssues: hero-dark-art > finds a hero whose picture has no night art, in light mode too, named by its words)
[^upgrade-v1.3.13]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.13 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.13)
[^upgrade-v1.3.15]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.15 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.15)
[^upgrade-v1.3.17]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.17 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.17)
[^upgrade-flows-ax]: registry/ouro/ax/flows.test.mts verify:testExists(registry/ouro/ax/flows.test.mts::the command's --help is the Ouro AX kit's, and an unknown flag is one line that names the fix, exit 2) verify:testExists(registry/ouro/ax/flows.test.mts::--json prints the outcome alone on stdout, and each flow's line on stderr) verify:testExists(registry/ouro/ax/flows.test.mts::the command runs a suite module: exit 0, 1 on an unknown failure or a known that passes, 2 on usage)
[^upgrade-xray-ax]: registry/ouro/ax/xray.ts verify:fileLine(registry/ouro/ax/xray.ts, /return runCli\(tool, argv, io\);/) verify:testExists(registry/ouro/ax/xray.test.mts::the kit answers help, an unknown flag is one line with its fix, and repeat flags keep every value)
[^upgrade-xray-state-fields]: test:registry/ouro/ax/xray.test.mts::the X-ray reports a read that moves a list item as an unplanned write verify:testExists(registry/ouro/ax/xray.test.mts::the X-ray reports a read that moves a list item as an unplanned write)
[^upgrade-images-ax]: https://github.com/ourostack/ouro-ui/blob/51df0c45569fa44d95c41ecea6122fb3ffd43b48/scripts/registry.mts#L437; verify:urlOk(https://github.com/ourostack/ouro-ui/blob/51df0c45569fa44d95c41ecea6122fb3ffd43b48/scripts/registry.mts#L437) verify:testExists(scripts/images/images.test.mts::Ouro images' command > refuses what it cannot run with one line that names the fix, and exits 2)
[^upgrade-check-ax]: https://github.com/ourostack/ouro-ui/blob/5a09987c3646c43ecee291b3c285752fea737377/scripts/registry.mts#L439; verify:urlOk(https://github.com/ourostack/ouro-ui/blob/5a09987c3646c43ecee291b3c285752fea737377/scripts/registry.mts#L439) verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > reads every option, and refuses what it cannot run) verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > prints the kit's help for --help, and refuses an unknown flag in one line that names its fix, with exit 2) verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > refuses a target that is no folder or URL in one line that names the fix, and a mistyped merge names merge) verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > --json prints the outcome alone and exits 3 on gated findings, with the progress lines on stderr)
[^upgrade-clipped-text]: registry/ouro/check/size-check.ts verify:testExists(test/check-in-page.test.ts::findSizeIssues: clipped-text, cut by an ancestor's box > finds a title pushed partly out of the card that hides its overflow, named with how much shows)
[^upgrade-wrap-checks]: registry/ouro/check/wrap-check.ts verify:fileLine(registry/ouro/check/run.ts, /^import \{ findWrapIssues, readHeroArt, type HeroArt \} from "\.\/wrap-check\.ts";$/) verify:testExists(test/check-wrap-in-page.test.ts::findWrapIssues: tall-heading > finds an h1 at display size that runs five lines or more, and passes four lines, a small one and an h2)
[^upgrade-dialog-footer-field]: registry/ouro/components/ouro/dialog/dialog.test.tsx verify:testExists(registry/ouro/components/ouro/dialog/dialog.test.tsx::first focus with a field in the footer > puts first focus on a footer field, not on Close, when the body has no control)
[^upgrade-plain]: scripts/registry.test.mjs verify:testExists(scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them) verify:testExists(site/scripts/static-css.test.mjs::ouro-plain keeps every class of ouro-plain.css and its tokens, as plain CSS)
[^upgrade-radius-steps]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.244 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.244)
[^upgrade-squircles]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.506; registry/ouro/lib/ouro/squircle-corners.ts verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.506) verify:fileLine(registry/ouro/lib/ouro/squircle-corners.ts, /export \{ squircleCorners \};/)
[^upgrade-trigger-or-open]: scripts/agent-types.test.mjs verify:testExists(scripts/agent-types.test.mjs::tsc reports exactly the expected errors, naming the fix where the case says so)
[^upgrade-wide-type]: registry/ouro/theme/theme.test.tsx verify:testExists(registry/ouro/theme/theme.test.tsx::wide-screen type > grows the root a step at 2400px and another at 3200px, then stops at 20px, so a 4K screen at 1x reads at a laptop's size)
[^upgrade-giant-text]: scripts/check/check-rules.test.mts verify:testExists(scripts/check/check-rules.test.mts::Ouro check's design rules > giant-text: mendelow.me's root type, grown with the screen to 24px, fails on a 4K display and not on a laptop, and ouro-base's 125% step passes) verify:fileLine(registry/ouro/check/new-rules.json, /"rule": "giant-text"/)
[^upgrade-card-rules]: scripts/check/check.test.mts verify:testExists(scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups) verify:fileLine(registry/ouro/check/new-rules.json, /"rule": "reveal-reflow"/)
[^upgrade-unique-names]: https://github.com/ourostack/ouro-ui/issues/2757; scripts/registry.test.mjs; scripts/kits/source-rules.test.mjs; registry/ouro/ax/ax-moved.d.ts verify:urlOk(https://github.com/ourostack/ouro-ui/issues/2757) verify:testExists(scripts/registry.test.mjs::no two files an item ships share a base name, so shadcn resolves each import to its own file) verify:testExists(scripts/kits/source-rules.test.mjs::main > stops on an app file that imports a moved Ouro AX file before the baseline is read, naming the file and the fix) verify:fileLine(registry/ouro/ax/ax-moved.d.ts, /Moved: import from #ouro-ax\/ax-command\.ts/)
[^upgrade-modal-popover]: test:registry/ouro/components/ouro/popover/popover.test.tsx::Popover modal > takes the page behind out of the accessibility tree while open, so a role query finds only the popover, and gives it back on close verify:testExists(registry/ouro/components/ouro/popover/popover.test.tsx::Popover modal > takes the page behind out of the accessibility tree while open, so a role query finds only the popover, and gives it back on close) verify:testExists(registry/ouro/components/ouro/popover/popover.test.tsx::Popover modal > leaves the page behind in the accessibility tree with modal={false})
[^upgrade-family-bar-slim]: test:registry/ouro/components/ouro/family-bar/family-bar.test.tsx::FamilyBar > shows a small heading before the links, which names the nav for screen readers and is not read again verify:testExists(registry/ouro/components/ouro/family-bar/family-bar.test.tsx::FamilyBar > shows a small heading before the links, which names the nav for screen readers and is not read again) verify:testExists(registry/ouro/components/ouro/family-bar/family-bar.test.tsx::FamilyBar > is a slim strip with no surface or line of its own, 32px on a phone and 28px from 640px)
[^upgrade-family-bar-surface]: test:registry/ouro/components/ouro/family-bar/family-bar.test.tsx::FamilyBar > is a slim strip with no surface or line of its own, 32px on a phone and 28px from 640px verify:testExists(registry/ouro/components/ouro/family-bar/family-bar.test.tsx::FamilyBar > is a slim strip with no surface or line of its own, 32px on a phone and 28px from 640px)
[^upgrade-avatar-tokens]: test:registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar colors > takes each hue's mix from ouro-base in light and dark, and a .dark element's own mix for what is in it verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-avatar-tint-8: color-mix/) verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar colors > takes each hue's mix from ouro-base in light and dark, and a .dark element's own mix for what is in it)
[^upgrade-card-known]: scripts/current/current.test.mjs verify:testExists(scripts/current/current.test.mjs::an Ouro check rule an update brings in has the findings the pull request's checks reported recorded as known, the run after, and kept while the next checks run)
[^upgrade-first-run]: scripts/check/check.test.mts verify:testExists(scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups) verify:fileLine(registry/ouro/check/new-rules.json, /"rule": "signed-out-empty"/)
[^upgrade-text-area-py]: registry/ouro/components/ouro/text-field/text-area.test.tsx verify:testExists(registry/ouro/components/ouro/text-field/text-area.test.tsx::TextArea development messages > warns that a py class leaves autoGrow's bounds out of step, and not for the padding variable)
[^upgrade-card-click]: registry/ouro/components/ouro/card/card.test.tsx verify:testExists(registry/ouro/components/ouro/card/card.test.tsx::Card with href > opens its link from a click anywhere on it, though the app positions its body over the media, with the same button and keys)
[^upgrade-scripts-ouro]: scripts/registry.test.mjs verify:testExists(scripts/registry.test.mjs::Ouro check installs under scripts/ouro/check/, beside the Ouro AX items its imports name, as ouro-images does) verify:testExists(scripts/current/current.test.mjs::Ouro HX moves Ouro check and the X-ray to scripts/ouro where their items now install, deleting the old copies and fixing package.json)
[^upgrade-edge-check]: test/check-design-in-page.test.ts verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: cut-off-edge > finds a scroll list whose rows disappear into the same surface before the window edge) verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: pane-edge > finds adjoining large panes split by a line or by no surface step)
[^upgrade-sidebar-surface]: registry/ouro/components/ouro/sidebar/sidebar.test.tsx verify:testExists(registry/ouro/components/ouro/sidebar/sidebar.test.tsx::Sidebar > uses a surface step, not a line, beside the page and at its scrolling edges)
[^upgrade-scroller-surface]: registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx; registry/ouro/components/ouro/message/message-list.surface.test.tsx verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > paints its viewport with the muted surface, opaque, on the page (%s)) verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > follows the token an app sets on the surface behind it) verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > uses the nested dark theme's muted surface without overriding an app's surface token) verify:testExists(registry/ouro/components/ouro/message/message-list.surface.test.tsx::MessageList surface > paints its scroller with the muted surface, opaque, on the page (%s))
[^upgrade-thread-inset]: test:registry/ouro/components/ouro/thread-layout/thread-layout.test.tsx::ThreadLayout > keeps a surface step beside a plain or scrolling conversation (%s) verify:testExists(registry/ouro/components/ouro/thread-layout/thread-layout.test.tsx::ThreadLayout > keeps a surface step beside a plain or scrolling conversation (%s))
[^upgrade-surface-outlines]: registry/ouro/components/ouro/inspector/inspector.test.tsx; registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx verify:testExists(registry/ouro/components/ouro/inspector/inspector.test.tsx::Inspector geometry > keeps a focused control's ring clear of an enclosing outline and restores it on blur) verify:testExists(registry/ouro/components/ouro/lightbox/lightbox.mosaic.test.tsx::Lightbox mosaic > draws a focused tile's ring above the count scrim)
[^upgrade-resizable-return]: registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable slide > slides the others back in from where the hide left them, even before a frame has passed since it)
[^upgrade-composer-clearance]: registry/ouro/components/ouro/composer/composer.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer quote > keeps the author's text clear of the quoted line) verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded > keeps the send and expand focus rings clear in %s at %s spacing)
[^upgrade-surface-controls]: registry/ouro/components/ouro/family-bar/family-bar.test.tsx; registry/ouro/components/ouro/tabs/tabs.test.tsx; registry/ouro/components/ouro/toolbar/toolbar.test.tsx; registry/ouro/components/ouro/theme-picker/theme-picker.test.tsx; registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx; registry/ouro/components/ouro/resizable/resizable.test.tsx verify:testExists(registry/ouro/components/ouro/family-bar/family-bar.test.tsx::FamilyBar > keeps a focused link out of the fading edges in %s) verify:testExists(registry/ouro/components/ouro/tabs/tabs.test.tsx::Tabs > keeps the selection line clear of a focused tab in %s) verify:testExists(registry/ouro/components/ouro/toolbar/toolbar.test.tsx::Toolbar > keeps neighboring controls clear of focus rings with %s spacing) verify:testExists(registry/ouro/components/ouro/theme-picker/theme-picker.test.tsx::ThemePicker > keeps the chosen ring clear of adjacent focus rings in %s) verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker opening and closing > keeps the sheet's close control clear of the skin tone controls and their focus rings) verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable handle (window splitter) > keeps the grip clear of the focused %s handle's ring)
[^upgrade-surface-text]: registry/ouro/components/ouro/text/heading.test.tsx; registry/ouro/components/ouro/theme-picker/theme-picker.test.tsx verify:testExists(registry/ouro/components/ouro/text/heading.test.tsx::Heading > keeps a display heading's letter boxes inside its own box at %ipx) verify:testExists(registry/ouro/components/ouro/theme-picker/theme-picker.test.tsx::ThemePicker > keeps descenders inside the name's box without shifting its cap-height centre)
[^upgrade-time-grid-clearance]: registry/ouro/components/ouro/time-grid/time-grid.test.tsx verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keeps back-to-back events a spacing step apart) verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keeps both slot outlines clear of the now dot in %s) verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keeps the slots focus ring above the grid lines and events)
[^upgrade-time-grid-short]: test:registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keeps a short %s event inside its place when the spacing step is larger than its duration on screen verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keeps a short %s event inside its place when the spacing step is larger than its duration on screen)
[^upgrade-time-grid-chip]: test:registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > folding overlapping events a day has no room for > keeps the more chip clear of the day edge (%s) verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > folding overlapping events a day has no room for > keeps the more chip clear of the day edge (%s))
[^upgrade-time-grid-occupied]: test:registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keyboard slots > keeps an occupied keyboard slot's time and day visible without covering the event in %s verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > keyboard slots > keeps an occupied keyboard slot's time and day visible without covering the event in %s)
[^upgrade-item-clearance]: registry/ouro/components/ouro/item/item.test.tsx verify:testExists(registry/ouro/components/ouro/item/item.test.tsx::Item with href > keeps a plain linked row's text clear of its focus ring in %s)
[^upgrade-conversation-clearance]: registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx; registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx; registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > keeps a title's picture clear of the following line at the theme's spacing) verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.hover.test.tsx::ConversationList hover > keeps hovered %s clear of the selected row) verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > keeps the themed gap between scrolled windowed %s rows)
[^upgrade-sticky-contrast]: registry/ouro/lib/ouro/testing/axe.test.ts verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > measures a tall paragraph below a sticky header where its text can be read) verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > still fails a line drawn over a tall paragraph below a sticky header)
[^upgrade-message-clearance]: registry/ouro/components/ouro/message/message.test.tsx verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message chat > keeps adjacent rich blocks apart in a %s message) verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message actions > keeps neighboring actions clear of each focused ring in %s)
[^upgrade-one-piece-wash]: test/state-hovers.test.tsx verify:testExists(test/state-hovers.test.tsx::Button's hover exit > drops the wash and the ring together, leaving no outline behind a plain button's fill) verify:fileLine(registry/ouro/theme/ouro-base.css, /@utility bdt/)
[^upgrade-code-clearance]: registry/ouro/components/ouro/code-block/code-block.test.tsx verify:testExists(registry/ouro/components/ouro/code-block/code-block.test.tsx::CodeBlock > keeps a message's code clear of the floating copy button and its focus ring in %s)
[^upgrade-message-utilities]: registry/ouro/theme/ouro-base.css verify:fileLine(registry/ouro/theme/ouro-base.css, /@utility ouro-rich-gap/) verify:fileLine(registry/ouro/theme/ouro-base.css, /@utility ouro-code-gap/) verify:fileLine(registry/ouro/theme/ouro-base.css, /@utility ouro-code-text/)
[^upgrade-thread-focus-ring]: test:registry/ouro/components/ouro/thread-layout/thread-layout.test.tsx::ThreadLayout > keeps the conversation pane's focus ring above its content without taking its pointer verify:testExists(registry/ouro/components/ouro/thread-layout/thread-layout.test.tsx::ThreadLayout > keeps the conversation pane's focus ring above its content without taking its pointer)
[^upgrade-thread-clearance]: registry/ouro/components/ouro/message/thread-summary.test.tsx verify:testExists(registry/ouro/components/ouro/message/thread-summary.test.tsx::ThreadSummary > keeps the count's focus ring clear of the faces at both spacing densities and writing directions)
[^upgrade-attachment-clearance]: registry/ouro/components/ouro/message/attachment.test.tsx verify:testExists(registry/ouro/components/ouro/message/attachment.test.tsx::Attachment > keeps the hovered remove surface clear of the attachment's edge in %s)
[^upgrade-thread-rail-clearance]: registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx verify:testExists(registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx::ThreadRail > keeps the replies surface clear of a bordered composer)
[^upgrade-accordion-clearance]: test:registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > keeps open panel text clear of its trigger's focus ring verify:testExists(registry/ouro/components/ouro/accordion/accordion.test.tsx::Accordion > keeps open panel text clear of its trigger's focus ring)
[^upgrade-calendar-clearance]: test:registry/ouro/components/ouro/calendar/calendar.test.tsx::Calendar > keeps a focused or hovered day clear of its selected neighbor at %s spacing verify:testExists(registry/ouro/components/ouro/calendar/calendar.test.tsx::Calendar > keeps a focused or hovered day clear of its selected neighbor at %s spacing)
[^upgrade-rail-clearance]: registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx verify:testExists(registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx::NavigationRail > keeps hovered items clear of the rail's surface with hideLabels=%s) verify:testExists(registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx::NavigationRail counts > keeps item and More counts clear of their focus rings with hideLabels=%s)
[^upgrade-kbd-clearance]: test:registry/ouro/components/ouro/kbd/kbd.test.tsx::Kbd > keeps adjacent keys at least the theme's smallest spacing step apart verify:testExists(registry/ouro/components/ouro/kbd/kbd.test.tsx::Kbd > keeps adjacent keys at least the theme's smallest spacing step apart)
[^upgrade-tooltip-clearance]: test:registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > leaves a shortcut clear of the tooltip's top and bottom edges; test:registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > leaves a shortcut clear of the tooltip's sides as it opens verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > leaves a shortcut clear of the tooltip's top and bottom edges) verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > leaves a shortcut clear of the tooltip's sides as it opens)
[^upgrade-nested-scroll-surface]: registry/ouro/components/ouro/toggle/toggle-group.overflow.test.tsx; registry/ouro/components/ouro/message/message.test.tsx verify:testExists(registry/ouro/components/ouro/toggle/toggle-group.overflow.test.tsx::ToggleGroup overflow scroll > distinguishes a clipped row from the page surface in %s) verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message chat > keeps a wide table's scrolling surface distinct from its bubble in %s)
[^upgrade-thread-surface]: registry/ouro/components/ouro/thread-layout/thread-layout.test.tsx verify:testExists(registry/ouro/components/ouro/thread-layout/thread-layout.test.tsx::ThreadLayout > separates the rail with a surface step instead of a line at both widths)
[^upgrade-emoji-surface]: registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx verify:testExists(registry/ouro/components/ouro/emoji-picker/emoji-picker.test.tsx::EmojiPicker surfaces > keeps the emoji grid on the picker surface in %s)
[^upgrade-scroller-ink]: test/stock-theme.test.tsx; registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx verify:testExists(test/stock-theme.test.tsx::keeps a selected reaction and soft badge readable on tinted scrollers with a warm primary) verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.surface.test.tsx::ScrollArea surface > keeps a plain primary action readable on its surface without changing the page action)
[^upgrade-inset-frame]: test/check-design-in-page.test.ts verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: nested-frame > finds a lighter framed card inside a clipping frame even when it is inset well beyond the hug gap)
[^upgrade-alert-surface]: test:registry/ouro/components/ouro/alert/alert.test.tsx::Alert > uses a surface instead of a border, and keeps an edge in forced colours verify:testExists(registry/ouro/components/ouro/alert/alert.test.tsx::Alert > uses a surface instead of a border, and keeps an edge in forced colours)
[^upgrade-tool-call-surface]: test:registry/ouro/components/ouro/tool-call/tool-call.test.tsx::ToolCall > shows output on a surface without a second border, keeping its edge in forced colours verify:testExists(registry/ouro/components/ouro/tool-call/tool-call.test.tsx::ToolCall > shows output on a surface without a second border, keeping its edge in forced colours)
[^upgrade-composer-shipping]: registry/ouro/components/ouro/composer/composer.shipping.test.tsx; registry/ouro/components/ouro/composer/composer.rich-recovery.test.tsx verify:testExists(registry/ouro/components/ouro/composer/composer.shipping.test.tsx::Composer shipping writing modes > gives a line-broken %s draft its own row without replacing the caret) verify:testExists(registry/ouro/components/ouro/composer/composer.rich-recovery.test.tsx::keeps rich Markdown insertion neighbours, text offsets, focus and one-step undo) verify:testExists(registry/ouro/components/ouro/composer/composer.rich-recovery.test.tsx::applies and removes rich lists through the formatting API) verify:testExists(registry/ouro/components/ouro/composer/composer.rich-recovery.test.tsx::anchors link entry to the selected rich text and links that selection)
[^upgrade-text-flow]: test:registry/ouro/theme/theme.test.tsx::text wrapping > leaves text to flow: no text-wrap on Ouro's copy, headings or row titles, and an app's own still applies; test:scripts/check/check-command.test.mts::Ouro check's command > hold-words is retired: it exits 0, says so and changes nothing verify:testExists(registry/ouro/theme/theme.test.tsx::text wrapping > leaves text to flow: no text-wrap on Ouro's copy, headings or row titles, and an app's own still applies) verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > hold-words is retired: it exits 0, says so and changes nothing)
[^upgrade-part-names]: test:scripts/renamed-parts.test.mjs::renamed parts: each new name UPGRADING.md gives is in the component today, or a later entry says what became of it verify:testExists(scripts/renamed-parts.test.mjs::renamed parts: each new name UPGRADING.md gives is in the component today, or a later entry says what became of it)
<!-- upgrade:end -->

### Items

<!-- items:start -->
<!-- Generated by scripts/gen-docs.mts from the JSDoc in registry/. Do not edit; run `pnpm run docs`. -->

Components:
`a2ui-surface`,
`accordion`,
`agent-change`,
`agent-handoff`,
`agent-presence`,
`alert`,
`app-window`,
`aspect-ratio`,
`attachment`,
`attention-card`,
`auth-layout`,
`autocomplete`,
`avatar`,
`badge`,
`breadcrumb`,
`build-chip`,
`button`,
`button-group`,
`calendar`,
`card`,
`carousel`,
`celebrate`,
`chart`,
`chat-header`,
`checkbox`,
`checkbox-group`,
`checklist`,
`choice-card`,
`code-block`,
`collapsible`,
`color-field`,
`color-scheme-toggle`,
`combobox`,
`command`,
`composed-surface`,
`composer`,
`confirm-dialog`,
`context-meter`,
`conversation-find`,
`conversation-list`,
`copy-button`,
`cover`,
`date-picker`,
`description-list`,
`dialog`,
`edit-sheet`,
`emoji`,
`emoji-picker`,
`empty`,
`family-bar`,
`family-footer`,
`field`,
`fieldset`,
`file-field`,
`fluid-surface`,
`form`,
`freshness`,
`heading`,
`hero`,
`hover-card`,
`image-cropper`,
`image-field`,
`inspector`,
`install-prompt`,
`item`,
`item-group`,
`kbd`,
`level-meter`,
`lightbox`,
`link`,
`live-captions`,
`local-date`,
`markdown`,
`media-tile`,
`menu`,
`message`,
`message-list`,
`message-list-row`,
`model-picker`,
`moment`,
`native-select`,
`navbar`,
`navigation-menu`,
`navigation-rail`,
`number-field`,
`otp-field`,
`ouro-mcp-app`,
`ouro-screen`,
`page-header`,
`page-shell`,
`pagination`,
`pane-header`,
`permission-prompt`,
`plan-approval`,
`popover`,
`porthole`,
`preview-bar`,
`progress`,
`queue-dock`,
`radio-group`,
`reaction`,
`reaction-bar`,
`reaction-ring`,
`read-receipt`,
`relative-time`,
`reorderable`,
`resizable`,
`ring`,
`ring-card`,
`route-progress`,
`row`,
`scroll-area`,
`section-header`,
`segmented-control`,
`select`,
`separator`,
`share-button`,
`sheet`,
`show-more`,
`sidebar`,
`sidebar-layout`,
`skeleton`,
`skip-link`,
`slider`,
`snap-pip`,
`spinner`,
`stack`,
`stacked-layout`,
`subagent-thread`,
`swipe-actions`,
`switch`,
`sync-status`,
`tab-bar`,
`table`,
`tabs`,
`text`,
`text-area`,
`text-field`,
`theme-picker`,
`thinking-block`,
`thread-layout`,
`thread-rail`,
`thread-summary`,
`time-grid`,
`timer`,
`timer-tray`,
`toaster`,
`todo-list`,
`toggle`,
`toggle-group`,
`tool-call`,
`tool-call-group`,
`toolbar`,
`tooltip`,
`tree-row`,
`typing-indicator`,
`unread-dot`,
`update-surface`.

Each component has an optional `<name>-tests` item (`button-tests`) with its Vitest browser tests, type tests, stories and Playwright spec; it also installs the tests of everything the component installs. `ouro-tests` adds every component with all of its tests, and `ouro-testing` is the test kit the `-tests` items bring.

Once per app: `ouro-base`, the tokens every component needs in your stylesheet. Optional: `ouro-theme`, the Ouro look, and `ouro-plain`, classes for markup that is not an Ouro component.

Ouro AX, for the interfaces agents use ([Ouro AX](#ouro-ax)): the example tool `ax-example`, `ouro-ax-tests` with their `<name>-tests` items, and `ouro-ax`, which is:
`ax-claims`,
`ax-command`,
`ax-bundle`,
`ax-checks`,
`ax-cli`,
`ax-component`,
`ax-dev-commands`,
`ax-doctor`,
`ax-effects`,
`ax-exit-codes`,
`ax-feedback-command`,
`ax-flows`,
`ax-lint`,
`ax-mcp`,
`ax-outcome`,
`ax-output`,
`ax-precise-copy`,
`ax-probe`,
`ax-problem`,
`ax-redact`,
`ax-settings`,
`ax-surfaces`,
`ax-terminal`,
`ax-voice`,
`ax-wait`,
`ax-work-event`,
`ax-xray`.

Page patterns, whole pages an app installs into its own components folder and changes ([Page patterns](https://ui.ouroboros.bot/docs/patterns/)):
`dashboard-page`,
`list-detail-page`,
`settings-page`.

`ouro-index` comes with every component: `components/ouro/README.md`, which lists every part by the job it does, beside a short usage page for each part you add.

Guardrails, optional: `ouro-census`, which holds the pages and states your journeys list to a baseline of their visible controls, `ouro-source-rules`, which finds the controls your source still builds by hand, `ouro-check`, which finds what looks broken in your built pages, from a phone to a wide desktop, `ouro-images`, which writes your pictures at the widths a srcset needs, `ouro-feel-probe`, Ouro Feel's probe, which measures how a list feels under real input, and `ouro-feel-judge` and `ouro-feel-limits`, which hold those measures to Ouro Feel's limits ([Guardrails guide](https://ui.ouroboros.bot/docs/guardrails/)).

Helpers, one item per file in `lib/ouro`, each installed with the components that import it (you don't add them by name; `ouro-lib` is all of them, and a helper with tests has a `<name>-tests` item):
`lib-a2ui-core`,
`lib-action-reports`,
`lib-announce`,
`lib-appearance-hints`,
`lib-avatar-pictures`,
`lib-bounded-cache`,
`lib-celebration-cap`,
`lib-claims`,
`lib-class-name-check`,
`lib-cn`,
`lib-color-scheme`,
`lib-color-scheme-script`,
`lib-control-ref`,
`lib-copy-text`,
`lib-css-panel`,
`lib-current-path`,
`lib-dev`,
`lib-disabled-reason`,
`lib-early-input`,
`lib-env`,
`lib-exit-handoff`,
`lib-feedback`,
`lib-find-messages`,
`lib-find-text`,
`lib-first-character`,
`lib-floating`,
`lib-focus-before-commit`,
`lib-focus-handoff`,
`lib-fold-nav-placement`,
`lib-fold-posture`,
`lib-form-answer`,
`lib-fragment-focus-script`,
`lib-glide-timing`,
`lib-halve`,
`lib-hero-preload-script`,
`lib-input-center`,
`lib-insert-text`,
`lib-intl-cache`,
`lib-keep-clear`,
`lib-keep-focus-clear`,
`lib-key-shortcuts`,
`lib-last-input`,
`lib-lazy-import`,
`lib-list-button-press`,
`lib-live-facts`,
`lib-mcp-app`,
`lib-measure-interaction`,
`lib-merge-trigger-props`,
`lib-message-list-item`,
`lib-native-button`,
`lib-navigation-key`,
`lib-one-text`,
`lib-open-mode`,
`lib-ouro-build-source`,
`lib-ouro-build-source-info`,
`lib-ouro-build-source-node`,
`lib-ouro-provider`,
`lib-page-direction`,
`lib-page-scroll-hold`,
`lib-page-scroll-hold-impl`,
`lib-parse-markdown`,
`lib-people-cache`,
`lib-platform`,
`lib-portal-container`,
`lib-porthole-view`,
`lib-press-origin`,
`lib-refs`,
`lib-return-focus`,
`lib-router-link`,
`lib-roving-row`,
`lib-row-fade`,
`lib-row-hover`,
`lib-screen-place`,
`lib-scroll-header`,
`lib-scroll-thumb`,
`lib-server-element`,
`lib-share`,
`lib-show-more-fit`,
`lib-size-observer`,
`lib-spring`,
`lib-spring-easing`,
`lib-squircle-boot`,
`lib-squircle-corners`,
`lib-squircle-curve`,
`lib-squircle-size`,
`lib-status-row`,
`lib-stretched-link`,
`lib-text-fill`,
`lib-theme-color`,
`lib-theme-preset`,
`lib-theme-preset-script`,
`lib-toast`,
`lib-tones`,
`lib-tooltip-context`,
`lib-touch-target`,
`lib-turn`,
`lib-update-placement`,
`lib-use-backdrop-anchor`,
`lib-use-command-shortcut`,
`lib-use-counts`,
`lib-use-dev-messages`,
`lib-use-drag`,
`lib-use-field`,
`lib-use-find-highlights`,
`lib-use-fold-posture`,
`lib-use-install-prompt`,
`lib-use-keyboard-scrollable`,
`lib-use-loading-visible`,
`lib-use-media-query`,
`lib-use-mounted-open`,
`lib-use-optimistic-action`,
`lib-use-ouro`,
`lib-use-person`,
`lib-use-platform`,
`lib-use-prefetch-intent`,
`lib-use-reduced-motion`,
`lib-use-resize`,
`lib-use-resting-caret`,
`lib-use-screen-keyboard`,
`lib-use-sheet-presentation`,
`lib-use-timer`,
`lib-use-until-found`,
`lib-use-view-transition`,
`lib-visible-animation`.
No component imports `lib-claims`: add it by name to mark your own copy's claims with `claim()`.
<!-- items:end -->

## For agents

Before you call a screen done, run `node scripts/ouro/check/check.ts <built folder>` and fix what it reports ([the screen check](https://ui.ouroboros.bot/docs/guardrails/#the-screen-check)).

Each component has a page in `docs/` with its purpose, an example, every prop, its modes and what to use instead.[^docs-pages] The same text is in the JSDoc, so your editor shows it on hover.

- **Props first.** A component's props describe the whole thing. Parts (`dialog-parts`, `sheet-parts`) are an escape hatch, only for layouts the props cannot express.
- **What a component needs is required.** A Dialog or Sheet needs a `title`; hide it with `hideTitle`.
- **Appearance comes from named props**: `tone` (`primary`, `secondary`, `destructive`, `success`, `warning`, named after the theme variables they read, with shadcn's meaning), `variant` and `size`, in place of color names.
- **`className` is for layout only**: margins, width and grid placement. Components merge your `className` with `cn`, where a later class wins.[^cn-wins] Appearance classes (`bg-*`, `text-<color>`, `rounded-*`, `font-*`, `dark:*`…) warn in development with the prop to use instead.
- **The prop you guess is the prop that exists**, or the type error names the real one: `isLoading` says to use `loading`, and shadcn's `variant="destructive"` says to use `tone="destructive"`.
- **Modes follow the types.** `href` makes a Button a link; a Dialog takes either `trigger` or `open` with `onOpenChange`.
- **Dev messages teach**, in one format: `[ouro-ui] <Component>: <what's wrong>. Fix: <exact code>.` They are stripped from production builds.
- **axe flags Base UI's focus guards; exclude them.** A popup that holds focus, such as a Dialog or a Menu, has Base UI's focus guards: visually hidden spans that keep focus in the popup.[^axe-guards] Plain axe reports them as `aria-hidden-focus` in Chromium (as an undecided result, `incomplete`) and as `aria-command-name` in WebKit on Apple platforms, where they take `role="button"` for VoiceOver. That is expected: `new AxeBuilder({ page }).exclude("[data-base-ui-focus-guard]")`, or spread `axeExclude` from `lib/ouro/testing/axe.ts` (in `ouro-testing`).

### Agent plugin

[`plugins/ouro-check`](plugins/ouro-check) ships the `ouro-check` agent skill as a plugin. It teaches an agent to run Ouro check on a site, a built app or a page in a test, and to fix what its JSON findings report without looking at screenshots. Install it with Agency (`agency plugin install github:ourostack/ouro-ui:plugins/ouro-check@main --cache-policy auto --cache-ttl 0`) or point any plugin-aware host at that folder. The skill moved here from `ourostack/ouroboros-skills`; change it here, in the same pull request as the change to the check it describes.

## Components

<!-- catalog:start -->
<!-- Generated by scripts/gen-docs.mts from the JSDoc in registry/. Do not edit; run `pnpm run docs`. -->

### Actions

- **AgentHandoff** — What a person does once they have seen something built for agents: hand it to their coding agent, as one line to paste, with Copy beside it. [Docs](docs/AgentHandoff.md)
- **Button** — A button, or a link styled as one. [Docs](docs/Button.md)
- **ButtonGroup** — Related buttons joined into one control, such as Previous, a page number and Next, or a split button. [Docs](docs/ButtonGroup.md)
- **canShare** — Whether the browser has a share sheet for this data: most phones and Safari do, most desktop browsers do not. [Docs](docs/canShare.md)
- **colorSchemeScript** — The script that sets the page's color scheme before it paints, so a reload in dark mode never flashes light. [Docs](docs/colorSchemeScript.md)
- **ColorSchemeToggle** — The dark mode control: it switches the app between light, dark and the system's scheme, and keeps the choice. [Docs](docs/ColorSchemeToggle.md)
- **CopyButton** — A button that puts a piece of text on the clipboard: an API key, a link, a command. [Docs](docs/CopyButton.md)
- **copyText** — Puts text on the clipboard: through the Clipboard API, or a text selection where the page may not use it (plain http, an older browser). [Docs](docs/copyText.md)
- **Reaction** — An emoji button that reports whether it is the person's reaction. [Docs](docs/Reaction.md)
- **ReactionRing** — A button that opens reactions around decorative content, or in a scrolling panel when space is short. [Docs](docs/ReactionRing.md)
- **share** — Shares a link through the system's share sheet, or copies it where there is none, and says which happened. [Docs](docs/share.md)
- **ShareButton** — A button that shares a link: through the system's share sheet where there is one (phones, Safari), and by copying it where there is not, when it says "Link copied" for two seconds and screen readers hear it once. [Docs](docs/ShareButton.md)
- **ThemePicker** — The look chooser: each look's name in its own heading face and ink, on its own paper, ending in one flat square of its primary, so the name is the specimen. [Docs](docs/ThemePicker.md)
- **Toggle** — A button that stays pressed until it is pressed again, such as Bold in a text toolbar. [Docs](docs/Toggle.md)
- **ToggleGroup** — A row of related toggles that share one value, such as text alignment or bold, italic and underline in a toolbar. [Docs](docs/ToggleGroup.md)
- **Toolbar** — A row of controls for one surface, such as an editor's formatting: Button commands and Toggle states, in groups with separators. [Docs](docs/Toolbar.md)
- **useColorScheme** — The person's color scheme, the scheme the page shows, and the setter that changes both, for a control of your own. [Docs](docs/useColorScheme.md)

### Text

- **claim** — Marks a sentence of copy as a claim, with the primary source it comes from and a check that it still holds. [Docs](docs/claim.md)
- **Heading** — A section title, `<h1>` to `<h6>`, in the theme's foreground color. [Docs](docs/Heading.md)
- **Kbd** — A keyboard shortcut, in the reader's platform's notation: `keys={["mod", "k"]}` shows ⌘K on a Mac, iPhone or iPad and Ctrl+K elsewhere. [Docs](docs/Kbd.md)
- **Link** — A text link that navigates through your router. [Docs](docs/Link.md)
- **LocalDate** — A date (and time) in the reader's own time zone and language, in a `<time>` that carries the exact instant. [Docs](docs/LocalDate.md)
- **RelativeTime** — How long ago (or how soon) something happens, in the reader's language: "3 days ago", "yesterday", "in 5 minutes", "now", kept current while it shows. [Docs](docs/RelativeTime.md)
- **Text** — Body text in the theme's type scale and colors. [Docs](docs/Text.md)

### Forms

- **Autocomplete** — Suggestions at the text caret: typing a trigger character, such as `@` for people or `:` for emoji, in a `TextArea` or `TextField` opens a list beside the caret, filtered by what follows the character. [Docs](docs/Autocomplete.md)
- **Calendar** — A month grid to pick a day or a range of days, with the arrow keys or a press. [Docs](docs/Calendar.md)
- **Checkbox** — A labeled checkbox on the Field contract, with the label to its right: pass `label`, and `checked` with `onCheckedChange` (or `defaultChecked`). [Docs](docs/Checkbox.md)
- **CheckboxGroup** — A group of checkboxes under one legend, on the Field contract, for picking any number of choices: pass `legend`, and `options` (or `Checkbox` children). [Docs](docs/CheckboxGroup.md)
- **ChoiceCard** — A set of choices shown as cards, each with a picture, a label and a line of description, for picking exactly one: a cover photo, a plan, a layout. [Docs](docs/ChoiceCard.md)
- **ColorField** — A color on the Field contract: a swatch that opens the system color picker, next to the same color as hex text, kept in step both ways. [Docs](docs/ColorField.md)
- **Combobox** — A text input that filters a list of items as people type, on the Field contract: pass `label`, `items`, and `error` from your server action or client check. [Docs](docs/Combobox.md)
- **DatePicker** — A labeled date field. [Docs](docs/DatePicker.md)
- **Field** — A labeled form control: the label, an optional description, the control and its error, wired together with ids that match between the server and the browser. [Docs](docs/Field.md)
- **Fieldset** — A titled group of related fields, such as an address, rendered as a `<fieldset>` named by its legend. [Docs](docs/Fieldset.md)
- **FileField** — A labeled file input with a drop zone, on the Field contract. [Docs](docs/FileField.md)
- **Form** — A form that validates with the browser's own constraints (`required`, `type="email"`, `pattern`) and shows server errors on the matching fields. [Docs](docs/Form.md)
- **ImageCropper** — A dialog for cropping a photo to a shape before it is used: drag the photo (or move it the way the arrow keys point) to choose what shows in the frame, zoom with the slider (or Plus and Minus), and Save hands the cropped image to `onCrop` as a `File`, ready for a form or an upload. [Docs](docs/ImageCropper.md)
- **ImageField** — A field for one photo, shown large: the photo already saved (`src`) or the one just chosen, with Choose photo (Change photo once one shows) and Remove. [Docs](docs/ImageField.md)
- **NativeSelect** — A labeled native `<select>` on the Field contract: pass `label`, `options` (or `<option>` children) and `error`. [Docs](docs/NativeSelect.md)
- **NumberField** — A labeled number input on the Field contract: pass `label`, and `error` from your server action or client check. [Docs](docs/NumberField.md)
- **OtpField** — A one-time code entry on the Field contract: one slot per character, with focus that moves as the person types, paste or autofill from any slot, and `autoComplete="one-time-code"` for text-message codes. [Docs](docs/OtpField.md)
- **Radio** — One choice in a `RadioGroup`, with its label to its right. [Docs](docs/Radio.md)
- **RadioGroup** — A group of radios under one legend, on the Field contract, for picking exactly one choice: pass `legend`, and `options` (or `Radio` children). [Docs](docs/RadioGroup.md)
- **Ring** — A ring for choosing one of a few ordered options. [Docs](docs/Ring.md)
- **Select** — A labeled list of choices on the Field contract: pass `label`, `options` (or `SelectItem` children) and `error` from your server action or client check. [Docs](docs/Select.md)
- **Slider** — A labeled slider on the Field contract: pass `label`, and a `defaultValue` (or `value` with `onValueChange`). [Docs](docs/Slider.md)
- **Switch** — A labeled on/off switch on the Field contract, with the label to its right: pass `label`, and `checked` with `onCheckedChange` (or `defaultChecked`). [Docs](docs/Switch.md)
- **TextArea** — A labeled multi-line text field on the Field contract, a native `<textarea>`: pass `label`, and `error` from your server action or client check. [Docs](docs/TextArea.md)
- **TextField** — A labeled one-line text input on the Field contract: pass `label`, and `error` from your server action or client check. [Docs](docs/TextField.md)

### Overlays

- **ConfirmDialog** — Asks the user to confirm an action, with Cancel focused first. [Docs](docs/ConfirmDialog.md)
- **Dialog** — A dialog that presents itself for the screen: a centered dialog on wider screens and a bottom sheet you can drag away on phones (below 640px). [Docs](docs/Dialog.md)
- **EditSheet** — Edits something in a form inside a dialog: the whole interaction, done right. [Docs](docs/EditSheet.md)
- **HoverCard** — A preview of where a link goes, shown when a mouse rests on the link or the keyboard focuses it: a cook's profile, a recipe's summary. [Docs](docs/HoverCard.md)
- **Popover** — A small panel beside its trigger, for a short form or a few choices: a share link, filters, a quick edit. [Docs](docs/Popover.md)
- **Sheet** — A panel that slides in from an edge and is dragged back to dismiss: the mobile form of a dialog. [Docs](docs/Sheet.md)
- **Tooltip** — A short label that appears beside its trigger on hover and keyboard focus, for an icon button's purpose or a control's shortcut. [Docs](docs/Tooltip.md)

### Menus

- **Command** — A command palette: a searchable list of every action in the app, in a dialog. [Docs](docs/Command.md)
- **Menu** — A list of actions that opens from a button, from a right-click or long press, or from a menubar, with one API for all three. [Docs](docs/Menu.md)
- **MenuBar** — A row of menus, as at the top of a desktop app: File, Edit, View. [Docs](docs/MenuBar.md)
- **MenuCheckboxItem** — An on/off setting in a `Menu`, with a check mark when it is on. [Docs](docs/MenuCheckboxItem.md)
- **MenuGroup** — Items under a label in a `Menu`, such as "Recipe" and "Account" sections. [Docs](docs/MenuGroup.md)
- **MenuItem** — One action in a `Menu`: `onClick` runs it, `href` makes it a link, `shortcut` shows its keys and `tone="destructive"` marks an action that cannot be undone. [Docs](docs/MenuItem.md)
- **MenuRadioGroup** — One choice of several in a `Menu`, such as a sort order: its `MenuRadioItem`s show a mark on the chosen one, and choosing keeps the menu open. [Docs](docs/MenuRadioGroup.md)
- **MenuRadioItem** — One choice in a `MenuRadioGroup`, marked when it is the group's value. [Docs](docs/MenuRadioItem.md)
- **MenuSeparator** — A line between items in a `Menu`, to set apart a group of actions such as the destructive ones at the end. [Docs](docs/MenuSeparator.md)
- **MenuSub** — A nested menu in a `Menu`: an item that opens more items beside it, on hover, click or the arrow key. [Docs](docs/MenuSub.md)

### Feedback

- **AgentChange** — The line above a pane's settings that says what the agent changed and who changed it, with Dismiss, and Undo when you pass `onUndo`. [Docs](docs/AgentChange.md)
- **AgentChangeTarget** — One setting an agent can change, inside an `AgentChange`. [Docs](docs/AgentChangeTarget.md)
- **AgentPresence** — The person's always-visible sign of which of their agents are listening to something on their behalf, such as a meeting, with Stop one click away. [Docs](docs/AgentPresence.md)
- **announceUpdated** — Confirms an app update after restart with a small, self-dismissing toast. [Docs](docs/announceUpdated.md)
- **BuildChip** — A compact, neutral chip for the title bar, like Xcode's scheme and activity area: it names the build the window runs ("Official 1.2.3", or a branch name with "+ edits" for local changes not yet in any build), and opens a picker of the official build plus the builds serving now so a person can switch to the official build from the trigger. [Docs](docs/BuildChip.md)
- **buzz** — Vibrates the device in a short alert pattern, where it can (most Android phones; not iOS or desktops). [Docs](docs/buzz.md)
- **Celebrate** — A small moment of celebration for something the person finished: confetti bursts from a badge with the message ("List cleared") and screen readers hear the message once. [Docs](docs/Celebrate.md)
- **chime** — Plays a short alert, three soft tones, for something that just finished: a timer at zero. [Docs](docs/chime.md)
- **createChimeContext** — Makes an audio context for `chime`, or returns `null` where the browser has no Web Audio. [Docs](docs/createChimeContext.md)
- **formatDuration** — Seconds as a clock reads them: `9:05`, or `1:02:03` from an hour up. [Docs](docs/formatDuration.md)
- **formatPortholeAge** — An age in ms as short English words, rounded down so it never claims more recent than it is: `"less than a minute"`, `"4 min"`, `"3 hr"`, `"1 day"`, `"2 days"`. [Docs](docs/formatPortholeAge.md)
- **Freshness** — How old the data on screen is, and whether the app's cache is fetching it again: "Updated 3 minutes ago", with a small icon that turns while it refreshes. [Docs](docs/Freshness.md)
- **InstallPrompt** — A quiet offer to install the web app, shown only where the browser can install it (Chromium on Android and desktops), never while it already runs installed, and not again for two weeks after Not now. [Docs](docs/InstallPrompt.md)
- **LevelMeter** — A small live input level: a row of bars that light from the start edge as a microphone picks up sound, so the person can tell it hears them before anyone else does (before joining a call, in a device menu, in a "test your microphone" row). [Docs](docs/LevelMeter.md)
- **Moment** — A moment in an app's life, shown in the space it is given: nothing here yet, on its way, something failed, a first run, or something finished. [Docs](docs/Moment.md)
- **MomentProvider** — Sets `quiet` for every `Moment` inside it, so an app can make its moments compact everywhere, for a dense layout or for people who asked for less. [Docs](docs/MomentProvider.md)
- **Porthole** — The status spot: a small round window with one line about how current the app's data is, which opens into the facts behind it. [Docs](docs/Porthole.md)
- **portholeStatus** — The agent read of a view: the stable, versioned JSON an agent reads through the status spot's `status` read and a CLI status command prints, so a person, the window and an agent see one truth. [Docs](docs/portholeStatus.md)
- **portholeView** — Decides what the status spot shows, as a pure function of the service's snapshot, its last heartbeat and this clock, so a window, a CLI and a test reach the same answer. [Docs](docs/portholeView.md)
- **PreviewBar** — A bar for trying a change before keeping it: the app shows a proposal live (a theme, a layout, an edit), and the bar says what it is and offers Keep, Throw away and Compare with the original. [Docs](docs/PreviewBar.md)
- **Progress** — A bar that shows how far along a task is, or that it is under way when you can't tell. [Docs](docs/Progress.md)
- **resetTimer** — Cancels or dismisses a timer by its timerId, including when its screen is not mounted. [Docs](docs/resetTimer.md)
- **restoreTimer** — Imports a saved countdown, leaving an existing native timer intact. [Docs](docs/restoreTimer.md)
- **RouteProgress** — The thin bar across the top of the screen while the app loads the next page or submits a form, so a click that waits on the server never feels frozen: one global affordance instead of a pending state on every action. [Docs](docs/RouteProgress.md)
- **Spinner** — A small spinning ring that says an action is under way, inline: in a field's adornment, a toast's or a menu entry's icon, or beside the words that say what is happening. [Docs](docs/Spinner.md)
- **SyncStatus** — One line that says where the person's changes are: Saved, Saving…, Offline (kept on this device) or Not saved (the server refused the changes), each with its icon, and Retry while there is a problem. [Docs](docs/SyncStatus.md)
- **Timer** — A countdown timer with its own controls: the time left in large numbers, Start, then Pause and Cancel, Resume when paused, and at zero "Time's up" with Dismiss and Restart. [Docs](docs/Timer.md)
- **TimerTray** — The timers that are running, paused or finished, in one strip, so a person who leaves a timer's screen can still see it count down, hear it at zero, and stop it. [Docs](docs/TimerTray.md)
- **toast** — Shows a toast: a short message that appears at the bottom of the screen, is read to screen readers once, and dismisses itself. [Docs](docs/toast.md)
- **Toaster** — Shows the toasts you send with `toast("Saved")` from `@/lib/ouro/toast`: render it once, at the root of your app, inside `OuroProvider` if you use one, or alone. [Docs](docs/Toaster.md)
- **UpdateChit** — A compact pill for a header or toolbar that says an update is ready, and opens the `UpdateSurface` where the person acts. [Docs](docs/UpdateChit.md)
- **UpdateSurface** — Shows where an app's update is, and what the person can do about it. [Docs](docs/UpdateSurface.md)
- **useInstallPrompt** — Whether the browser offers to install this web app, and the means to offer it at a good moment rather than when the browser chooses: `install()` opens the browser's own install dialog, `dismiss()` puts the offer away for two weeks. [Docs](docs/useInstallPrompt.md)
- **useLoadingVisible** — Whether a loading placeholder should show: not until the load has run for `delay`, and, once shown, for at least `minVisible`. [Docs](docs/useLoadingVisible.md)
- **useOptimisticAction** — Shows a change the moment it is made, undoes it and says why if the server refuses it, and tells the page what is still pending. [Docs](docs/useOptimisticAction.md)
- **useTimer** — A countdown timer that keeps time by the clock, not by ticks, so it stays right in a background tab, across a reload (with `timerId`) and when the screen sleeps. [Docs](docs/useTimer.md)

### Display

- **A2UISurface** — An A2UI renderer for React: it shows the card an agent sends as A2UI messages, drawn with Ouro HX and pressed with your app's own actions. [Docs](docs/A2UISurface.md)
- **Alert** — An inline message in the page: something saved, something failed, something to know before going on. [Docs](docs/Alert.md)
- **AppWindow** — A live piece of interface framed as an application's window: a title bar with a label (such as the file the demo lives in) and actions at its end, the working content inside, and the Ouro HX components it is built from along its foot. [Docs](docs/AppWindow.md)
- **Avatar** — A person's picture, or their initials until it loads or when it fails, in a color picked from the name. [Docs](docs/Avatar.md)
- **AvatarGroup** — Avatars stacked with a slight overlap, such as the cooks on a recipe, with a "+N" count after `max`. [Docs](docs/AvatarGroup.md)
- **Badge** — A short label for a status, category or count: "Draft", "Vegan", "3". [Docs](docs/Badge.md)
- **Card** — A surface that groups one thing's content: a media slot across the top, a title with a description and an action, a body, and a footer. [Docs](docs/Card.md)
- **Carousel** — A row of slides the user swipes or steps through with Previous and Next buttons: recipe photos, a few featured cards. [Docs](docs/Carousel.md)
- **CodeBlock** — Code or a command on a muted surface in the theme's monospace font, with a caption and a button that copies it. [Docs](docs/CodeBlock.md)
- **ComposedSurface** — Draws Ouro's composed tree with Ouro HX, whatever format it came in: core's `ComposedNode`, from A2UI messages, an MCP tool result's `structuredContent.ouro`, or your own code. [Docs](docs/ComposedSurface.md)
- **Cover** — A thing's cover: its picture, or, without one, the first letter of its title in the theme's heading font on a solid tint of the muted color toward the primary. [Docs](docs/Cover.md)
- **DescriptionList** — One thing's details as pairs of a term and its value: a recipe's prep time and servings, an order's date and total, an account's email. [Docs](docs/DescriptionList.md)
- **Empty** — What a list, search or page shows when it has nothing in it: an icon, a title that says what is empty, a sentence on what to do, and the action that does it. [Docs](docs/Empty.md)
- **FluidSurface** — Runs an Ouro Fluid program, a surface's behaviour as data, and draws it with Ouro HX: its views, the state it keeps, and its own controls (the next step, a peek at another view and back, filtering, picking and drilling in) come from the program, which core checks against your catalog and lowers to the composed tree, so a new program or a patch to one takes effect at once, without a release. [Docs](docs/FluidSurface.md)
- **Lightbox** — Thumbnails that open a full-screen image viewer. [Docs](docs/Lightbox.md)
- **LiveCaptions** — A caption band for a live call or video: what people are saying, as they say it. [Docs](docs/LiveCaptions.md)
- **markPicturesReady** — Marks pictures the app has already loaded and decoded as ready, so an `Avatar` with the same `src` draws the picture on its first frame instead of its initials. [Docs](docs/markPicturesReady.md)
- **MediaTile** — A tile for one live picture in a call: a person's camera, their photo when the camera is off, or a shared screen. [Docs](docs/MediaTile.md)
- **OuroMcpApp** — An MCP Apps view for React: a host, such as Claude or ChatGPT, frames it, and it draws the card in your MCP server's latest tool result with Ouro HX. [Docs](docs/OuroMcpApp.md)
- **OuroScreen** — Preview: draws an app's own screen from core's validated screen tree. [Docs](docs/OuroScreen.md)
- **Separator** — A thin line in the theme's border color between groups of content, horizontal or vertical. [Docs](docs/Separator.md)
- **Skeleton** — A placeholder that breathes after a second in the shape and size of content that is still loading, so the content takes its place without moving anything. [Docs](docs/Skeleton.md)
- **UnreadDot** — The dot that marks something unread: a small round dot in the theme's primary color, with a spoken label. [Docs](docs/UnreadDot.md)

### Lists

- **Accordion** — A stack of titles that each open their own content, for FAQs and long settings pages. [Docs](docs/Accordion.md)
- **Checklist** — A list of things to tick off, such as a recipe's ingredients or a shopping list: each row a checkbox the whole row toggles, with an optional value and action. [Docs](docs/Checklist.md)
- **Collapsible** — One section that opens and closes under its title, such as nutrition facts under a recipe. [Docs](docs/Collapsible.md)
- **Item** — One row of a list: leading media, a title with a description, and trailing actions. [Docs](docs/Item.md)
- **ItemGroup** — A list of `Item` rows, with an optional label that names it, lines between the rows, and what to show when it is empty. [Docs](docs/ItemGroup.md)
- **Reorderable** — A list the user puts in order: recipe steps, a queue, favorites. [Docs](docs/Reorderable.md)
- **seedShowMoreHeightFit** — Records an answer a caller already measured for a height-folded ShowMore with this `measureKey`, `maxHeight` and `minHidden`, so a ShowMore that mounts with that key, or receives it, renders the answer in its first commit and leaves out its own first read. [Docs](docs/seedShowMoreHeightFit.md)
- **ShowMore** — "Show more" for a long list or a long text. [Docs](docs/ShowMore.md)
- **SwipeActions** — A list row with actions beside it that a horizontal swipe reveals: swipe toward the start for the `trailing` actions (Delete, Archive), toward the end for the `leading` ones (Pin). [Docs](docs/SwipeActions.md)
- **TreeRow** — One row of a tree, as in a sidebar of teams and their channels or of folders and their subfolders: a chevron gutter, an indent per level, a soft fill while selected, and a count or mark at the end. [Docs](docs/TreeRow.md)

### Layout

- **AspectRatio** — A frame that keeps an image, video or map at a fixed shape while its width follows the layout, so the page does not jump when the media loads. [Docs](docs/AspectRatio.md)
- **Hero** — The top of a page: a headline with an optional line above it (`eyebrow`) and a status beside that (`badge`), a trail above them (`breadcrumb`), a lede under the headline (`description`), the page's buttons (`actions`), more such as a byline (`children`), and a big picture, or something live in its place (`media`), below. [Docs](docs/Hero.md)
- **heroPreloadScript** — The inline script that preloads the hero's twin for the page's scheme, from the `<head>`, so the browser fetches that twin once. [Docs](docs/heroPreloadScript.md)
- **PageHeader** — The top of a page: its title with an optional line above it (`eyebrow`), a description under it, the page's actions beside it, and a trail and an image above. [Docs](docs/PageHeader.md)
- **PageSection** — One section of a page: generous space above and below, and a hairline on top that separates it from the one before. [Docs](docs/PageSection.md)
- **PageShell** — The page column of a site: centred content with a side gutter that grows with the screen and clears a phone's notch, and a wider column on big screens; a theme sets `--ouro-page-column` and `--ouro-page-gutter` to change them. [Docs](docs/PageShell.md)
- **PaneHeader** — The one header at the top of a pane (a chat, a folder's list, a calendar, a feed, a side pane): a title, the pane's own controls and its actions on one row, with the actions pinned to the end. [Docs](docs/PaneHeader.md)
- **Resizable** — Panels side by side (or stacked) with a draggable handle between each pair: a file list beside an editor, a preview above a console. [Docs](docs/Resizable.md)
- **ResizableHandle** — The draggable line between two panels in a `ResizablePanelGroup`, a focusable window splitter (`role="separator"`) for the panel before it. [Docs](docs/ResizableHandle.md)
- **ResizablePanel** — One resizable area of a `Resizable` (or `ResizablePanelGroup`), sized in percent of the group. [Docs](docs/ResizablePanel.md)
- **ResizablePanelGroup** — A group of panels with handles you place yourself, shadcn's shape: `ResizablePanel` and `ResizableHandle` elements as direct children. [Docs](docs/ResizablePanelGroup.md)
- **Row** — Lays its children out side by side with an even gap, centered up and down. [Docs](docs/Row.md)
- **ScrollArea** — A scrolling region with a thin scrollbar in the theme's color, inside a height you set. [Docs](docs/ScrollArea.md)
- **SectionHeader** — The head of a section inside a page: its title in the theme's heading font, a short count in small capitals at the end of the row (`meta`), an optional text action such as a link to the whole list, and a hairline under it. [Docs](docs/SectionHeader.md)
- **SnapPiP** — A floating picture inside a container, such as the person's own camera in a call, that they drag and throw into a corner, where it comes to rest, as a phone's picture in picture does. [Docs](docs/SnapPiP.md)
- **Stack** — Lays its children out top to bottom with an even gap. [Docs](docs/Stack.md)
- **ThreadLayout** — A conversation beside its thread. [Docs](docs/ThreadLayout.md)

### Navigation

- **AuthLayout** — The page for signing in, signing up or resetting a password: one `Card` in the middle of the screen, with your brand, the title as the page's `<h1>`, the form, and a line under the card. [Docs](docs/AuthLayout.md)
- **Breadcrumb** — The trail from the top of the site to the current page: a labelled `<nav>` with an ordered list of links, the last item marked `aria-current="page"`. [Docs](docs/Breadcrumb.md)
- **FamilyBar** — The slim strip above a site's own header that links every site of a family, the same links in the same order on each, after a small heading that says what it is ("Ouro family"). [Docs](docs/FamilyBar.md)
- **FamilyFooter** — The foot of a family's site: the `FamilyBar`'s links, in the same order, in a quiet row that wraps, with the site being shown marked the same way, and the site's own extras (`children`) after them. [Docs](docs/FamilyFooter.md)
- **Navbar** — The bar across the top of an app: your brand, the main links and a few controls, with the current page marked `aria-current="page"`, and the link of the section it is in `aria-current="true"`, both underlined in the primary colour, distinct from hover and press highlights. [Docs](docs/Navbar.md)
- **NavigationMenu** — A row of links where some open a panel of further links, each with a line of description: the navigation of a site with more pages than fit in a bar. [Docs](docs/NavigationMenu.md)
- **NavigationRail** — The vertical bar of the app's top-level pages on the start edge of a wide screen, as in a chat or mail app or an editor's activity bar: each item an icon over a short label, the current one with its `currentIcon`, a bar on the rail's edge and `aria-current="page"`. [Docs](docs/NavigationRail.md)
- **Pagination** — Page navigation for a long list: Previous, the page numbers with gaps, and Next, with the current page marked `aria-current="page"`. [Docs](docs/Pagination.md)
- **SegmentedControl** — An iOS-style segmented control: a row of equal segments (more rows when the labels need them) with a raised thumb that slides to the checked one, for switching how one view shows its content in place, such as list or grid. [Docs](docs/SegmentedControl.md)
- **Sidebar** — The column of links down the side of an app, in sections, with the current page marked `aria-current="page"` and a bar at the start edge, distinct from hover and press highlights. [Docs](docs/Sidebar.md)
- **SidebarLayout** — The shell of an app with a `Sidebar`: the sidebar beside the page from 640px up, in view while the page scrolls, and a sticky top bar with the sidebar's menu button below 640px. [Docs](docs/SidebarLayout.md)
- **SkipLink** — The "Skip to main content" link a keyboard or screen-reader user meets first on every page, so one Tab and Enter jump past the header and navigation. [Docs](docs/SkipLink.md)
- **StackedLayout** — The shell of an app with a `Navbar`: the bar across the top, in view while the page scrolls, an optional `toolbar` under it for the page's own tools, and the page below them in a centered column. [Docs](docs/StackedLayout.md)
- **TabBar** — The bar of tabs at the bottom of a phone screen: two to five of the app's top-level pages, each an icon over a short label, with the current page marked `aria-current="page"` and an accent wash. [Docs](docs/TabBar.md)
- **Tabs** — Tabs that switch between panels in place: an accessible tab list with roving focus, arrow-key navigation, a line that slides to the selected tab, and 44px tabs on touch screens. [Docs](docs/Tabs.md)
- **usePrefetchIntent** — Calls the app's `prefetch(key)` when a person shows intent to open something: a mouse or pen resting on it, keyboard focus, or a touch beginning. [Docs](docs/usePrefetchIntent.md)

### Data

- **Chart** — A chart drawn in the theme's colors, which people can use without seeing it: a figure named by its `title`, a summary for screen readers, and a table of every value (visible with `showTable`). [Docs](docs/Chart.md)
- **ChartContainer** — shadcn's name for `Chart`: the same component with the same props, so code ported from shadcn's chart docs finds it. [Docs](docs/ChartContainer.md)
- **ChartLegend** — The legend for a recharts chart inside `Chart`: each series' marker shape and label from the chart's `config`, under the plot. [Docs](docs/ChartLegend.md)
- **ChartTooltip** — The tooltip for a recharts chart inside `Chart`: the category, then each series' marker, label and value from the chart's `config`, in the theme's popover colors. [Docs](docs/ChartTooltip.md)
- **Table** — A data table: a caption, column headers, and rows, from `columns` and `rows` or from parts. [Docs](docs/Table.md)
- **TimeGrid** — A day, work week or week of hours, with events placed by their times: the calendar grid of a mail or meeting app. [Docs](docs/TimeGrid.md)

### Chat

- **Attachment** — A file attached to a chat message, or waiting to be sent with one: an icon for its kind, its name and size, or with `preview` the picture itself. [Docs](docs/Attachment.md)
- **AttentionCard** — Something that waits on the person: a mention, a question asked of them or a request still unanswered. [Docs](docs/AttentionCard.md)
- **ChatHeader** — The bar above an open chat: who it is with, and what you can do there. [Docs](docs/ChatHeader.md)
- **Composer** — A chat message box: text that grows from one line as the person writes, a send button, and room for the rest of a composer, in one frame with one focus outline. [Docs](docs/Composer.md)
- **ContextMeter** — How much of the model's context window an agent's conversation takes, in the actions row of a `Composer`: a small ring that fills as the conversation grows. [Docs](docs/ContextMeter.md)
- **ConversationFind** — The find bar for a conversation: a box with previous and next buttons, the match's place ("2 of 5") and a close button. [Docs](docs/ConversationFind.md)
- **ConversationList** — A list of conversations to choose from: each row shows the avatar, the title, when the latest message arrived and a line of it, and marks unread conversations with a bold title and a dot. [Docs](docs/ConversationList.md)
- **ConversationListSectionHeader** — A section header drawn as ConversationList's own, for a section whose content is not rows: it has the size, weight, indent and press of the headers inside the list, so the list's headers match. [Docs](docs/ConversationListSectionHeader.md)
- **createPeopleCache** — A cache of people's names, photos or profiles for an app's avatars and message names, read from your service in batches. [Docs](docs/createPeopleCache.md)
- **Emoji** — One emoji from an image catalogue, drawn as an `<img>` the size of the text around it, named by its `alt` (the emoji's name). [Docs](docs/Emoji.md)
- **EmojiPicker** — An emoji picker for reactions and for putting emoji into text. [Docs](docs/EmojiPicker.md)
- **EmojiText** — A message's text with its emoji drawn from an image catalogue: each token (`:party:`, an emoji's first shortcode or else its id, as `EmojiPicker` and `Autocomplete` put into a `Composer`) and each emoji's `text` the catalogue lists becomes the emoji's image, which screen readers hear by name. [Docs](docs/EmojiText.md)
- **Markdown** — An agent's reply, written in Markdown, drawn with Ouro's own parts: headings, paragraphs, lists, quotes, tables and rules, with bold, italic, strikethrough, inline code and links; fenced code is a CodeBlock with Copy. [Docs](docs/Markdown.md)
- **Message** — One message in a chat: who wrote it, their avatar and what they wrote, with any attachments under it. [Docs](docs/Message.md)
- **MessageList** — A conversation: `Message`s in a scrolling, labeled region that opens at the newest one. [Docs](docs/MessageList.md)
- **MessageListRow** — The headless building block behind `MessageList`'s "your own message components": one item marked `data-ouro-message-list-item` and carrying the list's own `tabindex`, `aria-posinset`, `aria-setsize` and the rest from its first render (via `useMessageListItem()`), so the list tracks its place and its growth the way it does its own `Message`, follows it live without a frame of visual lag, keeps the reader's place among them on a re-key, and announces it once, when `streaming` clears - the same contract `Message` has, without `Message`'s own bubble, avatar or action bar. [Docs](docs/MessageListRow.md)
- **ModelPicker** — The model an agent's reply will come from, in the actions row of a `Composer`: a soft filled button with the chosen model's name that opens the list of models, each with its name, an optional line on what it is good for, an optional badge (a cost multiplier such as `"0.33x"`, or `"Preview"`) and an optional `provider`, drawn as a small round mark with its first letter (or the app's own `mark`, which the button shows too), under optional headings. [Docs](docs/ModelPicker.md)
- **PermissionPrompt** — An agent asking the person's permission before it acts: what it wants to do, exactly what it would run, why, and how risky it is, with Allow once and Deny. [Docs](docs/PermissionPrompt.md)
- **PlanApproval** — An agent's plan, waiting for the person before the agent starts on it: Approve, or Request changes, which opens a field to say what should change. [Docs](docs/PlanApproval.md)
- **QueueDock** — The messages a person typed while their agent was busy, waiting above the Composer to go next, in order. [Docs](docs/QueueDock.md)
- **ReactionBar** — A message's reactions: each one's emoji and how many chose it, with the person's own pressed and tinted, and quick reactions to add with a single press. [Docs](docs/ReactionBar.md)
- **readFailure** — Whether a failed read's HTTP status is the service's (`"failed"`: no answer, signed out, throttled, timed out or failing, so every read waits) or this person's (`"missing"`: the service refused them alone, so they are kept as missing and no one waits). [Docs](docs/readFailure.md)
- **ReadReceipt** — Who has seen a message, as small faces under it: the first three readers, overlapping, then "+N" for the rest. [Docs](docs/ReadReceipt.md)
- **RingCard** — An incoming call, with the caller and the person's choice of audio, video or decline. [Docs](docs/RingCard.md)
- **SubagentThread** — A piece of work your agent handed to a helper agent, as a row in the conversation: who, what for, and where it stands, with what they are doing now while they run and what came of it once they finish, how many steps they took and for how long. [Docs](docs/SubagentThread.md)
- **ThinkingBlock** — An agent's reasoning before its reply: open while it streams in, then closed to one quiet line, "Thought for 12 seconds", that the person can open again. [Docs](docs/ThinkingBlock.md)
- **ThreadRail** — A thread beside its conversation: a labelled landmark with a header and a close button. [Docs](docs/ThreadRail.md)
- **ThreadSummary** — The line under a post that leads to its thread: who replied, "N replies" (a button that opens the thread) and when the last reply came. [Docs](docs/ThreadSummary.md)
- **TodoList** — An agent's plan, step by step: each step with whether it is to do, under way or done, under one line that counts them, "Plan · 2 of 5". [Docs](docs/TodoList.md)
- **ToolCall** — One call an agent made to a tool, as a row in its conversation: a status icon, what it did, a summary of the arguments and how long it took. [Docs](docs/ToolCall.md)
- **ToolCallGroup** — Several tool calls an agent made in a row, under one line: "Ran 3 tools", with how many failed. [Docs](docs/ToolCallGroup.md)
- **TypingIndicator** — The line under a chat that says who is writing: their faces, pulsing dots and "Ned Land is writing…". [Docs](docs/TypingIndicator.md)
- **usePerson** — One person from a cache made with `createPeopleCache`, for a component that shows them, such as an avatar or a message's author: their entry, read while the component shows it and again whenever it runs out. [Docs](docs/usePerson.md)
- **webStorage** — Storage for `createPeopleCache` in `localStorage`, or another `Storage`, under one key. [Docs](docs/webStorage.md)

### App setup

- **ColorSchemeProvider** — Keeps the page's color scheme: it applies the person's choice (`light`, `dark` or `system`) as the `.dark` class on `<html>`, which is how shadcn themes switch, syncs `<meta name="theme-color" data-ouro-theme-color>` to `--background`, keeps it in `localStorage`, and follows the system's setting live while the choice is `system`. [Docs](docs/ColorSchemeProvider.md)
- **createUseCounts** — Counts, from real use, the moments a person got stuck, so an agent has evidence from people's use. [Docs](docs/createUseCounts.md)
- **earlyInputScript** — Builds an inline script that keeps early input until its original control hydrates. [Docs](docs/earlyInputScript.md)
- **fragmentFocusScript** — The inline script that keeps a person's focus where it is on a page whose address names a place on it (`#reviews`). [Docs](docs/fragmentFocusScript.md)
- **Inspector** — X-ray for a page built with Ouro HX: outlines every Ouro component on the page with its name, linked to its docs, and lists them all for keyboard and screen reader users. [Docs](docs/Inspector.md)
- **measureInteraction** — Runs `fn` in an event handler and names the interaction it belongs to, so the reports `onInteraction` sends carry `name`. [Docs](docs/measureInteraction.md)
- **onActionReport** — Plugs in the one place your app sends its action reports, and returns a function that unplugs it. [Docs](docs/onActionReport.md)
- **onInteraction** — Sends the page's interactions to `sink`, measured from the input to the next paint, so an app can hold them to a budget. [Docs](docs/onInteraction.md)
- **OuroProvider** — Optional app-level provider that routes internal `href`s through your router's link and groups tooltips: once one `Tooltip` shows, its neighbours open instantly instead of each waiting its own delay. [Docs](docs/OuroProvider.md)
- **reportAction** — Runs an action and reports what it was, whether it worked and how long it took, to whatever `onActionReport` plugged in. [Docs](docs/reportAction.md)
- **settleHtml** — Settles a page's HTML against what is true now, as it is served or built, so nobody has to edit it when that changes. [Docs](docs/settleHtml.md)
- **since** — Whether to show a line that is only true from when something happens. [Docs](docs/since.md)
- **startActionReport** — Starts timing an action whose result arrives somewhere else in your code, and returns the function that finishes it. [Docs](docs/startActionReport.md)
- **until** — Whether to show a line that is only true until something happens. [Docs](docs/until.md)
- **useViewTransition** — Runs a navigation as a same-document view transition, for a router adapter to call. [Docs](docs/useViewTransition.md)

### Parts

- **Parts** — building blocks for Checklist, Dialog, Field, Popover, Select, Sheet, Table, Tabs and TimeGrid, only for layouts the props cannot express. [Docs](docs/parts.md)
<!-- catalog:end -->

## Theme

Ouro HX ships its stylesheets as registry items that write into your app's CSS:

- `ouro-base` (`registry/ouro/theme/ouro-base.css`) is required in every app: add it once, before your first component.[^ouro-base-required] No component installs it, so it is the only add that writes to your stylesheet.[^ouro-base-only] It adds what shadcn's themes lack: `--success`, `--warning` and their foregrounds, and `--destructive-foreground`, with defaults that pass 4.5:1 on shadcn's stock themes[^stock-contrast]; the motion tokens (`--ouro-spring-duration`, `--ouro-ease-spring`, retiring, `--ouro-ease-bounce`, `--ouro-duration-bounce` and the other `--ouro-*` values); the `press` transition; and the spinner keyframes.[^ouro-base-contents] For a theme that has neither, it also adds `--input`, the border color of every field, and `--radius` with its scale, at shadcn's stock values; a theme that has them keeps its own.[^field-tokens]
- `ouro-theme` (`registry/ouro/theme/ouro-theme.css`) is optional: the Ouro color look as a shadcn theme, light values on `:root` and dark values on `.dark`. An app that already has a shadcn theme keeps its own.

Dark mode follows the `.dark` class, as in shadcn. To change a color, set its variable in your theme.

To change any `--ouro-*` token (the spring and durations, `--ouro-press-scale`, the backdrop color and opacity, `--ouro-layer`), set it in a `:root` or `.dark` rule of your own after the Ouro tokens, outside any `@layer`, such as `:root { --ouro-press-scale: 0.98; }` at the end of your CSS file. A rule of your own survives adding `ouro-base` again, which rewrites the lines it wrote.

Sheets and dialogs stack at `--ouro-layer`, a z-index of 50 by default, the level of the Base UI dialog of shadcn@4.21.1.[^ouro-layer] If your app has fixed bars above z-50, raise it the same way, such as `:root { --ouro-layer: 60; }`; no class edit is needed. At an equal z-index the open sheet or dialog still wins, because its portal is the last child of `<body>`.

## Where things live

The site moved from ui.ouro.bot to ui.ouroboros.bot.[^host] Old addresses still land, forwarded to the same path on the new host, but new links use ui.ouroboros.bot. The repository, `@ouro` namespace and install addresses are unchanged.

- **[ourostack/ouro-ui-core](https://github.com/ourostack/ouro-ui-core):** the tokens, the decision records and the Ouro AX for Apple claims, with the design language, the Ouro AX standard and the site to follow.
- **[ourostack/ouro-ui-apple](https://github.com/ourostack/ouro-ui-apple):** the Swift package (`OuroHX`, `OuroAX`, `ouro-ax-xray`).
- **ourostack/ouro-ui (web, this repository):** React and the registry.
- **[`plugins/ouro-check`](plugins/ouro-check) (this repository):** the `ouro-check` agent skill, moved from `ourostack/ouroboros-skills`, which is being retired. Change it here, in the same pull request as the change to the check it describes.

The rules:

- A token change goes to web first, then to core, with a `webTag` bump in core's `parity.json`.
- New decision records go only in [ourostack/ouro-ui-core/docs/decisions/](https://github.com/ourostack/ouro-ui-core/tree/main/docs/decisions); this repository's [docs/decisions/](docs/decisions/) is frozen history.
- Look for prior art first (Meerkat mode), and give every decision record a "Prior art" section that marks each find adopt, borrow, watch or ignore.

## License

MIT

[^glance-what]: test/stories.test.tsx verify:testExists(test/stories.test.tsx::at $width px > %s > $id has no axe violations, closed and with each overlay open) verify:fileLine(package.json, /"@base-ui\/react"/) verify:fileLine(package.json, /"tailwindcss"/) verify:fileLine(docs/platforms/apple.md, /Swift/) verify:fileLine(docs/platforms/windows.md, /WinUI/) verify:fileLine(docs/platforms/android.md, /Compose/) verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > renders the agent's card with HX components, its data bound and its template repeated) verify:testExists(registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > draws a composed tree in structuredContent.ouro with ComposedSurface) verify:fileLine(scripts/install-test.sh, /shadcn@4\.21\.1/)
[^glance-licence]: LICENSE verify:fileLine(LICENSE, /^MIT License$/) verify:fileLine(LICENSE, /Copyright \(c\) 2026 Ari Mendelow/)
[^glance-windows]: docs/platforms/windows.md verify:fileLine(docs/platforms/windows.md, /The kit's WinUI 3 controls for core's components include/)
[^glance-android]: docs/platforms/android.md verify:fileLine(docs/platforms/android.md, /The kit's composables for core's components include/) verify:fileLine(docs/platforms/android.md, /checked on emulators in GitHub's CI, not on a real device/)
[^glance-axe]: test:test/stories.test.tsx::at $width px > %s > $id has no axe violations, closed and with each overlay open verify:testExists(test/stories.test.tsx::at $width px > %s > $id has no axe violations, closed and with each overlay open)
[^glance-sr]: docs/guides/screen-reader-lane.md verify:fileLine(docs/guides/screen-reader-lane.md, /VoiceOver on macOS and NVDA on Windows/) verify:fileLine(docs/guides/screen-reader-lane.md, /after every release's tag, on the tagged commit or a later one/) verify:testExists(scripts/workflows.test.mjs::the screen-reader lane runs after the tag, and a commit that breaks it twice is reverted through a pull request that merges on green)
[^glance-open]: https://github.com/ourostack/ouro-ui/issues/2315; https://github.com/ourostack/ouro-ui/issues/2294 verify:urlOk(https://github.com/ourostack/ouro-ui/issues/2315) verify:urlOk(https://github.com/ourostack/ouro-ui/issues/2294)
[^glance-floor]: https://github.com/ourostack/ouro-ui-core/blob/3410bcdc81d46ffb88a35d0b2d605bae3d68a575/docs/decisions/2026-11-19-evidence-from-people.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/3410bcdc81d46ffb88a35d0b2d605bae3d68a575/docs/decisions/2026-11-19-evidence-from-people.md)
[^tailwind-4]: test/install-fixture/package.json verify:fileLine(test/install-fixture/package.json, /"tailwindcss": "\^4\./) verify:ciJob(install)
[^runtime-deps]: package.json; registry.json verify:fileLine(test/install-fixture/package.json, /"react": "\^19\./) verify:fileLine(registry.json, /"@base-ui\/react@/) verify:testExists(scripts/registry.test.mjs::npm dependencies are pinned to the ranges this repository tests)
[^ouro-base-only]: scripts/registry.mts verify:testExists(scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them)
[^v0.8.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0) verify:fileLine(UPGRADING.md, /\*\*v0\.8\.0:\*\* no component installs `ouro-base`/)
[^v0.7.0]: https://github.com/ourostack/ouro-ui/releases/tag/v0.7.0 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v0.7.0)
[^provider-deps]: scripts/registry.mts verify:testExists(scripts/registry.test.mjs::a component that renders links brings OuroProvider, which only the app imports) verify:fileLine(scripts/registry.mts, /entry\.name === "lib-router-link" \|\| entry\.name === "tooltip"/)
[^release-pins]: scripts/registry.mts verify:testExists(scripts/registry.test.mjs::--release pins every same-repo dependency to the release tag and records the version)
[^main-no-registry]: .gitignore; scripts/release-commit.sh verify:testExists(scripts/registry.test.mjs::main commits no registry.json, and a release commit adds it, so only a release tag installs from GitHub)
[^namespace]: .github/workflows/pages.yml verify:testExists(scripts/workflows.test.mjs::Pages names GitHub's newest release before it builds, whatever main's package.json says)
[^tests-closure]: scripts/registry.mts verify:testExists(scripts/registry.test.mjs::a -tests item installs the tests of every item it installs: link-tests brings text-tests)
[^subsets]: scripts/subset-coverage.mjs verify:testExists(scripts/subset-coverage.test.mjs::CI checks the button, the dialog, the sheet and the forms set, each alone and together) verify:fileLine(.github/workflows/ci.yml, /node scripts\/subset-coverage\.mjs/)
[^ouro-tests]: scripts/registry.mts verify:testExists(scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command)
[^minimums]: scripts/registry.mts verify:fileLine(scripts/registry.mts, /vitest: "4\.1\.11"/) verify:fileLine(scripts/registry.mts, /playwright: "1\.58\.1"/) verify:fileLine(scripts/registry.mts, /storybook: "10\.2\.10"/) verify:fileLine(registry/ouro/lib/ouro/testing/axe-version.ts, /^const axeMinimum = "4\.13\.0";$/)
[^vitest-5]: package.json verify:fileLine(package.json, /"vitest": "5\./) verify:fileLine(.github/workflows/ci.yml, /pnpm test/)
[^testing-guide]: docs/guides/testing.md verify:fileLine(docs/guides/testing.md, /Vitest 4/)
[^docs-pages]: scripts/gen-docs.mts verify:testExists(scripts/gen-docs.test.mjs::a component doc has purpose, import, example, props, and use-instead guidance) verify:testExists(scripts/gen-docs.test.mjs::there is one doc per component, plus parts)
[^ouro-base-required]: registry/ouro/lib/ouro/dev.ts verify:testExists(scripts/readme-steps.test.mjs::every published first-install command through @ouro adds ouro-base, which no component brings) verify:fileLine(registry/ouro/lib/ouro/dev.ts, /ouro-layer/)
[^stock-contrast]: test/stock-theme.test.tsx; test/shadcn-stock.css verify:fileLine(test/stock-theme.test.tsx, /4\.5/) verify:ciJob(ci)
[^ouro-base-contents]: registry/ouro/theme/ouro-base.css verify:fileLine(registry/ouro/theme/ouro-base.css, /--success:/) verify:fileLine(registry/ouro/theme/ouro-base.css, /--destructive-foreground:/) verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-ease-spring:/) verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-ease-bounce:/) verify:fileLine(registry/ouro/theme/ouro-base.css, /@keyframes ouro-spin/)
[^field-tokens]: registry/ouro/theme/ouro-base.css verify:testExists(scripts/install-check.test.mjs::an install whose stylesheet lacks the field border color or the radius scale fails) verify:testExists(scripts/install-check.test.mjs::stripFieldTokens removes --input, --radius and their @theme mappings, and nothing else)
[^ouro-layer]: registry/ouro/theme/ouro-base.css; https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/apps/v4/registry/bases/base/ui/dialog.tsx#L33-L53; scripts/install-test.sh verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-layer: 50;/) verify:urlOk(https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/apps/v4/registry/bases/base/ui/dialog.tsx#L33-L53) verify:fileLine(scripts/install-test.sh, /grep -c 'z-50' src.components.ui.dialog.tsx/) verify:ciJob(ci.yml#install)
[^no-motion]: test:scripts/registry.test.mjs::npm dependencies are pinned to the ranges this repository tests verify:testExists(scripts/registry.test.mjs::npm dependencies are pinned to the ranges this repository tests)
[^reduced-motion]: test:scripts/motion-coverage.test.mjs::a motion state with no reduced-motion record for a part fails, even when that part's reduced list is empty; .github/workflows/ci.yml verify:testExists(scripts/motion-coverage.test.mjs::a motion state with no reduced-motion record for a part fails, even when that part's reduced list is empty) verify:ciJob(ci.yml#ci)
[^lands]: test:scripts/registry.test.mjs::helpers land in lib/ouro and the test kit in lib/ouro/testing and e2e/ouro; test:scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports verify:testExists(scripts/registry.test.mjs::helpers land in lib/ouro and the test kit in lib/ouro/testing and e2e/ouro) verify:testExists(scripts/registry.test.mjs::each lib helper is its own item, so an item installs only the helpers it imports)
[^theme-check]: test:registry/ouro/lib/ouro/dev.test.ts::checkTheme > names the command that adds ouro-base, once per page, when the token is unset verify:testExists(registry/ouro/lib/ouro/dev.test.ts::checkTheme > names the command that adds ouro-base, once per page, when the token is unset)
[^not-ui]: scripts/install-check.mjs; .github/workflows/ci.yml verify:fileLine(scripts/install-check.mjs, /an Ouro item landed in components\/ui/) verify:ciJob(ci.yml#install)
[^test-versions]: test:scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has verify:testExists(scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has)
[^cn-wins]: test:registry/ouro/lib/ouro/cn.test.ts::lets a later class win over an earlier one that sets the same property verify:testExists(registry/ouro/lib/ouro/cn.test.ts::lets a later class win over an earlier one that sets the same property)
[^axe-guards]: registry/ouro/components/ouro/menu/menu.test.tsx verify:testExists(registry/ouro/components/ouro/menu/menu.test.tsx::Menu focus guards > reports a context menu's focus guards to plain axe, and the gate passes with them left out) verify:testExists(registry/ouro/components/ouro/menu/menu.test.tsx::Menu focus guards > reports a trigger menu's focus guards to plain axe, and the gate passes with them left out) verify:testExists(test/axe-exclude.test.tsx::matches the open dialog's focus guards, and with them excluded the accessibility gate finds nothing)
[^host]: site/src/head.ts verify:fileLine(site/src/head.ts, /SITE = "https:\/\/ui\.ouroboros\.bot"/)
[^spoonjoy]: site/scripts/spoonjoy.mts verify:fileLine(site/src/pages/docs.tsx, /<InSpoonjoy name=\{item\.name\} \/>/) verify:testExists(site/scripts/spoonjoy.test.mjs::the committed Spoonjoy data names only registry components, Spoonjoy's own pages and its source on GitHub)
[^exit-codes]: test:scripts/check/check-command.test.mts::Ouro check's command > exits as every Ouro tool does: the Ouro AX kit's 0 ok, 1 error and 2 usage, then 3 for findings verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > exits as every Ouro tool does: the Ouro AX kit's 0 ok, 1 error and 2 usage, then 3 for findings)
[^long-lines]: test:scripts/check/check-pages.test.mts::Ouro check > checks long lines only against a measure the project declares: none without one, a page glob's prose, or a selector's elements verify:testExists(scripts/check/check-pages.test.mts::Ouro check > checks long lines only against a measure the project declares: none without one, a page glob's prose, or a selector's elements)
[^apple-box]: https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box)
[^actions]: https://github.com/ourostack/ouro-ui-core/blob/3ff42918ed91d5b99930d31a04b751b5c9e8551d/docs/guides/actions.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/3ff42918ed91d5b99930d31a04b751b5c9e8551d/docs/guides/actions.md)
[^a2ui-render]: https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.4.0; https://github.com/ourostack/ouro-ui-android/releases/tag/v0.4.0; https://github.com/ourostack/ouro-ui-core/blob/20d06ff7ff7ffb3c50e33add65959608148edcd6/standard/hx/a2ui/catalog.json; test:registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > renders the agent's card with HX components, its data bound and its template repeated; https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#agent-composed-ui-a2ui verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/20d06ff7ff7ffb3c50e33add65959608148edcd6/standard/hx/a2ui/catalog.json) verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > renders the agent's card with HX components, its data bound and its template repeated) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#agent-composed-ui-a2ui) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.4.0) verify:urlOk(https://github.com/ourostack/ouro-ui-android/releases/tag/v0.4.0)
[^works-with]: test:registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > renders the agent's card with HX components, its data bound and its template repeated; test:registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > shows HX's spinner until the tool's result arrives, then the card verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > renders the agent's card with HX components, its data bound and its template repeated) verify:testExists(registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > shows HX's spinner until the tool's result arrives, then the card)
[^mcp-app]: docs/OuroMcpApp.md; test:registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > shows HX's spinner until the tool's result arrives, then the card verify:testExists(registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > shows HX's spinner until the tool's result arrives, then the card)
[^open-current]: site/src/current/current.tsx verify:fileLine(site/src/current/current.tsx, /When a new Ouro UI release lands, for the web, Apple, Windows or Android, or for Ouro UI core, that repository gets one pull request/)
[^open-actions]: scripts/ouro-actions/ouro-actions.mts verify:fileLine(scripts/ouro-actions/ouro-actions.mts, /the MCP and WebMCP tool name/) verify:fileLine(scripts/ouro-actions/ouro-actions.mts, /openInput\?: true;/)
[^open-runs]: docs/guides/agent-interfaces.md verify:fileLine(docs/guides/agent-interfaces.md, /Every number on this page is computed from the runs' results files; none is written by hand\./)
[^open-benchmark]: docs/guides/agent-interfaces.md verify:fileLine(docs/guides/agent-interfaces.md, /Across 712 checked trials by 10 models/) verify:fileLine(docs/guides/agent-interfaces.md, /^- Ouro UI action model \(generated MCP tools\): 179 of 182 \(98%\) done/) verify:fileLine(docs/guides/agent-interfaces.md, /^- Ouro UI action model \(generated MCP tools\): 0 of 32\.$/) verify:fileLine(docs/guides/agent-interfaces.md, /^- Browser driving \(Playwright, accessibility tree\): 144 of 174 \(83%\) done/) verify:fileLine(docs/guides/agent-interfaces.md, /^- Browser driving \(Playwright, accessibility tree\): 30 of 30\.$/)
[^for-everyone]: test:test/conformance/interactions.test.tsx::actions at $width px > $id keeps focus in the page and announces each message once after every action; test:registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing verify:testExists(test/conformance/interactions.test.tsx::actions at $width px > $id keeps focus in the page and announces each message once after every action) verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing)
[^one-action]: https://github.com/ourostack/ouro-ui-core/blob/20d06ff7ff7ffb3c50e33add65959608148edcd6/docs/guides/actions.md#L5 verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/20d06ff7ff7ffb3c50e33add65959608148edcd6/docs/guides/actions.md#L5)
[^consent-confirm]: test:registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > asks the person to confirm a consequential action with what the agent prepared, and sends it only on confirm verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > asks the person to confirm a consequential action with what the agent prepared, and sends it only on confirm)
[^person-only]: https://github.com/ourostack/ouro-ui-core/blob/20d06ff7ff7ffb3c50e33add65959608148edcd6/docs/guides/actions.md#L45; test:registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > hands a person-only action to the app's own screen and never runs it verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/20d06ff7ff7ffb3c50e33add65959608148edcd6/docs/guides/actions.md#L45) verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > hands a person-only action to the app's own screen and never runs it)
[^feel-measures]: feel/README.md verify:fileLine(feel/README.md, /whether the reader's message stays put when older history loads, whether a frame goes blank/) verify:fileLine(feel/README.md, /`lateFrames`/)
[^feel-critic]: feel/README.md verify:fileLine(feel/README.md, /a vision model reviews a screen recording, or a folder of frames/) verify:fileLine(feel/README.md, /It stays off the merge path\./) verify:fileLine(feel/README.md, /only the deterministic checks gate/)
[^xray]: test:registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing; https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box)
[^android-first]: https://github.com/ourostack/ouro-ui-android/releases/latest; scripts/parity-data/versions.json verify:urlOk(https://github.com/ourostack/ouro-ui-android/releases/latest) verify:fileLine(scripts/parity-data/versions.json, /"android": \{/)
[^windows-first]: https://github.com/ourostack/ouro-ui-windows/releases/latest; scripts/parity-data/versions.json verify:urlOk(https://github.com/ourostack/ouro-ui-windows/releases/latest) verify:fileLine(scripts/parity-data/versions.json, /"windows": \{/)
[^apple-1]: https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.27.0 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.27.0) verify:equals(site/src/apple/kit.json#release)=1.27.0
[^ouro-current]: test:scripts/current/current.test.mjs::one pull request per repository: opened once, left alone when nothing changed, and updated in place verify:testExists(scripts/current/current.test.mjs::one pull request per repository: opened once, left alone when nothing changed, and updated in place)
[^composed]: docs/guides/composed-ui.md; test:registry/ouro/components/ouro/composed-surface/composed-surface.test.tsx::ComposedSurface > draws a tree built in code, which core's validator accepts, with HX components; https://github.com/ourostack/ouro-ui-core/blob/a8d6c3076a342bfcede72d874de9354dcaa4e2fa/test/composed.test.mts#L34-L66 verify:testExists(registry/ouro/components/ouro/composed-surface/composed-surface.test.tsx::ComposedSurface > draws a tree built in code, which core's validator accepts, with HX components) verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/a8d6c3076a342bfcede72d874de9354dcaa4e2fa/test/composed.test.mts#L34-L66) verify:fileLine(docs/guides/composed-ui.md, /Every kit draws the tree natively/)
[^composed-update]: test:registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > applies an update in structuredContent.ouro to the tree it shows, keeping what the person typed where the update left it; https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/README.md; https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/README.md; https://github.com/ourostack/ouro-ui-apple/blob/dfdcc158b659e6448beec6a290fa161911e04d93/README.md verify:testExists(registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > applies an update in structuredContent.ouro to the tree it shows, keeping what the person typed where the update left it) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/README.md) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/README.md) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/dfdcc158b659e6448beec6a290fa161911e04d93/README.md)
[^native]: https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md; docs/platforms/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md) verify:fileLine(docs/platforms/README.md, /The kits are written in their platforms' own toolkits/)
[^fits-shell]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt; docs/guides/browser-support.md verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Versions: Ouro UI v1\.3\.1432; Electron 45\.8\.2 \(Chromium 156\./) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Button reaches the main process and back: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Dialog and TextField: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Select: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/browser-support.md, /documented Chromium floor is 1(?:[0-4]\d|5[0-6])\./)
[^either-way]: test:registry/ouro/components/ouro/composed-surface/composed-surface.test.tsx::ComposedSurface > asks the person to confirm a consequential action with what the agent prepared, and presses it only on confirm verify:testExists(registry/ouro/components/ouro/composed-surface/composed-surface.test.tsx::ComposedSurface > asks the person to confirm a consequential action with what the agent prepared, and presses it only on confirm) verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > asks the person to confirm a consequential action with what the agent prepared, and sends it only on confirm) verify:testExists(registry/ouro/components/ouro/mcp-app/ouro-mcp-app.test.tsx::OuroMcpApp > calls a consequential action's tool only after the person confirms)

[^person-focus]: test:test/conformance/interactions.test.tsx::actions at $width px > $id keeps focus in the page and announces each message once after every action verify:testExists(test/conformance/interactions.test.tsx::actions at $width px > $id keeps focus in the page and announces each message once after every action)
[^person-confirm]: test:registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > asks the person to confirm a consequential action with what the agent prepared, and sends it only on confirm verify:testExists(registry/ouro/components/ouro/a2ui-surface/a2ui-surface.test.tsx::A2UISurface > asks the person to confirm a consequential action with what the agent prepared, and sends it only on confirm)
[^person-touch]: registry/ouro/components/ouro/button/button.touch.test.tsx verify:fileLine(registry/ouro/components/ouro/button/button.touch.test.tsx, /gives a small control a 44px hit area on a coarse pointer/)
