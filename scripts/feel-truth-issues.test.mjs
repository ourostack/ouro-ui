import test from 'node:test';
import assert from 'node:assert/strict';
import { fileFindings } from '../feel/critic/truth-issues.mjs';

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
  const unchecked = structuredClone(input);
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
  await fileFindings(report(two), api);
  assert.equal(api.issues.length, 1);
});

test('truth filing: limits new issues and treats model text as data', async () => {
  const api = fakeIssues();
  const input = report(...Array.from({ length: 4 }, (_, i) => finding(`Sent @everyone ${i}`, `src/${i}.ts:2`, i + 1)));
  assert.deepEqual(await fileFindings(input, api), { created: 3, existing: 0, deferred: 1 });
  assert.doesNotMatch(api.issues[0].body, /@everyone/);
});
