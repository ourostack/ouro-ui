import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";

/** Runs an installed CommonJS file with its imports replaced, so no screen reader is touched. */
function load(file, imports) {
  const exports = {};
  const source = readFileSync(new URL(`../node_modules/@guidepup/${file}`, import.meta.url), "utf8");
  new Function("exports", "require", source)(exports, (name) => {
    assert.ok(name in imports, `${file} imports ${name}, which this test does not replace`);
    return imports[name];
  });
  return exports;
}

const debug = { base: { extend: () => () => {} } };

async function terminate(running) {
  const calls = [];
  const { terminateVoiceOverProcess } = load("guidepup/lib/macOS/VoiceOver/terminateVoiceOverProcess.js", {
    "../../debug": debug,
    child_process: { execFileSync: () => calls.push("pkill") },
    "./keyCodeCommands": { keyCodeCommands: { quit: "Command-F5" } },
    "..": { MacOSApplications: { VoiceOver: "VoiceOver" } },
    "../quit": { quit: async () => calls.push("quit") },
    "../sendKeys": { sendKeys: async (keys) => calls.push(keys) },
    "./isRunning": { isRunning: async () => running },
  });
  await terminateVoiceOverProcess();
  return calls;
}

test("Guidepup sends VoiceOver's on and off key only when there is a VoiceOver to quit", async () => {
  assert.deepEqual(await terminate(false), []);
  assert.deepEqual(await terminate(true), ["Command-F5", "quit", "pkill"]);
});

test("Guidepup goes on as soon as VoiceOver names the item chooser, and opens it again when something else was said", async () => {
  const chooser = [];
  const said = ["Loading", "Item Chooser menu 7 items"];
  let last = "";
  const voiceOver = {
    keyboardCommands: { openItemChooser: "open" },
    perform: async (command, options) => {
      if (command !== "open") return;
      chooser.push(options);
      last = said.shift();
    },
    type: async () => {
      last = "web content";
    },
    lastSpokenPhrase: async () => last,
    spokenPhraseLog: async () => [],
    itemTextLog: async () => [],
    clearSpokenPhraseLog: async () => {},
    clearItemTextLog: async () => {},
    interact: async () => {},
    next: async () => {},
    start: async () => {},
    stop: async () => {},
  };
  const { voiceOverTest } = load("playwright/lib/voiceOverTest.js", {
    "@playwright/test": { test: { extend: (fixtures) => fixtures } },
    "@guidepup/guidepup": { voiceOver, MacOSKeyCodes: {}, macOSActivate: async () => {} },
    "./applicationNameMap": { applicationNameMap: { webkit: "Playwright" } },
    "./delay": { delay: async () => {} },
  });
  const page = { bringToFront: async () => {}, locator: () => ({ waitFor: async () => {} }), evaluate: async () => {} };
  await voiceOverTest.voiceOver({ browserName: "webkit", page, voiceOverStartOptions: {} }, (started) => started.navigateToWebContent());
  assert.deepEqual(chooser, [{ capture: "initial" }, { capture: "initial" }]);
});
