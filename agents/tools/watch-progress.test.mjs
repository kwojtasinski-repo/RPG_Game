import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasBlockers, headerLines, parseHeader, progressPattern } from './plan-header.mjs';
import { exitCodes, findActivePlans, watchPlan } from './watch-progress.mjs';

const script = join(dirname(fileURLToPath(import.meta.url)), 'watch-progress.mjs');

const plan = (status, progress, blockers = 'none', now = 'reading the plan') =>
  `Status: ${status}\nProgress: ${progress}\nBlockers: ${blockers}\nNow: ${now}\n\n# Part\n\nStatus: not a header line\n`;

function scenario(t, steps) {
  const folder = mkdtempSync(join(tmpdir(), 'watch-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'plan.md');
  writeFileSync(path, steps[0]);
  let tick = 0;
  let clock = 1_000_000;
  const lines = [];
  // A fake sleep: each wait applies the next file content and moves a fake clock, so no test waits for real time.
  const sleep = async (ms) => {
    clock += ms;
    tick += 1;
    if (tick < steps.length) {
      writeFileSync(path, steps[tick]);
    }
  };
  return { path, lines, emit: (line) => lines.push(line), sleep, now: () => clock };
}

test('the header is the lines before the first blank line', () => {
  assert.deepEqual(headerLines('A\r\nB\r\n\r\nC'), ['A', 'B']);
  assert.equal(parseHeader(plan('IN_PROGRESS', '1/3 done: x')).Status, 'IN_PROGRESS');
});

test('the progress formats of the contract', () => {
  for (const good of ['0/21 done', '3/21 done: Domain rule', 'phase simulation, the worker is running']) {
    assert.match(good, progressPattern);
  }
  for (const bad of ['see the parts below', '17/17 original steps done', '0/0 (not detailed yet)', 'phase only']) {
    assert.doesNotMatch(bad, progressPattern);
  }
});

test('blockers: none in any spelling is empty', () => {
  for (const value of ['none', 'None.', 'none, superseded', '', '-']) {
    assert.equal(hasBlockers({ Blockers: value }), false, value);
  }
  assert.equal(hasBlockers({ Blockers: 'Step 22 is incomplete' }), true);
});

test('stream mode prints a line only when something changed, and ends on READY_FOR_VALIDATION', async (t) => {
  const run = scenario(t, [
    plan('IN_PROGRESS', '0/2 done'),
    plan('IN_PROGRESS', '0/2 done'),
    plan('IN_PROGRESS', '1/2 done: first', 'none', 'second step'),
    plan('IN_PROGRESS', '1/2 done: first', 'none', 'second step'),
    plan('READY_FOR_VALIDATION', '2/2 done: second'),
  ]);
  const code = await watchPlan({ ...run, intervalMs: 2000 });
  assert.equal(code, 0);
  assert.equal(run.lines.length, 3);
  assert.match(run.lines[0], /Progress=0\/2 done/);
  assert.match(run.lines[1], /Progress=1\/2 done: first .*Now=second step/);
  assert.match(run.lines[2], /Status=READY_FOR_VALIDATION/);
});

test('stream mode keeps running after a blocker', async (t) => {
  const run = scenario(t, [plan('IN_PROGRESS', '1/2 done'), plan('IN_PROGRESS', '1/2 done', 'Step 2 needs a decision'), plan('IN_PROGRESS', '1/2 done', 'Step 2 needs a decision')]);
  const code = await watchPlan({ ...run, intervalMs: 2000, timeoutMs: 6000 });
  assert.equal(code, 0);
  assert.match(run.lines[1], /Blockers=Step 2 needs a decision/);
});

test('blocking mode exits at the first change with the code of the reason', async (t) => {
  const cases = [
    [plan('IN_PROGRESS', '1/2 done: first'), exitCodes.change],
    [plan('IN_PROGRESS', '0/2 done', 'Step 1 needs a decision'), exitCodes.blockers],
    [plan('READY_FOR_VALIDATION', '2/2 done'), exitCodes.ready],
  ];
  for (const [after, expected] of cases) {
    const run = scenario(t, [plan('IN_PROGRESS', '0/2 done'), after]);
    assert.equal(await watchPlan({ ...run, wait: true, intervalMs: 2000 }), expected);
  }
});

test('blocking mode exits with the idle code after the idle time, and with the timeout code at the limit', async (t) => {
  const idle = scenario(t, [plan('IN_PROGRESS', '0/2 done')]);
  assert.equal(await watchPlan({ ...idle, wait: true, intervalMs: 60000, idleMs: 300000 }), exitCodes.idle);
  const limit = scenario(t, [plan('IN_PROGRESS', '0/2 done')]);
  assert.equal(await watchPlan({ ...limit, wait: true, intervalMs: 1000, timeoutMs: 5000 }), exitCodes.timeout);
});

test('stream mode reminds about silence and goes on', async (t) => {
  const run = scenario(t, [plan('IN_PROGRESS', '0/2 done')]);
  await watchPlan({ ...run, intervalMs: 60000, idleMs: 120000, timeoutMs: 360000 });
  assert.equal(run.lines.filter((line) => line.includes('no change for')).length, 2);
});

test('a late watcher exits immediately after handoff or final review', async (t) => {
  for (const status of ['READY_FOR_VALIDATION', 'PASS', 'CHANGES_REQUESTED']) {
    const run = scenario(t, [plan(status, '1/1 done')]);
    assert.equal(await watchPlan({ ...run, wait: true, sleep: assert.fail }), exitCodes.ready);
  }
});

test('a missing file is an error', async () => {
  const lines = [];
  const code = await watchPlan({ path: join(tmpdir(), 'no-such-plan.md'), emit: (line) => lines.push(line) });
  assert.equal(code, exitCodes.error);
  assert.match(lines[0], /cannot read/);
});

test('the command line: a real change ends the blocking mode with code 10', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-cli-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'plan.md');
  writeFileSync(path, plan('IN_PROGRESS', '0/2 done'));
  const child = spawn(process.execPath, [script, path, '--wait', '--interval-ms', '20', '--timeout-s', '30']);
  let output = '';
  const exited = new Promise((done) => child.on('close', done));
  await new Promise((started) => child.stdout.on('data', (chunk) => {
    output += chunk;
    started();
  }));
  writeFileSync(path, plan('IN_PROGRESS', '1/2 done: first'));
  assert.equal(await exited, exitCodes.change);
  assert.match(output, /Progress=1\/2 done: first/);
});

test('without a path the only IN_PROGRESS plan is found', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-plans-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, '01-a-implementation.md'), plan('PASS', '2/2 done'));
  writeFileSync(join(folder, '02-b-implementation.md'), plan('IN_PROGRESS', '1/2 done'));
  writeFileSync(join(folder, '02-b-validation.md'), plan('IN_PROGRESS', '1/2 done'));
  assert.deepEqual(findActivePlans(folder), [join(folder, '02-b-implementation.md')]);
});

test('the command line reports no plan and several plans', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-plans-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const none = spawnSync(process.execPath, [script, '--plans', folder], { encoding: 'utf8' });
  assert.equal(none.status, exitCodes.error);
  assert.match(none.stderr, /no plan has Status: IN_PROGRESS/);
  writeFileSync(join(folder, 'a-implementation.md'), plan('IN_PROGRESS', '0/1 done'));
  writeFileSync(join(folder, 'b-implementation.md'), plan('IN_PROGRESS', '0/1 done'));
  const several = spawnSync(process.execPath, [script, '--plans', folder], { encoding: 'utf8' });
  assert.equal(several.status, exitCodes.error);
  assert.match(several.stderr, /several plans are IN_PROGRESS/);
});

test('the command line rejects a bad option', () => {
  const result = spawnSync(process.execPath, [script, '--bogus'], { encoding: 'utf8' });
  assert.equal(result.status, exitCodes.error);
  assert.match(result.stderr, /unknown option/);
});

test('watchPlan_SubagentLine_ShouldBeEmittedAndNotEndAWait', async (t) => {
  const run = scenario(t, [plan('IN_PROGRESS', '1/3 done'), plan('IN_PROGRESS', '1/3 done'), plan('IN_PROGRESS', '2/3 done')]);
  const usage = [['subagent abc: context 100k']];
  const code = await watchPlan({ ...run, wait: true, usageLines: () => usage.shift() ?? [] });
  assert.equal(code, exitCodes.change);
  assert.deepEqual([run.lines[1], run.lines.length], ['subagent abc: context 100k', 3]);
});

test('the command line accepts --subagents', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'plan.md');
  writeFileSync(path, plan('IN_PROGRESS', '1/3 done'));
  const result = spawnSync(process.execPath, [script, path, '--subagents', '--wait', '--interval-ms', '100', '--timeout-s', '0.3'], { encoding: 'utf8' });
  assert.equal(result.status, exitCodes.timeout);
});
