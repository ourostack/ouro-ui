import { afterEach, describe, expect, it } from "vitest";
import { findForNowIssues } from "@/registry/ouro/check/for-now-check";
import { settleHtml } from "@/registry/ouro/lib/ouro/live-facts";

// Ouro check's for-now rule in a real browser. scripts/check/check.test.mts runs the whole check on its fixture pages.

const state = window as unknown as { __ouroCheckRef?: number };
let host: HTMLDivElement | undefined;

afterEach(() => {
  host?.remove();
  delete state.__ouroCheckRef;
});

const found = (html: string) => {
  host?.remove();
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return findForNowIssues().map((issue) => issue.detail);
};
const lines = (all: string[]) => found(all.map((line) => `<p>${line}</p>`).join(""));

describe("findForNowIssues", () => {
  it("finds a version, what is coming, what isn't ready and a test stage", () => {
    expect(
      lines(["Coming in 1.2", "On its way to the App Store", "It comes in a later release.", "There is no app yet.", "Watch faces aren't available on iPad yet.", "Join the beta.", "Works best for now on iPhone.", "Later this year it will learn your route.", "The latest version is quicker.", "You need version 4", "This is 1.2"]),
    ).toEqual([
      'says what is coming: "Coming in 1.2"',
      'says what is on its way: "On its way to the App Store"',
      'says what comes later: "a later release"',
      `says what isn't ready: "no app yet"`,
      `says what isn't ready: "aren't available on iPad yet"`,
      'says a test stage: "the beta"',
      'says how it is for now: "for now"',
      'says what comes later: "Later this year"',
      'says which version is out: "The latest version"',
      'says a version number: "version 4"',
      'says a version number: "This is 1.2"',
    ]);
  });

  it("finds words split by a tag once, where they are read together", () => {
    expect(found("<p>Desktop sync is coming <strong>soon</strong>.</p>")).toEqual(['says what is coming: "coming soon"']);
    expect(found("<p>Coming soon, in the <b>public beta</b>.</p>")).toHaveLength(2);
    expect(found("<p>Public beta. Sync is coming <b>soon</b>.</p>")).toEqual(['says a test stage: "Public beta"', 'says what is coming: "coming soon"']);
    expect(found("<h2>Drift <span>Beta</span></h2>")).toEqual(['says a test stage: "Beta"']);
  });

  it("finds a claim a tag splits beside another match, and joins no words across what it leaves out", () => {
    expect(found("<p><span>There is no native plugin yet.</span> Sync isn't <b>available</b> yet.</p>")).toEqual([
      `says what isn't ready: "no native plugin yet"`,
      `says what isn't ready: "isn't available yet"`,
    ]);
    expect(found("<p>Your microphone hasn't been <b>tested</b> yet. Sync isn't <b>available</b> yet.</p>")).toEqual([`says what isn't ready: "isn't available yet"`]);
    expect(found("<p>No <span data-ouro-read>need to install a </span>native plugin yet.</p>")).toEqual([]);
    expect(found('<p>Coming <span data-ouro-allow="for-now" data-ouro-allow-why="A quote">back, and </span>soon</p>')).toEqual([]);
  });

  it("reads a phrase with the sentence around it, whatever part of it a tag styles", () => {
    for (const line of [
      "Your <b>invoice</b> hasn't been released yet.",
      "The pharmacy is <b>not open yet</b>. Check hours.",
      "No native plugin yet<b>?</b> Install one.",
      "His early music was <em>experimental</em>.",
      "An <em>experimental</em>, randomized trial.",
      "<em>Experimental</em>?",
    ])
      expect(lines([line]), line).toEqual([]);
    expect(found("<h2>Sign-ups <b>Not open yet</b></h2>")).toEqual([`says what isn't ready: "Not open yet"`]);
    expect(found("<p>There is <b>no native plugin yet</b>.</p>")).toEqual([`says what isn't ready: "no native plugin yet"`]);
  });

  it("reads a piece by itself when nothing separates it from the next", () => {
    expect(found("<p><span>Tide</span><span>Coming soon</span></p>")).toEqual(['says what is coming: "Coming soon"']);
    expect(found("<p><span>Coming soon</span><span>Tide</span></p>")).toEqual(['says what is coming: "Coming soon"']);
    expect(found("<p>New in 1.2 <a>See what changed</a></p>")).toEqual(['says a version number: "in 1.2"']);
  });

  it("reads a label a tag splits, and a word that starts a sentence before a tag", () => {
    for (const line of ["Not <b>open</b> yet", "Not open <b>yet</b>", "Waiting for <b>review</b>", "<b>Sign-ups</b> not open yet", "Not open yet <a>Join the waitlist</a>", "Experimental <a>Learn more</a>", "You have <b>2.4.1</b>."]) expect(lines([line]), line).toHaveLength(1);
    expect(lines(["Experimental <a>design</a> helps us learn.", "The pharmacy is <i>still</i> not open yet", "Experimental <a>React</a> features can change.", "Experimental <code>fetch</code> caching is on."])).toEqual([]);
  });

  it("leaves out the reader's own thing, not a thing of the product's made for them", () => {
    for (const line of [
      "Native plugin for your Codex agents on Windows hasn't been proven yet.",
      "Sync for your notes across every device hasn't been released yet.",
      "Your agents<br>The Codex plugin hasn't been proven in daily use yet",
      "The app your team uses hasn't been released yet.",
      "The plugin that runs your agents hasn't been proven in daily use yet.",
    ])
      expect(lines([line]), line).toHaveLength(1);
    expect(lines(["Sorry, your invoice hasn't been released yet.", "Pay later if your invoice hasn't been released yet.", "The refund to your card hasn't been released yet.", "It looks like your refund hasn't been released yet.", "We noticed that your invoice hasn't been released yet."])).toEqual([]);
  });

  it("ends a clause at a line break, unless the next line goes on in lower case", () => {
    expect(lines(["Your <b>invoice</b> hasn't been released yet<br>Contact us", "Your invoice<br>hasn't been released yet", "Offline maps<br>Your invoice isn't ready yet"])).toEqual([]);
    expect(lines(["Desktop sync is coming<br>soon", "New in 1.2<br>See what changed", "Tide<br>Not open yet"])).toHaveLength(3);
  });

  it("reads a phrase over a line break, drawn or not, and a label on a line of its own in any case", () => {
    for (const line of [
      "Desktop sync is coming <br>soon",
      "Sync isn't <br>ready yet",
      "Coming <br>Soon",
      "Coming to <br>Android",
      "Coming to <br hidden>Android",
      "Codex plugin<br>experimental",
      "<b>Codex plugin</b><br>not open yet",
      "Experimental<br>connects through the server",
      "Experimental <br>Connects through the server",
      "Not open<br>yet",
      "Support for <br>Windows isn't ready yet",
      "Sync doesn't support <br>Windows yet",
      "iPhone app <br>In review",
      "<b>Android app</b> <br>Not ready yet",
      "Android app <br>On its way",
      "Waiting for App <br>Review",
    ])
      expect(lines([line]), line).toHaveLength(1);
    expect(lines(["In review<br>By Sam", "Rating rose from <b>4.2</b><br>to 4.8 this year"])).toEqual([]);
  });

  it("joins no words across a block that stands between them", () => {
    expect(found("<div>No <div data-ouro-read>need to install a</div> native plugin yet.</div>")).toEqual([]);
    expect(found("<div>Coming <pre>back</pre> soon</div>")).toEqual([]);
    expect(found("<div>Coming<br><p>soon</p></div>")).toEqual([]);
    expect(found("<p><br>Coming soon</p>")).toEqual(['says what is coming: "Coming soon"']);
    expect(found("<div>Coming <p>back</p> soon</div>")).toEqual([]);
    expect(found("<p>Sync <code>push</code> isn't ready yet.</p>")).toHaveLength(1);
  });

  it("reads a block's text once, however many pieces it is in", () => {
    const read = (pieces: number) => {
      const replace = String.prototype.replace;
      let characters = 0;
      String.prototype.replace = function (this: string, ...args: [never, never]) {
        characters += this.length;
        return replace.apply(this, args);
      };
      try {
        expect(found(`<p>${"<b>word</b> and ".repeat(pieces)}</p>`)).toEqual([]);
      } finally {
        String.prototype.replace = replace;
      }
      return characters;
    };
    expect(read(400) / read(100)).toBeLessThan(5);
  });

  it("finds an Experimental label, not the word styled inside a sentence", () => {
    expect(found("<p><strong>Experimental</strong> design helps us learn.</p>")).toEqual([]);
    expect(found("<h2>Drift <span>Experimental</span></h2>")).toEqual(['says a test stage: "Experimental"']);
    expect(found('<p><span style="display:inline-block">Experimental</span> design tools</p>')).toEqual(['says a test stage: "Experimental"']);
  });

  it("leaves out the title of what isn't drawn, and of code", () => {
    expect(found('<p title="Coming soon" hidden>Sync</p><code title="Coming soon">sync</code>')).toEqual([]);
    expect(found('<p title="Coming soon">Sync</p>')).toHaveLength(1);
  });

  it.each([
    "Currently iPhone only.",
    "Waiting for review",
    "Version 1.2 is waiting for review.",
    "Android is next.",
    "Not on the App Store yet.",
    "We don't support Windows yet.",
    "We haven't shipped sync yet.",
    "Launching in spring.",
    "Support for French is planned.",
    "Offline maps are coming in 12.4.",
    "Current download: 2.4",
    "Alpha — for early testers",
    "Meal planning is on the way.",
    "Something new is on its way.",
    "Offline maps: not yet available.",
  ])("finds what is only so for now in: %s", (line) => {
    expect(lines([line])).toHaveLength(1);
  });

  it.each([
    "Ships a native OpenClaw plugin, and hasn't been proven in daily use yet",
    "Connects through Desk's MCP server; no native Codex plugin yet",
    "Experimental",
    "Not open yet",
    "not open for sign-ups yet",
    "Sync hasn't been released yet.",
    "Sign-ups aren't open yet.",
    "Works with your calendar and hasn't been proven in daily use yet.",
    "No native plug-in yet",
    "The app hasn't been tested on iOS 18.2 yet.",
  ])("finds a readiness claim unless it reads its source: %s", (line) => {
    expect(lines([line])).toHaveLength(1);
    expect(found(`<p data-ouro-read>${line}</p>`)).toEqual([]);
  });

  it.each([
    "Order on its way",
    "Your order is on its way",
    "Find a café on the way.",
    "Your invoice isn't ready yet",
    "No messages yet",
    "No apps yet",
    "Not yet",
    "Haven't tried it yet? Start here.",
    "No plugins yet",
    "No payment plugin yet? Install one to start taking payments.",
    "Your email address hasn't been verified yet.",
    "Your microphone hasn't been tested yet.",
    "Your new app hasn't been built yet.",
    "Your latest invoice hasn't been released yet.",
    "Your latest invoice for March hasn't been released yet.",
    "The pharmacy is not open yet. Check today's hours.",
    "Have you been home yet?",
    "Experimental design helps us learn.",
    "You're currently signed in as Sam.",
    "Save this version",
    "Read the current version of the policy.",
    "Out soon after sunrise, back by noon.",
    "This version is from 12 December 2026.",
  ])("lets through what a page says truthfully on any day: %s", (line) => {
    expect(lines([line])).toEqual([]);
  });

  it("finds one in a name, a tooltip and a picture's words, and says where", () => {
    expect(found('<img alt="Coming soon" src="data:,"><button aria-label="Sync, coming soon" title="Sync">S</button>')).toEqual([
      'says what is coming in its alt: "Coming soon"',
      'says what is coming in its aria-label: "coming soon"',
    ]);
  });

  it("lets through what stays true: ordinary words, dated history, code, and what isn't drawn", () => {
    expect(
      lines(["Your order is on its way home.", "Not now", "Split it 3.5 ways.", "Alpha channel", "1.2.0, 3 December 2026: faster maps.", "<code>npm i tide@1.2.0</code>", "<span hidden>Coming soon</span>"]),
    ).toEqual([]);
    expect(found("<ul><li>Version 1.2 <time>December</time></li></ul>")).toEqual([]);
  });

  it("reads a line in a plain block, and names the element by its id", () => {
    expect(found('<div id="notes">Version 1.2</div>')).toEqual(['says a version number: "Version 1.2"']);
    expect(findForNowIssues()[0]!.element).toBe('div#notes "Version 1.2"');
    expect(found('<div id="notes">Version 1.2, 3 December 2026</div>')).toEqual([]);
  });

  it("passes a line tied to its source, and one that opted out with a reason only", () => {
    const page = '<main><p data-ouro-until="app-store 1.2">Version 1.2 is coming soon.</p><p>Tides, at a glance.</p></main>';
    expect(found(page)).toHaveLength(1);
    expect(found(settleHtml(page, { "app-store": "1.1" }))).toEqual([]);
    expect(host!.textContent).toContain("coming soon");
    expect(found(settleHtml(page, { "app-store": "1.2" }))).toEqual([]);
    expect(host!.textContent).toBe("Tides, at a glance.");
    expect(found('<p data-ouro-allow="for-now">Coming soon</p>')).toHaveLength(1);
    expect(found('<p data-ouro-allow="for-now" data-ouro-allow-why="A film\'s title">Coming soon</p>')).toEqual([]);
  });
});
