import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze } from './progress-analyzer.mjs';

const now = Date.parse('2026-11-21T10:00:00Z');
const at = (ms) => new Date(now - ms).toISOString();
const minute = 60000;
const names = (events, heartbeatMs = 10000) => analyze({ events, now, quietMs: 5 * minute, heartbeatMs }).map((signal) => signal.name);
const beat = (ageMs) => ({ source: 'heartbeat', at: at(ageMs) });

test('analyze_ReportsQuietWhenNoWorkEventIsYoungerThanTheQuietTime', () => {
  assert.ok(names([{ source: 'git', at: at(6 * minute) }, beat(1000)]).includes('quiet'));
  assert.ok(!names([{ source: 'git', at: at(4 * minute) }, beat(1000)]).includes('quiet'));
});

test('analyze_ReportsNoQuietWhenThereAreNoEvents', () => {
  assert.ok(!names([beat(1000)]).includes('quiet'));
});

test('analyze_ReportsDeclaredWithoutFilesWhenTheTaskListMovedAndNoFileChangedAfterIt', () => {
  const declared = [{ source: 'task-list', at: at(6 * minute) }, beat(1000)];
  assert.ok(names(declared).includes('declared-without-files'));
  const withFiles = [...declared, { source: 'git', at: at(5 * minute) }];
  assert.ok(!names(withFiles).includes('declared-without-files'));
});

test('analyze_ReportsWatcherDeadWhenTheHeartbeatIsMissingOrOlderThanTenSeconds', () => {
  assert.ok(names([]).includes('watcher-dead'));
  assert.ok(names([beat(11000)]).includes('watcher-dead'));
  assert.ok(!names([beat(9000)]).includes('watcher-dead'));
});

test('analyze_ReturnsNamedSignalsWithText', () => {
  const [signal] = analyze({ events: [], now, quietMs: 5 * minute, heartbeatMs: 10000 });
  assert.equal(signal.name, 'watcher-dead');
  assert.equal(typeof signal.text, 'string');
});
