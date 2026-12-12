import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { maxSummary, openProgressLog, readJson, sessionKey, writeJson } from './progress-log.mjs';

const T0 = Date.parse('2026-11-21T10:00:00Z');

function openLog(t, key = 'test-session') {
  const folder = mkdtempSync(join(tmpdir(), 'progress-log-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return openProgressLog({ folder, key });
}

test('append_AssignsIncreasingIdsAndKeepsTheFields', (t) => {
  const log = openLog(t);
  const first = log.append({ at: T0, source: 'git', kind: 'changed', summary: 'one' });
  const second = log.append({ at: T0 + 1000, source: 'task-list', kind: 'progress', summary: 'two' });
  assert.equal(first.id, 1);
  assert.equal(second.id, 2);
  assert.deepEqual(Object.keys(second).sort(), ['at', 'id', 'kind', 'source', 'summary']);
  assert.equal(second.at, '2026-11-21T10:00:01.000Z');
  assert.equal(log.readAll().length, 2);
});

test('append_TruncatesTheSummaryToTwoHundredCharacters', (t) => {
  const log = openLog(t);
  const event = log.append({ at: T0, source: 'git', kind: 'changed', summary: 'x'.repeat(500) });
  assert.equal(event.summary.length, maxSummary);
});

test('append_RejectsAnUnknownSource', (t) => {
  const log = openLog(t);
  assert.throws(() => log.append({ at: T0, source: 'chat', kind: 'x', summary: 'x' }), RangeError);
});

test('readSince_ReturnsOnlyEventsAfterTheCursor', (t) => {
  const log = openLog(t);
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'one' });
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'two' });
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'three' });
  assert.deepEqual(log.readSince(1).map((event) => event.summary), ['two', 'three']);
  assert.deepEqual(log.readSince(3), []);
});

test('cursors_AreKeptSeparatelyPerConsumer', (t) => {
  const log = openLog(t);
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'one' });
  log.saveCursor('watcher', 1);
  assert.equal(log.loadCursor('watcher'), 1);
  assert.equal(log.loadCursor('hook'), 0);
});

test('reset_RemovesTheEventsAndTheCursors', (t) => {
  const log = openLog(t);
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'one' });
  log.saveCursor('hook', 1);
  log.reset();
  assert.deepEqual(log.readAll(), []);
  assert.equal(log.loadCursor('hook'), 0);
});

test('sessionKey_UsesTheSessionIdWhenThereIsOne', () => {
  assert.equal(sessionKey({ sessionId: 'abc', root: 'C:/repo', adapter: 'claude' }), 'session:abc');
  assert.equal(sessionKey({ root: 'C:/repo', adapter: 'codex' }), 'repo:C:/repo|adapter:codex');
});

test('readAll_GivesEveryEventItsOwnIdEvenWhenTwoWritersStoredTheSameOne', (t) => {
  const log = openLog(t);
  const line = (summary) => `${JSON.stringify({ id: 1, at: '2026-11-21T10:00:00.000Z', source: 'git', kind: 'changed', summary })}
`;
  appendFileSync(log.file, line('first writer'));
  appendFileSync(log.file, line('second writer'));
  assert.deepEqual(log.readAll().map((event) => event.id), [1, 2]);
  assert.deepEqual(log.readSince(1).map((event) => event.summary), ['second writer']);
});

test('loadCursor_StartsAgainWhenTheLogIsShorterThanTheCursor', (t) => {
  const log = openLog(t);
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'one' });
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'two' });
  log.saveCursor('hook', 2);
  rmSync(log.file);
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'after the loss' });
  assert.deepEqual(log.readSince(log.loadCursor('hook')).map((event) => event.summary), ['after the loss']);
});

test('append_StartsANewLineAfterAPartialLastLine', (t) => {
  const log = openLog(t);
  appendFileSync(log.file, '{"id":1,"at":"2026-11-21T10:00:00.000Z","sou');
  const event = log.append({ at: T0, source: 'git', kind: 'changed', summary: 'whole' });
  const stored = log.readAll();
  assert.deepEqual(stored.map((item) => item.summary), ['whole']);
  assert.equal(stored[0].id, event.id);
  assert.equal(event.id, 2);
});

test('idleMark_IsKeptPerConsumerAndIsNullBeforeTheFirstSave', (t) => {
  const log = openLog(t);
  assert.equal(log.loadIdleMark('watcher'), null);
  log.saveIdleMark('watcher', 0);
  assert.equal(log.loadIdleMark('watcher'), 0);
  assert.equal(log.loadIdleMark('hook'), null);
});

test('writeJson_LeavesOnlyTheTargetFile', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'progress-json-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'state.json');
  writeJson(file, { a: 1 });
  writeJson(file, { a: 2 });
  assert.deepEqual(readJson(file, null), { a: 2 });
  assert.deepEqual(readdirSync(folder), ['state.json']);
});

test('openProgressLog_KeepsEverySessionFileInsideTheFolderWhateverTheSessionId', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'progress-key-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const log = openProgressLog({ folder, key: sessionKey({ sessionId: '..\..\evil/../x:*?' }) });
  log.append({ at: T0, source: 'git', kind: 'changed', summary: 'one' });
  log.saveCursor('hook', 1);
  assert.equal(dirname(log.file), folder);
  assert.ok(readdirSync(folder).every((name) => /^session-[0-9a-f]{16}\./.test(name)));
});

// A real second process rewrites the cursor while this one reads it. A read must never fall back to "no cursor".
test('readJson_NeverSeesACursorThatAnotherProcessIsRewriting', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'progress-race-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'cursor.json');
  writeJson(file, { lastId: 1 });
  const module = new URL('./progress-log.mjs', import.meta.url).href;
  const writer = `import(${JSON.stringify(module)}).then((log) => { for (let id = 2; id < 4000; id += 1) { log.writeJson(${JSON.stringify(file)}, { lastId: id }); } });`;
  const child = spawn(process.execPath, ['-e', writer], { stdio: 'ignore' });
  // Count only once the writer is running, or the test would pass without a race.
  let started = false;
  for (let read = 0; read < 2000000 && !started; read += 1) {
    started = readJson(file, { lastId: 0 }).lastId > 1;
  }
  assert.ok(started, 'the writer process never wrote');
  let missed = 0;
  for (let read = 0; read < 3000; read += 1) {
    if (readJson(file, { lastId: 0 }).lastId === 0) {
      missed += 1;
    }
  }
  child.kill();
  assert.equal(missed, 0);
});
