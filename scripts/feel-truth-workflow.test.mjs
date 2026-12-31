import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const workflow = readFileSync(new URL('../.github/workflows/feel-truth.yml', import.meta.url), 'utf8');

test('truth automation: runs on default-branch pushes or a caller, never on a pull request', () => {
  const triggers = workflow.split(/^permissions:/m)[0];
  assert.match(triggers, /push:\n\s+branches: \[main\]/);
  assert.match(triggers, /workflow_call:/);
  assert.match(triggers, /tools_ref:\n\s+type: string\n\s+required: true/);
  assert.doesNotMatch(triggers, /pull_request/);
  assert.match(workflow, /github\.event_name == 'push' && github\.ref == format\('refs\/heads\/\{0\}', github\.event\.repository\.default_branch\)/);
  assert.match(workflow, /cancel-in-progress: false/);
});

test('truth automation: separates model access from issue writing and reports unfinished runs', () => {
  const [review, filing] = workflow.split(/^ {2}file:/m);
  assert.match(review, /contents: read/);
  assert.doesNotMatch(review, /issues: write/);
  assert.match(review, /COPILOT_GITHUB_TOKEN/);
  assert.match(review, /--wait 3600/);
  assert.match(review, /ref: \$\{\{ inputs\.tools_ref \|\| 'main' \}\}/);
  assert.match(review, /timeout-minutes: 150/);
  assert.match(filing, /issues: write/);
  assert.doesNotMatch(filing, /COPILOT_GITHUB_TOKEN/);
  assert.match(filing, /if: always\(\)/);
  assert.match(filing, /truth-issues\.mjs/);
  assert.match(filing, /shell: bash/);
  assert.match(filing, /Incomplete/);
  assert.match(review, /truth-report\.json/);
  assert.doesNotMatch(review, /path:.*raw/);
});
