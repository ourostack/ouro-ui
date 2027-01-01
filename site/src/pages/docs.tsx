// The presets the shared header's theme picker switches between, as on the voyage pages.
import "../themes/presets.generated.css";
import "../themes/by-preset.css";
import { Fragment, lazy, Suspense, type JSX, type ReactNode } from "react";
import { claim } from "@/registry/ouro/lib/ouro/claims";
import { Collapsible } from "@/registry/ouro/components/ouro/collapsible/collapsible";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { Heading } from "@/registry/ouro/components/ouro/text/heading";
import { Text } from "@/registry/ouro/components/ouro/text/text";
import { agentExamples } from "../agents/examples";
import { CodeBlock, Command, InlineCode, InlinePath } from "../components/code";
import { CatalogPreview } from "../components/catalog-preview";
import { DocsShell } from "../components/docs-shell";
import { patternStories, type PatternName } from "../components/pattern-names";
import { SurpriseMe } from "../components/surprise-me";
import type { SceneName } from "../storybook";
import { DemoFrame, DemoStage } from "../components/phone-demo";
import { tries } from "../docs/tries";
import { componentPrompt, guidePrompt } from "../docs/agent-prompt";
import { siteGroups, type SiteGroup } from "../../../scripts/catalog-groups.mts";
import { loadMarkdown, markdown } from "../docs/content";
import { docsItems, GITHUB, installedPaths, itemFiles, itemMarkdown, partsSection, type DocsItem } from "../docs/items";
import { Markdown, parse, inline, type Block } from "../docs/markdown";
import { docsPages, exportPages, guidePages, pageMarkdown, publishedName, repositoryLink, type DocsPage } from "../docs/pages";
import { href, routeFor } from "../routes";
import { latestRelease } from "../latest-release";
import spoonjoy from "../docs/spoonjoy.json";
import shipComponents from "../docs/ship-components.json";
import { SHIP_PAGES } from "../docs/ships";
import itemSources from "../docs/sources.json";

// Only the theming guide shows the looks, so the other pages' first JavaScript leaves them out.
const ThemeDots = lazy(() => import("../voyage/theme-dots").then((module) => ({ default: module.ThemeDots })));
// Only the patterns guide draws a pattern live, so the other pages' first JavaScript leaves the frame's code out.
const PatternPreview = lazy(() => import("../components/pattern-preview").then((module) => ({ default: module.PatternPreview })));

// The prerender links each page's Tailwind sheet in its head (site/scripts/prerender.mts).
// The dev server has no prerender, so it loads the whole build here.
if (import.meta.env.DEV) void import("../styles.css");

/** A page's first words, under its scene: what it is for, in one paragraph. */
function Lead({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Text size="lg" tone="muted" className="mb-10">
      {children}
    </Text>
  );
}

/**
 * The scene a component's page opens on, from the storybook (storybook.ts), by its catalog group, so moving
 * between groups changes the view: controls on the workbench where the switch panel is built, what paints a
 * screen by the jars of tokens, what opens over a screen on the bench of three, what reports back in the
 * morning the agents work through, lists and data by the shelf of scrolls, and the app's setup in Ouro's whole world.
 */
const GROUP_SCENES: Record<SiteGroup, SceneName> = {
  Actions: "ouro-hx",
  Forms: "ouro-hx",
  Text: "ouro-ui-core",
  Display: "ouro-ui-core",
  Layout: "ouro-ui-core",
  Overlays: "ouro-ui-apple",
  Menus: "ouro-ui-apple",
  Navigation: "ouro-ui-apple",
  Feedback: "playwright-focus-proof",
  Chat: "playwright-focus-proof",
  Lists: "ouroboros-skills",
  Data: "ouroboros-skills",
  "App setup": "ourostack",
};
const groupScene = (group: string): SceneName => GROUP_SCENES[group as SiteGroup] ?? "ouro-hx";

/**
 * The scene any other page opens on: guides by the shelf of scrolls, Ouro AX's pages in the morning the agents
 * work through, the platforms in Ouro's whole world (Apple's on its own bench), and a part by its group's.
 */
function sceneFor(page: DocsPage): SceneName {
  if (page.kind === "platform") return page.name === "platforms/apple" ? "ouro-ui-apple" : "ourostack";
  if (page.group === "Ouro AX" || /^ax(-|$)/.test(page.name)) return "playwright-focus-proof";
  return page.kind === "guide" ? "ouroboros-skills" : groupScene(page.group);
}

/** The generated page's blocks, split into its purpose, its import line and the rest. */
function pageBlocks(item: DocsItem): { purpose: string; importLine: string; body: Block[] } {
  const blocks = parse(installedPaths(itemMarkdown(item)));
  const [, purpose, importBlock, ...rest] = blocks;
  if (purpose?.kind !== "paragraph" || importBlock?.kind !== "code") throw new Error(`docs/${item.title}.md changed shape`);
  // The "Parts" section links to docs/parts.md; the site shows that nesting in place.
  const body = rest.map((block) =>
    block.kind === "paragraph"
      ? { ...block, text: block.text.replace(/ See \[parts\.md\]\(parts\.md#[\w-]+\) for the required nesting\./, " The nesting they need follows.") }
      : block,
  );
  if (item.parts) {
    const at = body.findIndex((block) => block.kind === "heading" && block.text === "Parts");
    const next = body.findIndex((block, index) => index > at && block.kind === "heading" && block.level <= 2);
    // Without the family's opening line, which repeats the root part's description.
    const parts = parse(installedPaths(partsSection(item.parts))).slice(1);
    // One Claim sources list per page: the parts' footnotes join the page's own.
    const partSources = parts.flatMap((block) => (block.kind === "sources" ? block.items : []));
    body.splice(next === -1 ? body.length : next, 0, ...parts.filter((block) => block.kind !== "sources"));
    if (partSources.length > 0) {
      const sources = body.find((block) => block.kind === "sources");
      if (sources?.kind === "sources") sources.items = [...sources.items, ...partSources.filter((item) => !sources.items.some((own) => own.id === item.id))];
      else body.push({ kind: "sources", items: partSources });
    }
  }
  return { purpose: purpose.text, importLine: importBlock.text, body };
}

export function DocsComponent({ item }: { item: DocsItem }): JSX.Element {
  const { purpose, importLine, body } = pageBlocks(item);
  return (
    <DocsShell current={`/docs/${item.name}/`} opener={{ scene: groupScene(item.group), eyebrow: item.group, title: item.title }}>
      <Lead>{inline(purpose)}</Lead>
      <DemoStage name={item.name} title={item.title} />
      {Object.hasOwn(tries, item.name) && (
        <Text size="sm" tone="muted" align="center" className="mt-3" data-site-try="">
          <span className="font-medium text-foreground">Try it:</span> {tries[item.name]}
        </Text>
      )}

      <OnThisSite name={item.name} title={item.title} />
      <InSpoonjoy name={item.name} />

      <Heading level={2} size="lg" id="install" className="mt-14 mb-4">
        Install
      </Heading>
      <div className="grid gap-3">
        {/* Ask an agent first, as the home page does: one line to paste, with Copy. The commands follow for a person. */}
        <CodeBlock code={componentPrompt(item.title, item.name)} label="Hand it to your agent" copy wrap />
        <Text size="sm" tone="muted" className="mt-2">
          Or by hand.{" "}
          {claim("Once per app, with Tailwind CSS v4", { source: { file: "test/install-fixture/package.json" }, verify: { fileLine: "test/install-fixture/package.json", pattern: '"tailwindcss": "\\^4\\.' } })} and an <InlineCode>@/*</InlineCode> path alias (Ouro HX is built on Base UI, so{" "}
          <InlineCode>--base base</InlineCode>). If shadcn is already set up in your app, skip the init command:
        </Text>
        <Command command="npx shadcn@latest init --base base --preset nova --yes --no-monorepo" />
        <Command command={`npx shadcn@latest add ourostack/ouro-ui/ouro-base#${latestRelease}`} />
        <Text size="sm" tone="muted">
          Then the component (<Link href={href("/docs/installing/")}>Installing</Link>):
        </Text>
        <Command command={`npx shadcn@latest add ourostack/ouro-ui/${item.name}#${latestRelease}`} />
        <Collapsible title="More ways" className="mt-2">
          <div className="grid gap-3 pt-2">
            <Text size="sm" tone="muted">
              Or, with the <Link href={`${href("/")}#install`}>@ouro namespace</Link> set
              up:
            </Text>
            <Command command={`npx shadcn@latest add @ouro/ouro-base @ouro/${item.name}`} />
            <Text size="sm" tone="muted">
              Its tests, stories and Playwright spec are optional.{" "}
              {claim("They need Vitest 4.1.11 or later, and from v0.8.0 never change a version your app has", {
                source: [{ file: "scripts/registry.mts" }, { spec: "https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0" }],
                verify: [
                  { fileLine: "scripts/registry.mts", pattern: 'vitest: "4\\.1\\.11"' },
                  { urlOk: "https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0" },
                  { testExists: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" },
                ],
              })}{" "}
              (<Link href={href("/docs/testing/")}>Testing</Link>):
            </Text>
            <Command command={`npx shadcn@latest add ourostack/ouro-ui/${item.name}#${latestRelease} ourostack/ouro-ui/${item.name}-tests#${latestRelease}`} />
          </div>
        </Collapsible>
        <CodeBlock code={importLine} className="mt-2" />
        <Text size="sm" tone="muted">
          Paths use shadcn's default <InlineCode>@/</InlineCode> alias; the CLI rewrites them to yours.
        </Text>
      </div>

      <Markdown blocks={body} link={(target) => siteLink(target, `docs/${item.title}.md`)} />

      <div className="mt-14 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-6 text-sm">
        <Link href={`${GITHUB}/blob/main/${(itemSources as Record<string, string>)[item.name]}`} tone="secondary">
          Source on GitHub
        </Link>
        <Link href={href(`/docs/${item.name}.md`)} tone="secondary" reloadDocument>
          This page as Markdown
        </Link>
      </div>
    </DocsShell>
  );
}

/**
 * The site's own ship pages that show the component, each linked with X-ray on and pointed at it
 * (`?xray=<item>`), from the list the build makes of what those pages render.
 */
function OnThisSite({ name, title }: { name: string; title: string }): JSX.Element | null {
  const paths = (shipComponents.items as Record<string, string[] | undefined>)[name];
  if (!paths) return null;
  return (
    <section aria-labelledby="on-this-site" className="mt-10 grid gap-3">
      <Heading level={2} size="lg" id="on-this-site">
        On this site
      </Heading>
      <Text tone="muted">
        This site's own pages use {title} too. Open one with X-ray pointing it out:{" "}
        {SHIP_PAGES.filter((ship) => paths.includes(ship.path)).map((ship, index) => (
          <span key={ship.path}>
            {index > 0 && " · "}
            <Link href={href(`${ship.path}?xray=${name}`)}>{ship.label}</Link>
          </span>
        ))}
      </Text>
    </section>
  );
}

/** Where Spoonjoy uses the component: pages anyone can open that show it, and the files that render it. */
function InSpoonjoy({ name }: { name: string }): JSX.Element | null {
  const use = (spoonjoy.items as Record<string, { pages: { url: string; label: string }[]; sources: string[] }>)[name];
  if (!use) return null;
  return (
    <section aria-labelledby="in-spoonjoy" className="mt-10 grid gap-3">
      <Heading level={2} size="lg" id="in-spoonjoy">
        In Spoonjoy
      </Heading>
      <Text tone="muted">
        <Link href="https://spoonjoy.app/">Spoonjoy</Link>, a recipe app,{" "}
        {claim("is built with Ouro HX", { source: { spec: "https://spoonjoy.app/ouro-provenance.json" }, verify: { testExists: "site/scripts/spoonjoy.test.mjs::the committed Spoonjoy data names only registry components, Spoonjoy's own pages and its source on GitHub" } })}{" "}
        (<Link href={spoonjoy.guide}>how</Link>).
      </Text>
      {use.pages.length > 0 && (
        <Text size="sm" tone="muted">
          {claim("See it live, no sign-in needed", { source: { file: "site/scripts/spoonjoy.mts" }, verify: { testExists: "site/scripts/spoonjoy.test.mjs::a page counts for an item only when its HTML holds the item's root marker" } })}:{" "}
          {use.pages.map((page, index) => (
            <span key={page.url}>
              {index > 0 && " · "}
              {/* X-ray on, pointed at the component where Spoonjoy's X-ray can spotlight one. */}
              <Link href={`${page.url}?xray=${name}`}>{page.label}</Link>
            </span>
          ))}
        </Text>
      )}
      {use.sources.length > 0 && (
        <Text size="sm" tone="muted">
          In its source:{" "}
          {use.sources.map((file, index) => (
            <span key={file}>
              {index > 0 && " · "}
              <Link href={file}><InlinePath path={file.slice(file.indexOf("/blob/main/") + "/blob/main/".length)} /></Link>
            </span>
          ))}
        </Text>
      )}
    </section>
  );
}

/** Where a link in a docs Markdown file goes on the site: another docs file becomes its page, another repository file its page on GitHub. */
function siteLink(target: string, from: string): string {
  const to = publishedName(target, from);
  return to ? `${href(`/docs/${to.name}/`)}${to.fragment}` : (repositoryLink(target, from) ?? target);
}

/**
 * A platform page's title, with the platform after "for" in smaller, quieter type than the
 * products' names ("Ouro HX & AX" big, "for Apple" small): a platform's name is a trademark, so
 * it only ever refers to where the products run and never reads as part of their name.
 */
export function PlatformTitle({ title }: { title: string }): JSX.Element {
  const at = title.startsWith("Ouro ") ? title.indexOf(" for ") : -1;
  if (at === -1) return <>{title}</>;
  return (
    <>
      {/* Each product's name stays whole, so a narrow column breaks before "& AX" or "for", never inside "Ouro HX". */}
      {title
        .slice(0, at)
        .split(" & ")
        .map((name, index) => (
          <span key={name}>
            {index > 0 && " "}
            <span className="whitespace-nowrap">{index > 0 ? `& ${name}` : name}</span>
          </span>
        ))}{" "}
      <span data-platform-for="" className="text-[0.6em] font-medium text-muted-foreground">
        {title.slice(at + 1)}
      </span>
    </>
  );
}

/** The patterns guide, with each pattern's section followed by the pattern itself, live. */
function PatternSections({ blocks, link }: { blocks: Block[]; link: (target: string) => string }): JSX.Element {
  const sections: Block[][] = [];
  for (const block of blocks) {
    if (block.kind === "heading" && block.level <= 2) sections.push([block]);
    else if (sections.length === 0) sections.push([block]);
    else sections.at(-1)!.push(block);
  }
  return (
    <>
      {sections.map((section, index) => {
        const head = section[0];
        const name = head?.kind === "heading" ? head.text.replace(/`/g, "") : "";
        return (
          <section key={index}>
            <Markdown blocks={section} link={link} />
            {name in patternStories && (
              <Suspense fallback={null}>
                <PatternPreview name={name as PatternName} />
              </Suspense>
            )}
          </section>
        );
      })}
    </>
  );
}

/**
 * A page that is not a registry item's: a guide (docs/guides) or a documented export with no
 * item of its own (Radio, OuroProvider). Links between Markdown files go to the site's pages.
 */
export function DocsPageView({ page }: { page: DocsPage }): JSX.Element {
  const [, lead, ...body] = parse(installedPaths(pageMarkdown(page)));
  if (lead?.kind !== "paragraph") throw new Error(`${page.file} must start with a title and a one-paragraph summary`);
  const link = (target: string) => siteLink(target, page.file);
  const prompt = page.kind === "guide" ? guidePrompt(page.name) : undefined;
  const title = page.kind === "export"
    ? page.title.split(/(?=[A-Z][a-z])/).map((word, index) => <Fragment key={index}>{index > 0 && <wbr />}{word}</Fragment>)
    : page.title;
  return (
    <DocsShell
      current={`/docs/${page.name}/`}
      opener={{ ...(page.name === "reader-place" ? {} : { scene: sceneFor(page) }), eyebrow: page.group, title: page.kind === "platform" ? <PlatformTitle title={page.title} /> : title, tall: page.kind === "platform" }}
    >
      <Lead>{inline(lead.text, link)}</Lead>
      {/* A guide an agent can act on hands it the task first, as a component page does under Install. */}
      {prompt !== undefined && (
        <div className="mb-10">
          <CodeBlock code={prompt} label="Hand it to your agent" copy wrap />
        </div>
      )}
      {/* The theming guide lets a reader try the site's looks in place: the row fits the column, so nothing opens. */}
      {page.name === "theming" && (
        <div className="mb-10">
          <Suspense fallback={null}>
            <ThemeDots label="Try a look" />
          </Suspense>
        </div>
      )}
      {page.name === "patterns" ? <PatternSections blocks={body} link={link} /> : <Markdown blocks={body} link={link} />}
      <div className="mt-14 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-6 text-sm">
        <Link href={`${GITHUB}/blob/main/${page.file}`} tone="secondary">
          Source on GitHub
        </Link>
        <Link href={href(`/docs/${page.name}.md`)} tone="secondary" reloadDocument>
          This page as Markdown
        </Link>
      </div>
    </DocsShell>
  );
}

/**
 * The index's way into each page: open rows under hairlines, never a box. Rows of words go two across from 640px. Rows
 * with a preview go as many across as the list has room for a preview beside the longest name, whatever the screen's width.
 */
function DoorList({ previews = false, children }: { previews?: boolean; children: ReactNode }): JSX.Element {
  return <ul className={`m-0 grid list-none gap-x-10 p-0 ${previews ? "grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))]" : "sm:grid-cols-2"}`}>{children}</ul>;
}

/**
 * One page's door: its name, an arrow that wakes as you point at it (and stays awake on a touch screen), and one line on
 * what it is for. A component's door shows the component small beside them (`preview`), which the link covers, so a press
 * there opens the page too.
 */
function Door({ to, title, preview, children }: { to: string; title: string; preview?: ReactNode; children: ReactNode }): JSX.Element {
  if (preview !== undefined) {
    return (
      <li className="relative flex items-center gap-4 border-t border-border/70 py-4">
        {preview}
        <a data-test-harness="" href={href(to)} className="group grid min-w-0 flex-1 gap-1 rounded-ouro-sm no-underline [overflow-wrap:anywhere] outline-ring after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-4">
          <span className="font-medium text-foreground transition-colors group-hover:text-primary">
            {title}{" "}
            <span aria-hidden="true" className="text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100">
              →
            </span>
          </span>
          <span className="text-sm leading-6 text-muted-foreground">{children}</span>
        </a>
      </li>
    );
  }
  return (
    <li className="border-t border-border/70">
      <a data-test-harness="" href={href(to)} className="group grid gap-1 rounded-ouro-sm py-4 no-underline outline-ring focus-visible:outline-2 focus-visible:outline-offset-4">
        <span className="font-medium text-foreground transition-colors group-hover:text-primary">
          {title}{" "}
          <span aria-hidden="true" className="text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100">
            →
          </span>
        </span>
        <span className="text-sm leading-6 text-muted-foreground">{children}</span>
      </a>
    </li>
  );
}

export function DocsIndex(): JSX.Element {
  // Every catalog group that has a component, in catalog order, App setup last.
  const groups = siteGroups.filter((group) => docsItems.some((item) => item.group === group));
  /** An id for a group's heading: "App setup" has a space, which an id may not. */
  const groupId = (group: string) => `group-${group.toLowerCase().replace(/\s+/g, "-")}`;
  return (
    <DocsShell current="/docs/" opener={{ scene: "ouro-ui-core", eyebrow: "Ouro HX", title: "Components", tall: true }}>
      <Lead>
        {claim("Every Ouro HX component, with a live demo, install commands, its props and what to use instead. The same docs live in each component's JSDoc, so an agent reading the installed source sees them too.", {
          source: [{ file: "site/src/site.test.tsx" }, { file: "scripts/gen-docs.mts" }],
          verify: [{ testExists: "site/src/site.test.tsx::docs > has a page for every registry item at docs/<name>" }, { fileLine: "scripts/gen-docs.mts", pattern: "from the JSDoc and prop types in" }],
        })}{" "}
        New here? <Link href="/docs/installing/#start-a-new-app">Start a new app</Link>. Just looking? <SurpriseMe />
      </Lead>
      {groups.map((group) => (
        <section key={group} aria-labelledby={groupId(group)} className="mt-12 first-of-type:mt-0">
          <Heading level={2} size="md" id={groupId(group)} className="mb-2">
            {group}
          </Heading>
          <DoorList previews>
            {docsItems
              .filter((item) => item.group === group)
              .map((item) => (
                <Door key={item.name} to={`/docs/${item.name}/`} title={item.title} preview={<CatalogPreview name={item.name} />}>
                  {inline(item.summary)}
                </Door>
              ))}
          </DoorList>
        </section>
      ))}
      <section aria-labelledby="group-more" className="mt-12">
        <Heading level={2} size="md" id="group-more" className="mb-4">
          Parts and app setup
        </Heading>
        <Text size="sm" tone="muted" className="mb-4">
          Pages for the exports that install with another component, or with the helpers in <InlineCode>lib/ouro</InlineCode>.
        </Text>
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0">
          {exportPages.map((page) => (
            <li key={page.name}>
              <Text size="sm">
                <Link href={href(`/docs/${page.name}/`)} inline={false}>
                  {page.title}
                </Link>
              </Text>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="group-guides" className="mt-12">
        <Heading level={2} size="md" id="group-guides" className="mb-2">
          Guides
        </Heading>
        <DoorList>
          {guidePages.map((page) => (
            <Door key={page.name} to={`/docs/${page.name}/`} title={page.title}>
              {inline(page.summary)}
            </Door>
          ))}
          <Door to="/docs/switching-from-shadcn/" title="Switching from shadcn">
            shadcn/ui components and props, and their Ouro HX equivalents.
          </Door>
          <Door to="/docs/chat-demo/" title="A chat app">
            The chat components composed into one app you can try.
          </Door>
          <Door to="/docs/call-demo/" title="A call window">
            The call components composed into one window you can try.
          </Door>
          <Door to="/docs/calendar-demo/" title="A calendar">
            TimeGrid, Calendar, Dialog, Popover and Toast composed into one screen you can try.
          </Door>
          <Door to="/docs/updating/" title="Updating components">
            Review upstream changes, then overwrite and reapply your edits.
          </Door>
        </DoorList>
      </section>
    </DocsShell>
  );
}

const switchingIntro = `Ouro HX follows the shadcn/ui registry standard and reads the same theme variables, so switching is one component at a time, not a migration.`;

const switchingCoexist = `
## Both live in one app

shadcn/ui installs to \`components/ui/\`. Ouro HX installs to \`components/ouro/\`, so a shadcn \`button\` and an Ouro \`button\` never collide.[^beside] Switch a screen at a time, and remove the shadcn file when nothing imports it any more.

Ouro components read shadcn's variables (\`--primary\`, \`--muted-foreground\`, \`--radius\` and the rest), so your theme carries over unchanged. Dark mode is the same \`.dark\` class. Ouro HX adds only what shadcn themes lack, in \`ouro-base.css\`: \`--success\` and \`--warning\` with their foregrounds, \`--destructive-foreground\`, the motion tokens, and \`--ouro-layer\`, the z-index of sheets and dialogs (50, as in the Base UI dialog of shadcn@4.21.1; raise it if your app has fixed bars above z-50).[^layer] To change any \`--ouro-*\` token, such as \`--ouro-layer\`, \`--ouro-press-scale\` or \`--ouro-backdrop-max\`, set it in a \`:root\` (or \`.dark\`) rule of your own after the Ouro tokens, outside any \`@layer\`. Don't edit the lines shadcn wrote: every \`shadcn add\` of an Ouro item rewrites them. The Ouro look (\`ouro-theme\`) is optional; skip it to keep yours.

## Components

| shadcn/ui | Ouro HX | Notes |
| --- | --- | --- |
| \`Button\` | \`Button\` | Same name; the props differ (below). |
| \`Dialog\` with \`DialogTrigger\`, \`DialogContent\`, \`DialogHeader\`, \`DialogTitle\`, \`DialogDescription\`, \`DialogFooter\` | \`Dialog\` with \`trigger\`, \`title\`, \`description\` and \`footer\` | Becomes a bottom sheet below 640px.[^dialog-sheet] Parts exist for layouts the props can't express. |
| \`Sheet\` with \`SheetTrigger\`, \`SheetContent\`, \`SheetHeader\`, \`SheetTitle\` | \`Sheet\` with \`trigger\`, \`side\` and \`title\` | Dragged back to its edge to dismiss. |
| \`Drawer\` | \`Sheet\` with \`snapPoints\` | \`snapPoints={[0.5, 1]}\` opens at half height. |
| \`AlertDialog\` | \`ConfirmDialog\` | Cancel has focus first; an outside press doesn't dismiss it. |
| Classes on \`<h1>\` to \`<h6>\` | \`Heading\` with \`level\` and \`size\` | \`level\` sets the tag; \`size\` only the look. |
| Classes on \`<p>\` (\`text-sm text-muted-foreground\`) | \`Text\` with \`size\` and \`tone\` | \`<Text size="sm" tone="muted">\` |

## Button props

| shadcn/ui | Ouro HX |
| --- | --- |
| \`variant="default"\` | The default: \`<Button>\` |
| \`variant="destructive"\` | \`tone="destructive"\` |
| \`variant="secondary"\` | \`tone="secondary"\` |
| \`variant="outline"\` | \`variant="outline" tone="secondary"\` |
| \`variant="ghost"\` | \`variant="plain"\`, with \`tone="secondary"\` for foreground-colored text |
| \`variant="link"\` | \`variant="plain"\` with \`href\` |
| \`size="default"\` | \`size="md"\`, the default |
| \`asChild\` around a link | \`href\`, which renders a link (internal paths go through \`OuroProvider\`'s \`linkComponent\`) |
| \`disabled\` while saving | \`loading\`, which also shows a spinner and keeps focus |
| An icon as a child | \`startIcon={Icon}\` or \`endIcon={Icon}\` |
| \`className="w-full"\` | \`fullWidth\` |
| Appearance classes (\`bg-destructive\`) | \`tone\`, \`variant\` and \`size\`; \`className\` is for layout |

## Dialog and Sheet props

| shadcn/ui | Ouro HX |
| --- | --- |
| \`open\` and \`onOpenChange\` | The same |
| \`<DialogTrigger asChild>\` around a button | \`trigger={<Button>Edit</Button>}\` |
| \`<DialogTitle>\` | \`title\`, required (\`hideTitle\` hides it visually) |
| \`<DialogDescription>\` | \`description\` |
| \`<DialogFooter>\` | \`footer\`, primary action last |
| \`<SheetContent side="right">\` | \`<Sheet side="right">\` |

## AlertDialog to ConfirmDialog

| shadcn/ui | Ouro HX |
| --- | --- |
| \`<AlertDialogTitle>\` | \`title\`, the question |
| \`<AlertDialogDescription>\` | \`description\` |
| \`<AlertDialogAction onClick={…}>Delete</AlertDialogAction>\` | \`confirmLabel="Delete"\` and \`onConfirm\`; return a promise to show progress |
| \`<AlertDialogCancel>\` | \`cancelLabel\`, \`"Cancel"\` by default |
| A destructive class on the action | \`tone="destructive"\` |

## If you miss one

Shadcn's prop names that Ouro HX doesn't use, and its Button variant and size values, fail the type check, and the error names the Ouro prop to use. In development, Button's console message names the fix for each guard prop and each shadcn variant and size:[^button-guards]

[^beside]: scripts/install-test.sh; .github/workflows/ci.yml verify:fileLine(scripts/install-test.sh, /Stock shadcn button beside Ouro's/) verify:ciJob(ci.yml#install)
[^layer]: registry/ouro/theme/ouro-base.css; https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/apps/v4/registry/bases/base/ui/dialog.tsx#L33-L53; scripts/install-test.sh verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-layer: 50;/) verify:urlOk(https://github.com/shadcn-ui/ui/blob/3502dbcde11d1eaf967a47ac375744dc336641f3/apps/v4/registry/bases/base/ui/dialog.tsx#L33-L53) verify:fileLine(scripts/install-test.sh, /grep -c 'z-50' src.components.ui.dialog.tsx/) verify:ciJob(ci.yml#install)
[^dialog-sheet]: test:registry/ouro/components/ouro/dialog/dialog.test.tsx::automatic presentation > renders the bottom sheet at 390px; test:registry/ouro/components/ouro/dialog/dialog.test.tsx::automatic presentation > stays open in the new presentation when a resize crosses 640px, keeping controlled state verify:testExists(registry/ouro/components/ouro/dialog/dialog.test.tsx::automatic presentation > renders the bottom sheet at 390px) verify:testExists(registry/ouro/components/ouro/dialog/dialog.test.tsx::automatic presentation > stays open in the new presentation when a resize crosses 640px, keeping controlled state)
[^button-guards]: test:registry/ouro/components/ouro/button/button.test.tsx::runtime guards > strips %s from the DOM and warns once with the fix; test:registry/ouro/components/ouro/button/button.test.tsx::runtime guards > renders the default look for %s=%j and warns once with the fix; test:registry/ouro/components/ouro/button/button.test.tsx::runtime guards > renders the md size for shadcn's size=%j and warns once with the fix verify:testExists(registry/ouro/components/ouro/button/button.test.tsx::runtime guards > strips %s from the DOM and warns once with the fix) verify:testExists(registry/ouro/components/ouro/button/button.test.tsx::runtime guards > renders the default look for %s=%j and warns once with the fix) verify:testExists(registry/ouro/components/ouro/button/button.test.tsx::runtime guards > renders the md size for shadcn's size=%j and warns once with the fix)
`;

export function Switching(): JSX.Element {
  const example = agentExamples[0]!;
  return (
    <DocsShell current="/docs/switching-from-shadcn/" opener={{ scene: "ouroboros-skills", eyebrow: "Guides", title: "Switching from shadcn" }}>
      <Lead>{switchingIntro}</Lead>
      <Markdown blocks={parse(switchingCoexist)} />
      <CodeBlock code={`${example.code}\n\n${example.devMessage}`} />
    </DocsShell>
  );
}

// A glob, so the docs shell's stylesheet does not scan the chat components; the page links the whole build. The
// glob resolves the whole page (its shell and lead included), so this page's own weight stays out of every other
// docs page's first script (site/e2e/catalog.spec.ts, the docs size ceiling).
const chatDemoModules = import.meta.glob<{ default: () => JSX.Element }>("../docs/chat-demo.tsx");
const ChatDemoPage = lazy(Object.values(chatDemoModules)[0]!);
const callDemoModules = import.meta.glob<{ default: () => JSX.Element }>("../docs/call-demo.tsx");
const CallDemoPage = lazy(Object.values(callDemoModules)[0]!);
const calendarDemoModules = import.meta.glob<{ default: () => JSX.Element }>("../docs/calendar-demo.tsx");
const CalendarDemoPage = lazy(Object.values(calendarDemoModules)[0]!);

/** The note's per-version list is long, so it stays closed until asked for, and the steps after it show at once. */
function UpgradeNote({ blocks }: { blocks: Block[] }): JSX.Element {
  const start = blocks.findIndex((block) => block.kind === "heading" && block.text === "What changed, by version");
  const end = blocks.findIndex((block, i) => i > start && block.kind === "heading");
  if (start < 0 || end < 0) return <Markdown blocks={blocks} />;
  return (
    <>
      <Markdown blocks={blocks.slice(0, start)} />
      <Collapsible title="What changed, by version">
        <div className="grid gap-3 pt-2">
          <Markdown blocks={blocks.slice(start + 1, end)} />
        </div>
      </Collapsible>
      <Markdown blocks={blocks.slice(end)} />
    </>
  );
}

export function Updating(): JSX.Element {
  return (
    <DocsShell current="/docs/updating/" opener={{ scene: "ouroboros-skills", eyebrow: "Guides", title: "Updating components" }}>
      <Lead>
        Ouro HX components are copied into your project, so they're yours to edit (
        <Link href={href("/docs/installing/#changing-a-component")}>Changing a component</Link>). To take an upstream change, compare first, then decide.
      </Lead>
      <ol className="m-0 grid list-none gap-12 p-0">
        <li className="grid gap-3">
          <Heading level={2} size="lg">
            1. Review the change
          </Heading>
          <Text>List the files the registry's current version would change:</Text>
          <Command command="npx shadcn@latest add @ouro/sheet --dry-run" />
          <Text>Then see the difference for each of those files by its path:</Text>
          <Command command="npx shadcn@latest add @ouro/sheet --diff src/components/ouro/sheet/sheet.tsx" />
          <Text size="sm" tone="muted">
            Without the namespace, use <InlineCode>{`ourostack/ouro-ui/sheet#${latestRelease}`}</InlineCode> in place of <InlineCode>@ouro/sheet</InlineCode>. A bare{" "}
            <InlineCode>--diff</InlineCode> without a path can stop after the first few unchanged files, before the one you edited.
          </Text>
        </li>
        <li className="grid gap-3">
          <Heading level={2} size="lg">
            2. Overwrite, then reapply your edits
          </Heading>
          <Text>
            The CLI replaces files; it doesn't merge. Commit first, so your edits are safe, then overwrite:
          </Text>
          <Command command="npx shadcn@latest add @ouro/sheet --overwrite" />
          <Command command="git diff" />
          <Text>The diff shows the upstream change and, mixed in, your own edits being removed. Bring back the ones you still want.</Text>
        </li>
        <li className="grid gap-3">
          <Heading level={2} size="lg">
            3. Run the tests that came with it
          </Heading>
          <Text>
            A component's unit tests, stories and end-to-end specs are its optional <InlineCode>-tests</InlineCode> item. If you
            installed them, update them with the component, then run them before you commit:
          </Text>
          <Command command="npx shadcn@latest add @ouro/sheet @ouro/sheet-tests --overwrite" />
          <Text size="sm" tone="muted">
            To add them, run the same command without <InlineCode>--overwrite</InlineCode>. <InlineCode>ouro-tests</InlineCode>{" "}
            {claim("adds every component's tests.", { source: { file: "registry.json" }, verify: { testExists: "scripts/registry.test.mjs::ouro-tests installs every -tests item: the whole suite in one command" } })}
          </Text>
        </li>
        <li className="grid gap-3">
          <Heading level={2} size="lg">
            {claim("Upgrading from v0.1.0", { source: { file: "UPGRADING.md" }, verify: [{ fileLine: "UPGRADING.md", line: 1, pattern: "^# Upgrading from v0\\.1\\.0\\[\\^upgrade-v0\\.1\\.0\\]$" }, { ciJob: "install-upgrade" }] })}
          </Heading>
          {/* UPGRADING.md, the same note as README.md and the release notes; CI runs its commands. */}
          <UpgradeNote blocks={parse(markdown("UPGRADING.md")).slice(1)} />
        </li>
        <li className="grid gap-3">
          <Heading level={2} size="lg">
            Pin a version
          </Heading>
          <Text>
            Add a tag to pin a release, so a later release doesn't change what you install:
          </Text>
          <Command command={`npx shadcn@latest add ourostack/ouro-ui/sheet#${latestRelease}`} />
          <Text size="sm" tone="muted">
            {claim("A release tag pins the item and every Ouro dependency it brings", { source: { file: "scripts/registry.mts" }, verify: { testExists: "scripts/registry.test.mjs::--release pins every same-repo dependency to the release tag and records the version" } })} (such as{" "}
            <InlineCode>button</InlineCode> and the helpers in <InlineCode>lib/ouro</InlineCode>) to the same tag.{" "}
            {claim("Every install needs that tag: without a ref, or with a branch or a commit, the CLI finds no registry.json, because only a release commit has one.", { source: { file: ".gitignore" }, verify: { testExists: "scripts/registry.test.mjs::main commits no registry.json, and a release commit adds it, so only a release tag installs from GitHub" } })}{" "}
            The <InlineCode>@ouro</InlineCode>{" "}
            {claim("namespace serves the newest release,", { source: { file: ".github/workflows/pages.yml" }, verify: { testExists: "scripts/workflows.test.mjs::Pages names GitHub's newest release before it builds, whatever main's package.json says" } })}{" "}
            <InlineCode>{latestRelease}</InlineCode>. Releases are listed on{" "}
            <Link href={`${GITHUB}/releases`}>GitHub</Link>.
          </Text>
        </li>
      </ol>
    </DocsShell>
  );
}

/**
 * The Lost at sea page, which `prepare` loads only for an address with no page, so no other docs
 * page carries its search in its first load.
 */
let LostAtSea: (() => JSX.Element) | undefined;

export function NotFound(): JSX.Element {
  return <DocsShell current="">{LostAtSea && <LostAtSea />}</DocsShell>;
}

/** The component's or the page's entry for a path, if it is one's page. */
function docFor(path: string): { item: DocsItem } | { page: DocsPage } | undefined {
  const route = routeFor(path)?.path;
  const item = docsItems.find((doc) => route === `/docs/${doc.name}/`);
  if (item) return { item };
  const page = docsPages.find((doc) => route === `/docs/${doc.name}/`);
  return page ? { page } : undefined;
}

/** Loads the Markdown a path's page shows, before it renders or hydrates (`loadPage` calls it). */
export async function prepare(path: string): Promise<void> {
  if (routeFor(path)?.path === "/docs/updating/") return loadMarkdown(["UPGRADING.md"]);
  const doc = docFor(path);
  if (doc) await loadMarkdown("item" in doc ? itemFiles(doc.item) : [doc.page.file]);
  else if (lost(path)) LostAtSea ??= (await import("../components/lost-at-sea")).LostAtSea;
}

/** Whether the docs module has no page for a path, so it shows Not found. */
function lost(path: string): boolean {
  const route = routeFor(path)?.path;
  return route !== "/docs/" && route !== "/docs/demo/" && route !== "/docs/switching-from-shadcn/" && route !== "/docs/updating/" && route !== "/docs/chat-demo/" && route !== "/docs/call-demo/" && route !== "/docs/calendar-demo/" && !docFor(path);
}

/** The docs module's page for a path: the index, a guide, a component's page, or Not found. */
export default function DocsRoute({ path }: { path: string }): JSX.Element {
  const route = routeFor(path)?.path;
  if (route === "/docs/") return <DocsIndex />;
  if (route === "/docs/demo/") return <DemoFrame />;
  if (route === "/docs/switching-from-shadcn/") return <Switching />;
  if (route === "/docs/updating/") return <Updating />;
  if (route === "/docs/chat-demo/") return <Suspense fallback={null}><ChatDemoPage /></Suspense>;
  if (route === "/docs/call-demo/") return <Suspense fallback={null}><CallDemoPage /></Suspense>;
  if (route === "/docs/calendar-demo/") return <Suspense fallback={null}><CalendarDemoPage /></Suspense>;
  if (lost(path)) return <NotFound />;
  const doc = docFor(path)!;
  return "item" in doc ? <DocsComponent item={doc.item} /> : <DocsPageView page={doc.page} />;
}
