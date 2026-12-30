export { repositoryIssues, repositoryOf, repositorySurfaces };
export type { FeelLine, Repository, RepositoryIssue, RepositorySurface, Walk };

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The repository rules: what Ouro check finds by reading the repository it runs in, with no page open.
//
//   no-duo-layout  an iPhone app with no iPhone Duo layout: nothing in its Swift reads the fold (OuroFoldReader,
//                  OuroFoldPosture, a hinge), or no workflow in .github/workflows runs it on an iPhone Duo.
//   no-feel-look   an app whose Ouro Feel tests never call look(), which runs the checks that need only a look at the
//                  screen. An app that calls single checks misses one added later, and nothing else says so.
//   no-walk        a surface people or agents use (an app, a site, an email, a command-line tool, an MCP server) that
//                  no one has walked: no ouro-check.json records a walk of it, or the walk it records is not one.
//
// A walk is one entry of "walks" in any ouro-check.json the repository tracks:
//
//   surface   "app", "site", "email", "cli" or "mcp"
//   flow      what was walked, in a few words: it names the walk in a finding
//   seats     who looked, and what each found: at least three, by name. For a screen, such as a new person, someone on
//             the largest text or a screen reader, someone on the other platform, a bad actor; for a command-line tool
//             or an MCP server, the calling agent, a confused agent and an agent on another harness.
//   copy      the words that were chosen: for each piece, where it is, at least three candidates, and the one kept
//   walked    the walk itself, as files the repository tracks, by their paths from its root: screenshots or a
//             recording for an app, a site or an email; a transcript of an agent doing a real job for a command-line
//             tool or an MCP server. A test is not a walk.
//
// The rules read tracked files only, so a build folder or an installed package is never a surface.
type Surface = "app" | "site" | "email" | "cli" | "mcp";

interface Walk {
  surface: Surface;
  flow: string;
  seats: Record<string, string>;
  copy: { where: string; candidates: string[]; chosen: string }[];
  walked: string[];
}

/** An Ouro Feel check for an app to call itself, because `look()` can't run it: the call, and where it goes with the line. */
interface FeelLine {
  call: string;
  line: string;
}

interface RepositoryIssue {
  rule: "no-duo-layout" | "no-feel-look" | "no-walk";
  element: string;
  detail: string;
}

// A surface the repository shows: the name its findings carry as their element, and the files that show it, by path.
interface RepositorySurface {
  surface: Surface;
  element: string;
  places: string[];
}

// A repository as the rules read it: the paths of its tracked files, from its root, and each one's text.
interface Repository {
  files: string[];
  read: (file: string) => string;
}

const SURFACES: readonly Surface[] = ["app", "site", "email", "cli", "mcp"];
const NAMES: Record<Surface, string> = { app: "app", site: "site", email: "email", cli: "command-line tool", mcp: "MCP server" };

// A folder that holds what the repository tests with, shows as an example or copies in, not what it ships.
const NOT_ITS_OWN = /^(?:node_modules|fixtures?|tests?|__tests__|examples?|templates?|vendor)$/i;
const isTest = (file: string) => /\.(?:test|spec)\.[a-z]+$/i.test(file) || file.split("/").slice(0, -1).some((part) => /^(?:tests?|__tests__)$/i.test(part) || /[a-z]Tests$/.test(part));
const isOwn = (file: string) => !isTest(file) && !file.split("/").slice(0, -1).some((part) => NOT_ITS_OWN.test(part));
const named = (places: string[]) => `${places.slice(0, 3).join(", ")}${places.length > 3 ? ` and ${places.length - 3} more` : ""}`;
const nameOf = (file: string) => file.split("/").at(-1)!;

const FOLD = /\bOuroFold(?:Reader|Posture)\b|\bhinge/i;
const DUO_RUN = /iPhone Duo|devicehub|duo-tour/i;
// The product a UI test drives, which has look(). OuroFeelCore alone is a unit test of a shape.
const FEEL = /^[ \t]*(?:@\w+[ \t]+)*(?:(?:public|package|internal|fileprivate|private)[ \t]+)?import[ \t]+OuroFeel[ \t]*(?:;|$)/m;
// Another type's own look() is not Feel's: the call must have look()'s arguments, and in a file that does not import
// OuroFeel it counts only on a value named feel. Inside an extension of OuroFeel it needs no value.
const LOOK = /(?<!\b[Ss]elf)\.look\(\s*(?:\)|on:|floating:)/;
const FEEL_LOOK = /\bfeel\.look\(/;
const OWN_LOOK = /\bextension[ \t]+OuroFeel\b[\s\S]*?(?<![.\w]|\bfunc )(?:self\.)?look\(\s*(?:\)|on:|floating:)/;
// Without comments, and with each string left empty, so a // or /* in one hides nothing after it.
const codeOf = (swift: string) => swift.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|\/\*[\s\S]*?\*\/|\/\/.*$/gm, (found) => (found.startsWith('"') ? '""' : ""));
const CODE = /\.(?:[cm]?[jt]sx?|py|swift|rs|go)$/;
const PICTURE = /\.(?:png|jpe?g|webp|gif|heic|avif|mp4|mov|webm)$/i;
const MAIL_PACKAGES = ["resend", "nodemailer", "postmark", "@sendgrid/mail", "mailgun.js", "mailersend", "react-email", "@react-email/components", "@aws-sdk/client-ses"];

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// Whether an Xcode project or an XcodeGen file builds for iPhone: an iPad-only target (device family 2) does not.
const buildsForIphone = (file: string, text: string) =>
  nameOf(file) === "project.yml"
    ? /\bplatform:\s*\[?[^\n\]]*\biOS\b|\bsupportedDestinations:\s*\[[^\]]*\biOS\b|\bTARGETED_DEVICE_FAMILY:\s*"?1/.test(text)
    : /SDKROOT = iphoneos|IPHONEOS_DEPLOYMENT_TARGET/.test(text) && (!/TARGETED_DEVICE_FAMILY/.test(text) || /TARGETED_DEVICE_FAMILY = "?1/.test(text));

/**
 * The surfaces a repository shows, in the order the findings list them, with the files that show one, by path. A
 * finding's element shortens a long list of files; `places` is the list unshortened, for a report with room for it.
 */
function repositorySurfaces({ files, read }: Repository, pages = false): RepositorySurface[] {
  const own = files.filter(isOwn).sort();
  const packages = own.filter((file) => nameOf(file) === "package.json").map((file) => ({ file, manifest: record(json(read(file))) }));
  const depends = (names: string[]) => packages.filter(({ manifest }) => names.some((name) => name in record(manifest["dependencies"]) || name in record(manifest["devDependencies"]))).map(({ file }) => file);
  const wrangler = own.filter((file) => /^wrangler\.(?:toml|jsonc?)$/.test(nameOf(file)));
  const found: Record<Surface, string[]> = {
    app: own.filter((file) => /\.xcodeproj\/project\.pbxproj$/.test(file) || nameOf(file) === "project.yml" || nameOf(file) === "AndroidManifest.xml"),
    site: pages ? ["the pages this run checked"] : [...wrangler, ...own.filter((file) => nameOf(file) === "index.html")],
    email: [...depends(MAIL_PACKAGES), ...wrangler.filter((file) => /\bsend_email\b/.test(read(file))), ...own.filter((file) => file.split("/").slice(0, -1).includes("emails"))],
    cli: [
      ...packages.filter(({ manifest }) => manifest["bin"] !== undefined).map(({ file }) => file),
      ...own.filter(
        (file) =>
          (nameOf(file) === "Package.swift" && /\.executableTarget\(/.test(read(file))) ||
          (nameOf(file) === "Cargo.toml" && /^\[\[bin\]\]/m.test(read(file))) ||
          (nameOf(file) === "pyproject.toml" && /^\[project\.scripts\]/m.test(read(file))),
      ),
    ],
    mcp: [...depends(["@modelcontextprotocol/sdk"]), ...own.filter((file) => CODE.test(file) && file.replace(CODE, "").split("/").some((part) => /^mcp(?:[-_]server)?$/i.test(part)))],
  };
  return SURFACES.filter((surface) => found[surface].length).map((surface) => {
    const places = [...new Set(found[surface])];
    return { surface, element: `${NAMES[surface]} (${named(places)})`, places };
  });
}

// What a walk lacks, each lack as the words that follow "its walk … in ouro-check.json"; none when it is one.
function lacks(entry: Record<string, unknown>, surface: Surface, tracked: Set<string>): string[] {
  const problems: string[] = [];
  const seats = Object.values(record(entry["seats"])).filter((found) => typeof found === "string" && found.trim() !== "").length;
  if (seats < 3) problems.push(`looks from ${seats} seat${seats === 1 ? "" : "s"}, not at least three`);
  const copy = list(entry["copy"]);
  if (!copy.length) problems.push("keeps no piece of copy");
  for (const piece of copy.map(record)) {
    const where = typeof piece["where"] === "string" ? piece["where"] : "a piece of copy";
    const candidates = new Set(list(piece["candidates"]).filter((text) => typeof text === "string" && text.trim() !== ""));
    if (candidates.size < 3) problems.push(`has ${candidates.size} candidates for ${where}, not at least three`);
    else if (!candidates.has(piece["chosen"])) problems.push(`chose none of its candidates for ${where}`);
  }
  const walked = list(entry["walked"]).map(String);
  const missing = walked.filter((file) => !tracked.has(file));
  const screen = surface !== "cli" && surface !== "mcp";
  if (missing.length) problems.push(...missing.map((file) => `names ${file}, which the repository does not track`));
  else if (walked.length && walked.every(isTest)) problems.push(`names only tests (${walked.join(", ")}); a test is not a walk`);
  else if (!walked.some((file) => !isTest(file) && PICTURE.test(file) === screen)) problems.push(screen ? "names no screenshot or recording of it" : "names no transcript of an agent doing a real job");
  return problems;
}

/**
 * The repository's findings: an iPhone app with no iPhone Duo layout, an app whose Ouro Feel tests never call
 * look(), and each surface with no walk on record.
 * `pages` says this run is checking pages, so the repository has a site whatever its files show; `config` is the
 * run's own config, by its path from the root, read for walks beside every tracked ouro-check.json. `lines` are the
 * Ouro Feel calls each iPhone app has to write; one its tests lack is found, unless a comment in them says why the app
 * has no use for it: `// No feel.keepsMoving: nothing here slides.`
 * @claim "one its tests lack is found, unless a comment in them says why the app has no use for it" scripts/check/check-repository.test.mts verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > a check every app has to call for itself is found with its line where an iPhone app's Feel tests lack it, and a call or a reason passes)
 * @claim "an app whose Ouro Feel tests never call" scripts/check/check-repository.test.mts verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > an app whose Ouro Feel tests never call look() is found with the tests named, and one call in any of them passes)
 * @claim "an iPhone app with no iPhone Duo layout" scripts/check/check-repository.test.mts verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > an iPhone app with no fold layout and no iPhone Duo run in CI is found, and the finding says which is missing)
 * @claim "each surface with no walk on record" scripts/check/check-repository.test.mts verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > each surface people or agents use is found where the repository shows it: an app, a site, an email, a command-line tool and an MCP server)
 * @claim "read for walks beside every tracked ouro-check.json" scripts/check/check-repository.test.mts verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > a surface passes with a walk in any tracked ouro-check.json: three seats, three candidates for a piece of copy with one chosen, and a real walk)
 */
function repositoryIssues(repo: Repository, pages = false, config?: string, lines: FeelLine[] = []): RepositoryIssue[] {
  const { files, read } = repo;
  const issues: RepositoryIssue[] = [];
  const own = files.filter(isOwn).sort();

  const projects = own.filter((file) => /\.xcodeproj\/project\.pbxproj$/.test(file) || nameOf(file) === "project.yml");
  const iphone = projects.find((file) => buildsForIphone(file, read(file)));
  if (iphone !== undefined) {
    const missing = [
      ...(own.some((file) => file.endsWith(".swift") && FOLD.test(read(file))) ? [] : ["no fold layout in its Swift (no OuroFoldReader, OuroFoldPosture or hinge)"]),
      ...(files.some((file) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file) && DUO_RUN.test(read(file))) ? [] : ["no workflow in .github/workflows runs it on an iPhone Duo"]),
    ];
    if (missing.length) issues.push({ rule: "no-duo-layout", element: `iPhone app (${iphone})`, detail: missing.join(", and ") });
  }

  const swift = files.filter((file) => file.endsWith(".swift")).sort().map((file) => ({ file, text: codeOf(read(file)) }));
  const feel = swift.filter(({ text }) => FEEL.test(text));
  if (feel.length && !feel.some(({ text }) => LOOK.test(text)) && !swift.some(({ text }) => FEEL_LOOK.test(text) || OWN_LOOK.test(text))) {
    const project = iphone ?? own.find((file) => /\.xcodeproj\/project\.pbxproj$/.test(file) || nameOf(file) === "project.yml") ?? feel[0]!.file;
    issues.push({ rule: "no-feel-look", element: `${iphone === undefined ? "app" : "iPhone app"} (${project})`, detail: `its Ouro Feel tests (${named(feel.map(({ file }) => file))}) never call look(), so a check of that kind Ouro Feel adds never runs on it` });
  }
  // A test belongs to the project in the nearest folder above it, so a Mac app's tests don't speak for an iPhone app beside it.
  const folderOf = (project: string) => project.replace(/(?:[^/]+\.xcodeproj\/)?[^/]+$/, "");
  const onIphone = ({ file }: { file: string }) => {
    const above = projects.filter((project) => file.startsWith(folderOf(project)));
    const nearest = Math.max(...above.map((project) => folderOf(project).length));
    return !above.length || above.some((project) => folderOf(project).length === nearest && buildsForIphone(project, read(project)));
  };
  if (iphone !== undefined && feel.some(onIphone)) {
    for (const { call, line } of lines) {
      const called = new RegExp(`(?<!\\bfunc[ \\t]+)\\b${call}\\(`);
      const unneeded = new RegExp(`//[ \\t]*No feel\\.${call}:[ \\t]*\\S`);
      if (swift.some(({ text }) => called.test(text)) || feel.some(({ file }) => unneeded.test(read(file)))) continue;
      issues.push({ rule: "no-feel-look", element: `iPhone app (${iphone})`, detail: `its Ouro Feel tests never call ${call}(), which look() can't run for it. ${line}` });
    }
  }

  const tracked = new Set(files);
  const configs = [...new Set([...files.filter((file) => nameOf(file) === "ouro-check.json").sort(), ...(config === undefined ? [] : [config])])];
  const walks = configs.flatMap((file) =>
    list(record(json(read(file)))["walks"])
      .filter((entry) => typeof entry === "object" && entry !== null)
      .map((entry) => ({ file, entry: record(entry) })),
  );
  for (const { surface, element } of repositorySurfaces(repo, pages)) {
    const mine = walks.filter(({ entry }) => entry["surface"] === surface);
    if (!mine.length) issues.push({ rule: "no-walk", element, detail: `no ouro-check.json records a walk of this ${NAMES[surface]}` });
    for (const { file, entry } of mine) {
      const problems = lacks(entry, surface, tracked);
      if (problems.length) issues.push({ rule: "no-walk", element, detail: `its walk${typeof entry["flow"] === "string" ? ` "${entry["flow"]}"` : ""} in ${file} ${problems.join("; ")}` });
    }
  }
  return issues;
}

/** The repository whose root `root` is, read by its tracked files; null when the folder is not a repository's root. */
function repositoryOf(root: string): Repository | null {
  if (!existsSync(join(root, ".git"))) return null;
  let listed: string;
  try {
    listed = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
  return {
    files: listed.split("\0").filter(Boolean),
    read: (file) => {
      try {
        return readFileSync(join(root, file), "utf8");
      } catch {
        return "";
      }
    },
  };
}
