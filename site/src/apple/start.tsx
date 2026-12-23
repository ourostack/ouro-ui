import type { JSX } from "react";
import { Hero } from "@/registry/ouro/components/ouro/hero/hero";
import { claim } from "@/registry/ouro/lib/ouro/claims";
import { CodeBlock, Command } from "../components/code";
import { href } from "../paths";
import { Container } from "../components/container";
import kit from "./kit.json";
import { Loop } from "./loop";
import { StoryOpener } from "../components/story-world";
import { AppleBand, AppleMenu, NextPage } from "./shell";

const FIRST_SCREEN = `import OuroHX

@main
struct MyApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView().ouroTheme(.pearl)
        }
    }
}

struct ContentView: View {
    @Environment(\\.ouroColors) private var colors
    @Environment(\\.ouroTheme) private var theme
    @State private var saved = false

    var body: some View {
        Button(saved ? "Saved" : "Save") { saved.toggle() }
            .foregroundStyle(colors.primaryForeground)
            .padding()
            .background(colors.primary, in: .rect(cornerRadius: theme.radius(.lg)))
            .buttonStyle(.ouroPress)
            .ouroAnimation(.spring, value: saved)
            .ouroHaptic(.checked, trigger: saved)
    }
}`;

const FOLD_LAYOUT = `import OuroHX

struct CookStep: View {
    var body: some View {
        OuroFoldReader { posture, _ in
            switch posture {
            // Half-open,
            // like a laptop
            case .tabletop(let split):
                VStack(spacing: split.fold.height) {
                    Step().frame(height: split.first.height)
                    Controls().frame(height: split.second.height)
                }
            // Open wide,
            // like a book
            case .book(let split):
                HStack(spacing: split.fold.width) {
                    Ingredients().frame(width: split.first.width)
                    Step().frame(width: split.second.width)
                }
            // Closed or a
            // plain phone
            default:
                OnePage()
            }
        }
    }
}`;

const DUO_TOUR = `jobs:
  duo:
    uses: ourostack/ouro-ui-apple/.github/workflows/duo-tour.yml@main
    with:
      name: My App
      project: MyApp.xcodeproj
      scheme: MyApp
      only-testing: MyAppUITests/DuoJourneys`;

const DUO_TEST = `import OuroHXTesting

func testCookModeOnATabletop() throws {
    let app = XCUIApplication()
    app.launch()
    let hinge = try OuroDuoHinge()
    try hinge.set(.partiallyOpen)
    XCTAssert(app.buttons["Next step"].isHittable)
    try hinge.shot("cook-mode-tabletop")
}`;

const PRODUCTS = [
  { name: "OuroHX", body: "Components, themes, colours, the spring and curves, haptic moments and fold posture. For your app." },
  { name: "OuroHXTesting", body: "Snapshot tests in light, dark and Increase Contrast, and audit helpers. For your tests." },
  { name: "OuroAX", body: "Outcomes, problems and entity queries, in the shape Ouro AX gives them on the web too. For your app." },
  { name: "OuroAXTesting", body: "The X-ray's checks and reports, and Siri evaluation helpers. For your tests." },
  { name: "ouro-ax-xray", body: "The X-ray itself, for you and for CI." },
  { name: "ouro-ax-skills", body: "The skills linter, also as a build plugin." },
] as const;

/** /apple/start/: the package line, a first screen and the X-ray in CI. */
export default function AppleStart(): JSX.Element {
  return (
    <div id="apple-start" className="apple">
      <AppleMenu current="/apple/start/" />
      <StoryOpener scene="ouro-ui-apple" line="One bench, three screens, one Swift package. Pull up a seat." />
      <Hero
        layout="column"
        eyebrow="Get started"
        title="One line of Swift."
        description={
          <div className="grid gap-3">
            <p>Add the package in Xcode under File, Add Package Dependencies, or put this in your Package.swift:</p>
            <CodeBlock code={kit.packageLine} label="Package.swift" wrap copy />
            <p className="apple-fine">
              {claim("It needs iOS 18 or macOS 15 and Swift 6.1 tools; newer things like the folding hinge and Siri AI switch on by themselves where the OS has them.", {
                source: { spec: "https://github.com/ourostack/ouro-ui-apple/blob/c9a84aff2ec71b92981d70595df3158f7ba2c4d0/Package.swift#L1-L9" },
                verify: [
                  { equals: "site/src/apple/kit.json#requires.iOS", is: "18" },
                  { equals: "site/src/apple/kit.json#requires.swiftTools", is: "6.1" },
                  { urlOk: "https://github.com/ourostack/ouro-ui-apple/blob/c9a84aff2ec71b92981d70595df3158f7ba2c4d0/Package.swift#L1-L9" },
                ],
              })}
            </p>
          </div>
        }
      />

      <AppleBand id="first-screen" eyebrow="Five minutes" title="Your first screen with manners." lede={<p>A theme at the root, then a button that presses, springs and taps from the shared table.</p>}>
        <div className="apple-pair">
          <Loop clip="hx-press" size="sm" caption="What that button does: dips, springs, and turns into Saved." />
          <CodeBlock code={FIRST_SCREEN} label="ContentView.swift" copy />
        </div>
      </AppleBand>

      <AppleBand
        id="iphone-duo"
        eyebrow="From day one"
        title="Lay it out for iPhone Duo."
        lede={<p>An iPhone app runs on the Duo too. Read the fold, give a screen its tabletop and its book, then let CI fold a simulator to prove it.</p>}
      >
        <div className="apple-steps">
          <CodeBlock code={FOLD_LAYOUT} label="1. Read the fold" copy />
          <p className="apple-fine">
            <code>OuroFoldReader</code> hands your screen its posture and the panes on both sides of the fold, so nothing to tap or read sits on the crease.{" "}
            {claim("On a phone that doesn't fold the posture is `.single`, and the same screen draws as one page.", {
              source: { spec: "https://github.com/ourostack/ouro-ui-apple/blob/29d041d01bbba2088fb8990a42d617bb31745eaa/Sources/OuroHX/Fold/OuroFoldReader.swift#L3-L4" },
              verify: [{ urlOk: "https://github.com/ourostack/ouro-ui-apple/blob/29d041d01bbba2088fb8990a42d617bb31745eaa/Sources/OuroHX/Fold/OuroFoldReader.swift#L3-L4" }],
            }).split("`").map((part, index) => index % 2 ? <code key={index}>{part}</code> : part)}
          </p>
          <CodeBlock code={DUO_TEST} label="2. Fold it in a UI test" copy />
          <p className="apple-fine">
            <code>OuroDuoHinge</code> shuts, opens, half-opens and turns the Duo simulator from inside a test, and takes the picture you review.
          </p>
          <CodeBlock code={DUO_TOUR} label="3. Run it in CI: .github/workflows/duo-tour.yml" copy />
          <p className="apple-fine">
            The shared workflow boots an iPhone Duo, opens Xcode's Device Hub and moves the real hinge when your test asks. A test that is skipped fails the run. Call it on main and on
            releases; it needs the Xcode 27 runner.{" "}
            {claim("Ouro check names an iPhone app that has no fold layout or no Duo run, so you hear it from the check before you hear it from a person holding one.", {
              source: { test: "scripts/check/check-repository.test.mts::Ouro check's repository rules > an iPhone app with no fold layout and no iPhone Duo run in CI is found, and the finding says which is missing" },
              verify: [{ testExists: "scripts/check/check-repository.test.mts::Ouro check's repository rules > an iPhone app with no fold layout and no iPhone Duo run in CI is found, and the finding says which is missing" }],
            })}{" "}
            <a className="apple-inline-link" href={href("/docs/guardrails/") + "#an-iphone-app-lays-out-for-iphone-duo"}>
              How the finding reads
            </a>
            .
          </p>
        </div>
      </AppleBand>

      <AppleBand
        id="box"
        eyebrow="In the box"
        title="What you can import."
        lede={
          <p>
            {claim("Since 1.4.0 every corner is a squircle, and OuroCheckbox moves like web Ouro's: its box fills, then its tick draws along its path. OuroCheckboxMark and OuroCheckboxPressStyle draw the same box in an app's own rows.", {
              source: { spec: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.4.0" },
              verify: [
                { urlOk: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.4.0" },
              ],
            })}{" "}
            {claim("Since 1.5.0 an app can give its solid primary buttons its own main-action colours with .ouroAction, as web Ouro's --ouro-action does.", {
                source: [{ spec: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.5.0" }, { file: "registry/ouro/components/ouro/button/button.tsx" }],
                verify: [
                  { urlOk: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.5.0" },
                  { fileLine: "registry/ouro/components/ouro/button/button.tsx", pattern: "\\[--ouro-bg:var\\(--ouro-action,var\\(--primary\\)\\)\\]" },
                ],
              })}
          </p>
        }
      >
        <ul className="apple-products">
          {PRODUCTS.map((product) => (
            <li key={product.name} className="apple-product">
              <code className="apple-product-name">{product.name}</code>
              <span className="apple-product-body">{product.body}</span>
            </li>
          ))}
        </ul>
      </AppleBand>

      <AppleBand
        id="xray"
        eyebrow="In CI"
        title={"Let CI do the\u00a0X-raying."}
        lede={<p>Build your app for the Simulator, then run the X-ray on it. Its exit code fails the job when a claim you care about slips.</p>}
      >
        <div className="apple-steps">
          <Command command={'swift run ouro-ax-xray --app path/to/App.app --commit "$(git rev-parse --short HEAD)" --out report'} />
          <p className="apple-fine">
            The behaviour stage runs your app's queries with AppIntentsTesting in a test bundle; the package's <code>scripts/xray-probe.sh</code> sets that up. For what only
            Siri can answer, write a scenario set and run it on a device with the 27.3 beta.
          </p>
        </div>
      </AppleBand>

      <AppleBand
        id="feel-reins"
        eyebrow="Also in the package"
        title="Feel and Reins."
        lede={
          <p>
            {`Ouro Feel and Ouro Reins ship in ouro-ui-apple ${kit.feelReinsRelease}, as the OuroFeel and OuroReins products, so the package line above includes them.`} Their pages show what they do.{" "}
            {`OuroA2UI ships in ouro-ui-apple ${kit.release} as the OuroA2UI product, for an app where an agent composes UI for a person.`}{" "}
            {claim("Since 1.1.0 it also takes fields, TextField, Checkbox and Select, and a tree that didn't come as A2UI, through ComposedTree, and since 1.2.0 it applies an agent's update to a card it already\u00a0shows.", {
              source: { spec: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.1.0" },
              verify: [
                { urlOk: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.1.0" },
                { urlOk: "https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.2.0" },
              ],
            })}
          </p>
        }
      >
        <ul className="apple-products">
          <li className="apple-product">
            <a className="apple-inline-link" href={href("/apple/feel/")}>
              Ouro Feel
            </a>
            <span className="apple-product-body">Link OuroFeel into your UI test target and walk every screen.</span>
          </li>
          <li className="apple-product">
            <a className="apple-inline-link" href={href("/apple/reins/")}>
              Ouro Reins
            </a>
            <span className="apple-product-body">Link OuroReins into your app's UI-free core and drive it with ls and do.</span>
          </li>
        </ul>
      </AppleBand>

      <Container className="apple-soon">
        <p className="apple-fine">
          The package is{" "}
          <a className="apple-inline-link" href={kit.releaseUrl}>
            ouro-ui-apple {kit.release}
          </a>
          , with docs in its{" "}
          <a className="apple-inline-link" href={kit.repository}>
            README
          </a>
          .
        </p>
      </Container>
      <NextPage current="/apple/start/" />
    </div>
  );
}
