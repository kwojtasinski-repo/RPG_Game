import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readCodexChild } from './codex-rollouts.mjs';

test('Codex child usage is scoped to its parent and counts repeated samples once', () => {
  const meta = { type: 'session_meta', payload: { id: 'child', parent_thread_id: 'parent', source: { subagent: { thread_spawn: {} } } } };
  const event = (type, second, info) => ({
    type: 'event_msg', timestamp: new Date(second * 1000).toISOString(), payload: { type, info },
  });
  const info = { total_token_usage: { total_tokens: 90, cached_input_tokens: 50, output_tokens: 10 },
    last_token_usage: { input_tokens: 80 } };
  const lines = [meta, event('task_started', 1), event('token_count', 2, info), event('token_count', 3, info)];
  const json = (rows) => rows.map((row) => JSON.stringify(row)).join('\n');
  assert.equal(readCodexChild(json(lines), 'other'), null);
  assert.equal(readCodexChild(json(lines), 'parent').active, true);
  assert.deepEqual(readCodexChild(json([...lines, event('task_complete', 4)]), 'parent'), {
    id: 'child', active: false, elapsedMs: 3000, calls: 1, context: 80, cache: 50, output: 10,
  });
});
