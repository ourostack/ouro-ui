import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const marker = (line) => {
  const file = line.at.replace(/:\d+(?:-\d+)?$/, '');
  const quote = line.quote.replace(/\s+/g, ' ').trim();
  return `<!-- ouro-truth:${createHash('sha256').update(JSON.stringify([file, quote])).digest('hex')} -->`;
};
const text = (value) => String(value).replace(/\p{Cc}+/gu, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/@/g, '@\u200b').slice(0, 2000);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const BODY_LIMIT = 60000;

function prepare(report) {
  if (report?.schema !== 'ouro-feel-truth/0' || report.incomplete !== false || !Array.isArray(report.causes) || !Array.isArray(report.untrue)) throw new Error('Incomplete or invalid truth report; no issues filed.');
  const cases = new Map();
  for (const line of report.untrue) {
    if (!nonempty(line.quote) || !nonempty(line.at) || !Array.isArray(line.cases)) throw new Error('Invalid truth report; no issues filed.');
    for (const found of line.cases) {
      if (!Number.isSafeInteger(found.id) || cases.has(found.id)) throw new Error('Invalid truth report; no issues filed.');
      cases.set(found.id, { line, found });
    }
  }
  const used = new Set();
  const causes = report.causes.map((cause) => {
    if (!nonempty(cause.cause) || !Array.isArray(cause.cases) || !cause.cases.length) throw new Error('Invalid truth report; no issues filed.');
    const entries = cause.cases.map((entry) => {
      const item = cases.get(entry.id);
      if (!item || used.has(entry.id) || item.found.everyday !== true || item.found.unchecked || entry.quote !== item.line.quote || entry.at !== item.line.at ||
          ![item.found.when, item.found.reads, item.found.because, item.found.see].every(nonempty) ||
          !Array.isArray(item.found.evidence) || !item.found.evidence.length || !item.found.evidence.every(nonempty)) throw new Error('Invalid truth report; no issues filed.');
      used.add(entry.id);
      return item;
    });
    const markers = [...new Set(entries.map(({ line }) => marker(line)))];
    const details = entries.map(({ line, found }) => ({
      marker: marker(line),
      description: `- “${text(line.quote)}” (${text(line.at)}). When ${text(found.when)}, a person reads “${text(found.reads)}”. ${text(found.because)} Evidence: ${found.evidence.map(text).join(', ')}. To check: ${text(found.see)}`,
    }));
    return {
      markers,
      details,
      cause: text(cause.cause),
      title: `Possible misleading words: ${text(cause.cause).slice(0, 200)}`,
      body: `Ouro Feel found a possible mismatch. Try the steps before treating it as a confirmed defect.\n\n${details.map((item) => item.description).join('\n')}\n\n${markers.join('\n')}`,
    };
  });
  if ([...cases].some(([id, { found }]) => found.everyday === true && !used.has(id))) throw new Error('Invalid truth report; no issues filed.');
  return causes;
}

export async function fileFindings(report, api, limit = 3) {
  const causes = prepare(report);
  const issues = (await api.listIssues()).filter((issue) => !issue.pull_request);
  const overflow = [];
  let created = 0, existing = 0, deferred = 0;
  for (const cause of causes) {
    const matches = issues.filter((issue) => cause.markers.some((key) => (issue.body ?? '').includes(key)));
    const [match] = matches;
    if (match) {
      const elsewhere = matches.slice(1);
      const missing = cause.markers.filter((key) => !matches.some((issue) => (issue.body ?? '').includes(key)));
      const details = cause.details.filter((item) => !(match.body ?? '').includes(item.description) && !elsewhere.some((issue) => (issue.body ?? '').includes(item.marker))).map((item) => item.description);
      const related = elsewhere.map((issue) => `Related finding for this cause: #${issue.number}.`).filter((line) => !(match.body ?? '').includes(line));
      if (missing.length || details.length || related.length) {
        const body = `${match.body ?? ''}\n\n${[...details, ...related, ...missing].join('\n')}`;
        if (body.length > BODY_LIMIT) { deferred++; continue; }
        await api.updateIssue(match.number, body);
        match.body = body;
      }
      existing++;
    } else if (cause.body.length > BODY_LIMIT) {
      deferred++;
    } else if (created >= limit - 1) {
      overflow.push(cause);
    } else {
      issues.push(await api.createIssue({ title: cause.title, body: cause.body }));
      created++;
    }
  }
  if (overflow.length) {
    let body = 'Ouro Feel found possible mismatches. Try each case before treating it as a confirmed defect.\n';
    for (const cause of overflow) {
      const section = `\n### ${cause.cause}\n\n${cause.details.map((item) => item.description).join('\n')}\n\n${cause.markers.join('\n')}\n`;
      if (body.length + section.length > BODY_LIMIT) deferred++;
      else body += section;
    }
    if (body.includes('<!-- ouro-truth:')) {
      await api.createIssue({ title: 'More possible misleading words', body });
      created++;
    }
  }
  return { created, existing, deferred };
}

export function github(repo, request = (args, input) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...(input ? { input: JSON.stringify(input) } : {}) })) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('GITHUB_REPOSITORY must name the app repository.');
  return {
    async listIssues() {
      const issues = [];
      for (let page = 1; ; page++) {
        const items = JSON.parse(request([`repos/${repo}/issues?state=all&per_page=100&page=${page}`]));
        issues.push(...items.filter((issue) => !issue.pull_request));
        if (items.length < 100) return issues;
      }
    },
    async createIssue(issue) { return JSON.parse(request(['--method', 'POST', `repos/${repo}/issues`, '--input', '-'], issue)); },
    async updateIssue(number, body) { request(['--method', 'PATCH', `repos/${repo}/issues/${number}`, '--input', '-'], { body }); },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    const result = await fileFindings(report, github(process.env.GITHUB_REPOSITORY ?? ''));
    console.log(`${result.deferred ? 'Incomplete: ' : ''}Created ${result.created} issues; ${result.existing} already filed; ${result.deferred} deferred.`);
  } catch (error) {
    console.error(`Truth filing did not finish: ${error.message}`);
    process.exitCode = 1;
  }
}
