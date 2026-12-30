# Native apps

A team with a shipping React Native or Flutter app does not have to rewrite it to use Ouro. Ouro AX checks the interface an agent uses, a CLI, an HTTP API or an MCP server, and that interface is the same whatever toolkit draws the screens.[^surfaces] This page says which parts of Ouro work beside such an app today, with a path, and which parts do not yet. An Electron app's windows are web pages, so there the web kit works too: [Electron](#electron) says what was tried.

Ouro's native kits are optional for this. Ouro does not ship a React Native or Flutter kit, on purpose ([why](../platforms/README.md)); that choice is about what Ouro builds, and it does not ask your app to move.

## Electron

A small new Electron app with Ouro UI v1.3.1432 ran on macOS, Windows and Linux on 2026-12-29, with Electron 45.8.2, Vite 8.4.6 and React 19.3.1.[^electron-trial] Its window kept Electron's safe defaults: context isolation and the sandbox on, Node off in the page. It was loaded from built files, from Vite's dev server and from an unsigned packaged app.[^electron-trial]

| Part | Works in Electron | What was seen |
| --- | --- | --- |
| Web components and styles | Yes | Button, Dialog, TextField, Select and Switch worked, and the page also drew in dark. A button reached the app's main process and showed the answer. HX X-ray outlined the components.[^electron-screens] |
| Composed cards | Yes | A read and a write ran, a consequential action asked first, and a person-only action was handed to the person.[^electron-cards] |
| Ouro AX and its X-ray | Yes, with a limit on Windows | An MCP server for the app conformed on all three systems, started as its own process.[^electron-ax] On macOS and Linux it also ran inside the app, and an agent's call changed the open window. On Windows that failed.[^electron-ax] |
| Ouro check | On the app's pages, in its own browser | It checked every page and failed two things, both with a [known fix](#fix-what-ouro-check-finds).[^electron-check] It can't check the Electron window itself.[^electron-check] |

### Put it in your app

1. **Install Ouro in the part of your app that draws the window**, as for any app: [once per app](installing.md#once-per-app), then [the components](installing.md#adding-components). It needs Tailwind CSS v4 and an `@/*` alias.[^electron-needs] The trial began as a [new Vite app](installing.md#vite).
2. **Set `base: "./"` in the Vite config.** With Vite's default, a window opened with `loadFile` stayed blank.[^electron-base]
3. **Connect a button to the main process through your preload script**, and have the main process call the same function your agent's tool calls. In the trial, `complete_task` was one function behind both:

   ```js
   // preload.cjs
   const { contextBridge, ipcRenderer } = require("electron");
   contextBridge.exposeInMainWorld("tasks", {
     complete: (id) => ipcRenderer.invoke("complete_task", { id }),
   });

   // main.mjs
   ipcMain.handle("complete_task", (_event, input) => handlers.complete_task(input));
   ```

4. **If your page has a Content Security Policy that refuses inline styles**, wrap the app in [`<OuroProvider strictCsp>`](installing.md#a-strict-content-security-policy). With it, the policy `default-src 'self'; script-src 'self'` blocked nothing on the built page.[^electron-csp]
5. **Give agents an MCP server** ([add Ouro AX to an app you have](ax-standalone.md)). To run it with your packaged app's own program, so nobody needs Node installed, start that program with `ELECTRON_RUN_AS_NODE=1` in its environment and the server's file as its argument. In the trial that file was `app.asar/electron/mcp-server.mjs` in the packaged app's resources folder, and it worked on all three systems.[^electron-packaged-server] An app that turned off Electron's `runAsNode` fuse can't do this.[^electron-fuse] The server is then a separate process, so it doesn't share memory with the open window.[^electron-ax]
6. **Give the page made-up data when the preload script is absent**, then run [Ouro check](guardrails.md#the-screen-check) on the built folder. It opens your page in an ordinary browser, where a page that needs the preload script drew nothing.[^electron-no-preload]

### Fix what Ouro check finds

- **"focus lost to a link's place", on the built page.** The page lacks a script that Safari needs. Electron isn't Safari, so an app that only runs in Electron can leave this one; if your page also opens in browsers, [add the script](installing.md#focus-on-a-page-opened-at-a-place). It is an inline script, so a policy with `script-src 'self'` needs its hash.
- **"console error", on the dev server's page.** Ouro warned that Select's list opened outside the page's landmarks, where some screen reader users would miss it. The warning names the fix: `portalContainer` on `OuroProvider`.

Neither fix was tried in the trial.[^electron-check]

### What doesn't work yet

- **An MCP server inside the running app, on Windows.** The app's standard input closed as it started, so the agent got no answer.[^electron-ax] Use the separate process from step 5.[^electron-ax]
- **Ouro check on the Electron window.** Pointed at Electron as its browser, it failed with "Failed to create browser context", then hung until it was stopped after two minutes.[^electron-check]
- **The AX X-ray's verdict on a silent server.** It says "Conforms" about a server that never answers ([#7621](https://github.com/ourostack/ouro-ui/issues/7621)), so check that the report lists your tools.[^electron-silent]
- **An automatic check in Electron.** Electron 45.8.2 is supported: its Chromium 156 is newer than [the oldest version Ouro UI supports](browser-support.md).[^electron-chromium] That Chromium has a fault that can drop the styles after a certain declaration.[^electron-chromium] Ouro's own styles avoid it.[^electron-chromium] Yours can still set it off, with an ordinary property whose `shape()` value has a segment that is only a `var()` reference.[^electron-chromium] Ouro's check for it loads the stylesheet in Chromium, not the components and not Electron.[^electron-chromium] The components and cards above worked in 45.8.2 ([#7631](https://github.com/ourostack/ouro-ui/issues/7631)).[^electron-chromium]
- **One blank page, not explained.** In one run on Windows the dev server's page stayed blank with `ERR_NO_BUFFER_SPACE`. The next run loaded it five times without a failure.[^electron-blank]

Not tried: an existing app, a content security policy on the dev server or the packaged app, Intel Macs, Windows on Arm, signed builds and installers, automatic updates, several windows, custom title bars, `app://` addresses, screen readers, Electron Forge, electron-vite, webpack, and other Electron versions.

### Repeat it

[The trial's files](evidence/2026-12-29-electron-trial.patch) are one patch: the app, its setup, the script that operates its windows, and the GitHub workflow that ran it. In an empty folder outside any repository (on Windows, in Git Bash):

```sh
curl -fsSL https://raw.githubusercontent.com/ourostack/ouro-ui/main/docs/guides/evidence/2026-12-29-electron-trial.patch | git apply
mkdir app && bash setup.sh app
(cd app/my-app && node ../../drive.mjs)
```

The results and screenshots land in `app/my-app/results/`, to compare with [what was seen](evidence/2026-12-29-electron-trial.txt). Setup installs the newest Electron, Vite and React, so your versions may differ.[^electron-newest] Set `DEV_TRIES=5` to load the dev server five times, as the trial did.

On Linux, Electron refused to start until its sandbox helper was set up.[^electron-linux] Run this after the setup and before the last line, from the same folder, and put `xvfb-run -a` before `node` on a machine with no display. The last line then uses `sudo` once more, for the packaged app's own helper.

```sh
sudo chown root app/my-app/node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 app/my-app/node_modules/electron/dist/chrome-sandbox
```

## What works today

The table and path below are for React Native and Flutter.

| Part | Works beside your app | What it needs |
| --- | --- | --- |
| Ouro AX and its X-ray | Yes | An interface an agent can call: a CLI, an HTTP API or an MCP server. Node runs the X-ray; the app's own toolkit is not involved.[^surfaces] |
| Ouro check | Not yet | It opens built web pages in a browser. A React Native or Flutter app's native screens are not web pages.[^check-web] |
| X-ray on screens (the outlines of Ouro components) | Not applicable | It outlines Ouro HX components, and a React Native or Flutter screen has none.[^outlines] |
| Composed cards | Not yet | The kits that draw them are web, SwiftUI, WinUI 3 and Compose.[^kits] |

## A path for the agent interface

Your app already has a backend, and an agent that uses your product will call it from outside, as a CLI, an HTTP API or an MCP server. That is where Ouro AX applies, and the steps below are the ones this page checked.

1. **Get the X-ray's files into a folder of your repository.** The X-ray is plain TypeScript that Node runs as it is, and the shared kit files it reads are named once in `package.json`, as `imports.#ouro-ax/*`.[^node] [Ouro AX](ax.md) shows the shadcn command that copies them, and where its files land; the command needs a `components.json`, which a Flutter repository does not have, so for this page the files from both of those folders were copied by hand into one folder of a bare Node project, with `"imports": { "#ouro-ax/*": "./ax/*" }` in its `package.json`. That layout is not the one the command writes.
2. **Run it on your interface, as it is.** For a CLI: `node ax/xray.ts --cli "node tool.mjs" --home .xray-home`. For an MCP server: `--mcp "node server.mjs"`. For an HTTP API: `--http <url> --routes routes.json`.[^kinds] The report lists the claims, what the calls returned and the fix.
3. **Fix the first `must`, and run it again,** then gate CI on `--conformance`, which needs an `--inventory` generated from your command table ([make your CLI conformant](ax-adopt.md#4-generate-the-inventory-and-ask-for-conformance) has the full command).

The copy and run steps were run for this page in that bare folder, without React, Tailwind or shadcn, against a plain Node CLI and a plain MCP server: the X-ray ran, printed its report and named the fix for the failing claims. The HTTP path and a Flutter-repository layout were not run for this page.

The X-ray makes no call that other people would see until a guard proves the target is a mock, so point it at made-up data ([the X-ray](ax-conformance.md)).[^safety]

## What is not yet there

- **Ouro check on a React Native or Flutter app.** React Native for Web and Flutter's web build produce pages a browser can open, and Ouro check opens built pages.[^check-web] Neither was tried, and a Flutter web build that draws to a canvas gives the check little to measure. Treat both as not yet verified.
- **Screens drawn by Ouro on those toolkits.** Composed cards need a kit that draws them, and Ouro ships a kit for neither React Native nor Flutter. The composed tree is Ouro's own contract ([composed UI](composed-ui.md)), and a team that wants cards on a native screen today uses a native kit for that screen.
- **Measured cost of keeping native codebases.** Ouro's position is that agents make a native app per platform cheap to maintain; the available [upkeep measurements](upkeep.md) do not establish that ([the decision](https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)).[^native] Nothing on this page asks your team to take it on.

[^surfaces]: docs/guides/ax.md verify:fileLine(docs/guides/ax.md, /Ouro AX is for the interfaces agents use: a CLI, an HTTP API or an MCP server/)
[^check-web]: docs/guides/guardrails.md verify:fileLine(docs/guides/guardrails.md, /opens the built app's pages at screen sizes from a phone to a wide desktop/)
[^outlines]: test/incumbent-fixture/xray.check.mjs verify:fileLine(test/incumbent-fixture/xray.check.mjs, /X-ray outlined something on the page of the incumbent's components/)
[^kits]: docs/platforms/README.md verify:fileLine(docs/platforms/README.md, /there is no Flutter, React Native or other cross-platform kit/)
[^native]: https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)
[^node]: docs/guides/ax.md verify:fileLine(docs/guides/ax.md, /Node strips the types/)
[^kinds]: docs/guides/ax-conformance.md verify:testExists(registry/ouro/ax/xray.test.mts::an MCP server: listed tools, annotations, a bad call refused naming the argument, an unknown tool, its inventory) verify:testExists(registry/ouro/ax/xray.test.mts::an HTTP API: JSON, one error shape, an index, errors that teach, refusals that change nothing, its inventory) verify:testExists(registry/ouro/ax/xray.test.mts::the kit's example tool conforms, and the X-ray acts on nothing)
[^safety]: docs/guides/ax-conformance.md verify:fileLine(docs/guides/ax-conformance.md, /every address it can see/)
[^electron-trial]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /tried on 2026-12-29 on GitHub-hosted machines/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Machines: macOS .*; Windows .*; Linux /) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Versions: Ouro UI v1\.3\.1432; Electron 45\.8\.2 .*Vite 8\.4\.6; React 19\.3\.1/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /with contextIsolation on, nodeIntegration off and the sandbox on/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /packaged with @electron\/packager, not signed/)
[^electron-screens]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Button reaches the main process and back: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Dialog and TextField: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Select: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /dark and X-ray: macOS passed, Windows passed, Linux passed/)
[^electron-cards]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /composed card: read and write run: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /composed card: consequential asks first: macOS passed, Windows passed, Linux passed/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /composed card: person-only hands off: macOS passed, Windows passed, Linux passed/)
[^electron-ax]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /started with the packaged app's own program and ELECTRON_RUN_AS_NODE=1/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Windows: 2 tools listed, must claims holding 3 of 3, exit 0/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Windows: 0 tools listed, must claims holding 0 of 0, exit 0 "no answer to initialize"/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /the app: macOS passed, Windows FAILED .*, Linux passed/)
[^electron-check]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /the built folder, every size, light and dark/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /with BROWSER_EXECUTABLE set to Electron: macOS stopped: Failed to create browser context/)
[^electron-fuse]: https://www.electronjs.org/docs/latest/tutorial/fuses verify:urlOk(https://www.electronjs.org/docs/latest/tutorial/fuses)
[^electron-base]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /built with Vite's default base, loadFile/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /page draws: macOS FAILED, Windows FAILED, Linux FAILED/)
[^electron-csp]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /the same policy, with OuroProvider strictCsp/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /blocked by the policy: macOS nothing, Windows nothing, Linux nothing/)
[^electron-no-preload]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /a build whose page needs the preload API/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /findings: page not ready; .*blank screen; console error/)
[^electron-blank]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /net::ERR_NO_BUFFER_SPACE on one file/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /all fifteen passed every check above/)
[^electron-linux]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /The SUID sandbox helper binary was found, but is not configured correctly/)
[^electron-needs]: docs/guides/installing.md verify:fileLine(docs/guides/installing.md, /In an app with Tailwind CSS v4 and an `@\/\*` path alias/)
[^electron-packaged-server]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt; docs/guides/evidence/2026-12-29-electron-trial.patch verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /started with the packaged app's own program and ELECTRON_RUN_AS_NODE=1/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /macOS: 2 tools listed, must claims holding 3 of 3, exit 0/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Windows: 2 tools listed, must claims holding 3 of 3, exit 0/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Linux: 2 tools listed, must claims holding 3 of 3, exit 0/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.patch, /app\.asar\/electron\/mcp-server\.mjs/)
[^electron-silent]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /The X-ray says a server that never answers conforms/)
[^electron-chromium]: evidence:docs/guides/evidence/2026-12-29-electron-trial.txt; docs/guides/browser-support.md verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.txt, /Electron 45\.8\.2 \(Chromium 156\./) verify:fileLine(docs/guides/browser-support.md, /documented Chromium floor is 150/) verify:fileLine(docs/guides/browser-support.md, /Chromium 149 to 157 can drop every later rule in a stylesheet/) verify:fileLine(docs/guides/browser-support.md, /This checks the stylesheet regression, not every component or platform/) verify:fileLine(docs/guides/browser-support.md, /a segment that is only a `var\(\)` reference; Chromium 158 fixed it/) verify:fileLine(docs/guides/browser-support.md, /Ouro's affected declarations now read the shape through a custom property instead/)
[^electron-newest]: docs/guides/evidence/2026-12-29-electron-trial.patch verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.patch, /npm create vite@latest/) verify:fileLine(docs/guides/evidence/2026-12-29-electron-trial.patch, /npm install -D --no-fund --no-audit electron /)
