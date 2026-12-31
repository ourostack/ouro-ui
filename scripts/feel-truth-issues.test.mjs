import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { fileFindings } from '../feel/critic/truth-issues.mjs';
import { scratchDir } from './scratch.mjs';

const finding = (quote, at, id = 1) => ({
  quote, at, says: 'a message was sent', madeTrue: 'a queue',
  cases: [{ id, everyday: true, when: 'offline', reads: quote, because: 'It is queued.', evidence: ['src/send.ts:1'], see: 'Send offline.' }],
});
const report = (...lines) => ({
  schema: 'ouro-feel-truth/0', incomplete: false, untrue: lines,
  causes: lines.map((line) => ({ cause: 'The message waits in a queue.', cases: [{ id: line.cases[0].id, quote: line.quote, at: line.at, when: 'offline' }] })),
});
const fakeIssues = (initial = []) => {
  const issues = [...initial];
  return {
    issues,
    async listIssues() { return issues; },
    async createIssue(issue) { const result = { ...issue, number: issues.length + 1 }; issues.push(result); return result; },
    async updateIssue(number, body) { issues.find((issue) => issue.number === number).body = body; },
  };
};

test('truth filing: groups cases, preserves order, and does not file the same finding twice', async () => {
  const one = finding('Your note was sent.', 'src/send.ts:2');
  const two = finding('Your message arrived.', 'src/other.ts:3', 2);
  const input = report(one, two);
  input.causes = [{ cause: 'The messages wait.', cases: input.causes.flatMap((c) => c.cases) }];
  const api = fakeIssues();
  assert.deepEqual(await fileFindings(input, api), { created: 1, existing: 0, deferred: 0 });
  assert.match(api.issues[0].body, /Your note was sent\.[\s\S]*Your message arrived\./);
  const repeat = report({ ...one, at: 'src/send.ts:20' });
  repeat.causes[0].cause = 'Different model wording.';
  assert.deepEqual(await fileFindings(repeat, api), { created: 0, existing: 1, deferred: 0 });
  assert.equal(api.issues.length, 1);
});

test('truth filing: incomplete and invalid reports never change issues', async () => {
  const api = fakeIssues();
  const input = report(finding('Saved.', 'src/send.ts:2'));
  await assert.rejects(fileFindings({ ...input, incomplete: true }, api), /incomplete/i);
  await assert.rejects(fileFindings({ ...input, causes: [{ ...input.causes[0], cases: [{ id: 99 }] }] }, api), /invalid/i);
  const unchecked = JSON.parse(JSON.stringify(input));
  unchecked.untrue[0].cases[0].unchecked = true;
  await assert.rejects(fileFindings(unchecked, api), /invalid/i);
  assert.equal(api.issues.length, 0);
});

test('truth filing: a merged cause adds its other finding markers to the existing issue', async () => {
  const one = finding('Sent.', 'src/send.ts:2');
  const two = finding('Arrived.', 'src/other.ts:3', 2);
  const api = fakeIssues();
  await fileFindings(report(one), api);
  const joined = report(one, two);
  joined.causes = [{ cause: 'A shared cause.', cases: joined.causes.flatMap((c) => c.cases) }];
  await fileFindings(joined, api);
  assert.match(api.issues[0].body, /Arrived\..*offline.*Send offline\./);
  await fileFindings(report(two), api);
  assert.equal(api.issues.length, 1);
});

test('truth filing: groups excess causes into one issue and treats model text as data', async () => {
  const api = fakeIssues();
  const input = report(...Array.from({ length: 4 }, (_, i) => finding(`Sent @everyone ${i}`, `src/${i}.ts:2`, i + 1)));
  assert.deepEqual(await fileFindings(input, api), { created: 3, existing: 0, deferred: 0 });
  assert.doesNotMatch(api.issues[0].body, /@everyone/);
  assert.match(api.issues[2].body, /Sent @\u200beveryone 2[\s\S]*Sent @\u200beveryone 3/);
  await fileFindings(input, api);
  assert.equal(api.issues.length, 3);
});

test('truth filing: control characters are replaced without removing the surrounding words', async () => {
  const api = fakeIssues();
  await fileFindings(report(finding('Sent\u0000\u001f\u007f\u0085now.', 'src/send.ts:2')), api);
  assert.match(api.issues[0].body, /Sent now\./);
  assert.doesNotMatch(api.issues[0].body.replace(/\n/g, ''), /\p{Cc}/u);
});

test('truth filing: the command writes to the app repository and a second invocation files nothing', () => {
  const dir = scratchDir('truth-filing');
  const gh = path.join(dir, 'gh');
  const store = path.join(dir, 'issues.json');
  const input = path.join(dir, 'report.json');
  fs.writeFileSync(store, '[]');
  fs.writeFileSync(input, JSON.stringify(report(finding('Sent.', 'src/send.ts:2'))));
  fs.writeFileSync(gh, `#!/usr/bin/env node
const fs = require('node:fs');
const issues = JSON.parse(fs.readFileSync(process.env.TEST_ISSUES, 'utf8'));
if (!process.argv.some((arg) => arg.startsWith('repos/example/app/issues'))) process.exit(1);
if (process.argv.includes('POST')) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => {
    const issue = JSON.parse(input);
    issue.number = issues.length + 1;
    issues.push(issue);
    fs.writeFileSync(process.env.TEST_ISSUES, JSON.stringify(issues));
    console.log(JSON.stringify(issue));
  });
} else console.log(JSON.stringify([issues]));
`, { mode: 0o755 });
  const command = fileURLToPath(new URL('../feel/critic/truth-issues.mjs', import.meta.url));
  const env = { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'example/app', TEST_ISSUES: store };
  assert.match(execFileSync(process.execPath, [command, input], { env, encoding: 'utf8' }), /Created 1 issues/);
  assert.match(execFileSync(process.execPath, [command, input], { env, encoding: 'utf8' }), /Created 0 issues; 1 already filed/);
  assert.equal(JSON.parse(fs.readFileSync(store, 'utf8')).length, 1);

  const oversized = report(...Array.from({ length: 42 }, (_, i) => finding(`Long note ${i}: ${'x'.repeat(1000)}`, `src/${i}.ts:2`, i + 1)));
  oversized.causes = [
    ...oversized.causes.slice(0, 2),
    { cause: 'The remaining notes wait.', cases: oversized.causes.slice(2).flatMap((cause) => cause.cases) },
  ];
  fs.writeFileSync(input, JSON.stringify(oversized));
  assert.match(execFileSync(process.execPath, [command, input], { env, encoding: 'utf8' }), /^Incomplete: Created 2 issues; 0 already filed; 1 deferred\./);
});
