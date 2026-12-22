import type { JSX, ReactNode } from "react";
import { claim } from "@/registry/ouro/lib/ouro/claims";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Link } from "@/registry/ouro/components/ouro/link/link";
import { agentExamples } from "../agents/examples";
import { CodeBlock, Command, InlineCode } from "../components/code";
import generated from "../generated/agent-messages.json";
import { AX_SECTION, WORKS_WITH } from "../copy";
import { FigureValue, Screen, Transcript } from "../ax/parts";
import { LATE_SEEN, TRANSCRIPTS } from "../ax/story";
import { latestRelease } from "../latest-release";
import { href } from "../paths";
import { Container } from "../components/container";

/*
 * The home page's reference sections, below the fold: how agents read Ouro HX, and the install
 * steps. An island (HomeReferenceIsland in island.tsx): the server renders it whole, and its chunk
 * loads only as it nears the screen, so the home page's first load carries none of it.
 */

function Label({ children }: { children: ReactNode }): JSX.Element {
  return <p className="m-0 mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{children}</p>;
}

const output = "m-0 font-mono text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]";

function AgentExample({ example }: { example: (typeof agentExamples)[number] }): JSX.Element {
  const real = generated[example.id as keyof typeof generated];
  return (
    <li data-testid={`agent-example-${example.id}`} className="grid gap-x-10 gap-y-6 border-t border-border/70 pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="grid content-start gap-3">
        <Label>The agent writes</Label>
        <p className="-mt-2 mb-0 text-sm text-muted-foreground">{example.habit}</p>
        <CodeBlock code={example.code} wrap />
      </div>
      <div className="grid content-start gap-5">
        <div>
          <Label>The type check</Label>
          <p className={`${output} text-foreground`}>
            <span aria-hidden="true" className="me-2 inline-block size-1.5 translate-y-[-0.15em] rounded-full bg-destructive" />
            {real.error}
          </p>
        </div>
        <div>
          <Label>
            The installed source <span className="font-mono tracking-normal normal-case">{real.source.file}</span>
          </Label>
          <pre className={output}>
            <span className="block text-muted-foreground">{`/** ${real.source.doc} */`}</span>
            <span className="block text-foreground">{real.source.code}</span>
          </pre>
        </div>
        <div>
          <Label>The console, in development</Label>
          <p className={`${output} text-foreground`}>{example.devMessage}</p>
        </div>
      </div>
    </li>
  );
}

const principles: Array<{ title: string; body: ReactNode }> = [
  {
    title: "Props first",
    body: (
      <>
        A component takes props that describe the whole thing, and building-block parts wait in a separate file for when
        props can't say what you need.
      </>
    ),
  },
  {
    title: "Required means required",
    body: (
      <>
        What a component needs, like a sheet's <InlineCode>title</InlineCode>, is a required prop, so leaving it out is a type
        error.
      </>
    ),
  },
  {
    title: "One state, one prop",
    body: (
      <>
        <InlineCode>loading</InlineCode> handles the spinner, <InlineCode>aria-busy</InlineCode>, the screen reader
        announcement and the layout, so nothing else needs setting.
      </>
    ),
  },
  {
    title: "Named appearance",
    body: (
      <>
        <InlineCode>tone</InlineCode> values are the theme's token names (<InlineCode>primary</InlineCode> reads{" "}
        <InlineCode>--primary</InlineCode>), and <InlineCode>variant</InlineCode> and <InlineCode>size</InlineCode> are named
        options, so the props speak the theme's language instead of color names.
      </>
    ),
  },
  {
    title: "className is for layout",
    body: (
      <>
        Margins and widths go in <InlineCode>className</InlineCode>, and an appearance class gets a one-time warning that names
        the prop to use.
      </>
    ),
  },
  {
    title: "The guessed prop exists",
    body: (
      <>
        When an agent guesses a common name, it either works or fails the type check with an error that names the real
        prop, and hovering it in the editor shows the same note.
      </>
    ),
  },
];

/** "Agents read the types": the generated examples, then the rules behind them. */
export function Agents(): JSX.Element {
  return (
    <section aria-labelledby="agents-title" className="border-t border-border/70 py-20 lg:py-28">
      <Container>
        <p className="site-eyebrow">For agents</p>
        <h2 id="agents-title" className="site-h2 mt-4">
          Agents read the types
        </h2>
        <p className="site-lede mt-5 max-w-(--measure-lede-wide)">
          An agent that learned on shadcn/ui writes what it knows. Ouro HX answers where the agent already looks: the type check, the source it just
          installed, and the console.{" "}
          {claim("Every message here is real output from the code, checked against the code on every CI run.", {
            source: [{ file: "site/scripts/agent-messages.mts" }, { file: "package.json" }],
            verify: [
              { testExists: "site/scripts/agent-messages.test.mjs::every example is a real type error, quoted as tsc prints it, with the prop's declaration from Button's source" },
              { fileLine: "package.json", pattern: "agent-messages\\.mts --check" },
              { ciJob: "ci" },
            ],
          })}
        </p>
        <ol className="m-0 mt-12 grid list-none gap-12 p-0">
          {agentExamples.map((example) => (
            <AgentExample key={example.id} example={example} />
          ))}
        </ol>
        <h3 id="principles-title" className="site-h3 mt-14">
          Rules an agent doesn't have to learn
        </h3>
        <ol aria-labelledby="principles-title" className="m-0 mt-6 grid list-none gap-x-10 gap-y-8 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {principles.map((principle, index) => (
            <li key={principle.title} className="grid content-start gap-2 border-t border-border/70 pt-4">
              <span aria-hidden="true" className="site-mono text-xs text-muted-foreground">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h4 className="m-0 text-base font-semibold text-foreground">{principle.title}</h4>
              <p className="m-0 text-sm text-muted-foreground">{principle.body}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

/** A figure we measured, large, over the sentence that says what it is. */
function Figure({ value, children }: { value: string; children: ReactNode }): JSX.Element {
  return (
    <li className="grid content-start gap-2 border-t border-border/70 pt-4">
      <span className="ax-figure">
        <FigureValue value={value} />
      </span>
      <p className="m-0 text-sm text-muted-foreground">{children}</p>
    </li>
  );
}

/**
 * Ouro AX: one moment of the morning on the Ouro AX page, as the duo see it, the person and their agent (the agent's
 * side is the kit's example tool's real output, transcripts.json), three things we measured, and the way to the page.
 */
export function OuroAx(): JSX.Element {
  return (
    <section id="ax-section" aria-labelledby="ax-section-title" className="border-t border-border/70 py-20 lg:py-28">
      <Container>
        <p className="site-eyebrow">{AX_SECTION.eyebrow}</p>
        <h2 id="ax-section-title" className="site-h2 mt-4">
          {AX_SECTION.title}
        </h2>
        <p className="site-lede mt-5">{AX_SECTION.intro}</p>
        <p className="mt-5 mb-0 text-muted-foreground">Here is one moment, seen from both sides: what you see, and what your agent sees.</p>
        <div className="ax-pair mt-8 grid items-start gap-4">
          <Screen label={"What you see"} seen={LATE_SEEN} />
          <Transcript label={"What your agent sees"} steps={TRANSCRIPTS.late} />
        </div>
        <p className="mt-4 mb-0 text-sm text-muted-foreground">
          {claim("The agent's first try is refused in one line that names the fix, and nothing reaches the room until it says who asked.", {
            source: [{ test: "registry/ouro/ax/ax-command.test.mts::every refusal names the exact command to run instead" }, { test: "site/src/ax/ax.test.tsx::Ouro AX page > every transcript is what the kit's example tool prints, run through the kit" }],
            verify: [
              { testExists: "registry/ouro/ax/ax-command.test.mts::every refusal names the exact command to run instead" },
              { testExists: "site/src/ax/ax.test.tsx::Ouro AX page > every transcript is what the kit's example tool prints, run through the kit" },
            ],
          })}
        </p>
        <h3 className="site-h3 mt-14">Written from where agents went wrong</h3>
        <ul className="m-0 mt-6 grid list-none gap-x-10 gap-y-8 p-0 sm:grid-cols-3">
          <Figure value="0 of 12">
            {claim("Rules written from principles alone matched none of the 12 wrong turns real agents made.", {
              source: { evidence: "docs/decisions/2026-10-30-ouro-ax/evidence/xray-probe.md" },
              verify: { fileLine: "docs/decisions/2026-10-30-ouro-ax/evidence/xray-probe.md", pattern: "named none of the 12 wrong turns in the baseline" },
            })}
          </Figure>
          <Figure value="5 → 10">
            {claim("Two rules written from those wrong turns took the same agent from 5 of 10 runs to 10 of 10.", {
              source: { evidence: "docs/decisions/2026-10-30-ouro-ax/evidence/xray-probe.md" },
              verify: { fileLine: "docs/decisions/2026-10-30-ouro-ax/evidence/xray-probe.md", pattern: "Fixing those two claims took the same agent from 5\\/10 to 10\\/10" },
            })}
          </Figure>
          <Figure value="1 → 2">
            {claim("A wait on the conversation the agent already knew took “tell me when someone replies” from 1 of 2 runs to 2 of 2, in about half the calls.", {
              source: { evidence: "docs/decisions/2026-10-30-ouro-ax/evidence/outcomes-probe.md" },
              verify: { fileLine: "docs/decisions/2026-10-30-ouro-ax/evidence/outcomes-probe.md", pattern: "T5 1\\/2->2\\/2, 8->4\\.5 calls" },
            })}
          </Figure>
        </ul>
        <p className="mt-12 mb-0 text-sm text-muted-foreground" data-site-works-with="">
          <strong className="font-medium text-foreground">{WORKS_WITH.label}</strong> {WORKS_WITH.lede} {WORKS_WITH.speaks}{" "}
          {WORKS_WITH.formats.map((format, index) => (
            <span key={format.href}>
              {index > 0 ? " and " : null}
              <Link href={href(format.href)} tone="secondary" inline>
                {format.label}
              </Link>
            </span>
          ))}
          , as formats of that tree.{" "}
          <Link href={href(WORKS_WITH.guide.href)} tone="secondary" inline>
            {WORKS_WITH.guide.label}
          </Link>
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button href={href("/ax/#be-the-agent")}>{"Be the agent"}</Button>
          <Button href={href("/ax/")} variant="outline" tone="secondary">
            {AX_SECTION.morning}
          </Button>
          <Button href={href("/docs/ax/")} variant="plain" tone="secondary">
            {AX_SECTION.guide}
          </Button>
        </div>
      </Container>
    </section>
  );
}

const namespace = `{
  "registries": {
    "@ouro": "https://ui.ouroboros.bot/r/{name}.json"
  }
}`;

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }): JSX.Element {
  return (
    <li className="grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)] gap-y-3 sm:grid-cols-[2.5rem_minmax(0,1fr)]">
      <span aria-hidden="true" className="site-mono inline-flex size-7 items-center justify-center rounded-full border border-border text-xs text-muted-foreground">
        {number}
      </span>
      <div className="grid min-w-0 gap-3">
        <h3 className="site-h3 text-base">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** One thing that comes with every component: open text under a hairline, no card. */
function Perk({ name, children }: { name: string; children: ReactNode }): JSX.Element {
  return (
    <li>
      <h3 className="site-h3 text-base">{name}</h3>
      <p className="m-0 mt-1.5 text-sm text-muted-foreground">{children}</p>
    </li>
  );
}

const small = "m-0 text-sm text-muted-foreground";

/** The install steps, from shadcn's init to the @ouro namespace, and the way over from shadcn/ui. */
export function InstallSteps(): JSX.Element {
  return (
    <section id="install" aria-labelledby="install-title" className="border-t border-border/70 py-20 lg:py-28">
      <Container className="grid gap-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <p className="site-eyebrow">Install, for agents and the curious</p>
          <h2 id="install-title" className="site-h2 mt-4">
            Copy it in, then make it yours
          </h2>
          <p className="site-lede mt-5 mb-0">Designed down to the last tap. And down to the last prop.</p>
          <ul className="site-perks">
            <Perk name="Yours to keep">
              The shadcn CLI copies a component into <InlineCode>components/ouro/</InlineCode> with the helpers it imports, and your app&rsquo;s own Tailwind CSS
              compiles it.
            </Perk>
            <Perk name="Keeps your theme">
              Components read shadcn&rsquo;s theme variables, such as <InlineCode>--primary</InlineCode>, and install beside your{" "}
              <InlineCode>components/ui</InlineCode>, so you can switch one component at a time.
            </Perk>
            <Perk name="Phones get sheets">A dialog sits centered on a wide screen and turns into a bottom sheet you can drag away on a phone.</Perk>
            <Perk name="Motion, minus the luggage">Motion is CSS, reduced motion included, so your components travel light.</Perk>
            <Perk name="Tests, if you want them">
              {claim("Its tests and stories are an optional", {
                source: { test: "scripts/registry.test.mjs::each component has an opt-in -tests item with its tests, type tests, stories and spec" },
                verify: { testExists: "scripts/registry.test.mjs::each component has an opt-in -tests item with its tests, type tests, stories and spec" },
              })}{" "}
              <InlineCode>-tests</InlineCode>{" "}
              {claim("item that never changes your test tools' versions.", {
                source: { test: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" },
                verify: { testExists: "scripts/registry.test.mjs::devDependencies are named without a version, so the CLI installs it only when the app lacks it and never changes a version the app has" },
              })}
            </Perk>
            <Perk name="Agents read the manual too">
              <Link href={href("/llms.txt")} tone="secondary" inline>
                llms.txt
              </Link>{" "}
              {claim("lists every item and the commands that add it, so your coding agent installs without guessing.", {
                source: { file: "scripts/registry.mts" },
                verify: { fileLine: "site/llms.txt", pattern: "scripts/registry\\.mts lists every item here" },
              })}
            </Perk>
          </ul>
          <div className="mt-8">
            <Button href={href("/docs/switching-from-shadcn/")} variant="outline" tone="secondary">
              Switching from shadcn
            </Button>
          </div>
        </div>
        <ol className="m-0 grid list-none gap-10 p-0">
          <Step number={0} title="Set up shadcn once">
            <p className={small}>
              {claim("In an app with Tailwind CSS v4", { source: { file: "test/install-fixture/package.json" }, verify: { fileLine: "test/install-fixture/package.json", pattern: '"tailwindcss": "\\^4\\.' } })} and an{" "}
              <InlineCode>@/*</InlineCode> path alias. <InlineCode>--base base</InlineCode> because Ouro HX is built on Base UI; skip <InlineCode>-t</InlineCode> in an
              existing app.
            </p>
            <Command command="npx shadcn@latest init --base base --preset nova --yes --no-monorepo" />
            <p className={small}>
              Then add the base tokens, once per app.{" "}
              {claim("From v0.8.0 it is the only add that writes to your stylesheet, so later adds leave it alone.", {
                source: { spec: "https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0" },
                verify: [
                  { urlOk: "https://github.com/ourostack/ouro-ui/releases/tag/v0.8.0" },
                  { testExists: "scripts/registry.test.mjs::only ouro-base, ouro-plain and ouro-theme touch the app's stylesheet, and no other item installs them" },
                ],
              })}
            </p>
            <Command command={`npx shadcn@latest add ourostack/ouro-ui/ouro-base#${latestRelease}`} />
          </Step>
          <Step number={1} title="Add a component from GitHub">
            <Command command={`npx shadcn@latest add ourostack/ouro-ui/sheet#${latestRelease}`} />
            <p className={small}>
              {claim("The tag pins the newest release.", {
                source: { file: "scripts/latest-release.mjs" },
                verify: { testExists: "scripts/workflows.test.mjs::Scheduled install installs GitHub's newest release and checks the site names it" },
              })}{" "}
              {claim("Without it the install fails: main has no registry.json.", {
                source: { file: ".gitignore" },
                verify: { testExists: "scripts/registry.test.mjs::main commits no registry.json, and a release commit adds it, so only a release tag installs from GitHub" },
              })}
            </p>
          </Step>
          <Step number={2} title="Or add the @ouro namespace once">
            <p className={small}>
              {claim("It serves the newest release.", {
                source: { file: ".github/workflows/pages.yml" },
                verify: { testExists: "scripts/workflows.test.mjs::Pages names GitHub's newest release before it builds, whatever main's package.json says" },
              })}{" "}
              Put this in <InlineCode>components.json</InlineCode>:
            </p>
            <CodeBlock code={namespace} wrap />
            <Command command="npx shadcn@latest add @ouro/ouro-base @ouro/sheet" />
          </Step>
        </ol>
      </Container>
    </section>
  );
}

/** The island's content: Ouro AX, then the install steps. "Agents read the types" (Agents) is on /hx/. */
export default function HomeReference(): JSX.Element {
  return (
    <div id="reference">
      <OuroAx />
      <InstallSteps />
    </div>
  );
}
