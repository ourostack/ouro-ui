import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const workflow = readFileSync(new URL('../.github/workflows/feel-pages.yml', import.meta.url), 'utf8');

test("pages against each other: the job that runs a pull request's code has no model key, the one with the key runs none of it, and none can block a merge", () => {
  const [words, read, tell] = workflow.split(/^jobs:$/m)[1].split(/^ {2}(?:read|tell):$/m);
  assert.match(words, /head\.repo\.full_name == github\.repository/);
  assert.match(words, /path: app/);
  assert.doesNotMatch(words, /COPILOT_GITHUB_TOKEN|: write/);
  assert.match(read, /COPILOT_GITHUB_TOKEN/);
  assert.doesNotMatch(read, /path: app|inputs\.serve|: write/);
  assert.match(tell, /pull-requests: write/);
  assert.doesNotMatch(tell, /COPILOT_GITHUB_TOKEN|actions\/checkout/);
  for (const job of [words, read, tell]) assert.match(job, /^ {4}continue-on-error: true$/m);
});
