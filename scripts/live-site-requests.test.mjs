import assert from "node:assert/strict";
import { test } from "node:test";
import { askCloudflare, countRequests, daysBefore, senderOf } from "./live-site-requests.mjs";
import { issueBody, lookAt, MISSING, readSites, report, titleOf } from "./live-sites.mjs";

const SITE = { url: "https://ui.example/", repo: "o/a", zone: "example" };
const DAY = "2026-12-27";
const RUN = "https://run";
const HEADLESS = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/158.0.8127.18 Safari/537.36";
const PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.8127.18 Mobile Safari/537.36";
const PERSON = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
const WEB_VIEW = "Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.8127.18 Mobile Safari/537.36";

const WEBKIT = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const none = { findings: [], line: "" };
const day = async (...args) => (await countRequests(SITE, [DAY], cloudflare(...args)))[0];

/** Cloudflare's answers for a day: `[user agent, count, verified bot category]` each, and `[address, user agent, count]` each. */
const cloudflare = (agents, addresses = []) => async (path, body) => {
  if (!body) return { result: [{ id: "z" }] };
  const answer = body.query.includes("addresses: http")
    ? { addresses: addresses.map(([clientIp, userAgent, count]) => ({ count, dimensions: { clientIp, userAgent, verifiedBotCategory: "" } })) }
    : body.query.includes("datetimeMinute")
      ? { minutes: [{ count: 14_975, dimensions: { datetimeMinute: "2026-12-27T09:13:00Z" } }, { count: 900, dimensions: { datetimeMinute: "2026-12-27T09:06:00Z" } }] }
      : {
          total: agents.length ? [{ count: agents.reduce((sum, [, count]) => sum + count, 0) }] : [],
          senders: agents.map(([userAgent, count, verifiedBotCategory = ""]) => ({ count, dimensions: { userAgent, verifiedBotCategory } })),
        };
  return { data: { viewer: { zones: [answer] } } };
};
const fakeGh = (issues) => {
  const calls = [];
  const gh = (...args) => {
    if (args[1] === "list") return JSON.stringify(issues);
    calls.push(args);
    return "https://github.com/o/r/issues/1\n";
  };
  return { gh, calls };
};

test("Spoonjoy's listed site counts the missed flood without restoring its live crawl", async () => {
  const sites = readSites();
  const site = sites.find(({ url }) => url === "https://spoonjoy.app/");
  assert.ok(site, "Spoonjoy must be included in Live sites");
  assert.equal(site.repo, "spoonjoy/spoonjoy-v2");
  assert.deepEqual(lookAt(site), [site.url, site.url + MISSING]);
  const asked = [];
  const counted = await countRequests(site, [DAY, "2026-12-26"], (path, body) => {
    asked.push({ path, body });
    return cloudflare([[HEADLESS, 20_000]])(path, body);
  }, sites);
  assert.equal(asked[0].path, "/zones?name=spoonjoy.app");
  assert.ok(asked.slice(1).every(({ body }) => body.variables.host === "spoonjoy.app" && body.variables.from === `${DAY}T00:00:00Z`));
  assert.deepEqual(counted.map(({ day }) => day), [DAY]);
  assert.match(counted[0].line, /20,000 requests on 2026-12-27/);
  const { gh, calls } = fakeGh([]);
  report(site, [], RUN, gh, counted);
  assert.match(calls.at(-1).at(-1), /Something flooded this site/);
  assert.match(calls.at(-1).at(-1), /https:\/\/spoonjoy\.app\//);
});

test("an automated browser's flood is one sender whatever devices it plays, with its agents, count and busiest minutes", async () => {
  // 27 December 2026 on ui.ouroboros.bot, and the largest other tool that day.
  const flood = await day([[HEADLESS, 75_114], [PHONE, 70_739], ["node", 2_491]]);
  assert.equal(flood.findings.length, 1);
  const { gh, calls } = fakeGh([]);
  report(SITE, [], RUN, gh, [flood]);
  const body = calls.at(-1).at(-1);
  assert.ok(body.includes(`| 2026-12-27 | \`${HEADLESS}\`<br>\`${PHONE}\` | 145,853 | 09:13 (14,975), 09:06 (900) |`), body);
  assert.doesNotMatch(body, /finds 0 things/);
});

test("a day with no sender over the limit says the total and the busiest tool, and closes the site's issue", async () => {
  const quiet = await day([[HEADLESS, 2_640], [PERSON, 2_000], ["node", 10_000]]);
  assert.deepEqual(quiet.findings, []);
  const { gh, calls } = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: "" }]);
  assert.match(report(SITE, [], RUN, gh, [quiet]), /14,640 requests on 2026-12-27: nothing flooded it; the busiest tool, `node`, sent 10,000$/);
  assert.equal(calls[0][1], "close");
  assert.match(calls[0].at(-1), /14,640 requests on 2026-12-27/);
});

test("a site whose requests can't be read says so on its issue and never passes as clean", async () => {
  const fails = async () => {
    throw new Error("Cloudflare answered 200: Zone not found");
  };
  const noZone = async () => ({ result: [] });
  for (const [ask, why] of [[undefined, /has no CLOUDFLARE_ANALYTICS_TOKEN/], [fails, /Zone not found/], [noZone, /can't read the zone example/], [cloudflare([]), /no requests for it that day/]]) {
    const counted = await countRequests(SITE, daysBefore(Date.parse("2026-12-28T08:11:00Z")), ask);
    assert.deepEqual(counted.map((one) => one.day), [DAY], "older days are left to the next run");
    const { gh, calls } = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: "" }]);
    assert.match(report(SITE, [], RUN, gh, counted), why);
    assert.deepEqual(calls.map((call) => call[1]), ["comment", "edit"]);
    assert.match(calls[1].at(-1), /could not be read/);
    assert.match(calls[1].at(-1), why);
  }
});

test("a day before a site's since is not read, and one without a request from then on is a finding, however long the gap", async () => {
  const days = daysBefore(Date.parse("2026-12-31T08:11:00Z"));
  const count = (since, byDay) => countRequests({ ...SITE, since }, days, (path, body) => {
    const requests = byDay[days.indexOf(body?.variables.from.slice(0, 10))];
    return cloudflare(requests ? [["node", requests]] : [])(path, body);
  });
  const unread = async (...args) => (await count(...args)).flatMap(({ day, findings }) => findings.map(() => days.indexOf(day)));
  assert.deepEqual(await unread("2026-12-28", [5, 5, 5, 0, 0, 0, 5]), [], "a request before the site was listed changes nothing");
  assert.deepEqual(await unread("2026-12-28", [0, 5, 5, 0, 0, 0, 0]), [0]);
  assert.deepEqual(await unread("2026-12-01", [5, 0, 0, 0, 0, 0, 0]), [1, 2, 3, 4, 5, 6]);

  for (const [since, line] of [["2026-12-28", /5 requests on 2026-12-30/], ["2026-12-31", /its requests are counted from 2026-12-31$/]]) {
    const { gh, calls } = fakeGh([{ number: 7, title: titleOf(SITE), state: "CLOSED", body: "" }]);
    assert.match(report(SITE, [], RUN, gh, await count(since, [5, 5, 5, 0, 0, 0, 0])), line);
    assert.deepEqual(calls, [], "its closed issue stays closed");
  }
  for (const ask of [undefined, async () => ({ result: [] })]) {
    assert.deepEqual((await countRequests({ ...SITE, since: "2026-12-31" }, days, ask))[0].findings, [], "nothing to read yet, so nothing unread");
    assert.equal((await countRequests({ ...SITE, since: "2026-12-30" }, days, ask))[0].findings.length, 1);
  }
});

test("a day no run could read is read by a later one, and an older flood is told once", async () => {
  const days = daysBefore(Date.parse("2026-12-29T08:11:00Z"));
  assert.deepEqual([days[0], days[1], days.length], ["2026-12-28", DAY, 7]);
  const ask = (path, body) => cloudflare([["node", body?.variables.from.startsWith(DAY) ? 50_000 : 5]])(path, body);
  const counted = await countRequests(SITE, days, ask);
  const missed = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: "" }]);
  assert.match(report(SITE, [], RUN, missed.gh, counted), /5 requests on 2026-12-28: .*; 50,000 requests on 2026-12-27: `node` sent 50,000/);
  const body = missed.calls.at(-1).at(-1);
  assert.match(body, /\| 2026-12-27 \| `node` \| 50,000 \|/);

  const next = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body }]);
  report(SITE, [], RUN, next.gh, counted);
  assert.deepEqual(next.calls.map((call) => call[1]), ["close"], "told already, so the site is clean");
  const page = { rule: "axe", page: "/", width: 1, height: 1, theme: "light", element: "p", detail: "d" };
  const other = fakeGh([{ number: 7, title: titleOf(SITE), state: "CLOSED", body }]);
  report(SITE, [page], RUN, other.gh, counted);
  assert.doesNotMatch(other.calls.at(-1).at(-1), /flooded/);
  assert.match(other.calls.at(-1).at(-1), /<!-- ouro-requests \["2026-12-27"\] -->/, "the issue still knows after other news");
});

test("a site with no zone in the list says its requests are not counted, in the run, on an open issue and when it closes", async () => {
  const counted = await countRequests({ ...SITE, zone: undefined }, [DAY], undefined);
  const { gh, calls } = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: "" }]);
  assert.match(report(SITE, [], RUN, gh, counted), /not counted/);
  assert.match(calls[0].at(-1), /not counted/);
  assert.match(issueBody(SITE, [{ rule: "axe", page: "/", element: "p", detail: "d" }], RUN, counted), /not counted/);
});

test("sites that share a host are each counted without the other's requests, in every question asked, and a site that is its whole host is asked for whole", async () => {
  const at = (url) => ({ ...SITE, url });
  const sites = ["https://a.example/", "https://a.example/one/", "https://a.example/one/x/", "https://b.example/"].map(at);
  const filters = async (site) => {
    const asked = [];
    const answer = cloudflare([["node", 20_000], [PERSON, 20_000]], [["203.0.113.9", PERSON, 20_000]]);
    await countRequests(site, [DAY], (path, body) => (body && asked.push(...body.query.match(/clientRequestHttpHost: \$host.*?(?=\}\) \{ count)/g)), answer(path, body)), sites);
    assert.equal(asked.length, 5, "the total, the senders, the addresses and both floods' minutes");
    return asked;
  };
  const without = (path) => `{ clientRequestPath_neq: "${path}" }, { clientRequestPath_notlike: "${path}/%" }`;
  const within = (path) => `{ OR: [{ clientRequestPath: "${path}" }, { clientRequestPath_like: "${path}/%" }] }`;
  for (const filter of await filters(sites[0])) assert.ok(filter.includes(`AND: [${without("/one")}, ${without("/one/x")}]`), filter);
  for (const filter of await filters(sites[1])) assert.ok(filter.includes(`AND: [${within("/one")}, ${without("/one/x")}]`), filter);
  for (const filter of await filters(sites[2])) assert.ok(filter.includes(`AND: [${within("/one/x")}]`), filter);
  for (const filter of await filters(sites[3])) assert.doesNotMatch(filter, /clientRequestPath/);
});

test("ordinary browsers count only at addresses that ask like a machine, added up across devices, and no address is shown", async () => {
  const people = await day([[PERSON, 40_000]], Array.from({ length: 400 }, (_, i) => [`192.0.2.${i}`, PERSON, 100]));
  assert.deepEqual(people.findings, []);
  const tool = await day([[WEBKIT, 9_500], [FIREFOX, 9_500], [PERSON, 50]], [["192.0.2.1", WEBKIT, 9_500], ["192.0.2.2", FIREFOX, 9_500], ["192.0.2.3", PERSON, 50]]);
  assert.equal(tool.findings[0].count, 19_000);
  assert.deepEqual(tool.findings[0].agents, [WEBKIT, FIREFOX]);
  const mixed = await day([[HEADLESS, 9_900], [WEBKIT, 9_900]], [["192.0.2.1", HEADLESS, 9_900], ["192.0.2.1", WEBKIT, 9_900]]);
  assert.equal(mixed.findings[0].count, 19_800, "Chromium and WebKit from one tool");
  const alone = await day([[HEADLESS, 50_000], [WEBKIT, 11_000]], [["192.0.2.1", HEADLESS, 50_000], ["192.0.2.1", WEBKIT, 11_000]]);
  assert.deepEqual(alone.findings.map(({ count }) => count), [50_000, 11_000], "no request is told twice");
  assert.doesNotMatch(tool.line + issueBody(SITE, [], RUN, [tool]), /192\.0\.2/);
});

test("search engines and crawlers that say whose they are are nobody's tool of ours, and ours that say so still count", async () => {
  assert.deepEqual((await day([["Googlebot", 50_000, "Search Engine Crawler"], ["Mozilla/5.0 (compatible; X/1.0; +https://x.example/bot)", 50_000]])).findings, []);
  assert.equal((await day([["ouro-watch (+https://github.com/ourostack/x)", 50_000]])).findings.length, 1);
});

test("a whole Chrome build number is an automated browser, and a person's Chrome or web view is not", () => {
  assert.deepEqual(senderOf(HEADLESS), senderOf(PHONE));
  assert.equal(senderOf(PHONE).kind, "tool");
  assert.equal(senderOf(PERSON).kind, "browser");
  assert.equal(senderOf(WEB_VIEW).kind, "browser");
  assert.equal(senderOf("").kind, "tool");
});

test("a sender's own text can't break the issue, link anywhere, mention anyone or show an address", async () => {
  const hostile = "x` | --> <img> @ari\n# hi ![x](https://evil.example) from 192.0.2.7 and 2001:db8::7 v/1.2.3.4";
  const flood = await day([[hostile, 50_000]]);
  const body = issueBody(SITE, [], RUN, [flood]);
  assert.equal(body.match(/-->/g).length, 2, "the two hidden lists end once each");
  assert.doesNotMatch(body, /<img|@ari|^# hi|192\.0\.2|db8/m);
  assert.match(body, /v\/1\.2\.3\.4/, "a version is no address");
  const { gh, calls } = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body }]);
  assert.match(report(SITE, [], RUN, gh, [flood]), /1 findings, 0 new/);
  assert.deepEqual(calls.map((call) => call[1]), ["edit"], "the same sender the next day pings nobody");
  assert.match((await day([[hostile, 5]])).line, /the busiest tool, `[^`]*evil\.example[^`]*`, sent 5$/, "a link in a code span is only text");
});

test("a flood is reported when the look itself could not run, and what the open issue says stays", async () => {
  const flood = await day([["node", 50_000]]);
  const open = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: "Page findings\n\n<!-- ouro-check [] -->\n" }]);
  report(SITE, null, RUN, open.gh, [flood]);
  assert.deepEqual(open.calls.map((call) => call[1]), ["comment", "edit"]);
  const body = open.calls[1].at(-1);
  assert.equal(body, 'Page findings\n\n<!-- ouro-check ["request-flood node"] -->\n<!-- ouro-requests ["2026-12-27"] -->\n');
  const again = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body }]);
  report(SITE, null, RUN, again.gh, [flood]);
  assert.deepEqual(again.calls, [], "the same day's failed run, run again, tells nothing twice");
  report(SITE, [], RUN, again.gh, [flood]);
  assert.deepEqual(again.calls.map((call) => call[1]), ["edit"], "and a look that works calls nothing new");
  assert.match(open.calls[0].at(-1), /`node` \| 50,000/);
  const held = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: "", labels: [{ name: "on-hold" }] }]);
  report(SITE, null, RUN, held.gh, [flood]);
  assert.deepEqual(held.calls[0], ["issue", "edit", "7", "--remove-label", "on-hold"], "a flood is news, so its issue is offered again");
  const first = fakeGh([]);
  assert.match(report(SITE, null, RUN, first.gh, [flood]), /the check could not run/);
  assert.equal(first.calls.at(-1)[1], "create");
  assert.match(first.calls.at(-1).at(-1), /check of its pages could not run/);
  const told = fakeGh([{ number: 7, title: titleOf(SITE), state: "CLOSED", body: '<!-- ouro-requests ["2026-12-27"] -->' }]);
  assert.match(report(SITE, null, RUN, told.gh, [{ ...none, day: "2026-12-28" }, flood]), /could not run/);
  assert.deepEqual(told.calls, [], "an older flood the issue has told is no news");
});

test("a flood already counted is told when Cloudflare won't say its minutes or who the browsers were", async () => {
  const failing = (part) => async (path, body) => {
    if (body?.query.includes(part)) throw new Error("Cloudflare answered 429");
    return cloudflare([["node", 50_000], [PERSON, 40_000]])(path, body);
  };
  const [minutes] = await countRequests(SITE, [DAY], failing("datetimeMinute"));
  assert.match(issueBody(SITE, [], RUN, [minutes]), /`node` \| 50,000 \| could not be read \|/);
  const [browsers] = await countRequests(SITE, [DAY], failing("addresses: http"));
  assert.deepEqual(browsers.findings.map(({ rule }) => rule), ["request-flood", "requests-unread"]);
  assert.match(browsers.line, /`node` sent 50,000; its browsers could not be told apart: Cloudflare answered 429/);
  assert.doesNotMatch(issueBody(SITE, [], RUN, [browsers]), /ouro-requests/, "a later run counts the day's browsers");
});

test("a flood whose issue could not be reopened is still untold on the next run", async () => {
  const flood = await day([["node", 50_000]]);
  const calls = [];
  const gh = (...args) => {
    if (args[1] === "list") return JSON.stringify([{ number: 7, title: titleOf(SITE), state: "CLOSED", body: "" }]);
    if (args[1] === "reopen") throw new Error("502");
    calls.push(args);
  };
  assert.throws(() => report(SITE, [], RUN, gh, [flood]), /502/);
  assert.deepEqual(calls, []);
});

test("Cloudflare is asked three times, and a failure never shows the token", async () => {
  const answers = [
    () => Promise.reject(new Error("bad header Bearer s3cret")),
    () => Promise.resolve({ ok: true, status: 200, json: async () => ({ errors: [{ message: "Zone not found" }] }) }),
    () => Promise.resolve({ ok: true, status: 200, json: async () => ({ data: 1 }) }),
  ];
  let asked = 0;
  assert.deepEqual(await askCloudflare("/graphql", {}, "s3cret", { get: () => answers[asked++](), wait: 0 }), { data: 1 });
  asked = 0;
  await assert.rejects(askCloudflare("/graphql", {}, "s3cret", { get: () => (asked++, answers[0]()), wait: 0 }), (error) => !error.message.includes("s3cret") && /could not be reached/.test(error.message));
  assert.equal(asked, 3);
});
