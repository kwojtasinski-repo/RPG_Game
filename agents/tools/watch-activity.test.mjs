import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { exitCodes, parseArguments, watchActivity } from './watch-activity.mjs';
import { readHeartbeat } from './progress-collectors.mjs';
import { openProgressLog } from './progress-log.mjs';

const T0 = Date.parse('2026-11-21T10:00:00Z');
const minute = 60000;

// Fake clock and fake sleep: no test waits for real time. A sleep moves the clock, and may write events
// the way a hook running in another process would.
function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'watch-activity-test-'));
  const root = mkdtempSync(join(tmpdir(), 'watch-activity-root-'));
  t.after(() => {
    rmSync(folder, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
  const world = {
    log: openProgressLog({ folder, key: 'watch' }),
    root,
    heartbeatFile: join(folder, 'heartbeat'),
    stateFile: join(folder, 'git-state.json'),
    runGit: () => '',
    lines: [],
    clock: T0,
    now() {
      return world.clock;
    },
    emit(line) {
      world.lines.push(line);
    },
  };
  return world;
}

const noSleep = async () => {
  assert.fail('the watcher must not sleep when an event is waiting');
};

const options = (world, extra) => ({
  log: world.log, root: world.root, heartbeatFile: world.heartbeatFile, stateFile: world.stateFile,
  runGit: world.runGit, now: () => world.now(), emit: (line) => world.emit(line), ...extra,
});

test('wait_ReturnsUnreadEventsImmediately', async (t) => {
  const world = setup(t);
  world.log.append({ at: T0, source: 'task-list', kind: 'progress', summary: 'done 1/2' });
  const code = await watchActivity(options(world, { wait: true, sleep: noSleep }));
  assert.equal(code, exitCodes.change);
  assert.equal(world.lines.length, 1);
  assert.match(world.lines[0], /task-list: done 1\/2/);
});

test('wait_ReturnsAnEventAppendedBetweenTwoCallsImmediately', async (t) => {
  const world = setup(t);
  world.log.append({ at: T0, source: 'task-list', kind: 'progress', summary: 'done 1/2' });
  assert.equal(await watchActivity(options(world, { wait: true, sleep: noSleep })), exitCodes.change);
  world.log.append({ at: T0 + 1000, source: 'task-list', kind: 'progress', summary: 'done 2/2' });
  assert.equal(await watchActivity(options(world, { wait: true, sleep: noSleep })), exitCodes.change);
  assert.equal(world.lines.length, 2);
  assert.match(world.lines[1], /done 2\/2/);
});

test('wait_ReturnsAnEventWrittenDuringASleep', async (t) => {
  const world = setup(t);
  let sleeps = 0;
  const sleep = async (ms) => {
    sleeps += 1;
    world.clock += ms;
    world.log.append({ at: world.clock, source: 'git', kind: 'changed', summary: '1 files changed: src/A.cs' });
  };
  const code = await watchActivity(options(world, { wait: true, sleep, intervalMs: 5000 }));
  assert.equal(code, exitCodes.change);
  assert.equal(sleeps, 1);
});

test('wait_ExitsWithTheTimeLimitWhenNothingHappens', async (t) => {
  const world = setup(t);
  const sleep = async (ms) => {
    world.clock += ms;
  };
  const code = await watchActivity(options(world, { wait: true, sleep, intervalMs: 5000, timeoutMs: 10000 }));
  assert.equal(code, exitCodes.timeout);
});

test('wait_ExitsIdleAfterTheIdleTimeWithoutEvents', async (t) => {
  const world = setup(t);
  const sleep = async (ms) => {
    world.clock += ms;
  };
  const code = await watchActivity(options(world, { wait: true, sleep, intervalMs: 5000, idleMs: minute }));
  assert.equal(code, exitCodes.idle);
  assert.ok(world.lines.some((line) => line.includes('no change for 1 min')));
});

test('watchActivity_TouchesTheHeartbeatOnEveryTick', async (t) => {
  const world = setup(t);
  const sleep = async (ms) => {
    world.clock += ms;
  };
  await watchActivity(options(world, { wait: true, sleep, intervalMs: 5000, timeoutMs: 10000 }));
  assert.equal(readHeartbeat(world.heartbeatFile), world.clock);
});

test('stream_PrintsEachEventOnceAndStopsAtTheTimeLimit', async (t) => {
  const world = setup(t);
  let tick = 0;
  const sleep = async (ms) => {
    world.clock += ms;
    tick += 1;
    if (tick === 1) {
      world.log.append({ at: world.clock, source: 'task-list', kind: 'progress', summary: 'done 1/2' });
    }
  };
  const code = await watchActivity(options(world, { sleep, intervalMs: 5000, timeoutMs: 20000 }));
  assert.equal(code, 0);
  const events = world.lines.filter((line) => line.includes('task-list:'));
  assert.equal(events.length, 1);
});

test('stream_PrintsASignalOnlyOnceWhileItHolds', async (t) => {
  const world = setup(t);
  world.log.append({ at: T0, source: 'git', kind: 'changed', summary: '1 files changed: src/A.cs' });
  const sleep = async (ms) => {
    world.clock += ms;
  };
  await watchActivity(options(world, { sleep, intervalMs: minute, timeoutMs: 15 * minute }));
  const quiet = world.lines.filter((line) => line.includes('signal quiet'));
  assert.equal(quiet.length, 1);
});

test('wait_FollowsASessionThatStartsAfterTheWatcher', async (t) => {
  const world = setup(t);
  const later = openProgressLog({ folder: join(world.log.file, '..'), key: 'later-session' });
  let current = world.log;
  const sleep = async (ms) => {
    world.clock += ms;
    current = later;
    later.append({ at: world.clock, source: 'task-list', kind: 'progress', summary: 'done 1/3' });
  };
  const code = await watchActivity(options(world, { wait: true, sleep, intervalMs: 5000, openLog: () => current }));
  assert.equal(code, exitCodes.change);
  assert.match(world.lines.join(' '), /done 1\/3/);
});

// A blocking loop calls --wait again and again with a time limit shorter than the idle time.
test('wait_ExitsIdleOnceWhenEachCallEndsAtTheTimeLimit', async (t) => {
  const world = setup(t);
  world.log.append({ at: T0, source: 'git', kind: 'changed', summary: '1 files changed: src/A.cs' });
  world.log.saveCursor('watcher', 1);
  const sleep = async (ms) => {
    world.clock += ms;
  };
  const call = () => watchActivity(options(world, { wait: true, sleep, intervalMs: 5000, timeoutMs: 4 * minute, idleMs: 10 * minute }));
  const codes = [];
  for (let index = 0; index < 5; index += 1) {
    codes.push(await call());
  }
  assert.deepEqual(codes, [exitCodes.timeout, exitCodes.timeout, exitCodes.idle, exitCodes.timeout, exitCodes.timeout]);
});

test('wait_ExitsIdleAgainAfterANewEventAndANewQuietStretch', async (t) => {
  const world = setup(t);
  const sleep = async (ms) => {
    world.clock += ms;
  };
  const call = () => watchActivity(options(world, { wait: true, sleep, intervalMs: 5000, idleMs: minute }));
  assert.equal(await call(), exitCodes.idle);
  world.log.append({ at: world.clock, source: 'task-list', kind: 'progress', summary: 'done 1/2' });
  assert.equal(await call(), exitCodes.change);
  assert.equal(await call(), exitCodes.idle);
});

test('watchActivity_KeepsTheGitStateOfEachSessionWithItsLog', async (t) => {
  const world = setup(t);
  const sleep = async (ms) => {
    world.clock += ms;
  };
  await watchActivity({ ...options(world, { wait: true, sleep, timeoutMs: 1, runGit: () => ' M src/A.cs\0' }), stateFile: undefined });
  assert.ok(existsSync(world.log.gitStateFile));
});

test('parseArguments_AcceptsGoodOptions', () => {
  assert.deepEqual(parseArguments(['--wait', '--timeout-s', '240', '--idle-min', '10', '--interval-ms', '2000', '--session', 'abc']).options, {
    wait: true, timeoutMs: 240000, idleMs: 600000, intervalMs: 2000, sessionId: 'abc',
  });
});

test('parseArguments_RejectsBadNumbersMissingValuesAndUnknownOptions', () => {
  const bad = [
    ['--timeout-s', 'abc'], ['--timeout-s'], ['--timeout-s', '0'], ['--idle-min', '-1'], ['--idle-min', ''],
    ['--interval-ms', '10'], ['--timeout-s', '--wait'], ['--session'], ['--session', '--wait'], ['--watch'],
  ];
  for (const argv of bad) {
    assert.ok(parseArguments(argv).error, `accepted: ${argv.join(' ')}`);
  }
});

test('cli_ExitsWithOneForABadOption', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'watch-activity-cli-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./watch-activity.mjs', import.meta.url));
  const env = { ...process.env, RPG_GAME_PROGRESS_DIR: folder };
  const result = spawnSync(process.execPath, [script, '--wait', '--timeout-s', 'soon'], { encoding: 'utf8', env });
  assert.equal(result.status, exitCodes.error);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /positive/);
});
