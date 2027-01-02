import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runModel } from '../feel/critic/critic.mts';
import { checkWords, main, placed, toLines, toStands, toVerdicts } from '../feel/critic/truth.mts';
import { scratchDir } from './scratch.mjs';

const app = () => {
  const dir = scratchDir('truth');
  const code = path.join(dir, 'code');
  fs.mkdirSync(path.join(code, 'src'), { recursive: true });
  fs.writeFileSync(path.join(code, 'src/send.ts'), 'queue.push(note);\nshow("Everybody has your note.");\nshow("Kept on this phone.");\n');
  fs.writeFileSync(path.join(dir, 'outside.ts'), 'secret\n');
  return { dir, code };
};
const sent = { quote: 'Everybody has your note.', at: 'src/send.ts:2', says: 'the note arrived' };
const kept = { quote: 'Kept on this phone.', at: 'src/send.ts:3', says: 'it is saved here' };
const offline = { when: 'there is no signal', reads: 'Everybody has your note.', because: 'It waits in a queue.', evidence: ['src/send.ts:1'], see: 'Turn on airplane mode and send.' };
const verdicts = [{ item: 1, madeTrue: 'the queue', cases: [offline] }, { item: 2, madeTrue: 'the disk', cases: [] }];
const stands = [{ case: 1, stands: true, everyday: true, why: 'send.ts:1 only queues it.' }];
const replies = (traced = verdicts, looks = stands) => async ({ prompt }) =>
  JSON.stringify(prompt.includes('List every line') ? [sent, kept] : prompt.includes('Expected defects') ? [{ id: 'note', findings: [1], note: 'same' }] : prompt.includes('prove each one wrong') ? looks : prompt.includes('share a cause') ? [{ cause: 'It only queues the note.', cases: [1] }] : traced);

test('words against code: only a line that can be untrue is reported, with its case and how to see it', async () => {
  const { dir, code } = app();
  const out = path.join(dir, 'out');
  assert.equal(await main([code, '--out', out], replies()), 1);
  const summary = fs.readFileSync(path.join(out, 'truth-summary.md'), 'utf8');
  assert.match(summary, /1 of 2 lines can be untrue/);
  assert.match(summary, /When there is no signal.*It waits in a queue.*src\/send\.ts:1.*Turn on airplane mode/);
  assert.doesNotMatch(summary, /Kept on this phone/);
  assert.equal(await main([code, '--out', out], replies(verdicts.map((v) => ({ ...v, cases: [] })))), 0);
});

test('words against code: a line the model never answered for is asked for again, then makes the run incomplete, never clean', async () => {
  const { dir, code } = app();
  let traces = 0;
  const half = replies([verdicts[0]]);
  const models = async (call) => {
    if (call.prompt.includes('For each line') && ++traces > 1) {
      assert.ok(!call.prompt.includes(sent.quote) && call.prompt.includes(kept.quote));
      return '[]';
    }
    return half(call);
  };
  assert.equal(await main([code, '--out', path.join(dir, 'out'), '--tries', '2'], models), 3);
  assert.equal(traces, 2);
  assert.match(fs.readFileSync(path.join(dir, 'out/truth-summary.md'), 'utf8'), /Incomplete: possible findings in 1 of 2 listed lines so far[^]*Incomplete.*following src\/send\.ts:3:/);
  assert.equal(await main([code, '--out', path.join(dir, 'out2'), '--tries', '1'], async () => 'I could not say.'), 3);
  assert.equal(await main([code, '--out', path.join(dir, 'out3'), '--tries', '1'], async () => JSON.stringify([{ ...sent, quote: 'Never written.' }])), 3);
  assert.equal(await main([code, '--out', path.join(dir, 'out4'), '--tries', '1'], async () => '[]'), 3);
});

test('words against code: incomplete output starts with its status, even when no findings were returned', async (t) => {
  const { dir, code } = app();
  const log = t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  for (const [name, models] of [
    ['listing', async () => '[]'],
    ['tracing', replies([])],
  ]) {
    const out = path.join(dir, name);
    assert.equal(await main([code, '--out', out, '--tries', '1'], models), 3);
    const firstLine = fs.readFileSync(path.join(out, 'truth-summary.md'), 'utf8').split('\n')[0];
    assert.match(firstLine, /^# Words against code: Incomplete\b/);
    assert.match(log.mock.calls.at(-1).arguments[0], /^Incomplete\b/);
    assert.doesNotMatch(firstLine, /0 of \d+ lines can be untrue/);
    assert.doesNotMatch(log.mock.calls.at(-1).arguments[0], /0 of \d+ lines can be untrue/);
  }
});

test('words against code: a second look, told to prove each case wrong, sets aside the ones that fall, and one left unanswered stays with the run incomplete', async () => {
  const { dir, code } = app();
  const out = path.join(dir, 'out');
  const two = [{ ...verdicts[0], cases: [offline, { ...offline, when: 'the clock is wrong' }] }, verdicts[1]];
  const falls = { case: 2, stands: false, why: 'Nothing reads the clock.' };
  assert.equal(await main([code, '--out', out], replies(two, [falls, stands[0]])), 1);
  const report = JSON.parse(fs.readFileSync(path.join(out, 'truth-report.json'), 'utf8'));
  assert.deepEqual(report.untrue.map((u) => u.cases.map((c) => c.when)), [['there is no signal']]);
  assert.deepEqual(report.setAside, [{ quote: sent.quote, at: sent.at, when: 'the clock is wrong', why: 'Nothing reads the clock.' }]);
  assert.match(fs.readFileSync(path.join(out, 'truth-summary.md'), 'utf8'), /Set aside by the second look \(1\)[^]*Nothing reads the clock/);
  assert.equal(await main([code, '--out', out], replies(verdicts, [{ ...falls, case: 1 }])), 0);
  assert.equal(await main([code, '--out', out, '--tries', '1'], replies(two, [falls])), 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'truth-report.json'), 'utf8')).untrue[0].cases.map((c) => c.unchecked), [true]);
  assert.match(fs.readFileSync(path.join(out, 'truth-summary.md'), 'utf8'), /No second look was taken \(1\)[^]*there is no signal/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'truth-report.json'), 'utf8')).causes, []);
  for (const bad of [[], [falls, falls], [{ ...falls, stands: 'no' }], [{ ...falls, why: '' }], [{ ...falls, case: 3 }], [{ case: 2, stands: true, why: 'No word on how often.' }]]) assert.deepEqual(toStands([stands[0], ...bad], 2), [{ stands: true, everyday: true, why: stands[0].why }, null]);
});

test('words against code: a line with one case at no real place is asked for again, keeps its good case, and is incomplete while one stays unplaced', async () => {
  const { dir, code } = app();
  const lost = { ...offline, when: 'the note is long', evidence: ['src/none.ts:1'] };
  const run = async (n, second) => {
    let traces = 0;
    const models = async (call) => {
      if (call.prompt.includes('For each line:') && ++traces > 1) {
        assert.ok(call.prompt.includes(sent.quote) && !call.prompt.includes(kept.quote));
        return JSON.stringify([{ item: 1, madeTrue: 'the queue', cases: second }]);
      }
      return replies([{ ...verdicts[0], cases: [offline, lost] }, verdicts[1]], [1, 2].map((i) => ({ ...stands[0], case: i, everyday: false })))(call);
    };
    const report = await checkWords({ code, out: path.join(dir, `out${n}`), attempts: 2, models });
    return { traces, incomplete: report.incomplete, whens: report.untrue[0].cases.map((c) => c.when) };
  };
  assert.deepEqual(await run(1, [offline, { ...lost, evidence: ['src/send.ts:1'] }]), { traces: 2, incomplete: false, whens: [offline.when, lost.when] });
  assert.deepEqual(await run(2, [lost]), { traces: 2, incomplete: true, whens: [offline.when] });
});

test('words against code: cases that share a cause are printed once each under it, even when their words, place and case read the same', async () => {
  const { dir, code } = app();
  const out = path.join(dir, 'out');
  const other = { ...offline, because: 'The server refuses it.' };
  const rare = { ...offline, because: 'The queue file is lost.' };
  const models = async (call) => {
    if (call.prompt.includes('share a cause')) return JSON.stringify([{ cause: 'It never leaves the phone.', cases: [2, 1] }]);
    return replies([{ ...verdicts[0], cases: [offline, other, rare] }, verdicts[1]], [stands[0], { ...stands[0], case: 2 }, { ...stands[0], case: 3, everyday: false }])(call);
  };
  const report = await checkWords({ code, out, models });
  assert.deepEqual(report.causes.map((c) => c.cases.map((k) => k.id)), [[2, 1]]);
  const [first, seldom] = fs.readFileSync(path.join(out, 'truth-summary.md'), 'utf8').split('## Seldom met (1)');
  assert.match(first, /ordinary use: 1 cause\n[^]*1\. It never leaves the phone\./);
  const times = (text, words) => text.split(words).length - 1;
  assert.deepEqual([offline, other, rare].map((c) => [times(first, c.because), times(seldom, c.because)]), [[1, 0], [1, 0], [0, 1]]);
});

test('words against code: more cases than one call can join are joined by cause across the calls', async () => {
  const { dir, code } = app();
  const cases = Array.from({ length: 125 }, (_, i) => ({ ...offline, when: `case ${i + 1}` }));
  const seen = [];
  const models = async (call) => {
    const n = (call.prompt.match(/^\d+\. "/gm) ?? []).length;
    if (call.prompt.includes('prove each one wrong')) return JSON.stringify(Array.from({ length: n }, (_, i) => ({ ...stands[0], case: i + 1 })));
    if (!call.prompt.includes('share a cause')) return replies([{ ...verdicts[0], cases }, verdicts[1]])(call);
    seen.push(n);
    return JSON.stringify([{ cause: 'It only queues.', cases: Array.from({ length: n }, (_, i) => i + 1) }]);
  };
  const report = await checkWords({ code, out: path.join(dir, 'out'), models });
  assert.deepEqual(seen.sort((a, b) => a - b), [2, 5, 120]);
  assert.deepEqual(report.causes.map((c) => new Set(c.cases.map((k) => k.id)).size), [125]);
});

test('words against code: with no line listed there is nothing to score, so no recall is claimed', async () => {
  const { dir, code } = app();
  const report = await checkWords({ code, out: path.join(dir, 'out'), attempts: 1, expect: [{ id: 'note', text: 'x' }], models: async () => 'Sign in first.' });
  assert.deepEqual([report.incomplete, report.recall], [true, undefined]);
});

test('words against code: the second look gets the whole claim, and each answer goes to its own case', async () => {
  const { dir, code } = app();
  const looks = [];
  const models = async ({ prompt }) => {
    if (prompt.includes('List every line')) return JSON.stringify([sent, kept]);
    const mine = prompt.includes(sent.quote) ? sent : kept;
    if (!prompt.includes('prove each one wrong')) return JSON.stringify([{ item: 1, madeTrue: 'x', cases: [{ ...offline, reads: `now ${mine.quote}` }] }]);
    looks.push(prompt);
    return JSON.stringify([{ case: 1, stands: mine === kept, everyday: false, why: 'Read.' }]);
  };
  const report = await checkWords({ code, out: path.join(dir, 'out'), batchSize: 1, models });
  assert.deepEqual([report.untrue.map((u) => u.at), report.setAside.map((a) => a.at)], [[kept.at], [sent.at]]);
  const look = looks.find((p) => p.includes(sent.quote));
  for (const part of [sent.at, offline.when, `now ${sent.quote}`, offline.because, offline.evidence[0]]) assert.ok(look.includes(part), part);
});

test('words against code: cases met in ordinary use come first, joined by cause and in its order, and only they are scored', async () => {
  const { dir, code } = app();
  const out = path.join(dir, 'out');
  const more = [{ ...verdicts[0], cases: [offline, { ...offline, when: 'two phones race' }] }, { ...verdicts[1], cases: [{ ...offline, when: 'the disk is full' }] }];
  const looks = [stands[0], { ...stands[0], case: 2, everyday: false }, { ...stands[0], case: 3 }];
  let scored = '';
  const run = async (causes) => {
    const models = async (call) => {
      if (call.prompt.includes('Expected defects')) scored = call.prompt;
      if (!call.prompt.includes('share a cause')) return replies(more, looks)(call);
      assert.ok(!call.prompt.includes('two phones race'));
      return JSON.stringify(causes);
    };
    const report = await checkWords({ code, out, attempts: 1, expect: [{ id: 'note', text: 'x' }], models });
    return { report, summary: fs.readFileSync(path.join(out, 'truth-summary.md'), 'utf8') };
  };
  const joined = await run([{ cause: 'Disk.', cases: [2] }, { cause: 'Queue.', cases: [1] }]);
  assert.equal(joined.report.incomplete, false);
  assert.match(joined.summary, /ordinary use: 2 causes[^]*1\. Disk\.[^]*the disk is full[^]*2\. Queue\.[^]*no signal[^]*Seldom met \(1\)[^]*two phones race/);
  assert.ok(scored.includes('the disk is full') && !scored.includes('two phones race'));
  for (const bad of [[], [{ cause: 'Disk.', cases: [2] }], [{ cause: 'Both.', cases: [1, 2, 2] }], [{ cause: '', cases: [1, 2] }]]) {
    const { report } = await run(bad);
    assert.deepEqual([report.incomplete, report.causes.length], [true, 2]);
  }
});

test('words against code: a listed line with misquoted words is found again, set down as gone, or leaves the run incomplete', async () => {
  const { dir, code } = app();
  const wrong = { ...kept, quote: 'Kept on your phone.' };
  const run = async (n, place) => {
    const out = path.join(dir, `out${n}`);
    const models = async ({ prompt }) => {
      if (prompt.includes('List every line')) return JSON.stringify([sent, wrong]);
      if (prompt.includes('not at the place given')) return JSON.stringify(place);
      return JSON.stringify([1, 2].filter((l) => prompt.includes(`\n${l}. "`)).map((item) => ({ item, madeTrue: 'x', cases: [] })));
    };
    const exit = await main([code, '--out', out, '--tries', '1'], models);
    return { exit, report: JSON.parse(fs.readFileSync(path.join(out, 'truth-report.json'), 'utf8')) };
  };
  const found = await run(1, [{ item: 1, ...kept }]);
  assert.deepEqual([found.exit, found.report.lines], [0, [sent, kept]]);
  const gone = await run(2, [{ item: 1, gone: 'Nothing writes it.' }]);
  assert.deepEqual([gone.exit, gone.report.gone], [0, [{ quote: wrong.quote, why: 'Nothing writes it.' }]]);
  const lost = await run(3, [{ item: 1, ...wrong }]);
  assert.equal(lost.exit, 3);
  assert.match(lost.report.errors[0], /Kept on your phone/);
});

test('words against code: words that are not in the file, and a case with no real place in the code, never count', () => {
  const { code } = app();
  assert.deepEqual(toLines([sent, sent, { ...sent, quote: 'Never written.' }, { ...kept, at: 'src/none.ts:1' }, null], code), { lines: [sent], unplaced: [{ ...sent, quote: 'Never written.' }, { ...kept, at: 'src/none.ts:1' }, {}] });
  for (const at of ['src/send.ts:99', '../outside.ts:1', path.join(code, 'src/send.ts:1'), 'src:1', 'src/send.ts', 7]) assert.equal(placed(code, at), false, String(at));
  const r = toVerdicts([{ item: 1, madeTrue: 'the queue', cases: [offline, { ...offline, evidence: ['src/none.ts:1'] }, { ...offline, see: '' }] }], [sent], code);
  assert.equal(r.untrue[0].cases.length, 1);
  assert.equal(r.rejected, 2);
  assert.deepEqual(toVerdicts([{ item: 1, madeTrue: 'x', cases: [{ ...offline, evidence: [] }] }], [sent], code).left, [sent]);
  assert.deepEqual(toVerdicts([{ item: 1, madeTrue: 'x', cases: [] }, { item: 1, madeTrue: 'x', cases: [] }], [sent, kept], code).left, [sent, kept]);
});

test('words against code: the same words in two places are two lines, each at the place nearest the one named', () => {
  const { code } = app();
  fs.writeFileSync(path.join(code, 'src/two.ts'), 'await sent;\nshow("Sent.");\n\nqueue.push(note);\nshow("Sent.");\n');
  const at = (n) => ({ quote: 'Sent.', at: `src/two.ts:${n}`, says: 'it went' });
  assert.deepEqual(toLines([at(1), at(5), at(4)], code).lines.map((l) => l.at), ['src/two.ts:2', 'src/two.ts:5']);
});

test('words against code: the expected defects reach only the scoring call, and the screens only the listing one', async () => {
  const { dir, code } = app();
  const screens = path.join(dir, 'screens');
  fs.mkdirSync(screens);
  for (const f of ['10.png', '2.png', 'notes.txt']) fs.writeFileSync(path.join(screens, f), '');
  const calls = [];
  const answer = replies();
  const models = async (call) => {
    calls.push({ ...call, sawReport: fs.existsSync(path.join(dir, 'out', 'truth-report.json')) });
    return answer(call);
  };
  const report = await checkWords({ code, screens, out: path.join(dir, 'out'), app: 'Lantern', expect: [{ id: 'note', text: 'SECRET EXPECTATION' }], models });
  assert.equal(report.recall.found, 1);
  const [list, trace, second, cause, match] = calls;
  assert.equal(calls.length, 5);
  assert.deepEqual(list.images.map((f) => path.basename(f)), ['2.png', '10.png']);
  assert.deepEqual([trace.images, second.images, cause.images, match.images], [[], [], [], []]);
  for (const c of [list, trace, second, cause]) assert.doesNotMatch(c.prompt, /SECRET EXPECTATION/);
  assert.match(match.prompt, /SECRET EXPECTATION/);
  assert.equal(match.sawReport, true);
});

test('words against code: a long list of reports is scored a part at a time, and each match points at its own report', async () => {
  const { dir, code } = app();
  const many = Array.from({ length: 85 }, (_, i) => ({ quote: `Sent ${i + 1}.`, at: `src/many.ts:${i + 1}`, says: 'it went' }));
  fs.writeFileSync(path.join(code, 'src/many.ts'), many.map((l) => `show("${l.quote}");`).join('\n'));
  const parts = [];
  const run = (out, unanswered = '') =>
    checkWords({
      code,
      out: path.join(dir, out),
      attempts: 1,
      expect: [{ id: 'late', text: 'late' }, { id: 'none', text: 'none' }],
      models: async ({ prompt }) => {
        if (prompt.includes('List every line')) return JSON.stringify(many);
        if (prompt.includes('prove each one wrong')) return JSON.stringify([1, 2, 3, 4, 5, 6].filter((n) => prompt.includes(`\n${n}. "Sent`)).map((n) => ({ case: n, stands: true, everyday: true, why: 'Read.' })));
        if (prompt.includes('share a cause')) return JSON.stringify([{ cause: 'It only queues.', cases: many.map((_, i) => i + 1) }]);
        if (!prompt.includes('Expected defects')) return JSON.stringify([1, 2, 3, 4, 5, 6].filter((n) => prompt.includes(`\n${n}. "Sent`)).map((item) => ({ item, madeTrue: 'x', cases: [offline] })));
        parts.push(prompt);
        if (unanswered && prompt.includes(unanswered)) return 'I could not say.';
        const hits = prompt.split('\n').filter((l) => /Sent (2|83)\./.test(l)).map((l) => parseInt(l, 10));
        return JSON.stringify([{ id: 'late', findings: hits, note: hits.length ? 'same' : 'no' }, { id: 'none', findings: [], note: 'no' }]);
      },
    });
  const report = await run('out');
  assert.equal(report.untrue.length, 85);
  assert.equal(parts.length, 3);
  assert.deepEqual([report.recall.found, report.recall.results[0].by, report.recall.missed.map((m) => m.id)], [1, ['src/many.ts:2', 'src/many.ts:83'], ['none']]);
  const unscored = await run('out2', 'Sent 83.');
  assert.deepEqual([unscored.recall, unscored.incomplete], [undefined, true]);
});

test('words against code: the model runs in the code folder and can only read and search it', async () => {
  const { dir, code } = app();
  const fake = path.join(dir, 'copilot');
  fs.writeFileSync(fake, '#!/bin/sh\npwd -P\nprintf "all=%s\\n" "$COPILOT_ALLOW_ALL"\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
  const before = process.env.OURO_FEEL_COPILOT;
  const allow = process.env.COPILOT_ALLOW_ALL;
  process.env.OURO_FEEL_COPILOT = fake;
  process.env.COPILOT_ALLOW_ALL = 'true';
  try {
    const args = (await runModel({ prompt: 'hello', images: [], code })).split('\n');
    assert.equal(args[0], fs.realpathSync(code));
    assert.deepEqual(args.slice(args.indexOf('--available-tools') + 1).filter(Boolean), ['view', 'grep', 'glob']);
    assert.equal(args[1], 'all=');
    assert.ok(args.includes('--no-custom-instructions'));
    assert.ok(!args.some((a) => a.startsWith('--allow')));
  } finally {
    if (before === undefined) delete process.env.OURO_FEEL_COPILOT;
    else process.env.OURO_FEEL_COPILOT = before;
    if (allow === undefined) delete process.env.COPILOT_ALLOW_ALL;
    else process.env.COPILOT_ALLOW_ALL = allow;
  }
});

test('words against code: a failed model command is tried again after the wait, and the report says why it failed, not only its closing advice', async (t) => {
  const { dir, code } = app();
  const waits = [];
  t.mock.method(globalThis, 'setTimeout', (go, ms) => {
    waits.push(ms);
    Promise.resolve().then(go);
  });
  const down = async () => {
    throw new Error('the model command exited 1: API rate limit exceeded for this user. To sign in, run gh auth login');
  };
  assert.equal(await main([code, '--out', path.join(dir, 'out'), '--tries', '3', '--wait', '20'], down), 3);
  assert.deepEqual(waits, [20_000, 40_000]);
  assert.match(fs.readFileSync(path.join(dir, 'out/truth-summary.md'), 'utf8'), /API rate limit exceeded for this user\. To sign in/);
  assert.equal(await main([code, '--out', path.join(dir, 'out2'), '--wait', 'soon'], replies()), 2);
});

test('words against code: once a request has used all its tries, the next ones do not wait until the model answers again', async (t) => {
  const { dir, code } = app();
  const waits = [];
  const answers = replies();
  t.mock.method(globalThis, 'setTimeout', (go, ms) => {
    waits.push(ms);
    Promise.resolve().then(go);
  });
  let calls = 0;
  const models = async (request) => {
    calls += 1;
    if (calls > 1) throw new Error('down');
    return answers(request);
  };
  assert.equal(await main([code, '--out', path.join(dir, 'out'), '--tries', '2', '--wait', '20', '--batch', '1', '--workers', '1'], models), 3);
  assert.ok(calls > 3, 'more than one request failed');
  assert.deepEqual(waits, [20_000]);
});

test('words against code: bad input exits 2 with the usage', async () => {
  const { dir, code } = app();
  for (const argv of [[], [code, code], [code, '--every', '1'], [code, '--out'], [code, '--workers', '0'], [path.join(dir, 'none')], [code, '--screens', code], [code, '--out', path.join(code, 'truth')], [code, '--expect', path.join(code, 'src/send.ts')]]) assert.equal(await main(argv, replies()), 2, argv.join(' '));
});

test('words against code: every call, the cause and scoring ones too, runs in the code folder', async () => {
  const { dir, code } = app();
  const expect = path.join(dir, 'expect.json');
  fs.writeFileSync(expect, JSON.stringify([{ id: 'note', text: 'It says the note arrived.' }]));
  const calls = [];
  const answers = replies();
  assert.equal(await main([code, '--out', path.join(dir, 'out'), '--expect', expect], (call) => (calls.push(call), answers(call))), 1);
  assert.ok(calls.some((c) => c.prompt.includes('share a cause')) && calls.some((c) => c.prompt.includes('Expected defects')));
  assert.deepEqual([...new Set(calls.map((c) => c.code))], [code]);
});

test('words against code: a report folder or expected defects inside the code are refused through a link too, before the model is asked', async () => {
  const { dir, code } = app();
  const link = path.join(dir, 'link');
  fs.symlinkSync(code, link);
  fs.writeFileSync(path.join(code, 'expect.json'), '[]');
  let asked = 0;
  const answers = replies();
  const models = (call) => (asked++, answers(call));
  assert.equal(await main([code, '--out', path.join(link, 'new', 'truth')], models), 2);
  assert.equal(await main([link, '--out', path.join(code, 'truth')], models), 2);
  assert.equal(await main([code, '--out', path.join(dir, 'out'), '--expect', path.join(link, 'expect.json')], models), 2);
  assert.equal(asked, 0);
});

test('words against code: expected defects that are not a list of ids and texts are refused before the model is asked', async () => {
  const { dir, code } = app();
  const expect = path.join(dir, 'expect.json');
  let asked = 0;
  const answers = replies();
  for (const wrong of [{ expect: [] }, [{ id: 'note' }], [null]]) {
    fs.writeFileSync(expect, JSON.stringify(wrong));
    assert.equal(await main([code, '--out', path.join(dir, 'out'), '--expect', expect], (call) => (asked++, answers(call))), 2);
  }
  assert.equal(asked, 0);
});
