import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";

import { checksThisFolder, HINTS, isOwnConfig, LABELS, type Finding } from "../../registry/ouro/check/run.ts";
import { repositoryIssues, repositoryOf, type Walk } from "../../registry/ouro/check/repository-check.ts";
import { browser, dir, fixtures, playwrightModule, run, site } from "./kit.mts";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

// A repository as the rules read it: its tracked files, by path.
const issuesOf = (files: Record<string, string>, pages = false, config?: string) => repositoryIssues({ files: Object.keys(files), read: (file) => files[file]! }, pages, config);
const rulesOf = (files: Record<string, string>, pages = false) => issuesOf(files, pages).map(({ rule, element }) => `${rule} ${element}`);

const iphone = { "App.xcodeproj/project.pbxproj": 'SDKROOT = iphoneos;\nTARGETED_DEVICE_FAMILY = "1,2";' };
const walk = (surface: Walk["surface"], walked: string[]): Walk => ({
  surface,
  flow: "the first run",
  seats: { "a new person": "found the button", "someone on the largest text": "the title wrapped; shortened it", "a bad actor": "cannot see another person's page" },
  copy: [{ where: "the button", candidates: ["Go", "Start", "Begin"], chosen: "Start" }],
  walked,
});
const config = (...walks: unknown[]) => JSON.stringify({ walks });

describe("Ouro check's repository rules", () => {
  test("an iPhone app with no fold layout and no iPhone Duo run in CI is found, and the finding says which is missing", () => {
    const bare = issuesOf({ ...iphone, "App/Home.swift": "struct Home: View {}" }).find((i) => i.rule === "no-duo-layout")!;
    assert.equal(bare.element, "iPhone app (App.xcodeproj/project.pbxproj)");
    assert.match(bare.detail, /no fold layout in its Swift/);
    assert.match(bare.detail, /no workflow in \.github\/workflows runs it on an iPhone Duo/);

    const laidOut = issuesOf({ ...iphone, "App/Home.swift": "OuroFoldReader { posture in Home(posture) }" }).find((i) => i.rule === "no-duo-layout")!;
    assert.doesNotMatch(laidOut.detail, /no fold layout/);
    assert.match(laidOut.detail, /no workflow/);

    const run = issuesOf({ ...iphone, "App/Home.swift": "struct Home: View {}", ".github/workflows/duo-tour.yml": "name: Duo tour\n# boots an iPhone Duo" }).find((i) => i.rule === "no-duo-layout")!;
    assert.match(run.detail, /no fold layout/);
    assert.doesNotMatch(run.detail, /no workflow/);
  });

  test("a fold layout (OuroFoldReader, OuroFoldPosture or a hinge) with a Duo run in CI passes, and a test's or a comment-free onboarding step's word duo is no layout", () => {
    const ci = { ".github/workflows/duo.yml": "uses: ourostack/ouro-ui-apple/.github/workflows/duo-tour.yml@v1" };
    for (const swift of ["OuroFoldReader { _ in }", "let posture: OuroFoldPosture", "// The spread follows the hinge.\nlet hingeX = 0"])
      assert.deepEqual(rulesOf({ ...iphone, "App/Home.swift": swift, ...ci }).filter((r) => r.startsWith("no-duo-layout")), [], swift);
    // poopalz: "duo" is a pair of friends there, and a fold layout written only in a test lays nothing out.
    for (const files of [{ "App/Onboarding.swift": "case .duo: DuoStep()" }, { "AppTests/FoldTests.swift": "OuroFoldReader {}" }, { "Tests/AppTests/Fold.swift": "hinge" }])
      assert.equal(rulesOf({ ...iphone, ...files, ...ci }).filter((r) => r.startsWith("no-duo-layout")).length, 1, Object.keys(files)[0]);
    // Any of the words a Duo run uses names one.
    for (const yml of ["name: iPhone Duo", "run: swift run ouro-devicehub pose half-open", "run: xcrun devicectl # DeviceHub"])
      assert.deepEqual(rulesOf({ ...iphone, "App/Home.swift": "hinge", ".github/workflows/x.yaml": yml }).filter((r) => r.startsWith("no-duo-layout")), [], yml);
  });

  test("an iPhone app is an Xcode project or XcodeGen file that builds for iPhone: a Mac app, an iPad-only app, a kit's example and a repository with no app are not", () => {
    const duo = (files: Record<string, string>) => rulesOf(files).filter((r) => r.startsWith("no-duo-layout"));
    assert.deepEqual(duo({ "project.yml": "targets:\n  Poopalz:\n    type: application\n    platform: iOS" }), ["no-duo-layout iPhone app (project.yml)"]);
    assert.deepEqual(duo({ "project.yml": 'settings:\n  TARGETED_DEVICE_FAMILY: "1"' }), ["no-duo-layout iPhone app (project.yml)"]);
    assert.deepEqual(duo({ "project.yml": "supportedDestinations: [iOS, macOS]" }), ["no-duo-layout iPhone app (project.yml)"]);
    assert.deepEqual(duo({ "Mac.xcodeproj/project.pbxproj": "SDKROOT = macosx;" }), []);
    assert.deepEqual(duo({ "Pad.xcodeproj/project.pbxproj": "SDKROOT = iphoneos;\nTARGETED_DEVICE_FAMILY = 2;" }), []);
    assert.deepEqual(duo({ "project.yml": "platform: macOS" }), []);
    assert.deepEqual(duo({ "Examples/Gallery/project.yml": "platform: iOS", "Templates/App/App.xcodeproj/project.pbxproj": "SDKROOT = iphoneos;" }), []);
    assert.deepEqual(duo({ "package.json": "{}" }), []);
    // One finding an app, however many projects build it.
    assert.equal(duo({ ...iphone, "project.yml": "platform: iOS" }).length, 1);
  });

  test("an app whose Ouro Feel tests never call look() is found with the tests named, and one call in any of them passes", () => {
    const app = { "project.yml": "platform: iOS" };
    const feel = (files: Record<string, string>) => issuesOf(files).filter((i) => i.rule === "no-feel-look");
    // As drift-remote's tests were: two of look()'s checks by name, and none of the rest.
    const single = "import OuroFeel\nimport OuroFeelCore\nfeel.expect(feel.clearOfChrome())\nfeel.expect(feel.wordsAreWhole())";
    const [found, ...more] = feel({ ...app, "AppUITests/FeelUITests.swift": single, "AppUITests/DuoUITests.swift": single });
    assert.deepEqual(more, []);
    assert.equal(found!.element, "iPhone app (project.yml)");
    assert.equal(found!.detail, "its Ouro Feel tests (AppUITests/DuoUITests.swift, AppUITests/FeelUITests.swift) never call look(), so a check of that kind Ouro Feel adds never runs on it");

    for (const call of ["feel.expect(feel.look())", "onEveryScreen { $0.expect($0.look()) }", "for result in feel.look(on: panel, floating: ignoring) {"])
      assert.deepEqual(feel({ ...app, "AppUITests/FeelUITests.swift": single, "AppUITests/DuoUITests.swift": `import OuroFeel\n${call}` }), [], call);
    // A helper beside them may leave the import to another file.
    assert.deepEqual(feel({ ...app, "AppUITests/FeelUITests.swift": single, "AppUITests/Screens.swift": "feel.expect(feel.look())" }), []);

    // A comment runs nothing, and another type's look() is not Feel's.
    for (const other of ["// feel.expect(feel.look())", "/* feel.look()\n   later */", "Self.look(pixels)", "camera.look(at: target)", 'print("feel.look()")'])
      assert.equal(feel({ ...app, "AppUITests/FeelUITests.swift": `${single}\n${other}` }).length, 1, other);
    assert.equal(feel({ ...app, "AppUITests/FeelUITests.swift": single, "AppTests/FolderTests.swift": "await phone.folder.look()" }).length, 1);

    // The import can name its access level, a string that holds comment marks hides no call, and an extension of
    // OuroFeel calls look() on itself.
    assert.equal(feel({ ...app, "AppUITests/FeelUITests.swift": single.replace("import OuroFeel\n", "internal import OuroFeel\n") }).length, 1);
    for (const call of ['open("https://x"); feel.expect(feel.look())', 'let a = "image/*"\nfeel.expect(feel.look())\nlet b = "*/*"', "extension OuroFeel {\n  func page() { expect(look()) }\n}"])
      assert.deepEqual(feel({ ...app, "AppUITests/FeelUITests.swift": `${single}\n${call}` }), [], call);

    // A Mac app runs look() too. No Feel walk and a unit test of a shape are left alone.
    assert.equal(feel({ "project.yml": "platform: macOS", "UITests/FeelTests.swift": single })[0]!.element, "app (project.yml)");
    // With no project tracked, the finding names the test.
    assert.equal(feel({ "UITests/FeelTests.swift": single })[0]!.element, "app (UITests/FeelTests.swift)");
    assert.deepEqual(feel({ ...app, "AppUITests/HomeUITests.swift": "import XCTest" }), []);
    assert.deepEqual(feel({ ...app, "AppTests/WheelTests.swift": "import OuroFeelCore" }), []);
  });

  test("a check every app has to call for itself is found with its line where an iPhone app's Feel tests lack it, and a call or a reason passes", () => {
    const lines = [{ call: "keepsMoving", line: "For each panel: `feel.expect(feel.keepsMoving(…))`" }];
    const found = (project: string, test: string) => {
      const files: Record<string, string> = { "project.yml": `platform: ${project}`, "UITests/FeelTests.swift": test };
      return repositoryIssues({ files: Object.keys(files), read: (file) => files[file]! }, false, undefined, lines).filter((i) => i.rule === "no-feel-look");
    };
    const looks = "import OuroFeel\nfeel.expect(feel.look())\n";
    assert.deepEqual(found("iOS", looks), [{ rule: "no-feel-look", element: "iPhone app (project.yml)", detail: "its Ouro Feel tests never call keepsMoving(), which look() can't run for it. For each panel: `feel.expect(feel.keepsMoving(…))`" }]);
    for (const passes of ['feel.expect(feel.keepsMoving("drawer", whenPressing: "close") { open() })', "onEveryPanel { $0.expect($0.keepsMoving(name) {}) }", "// No feel.keepsMoving: nothing here slides."])
      assert.deepEqual(found("iOS", looks + passes), [], passes);
    for (const lacks of ["// feel.keepsMoving(panel)", "// No feel.keepsMoving:", "func keepsMoving() {}"]) assert.equal(found("iOS", looks + lacks).length, 1, lacks);
    // The call is iPhone and iPad only, and an app with no Feel tests is another finding.
    assert.deepEqual(found("macOS", looks), []);
    assert.deepEqual(found("iOS", "import XCTest"), []);
    // A Mac app's Feel tests are no reason to ask the iPhone app beside it, and its own tests in another folder are.
    const beside = (tests: string) => {
      const files: Record<string, string> = { "ios/App.xcodeproj/project.pbxproj": "SDKROOT = iphoneos;", "mac/project.yml": "platform: macOS", [tests]: looks };
      return repositoryIssues({ files: Object.keys(files), read: (file) => files[file]! }, false, undefined, lines).filter((i) => i.rule === "no-feel-look").length;
    };
    assert.deepEqual([beside("mac/UITests/F.swift"), beside("ios/UITests/F.swift"), beside("UITests/F.swift")], [0, 1, 1]);
  });

  test("each surface people or agents use is found where the repository shows it: an app, a site, an email, a command-line tool and an MCP server", () => {
    const where = (files: Record<string, string>, pages = false) => rulesOf(files, pages).filter((r) => r.startsWith("no-walk")).map((r) => r.slice("no-walk ".length));
    assert.deepEqual(where({ "Mac.xcodeproj/project.pbxproj": "SDKROOT = macosx;" }), ["app (Mac.xcodeproj/project.pbxproj)"]);
    assert.deepEqual(where({ "app/src/main/AndroidManifest.xml": "<manifest/>" }), ["app (app/src/main/AndroidManifest.xml)"]);
    assert.deepEqual(where({ "sites/com/wrangler.toml": "name = 'com'" }), ["site (sites/com/wrangler.toml)"]);
    assert.deepEqual(where({ "wrangler.jsonc": "{}" }), ["site (wrangler.jsonc)"]);
    assert.deepEqual(where({ "site/index.html": "" }), ["site (site/index.html)"]);
    assert.deepEqual(where({ "ouro-check.json": "{}" }), []);
    assert.deepEqual(where({ "README.md": "" }, true), ["site (the pages this run checked)"]);
    assert.deepEqual(where({ "package.json": '{"bin":{"tool":"cli.js"}}' }), ["command-line tool (package.json)"]);
    assert.deepEqual(where({ "Package.swift": '.executableTarget(name: "tool")' }), ["command-line tool (Package.swift)"]);
    assert.deepEqual(where({ "Cargo.toml": '[[bin]]\nname = "tool"' }), ["command-line tool (Cargo.toml)"]);
    assert.deepEqual(where({ "pyproject.toml": '[project.scripts]\ntool = "tool:main"' }), ["command-line tool (pyproject.toml)"]);
    assert.deepEqual(where({ "package.json": '{"dependencies":{"@modelcontextprotocol/sdk":"1"}}' }), ["MCP server (package.json)"]);
    assert.deepEqual(where({ "src/mcp.ts": "" }), ["MCP server (src/mcp.ts)"]);
    assert.deepEqual(where({ "api/src/mcp/tools.ts": "" }), ["MCP server (api/src/mcp/tools.ts)"]);
    assert.deepEqual(where({ "Sources/mcp-server/main.swift": "" }), ["MCP server (Sources/mcp-server/main.swift)"]);
    assert.deepEqual(where({ "package.json": '{"devDependencies":{"resend":"4"}}' }), ["email (package.json)"]);
    assert.deepEqual(where({ "api/wrangler.toml": "[[send_email]]\nname = 'MAIL'" }), ["site (api/wrangler.toml)", "email (api/wrangler.toml)"]);
    assert.deepEqual(where({ "src/emails/welcome.tsx": "" }), ["email (src/emails/welcome.tsx)"]);
    // Every place counts, the first three by name, so the finding shows what was read as the surface.
    assert.deepEqual(where({ "api/wrangler.toml": "", "sites/com/wrangler.toml": "", "sites/org/wrangler.toml": "" }), ["site (api/wrangler.toml, sites/com/wrangler.toml, sites/org/wrangler.toml)"]);
    assert.deepEqual(where({ "mcp/a.ts": "", "mcp/b.ts": "", "mcp/c.ts": "", "mcp/d.ts": "", "mcp/e.ts": "", "package.json": '{"dependencies":{"@modelcontextprotocol/sdk":"1"}}' }), ["MCP server (package.json, mcp/a.ts, mcp/b.ts and 3 more)"]);
    // What a repository only tests with, keeps as a fixture or vendors is no surface of its own, and neither is a broken manifest.
    assert.deepEqual(where({ "test/fixture/package.json": '{"bin":"x"}', "fixtures/app/wrangler.toml": "", "node_modules/x/package.json": '{"bin":"x"}', "src/mcp.test.ts": "", "docs/mcp.md": "", "package.json": "{", "tools/package.json": "[1]", "lib/package.json": '{"name":"lib"}' }), []);
  });

  test("a surface passes with a walk in any tracked ouro-check.json: three seats, three candidates for a piece of copy with one chosen, and a real walk", () => {
    const shot = { "docs/walks/home.png": "" };
    const walked = (files: Record<string, string>) => rulesOf(files).filter((r) => r.startsWith("no-walk"));
    assert.deepEqual(walked({ "wrangler.toml": "", "ouro-check.json": config(walk("site", ["docs/walks/home.png"])), ...shot }), []);
    // A walk another folder's config records counts, and a config that is not JSON, or lists no walks, records none.
    assert.deepEqual(walked({ "wrangler.toml": "", "sites/com/ouro-check.json": config(walk("site", ["docs/walks/home.png"])), "ouro-check.json": "{", ...shot }), []);
    assert.equal(walked({ "wrangler.toml": "", "ouro-check.json": '{"walks":"docs/walks"}' }).length, 1);
    assert.equal(walked({ "wrangler.toml": "", "ouro-check.json": "null" }).length, 1);
    // The run's own config counts under any name, read once when it is also a tracked ouro-check.json.
    assert.deepEqual(issuesOf({ "wrangler.toml": "", "checks.json": config(walk("site", ["docs/walks/home.png"])), ...shot }, false, "checks.json"), []);
    assert.deepEqual(issuesOf({ "wrangler.toml": "", "ouro-check.json": config({ ...walk("site", []), flow: "once" }) }, false, "ouro-check.json").length, 1);
    // A walk of another surface is not this one's.
    assert.deepEqual(walked({ "package.json": '{"bin":"x"}', "ouro-check.json": config(walk("site", ["docs/walks/home.png"])), ...shot }), ["no-walk command-line tool (package.json)"]);
    // An app, a site and an email are walked on screen; a command-line tool and an MCP server by an agent, on the record.
    assert.deepEqual(walked({ ...iphone, "ouro-check.json": config(walk("app", ["shots/duo.jpeg"])), "shots/duo.jpeg": "" }).filter((r) => r.includes(" app ")), []);
    assert.deepEqual(walked({ "src/emails/a.tsx": "", "ouro-check.json": config(walk("site", ["a.mp4"]), walk("email", ["a.mp4"])), "a.mp4": "" }), []);
    assert.deepEqual(walked({ "package.json": '{"bin":"x"}', "src/mcp.ts": "", "ouro-check.json": config(walk("cli", ["walks/job.md"]), walk("mcp", ["walks/session.jsonl"])), "walks/job.md": "", "walks/session.jsonl": "" }), []);
  });

  test("a walk that is not one is found, with what it lacks: too few seats, too few candidates, no choice, no file, the wrong kind of file, or only tests", () => {
    const detail = (entry: unknown, extra: Record<string, string> = {}) => {
      const found = issuesOf({ "package.json": '{"bin":"x"}', "ouro-check.json": config(entry), "walks/job.md": "", "walks/shot.png": "", "src/cli.test.ts": "", ...extra }).filter((i) => i.rule === "no-walk");
      assert.equal(found.length, 1);
      assert.equal(found[0]!.element, "command-line tool (package.json)");
      return found[0]!.detail;
    };
    const good = walk("cli", ["walks/job.md"]);
    assert.match(detail({ ...good, seats: { "the calling agent": "ok", "a confused agent": " " } }), /its walk "the first run" in ouro-check\.json looks from 1 seat, not at least three/);
    assert.match(detail({ ...good, seats: ["a", "b", "c"] }), /looks from 0 seats/);
    assert.match(detail({ ...good, seats: undefined }), /looks from 0 seats/);
    assert.match(detail({ ...good, copy: [] }), /keeps no piece of copy/);
    assert.match(detail({ ...good, copy: "Start" }), /keeps no piece of copy/);
    assert.match(detail({ ...good, copy: [{ where: "the error", candidates: ["a", "b", "b"], chosen: "a" }] }), /has 2 candidates for the error, not at least three/);
    assert.match(detail({ ...good, copy: [{ where: "the error", candidates: "a", chosen: "a" }] }), /has 0 candidates for the error/);
    assert.match(detail({ ...good, copy: [{ candidates: ["a", "b", "c"], chosen: "d" }] }), /chose none of its candidates for a piece of copy/);
    assert.match(detail({ ...good, copy: [null] }), /has 0 candidates for a piece of copy/);
    assert.match(detail({ ...good, walked: [] }), /names no transcript of an agent doing a real job/);
    assert.match(detail({ ...good, walked: "walks/job.md" }), /names no transcript/);
    assert.match(detail({ ...good, walked: ["walks/gone.md"] }), /names walks\/gone\.md, which the repository does not track/);
    assert.match(detail({ ...good, walked: [7] }), /names 7, which the repository does not track/);
    assert.match(detail({ ...good, walked: ["walks/shot.png"] }), /names no transcript of an agent doing a real job/);
    assert.match(detail({ ...good, walked: ["src/cli.test.ts"] }), /names only tests \(src\/cli\.test\.ts\); a test is not a walk/);
    assert.match(detail({ ...good, flow: 3, walked: [] }), /its walk in ouro-check\.json names no transcript/);
    // Every lack of a walk is said at once, and an entry that is no object is no walk.
    assert.match(detail({ surface: "cli" }), /looks from 0 seats, not at least three; keeps no piece of copy; names no transcript/);
    assert.match(detail("cli"), /no ouro-check\.json records a walk of this command-line tool/);
    // A screen's walk is a picture or a recording of it.
    const screen = issuesOf({ "wrangler.toml": "", "ouro-check.json": config(walk("site", ["walks/job.md"])), "walks/job.md": "" }).find((i) => i.rule === "no-walk")!;
    assert.match(screen.detail, /names no screenshot or recording/);
    // One good walk of a surface does not hide a broken one beside it.
    assert.match(detail({ ...good, flow: "the second run", walked: [] }, { "sites/ouro-check.json": config(good) }), /its walk "the second run" in ouro-check\.json names no transcript/);
  });

  test("each rule has a label and a hint that says how to fix it and where the steps are", () => {
    assert.equal(LABELS["no-duo-layout"], "no iPhone Duo layout");
    assert.equal(LABELS["no-feel-look"], "Ouro Feel runs without look()");
    assert.equal(LABELS["no-walk"], "no walked evidence");
    assert.match(HINTS["no-duo-layout"]!, /OuroFoldReader.*duo-tour.*https:\/\/ui\.ouroboros\.bot\/apple\/start\/#iphone-duo/);
    assert.match(HINTS["no-feel-look"]!, /feel\.expect\(feel\.look\(\)\).*https:\/\/ui\.ouroboros\.bot\/docs\/guardrails\/#look-at-your-screens-with-ouro-feel/);
    assert.match(HINTS["no-walk"]!, /three seats.*three candidates.*"walks".*https:\/\/ui\.ouroboros\.bot\/docs\/guardrails\/#walked-evidence/);
    // The entry the hint shows is one the rule accepts, so an agent that copies its shape passes.
    const shown = JSON.parse(/An entry, [^{]*(\{.*\})\. Format:/.exec(HINTS["no-walk"]!)![1]!) as Walk;
    const files = { "wrangler.toml": "", "ouro-check.json": config(shown), [shown.walked[0]!]: "" };
    assert.deepEqual(rulesOf(files), []);
    assert.deepEqual(rulesOf({ ...files, "ouro-check.json": "{}" }), ["no-walk site (wrangler.toml)"]);
  });

  // A repository on disk, with everything committed to its index.
  const repository = (name: string, files: Record<string, string>) => {
    const root = dir(name);
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    execFileSync("git", ["init", "-q"], { cwd: root });
    execFileSync("git", ["add", "-A"], { cwd: root });
    return root;
  };

  test("repositoryOf reads a folder that is a repository's root by its tracked files, and nothing else", () => {
    const root = repository("tracked", { "package.json": '{"bin":"x"}', "sub/a.txt": "a" });
    writeFileSync(join(root, "untracked.txt"), "");
    const repo = repositoryOf(root)!;
    assert.deepEqual(repo.files.sort(), ["package.json", "sub/a.txt"]);
    assert.equal(repo.read("sub/a.txt"), "a");
    // A tracked file that is gone from disk reads as empty.
    assert.equal(repo.read("gone.txt"), "");
    assert.equal(repositoryOf(join(root, "sub")), null);
    // A folder with a .git that git cannot read is no repository.
    const broken = dir("broken");
    writeFileSync(join(broken, ".git"), "gitdir: /nowhere");
    assert.equal(repositoryOf(broken), null);
  });

  test("the repository command reports both findings with their fixes and exits 3, passes a repository that has the evidence, and a waiver with a reason lets a finding through", async () => {
    const poopalz = repository("poopalz", { "project.yml": "platform: iOS", "Poopalz/Home.swift": "struct Home {}", "sites/com/wrangler.toml": "" });
    const failing = await run(["repository"], { cwd: poopalz });
    assert.equal(failing.code, 3);
    assert.match(failing.out, /no iPhone Duo layout, iPhone app \(project\.yml\) \(no fold layout in its Swift.*\): read the fold with OuroFoldReader/);
    assert.match(failing.out, /no walked evidence, app \(project\.yml\) \(no ouro-check\.json records a walk of this app\): look at it from at least three seats/);
    // The fix is said once a rule, on its first finding.
    assert.match(failing.out, /\n✗ no walked evidence, site \(sites\/com\/wrangler\.toml\) \(no ouro-check\.json records a walk of this site\)\n/);
    assert.match(failing.out, /3 finding\(s\), 3 gated/);

    // The folder may be named, and the summary goes to the job's summary too.
    const summary = join(dir("summary"), "summary.md");
    const named = await run(["repository", poopalz], { env: { GITHUB_STEP_SUMMARY: summary } });
    assert.equal(named.code, 3);
    assert.match(readFileSync(summary, "utf8"), /### Ouro check: the repository\n\n- ✗ no iPhone Duo layout, iPhone app/);

    writeFileSync(join(poopalz, "waivers.json"), JSON.stringify({ waive: { "**": { "no-walk": "Walks are under way (#1)." } }, known: { "no-duo-layout": [issuesOf({ "project.yml": "platform: iOS" })[0]!.detail] } }));
    const waived = await run(["repository", "--config", "waivers.json"], { cwd: poopalz });
    assert.equal(waived.code, 0);
    assert.match(waived.out, /3 finding\(s\), 0 gated/);
    assert.match(waived.out, /· no iPhone Duo layout/);

    const fine = repository("fine", { "package.json": '{"bin":"x"}', "ouro-check.json": config(walk("cli", ["walks/job.md"])), "walks/job.md": "a transcript" });
    const passing = await run(["repository"], { cwd: fine, env: { GITHUB_STEP_SUMMARY: summary } });
    assert.equal(passing.code, 0);
    assert.match(passing.out, /0 finding\(s\), 0 gated/);
    assert.match(readFileSync(summary, "utf8"), /### Ouro check: the repository\n\nNothing found\.\n$/);

    // A folder that is no repository's root is a usage error that names the fix.
    const none = await run(["repository", dir("none")]);
    assert.equal(none.code, 2);
    assert.match(none.err, /is not the root of a Git repository/);
    const bad = await run(["repository", "--config", "missing.json"], { cwd: fine });
    assert.equal(bad.code, 2);
    assert.match(bad.err, /missing\.json/);
  });

  test("a check of an address on the web, run from a repository's root, leaves that repository unread: only a built folder or an address on this machine is the folder's own work", async () => {
    assert.equal(checksThisFolder(["https://ui.ouroboros.bot/"]), false);
    assert.equal(checksThisFolder(["https://ui.ouroboros.bot/", "http://example.test:8080/docs/"]), false);
    for (const local of ["dist", "/tmp/site/dist", "http://localhost:5174", "http://127.0.0.1:4173/docs/", "http://[::1]:3000/", "https://app.localhost/"]) assert.equal(checksThisFolder([local]), true, local);
    assert.equal(checksThisFolder(["https://ui.ouroboros.bot/", "dist"]), true);

    // The whole run, from an iPhone app's root: the address names no host that exists, so the report holds what the
    // check found of that address (it does not answer) and nothing about the folder the check ran in.
    const root = repository("remote-target", { "project.yml": "platform: iOS" });
    const env = { PLAYWRIGHT_MODULE: playwrightModule, BROWSER_EXECUTABLE: browser };
    await run(["http://ouro-check.invalid/", "--sizes", "390x844", "--themes", "light", "--no-axe", "--no-measured", "--out", "out"], { cwd: root, env });
    const { findings } = JSON.parse(readFileSync(join(root, "out/report.json"), "utf8")) as { findings: Finding[] };
    assert.ok(findings.length > 0);
    assert.deepEqual(findings.filter((f) => f.site === "repository" || f.rule === "no-duo-layout" || f.rule === "no-walk"), []);
  });

  test("a check run with a config kept outside the repository's root and .github, such as a fixture's, leaves the repository unread: its waivers are not the repository's", async () => {
    for (const own of ["ouro-check.json", ".github/ouro-check.json"]) assert.equal(isOwnConfig(own), true, own);
    for (const other of ["test/fixture/ouro-check.json", "../temp/ouro-check.json", ".github/checks/ouro-check.json"]) assert.equal(isOwnConfig(other), false, other);

    const pages = site("fixture-pages", { "index.html": readFileSync(join(fixtures, "overlap-pass.html"), "utf8") });
    const root = repository("with-fixture", { "project.yml": "platform: iOS", "test/fixture/ouro-check.json": "{}" });
    const env = { PLAYWRIGHT_MODULE: playwrightModule, BROWSER_EXECUTABLE: browser };
    const fixture = await run([pages, "--config", "test/fixture/ouro-check.json", "--sizes", "390x844", "--themes", "light", "--no-axe", "--no-measured", "--out", "out"], { cwd: root, env });
    assert.equal(fixture.code, 0);
    assert.deepEqual((JSON.parse(readFileSync(join(root, "out/report.json"), "utf8")) as { findings: Finding[] }).findings, []);
  });

  test("a check of pages run from a repository's root reports its repository findings in the same report, once, in the first shard, and a waiver holds them", async () => {
    const pages = site("repo-pages", { "index.html": readFileSync(join(fixtures, "overlap-pass.html"), "utf8") });
    const root = repository("with-pages", { "project.yml": "platform: iOS" });
    const env = { PLAYWRIGHT_MODULE: playwrightModule, BROWSER_EXECUTABLE: browser };
    const fast = ["--sizes", "390x844", "--themes", "light", "--no-axe", "--no-measured"];
    const first = await run([pages, ...fast, "--out", "out", "--shard", "1/2"], { cwd: root, env });
    assert.equal(first.code, 3);
    const found = (JSON.parse(readFileSync(join(root, "out/report.json"), "utf8")) as { findings: Finding[] }).findings.filter((f) => f.site === "repository");
    assert.deepEqual(found.map((f) => `${f.page} ${f.rule} ${f.element} ${f.gated}`), [
      "/ no-duo-layout iPhone app (project.yml) true",
      "/ no-walk app (project.yml) true",
      "/ no-walk site (the pages this run checked) true",
    ]);
    // Listed once, under no size, before the pages' own.
    assert.match(first.out, /^✗ repository \/: 3\n {2}✗ no-duo-layout · iPhone app \(project\.yml\) · .+\n {2}✗ no-walk · app \(project\.yml\) · /);
    assert.equal(first.out.split("no-duo-layout · ").length, 2, first.out);
    const second = await run([pages, ...fast, "--out", "out-2", "--shard", "2/2"], { cwd: root, env });
    assert.deepEqual((JSON.parse(readFileSync(join(root, "out-2/report.json"), "utf8")) as { findings: Finding[] }).findings.filter((f) => f.site === "repository"), []);
    assert.equal(second.code, 0);

    writeFileSync(join(root, "ouro-check.json"), JSON.stringify({ waive: { "/": { "no-duo-layout": "An iPad drawing app (#2).", "no-walk": "Walks are under way (#1)." } } }));
    const waived = await run([pages, ...fast, "--out", "out-3"], { cwd: root, env });
    assert.equal(waived.code, 0);
    assert.match(waived.out, /^✗ repository \/: 3\n {2}· no-duo-layout · .+ \(waived, known or only reported\)$/m);
    assert.match(readFileSync(join(root, "out-3/summary.md"), "utf8"), /· \| `repository \/` \| no iPhone Duo layout \| iPhone app \(project\.yml\)/);
    // Waived, it no longer fails, and the run still says what the repository owes, with the fix once a rule.
    assert.match(waived.out, /Still owed by this repository \(waived or known, so it does not fail\):\n· no iPhone Duo layout, iPhone app \(project\.yml\) \([^\n]*: read the fold with OuroFoldReader/);
    assert.equal(waived.out.match(/· no walked evidence, /g)?.length, 2);
    assert.doesNotMatch(second.out, /Still owed/);
  });
});
