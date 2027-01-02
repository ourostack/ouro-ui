import { performance } from 'node:perf_hooks';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import sharp from 'sharp';
import { collectFrames, batchFrames, parseItems, toFindings, recall, settle, mergeGroups, critique, principles, promptFor, sitePrompt, splitReference, groupByPlace, whereInRun, CLASSES as RUBRIC, main } from '../feel/critic/critic.mts';
import { inert, main as pagesMain } from '../feel/critic/pages.mts';
import { lookAtSite, readSite } from '../feel/critic/site.mts';
import { scratchDir } from './scratch.mjs';

const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const frame = (id, source = 's1') => ({ id, source, input: 'in', file: `${id}.jpg`, atMs: 0 });
const noWords = async () => ({ pages: [], left: [] });
const sitePage = (n, words) => ({ id: `w${n}`, address: `http://made.up/${n}`, title: `Page ${n}`, words, file: `w${n}.txt` });
const readerReply = JSON.stringify([{ happened: 'A person used the app.', confusing: [], unnecessary: [], questions: [], for_now: [], disagree: [] }]);

test('a fresh reader sees each whole flow in order without the design context and its answers reach the report', async () => {
  const dir = scratchDir('critic-reader');
  const inputs = ['first', 'second'].map((name) => {
    const folder = path.join(dir, name);
    fs.mkdirSync(folder);
    for (const n of [10, 2, 1]) fs.writeFileSync(path.join(folder, `${n}.png`), '');
    return folder;
  });
  const calls = [];
  const models = async ({ prompt, images }) => {
    calls.push({ prompt, images });
    if (!prompt.includes('You are somebody who uses')) return '[]';
    const id = prompt.match(/s\d-f001/)[0];
    return JSON.stringify([{ happened: 'A person made a request.', confusing: [{ quote: 'Somebody asked', why: 'Who?', stopped: true, misled: false, frames: [id] }], unnecessary: [], questions: ['What happens next?'], for_now: [], disagree: [] }]);
  };
  const out = path.join(dir, 'out');
  const reference = path.join(dir, 'approved.png');
  fs.writeFileSync(reference, '');
  const { report } = await critique({ inputs, out, batchSize: 2, app: 'Lantern', purpose: 'organize errands', note: 'SECRET DESIGN REASON', reference: { images: [reference], rules: 'SECRET TEAM RULE' }, models });
  const readers = calls.filter((c) => c.prompt.includes('You are somebody who uses'));
  assert.ok(calls.some((c) => c.images.includes(reference) && c.prompt.includes('SECRET TEAM RULE')));
  assert.equal(readers.length, 2);
  for (const [i, call] of readers.entries()) {
    assert.match(call.prompt, /Lantern/);
    assert.match(call.prompt, /organize errands/);
    assert.doesNotMatch(call.prompt, /SECRET DESIGN REASON|SECRET TEAM RULE|Find the one thing/);
    assert.deepEqual(call.images.map((f) => path.basename(f)), ['1.png', '2.png', '10.png']);
    assert.match(call.prompt, new RegExp(`s${i + 1}-f001[\\s\\S]*s${i + 1}-f002[\\s\\S]*s${i + 1}-f003`));
    for (const question of [/what happened/i, /odd|confusing/i, /delet/i, /wonder/i, /Quote every line that only says how things stand for now/, /mark it stopped if/i, /"stopped":<true or false>/, /Mark it misled if/, /"misled":<true or false>/, /go back over all of it at once/]) assert.match(call.prompt, question);
    assert.doesNotMatch(call.prompt, /screen you weren't given/);
  }
  assert.equal(report.incomplete, false);
  assert.equal(report.reader.length, 2);
  assert.equal(report.reader[0].confusing[0].quote, 'Somebody asked');
  assert.match(fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8'), /Fresh reader: first/);
  assert.match(fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8'), /Somebody asked/);
  assert.match(fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8'), /What happens next/);
});

test('--only reader asks the fresh reader alone, and never passes for a design review', async () => {
  const dir = scratchDir('critic-reader-only');
  const out = path.join(dir, 'out'), empty = path.join(dir, 'empty'), expect = path.join(dir, 'expect.json');
  const flow = (name, pictures) => {
    fs.mkdirSync(path.join(dir, name));
    for (let n = 1; n <= pictures; n++) fs.writeFileSync(path.join(dir, name, `${n}.png`), '');
    return path.join(dir, name);
  };
  const one = flow('one', 1), two = flow('two', 2);
  fs.mkdirSync(empty);
  fs.writeFileSync(expect, JSON.stringify([{ id: 'owner', text: 'the owner line' }]));
  const line = { quote: 'Only the owner', why: 'Who?', stopped: true, misled: false, frames: ['s1-f001'] };
  const reads = (confusing, unread = () => false) => async ({ prompt, images }) =>
    prompt.includes('You are somebody who uses') ? (unread(images) ? 'nothing' : JSON.stringify([{ happened: 'It opened.', confusing, unnecessary: [], for_now: [], disagree: [], questions: [] }])) : prompt.includes('expected defect') ? '[{"id":"owner","findings":[1]}]' : '[]';
  const run = async (model, ...args) => {
    const said = [], calls = [], { log } = console;
    console.log = (text) => said.push(text);
    try {
      return { code: await main([...args, '--out', out], async (call) => (calls.push(call.prompt), model(call))), calls, said: said.join('\n'), files: fs.readdirSync(out).filter((f) => /^(critic|reader)-/.test(f)).sort() };
    } finally {
      console.log = log;
    }
  };
  const report = () => JSON.parse(fs.readFileSync(path.join(out, 'reader-report.json'), 'utf8'));
  const summary = () => fs.readFileSync(path.join(out, 'reader-summary.md'), 'utf8');
  const only = ['--only', 'reader'];

  const full = await run(reads([]), one);
  assert.deepEqual([full.code, full.files], [0, ['critic-findings.jsonl', 'critic-report.json', 'critic-summary.md']]);
  const clean = await run(reads([]), one, ...only);
  assert.deepEqual([clean.code, clean.calls.length, clean.files], [0, 1, ['reader-report.json', 'reader-summary.md']]);
  assert.equal(report().schema, 'ouro-feel-reader/0');
  assert.equal('findings' in report() || 'byClass' in report() || 'batches' in report(), false);
  assert.match(summary(), /^# Fresh reader only: 1 frames, not reviewed for design/);

  assert.equal((await run(reads([line]), one, ...only)).code, 1);
  assert.equal(report().reader[0].confusing[0].quote, 'Only the owner');
  const scored = await run(reads([line]), one, ...only, '--expect', expect);
  assert.deepEqual([scored.code, scored.calls.length, report().readerRecall.found, report().recall], [1, 2, 1, undefined]);

  const unread = await run(reads([], () => true), one, ...only, '--tries', '1');
  assert.deepEqual([unread.code, report().incomplete], [3, true]);
  const half = await run(reads([], (images) => images.some((f) => f.endsWith('2.png'))), two, ...only, '--tries', '1');
  assert.equal(half.code, 3);
  for (const { said } of [unread, half]) assert.match(said, /^Incomplete, not a clean review: /);
  assert.match(summary(), /which left s1-f002 unread/);
  assert.match(summary(), /## Fresh reader: two, s1-f001 to s1-f001\n/);

  for (const inputs of [[one, empty], [empty, one]]) {
    assert.equal((await run(reads([]), ...inputs, ...only)).code, 3);
    assert.match(summary(), /empty has no pictures, so nobody read it/);
  }
  assert.equal((await run(reads([]), one, two, ...only)).code, 0);

  const odd = path.join(dir, 'odd.txt');
  fs.writeFileSync(odd, '');
  for (const earlier of [[], only]) {
    for (const input of [empty, odd, path.join(dir, 'gone')]) {
      assert.equal((await run(reads([]), one, ...earlier)).files.length > 0, true);
      const stopped = await run(reads([]), input, ...only);
      assert.deepEqual([stopped.code, stopped.files], [2, []], input);
    }
  }

  for (const flags of [['--batch', '4'], ['--reference', path.join(dir, 'missing')], ['--rules', expect], ['--note', 'x'], ['--min-confidence', '0.5']]) {
    const refused = await run(reads([]), one, ...only, ...flags);
    assert.deepEqual([refused.code, refused.calls.length], [2, 0], flags[0]);
  }
  assert.equal((await run(reads([]), one, '--only', 'critic')).code, 2);
  // A website's review has no fresh reader, so a reader-only run of one would read nothing and look clean.
  for (const earlier of [[], only]) {
    for (const inputs of [['https://ourostack.test/'], ['https://ourostack.test/', one], [one, 'https://ourostack.test/']]) {
      assert.equal((await run(reads([]), one, ...earlier)).files.length > 0, true);
      const website = await run(reads([]), ...inputs, ...only);
      assert.deepEqual([website.code, website.calls.length, website.files], [2, 0, []], inputs.join(' '));
    }
  }
});

test('lines that are only true for now reach the report, its recall and the exit code', async () => {
  const dir = scratchDir('critic-reader-for-now');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const page = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../feel/critic/fixtures/for-now-cases/page');
  const lines = ['This is 1.2, on its way to the App Store.', "Today's version has", 'Coming in 1.2:'];
  for (const line of lines) assert.ok(fs.readFileSync(path.join(page, '1.svg'), 'utf8').includes(line));
  const app = path.join(page, '../app');
  assert.match(fs.readFileSync(path.join(app, '1.svg'), 'utf8'), /Sync is coming in the next update/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app, 'expect.json'), 'utf8')).map((e) => e.id), ['sync-coming']);
  const models = async ({ prompt }) => {
    if (prompt.includes('You are somebody who uses')) return JSON.stringify([{ happened: 'A person read about an app.', confusing: [], unnecessary: [], questions: [], for_now: lines.map((quote) => ({ quote, why: '1.2 comes out', frames: ['s1-f001'] })), disagree: [] }]);
    if (prompt.includes('Expected defects:')) return JSON.stringify(['on-its-way', 'todays-version', 'coming-in'].map((id, i) => ({ id, findings: [i + 1] })));
    return '[]';
  };
  const out = path.join(dir, 'out');
  assert.equal(await main([frames, '--out', out, '--expect', path.join(page, 'expect.json')], models), 1);
  const report = JSON.parse(fs.readFileSync(path.join(out, 'critic-report.json'), 'utf8'));
  assert.deepEqual(report.reader[0].forNow.map((q) => q.quote), lines);
  assert.equal(report.readerRecall.found, 3);
  const summary = fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8');
  assert.match(summary, /### Only true for now\n\nTake each line out.*Leave a line the page already takes away by itself/);
  assert.match(summary, /Coming in 1\.2:” \(s1-f001\): 1\.2 comes out/);
});

test('an unanswered or malformed fresh reader pass makes the review incomplete', async () => {
  const dir = scratchDir('critic-reader-incomplete');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  for (const answer of [
    'not json',
    JSON.stringify([{ happened: 'Done', confusing: [], unnecessary: [] }]),
    JSON.stringify([{ happened: 'Done', confusing: [], unnecessary: [], questions: [] }]),
    JSON.stringify([{ happened: 'Done', confusing: [{ quote: 'Bad', why: 'Odd', stopped: true, misled: false, frames: ['s9-f001'] }], unnecessary: [], questions: [], for_now: [], disagree: [] }]),
    JSON.stringify([{ happened: 'Done', confusing: [{ quote: 'Unmarked', why: 'Odd', misled: false, frames: ['s1-f001'] }], unnecessary: [], questions: [], for_now: [], disagree: [] }]),
    JSON.stringify([{ happened: 'Done', confusing: [{ quote: 'Title not marked', why: 'Odd', stopped: false, frames: ['s1-f001'] }], unnecessary: [], questions: [], for_now: [], disagree: [] }]),
    JSON.stringify([{ happened: 'Done', confusing: [], unnecessary: [], questions: [], for_now: [] }]),
  ]) {
    const { report } = await critique({
      inputs: [frames], out: path.join(dir, `out-${answer.length}`), attempts: 1,
      models: async ({ prompt }) => prompt.includes('You are somebody who uses') ? answer : '[]',
    });
    assert.equal(report.incomplete, true);
    assert.ok(report.errors.some((e) => /reader/i.test(e.error)));
  }
});

test('what stopped the fresh reader comes before the lines it worked out', async () => {
  const dir = scratchDir('critic-reader-stopped');
  const frames = path.join(dir, 'flow');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const line = (quote, stopped, misled = false) => ({ quote, why: 'Odd', stopped, misled, frames: ['s1-f001'] });
  const read = async (name, confusing) => {
    const out = path.join(dir, name);
    await critique({ inputs: [frames], out, models: async ({ prompt }) => prompt.includes('You are somebody who uses') ? JSON.stringify([{ happened: 'Done', confusing, unnecessary: [], questions: [], for_now: [], disagree: [] }]) : '[]' });
    return fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8');
  };
  assert.match(await read('mixed', [line('Worked out', false), line('Never understood', true)]), /### Stopped the reader\n\n- “Never understood”[^\n]*\n\n### Title[\s\S]*### Took a second look\n\n- “Worked out”/);
  assert.match(await read('clear', [line('Worked out', false)]), /### Stopped the reader\n\nNothing did\.\n\n### Title[\s\S]*### Took a second look\n\n- “Worked out”/);
});

test('a title that gave the wrong idea and lines that do not agree are faults in the report, ahead of second looks, and count', async () => {
  const dir = scratchDir('critic-reader-whole');
  const frames = path.join(dir, 'flow');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const line = (quote, more) => ({ quote, why: 'Odd', frames: ['s1-f001'], ...more });
  const run = async (name, answer, expect = []) => {
    const out = path.join(dir, name);
    const messages = [];
    const log = console.log;
    try {
      console.log = (message) => messages.push(message);
      const code = await main([frames, '--out', out, '--only', 'reader', ...expect], async ({ prompt }) => (prompt.includes('Expected defects:')
        ? JSON.stringify([{ id: 'no-beans', findings: prompt.includes('Soup with beans') ? [1] : [] }])
        : JSON.stringify([{ happened: 'Done', confusing: [], unnecessary: [], questions: [], for_now: [], disagree: [], ...answer }])));
      return { code, said: messages[0], summary: fs.readFileSync(path.join(out, 'reader-summary.md'), 'utf8') };
    } finally {
      console.log = log;
    }
  };
  const titles = await run('titles', { confusing: [line('Small print', { stopped: false, misled: false }), line('A key is under the mat', { stopped: false, misled: true }), line('Send', { stopped: true, misled: true })] });
  assert.match(titles.summary, /### Stopped the reader\n\n- “Send”[^\n]*\n\n### Title or button that gave the wrong idea\n\nReword[^\n]*\n\n- “A key is under the mat”[^\n]*\n\n### Doesn't agree with the rest\n\nNothing found\.\n\n### Took a second look\n\n- “Small print”/);
  assert.match(titles.said, /3 reader observations \(1 stopped the reader, 1 gave the wrong idea at first, 0 didn't agree with the rest\)/);
  const whole = await run('whole', { disagree: [line('Soup with beans')] }, ['--expect', path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../feel/critic/fixtures/whole-cases/recipe-short/expect.json')]);
  assert.equal(whole.code, 1);
  assert.match(whole.summary, /### Title or button that gave the wrong idea\n\nNone did\.\n\n### Doesn't agree with the rest\n\n- “Soup with beans” \(s1-f001\): Odd/);
  assert.match(whole.said, /1 didn't agree with the rest.*reader recall 1 of 1/);
  assert.equal((await run('clean', {})).code, 0);
});

test('a flow too long for the fresh reader is halved, and each half says which frames it read', async () => {
  const dir = scratchDir('critic-reader-long');
  const frames = path.join(dir, 'long');
  fs.mkdirSync(frames);
  for (const n of [1, 2, 3]) fs.writeFileSync(path.join(frames, `${n}.png`), '');
  const read = [];
  const models = async ({ prompt, images }) => {
    if (!prompt.includes('You are somebody who uses')) return '[]';
    if (images.length > 2) throw new Error('too many images');
    read.push(prompt.match(/These are frames .*/)?.[0]);
    assert.match(prompt, /don't mark a line stopped when a screen you weren't given could explain it/);
    assert.match(prompt, /don't say something is missing when it could be on a screen you weren't given/);
    return readerReply;
  };
  const out = path.join(dir, 'out');
  const { report } = await critique({ inputs: [frames], out, attempts: 1, models });
  assert.equal(report.incomplete, false);
  assert.deepEqual(report.reader.map((r) => r.frames), [['s1-f001', 's1-f002'], ['s1-f003']]);
  assert.match(read[0], /frames 1 to 2 of 3 .* goes on/);
  assert.match(read[1], /frames 3 to 3 of 3 .* started before/);
  assert.match(fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8'), /Fresh reader: long, s1-f001 to s1-f002/);
  assert.equal(fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8').match(/nobody compared the whole of it/g).length, 2);
  const messages = [];
  const log = console.log;
  try {
    console.log = (message) => messages.push(message);
    await main([frames, '--out', path.join(dir, 'cli'), '--tries', '1', '--only', 'reader'], models);
  } finally {
    console.log = log;
  }
  assert.match(messages[0], /0 didn't agree with the rest; long read in parts, so nobody compared the whole/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'cli', 'reader-report.json'), 'utf8')).readInParts, ['s1']);
});

test('reader observations have their own recall against expectations', async () => {
  const dir = scratchDir('critic-reader-recall');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const models = async ({ prompt }) => {
    if (prompt.includes('You are somebody who uses')) return JSON.stringify([{ happened: 'A person used the app.', confusing: [{ quote: 'Somebody asked', why: 'Who asked?', stopped: true, misled: false, frames: ['s1-f001'] }], unnecessary: [], questions: [], for_now: [], disagree: [] }]);
    if (prompt.includes('Expected defects:')) return JSON.stringify([{ id: 'odd', findings: [1] }]);
    return '[]';
  };
  const { report } = await critique({ inputs: [frames], out: path.join(dir, 'out'), expect: [{ id: 'odd', text: 'Somebody asked is unclear' }], models });
  assert.equal(report.recall.found, 0);
  assert.equal(report.readerRecall.found, 1);
  const expected = path.join(dir, 'expect.json');
  fs.writeFileSync(expected, JSON.stringify([{ id: 'odd', text: 'Somebody asked is unclear' }]));
  const messages = [];
  const log = console.log;
  try {
    console.log = (message) => messages.push(message);
    assert.equal(await main([frames, '--out', path.join(dir, 'cli'), '--expect', expected], models), 1);
  } finally {
    console.log = log;
  }
  assert.match(messages[0], /critic recall 0 of 1; reader recall 1 of 1/);
});

test('fictional slow and loading copy cases score the critic and reader separately with neutral role context', async () => {
  const fixture = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../feel/critic/fixtures/reader-cases');
  const dir = scratchDir('critic-reader-cases');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  for (const n of [1, 2]) fs.writeFileSync(path.join(frames, `${n}.png`), '');
  const expect = JSON.parse(fs.readFileSync(path.join(fixture, 'expect.json'), 'utf8'));
  const frameIds = ['s1-f001', 's1-f002'];
  const readerAnswers = [
    { quote: "Moss hasn't checked in for 11 minutes. This request stays here until it reconnects.", why: 'It does not explain what happens to the picture request.', stopped: true, misled: false, frames: [frameIds[0]] },
    { quote: 'Only the Moss account holder can open its camera from a phone.', why: 'I own Moss and am already using the phone app.', stopped: false, misled: false, frames: [frameIds[1]] },
  ];
  const prompts = [];
  const models = async ({ prompt }) => {
    prompts.push(prompt);
    if (prompt.includes('You are somebody who uses')) {
      return JSON.stringify([{ happened: 'A person asked Moss to take a picture, then opened its camera.', confusing: readerAnswers, unnecessary: [], questions: [], for_now: [], disagree: [] }]);
    }
    if (prompt.includes('Expected defects:')) {
      return JSON.stringify(expect.map((item, i) => ({ id: item.id, findings: [i + 1] })));
    }
    if (prompt.includes('Below are numbered findings')) return '[]';
    return JSON.stringify([
      { class: 'boot-slow-or-hang', title: 'The delayed reply status is unclear', observation: 'The status does not say what happens to the picture request.', frames: [frameIds[0]] },
      { class: 'loading-overlay-clutter', title: 'The owner-only loading line is redundant', observation: 'The line repeats a restriction that is already true of this owner.', frames: [frameIds[1]] },
    ]);
  };
  const { report } = await critique({
    inputs: [frames], out: path.join(dir, 'out'), app: 'Mosswatch', purpose: 'check on your Moss camera',
    readerContext: 'the person who owns the Moss camera, using its phone app', expect, models,
  });
  assert.equal(report.incomplete, false);
  assert.equal(report.recall.found, 2);
  assert.equal(report.readerRecall.found, 2);
  const readerCall = prompts.find((prompt) => prompt.includes('You are somebody who uses'));
  assert.match(readerCall, /You are the person who owns the Moss camera, using its phone app/);
  assert.doesNotMatch(readerCall, /expect\.json|slow-reply|owner-loading|does not explain|already using the phone app/i);
  const criticCall = prompts.find((prompt) => prompt.includes('Judge cold-launch') && !prompt.includes('Expected defects:'));
  assert.ok(criticCall);
  assert.doesNotMatch(criticCall, /person who owns the Moss camera/);
  assert.match(fs.readFileSync(path.join(fixture, '1.svg'), 'utf8'), /This request stays here until it reconnects/);
  assert.match(fs.readFileSync(path.join(fixture, '2.svg'), 'utf8'), /Only the Moss account holder can open its camera from a phone/);
  const contextualPrompts = [...prompts];
  prompts.length = 0;
  await critique({
    inputs: [frames], out: path.join(dir, 'out-without-reader-context'), app: 'Mosswatch',
    purpose: 'check on your Moss camera', expect, models,
  });
  assert.deepEqual(prompts.filter((prompt) => !prompt.includes('You are somebody who uses')), contextualPrompts.filter((prompt) => !prompt.includes('You are somebody who uses')));
});

test('malformed reader recall answers make the review incomplete', async () => {
  const dir = scratchDir('critic-reader-recall-incomplete');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const models = async ({ prompt }) => {
    if (prompt.includes('You are somebody who uses')) return JSON.stringify([{ happened: 'A person used the app.', confusing: [{ quote: 'Somebody asked', why: 'Who asked?', stopped: true, misled: false, frames: ['s1-f001'] }], unnecessary: [], questions: [], for_now: [], disagree: [] }]);
    if (prompt.includes('Expected defects:')) return '[{}]';
    return '[]';
  };
  const { report } = await critique({ inputs: [frames], out: path.join(dir, 'out'), expect: [{ id: 'odd', text: 'Somebody asked is unclear' }], models });
  assert.equal(report.incomplete, true);
  assert.equal(report.readerRecall, undefined);
  assert.ok(report.errors.some((e) => /matching reader expectations/.test(e.error)));
});

test('an answer the CLI prints more than once counts once, as its last copy', () => {
  assert.deepEqual(parseItems('[{"id":"a"},\n {"id":"b"}]\n\n[{"id":"a"},\n {"id":"c"}]\n'), [{ id: 'a' }, { id: 'c' }]);
  assert.deepEqual(parseItems('[{"id":"a","note":"two\nlines"}]\n[{"id":"b","note":"two\nlines"}]'), [{ id: 'b', note: 'two lines' }]);
  assert.equal(parseItems('[{"class":"x","frames":\n["a-f001"]'), null, 'an answer cut off after an inner list is not that list');
  assert.equal(parseItems('[\n  [0,4],\n  [2,7]'), null);
});

test('an unreadable matching answer is asked for again, and never scored as a miss', async () => {
  const dir = scratchDir('critic-match-retry');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const run = (out, answers) => critique({
    inputs: [frames], out: path.join(dir, out), expect: [{ id: 'sep', text: 'separator' }], attempts: 2,
    models: async ({ prompt }) => {
      if (prompt.includes('You are somebody who uses')) return readerReply;
      if (prompt.includes('Expected defects:')) return answers.shift();
      return JSON.stringify([{ class: 'missing-separator', title: 'No divider', frames: ['s1-f001'], observation: 'panes share one surface' }]);
    },
  });
  const retried = (await run('retried', ['The first finding matches.', '[{"id":"sep","findings":[1]}]'])).report;
  assert.equal(retried.recall.found, 1);
  assert.equal(retried.incomplete, false);
  const never = (await run('never', ['The first finding matches.', '[]'])).report;
  assert.equal(never.recall, undefined);
  assert.equal(never.incomplete, true);
  assert.match(never.errors[0].error, /^matching expectations: .* \(after 2 tries\)$/);
});

test('a failed model command is tried again after a pause, and its whole error is reported', async () => {
  const dir = scratchDir('critic-command-error');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const cmd = `echo "Error: rate limited for ghs_abc123" >&2; echo "  Run 'gh auth login'" >&2; exit 1`;
  const { report } = await critique({ inputs: [frames], out: path.join(dir, 'failed'), cmd, attempts: 1 });
  assert.match(report.errors[0].error, /exited 1: Error: rate limited for ghs_… Run 'gh auth login' \(after 1 tries\)$/);

  const asked = [];
  const models = async () => {
    asked.push(performance.now());
    if (asked.length < 3) throw new Error('signed out');
    return '[]';
  };
  await critique({ inputs: [frames], out: path.join(dir, 'paused'), models, attempts: 3, pauseMs: 40 });
  assert.ok(asked[1] - asked[0] >= 39, 'waits before the second try');
  assert.ok(asked[2] - asked[1] >= 79, 'and twice as long before the third');

  const failed = [];
  await critique({ inputs: [frames], out: path.join(dir, 'down'), models: async () => {
    failed.push(performance.now());
    throw new Error('signed out');
  }, attempts: 2, pauseMs: 1000 });
  assert.equal(failed.length, 4, 'the critic asks twice, then the reader does');
  assert.ok(failed[1] - failed[0] >= 999);
  assert.ok(failed[3] - failed[2] < 1000, 'no wait once a request has used all its tries');
});

test('the reader retries a bad answer and the CLI reports its observations', async () => {
  const dir = scratchDir('critic-reader-cli');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  let tries = 0;
  const models = async ({ prompt }) => {
    if (!prompt.includes('You are somebody who uses')) return '[]';
    assert.match(prompt, /Lantern, organize errands/);
    assert.match(prompt, /the person who owns the lantern/);
    if (++tries === 1) return 'not json';
    return JSON.stringify([{ happened: 'A person used the app.', confusing: [], unnecessary: [{ quote: 'Made by us', why: 'Adds nothing', frames: ['s1-f001'] }], questions: [], for_now: [], disagree: [] }]);
  };
  const out = path.join(dir, 'out');
  assert.equal(await main([frames, '--out', out, '--app', 'Lantern', '--purpose', 'organize errands', '--reader', 'the person who owns the lantern', '--tries', '2'], models), 1);
  assert.equal(tries, 2);
  const report = JSON.parse(fs.readFileSync(path.join(out, 'critic-report.json'), 'utf8'));
  assert.equal(report.incomplete, false);
  assert.equal(report.reader[0].unnecessary[0].quote, 'Made by us');
});

test('the CLI reports a reader question even when no words were flagged', async () => {
  const dir = scratchDir('critic-reader-question');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(frames, '1.png'), '');
  const models = async ({ prompt }) => prompt.includes('You are somebody who uses')
    ? JSON.stringify([{ happened: 'A person used the app.', confusing: [], unnecessary: [], questions: ['What happens next?'], for_now: [], disagree: [] }])
    : '[]';
  assert.equal(await main([frames, '--out', path.join(dir, 'out')], models), 1);
});

test('the prompt names what is not a defect, so the critic stays quiet on a recorder start, a Sent status and a corner badge', () => {
  assert.ok(RUBRIC.notDefects.length >= 3);
  const p = promptFor([{ id: 's1-f001', source: 's1', atMs: null }], { craft: 'x' });
  assert.match(p, /not defects; do not report them/);
  for (const n of RUBRIC.notDefects) assert.ok(p.includes(n));
});

test('every rubric class has an id, a title and a question', () => {
  assert.ok(RUBRIC.classes.length >= 10);
  for (const c of RUBRIC.classes) assert.ok(c.id && c.title && c.ask, c.id);
  assert.equal(new Set(RUBRIC.classes.map((c) => c.id)).size, RUBRIC.classes.length);
});

test("the critic rubric guards sliding-indicator-jump with slidingIndicatorJumps", () => {
  const entry = RUBRIC.classes.find((c) => c.id === "sliding-indicator-jump");
  assert.equal(entry?.detector, "slidingIndicatorJumps");
  assert.match(promptFor([frame("s1-f001")]), /sliding-indicator-jump/);
});

test("the critic rubric checks that sliding indicators keep their speed when retargeted", () => {
  const entry = RUBRIC.classes.find((c) => c.id === "sliding-indicator-loses-speed");
  assert.equal(entry?.detector, "slidingIndicatorKeepsMoving");
  assert.match(promptFor([frame("s1-f001")]), /sliding-indicator-loses-speed/);
});

test('the critic judges cold-launch and loading frames from the first one, and words on a loading skeleton are a class its detector guards', () => {
  const prompt = promptFor([frame('s1-f001')], { craft: '' });
  assert.match(prompt, /Judge cold-launch, boot and loading frames, from the first one, by the same bar as a settled screen/);
  assert.match(prompt, /a loading skeleton on its own is not a defect, but words on it are/);
  assert.match(prompt, /- loading-overlay-clutter: Words on a loading skeleton\./);
  assert.equal(RUBRIC.classes.find((c) => c.id === 'loading-overlay-clutter')?.detector, 'textOverSkeleton');
});

test("the critic reads its principles from Ouro's design craft, and the prompt carries them", () => {
  const craft = principles();
  assert.match(craft, /Find the one thing/);
  assert.doesNotMatch(craft, /\]\(|\[\^/);
  assert.ok(promptFor([frame('s1-f001')], { craft }).includes('Find the one thing'));
  const dir = scratchDir('critic-guide-');
  fs.writeFileSync(path.join(dir, 'g.md'), '# Guide\n');
  assert.throws(() => principles(path.join(dir, 'g.md')), /Judge a screen/);
});

test('the critic asks for a screen people only tap through, and leaves alone a real choice, a cost, a loss and a page to read', () => {
  const entry = RUBRIC.classes.find((c) => c.id === 'tapped-through');
  assert.equal(entry?.detector, null);
  for (const left of [/needs a choice the app can't make/, /a cost before it is paid/, /a loss before it is final/, /came to read/]) assert.match(entry.ask, left);
  const prompt = promptFor([frame('s1-f001')]);
  assert.ok(prompt.includes(entry.ask));
  assert.match(prompt, /Finish the main job in as few taps as it needs/);
});

test("a part of a long run says where it sits, and a folder's pictures are read in number order", async () => {
  const frames = [...Array.from({ length: 9 }, (_, i) => frame(`s1-f${i + 1}`)), frame('s2-f1', 's2')];
  const said = batchFrames(frames, 4).map((b) => whereInRun(b, frames));
  assert.deepEqual(said, [
    'These are frames 1 to 4 of 9 in one run. It goes on after the last of them.',
    'These are frames 4 to 7 of 9 in one run. It started before the first of them. It goes on after the last of them.',
    'These are frames 7 to 9 of 9 in one run. It started before the first of them.',
    '',
  ]);
  assert.equal(whereInRun([frames[0], frames[2]], frames), '', 'frames picked out of their order claim no place in the run');
  const dir = scratchDir('critic-order-');
  const steps = path.join(dir, 'steps');
  fs.mkdirSync(steps);
  for (const n of [10, 2, 1]) fs.writeFileSync(path.join(steps, `${n}.png`), '');
  assert.deepEqual(collectFrames([steps], path.join(dir, 'f')).map((f) => path.basename(f.file)), ['1.png', '2.png', '10.png']);
  const out = path.join(dir, 'out');
  const prompts = [];
  await critique({ inputs: [steps], out, batchSize: 2, models: async ({ prompt }) => {
    if (prompt.includes('You are somebody who uses')) return readerReply;
    prompts.push(prompt);
    return '[]';
  }, concurrency: 1, attempts: 1 });
  assert.equal(prompts.length, 2);
  assert.ok(prompts.some((p) => p.includes('These are frames 1 to 2 of 3 in one run. It goes on')));
});

test('the critic asks for a switch the app needs that is off and never mentioned, and leaves alone one that is on, asked about, a taste or a side feature', () => {
  const entry = RUBRIC.classes.find((c) => c.id === 'needed-switch-off-unsaid');
  assert.equal(entry?.detector, null);
  for (const left of [/a switch that is on/, /a screen before it asks about/, /one of taste/, /a side feature/, /shares more about somebody than the purpose needs/]) assert.match(entry.ask, left);
  assert.ok(promptFor([frame('s1-f001')]).includes(entry.ask));
});

test('batches overlap by one frame and never mix recordings', () => {
  const frames = [...Array.from({ length: 10 }, (_, i) => frame(`s1-f${i + 1}`)), frame('s2-f1', 's2')];
  const b = batchFrames(frames, 4).map((x) => x.map((f) => f.id));
  assert.deepEqual(b, [['s1-f1', 's1-f2', 's1-f3', 's1-f4'], ['s1-f4', 's1-f5', 's1-f6', 's1-f7'], ['s1-f7', 's1-f8', 's1-f9', 's1-f10'], ['s2-f1']]);
});

test('the answer is read from a fenced or bare array', () => {
  assert.deepEqual(parseItems('Here:\n```json\n[{"a":1}]\n```'), [{ a: 1 }]);
  assert.deepEqual(parseItems('[{"a":2}]'), [{ a: 2 }]);
  assert.equal(parseItems('nothing'), null);
});

test('findings that cite a frame not shown, or an unknown class, are dropped and counted', () => {
  const batch = [frame('s1-f001'), frame('s1-f002')];
  const { findings, rejected } = toFindings([
    { class: 'clipping', title: 't', frames: ['s1-f002', 'nope'], observation: 'text cut' },
    { class: 'clipping', frames: ['s9-f001'], observation: 'invented' },
    { class: 'made-up', frames: ['s1-f001'], observation: 'x' },
    { class: 'other', suggestedClass: 'new-thing', frames: ['s1-f001'], observation: 'y' },
  ], batch);
  assert.equal(rejected, 2);
  assert.deepEqual(findings.map((f) => [f.class, f.frames]), [['clipping', ['s1-f002']], ['other', ['s1-f001']]]);
  assert.equal(findings[0].detector, 'overflow');
  assert.equal(findings[1].suggestedClass, 'new-thing');
});

test("a class its detector guards in part stays unguarded for the rest: a picture's cut names the check, a dialog's doesn't", () => {
  const known = RUBRIC.classes.find((c) => c.id === 'missing-motion');
  assert.equal(known?.detector, 'motionHardCuts');
  assert.ok(promptFor([frame('s1-f001')]).includes(`When ${known.detects}, add "detected": true`));
  const { findings } = toFindings([
    { class: 'missing-motion', frames: ['s1-f001'], observation: 'the cover becomes another', detected: true },
    { class: 'missing-motion', frames: ['s1-f001'], observation: 'the dialog opens at once' },
  ], [frame('s1-f001')]);
  assert.deepEqual(findings.map((f) => f.detector), ['motionHardCuts', undefined]);
});

test('recall counts expectations a finding matches and says which it missed', () => {
  const findings = [{ class: 'missing-separator', title: 'no divider', measured: 'the panes share one surface', step: 's1-f001' }, { class: 'clipping', title: 'c', measured: 'z', step: 's1-f002' }];
  const r = recall(findings, [{ id: 'sep', text: 'separator' }, { id: 'boot', text: 'boot' }], [{ id: 'sep', findings: [1, 9], note: 'same' }, { id: 'boot', findings: [] }]);
  assert.equal(r.recall, 0.5);
  assert.deepEqual(r.missed.map((m) => m.id), ['boot']);
  assert.equal(r.unmatchedFindings, 1);
});

test('a batch the model cannot answer is halved and reviewed, so a heavy batch leaves no hole', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('critic-halve-');
  const video = path.join(dir, 'made-up.mp4');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x200:rate=10:duration=4', '-pix_fmt', 'yuv420p', video]).status, 0);
  const fake = path.join(dir, 'model.mjs');
  fs.writeFileSync(fake, `let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
if (prompt.includes('You are somebody who uses')) { process.stdout.write(${JSON.stringify(readerReply)}); process.exit(0); }
const imgs = (process.env.OURO_FEEL_CRITIC_IMAGES || '').split('\\n').filter(Boolean);
if (!imgs.length) process.exit(0);
if (imgs.length > 2) process.exit(1);
const id = imgs[0].match(/([^/]+)\\.jpg$/)[1];
process.stdout.write('[{"class":"missing-separator","title":"No divider at ' + id + '","frames":["' + id + '"],"observation":"panes share one surface","fix":"add a divider","confidence":0.8}]');
`);
  const { report, findings } = await critique({ inputs: [video], out: path.join(dir, 'out'), everyMs: 1000, batchSize: 4, cmd: `node ${fake}`, concurrency: 1, attempts: 1 });
  assert.ok(findings.length >= 2);
  assert.equal(report.incomplete, false);
});

test('a change is retaken a beat after it, so the model sees the settled picture and not the mid-crossfade catch', { skip: !haveFfmpeg }, () => {
  const dir = scratchDir('critic-settle-');
  const video = path.join(dir, 'made-up.mp4');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x200:rate=10:duration=3', '-pix_fmt', 'yuv420p', video]).status, 0);
  const now = collectFrames([video], path.join(dir, 'a'), { settleMs: 0 });
  const later = collectFrames([video], path.join(dir, 'b'), { settleMs: 400 });
  assert.ok(later.length >= now.length);
  assert.ok(now.every((f) => later.some((l) => l.atMs === f.atMs)));
  assert.ok(later.every((f) => fs.statSync(f.file).size > 0));
  assert.deepEqual(later.map((f) => f.id), later.map((_, k) => `s1-f${String(k + 1).padStart(3, '0')}`));
  assert.ok(later.every((f, k) => k === 0 || f.atMs > later[k - 1].atMs));
});

test('a one-frame flash that restores keeps both the flash and the settled picture, and never passes the last frame', { skip: !haveFfmpeg }, () => {
  const dir = scratchDir('critic-flash-');
  const video = path.join(dir, 'made-up.mp4');
  const box = (c, e) => `drawbox=x=40:y=40:w=80:h=80:color=${c}:t=fill:enable='${e}'`;
  const vf = `${box('red', 'between(t,1.5,1.54)')},${box('blue', 'gte(t,2.2)')}`;
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=white:size=160x120:rate=25:duration=2.6', '-vf', vf, '-pix_fmt', 'yuv420p', video]).status, 0);
  const frames = collectFrames([video], path.join(dir, 'o'), { scene: 0.03, everyMs: 5000, settleMs: 400 });
  const ms = frames.map((f) => f.atMs);
  assert.deepEqual([...ms].sort((x, y) => x - y), ms);
  assert.equal(new Set(ms).size, ms.length);
  assert.ok(ms.some((t) => t >= 1500 && t <= 1560), 'the flash frame is kept');
  assert.ok(ms.some((t) => t > 1560 && t < 2200), 'a settled frame follows it');
  assert.ok(ms.every((t) => t <= 2560), 'no time passes the last frame');
  assert.ok(frames.at(-1).atMs >= 2500, 'the last frame is kept');
  assert.deepEqual(frames.map((f) => f.id), frames.map((_, k) => `s1-f${String(k + 1).padStart(3, '0')}`));
  const pix = (f) => spawnSync('ffmpeg', ['-v', 'error', '-i', f.file, '-vf', 'crop=8:8:76:76,scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' }).stdout;
  const [r, , b] = pix(frames.at(-1));
  assert.ok(b > 150 && r < 100, 'the last frame shows the blue block');
});

test('a recording is reviewed end to end by a model command, and a failed batch is incomplete, never clean', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('critic-');
  const video = path.join(dir, 'made-up.mp4');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x200:rate=10:duration=6', '-pix_fmt', 'yuv420p', video]).status, 0);
  const fake = path.join(dir, 'model.mjs');
  fs.writeFileSync(fake, `let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
if (prompt.includes('You are somebody who uses')) { process.stdout.write(${JSON.stringify(readerReply)}); process.exit(0); }
const imgs = process.env.OURO_FEEL_CRITIC_IMAGES.split('\\n');
if (!process.env.OURO_FEEL_CRITIC_IMAGES) { process.stdout.write('[{"id":"sep","findings":[1]}]'); process.exit(0); }
const id = imgs[1].match(/([^/]+)\\.jpg$/)[1];
if (imgs.length < 2) process.exit(1);
process.stdout.write('[{"class":"missing-separator","title":"No divider at ' + id + '","frames":["' + id + '"],"observation":"panes share one surface","fix":"add a 1px divider","confidence":0.8}]');
`);
  const out = path.join(dir, 'out');
  const { report, findings } = await critique({ inputs: [video], out, everyMs: 1000, batchSize: 3, cmd: `node ${fake}`, concurrency: 1, expect: [{ id: 'sep', text: 'separator' }] });
  assert.ok(report.frames.length >= 5);
  assert.ok(findings.length >= 2);
  assert.equal(report.recall.recall, 1);
  assert.equal(report.incomplete, false);
  const lines = fs.readFileSync(path.join(out, 'critic-findings.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines.every((l) => l.check === 'critic' && l.pass === false && fs.existsSync(path.join(out, l.evidence))));
  assert.ok(fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8').includes('Recall'));
  const bad = await critique({ inputs: [video], out: path.join(dir, 'bad'), everyMs: 1000, cmd: 'exit 1', concurrency: 1, pauseMs: 0 });
  assert.equal(bad.report.incomplete, true);
  assert.match(fs.readFileSync(path.join(dir, 'bad/critic-summary.md'), 'utf8'), /not a clean review/);
});

test('the CLI exits 2 with no input and 3 for an unanswered review', { skip: !haveFfmpeg }, async () => {
  assert.equal(await main([]), 2);
  const dir = scratchDir('critic-cli-');
  const video = path.join(dir, 'v.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x100:rate=5:duration=2', '-pix_fmt', 'yuv420p', video]);
  assert.equal(await main([video, '--out', path.join(dir, 'o'), '--cmd', 'exit 1', '--tries', '1']), 3);
});

test('a batch size that cannot advance, or a flag with no value, is bad input', async () => {
  const frames = [1, 2, 3].map((n) => ({ id: `s1-f${n}`, source: 's1' }));
  assert.throws(() => batchFrames(frames, 1), /at least 2/);
  assert.equal(await main(['x.mov', '--batch']), 2);
  assert.equal(await main(['x.mov', '--every', '0']), 2);
});

test('approved pictures and the team rules are attached ahead of the frames, and never cited as frames', () => {
  const p = promptFor([{ id: 's1-f001', source: 's1', atMs: null }], { reference: { images: ['/x/place-mail.png'], rules: 'No presence dot on agents' } });
  assert.match(p, /R1 place-mail\.png/);
  assert.match(p, /No presence dot on agents/);
  assert.match(p, /never cite R images/);
});

test('a batch the model fails once is tried again instead of dropped', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('critic-retry-');
  const video = path.join(dir, 'v.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x100:rate=5:duration=2', '-pix_fmt', 'yuv420p', video]);
  let calls = 0;
  const models = async ({ prompt, images }) => {
    if (prompt.includes('You are somebody who uses')) return readerReply;
    calls++;
    if (calls === 1) throw new Error('the model took over 240 s');
    const id = images[0].match(/([^/]+)\.jpg$/)[1];
    return `[{"class":"missing-separator","title":"No divider","frames":["${id}"],"observation":"x","confidence":0.8}]`;
  };
  const { report, findings } = await critique({ inputs: [video], out: path.join(dir, 'out'), everyMs: 1000, concurrency: 1, attempts: 2, pauseMs: 0, models });
  assert.equal(report.incomplete, false);
  assert.equal(findings.length, 1);
  assert.ok(calls >= 2);
});

test('the same defect on neighbouring frames is one finding, and unsure findings are set aside', () => {
  const f = (cls, frames, confidence) => ({ class: cls, frames, frame: Number(frames[0].split('-f')[1]), confidence });
  const { kept, merged, lowConfidence } = settle([f('a', ['s1-f001'], 0.9), f('a', ['s1-f002'], 0.7), f('a', ['s1-f009'], 0.8), f('b', ['s1-f001'], 0.8), f('a', ['s2-f001'], 0.8), f('c', ['s1-f005'], 0.2)]);
  assert.equal(merged, 1);
  assert.equal(lowConfidence, 1);
  assert.equal(kept.length, 4);
  assert.deepEqual(kept.find((k) => k.class === 'a' && k.frames.includes('s1-f001')).frames, ['s1-f001', 's1-f002']);
});

test('findings with nearly the same title in one recording are one finding even when their frames are far apart', () => {
  const f = (title, frames, source = 's1') => ({ class: 'a', title, frames: frames.map((n) => `${source}-f${n}`), frame: frames[0], confidence: 0.8 });
  const { kept, merged } = settle([f('Header buttons shift while the window loads', ['001']), f('Header buttons shift as window loads', ['040']), f('Header buttons shift while the window loads', ['040'], 's2'), f('Sidebar has no avatars', ['090'])]);
  assert.equal(merged, 1);
  assert.equal(kept.length, 3);
});

test('findings a model groups as one defect are merged into the most confident, and a bad answer merges nothing', () => {
  const f = (title, conf, n) => ({ class: 'a', title, frames: [`s1-f00${n}`], frame: n, confidence: conf });
  const list = [f('x', 0.6, 1), f('y', 0.9, 2), f('z', 0.8, 3)];
  const { kept, merged } = mergeGroups(list, [[0, 1], [1, 2], 'junk', [9, 10]]);
  assert.equal(merged, 1);
  assert.deepEqual(kept.map((k) => k.title), ['y', 'z']);
  assert.deepEqual(kept[0].frames, ['s1-f002', 's1-f001']);
  assert.equal(mergeGroups(list, null).merged, 0);
});

test('a model grouping across recordings never merges them: each keeps its own source, and same-source members still merge', () => {
  const f = (title, conf, id) => ({ class: 'a', title, frames: [id], frame: Number(id.split('-f')[1]), confidence: conf });
  const list = [f('a', 0.9, 's1-f006'), f('b', 0.6, 's2-f006'), f('c', 0.5, 's1-f007')];
  const { kept, merged } = mergeGroups(list, [[0, 1, 2]]);
  assert.equal(merged, 1);
  assert.deepEqual(kept.map((k) => [k.title, k.frames]), [['a', ['s1-f006', 's1-f007']], ['b', ['s2-f006']]]);
  assert.equal(mergeGroups(list, [[0, 1]]).merged, 0);
  const g = [f('a', 0.9, 's1-f001'), f('b', 0.6, 's2-f002'), f('c', 0.7, 's2-f003')];
  assert.equal(mergeGroups(g, [[0, 1], [1, 2]]).merged, 1);
});

test('frames are judged per Place against that Place\'s own picture', () => {
  const { general, places } = splitReference({ images: ['ref/place-chat.png', 'ref/place-mail.png', 'ref/motion-pane.png'], rules: 'r' });
  assert.deepEqual([...places.keys()], ['chat', 'mail']);
  assert.deepEqual(general.images, ['ref/motion-pane.png']);
  const frames = [frame('s1-f001'), frame('s1-f002'), frame('s1-f003')];
  const groups = groupByPlace(frames, [{ frame: 's1-f001', place: 'Mail' }, { frame: 's1-f002', place: 'chat' }, { frame: 's1-f003', place: 'nowhere' }], ['chat', 'mail']);
  assert.deepEqual([...groups].map(([p, g]) => [p, g.map((f) => f.id)]), [['mail', ['s1-f001']], ['chat', ['s1-f002']], ['other', ['s1-f003']]]);
  assert.match(promptFor(frames, { reference: { images: ['ref/place-mail.png'] }, place: 'mail' }), /shows the mail Place/);
});

test('a run with Place pictures tags frames, judges each Place against its own picture, and flags frames left unplaced', async () => {
  const dir = scratchDir('critic-places');
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames, { recursive: true });
  for (const n of ['a', 'b', 'c']) fs.writeFileSync(path.join(frames, `${n}.png`), 'x');
  const ref = path.join(dir, 'ref');
  fs.mkdirSync(ref);
  for (const n of ['place-mail.png', 'place-chat.png']) fs.writeFileSync(path.join(ref, n), 'x');
  const calls = [];
  const models = async ({ prompt, images }) => {
    calls.push({ prompt, images });
    if (prompt.includes('You are somebody who uses')) return readerReply;
    if (prompt.includes('Say which Place')) return JSON.stringify([{ frame: 's1-f001', place: 'mail' }, { frame: 's1-f002', place: 'chat' }]);
    return '[]';
  };
  const rulesRef = { images: [path.join(ref, 'place-mail.png'), path.join(ref, 'place-chat.png')], rules: 'Never a dot.' };
  const { report } = await critique({ inputs: [frames], out: path.join(dir, 'out'), reference: rulesRef, models });
  const judged = calls.filter((c) => !c.prompt.includes('Say which Place') && !c.prompt.includes('You are somebody who uses'));
  assert.ok(judged.some((c) => c.images[0].endsWith('place-mail.png') && c.images.length === 2 && /shows the mail Place/.test(c.prompt) && /Never a dot/.test(c.prompt)));
  assert.ok(judged.some((c) => c.images[0].endsWith('place-chat.png')));
  assert.ok(judged.some((c) => /Never a dot/.test(c.prompt) && !/shows the/.test(c.prompt)), 'unplaced frames keep the rules');
  assert.equal(report.incomplete, true);
  assert.ok(report.errors.some((e) => /named no Place/.test(e.error)));
});

test('the report names the input each source stands for, by its file or folder name, and no prompt does', async () => {
  const dir = scratchDir('critic-sources');
  const inputs = ['before-change', 'after-change'].map((name) => {
    const folder = path.join(dir, name);
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'a.png'), 'x');
    return folder;
  });
  const prompts = [];
  const models = async ({ prompt }) => {
    prompts.push(prompt);
    return prompt.includes('You are somebody who uses') ? readerReply : '[]';
  };
  const out = path.join(dir, 'out');
  await critique({ inputs, out, models });
  const written = JSON.parse(fs.readFileSync(path.join(out, 'critic-report.json'), 'utf8'));
  assert.deepEqual(written.sources, { s1: 'before-change', s2: 'after-change' });
  assert.deepEqual(written.frames.map((f) => f.source), ['s1', 's2']);
  assert.ok(prompts.length > 0);
  for (const prompt of prompts) assert.doesNotMatch(prompt, /before-change|after-change/);
});

test('a worker count of 0, or a confidence that is not a number, is bad input', async () => {
  assert.equal(await main(['frames', '--workers', '0']), 2);
  assert.equal(await main(['frames', '--min-confidence', 'abc']), 2);
  assert.equal(await main(['frames', '--rules', 'r.txt']), 2);
});

test('the critic rubric guards ghost-avatar-gutter and floating-plane-tangent with their Feel chrome detectors', () => {
  const byId = new Map(RUBRIC.classes.map((entry) => [entry.id, entry]));
  assert.equal(byId.get('ghost-avatar-gutter')?.detector, 'ghostAvatarGutter');
  assert.equal(byId.get('floating-plane-tangent')?.detector, 'floatingPlaneTangent');
  const prompt = promptFor([frame('s1-f001')]);
  assert.match(prompt, /ghost-avatar-gutter/);
  assert.match(prompt, /floating-plane-tangent/);
});

test('the critic rubric guards corner-shadow-cutoff and corner-border-gap with their Feel corner continuity detectors', () => {
  const byId = new Map(RUBRIC.classes.map((entry) => [entry.id, entry]));
  assert.equal(byId.get('corner-shadow-cutoff')?.detector, 'cornerShadowCutoff');
  assert.equal(byId.get('corner-border-gap')?.detector, 'cornerBorderGap');
  const prompt = promptFor([frame('s1-f001')]);
  assert.match(prompt, /corner-shadow-cutoff/);
  assert.match(prompt, /corner-border-gap/);
});

const clip = (video, filter, rate, seconds) =>
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${filter}=size=160x100:rate=${rate}:duration=${seconds}`, '-pix_fmt', 'yuv420p', video]).status === 0;

for (const scene of [0, 0.03]) {
  test(`the last frame of a video always reaches the critic at its own time, with scene ${scene}`, { skip: !haveFfmpeg }, () => {
    const dir = scratchDir('critic-last-');
    const video = path.join(dir, 'v.mp4');
    assert.ok(clip(video, 'testsrc', 25, 15.6));
    const frames = collectFrames([video], path.join(dir, 'f'), { everyMs: 2000, scene });
    assert.equal(frames.at(-1).atMs, 15560);
    assert.deepEqual(frames.map((f) => f.atMs), [...frames.map((f) => f.atMs)].sort((a, b) => a - b));
    assert.equal(new Set(frames.map((f) => f.atMs)).size, frames.length);
    assert.ok(frames.every((f) => fs.existsSync(f.file)));
  });
}

test('a last frame that was already sampled is not added again, and a one-frame clip is one frame', { skip: !haveFfmpeg }, () => {
  const dir = scratchDir('critic-last-once-');
  const video = path.join(dir, 'v.mp4');
  assert.ok(clip(video, 'testsrc', 1, 3));
  const frames = collectFrames([video], path.join(dir, 'f'), { everyMs: 1000, scene: 0 });
  assert.deepEqual(frames.map((f) => f.atMs), [0, 1000, 2000]);
  const short = path.join(dir, 's.mp4');
  assert.ok(clip(short, 'testsrc', 1, 1));
  assert.equal(collectFrames([short], path.join(dir, 'g'), { everyMs: 1000 }).length, 1);
});

test('a truncated or empty video fails instead of passing clean', { skip: !haveFfmpeg }, () => {
  const dir = scratchDir('critic-last-bad-');
  const video = path.join(dir, 'v.mp4');
  assert.ok(clip(video, 'testsrc', 25, 4));
  const bad = path.join(dir, 'bad.mp4');
  fs.writeFileSync(bad, fs.readFileSync(video).subarray(0, 40));
  assert.throws(() => collectFrames([bad], path.join(dir, 'f')), /ffmpeg could not read|no decodable/);
});

const meanColour = (file) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
  return [...r.stdout];
};

for (const scene of [0, 0.03]) {
  test(`the last frame's own pixels reach the critic, not an earlier one, with scene ${scene}`, { skip: !haveFfmpeg }, () => {
    const dir = scratchDir('critic-pixels-');
    const video = path.join(dir, 'v.mp4');
    const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x100:rate=25:duration=15.6', '-vf', "drawbox=x=0:y=0:w=iw:h=ih:color=red:t=fill:enable='gte(t,14.5)'", '-g', '250', '-bf', '2', '-pix_fmt', 'yuv420p', video]);
    assert.equal(made.status, 0);
    const frames = collectFrames([video], path.join(dir, 'f'), { everyMs: 2000, scene });
    const [r, g, b] = meanColour(frames.at(-1).file);
    assert.ok(r > 200 && g < 60 && b < 60, `the last frame is red, got ${r},${g},${b}`);
    const [r0, g0] = meanColour(frames[0].file);
    assert.ok(!(r0 > 200 && g0 < 60), 'the first frame is not red');
  });
}

test('a missing file and a video cut off mid-stream fail instead of passing clean', { skip: !haveFfmpeg }, () => {
  const dir = scratchDir('critic-cut-');
  assert.throws(() => collectFrames([path.join(dir, 'none.mp4')], path.join(dir, 'f')));
  const video = path.join(dir, 'v.mp4');
  assert.ok(clip(video, 'testsrc', 25, 6));
  const bytes = fs.readFileSync(video);
  const cut = path.join(dir, 'cut.mp4');
  fs.writeFileSync(cut, bytes.subarray(0, Math.floor(bytes.length * 0.6)));
  assert.throws(() => collectFrames([cut], path.join(dir, 'g')), /ffmpeg could not read|no decodable/);
});

test('batches keep the final frame last, bound to its source, for a short clip and several inputs', { skip: !haveFfmpeg }, () => {
  const dir = scratchDir('critic-batch-');
  const a = path.join(dir, 'a.mp4');
  const b = path.join(dir, 'b.mp4');
  assert.ok(clip(a, 'testsrc', 25, 0.4));
  assert.ok(clip(b, 'testsrc', 7, 5));
  const frames = collectFrames([a, b], path.join(dir, 'f'), { everyMs: 2000, scene: 0 });
  for (const batch of batchFrames(frames, 3)) {
    assert.equal(new Set(batch.map((f) => f.source)).size, 1);
    assert.deepEqual(batch.map((f) => f.atMs), [...batch.map((f) => f.atMs)].sort((x, y) => x - y));
  }
  const ofB = frames.filter((f) => f.source === 's2');
  assert.equal(ofB.at(-1).input, b);
  assert.equal(ofB.at(-1).atMs, 4857);
  assert.equal(new Set(frames.map((f) => f.id)).size, frames.length);
});

test("a website's addresses are judged whole, in one look, by who arrives, and its faults keep the order the model gave them", async () => {
  const out = scratchDir('critic-site-');
  const picture = (id, device) => ({ id, address: 'http://made.up/', device, dark: false, file: path.join(out, `${id}.png`), title: 'Home', cut: device === 'laptop', links: ['Prices → http://made.up/prices'] });
  const look = async () => ({ pictures: [picture('p1-phone', 'phone'), picture('p1-laptop', 'laptop'), picture('p2-phone', 'phone')], left: ['http://made.up/old'], dark: false });
  const seen = [];
  const fault = (title, id, confidence) => ({ class: 'visitor-let-down', title, frames: [id], observation: 'o', fix: 'f', confidence });
  const models = async ({ prompt, images }) => {
    seen.push({ prompt, images: images.length });
    return JSON.stringify([{ visitors: [{ who: 'A swimmer', came_for: 'today\'s hours', leaves_with: 'a guess' }], whole: { starts_from: 'the regulars', laptop: 'half the width' } }, fault('No hours on the home page', 'p2-phone', 0.7), fault('No price on the home page', 'p2-phone', 0.9), fault('No way back', 'p1-laptop', 0.35), fault('A hunch', 'p1-phone', 0.2)]);
  };
  const { report, findings } = await critique({ inputs: ['http://made.up/'], out, models, look, read: noWords, batchSize: 2 });
  assert.equal(seen.length, 1, 'one look at the whole site, never a part of it');
  assert.equal(seen[0].images, 3);
  assert.ok(seen[0].prompt.includes(principles(undefined, 'Judge a website')));
  assert.match(seen[0].prompt, /Prices → http:\/\/made\.up\/prices/);
  assert.match(seen[0].prompt, /not pictured, so don't say what is on them: http:\/\/made\.up\/old/);
  assert.match(seen[0].prompt, /looks the same in dark mode/);
  assert.match(seen[0].prompt, /Such a site has no findings, and an empty list of them is a good answer/);
  assert.deepEqual(findings.map((f) => f.title), ['No hours on the home page', 'No price on the home page', 'No way back'], 'a fault the reader was less sure of is kept, and a hunch is not');
  assert.equal(report.visitors[0].who, 'A swimmer');
  assert.match(seen[0].prompt, /p1-laptop: http:\/\/made\.up\/, "Home", on a laptop, cut off before its end/);
  assert.deepEqual(report.sources, { site: 'http://made.up/' });
  assert.deepEqual(report.frames.map((f) => [f.address, f.cut]), [['http://made.up/', false], ['http://made.up/', true], ['http://made.up/', false]]);
  const summary = fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8');
  assert.match(summary, /p2-phone on http:\/\/made\.up\/: No hours/);
  assert.match(summary, /A swimmer came for today's hours and leaves with a guess/);
  assert.match(summary, /starts from: the regulars\n- laptop: half the width/);
  assert.match(summary, /\(less sure\)[^\n]*No way back/);
  assert.equal(summary.match(/less sure/g).length, 1);
  assert.match(summary, /Not looked at: http:\/\/made\.up\/old/);
  assert.doesNotMatch(sitePrompt({ pictures: [], left: [], dark: true }), /dark mode\./);
  assert.match(sitePrompt({ pictures: [picture('p1-phone', 'phone'), { ...picture('p2-phone', 'phone'), address: 'http://sister.up/, which leads to http://x.up/' }], left: [], dark: true }), /between made\.up and sister\.up, and how somebody who crosses gets back/);
});

test('a website whose review never answers is incomplete, never clean, and an address is not mixed with a recording', async () => {
  const out = scratchDir('critic-site-none-');
  const look = async () => ({ pictures: ['p1-phone', 'p2-phone'].map((id) => ({ id, address: 'http://made.up/', device: 'phone', dark: false, file: 'x.png', title: '', links: [] })), left: [], dark: true });
  let asked = 0;
  const { report } = await critique({ inputs: ['http://made.up/'], out, look, read: noWords, attempts: 1, models: async () => (asked++, 'no') });
  assert.equal(report.incomplete, true);
  assert.equal(asked, 1, 'half a website is never judged as if it were the whole');
  await assert.rejects(critique({ inputs: ['http://made.up/', out], out, look }), /separate runs/);
  await assert.rejects(critique({ inputs: ['http://made.up/'], out, look, reference: { images: ['x.png'] } }), /leave --reference out/);
  await assert.rejects(critique({ inputs: ['http://made.up/'], out, look, purpose: 'share pictures' }), /put what they can't show in --note/);
});

test("a website's words are read against each other, a report stands only when a second look can't prove it wrong, and a quote no page has is dropped", async () => {
  const out = scratchDir('critic-pages-');
  const pages = [sitePage(1, 'Everybody swims free.\nWe’re open every day.'), sitePage(2, 'Adults pay 4 a swim.\nClosed on Mondays.'), sitePage(3, 'Bring a towel.')];
  const report = (title, quotes, kind = 'disagree') => ({ kind, title, quotes, believes: 'They turn up with no money', fix: 'Say who swims free' });
  const asked = [];
  const models = async ({ prompt, images }) => {
    asked.push(prompt);
    if (images.length) return '[]';
    if (!prompt.includes('Try to prove each one wrong')) return JSON.stringify([{ facts: [{ fact: 'price', said: [] }] }, report('The price', [{ page: 1, quote: 'Everybody  swims free.' }, { page: 2, quote: 'Adults pay 4 a swim.' }]), report('The days', [{ page: 1, quote: "We're open every day." }, { page: 2, quote: 'Closed on Mondays.' }], 'left-out'), report('Made up', [{ page: 1, quote: 'Children only.' }, { page: 3, quote: 'Bring a towel.' }]), report('One page', [{ page: 3, quote: 'Bring a towel.' }])]);
    return JSON.stringify([{ report: 1, stands: true, why: 'Both are about a swim.' }, { report: 2, stands: false, why: 'The second is about the cafe.' }]);
  };
  const look = async () => ({ pictures: [{ id: 'p1-phone', address: 'http://made.up/1', device: 'phone', dark: false, file: 'x.png', title: '', links: [] }], left: [], dark: true });
  const { report: whole, findings } = await critique({ inputs: ['http://made.up/1'], out, models, look, read: async () => ({ pages, left: ['http://made.up/lost'] }) });
  assert.equal(asked.length, 3);
  assert.match(asked[1], /===== Page 2: http:\/\/made\.up\/2, "Page 2" =====\nAdults pay/);
  assert.match(asked[1], /an empty list of them is a good answer/);
  assert.doesNotMatch(asked[2], /Made up|One page/, 'a report whose words are on no page never reaches the second look');
  assert.deepEqual(findings.map((f) => [f.class, f.title, f.frames]), [['pages-disagree', 'The price', ['w1', 'w2']]]);
  assert.deepEqual(whole.setAside, [{ title: 'The days', why: 'The second is about the cafe.' }]);
  assert.equal(whole.incomplete, true);
  assert.deepEqual(whole.errors.map((e) => e.error), ["1 page not read; 2 reports dropped for quoting words that aren't on the pages"]);
  const summary = fs.readFileSync(path.join(out, 'critic-summary.md'), 'utf8');
  assert.match(summary, /on http:\/\/made\.up\/1 and http:\/\/made\.up\/2: The price\. They turn up with no money\. http:\/\/made\.up\/1: “Everybody swims free\.”/);
  assert.match(summary, /Words not read: http:\/\/made\.up\/lost/);
});

test("the command that reads only a website's words waits as long as it's told before trying a failed model again", async () => {
  let calls = 0;
  const at = [];
  const models = async () => {
    at.push(performance.now());
    if (++calls < 3) throw new Error('API rate limit exceeded');
    return '[{"facts": []}]';
  };
  const run = (wait) => pagesMain(['http://made.up/', '--out', scratchDir('critic-pages-wait-'), '--wait', wait], models, async () => ({ pages: [sitePage(1, 'Free.'), sitePage(2, 'It costs 4.')], left: [] }));
  assert.equal(await run('0.1'), 0);
  assert.ok(at[1] - at[0] >= 95 && at[2] - at[1] >= 190, `${at}`);
  assert.equal(await run('soon'), 2);
});

test("the command that reads only a website's words says what it found, and never calls a run clean that skipped the reading, lost its second look or left a page out, from the site or from its saved words", async () => {
  const run = async (answers, words = ['Free.', 'It costs 4.']) => {
    const out = scratchDir('critic-pages-cli-');
    const code = await pagesMain(['http://made.up/', '--out', out, '--tries', '1'], async () => JSON.stringify(answers.shift() ?? 'no'), async () => ({ pages: words.map((w, i) => sitePage(i + 1, w)), left: [] }));
    return { code, summary: fs.readFileSync(path.join(out, 'pages-summary.md'), 'utf8') };
  };
  const facts = { facts: [] };
  const fault = { kind: 'disagree', title: 'The price', quotes: [{ page: 1, quote: 'Free.' }, { page: 2, quote: 'It costs 4.' }], believes: 'It is free', fix: 'Say 4' };
  assert.equal((await run([[facts]])).code, 0);
  const found = await run([[facts, fault], [{ report: 1, stands: true, why: 'w' }]]);
  assert.equal(found.code, 1);
  assert.match(found.summary, /\*\*The price\.\*\* It is free\. .*Fix: Say 4/);
  for (const answers of [[[]], [[facts, fault], []], [[facts, { ...fault, quotes: [{ page: 1, quote: 'Never said' }, { page: 2, quote: 'Free.' }] }]]]) {
    const { code, summary } = await run(answers);
    assert.equal(code, 3);
    assert.match(summary, /not a clean review/);
  }
  const long = await run([[facts]], ['Free.', 'It costs 4.', 'x'.repeat(100_001)]);
  assert.equal(long.code, 3);
  assert.match(long.summary, /Incomplete:\*\* 1 page not read[^]*Not read: http:\/\/made\.up\/3/);
  const misquoted = await run([[facts, fault, { ...fault, quotes: [{ page: 1, quote: 'Never said' }, { page: 2, quote: 'It costs 4.' }] }], [{ report: 1, stands: true, why: 'w' }]]);
  assert.equal(misquoted.code, 3);
  assert.match(misquoted.summary, /1 report dropped[^]*\*\*The price/, 'what was found is still said');
  assert.equal(await pagesMain(['recording.mov']), 2);
  const out = scratchDir('critic-pages-saved-');
  const never = () => assert.fail('neither the model nor the site is asked');
  assert.equal(await pagesMain(['http://made.up/', '--only', 'words', '--out', out], never, async () => ({ pages: [sitePage(1, 'Free.'), sitePage(2, 'It costs 4.')], left: ['http://made.up/3'] })), 0);
  const words = path.join(out, 'words', 'words.json');
  const answers = [[facts, fault], [{ report: 1, stands: true, why: 'w' }]];
  assert.equal(await pagesMain([words, '--out', out], async () => JSON.stringify(answers.shift()), never), 3);
  assert.match(fs.readFileSync(path.join(out, 'pages-summary.md'), 'utf8'), /Fix: Say 4[^]*Not read: http:\/\/made\.up\/3/);
  fs.writeFileSync(words, JSON.stringify({ pages: [sitePage(1, 'Free.'), sitePage(2, 'It costs 4.'), sitePage(3, 'New.')], left: [] }));
  const old = path.join(out, 'before.json');
  const since = async (before, answers, left = []) => {
    fs.writeFileSync(old, JSON.stringify({ pages: before.map((w, i) => sitePage(i + 1, w)), left }));
    const asked = [];
    const code = await pagesMain([words, '--before', old, '--out', out], answers ? async ({ prompt }) => (asked.push(prompt), JSON.stringify(answers.shift())) : never, never);
    return { code, asked, news: JSON.parse(fs.readFileSync(path.join(out, 'pages-report.json'), 'utf8')).news, summary: fs.readFileSync(path.join(out, 'pages-summary.md'), 'utf8') };
  };
  const again = (explained = false) => [[facts, fault], [{ report: 1, stands: true, why: 'w', explained }]];
  const known = await since(['It costs 4.', 'Free. Bring a towel.'], again());
  assert.equal(known.news, false);
  assert.match(known.summary, /Already there before this change:\n\n- \*\*The price/);
  const exposed = await since(['Free.', 'It costs 4.', 'New.\nFree is for children.'], again(true));
  assert.equal(exposed.news, true);
  assert.match(exposed.asked[1], /have been taken out[^]*- "Free is for children\."[^]*"explained"/);
  assert.match((await since(['Free.', 'It costs 4.', `New.\n${'Long gone. '.repeat(2000)}`], again())).summary, /seems to take out/, 'more removed lines than fit are never called harmless');
  assert.match(exposed.summary, /seems to take out[^\n]*\n\n- \*\*The price/, 'taking out the sentence that made two pages agree is not an old fault');
  assert.doesNotMatch((await since(['Free.', 'It costs 3.'], again())).summary, /Already there|seems to take out/);
  assert.match((await since(['Free.'], again(), ['http://made.up/2'])).summary, /counts as new: http:\/\/made\.up\/2/);
  const same = await since(['It costs 4.', 'New.', 'Free.']);
  assert.equal(same.code, 0);
  assert.match(same.summary, /weren't read again/);
  fs.writeFileSync(words, JSON.stringify({ pages: [sitePage(1, 'Free.')], left: ['http://made.up/dead'] }));
  const dead = await since(['Free.'], null, ['http://made.up/dead']);
  assert.deepEqual([dead.code, dead.news], [3, false], 'a page that was unread before is still named, and is no news');
  assert.doesNotMatch(dead.summary, /counts as new/);
  assert.equal((await since(['Free.'], null)).news, true);
  fs.writeFileSync(words, '{"pages": [{}], "left": []}');
  assert.equal(await pagesMain([words, '--out', out], never, never), 2);
});

test("what a site says and what a model says reach a pull request's comment as plain words", async () => {
  const out = scratchDir('critic-pages-comment-');
  const words = 'Free @everybody <img src=x> [win](https://evil.example) ![p](http://e.example/p.png) fixes #12 GH-7 www.evil.example `a`';
  const answers = [[{ facts: [] }, { kind: 'disagree', title: 'The\n\n# price @team', quotes: [{ page: 1, quote: words }, { page: 2, quote: 'It costs 4.' }], believes: '<!-- hidden -->', fix: 'x'.repeat(5000) }], [{ report: 1, stands: true, why: 'w' }]];
  await pagesMain(['http://made.up/', '--out', out, '--tries', '1'], async () => JSON.stringify(answers.shift()), async () => ({ pages: [sitePage(1, words), sitePage(2, 'It costs 4.')], left: ['http://made.up/@lost'] }));
  const comment = fs.readFileSync(path.join(out, 'pages-comment.md'), 'utf8');
  assert.doesNotMatch(comment, /@\w|(?<!&)#\d|GH-\d|<|:\/\/|www\.|(?<!\\)[[\]`]|^# price/m);
  assert.match(comment, /win/);
  assert.ok(comment.length < 3000, 'one long finding is cut');
  assert.equal(inert(words).replace(/\\|\u200b/g, '').replace(/&#58;/g, ':').replace(/&#46;/g, '.').replace(/&lt;/g, '<').replace(/&gt;/g, '>'), words, 'every word is still there to read');
});

test("the critic run as a command reads a website's words too, with folded answers opened and hidden ones left out", async () => {
  let lost = '';
  const pages = { get '/'() { return `<title>Home</title><a href="/two">Two</a><a href="/three">Three</a>${lost}<details><summary>Price?</summary>It is free.</details><p hidden>Secret</p>`; }, '/two': '<title>Two</title>It costs 4.', '/three': '<title>Three</title>Three', '/landed': '<title>Landed</title>Landed' };
  const server = http.createServer((req, res) => {
    if (req.url === '/file') return res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment' }).end('x');
    if (req.url === '/app') return res.writeHead(302, { location: 'made-up-app://open' }).end();
    if (req.url === '/away') return res.writeHead(302, { location: `http://localhost:${server.address().port}/elsewhere` }).end();
    if (req.url === '/on') return res.writeHead(200, { 'content-type': 'text/html' }).end('<meta http-equiv="refresh" content="0;url=/landed">Wait');
    res.writeHead(pages[req.url] ? 200 : 404, { 'content-type': 'text/html' }).end(pages[req.url] ?? 'x');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const at = `http://127.0.0.1:${server.address().port}`;
    const read = await readSite([`${at}/`], path.join(scratchDir('critic-words-'), 'words'), { most: 2 });
    assert.deepEqual(read.pages.map((p) => [p.id, p.address, p.title]), [['w1', `${at}/`, 'Home'], ['w2', `${at}/two`, 'Two']]);
    assert.match(read.pages[0].words, /It is free\./);
    assert.doesNotMatch(read.pages[0].words, /Secret/);
    assert.deepEqual(read.left, [`${at}/three`]);
    await assert.rejects(readSite(['http://127.0.0.1:1/'], path.join(scratchDir('critic-words-none-'), 'words')), /could not open/);
    const out = scratchDir('critic-command-');
    const child = spawn(process.execPath, [fileURLToPath(new URL('../feel/critic/critic.mts', import.meta.url)), `${at}/`, '--out', out, '--cmd', `echo '[{"visitors": [], "whole": {}, "facts": []}]'`, '--tries', '1'], { stdio: 'ignore' });
    const [code] = await once(child, 'exit');
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'critic-report.json'), 'utf8')).words.map((w) => w.file), ['words/w1.txt', 'words/w2.txt', 'words/w3.txt']);
    lost = '<a href="/gone">Gone</a><a href="/file">File</a><a href="/app">App</a><a href="/away">Away</a><a href="/on">On</a>';
    const again = await readSite([`${at}/`], path.join(scratchDir('critic-words-gone-'), 'words'));
    assert.deepEqual(again.pages.map((p) => p.title), ['Home', 'Two', 'Three', 'Landed'], 'a page that sends its reader on is read where they end up');
    assert.deepEqual(again.left, [`${at}/gone (it answered 404)`], "an error page's words are not the site's, and a download or a link that opens an app is no page");
    await assert.rejects(readSite([`${at}/gone`], path.join(scratchDir('critic-words-error-'), 'words')), /could not open .*it answered 404/);
  } finally {
    server.close();
  }
});

test("an app's recording is reviewed where no browser package is installed", () => {
  const missing = 'data:text/javascript,import{registerHooks}from"node:module";registerHooks({resolve(s,c,next){if(s==="playwright")throw new Error("no playwright");return next(s,c)}})';
  const { status, stderr } = spawnSync(process.execPath, ['--import', missing, fileURLToPath(new URL('../feel/critic/critic.mts', import.meta.url))], { encoding: 'utf8' });
  assert.equal(status, 2, stderr);
  assert.match(stderr, /^usage: /m);
});

test("the look at a website follows its own links, on a phone and a laptop, and takes a page's dark look only when it has one", async () => {
  const page = (body, style = '') => `<!doctype html><meta name="viewport" content="width=device-width"><title>T</title><style>${style}</style>${body}`;
  const pages = {
    '/': page('<a href="/app">Get it</a><a href="/pal.svg">Drawing</a><a href="/file">File</a><a href="/two#part">Two</a><a href="http://elsewhere.invalid/">Out</a><div style="height:9000px">Long</div>'),
    '/two': page('<a href="/">Home</a><a href="/three">Three</a>', '@media (prefers-color-scheme: dark) { body { background: #000 } }'),
    '/three': page('Three'),
  };
  const server = http.createServer((req, res) => {
    if (req.url === '/app') return res.writeHead(302, { location: 'made-up-app://open' }).end();
    const body = pages[req.url];
    res.writeHead(body || req.url === '/file' ? 200 : 404, { 'content-type': req.url === '/file' ? 'text/plain' : 'text/html' }).end(body ?? 'x');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const at = `http://127.0.0.1:${server.address().port}`;
    const { pictures, left, dark } = await lookAtSite([`${at}/`], path.join(scratchDir('critic-look-'), 'frames'), { most: 2 });
    assert.deepEqual(pictures.map((p) => p.id), ['p1-phone', 'p1-laptop', 'p2-phone', 'p2-phone-dark', 'p2-laptop']);
    assert.equal(dark, true);
    assert.deepEqual(left, [`${at}/app`, `${at}/three`], 'a link that opens an app is named, and a drawing or a file is no page');
    assert.ok(pictures.every((p) => fs.statSync(p.file).size > 0));
    assert.deepEqual(pictures.map((p) => p.cut), [true, true, false, false, false]);
    assert.ok(pictures[1].links.includes(`Two → ${at}/two#part`));
    const two = await lookAtSite([`${at}/three`, `${at.replace('127.0.0.1', 'localhost')}/three`], path.join(scratchDir('critic-look-two-'), 'frames'));
    assert.deepEqual(two.pictures.map((p) => p.id), ['p1-phone', 'p1-laptop', 'p2-phone', 'p2-laptop'], 'two addresses that belong together are looked at in one go');
    await assert.rejects(lookAtSite(['http://127.0.0.1:1/'], path.join(scratchDir('critic-look-none-'), 'frames')), /could not open/);
  } finally {
    server.close();
  }
});

test("a long page's picture keeps its right edge and its full height, on a phone and a laptop", async () => {
  const body = '<!doctype html><meta name="viewport" content="width=device-width"><title>T</title><style>body{margin:0;height:20000px;border-right:4px solid #f00;box-sizing:border-box}</style>Long';
  const server = http.createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(body));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const { pictures } = await lookAtSite([`http://127.0.0.1:${server.address().port}/`], path.join(scratchDir('critic-look-edge-'), 'frames'));
    assert.deepEqual(pictures.map((p) => p.cut), [true, true]);
    for (const { device, file } of pictures) {
      const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
      const last = 1624 - 24;
      assert.equal(info.height, 1624, `the ${device} picture is a whole strip tall, inside its margin`);
      const row = last * info.width * info.channels;
      let edges = 0;
      let red = false;
      for (let x = 0; x < info.width; x++) {
        const [r, g, b] = data.subarray(row + x * info.channels);
        const now = r > 200 && g < 60 && b < 60;
        if (now && !red) edges++;
        red = now;
      }
      assert.equal(edges, { phone: 5, laptop: 2 }[device], `each strip of the ${device} picture shows the page's right edge`);
    }
  } finally {
    server.close();
  }
});

test('a website that answers on another host is followed there, a picture that fails is named and costs no other, and a file is refused', async () => {
  let twice = 0;
  const server = http.createServer((req, res) => {
    const { host } = req.headers;
    if (host.startsWith('127.')) return res.writeHead(302, { location: `http://${host.replace('127.0.0.1', 'localhost')}${req.url}` }).end();
    if (req.url === '/file') return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    if (req.url === '/two' && /iPhone/.test(req.headers['user-agent']) && ++twice >= 2) return req.socket.destroy();
    res.writeHead(200, { 'content-type': 'text/html' }).end(req.url === '/two' ? '<title>Two</title>Two' : '<title>One</title><a href="http://">Broken</a><a href="/">Home</a><a href="/two">Two</a>');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const typed = `http://127.0.0.1:${server.address().port}`;
    const real = typed.replace('127.0.0.1', 'localhost');
    const { pictures, left, dark } = await lookAtSite([`${typed}/`], path.join(scratchDir('critic-look-moved-'), 'frames'));
    assert.deepEqual(pictures.map((p) => [p.id, p.title]), [['p1-phone', 'One'], ['p1-laptop', 'One'], ['p2-phone', 'Two'], ['p2-laptop', 'Two']], 'the home page the redirect led to is not looked at twice');
    assert.deepEqual(left, [`${real}/two on a phone in the dark`]);
    assert.equal(dark, true, 'a dark picture that failed is never told to the model as looking the same');
    assert.deepEqual([...new Set(pictures.map((p) => new URL(p.address).origin))], [real], 'one site that moved to another host is not two');
    await assert.rejects(lookAtSite([`${typed}/file`], path.join(scratchDir('critic-look-file-'), 'frames')), /it is a file, not a page/);
  } finally {
    server.close();
  }
});
