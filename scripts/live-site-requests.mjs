// Counts what each sender asked of a live site in one UTC day, from Cloudflare's analytics, so one of our own tools that
// floods a site is on that site's issue the next morning. scripts/live-sites.mjs runs it for every site in
// .github/live-sites.json that names its Cloudflare zone.
/* global AbortSignal, fetch, setTimeout, URL */

/** The most one sender may ask of a site in a day. */
export const LIMIT = 10_000;
/** An address that asks this often in a day is a machine's: it is how a tool that calls itself an ordinary browser shows. */
export const MACHINE = 1_000;
/** How many days back a run counts, so a day that no run could read is still counted by a later one. */
export const DAYS = 7;
export const TOKEN = "CLOUDFLARE_ANALYTICS_TOKEN";
const API = "https://api.cloudflare.com/client/v4";

const number = (count) => count.toLocaleString("en-US");
const ADDRESS = /(?<![/\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.])|(?:[\da-f]{1,4}:){2,}[\da-f:]*/gi;
/** A user agent is a stranger's text: without what could end a code span, a table cell or the issue's hidden comment, or name a person or a network address. */
const plain = (text) => text.replace(/[^\x20-\x7e]|[`<>|@]/g, "").replace(ADDRESS, "(address)").slice(0, 200) || "(no user agent)";

/**
 * Who a user agent is. Chrome tells sites only its major version (158.0.0.0), so a whole build number, or "Headless", is
 * an automated browser, and every device it plays has the same build. An Android web view gives its whole build too.
 */
export function senderOf(agent) {
  if (/\+https?:/.test(agent) && !/ourostack|ouroboros/i.test(agent)) return { kind: "crawler" };
  const [, headless, build] = /\b(Headless)?Chrome\/(\d+(?:\.\d+){3})/.exec(agent) ?? [];
  if (headless || (build && !build.endsWith(".0.0.0") && !agent.includes("; wv)"))) return { kind: "tool", name: `Chromium ${build}` };
  return { kind: agent.startsWith("Mozilla/") ? "browser" : "tool", name: plain(agent) };
}

const DAY = "$zone: String!, $from: Time!, $to: Time!, $host: String!";
const WHERE = "datetime_geq: $from, datetime_lt: $to, clientRequestHttpHost: $host";
const zones = (groups) => `{ viewer { zones(filter: { zoneTag: $zone }) { ${groups} } } }`;
const SENDERS = `query (${DAY}) ${zones(`
  total: httpRequestsAdaptiveGroups(limit: 1, filter: { ${WHERE} }) { count }
  senders: httpRequestsAdaptiveGroups(limit: 10000, orderBy: [count_DESC], filter: { ${WHERE} }) { count dimensions { userAgent verifiedBotCategory } }`)}`;
const ADDRESSES = `query (${DAY}) ${zones(`
  addresses: httpRequestsAdaptiveGroups(limit: 10000, orderBy: [count_DESC], filter: { ${WHERE} }) { count dimensions { clientIp userAgent verifiedBotCategory } }`)}`;
const minutesOf = (type, filter) => `query (${DAY}, $agents: [String!]${type}) ${zones(`
  minutes: httpRequestsAdaptiveGroups(limit: 3, orderBy: [count_DESC], filter: { ${WHERE}, userAgent_in: $agents${filter} }) { count dimensions { datetimeMinute } }`)}`;
const MINUTES = minutesOf("", "");
const BROWSER_MINUTES = minutesOf(", $addresses: [String!]", ", clientIp_in: $addresses");

/** Cloudflare's answer to one request, asked up to three times. A failure never repeats fetch's own words, which can quote the token. */
export async function askCloudflare(path, body, token, { get = fetch, wait = 5_000 } = {}) {
  for (let tries = 1; ; tries++) {
    let why;
    try {
      const response = await get(API + path, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
      const answer = await response.json().catch(() => ({}));
      if (response.ok && !answer.errors?.length) return answer;
      why = `Cloudflare answered ${response.status}${answer.errors?.length ? `: ${plain(String(answer.errors[0].message))}` : ""}`;
    } catch {
      why = "Cloudflare could not be reached";
    }
    if (tries === 3) throw new Error(why);
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

const isBrowser = ({ kind, name = "" }) => kind === "browser" || name.startsWith("Chromium ");
/**
 * The browsers at addresses that ask like a machine, as one sender: a tool can play a phone in Chromium, WebKit and
 * Firefox, and share the work between runners. told holds the senders already over the limit alone.
 */
function machines(rows, told) {
  const own = rows.filter(({ dimensions }) => {
    const sender = senderOf(dimensions.userAgent);
    return !dimensions.verifiedBotCategory && isBrowser(sender) && !told.has(sender.name);
  });
  const sum = (found) => found.reduce((total, { count }) => total + count, 0);
  const busy = [...Map.groupBy(own, ({ dimensions }) => dimensions.clientIp)].filter(([, found]) => sum(found) >= MACHINE);
  const found = busy.flatMap(([, rows]) => rows).sort((a, b) => b.count - a.count);
  return { name: "browsers at a machine's pace", count: sum(found), agents: [...new Set(found.map(({ dimensions }) => dimensions.userAgent))], addresses: busy.map(([address]) => address) };
}

/** The filter that keeps a day to one site's own requests: those under its path, without those under a listed site inside it. A site's address without its last slash is its own too. */
export function pathsOf(site, sites) {
  const { host, pathname } = new URL(site.url);
  const inside = sites.map(({ url }) => new URL(url)).filter((other) => other.host === host && other.pathname !== pathname && other.pathname.startsWith(pathname));
  const bare = (path) => JSON.stringify(path.slice(0, -1));
  const under = (path) => JSON.stringify(`${path}%`);
  const kept = [
    ...(pathname === "/" ? [] : [`{ OR: [{ clientRequestPath: ${bare(pathname)} }, { clientRequestPath_like: ${under(pathname)} }] }`]),
    ...inside.map((other) => `{ clientRequestPath_neq: ${bare(other.pathname)} }, { clientRequestPath_notlike: ${under(other.pathname)} }`),
  ];
  return kept.length ? `, AND: [${kept.join(", ")}]` : "";
}

/** A day's total, each sender over the limit, the busiest tool, and why the ordinary browsers in it couldn't be counted, if they couldn't. */
async function readDay(zone, site, paths, day, ask) {
  const from = `${day}T00:00:00Z`;
  const variables = { zone, host: new URL(site.url).hostname, from, to: new Date(Date.parse(from) + 86_400_000).toISOString() };
  const query = async (text, more) => (await ask("/graphql", { query: text.replaceAll(WHERE, WHERE + paths), variables: { ...variables, ...more } })).data.viewer.zones[0];

  const { total, senders } = await query(SENDERS);
  // The daily look opens every site, so a day without a request is a day that wasn't read.
  if (!total.length) throw Object.assign(new Error("Cloudflare has no requests for it that day"), { empty: true });
  const tools = new Map();
  let people = 0;
  for (const { count, dimensions } of senders) {
    const { kind, name } = senderOf(dimensions.userAgent);
    if (dimensions.verifiedBotCategory || kind === "crawler") continue;
    if (kind === "browser") {
      people += count;
      continue;
    }
    const tool = tools.get(name) ?? { name, count: 0, agents: [] };
    tool.count += count;
    tool.agents.push(dimensions.userAgent);
    tools.set(name, tool);
  }
  const all = [...tools.values()].sort((a, b) => b.count - a.count);
  const over = all.filter(({ count }) => count > LIMIT);
  const told = new Set(over.map(({ name }) => name));
  const browsers = all.filter((tool) => isBrowser(tool) && !told.has(tool.name)).reduce((sum, { count }) => sum + count, people);
  let missed;
  if (browsers > LIMIT) {
    try {
      const sender = machines((await query(ADDRESSES)).addresses, told);
      if (sender.count > LIMIT) over.push(sender);
    } catch (error) {
      missed = `its browsers could not be told apart: ${error.message}`;
    }
  }
  const floods = [];
  for (const { name, count, agents, addresses } of over) {
    // The count is the news, so a failure here leaves out only the minutes.
    const { minutes } = await query(addresses ? BROWSER_MINUTES : MINUTES, { agents, addresses }).catch(() => ({ minutes: [] }));
    floods.push({
      rule: "request-flood",
      day,
      name,
      count,
      agents: agents.slice(0, 5).map(plain),
      minutes: minutes.map((minute) => `${minute.dimensions.datetimeMinute.slice(11, 16)} (${number(minute.count)})`).join(", ") || "could not be read",
    });
  }
  return { total: total[0].count, floods, busiest: all[0], missed };
}

const unread = (day, why) => ({ day, findings: [{ rule: "requests-unread", day, why }], line: `its requests on ${day} could not be read: ${why}` });

/**
 * What each of a site's days comes to, in the order given (the newest first): a line for the run's summary, and what
 * belongs on its issue. A day that can't be read is a finding. Days without a request before the first one that has any are
 * left out: the site wasn't there yet, or the run that had such a day as its newest has told it. ask(path, body) returns
 * Cloudflare's answer, and sites is the whole list, so two sites that share a host are counted apart.
 */
export async function countRequests(site, days, ask, sites = []) {
  if (!site.zone) return [{ findings: [], uncounted: true, line: "its requests are not counted, because .github/live-sites.json names no Cloudflare zone for it" }];
  if (!ask) return [unread(days[0], `the run has no ${TOKEN}`)];
  const counted = [];
  try {
    const [zone] = (await ask(`/zones?name=${site.zone}`)).result;
    if (!zone) throw new Error(`the token can't read the zone ${site.zone}`);
    for (const day of days) {
      try {
        const { total, floods, busiest, missed } = await readDay(zone.id, site, pathsOf(site, sites), day, ask);
        let most = "none from a tool";
        if (floods.length) most = floods.map((flood) => `\`${flood.name}\` sent ${number(flood.count)}`).join(", ");
        else if (busiest) most = `${missed ? "no tool" : "nothing"} flooded it; the busiest tool, \`${busiest.name}\`, sent ${number(busiest.count)}`;
        const findings = missed ? [...floods, { rule: "requests-unread", day, why: missed }] : floods;
        counted.push({ day, total, findings, line: `${number(total)} requests on ${day}: ${most}${missed ? `; ${missed}` : ""}` });
      } catch (error) {
        counted.push({ ...unread(day, error.message), empty: error.empty });
        // The newest day fails when Cloudflare can't be read at all. The next run asks for the older ones again.
        if (day === days[0]) break;
      }
    }
  } catch (error) {
    return [unread(days[0], error.message)];
  }
  const first = Math.max(0, counted.findLastIndex(({ total }) => total));
  return counted.filter(({ empty }, i) => !empty || i <= first);
}

/** The days before today, the newest first. */
export const daysBefore = (now, many = DAYS) => Array.from({ length: many }, (_, i) => new Date(now - (i + 1) * 86_400_000).toISOString().slice(0, 10));

/** The days whose floods the issue has told already, kept in its text so an older day is told once. */
export const toldIn = (body) => JSON.parse(/<!-- ouro-requests (\[.*\]) -->/.exec(body ?? "")?.[1] ?? "[]");
/** What is still to tell: everything about the newest day, and what the issue hasn't told of the older ones. */
export const untold = (counted, told) => counted.map((one, i) => (i > 0 && told.includes(one.day) ? { ...one, findings: [] } : one)).filter((one, i) => i === 0 || one.findings.length > 0);

/** The part of a site's issue about its requests, or nothing. */
export function requestsPart(site, counted, run) {
  const findings = counted.flatMap((one) => one.findings);
  const floods = findings.filter(({ rule }) => rule === "request-flood");
  const missed = findings.filter(({ rule }) => rule === "requests-unread");
  const parts = [];
  if (floods.length) {
    const rows = floods.map((flood) => `| ${flood.day} | ${flood.agents.map((agent) => `\`${agent}\``).join("<br>")} | ${number(flood.count)} | ${flood.minutes} |`);
    parts.push(`## Something flooded this site

By Cloudflare's count, each sender below made more than ${number(LIMIT)} requests to ${site.url} in a day ([the run](${run})).

| Day (UTC) | Sender | Requests | Busiest minutes (UTC) |
| --- | --- | ---: | --- |
${rows.join("\n")}

If it is one of our tools, [have it open a build instead of the live site](https://github.com/ourostack/.github/blob/main/agents/scratch-runs-end-green.md).`);
  }
  if (missed.length) {
    parts.push(`## Its requests could not be read

[The run](${run}) can't say whether a tool flooded ${site.url}:

${missed.map(({ day, why }) => `- ${day}: ${why}`).join("\n")}

It reads Cloudflare's analytics for the zone ${site.zone} with the secret \`${TOKEN}\`, and each run tries the last ${DAYS} days again.`);
  }
  if (counted[0]?.uncounted) parts.push("A tool that floods this site is not reported here: its requests are not counted, because `.github/live-sites.json` names no Cloudflare zone for it.");
  return parts.join("\n\n");
}

/** The issue's hidden list of the days whose floods it has told, with the ones it told before. A day read only in part is still to tell. */
export const toldMark = (counted, told) => {
  const whole = counted.filter(({ findings }) => findings.length > 0 && findings.every(({ rule }) => rule === "request-flood"));
  const days = [...new Set([...told, ...whole.map(({ day }) => day)])].sort().slice(-2 * DAYS);
  return days.length ? `<!-- ouro-requests ${JSON.stringify(days)} -->\n` : "";
};
