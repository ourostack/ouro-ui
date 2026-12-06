import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { URL } from 'node:url';
import { hold, judgeCase, casePasses } from '../registry/ouro/feel/ouro-feel-judge.ts';

const limits = JSON.parse(fs.readFileSync(new URL('../registry/ouro/feel/ouro-feel-limits.json', import.meta.url), 'utf8'));

test('a measure over its limit fails, at the limit passes, and a time or count reads the same', () => {
  assert.equal(hold('jumpsStrict', 0, limits.meter.jumpsStrict).pass, true);
  assert.equal(hold('jumpsStrict', 1, limits.meter.jumpsStrict).pass, false);
  assert.equal(hold('inputToMotionP95Ms', 16.7, limits.meter.inputToMotionP95Ms).pass, true);
  assert.equal(hold('x', 5, { min: 100 }).worse, 'down');
  assert.equal(hold('x', 100, { min: 100 }).pass, true);
  assert.equal(hold('x', true, { equals: true }).pass, true);
});

test('a measure that is missing or unmeasured fails with its reason, never as 0', () => {
  assert.equal(hold('deadInput', undefined, limits.meter.deadInput).pass, false);
  assert.equal(hold('deadInput', null, limits.meter.deadInput).pass, false);
  const blind = hold('deadInput', { unmeasured: 'no wheel input' }, limits.meter.deadInput);
  assert.equal(blind.pass, false);
  assert.match(String(blind.value), /no wheel input/);
});

test('not applicable is not held, a report-only limit never fails the case, and a limit for another leg is left out', () => {
  assert.equal(hold('deadInput', null, { max: 0, notApplicable: 'no input in this case' }).pass, true);
  const checks = judgeCase({ a: 9, b: 0 }, { a: { max: 1, report: true }, b: { max: 0 }, c: { max: 0, legs: ['windows'] } }, 'macos');
  assert.deepEqual(checks.map((check) => check.id), ['a', 'b']);
  assert.equal(casePasses(checks), true);
  assert.equal(casePasses([]), false);
});

test('the limits carry the meter, the cases that hold it, and the three component budgets', () => {
  assert.deepEqual(Object.keys(limits.meter), ['blankFramesInset', 'jumpsStrict', 'deadInput', 'lateFrames', 'inputToMotionP95Ms', 'inputToMotionMaxFrames']);
  for (const names of Object.values(limits.feelCases)) for (const name of names) assert.ok(limits.meter[name], name);
  assert.deepEqual(Object.keys(limits.components), ['MessageList', 'Composer', 'Picture']);
  const scrolling = judgeCase({ blankFramesInset: 0, jumpsStrict: 0, deadInput: 0, lateFrames: 0, inputToMotionP95Ms: 16.7, inputToMotionMaxFrames: 2 }, limits.meter);
  assert.equal(casePasses(scrolling), true);
});
