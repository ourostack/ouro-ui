import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const marker = (line) => {
  const file = line.at.replace(/:\d+(?:-\d+)?$/, '');
  const quote = line.quote.replace(/\s+/g, ' ').trim();
  return `<!-- ouro-truth:${createHash('sha256').update(JSON.stringify([file, quote])).digest('hex')} -->`;
};
const text = (value) => String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/@/g, '@\u200b').slice(0, 2000);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;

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
  return report.causes.map((cause) => {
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
}

export async function fileFindings(report, api, limit = 3) {
  const causes = prepare(report);
  const issues = (await api.listIssues()).filter((issue) => !issue.pull_request);
  const overflow = [];
  let created = 0, existing = 0, deferred = 0;
  for (const cause of causes) {
    const match = issues.find((issue) => cause.markers.some((key) => (issue.body ?? '').includes(key)));
    if (match) {
      const missing = cause.markers.filter((key) => !(match.body ?? '').includes(key));
      if (missing.length) {
        const details = cause.details.filter((item) => missing.includes(item.marker)).map((item) => item.description);
        const body = `${match.body ?? ''}\n\n${details.join('\n')}\n\n${missing.join('\n')}`;
        await api.updateIssue(match.number, body);
        match.body = body;
      }
      existing++;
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
      if (body.length + section.length > 60000) deferred++;
      else body += section;
    }
    if (body.includes('<!-- ouro-truth:')) {
      await api.createIssue({ title: 'More possible misleading words', body });
      created++;
    }
  }
  return { created, existing, deferred };
}

function github(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('GITHUB_REPOSITORY must name the app repository.');
  const request = (args, input) => execFileSync('gh', ['api', ...args], { encoding: 'utf8', ...(input ? { input: JSON.stringify(input) } : {}) });
  return {
    async listIssues() { return JSON.parse(request(['--paginate', '--slurp', `repos/${repo}/issues?state=all&per_page=100`])).flat(); },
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
