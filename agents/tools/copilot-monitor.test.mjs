import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CopilotMonitor, heartbeatLimitMs, monitorLeaseExpired, processAlive } from './copilot-monitor.mjs';
import { readJson, repoFolder, writeJson } from './progress-log.mjs';
import { readHeartbeat } from './progress-collectors.mjs';

function setup(t, extra = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'copilot-monitor-'));
  const transcriptPath = join(folder, 'events.jsonl');
  writeFileSync(transcriptPath, '');
  const options = { root: process.cwd(), sessionId: 'test-session', folder, transcriptPath, ...extra };
  const monitor = new CopilotMonitor(options);
  t.after(async () => {
    const pid = readJson(monitor.files.heartbeat, {}).pid;
    monitor.stop();
    if (pid && processAlive(pid)) {
      await until(() => !processAlive(pid));
    }
    rmSync(folder, { recursive: true, force: true });
  });
  return { folder, options, monitor };
}

function until(condition) {
  return new Promise((done, fail) => {
    const limit = setTimeout(() => { clearInterval(poll); fail(new Error('Monitor did not reach the expected state')); }, 8000);
    const poll = setInterval(() => {
      if (condition()) {
        clearTimeout(limit);
        clearInterval(poll);
        done();
      }
    }, 20);
  });
}

test('a live owning CLI keeps monitoring long silent work; only an unknown owner has an idle lease', () => {
  const options = { lastActivity: 0, now: 31 * 60000, alive: (pid) => pid === 123 };
  assert.equal(monitorLeaseExpired({ ...options, ownerPid: 123 }), false);
  assert.equal(monitorLeaseExpired({ ...options, ownerPid: 456 }), true);
  assert.equal(monitorLeaseExpired({ ...options, ownerPid: null }), true);
  assert.equal(monitorLeaseExpired({ ...options, ownerPid: null, now: 1000 }), false);
});

test('heartbeat must belong to this root, session and plan, be fresh and have a live process', async (t) => {
  const { monitor } = setup(t, { now: () => 100000, alive: (pid) => pid === 123 });
  const beat = { root: monitor.root, sessionId: monitor.sessionId, plan: null, pid: 123, at: 100000 };
  for (const change of [{ root: 'other' }, { sessionId: 'other' }, { plan: 'other' },
    { at: 100000 - heartbeatLimitMs - 1 }, { at: 100001 }, { pid: 0 }]) {
    writeJson(monitor.files.heartbeat, { ...beat, ...change });
    assert.equal(monitor.live(), false, JSON.stringify(change));
  }
  writeJson(monitor.files.heartbeat, beat);
  assert.equal(monitor.live(), true);
  rmSync(monitor.files.heartbeat);
});

test('failed startup releases its lock and never claims the monitor is ready', async (t) => {
  const launch = () => {
    const child = new EventEmitter();
    child.unref = () => {};
    queueMicrotask(() => child.emit('error', new Error('test spawn failure')));
    return child;
  };
  const { monitor } = setup(t, { launch, startupMs: 100 });
  writeJson(monitor.files.request, { ownerPid: process.pid });
  await assert.rejects(monitor.ensure(), /test spawn failure/);
  assert.equal(monitor.live(), false);
  assert.equal(existsSync(monitor.files.lock), false);
});

test('an abandoned startup lock is recovered without removing a live owner lock', async (t) => {
  const { monitor } = setup(t, { alive: () => false });
  writeJson(monitor.files.lock, { pid: 999999, at: Date.now() - 20000 });
  assert.equal(await monitor.locked(() => 'recovered'), 'recovered');
  assert.equal(existsSync(monitor.files.lock), false);
});

test('concurrent native launches create one watcher, a killed watcher is replaced, and stop cleans up', { timeout: 20000 }, async (t) => {
  let launches = 0;
  const { options, monitor } = setup(t, {
    launch: (...args) => { launches += 1; return spawn(...args); },
  });
  writeJson(monitor.files.request, { ownerPid: process.pid });
  const other = new CopilotMonitor(options);
  assert.deepEqual(await Promise.all([monitor.ensure(), other.ensure()]), [true, true]);
  assert.equal(launches, 1);
  const first = readJson(monitor.files.heartbeat, {}).pid;
  assert.equal(monitor.live(), true);
  process.kill(first);
  await until(() => !processAlive(first));
  assert.equal(monitor.live(), false);
  assert.equal(await monitor.ensure(), true);
  const second = readJson(monitor.files.heartbeat, {}).pid;
  assert.notEqual(second, first);
  assert.equal(launches, 2);
  monitor.stop();
  await until(() => !processAlive(second));
  assert.equal(monitor.live(), false);
});

test('monitor notifications are delivered once even when two hook calls race', async (t) => {
  const { monitor, options } = setup(t);
  monitor.notify('new progress');
  const results = await Promise.all([monitor.unread(), new CopilotMonitor(options).unread()]);
  assert.deepEqual(results.flat(), ['new progress']);
  assert.deepEqual(await monitor.unread(), []);
});

test('a plan monitor also keeps the event-log hook heartbeat fresh', async (t) => {
  const { folder, monitor } = setup(t, { owner: () => process.pid });
  monitor.plan = join(folder, 'probe-implementation.md');
  writeFileSync(monitor.plan, 'Status: IN_PROGRESS\nProgress: 0/1 done\nBlockers: none\nNow: running\n\n# Probe\n');
  const start = Date.now();
  assert.equal(await monitor.ensure(), true);
  const heartbeat = readHeartbeat(join(repoFolder(folder, monitor.root), 'heartbeat'));
  assert.ok(heartbeat >= start, 'the event-log hook must not report a missing activity watcher');
});

test('resuming a session does not reuse the dead CLI process from its previous run', async (t) => {
  const { monitor } = setup(t, {
    owner: () => process.pid,
    launch: () => { const child = new EventEmitter(); child.unref = () => {}; return child; },
    startupMs: 1,
  });
  writeJson(monitor.files.request, { ownerPid: 999999999 });
  assert.equal(await monitor.ensure(), false);
  assert.equal(readJson(monitor.files.request, {}).ownerPid, process.pid);
});
