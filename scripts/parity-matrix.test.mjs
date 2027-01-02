import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { appleComponents, claimMatrix, componentMatrix, gapText, gather, gatherApple, pinnedDrift, PAGE, Unreadable, readData, renderMatrix, renderPage, kitClaims, windowsComponents, androidComponents, pieceNames, PIECES } from "./parity-matrix.mjs";
import { scratchDir } from "./scratch.mjs";

const real = (path) => readFileSync(path, "utf8");
/** GitHub's answer: a file's text as it is, any other value as JSON. */
const body = (value, status = 200) => new globalThis.Response(typeof value === "string" ? value : JSON.stringify(value), { status });

test("the parity page shows what its data renders", () => {
  assert.equal(renderPage(real(PAGE), readData()), real(PAGE));
});

test("branches that each add a component or move a kit's version merge cleanly into the page the merged data renders (#8040)", () => {
  const data = readData();
  const addsOnWeb = (name) => ({ web, ...rest }) => ({ ...rest, web: { ...web, names: [...web.names, name] } });
  const bumps = (kit, name, web) => ({ platforms, ...rest }) => ({ ...rest, platforms: { ...platforms, [kit]: { ...platforms[kit], tag: "v9.9.9", components: [...platforms[kit].components, { name, web }] } } });
  const branches = {
    "a web component": addsOnWeb("a-new-part"),
    "another web component": addsOnWeb("zz-new-part"),
    "an Apple release with a part only it has": bumps("apple", "OuroGNewPart", "g-new-part"),
    "an Android release with web's text-area": bumps("android", "OuroTextArea", "text-area"),
    "a Windows release with a part only it has": bumps("windows", "OuroMNewPart", "m-new-part"),
  };
  const dir = scratchDir("ouro-parity-merge-");
  const file = (name, change) => {
    writeFileSync(join(dir, name), renderPage(real(PAGE), change(data)));
    return join(dir, name);
  };
  for (const [first, ours] of Object.entries(branches)) {
    for (const [second, theirs] of Object.entries(branches)) {
      if (first === second) continue;
      const merged = spawnSync("git", ["merge-file", "-p", file("ours", ours), file("base", (same) => same), file("theirs", theirs)], { encoding: "utf8" });
      assert.equal(merged.status, 0, `${second} conflicts with ${first}`);
      assert.equal(merged.stdout, renderPage(real(PAGE), theirs(ours(data))), `the page after ${first} and then ${second}`);
    }
  }
});

test("the pinned composed surfaces name their own platform implementations", () => {
  const { platforms } = readData();
  for (const [platform, name] of [["apple", "ComposedSurface"], ["android", "OuroComposedSurface"], ["windows", "OuroComposedSurface"]]) {
    assert.deepEqual(platforms[platform].components.filter((component) => component.web === "composed-surface"), [{ name, web: "composed-surface" }]);
  }
});

test("the parity page separates implementation names and claim mappings from case-pass results", () => {
  const page = real(PAGE);
  assert.match(page, /source names; the claim rows show platform mappings/);
  assert.match(page, /The matrix has no per-case test-result feed/);
});

test("a platform has a piece when its own test loads the shared cases, and a source name is no proof", () => {
  const swift = 'appending(path: "turn.cases.json")';
  assert.deepEqual(pieceNames("apple", { "Tests/OuroHXTests/TurnTests.swift": swift }), ["turn"]);
  assert.deepEqual(pieceNames("apple", { "Tests/OuroHXTests/TurnTests.swift": "OuroTurn()" }), []);
  assert.deepEqual(pieceNames("apple", { "Sources/OuroHX/OuroTurn.swift": swift }), []);
  assert.deepEqual(pieceNames("android", { "ouro-hx/src/test/kotlin/bot/ouro/ui/hx/OuroTurnTest.kt": 'File("../vendor/core/turn.cases.json")' }), ["turn"]);
  assert.deepEqual(pieceNames("android", { "ouro-hx/src/test/kotlin/bot/ouro/ui/hx/OuroRingTurnTest.kt": 'File("../vendor/core/turn.cases.json")' }), []);
  assert.deepEqual(pieceNames("windows", { "tests/Ouro.Tests/TurnTests.cs": '"core", "turn.cases.json"' }), ["turn"]);
  assert.deepEqual(readData().webPieces, ["turn"]);
});

test("the pieces table says which platforms run a piece's shared cases", () => {
  const rows = renderMatrix({ ...readData(), platforms: { apple: {}, android: { pieces: ["turn"] }, windows: { pieces: [] } } }).split("\n");
  assert.match(rows.find((row) => row.startsWith("| Rotation |")), /turn\.cases\.json\) \| Runs them \| Not yet \| Runs them \| Not yet \|$/);
  assert.match(rows.find((row) => row.startsWith("| Haptics |")), /haptics\.cases\.json\) \| Not yet \| Not yet \| Not yet \| Not yet \|$/);
});

test("the Android and Windows guides direct missing parts to their native kits and core cases", () => {
  for (const platform of ["android", "windows"]) {
    const page = real(`docs/platforms/${platform}.md`);
    assert.match(page, /update the shared spec and cases in core|update its core spec and cases first/);
    assert.match(page, /not a native fallback/);
    assert.doesNotMatch(page, /Ouro HX on web, in (?:a WebView|WebView2)/);
  }
});

test("the hourly Apple release check reads GitHub again for the parity matrix, and a change to it runs that check", () => {
  const workflow = real(".github/workflows/apple-release.yml");
  assert.match(workflow, /node scripts\/parity-matrix\.mjs --live/);
  const pieceTests = PIECES.map(({ cases }) => `test/${cases}.test.ts`);
  for (const path of ["docs/platforms/parity.md", "scripts/parity-matrix.mjs", ...pieceTests]) {
    assert.equal(workflow.split(`\n      - ${path}\n`).length - 1, 2, `${path} in the push and pull_request paths`);
    assert.ok(workflow.includes(`\n            ${path}\n`), `${path} in the sparse checkout`);
  }
  assert.match(workflow, /steps\.parity\.outputs\.behind == 'true'/);
});

test("--live holds Apple's pinned components to GitHub; pinnedDrift never sees a kit, so a kit's newer release is no drift", () => {
  const apple = { repo: "o/apple", tag: "v0.6.0", commit: "c", components: [{ name: "OuroButton", web: "button" }] };
  const stored = { apple, windows: { tag: "v0.1.0", components: [] } };
  assert.deepEqual(pinnedDrift(stored, apple), []);
  assert.equal(pinnedDrift(stored, { ...apple, components: [] }).length, 1);
});

test("Apple's components are the files that declare the component, under web's name", () => {
  const files = {
    "Sources/OuroHX/Components/OuroButton.swift": "public struct OuroButton<Label: View>: View {}",
    "Sources/OuroHX/Components/OuroSheet.swift": "public struct OuroSheetPalette {}\nextension View {\n    public func ouroSheet<Content: View>(",
    "Sources/OuroHX/Components/OuroToast.swift": "public struct OuroToast: Identifiable, Sendable {}",
    "Sources/OuroHX/Components/OuroEmptyState.swift": "public struct OuroEmptyState<Action: View>: View {}",
    "Sources/OuroHX/Components/OuroTone.swift": "public enum OuroTone: String {}",
    "Sources/OuroHX/Components/WebNames.swift": "public typealias OuroEmpty<Action: View> = OuroEmptyState<Action>",
  };
  assert.deepEqual(appleComponents(files), [
    { name: "OuroButton", web: "button" },
    { name: "OuroEmptyState", web: "empty" },
    { name: "OuroSheet", web: "sheet" },
    { name: "OuroToast", web: "toast" },
  ]);
});

test("Apple's file that declares several views counts each, and not its support types", () => {
  const files = {
    "Sources/OuroHX/Components/OuroLoading.swift": "public struct OuroLoadingPalette: Sendable {}\npublic struct OuroSkeleton: View {}\npublic struct OuroSpinner: View {}\npublic struct OuroProgress: View {}",
    "Sources/OuroHX/Components/OuroChoice.swift": "public struct OuroSegment<Value: Hashable>: Identifiable {}\npublic struct OuroSegmentedControl<Value: Hashable>: View {}\npublic struct OuroCheckbox: View {}",
    "Sources/OuroHX/Components/OuroItem.swift": "public struct OuroItem<Media: View, Actions: View>: View {}\npublic struct OuroItemGroup<Content: View>: View {}",
  };
  assert.deepEqual(appleComponents(files), [
    { name: "OuroCheckbox", web: "checkbox" },
    { name: "OuroItem", web: "item" },
    { name: "OuroItemGroup", web: "item-group" },
    { name: "OuroProgress", web: "progress" },
    { name: "OuroSegmentedControl", web: "segmented-control" },
    { name: "OuroSkeleton", web: "skeleton" },
    { name: "OuroSpinner", web: "spinner" },
  ]);
});

test("Apple's dialog, form, navigation, chat and table files map each new view to its web name and skip support types", () => {
  const files = {
    "Sources/OuroHX/Components/OuroDialog.swift": "public enum OuroDialogMetrics {}\npublic struct OuroDialog<Content: View, Actions: View>: View {}\npublic struct OuroConfirmDialog: View {}",
    "Sources/OuroHX/Components/OuroField.swift": "public enum OuroFieldMetrics {}\npublic struct OuroField<Content: View>: View {}",
    "Sources/OuroHX/Components/OuroSwitch.swift": "public struct OuroSwitchPalette: Sendable {}\npublic struct OuroSwitch: View {}",
    "Sources/OuroHX/Components/OuroSelect.swift": "public struct OuroSelectOption<Value: Hashable>: Identifiable {}\npublic struct OuroSelect<Value: Hashable>: View {}",
    "Sources/OuroHX/Components/OuroTabs.swift": "public struct OuroTab<Value: Hashable>: Identifiable {}\npublic struct OuroTabsPalette: Sendable {}\npublic struct OuroTabs<Value: Hashable, Panel: View>: View {}",
    "Sources/OuroHX/Components/OuroSidebar.swift": "public struct OuroSidebarItem<ID: Hashable>: Identifiable {}\npublic struct OuroSidebarSection<ID: Hashable>: Identifiable {}\npublic struct OuroSidebar<ID: Hashable, Header: View>: View {}",
    "Sources/OuroHX/Components/OuroConversationList.swift": "public struct OuroConversation<ID: Hashable>: Identifiable {}\npublic struct OuroConversationSection: Identifiable, Sendable {}\npublic struct OuroConversationList<ID: Hashable>: View {}",
    "Sources/OuroHX/Components/OuroMessage.swift": "public enum OuroMessageRole: String {}\npublic struct OuroMessage<Content: View, Footer: View>: View {}\npublic struct OuroMessageList<Content: View>: View {}",
    "Sources/OuroHX/Components/OuroComposer.swift": "public struct OuroComposerPalette: Sendable {}\npublic struct OuroComposer<Actions: View, Attachments: View>: View {}",
    "Sources/OuroHX/Components/OuroReactionBar.swift": "public struct OuroReaction: Identifiable, Hashable, Sendable {}\npublic struct OuroReactionBar: View {}",
    "Sources/OuroHX/Components/OuroTable.swift": "public struct OuroTableColumn<Row>: Identifiable {}\npublic struct OuroTableSort: Equatable, Sendable {}\npublic struct OuroTable<Row: Identifiable>: View {}",
  };
  assert.deepEqual(appleComponents(files), [
    { name: "OuroComposer", web: "composer" },
    { name: "OuroConfirmDialog", web: "confirm-dialog" },
    { name: "OuroConversationList", web: "conversation-list" },
    { name: "OuroDialog", web: "dialog" },
    { name: "OuroField", web: "field" },
    { name: "OuroMessage", web: "message" },
    { name: "OuroMessageList", web: "message-list" },
    { name: "OuroReactionBar", web: "reaction-bar" },
    { name: "OuroSelect", web: "select" },
    { name: "OuroSidebar", web: "sidebar" },
    { name: "OuroSwitch", web: "switch" },
    { name: "OuroTable", web: "table" },
    { name: "OuroTabs", web: "tabs" },
  ]);
});

test("Apple's view that is a part of a component (OuroCheckboxMark, Checkbox's box) is not a component, and a component beside another still is", () => {
  const files = {
    "Sources/OuroHX/Components/OuroCheckbox.swift": "public struct OuroCheckbox: View {}\npublic struct OuroCheckboxMark: View {}\npublic struct OuroCheckboxPressStyle: ButtonStyle {}",
    "Sources/OuroHX/Components/OuroItem.swift": "public struct OuroItem<Media: View, Actions: View>: View {}\npublic struct OuroItemGroup<Content: View>: View {}",
    "Sources/OuroA2UI/ComposedSurface.swift": "public struct ComposedSurface: View {}",
    "Sources/OuroA2UI/A2UISurface.swift": "public struct A2UISurface: View {}",
  };
  assert.deepEqual(appleComponents(files), [
    { name: "A2UISurface", web: "a2ui-surface" },
    { name: "OuroCheckbox", web: "checkbox" },
    { name: "ComposedSurface", web: "composed-surface" },
    { name: "OuroItem", web: "item" },
    { name: "OuroItemGroup", web: "item-group" },
  ]);
});

test("Windows's components are the Ouro<Name> controls that derive from a XAML control, under web's name", () => {
  const files = {
    "src/Ouro.UI.Windows/OuroButton.cs": "public sealed partial class OuroButton : Button\n{\n}",
    "src/Ouro.UI.Windows/OuroBadge.cs": "public sealed partial class OuroBadge : Control\n{\n}\npublic sealed partial class OuroBadgeAutomationPeer(OuroBadge owner) : FrameworkElementAutomationPeer(owner)\n{\n}",
    "src/Ouro.UI.Windows/OuroPaint.cs": "public enum OuroTone { Primary }\npublic static class OuroPaint\n{\n}",
    "src/Ouro.UI.Windows/OuroPerson.cs": "public static class OuroPerson\n{\n}",
    "src/Ouro.UI.Windows/OuroItem.cs": "public sealed partial class OuroItem : Control\n{\n}",
    "src/Ouro.UI.Windows/OuroCard.cs": "public sealed partial class OuroCard : ContentControl\n{\n}",
  };
  assert.deepEqual(windowsComponents(files), [
    { name: "OuroBadge", web: "badge" },
    { name: "OuroButton", web: "button" },
    { name: "OuroCard", web: "card" },
    { name: "OuroItem", web: "item" },
  ]);
});

test("Android's components are the Ouro<Name> composables in ouro-hx, under web's name, and not the theme or the helpers", () => {
  const dir = "ouro-hx/src/main/kotlin/bot/ouro/ui/hx";
  const files = {
    [`${dir}/OuroButton.kt`]: "@Composable\nfun OuroButton(\n    label: String,\n) {}\n@Composable\nfun <I : Any, O : Any> OuroButton(action: OuroAction<I, O>) {}",
    [`${dir}/OuroBadge.kt`]: "@Composable\nfun OuroBadge(label: String) {}",
    [`${dir}/OuroCard.kt`]: "@Composable\nfun OuroCard(content: @Composable () -> Unit) {}",
    [`${dir}/OuroTheme.kt`]: "@Composable\nfun OuroTheme(content: @Composable () -> Unit) {}",
    [`${dir}/OuroSemantics.kt`]: "fun Modifier.ouroAction(id: String, consent: String): Modifier = this",
    [`${dir}/OuroPaint.kt`]: "enum class OuroTone { Primary }",
  };
  assert.deepEqual(androidComponents(files), [
    { name: "OuroBadge", web: "badge" },
    { name: "OuroButton", web: "button" },
    { name: "OuroCard", web: "card" },
  ]);
});

test("every platform gets a cell for every component, and a component only one platform has gets a row", () => {
  const web = { names: ["button", "toaster", "dialog"], folders: { button: "button", toast: "toaster", dialog: "dialog" } };
  const platforms = { apple: { components: [{ name: "OuroButton", web: "button" }, { name: "OuroToast", web: "toast" }, { name: "OuroDuoHinge", web: "duo-hinge" }] }, android: { components: [] } };
  assert.deepEqual(componentMatrix(web, platforms), [
    { name: "button", web: "button", apple: "OuroButton", android: null, windows: null },
    { name: "dialog", web: "dialog", apple: null, android: null, windows: null },
    { name: "duo-hinge", web: null, apple: "OuroDuoHinge", android: null, windows: null },
    { name: "toaster", web: "toaster", apple: "OuroToast", android: null, windows: null },
  ]);
});

test("a claim is covered where core names a platform's check, or where an action surface runs, and Not yet elsewhere", () => {
  const rows = claimMatrix(
    { claims: [{ id: "a", tier: "must", checks: { web: "x.test.tsx", apple: "ButtonTests. Not yet checked on apple: the sheet.", android: "Not yet checked on Android: every spec case's events." } }] },
    { claims: [{ id: "b", tier: "should", appliesTo: ["app-intent"] }, { id: "c", tier: "must", appliesTo: ["cli"] }] },
  );
  assert.deepEqual(rows.map((row) => [row.id, row.web, row.apple, row.android, row.windows]), [
    ["a", "checked", "partly", "none", "none"],
    ["b", "none", "checked", "none", "none"],
    ["c", "checked", "checked", "none", "none"],
  ]);
  const windowsRows = claimMatrix({ claims: [{ id: "a", tier: "must", checks: {} }] }, { claims: [{ id: "c", tier: "must", appliesTo: ["cli"] }] }, { windows: { claims: ["a", "c"] } });
  assert.deepEqual(windowsRows.map((row) => [row.id, row.windows]), [["a", "checked"], ["c", "none"]]);
  const androidRows = claimMatrix({ claims: [{ id: "a", tier: "must", checks: {} }] }, { claims: [] }, { android: { claims: ["a"] } });
  assert.deepEqual(androidRows.map((row) => [row.id, row.android]), [["a", "checked"]]);
  assert.deepEqual(kitClaims({ "a.spec.json": '{"claims":["target.touch","name.spoken"]}', "b.spec.json": '{"claims":["name.spoken"]}', "c.spec.json": "{}" }), ["name.spoken", "target.touch"]);
  const page = renderMatrix({ web: { names: ["button"] }, platforms: { apple: { repo: "o/apple", tag: "v1.0.0", components: [] }, android: { repo: "o/android", tag: null }, windows: { repo: "o/windows", tag: null } }, componentClaims: { claims: [] }, actionClaims: { claims: [] } });
  assert.match(page, /^\| \[button\]\(https:\/\/ui\.ouroboros\.bot\/docs\/button\/\) \| `button` \| Not built yet \| Not built yet \| Not built yet \|$/m);
  assert.match(page, /Not yet: \[o\/android\]/);
  const labeled = renderMatrix({
    web: { names: ["button"] },
    platforms: {},
    componentClaims: { claims: [{ id: "x", tier: "must", checks: { web: "button.test.tsx" } }] },
    actionClaims: { claims: [] },
  });
  assert.match(labeled, /### Component implementations \(source names only\)/);
  assert.match(labeled, /### Claim mappings \(not test results\)/);
  assert.match(labeled, /\| `x` \| must \| component \| Mapped \| Not yet \| Not yet \| Not yet \|/);
});

test("a component's empty cell says whether it is not built, covered or not needed, and one a kit builds shows its name", () => {
  const gaps = [
    { component: "skip-link", platforms: ["apple", "android"], kind: "doesnt-apply", why: "web pages only" },
    { component: "stack", platforms: ["apple"], kind: "covered", by: "VStack" },
    { component: "nav-button", platforms: ["apple", "android"], kind: "covered", part: "tabs", by: "tabs, whose tab it is" },
    { component: "gone", platforms: ["apple"], kind: "covered", by: "a component no platform has now" },
  ];
  const page = renderMatrix({
    web: { names: ["skip-link", "stack", "nav-button", "tabs"] },
    platforms: { apple: { components: [{ name: "OuroTabs", web: "tabs" }] }, android: { components: [{ name: "OuroSkipLink", web: "skip-link" }] } },
    componentClaims: { claims: [] },
    actionClaims: { claims: [] },
    gaps,
  });
  assert.match(page, /\| `skip-link` \| Doesn't apply: web pages only \| `OuroSkipLink` \| Not built yet \|/);
  assert.match(page, /\| `stack` \| Covered by VStack \| Not built yet \| Not built yet \|/);
  assert.match(page, /\| `nav-button` \| Covered by tabs, whose tab it is \| Not built yet \| Not built yet \|/);
});

test("every entry in gaps.json names a platform once per component, and says why", () => {
  const { gaps } = readData();
  const seen = new Set();
  for (const { component, platforms: on, kind, why, by } of gaps) {
    assert.ok(kind === "covered" ? by && !why : kind === "doesnt-apply" && why && !by, `${component}: covered needs "by", doesnt-apply needs "why"`);
    for (const id of on) {
      assert.ok(["web", "apple", "android", "windows"].includes(id), `${component}: ${id} is no platform`);
      assert.ok(!seen.has(`${component} ${id}`), `${component} has two entries for ${id}`);
      seen.add(`${component} ${id}`);
      assert.doesNotMatch(gapText(gaps, component, id), /undefined|\|/);
    }
  }
});

test("gather reads Apple's components at the recorded commit, and Windows's components and claims at its newest release's commit, and notes a kit whose repository does not exist", async () => {
  const fetch = async (url) => {
    if (url.includes("/git/trees/abc")) return body({ tree: [{ path: "Sources/OuroHX/Components/OuroButton.swift" }, { path: "Sources/OuroA2UI/ComposedSurface.swift" }, { path: "Sources/OuroHX/Color/OuroColor.swift" }] });
    if (url.endsWith("/abc/Sources/OuroHX/Components/OuroButton.swift")) return body("public struct OuroButton: View {}");
    if (url.endsWith("/abc/Sources/OuroA2UI/ComposedSurface.swift")) return body("public struct ComposedSurface: View {}");
    if (url.endsWith("/def/tests/Ouro.Tests/TurnTests.cs")) return body('"core", "turn.cases.json"');
    if (url.endsWith("ouro-ui-android")) return body({}, 404);
    if (url.endsWith("ouro-ui-windows")) return body({ name: "ouro-ui-windows" });
    if (url.endsWith("ouro-ui-windows/releases/latest")) return body({ tag_name: "v0.1.0" });
    if (url.endsWith("ouro-ui-windows/commits/v0.1.0")) return body({ sha: "def" });
    if (url.includes("/git/trees/def")) return body({ tree: [{ path: "src/Ouro.UI.Windows/OuroBadge.cs" }, { path: "src/Ouro.UI.Windows/OuroPaint.cs" }, { path: "tests/Ouro.Tests/RuntimeTests.cs" }, { path: "tests/Ouro.Tests/TurnTests.cs" }, { path: "vendor/core/components/badge.spec.json" }] });
    if (url.endsWith("/def/vendor/core/components/badge.spec.json")) return body('{"claims":["contrast.text"]}');
    if (url.endsWith("/def/src/Ouro.UI.Windows/OuroBadge.cs")) return body("public sealed partial class OuroBadge : Control\n{\n}");
    if (url.endsWith("/def/src/Ouro.UI.Windows/OuroPaint.cs")) return body("public static class OuroPaint\n{\n}");
    return body(null, 500);
  };
  const facts = await gather({ fetch, apple: { tag: "v0.5.1", commit: "abc" } });
  assert.deepEqual(facts.apple.components, [{ name: "OuroButton", web: "button" }, { name: "ComposedSurface", web: "composed-surface" }]);
  assert.equal(facts.android.tag, null);
  assert.equal(facts.android.commit, null);
  assert.deepEqual(facts.android.components, []);
  assert.equal(facts.windows.tag, "v0.1.0");
  assert.equal(facts.windows.commit, "def");
  assert.deepEqual(facts.windows.components, [{ name: "OuroBadge", web: "badge" }]);
  assert.deepEqual(facts.windows.claims, ["contrast.text"]);
  assert.deepEqual([facts.apple.pieces, facts.android.pieces, facts.windows.pieces], [[], [], ["turn"]]);
  assert.equal(facts.android.claims, undefined);
});

test("gather with only one kit reads that kit from GitHub and keeps each other kit as platforms.json has it", async () => {
  const stored = { apple: { repo: "o/apple", tag: "v1.0.0", components: [] }, android: { repo: "o/android", tag: "v0.9.0", components: [] }, windows: { repo: "o/windows", tag: "v0.10.0", components: [] } };
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    if (url.endsWith("ouro-ui-windows")) return body({ name: "ouro-ui-windows" });
    if (url.endsWith("ouro-ui-windows/releases/latest")) return body({ tag_name: "v0.12.0" });
    if (url.endsWith("ouro-ui-windows/commits/v0.12.0")) return body({ sha: "def" });
    if (url.includes("/git/trees/def")) return body({ tree: [{ path: "src/Ouro.UI.Windows/OuroBadge.cs" }] });
    if (url.endsWith("/def/src/Ouro.UI.Windows/OuroBadge.cs")) return body("public sealed partial class OuroBadge : Control\n{\n}");
    return body(null, 500);
  };
  const facts = await gather({ fetch, apple: { tag: "v1.0.0", commit: "abc" }, only: "windows", stored });
  assert.equal(facts.windows.tag, "v0.12.0");
  assert.deepEqual(facts.windows.components, [{ name: "OuroBadge", web: "badge" }]);
  assert.equal(facts.apple, stored.apple);
  assert.equal(facts.android, stored.android);
  assert.deepEqual(Object.keys(facts), ["$comment", "apple", "android", "windows"]);
  assert.ok(asked.every((url) => url.includes("ouro-ui-windows") || url.includes("/def/")), `asked only for Windows: ${asked.join(", ")}`);
  const appleOnly = await gather({ fetch: async (url) => (asked.push(url), { ok: false, status: 500, json: async () => null, text: async () => null }), apple: { tag: "v1.0.0", commit: "abc" }, only: "apple", stored, wait: async () => {}, log: () => {} }).catch((error) => error);
  assert.ok(appleOnly instanceof Error, "Apple alone is read from GitHub, which this fetch refuses");
});

test("a 503 from raw.githubusercontent.com (ourostack/ouro-ui-apple's run 45308495839) clears on retry, after one 5s wait, with no real time spent", async () => {
  let rawCalls = 0;
  const fetch = async (url) => {
    if (url.includes("/git/trees/abc")) return body({ tree: [{ path: "Sources/OuroHX/Components/OuroButton.swift" }] });
    rawCalls += 1;
    return rawCalls === 1 ? body(null, 503) : body("public struct OuroButton: View {}");
  };
  const waits = [];
  const logs = [];
  const apple = await gatherApple({ fetch, apple: { tag: "v0.5.1", commit: "abc" }, wait: async (ms) => waits.push(ms), log: (message) => logs.push(message) });
  assert.deepEqual(apple.components, [{ name: "OuroButton", web: "button" }]);
  assert.equal(rawCalls, 2, "retried the raw file once after the 503");
  assert.deepEqual(waits, [5000], "waited 5s before the retry, not the real clock");
  assert.match(logs[0], /answered 503.*Retrying in 5s/);
});

test("three 5xx answers in a row exhaust the retries: 5s then 20s, then Unreadable, never a 4xx retry", async () => {
  let rawCalls = 0;
  const fetch = async (url) => {
    if (url.includes("/git/trees/abc")) return body({ tree: [{ path: "Sources/OuroHX/Components/OuroButton.swift" }] });
    rawCalls += 1;
    return body(null, 503);
  };
  const waits = [];
  await assert.rejects(
    gatherApple({ fetch, apple: { tag: "v0.5.1", commit: "abc" }, wait: async (ms) => waits.push(ms), log: () => {} }),
    (error) => /answered 503/.test(error.message),
  );
  assert.equal(rawCalls, 3, "the initial try plus two retries, then it gives up");
  assert.deepEqual(waits, [5000, 20000]);
});

test("a 404 (real drift, not a GitHub hiccup) throws straight away, with no retry and no wait", async () => {
  let rawCalls = 0;
  const fetch = async (url) => {
    if (url.includes("/git/trees/abc")) return body({ tree: [{ path: "Sources/OuroHX/Components/OuroButton.swift" }] });
    rawCalls += 1;
    return body(null, 404);
  };
  const waits = [];
  await assert.rejects(
    gatherApple({ fetch, apple: { tag: "v0.5.1", commit: "abc" }, wait: async (ms) => waits.push(ms), log: () => {} }),
    (error) => /answered 404/.test(error.message),
  );
  assert.equal(rawCalls, 1, "no retry of a 404");
  assert.deepEqual(waits, []);
});

/** Reads Apple's one component from a scripted GitHub: a status, "offline" for no answer, or "cut" for a body that breaks off. */
async function readApple(answers, { token, source = "public struct OuroButton: View {}" } = {}) {
  const requests = [];
  const waits = [];
  const left = [...answers];
  const fetch = async (url, { headers }) => {
    if (url.includes("/git/trees/abc")) return new globalThis.Response(JSON.stringify({ tree: [{ path: "Sources/OuroHX/Components/OuroButton.swift" }] }));
    assert.ok(left.length, "unexpected extra request");
    requests.push({ url, headers });
    const status = left.shift();
    if (status === "offline") throw new TypeError("fetch failed");
    if (status === "cut") return new globalThis.Response(new globalThis.ReadableStream({ start: (stream) => stream.error(new TypeError("terminated")) }));
    return new globalThis.Response(source, { status });
  };
  const outcome = await gatherApple({ fetch, token, apple: { tag: "v0.5.1", commit: "abc" }, wait: async (ms) => waits.push(ms), log: () => {} }).catch((error) => error);
  return { outcome, requests, waits, urls: requests.map(({ url }) => url) };
}

const RAW = "https://raw.githubusercontent.com/ourostack/ouro-ui-apple/abc/Sources/OuroHX/Components/OuroButton.swift";
const CONTENTS = "https://api.github.com/repos/ourostack/ouro-ui-apple/contents/Sources/OuroHX/Components/OuroButton.swift?ref=abc";

test("after two server errors from the raw host, the third read asks GitHub's API for the same file at the same commit (#7157)", async () => {
  const { outcome, requests, waits, urls } = await readApple([503, 502, 200], { token: "test-token" });
  assert.deepEqual(outcome.components, [{ name: "OuroButton", web: "button" }]);
  assert.deepEqual(urls, [RAW, RAW, CONTENTS]);
  assert.deepEqual(requests[2].headers, { accept: "application/vnd.github.raw+json", authorization: "Bearer test-token" });
  assert.deepEqual(waits, [5000, 20000]);

  const stored = { apple: outcome };
  const changed = await readApple([503, 503, 200], { source: "public struct OuroBadge: View {}" });
  assert.equal(pinnedDrift(stored, changed.outcome).length, 1, "changed content is still drift");
  for (const status of [403, 404, 429, 503]) {
    const failed = await readApple([503, 503, status]);
    assert.ok(failed.outcome instanceof Unreadable);
    assert.equal(failed.outcome.message, `${CONTENTS} answered ${status}`);
    assert.deepEqual(failed.waits, [5000, 20000]);
  }
});

test("a connection cut partway through a file is retried on the raw host, and one always cut fails with the file's address (#7234)", async () => {
  const cut = await readApple(["cut", 200]);
  assert.deepEqual(cut.outcome.components, [{ name: "OuroButton", web: "button" }]);
  assert.deepEqual(cut.urls, [RAW, RAW]);
  assert.deepEqual(cut.waits, [5000]);

  const always = await readApple(["cut", "cut", "cut"]);
  assert.ok(always.outcome instanceof Unreadable);
  assert.equal(always.outcome.message, `${RAW}: terminated`);
  assert.deepEqual(always.urls, [RAW, RAW, RAW]);
  assert.deepEqual(always.waits, [5000, 20000]);
});

test("an empty answer about a kit's newest release fails, and never reads as a kit with no release", async () => {
  const fetch = async (url) => body(url.endsWith("/releases/latest") ? "" : {});
  await assert.rejects(gather({ fetch, only: "windows", stored: { apple: {}, android: {} }, wait: async () => {}, log: () => {} }), SyntaxError);
});

test("an outage of the raw host costs its waits once, and every later file is read from GitHub's API", async () => {
  const names = ["OuroBadge", "OuroButton", "OuroCard", "OuroMenu"];
  /** Reads four files, each answer chosen by the address and how often it was asked for. */
  const read = async (statusOf, listing = [200]) => {
    const urls = [];
    const waits = [];
    const fetch = async (url) => {
      if (url.includes("/git/trees/abc")) return new globalThis.Response(JSON.stringify({ tree: names.map((name) => ({ path: `Sources/OuroHX/Components/${name}.swift` })) }), { status: listing.shift() });
      urls.push(url);
      const name = names.find((each) => url.includes(each));
      return new globalThis.Response(`public struct ${name}: View {}`, { status: statusOf(url, urls.filter((each) => each === url).length) });
    };
    const outcome = await gatherApple({ fetch, apple: { tag: "v0.5.1", commit: "abc" }, wait: async (ms) => waits.push(ms), log: () => {} }).catch((error) => error);
    return { outcome, waits, routes: urls.map((url) => (url.startsWith("https://raw.") ? "raw" : "api")) };
  };

  const down = await read((url) => (url.startsWith("https://raw.") ? 503 : 200));
  assert.deepEqual(down.outcome.components.map(({ name }) => name), names);
  assert.deepEqual(down.routes, ["raw", "raw", "api", "api", "api", "api"]);
  assert.deepEqual(down.waits, [5000, 20000]);

  const scattered = await read((url, asked) => (asked === 1 ? 503 : 200));
  assert.deepEqual(scattered.routes, Array(8).fill("raw"), "one server error a file is no outage");

  const listing = await read(() => 200, [503, 503, 200]);
  assert.deepEqual(listing.routes, Array(4).fill("raw"), "trouble listing the files says nothing of the raw host");

  const both = await read((url) => (url.startsWith("https://raw.") || url.includes("OuroButton") ? 503 : 200));
  assert.ok(both.outcome instanceof Unreadable);
  assert.deepEqual(both.routes, ["raw", "raw", "api", "api", "api", "api"], "a later file has three requests, as before");
});

test("a missing file, a rate limit or a dropped connection never moves a read off the raw host", async () => {
  for (const answers of [[404], [403], [429], [503, 404], [503, 429], [503, 200], ["offline", 503, 200], [503, "offline", 200], ["cut", 503, 200], [503, "cut", 200], ["offline", "offline", "offline"]]) {
    const { urls, waits } = await readApple(answers);
    assert.deepEqual(urls, answers.map(() => RAW), answers.join(", "));
    assert.deepEqual(waits, [5000, 20000].slice(0, answers.length - 1));
  }
});

test("no hand-written page states web's component count: the parity matrix holds it", async () => {
  // Two component pull requests that each wrote "127" merged into 128 and turned main red (#2372 after #2362). A page
  // links the parity matrix instead (docs/platforms/android.md, windows.md, #2382).
  const { execFileSync } = await import("node:child_process");
  const pages = execFileSync("git", ["ls-files", "*.md", "*.mdx"], { encoding: "utf8" }).split("\n").filter(Boolean);
  const stating = pages.filter((page) => {
    const prose = readFileSync(page, "utf8").replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
    return /verify:count\(registry:ui\)/.test(prose);
  });
  assert.deepEqual(stating, []);
});

// The Apple page said thirteen components "come in a later release" for releases after they had shipped, because
// AGENTS.md asked for that line and nobody came back to it (#7397).
const number = String.raw`(?:\d+|(?:[a-z]+teen|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty)(?:-[a-z]+)?)`;
const staleLines = [
  new RegExp(String.raw`\b${number}(?: more)? (?:SwiftUI|\`OuroHX\`) components`, "i"),
  new RegExp(String.raw`Ouro UI for Apple [\d.]+ has ${number} components`, "i"),
  new RegExp(String.raw`Components per platform:.*\bApple ${number}\b`, "i"),
  new RegExp(String.raw`ouro-ui-apple\)*[,:]+ \[?${number} components`, "i"),
  /kit\.json#components/,
  /\b(?:comes?|coming) in (?:a later|the next) release\b/i,
  /^#+ What(?: i|')s coming/im,
];
const stale = (text) => staleLines.some((line) => line.test(text));

test("no page types Apple's component count or says something is coming in a later release, and no instruction asks for it", async () => {
  const { execFileSync } = await import("node:child_process");
  const files = execFileSync("git", ["ls-files", "README.md", "AGENTS.md", "contributing", "docs/platforms", "docs/guides/*.md", "site/llms.txt", "site/src"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(md|txt|tsx?|json)$/.test(file) && !file.startsWith("docs/guides/evidence/"));
  assert.deepEqual(files.filter((file) => stale(real(file))), []);
});

test("the stale-line check finds each way the old pages said it, and passes a count read from the release", () => {
  for (const text of [
    "Thirteen more `OuroHX` components are on `ouro-ui-apple`'s `main` branch",
    "and come in a later release: `OuroDialog`",
    "## What is coming",
    "Components per platform: web, every one in the catalog; Apple 20,[^glance-apple] Windows 26",
    "Apple (SwiftUI, https://github.com/ourostack/ouro-ui-apple), 20 components;",
    "[ourostack/ouro-ui-apple](https://github.com/ourostack/ouro-ui-apple)): [20 components](x)",
    "20 SwiftUI components and App Intents Siri can call",
    "Ouro UI for Apple 1.23.0 has twenty components",
  ]) assert.ok(stale(text), text);
  for (const text of ["{coverage.counts.apple} SwiftUI components", "Components: Web has 154 of 159, Apple has 35 of 159", "Later merges go out in the next release."]) assert.ok(!stale(text), text);
});
