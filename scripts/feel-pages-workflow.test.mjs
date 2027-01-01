import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { URL } from 'node:url';
import { parse } from 'yaml';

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

test('pages against each other: a run that found something new or did not finish says so, and one with nothing to say stays quiet', () => {
  const step = parse(workflow).jobs.tell.steps.at(-1);
  const tell = ({ report, comment = 'The comment', note, earlier = '', saved = 'true', token = '' }) => {
    const dir = mkdtempSync(join(tmpdir(), 'feel-pages-tell-'));
    try {
      writeFileSync(join(dir, 'gh'), '#!/bin/sh\ncase "$*" in *--paginate*) echo "$EARLIER";; *) echo "$*" > sent; cp comment.md body;; esac\n', { mode: 0o755 });
      if (report) {
        mkdirSync(join(dir, 'report'));
        writeFileSync(join(dir, 'report', 'pages-report.json'), JSON.stringify(report));
        writeFileSync(join(dir, 'report', 'pages-comment.md'), comment);
        if (note) writeFileSync(join(dir, 'report', 'pages-note.md'), note);
      }
      const { status, stderr } = spawnSync('bash', ['-c', step.run], { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH}`, EARLIER: earlier, SAVED: saved, TOKEN: token, RUN: 'http://run', COMMENTS: 'comments', GITHUB_REPOSITORY: 'o/r' } });
      assert.equal(status, 0, stderr);
      return existsSync(join(dir, 'sent')) ? { sent: readFileSync(join(dir, 'sent'), 'utf8'), body: readFileSync(join(dir, 'body'), 'utf8') } : null;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const clean = { incomplete: false, findings: [{ before: true }] };
  assert.equal(tell({ report: clean }), null);
  assert.match(tell({ report: clean, earlier: '7' }).sent, /PATCH .*comments\/7/, 'an earlier comment is put right');
  const fresh = tell({ report: { incomplete: false, findings: [{ touched: true }] }, note: 'No live site' });
  assert.match(fresh.body, /^<!-- ouro-feel-pages -->\n[^]*\(http:\/\/run\)[^]*The comment\nNo live site/);
  assert.match(tell({ report: { incomplete: true, findings: [] } }).body, /The comment/);
  assert.ok(tell({ report: { incomplete: true, findings: [] }, comment: 'x'.repeat(70_000) }).body.length < 65_536);
  assert.match(tell({ saved: '' }).body, /weren't read:\*\* the site didn't build/);
  assert.match(tell({ token: 'missing' }).body, /no model token/);
  assert.match(tell({ earlier: '7' }).body, /the model gave no report/);
});
