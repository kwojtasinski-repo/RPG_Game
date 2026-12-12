import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createSessionReader, describeAgent, updateSession } from './copilot-session.mjs';

const row = (type, second, data = {}, agentId) => JSON.stringify({
  type, timestamp: new Date(second * 1000).toISOString(), data, ...(agentId ? { agentId } : {}),
});
const usage = (sequence, extra = {}) => ({ usage: {
  inputTokens: 100, cacheReadTokens: 70, cacheWriteTokens: 20, outputTokens: 5, duration: 200,
  accounting: { sourceSessionId: 'native-child', sequence }, ...extra,
} });

test('updateSession scopes children by native agent id and does not add cache to context twice', () => {
  const state = updateSession([
    row('session.usage_record', 1, usage(1)),
    row('subagent.started', 2, { agentName: 'implementer' }, 'child'),
    row('session.usage_record', 3, usage(1), 'child'),
    row('session.usage_record', 3, usage(1), 'child'),
    '{"partial',
    row('session.usage_record', 4, usage(2, { inputTokens: 120 }), 'child'),
    row('subagent.completed', 5, {}, 'child'),
  ].join('\n'));
  assert.deepEqual(state.agents.child, {
    name: 'implementer', active: false, startedAt: 2000, lastAt: 5000,
    context: 120, calls: 2, cacheRead: 140, cacheWrite: 40, output: 10, modelMs: 400,
    sequences: { 'native-child': 2 },
  });
  assert.equal(state.agents.main.calls, 1);
});

test('updateSession continues accounting across reads and resumes without counting checkpoints', () => {
  const first = updateSession([
    row('subagent.started', 1, {}, 'child'),
    row('session.usage_record', 2, usage(1), 'child'),
    row('subagent.completed', 3, {}, 'child'),
  ].join('\n'));
  const next = updateSession([
    row('assistant.turn_start', 10, {}, 'child'),
    row('session.usage_record', 11, usage(1), 'child'),
    row('session.usage_checkpoint', 12, { totalTokens: 1000000 }, 'child'),
    row('session.usage_record', 13, usage(2), 'child'),
  ].join('\n'), first);
  assert.equal(next.agents.child.active, true);
  assert.equal(next.agents.child.startedAt, 1000);
  assert.equal(next.agents.child.calls, 2);
  assert.equal(next.agents.child.cacheRead, 140);
});

test('updateSession recognises failed, cancelled and ended sessions without inventing usage', () => {
  const state = updateSession([
    row('subagent.started', 1, {}, 'failed'),
    row('subagent.failed', 2, {}, 'failed'),
    row('subagent.started', 1, {}, 'cancelled'),
    row('subagent.cancelled', 2, {}, 'cancelled'),
    row('session.shutdown', 3),
  ].join('\n'));
  assert.equal(state.agents.failed.active, false);
  assert.equal(state.agents.cancelled.active, false);
  assert.equal(state.agents.failed.context, null);
  assert.equal(state.ended, true);
});

test('updateSession keeps unavailable counters unknown rather than reporting false zeroes', () => {
  const state = updateSession(row('session.usage_record', 1, { usage: { inputTokens: 25 } }, 'child'));
  assert.equal(state.agents.child.context, 25);
  assert.equal(state.agents.child.cacheRead, null);
  assert.equal(state.agents.child.output, null);
});

test('reader waits for a complete line, reads appended data once and recovers after truncation', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'copilot-session-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'events.jsonl');
  const read = createSessionReader(file);
  assert.deepEqual(read().agents, {});
  const line = row('session.usage_record', 1, usage(1), 'child');
  writeFileSync(file, line.slice(0, -1));
  assert.deepEqual(read().agents, {});
  appendFileSync(file, '}\n');
  assert.equal(read().agents.child.calls, 1);
  assert.equal(read().agents.child.calls, 1);
  appendFileSync(file, `${row('session.usage_record', 2, usage(2), 'child')}\n`);
  assert.equal(read().agents.child.calls, 2);
  writeFileSync(file, `${line}\n`);
  assert.equal(read().agents.child.calls, 1);
});

test('usage description reports cost and elapsed time without classifying a session as heavy', () => {
  const state = updateSession([
    row('subagent.started', 1, { agentName: 'implementer' }, 'child'),
    row('session.usage_record', 2, usage(1, { inputTokens: 700000 }), 'child'),
  ].join('\n'));
  const line = describeAgent('child', state.agents.child, 4000);
  assert.match(line, /context 700000 \| calls 1 \| cache read 70/);
  assert.match(line, /elapsed 3000 ms/);
  assert.doesNotMatch(line, /heavy|stop|limit/);
});

test('a resumed native child becomes idle at its final turn end without another subagent.completed', () => {
  const state = updateSession([
    row('subagent.started', 1, {}, 'child'),
    row('subagent.completed', 2, {}, 'child'),
    row('assistant.turn_start', 3, {}, 'child'),
    row('assistant.message', 4, { toolRequests: [] }, 'child'),
    row('assistant.turn_end', 5, {}, 'child'),
  ].join('\n'));
  assert.equal(state.agents.child.active, false);
});

test('a child remains active while its model turn hands work to a tool', () => {
  const state = updateSession([
    row('subagent.started', 1, {}, 'child'),
    row('assistant.message', 2, { toolRequests: [{ toolCallId: 'running-tool' }] }, 'child'),
    row('assistant.turn_end', 3, {}, 'child'),
  ].join('\n'));
  assert.equal(state.agents.child.active, true);
});
