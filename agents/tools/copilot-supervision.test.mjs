import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { protectedCall, reportSession, selectPlan, sessionFor, supervise } from './copilot-supervision.mjs';

test('native child tool hooks reuse their registered parent session, including nested children', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'copilot-session-alias-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const root = process.cwd();
  assert.equal(sessionFor(root, { sessionId: 'parent', agentId: 'child' }, 'subagentStart', folder), 'parent');
  assert.equal(sessionFor(root, { sessionId: 'child', agentId: 'child' }, 'preToolUse', folder), 'parent');
  assert.equal(sessionFor(root, { sessionId: 'child', agentId: 'nested', parentAgentId: 'child' }, 'subagentStart', folder), 'parent');
  assert.equal(sessionFor(root, { sessionId: 'nested', agentId: 'nested' }, 'postToolUse', folder), 'parent');
  assert.equal(sessionFor(join(root, 'other'), { sessionId: 'child', agentId: 'child' }, 'preToolUse', folder), 'child');
});

test('named nested plans take precedence and ambiguous plans are not guessed', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'copilot-plan-selection-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const plans = join(root, 'plans');
  mkdirSync(join(plans, 'ui'), { recursive: true });
  writeFileSync(join(plans, 'one-implementation.md'), 'Status: IN_PROGRESS\n\n# One\n');
  const nested = join(plans, 'ui', 'two-implementation.md');
  writeFileSync(nested, 'Status: IN_PROGRESS\n\n# Two\n');
  assert.equal(selectPlan(root, { toolArgs: { prompt: 'Implement plans\\ui\\two-implementation.md' } }), nested);
  assert.equal(selectPlan(root, {}), null);
});

test('completed-round reports isolate a child and do not repeat unchanged accounting', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'copilot-round-reports-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const monitor = { transcriptPath: join(folder, 'events.jsonl'), files: { reports: join(folder, 'reports.json') } };
  const usage = (agentId, sequence) => `${JSON.stringify({
    type: 'session.usage_record', timestamp: '2026-12-05T10:00:00Z', agentId,
    data: { usage: { inputTokens: 25, accounting: { sourceSessionId: agentId, sequence } } },
  })}\n`;
  writeFileSync(monitor.transcriptPath, usage('child', 1) + usage('other', 1));
  assert.match(reportSession(monitor, 'child')[0], /^subagent child .*calls 1/);
  assert.deepEqual(reportSession(monitor, 'child'), []);
  appendFileSync(monitor.transcriptPath, usage('child', 2));
  assert.match(reportSession(monitor, 'child')[0], /calls 2/);
  assert.match(reportSession(monitor)[0], /^subagent other /);
  assert.deepEqual(reportSession(monitor), []);
});

function fixture(ready = false, working = true) {
  const calls = [];
  return {
    calls,
    monitor: {
      live: () => ready,
      ensure: async () => { calls.push('ensure'); return ready; },
      unread: async () => [],
      notify: (line) => calls.push(line),
      stop: () => calls.push('stop'),
    },
    working: () => working,
    report: () => [],
  };
}

for (const toolName of ['task', 'write_agent', 'edit', 'create', 'apply_patch', 'powershell', 'bash']) {
  test(`preToolUse denies ${toolName} without a live monitor, including main-session work`, async () => {
    const state = fixture();
    const result = await supervise('preToolUse', { toolName, toolArgs: {} }, state);
    assert.equal(result?.permissionDecision, 'deny');
    assert.match(result.permissionDecisionReason, /monitor/i);
    assert.deepEqual(state.calls, ['ensure']);
    assert.equal(protectedCall({ toolName }), true);
  });
}

test('preToolUse does not grant tool permissions when the monitor is ready', async () => {
  const state = fixture(true);
  assert.equal(await supervise('preToolUse', { toolName: 'task' }, state), null);
});

test('the implementer can prepare a new plan under the live session monitor', async () => {
  const state = fixture(true);
  const input = { toolName: 'task', toolArgs: { agent_type: 'implementer' } };
  assert.equal(await supervise('preToolUse', input, state), null);
  state.monitor.plan = 'approved-implementation.md';
  assert.equal(await supervise('preToolUse', input, state), null);
});

test('encoded quick-fix requests use the session monitor before a plan exists', async () => {
  const result = await supervise('preToolUse', {
    toolName: 'task', toolArgs: JSON.stringify({ agent_type: 'implementer' }),
  }, fixture(true));
  assert.equal(result, null);
});

test('a working child keeps its plan watcher when another plan is requested', async () => {
  const state = fixture(true);
  state.monitor.plan = 'second';
  const result = await supervise('preToolUse', { toolName: 'task' }, { ...state, previousPlan: 'first' });
  assert.equal(result?.permissionDecision, 'deny');
  assert.equal(state.monitor.plan, 'first');
  assert.deepEqual(state.calls, ['ensure']);
});

test('read-only diagnostics and questions remain possible when monitor startup fails', async () => {
  const state = fixture();
  for (const toolName of ['view', 'rg', 'glob', 'ask_user']) {
    assert.equal(await supervise('preToolUse', { toolName }, state), null);
  }
});

test('native snake-case inputs and malformed tool arguments cannot bypass the edit guard', async () => {
  assert.equal(protectedCall({ tool_name: 'Edit', tool_input: 'not json' }), true);
  const result = await supervise('preToolUse', { tool_name: 'Edit' }, fixture());
  assert.equal(result?.permissionDecision, 'deny');
});

test('a monitor startup error denies protected calls rather than failing open', async () => {
  const state = fixture();
  state.monitor.ensure = async () => { throw new Error('spawn failed'); };
  const result = await supervise('preToolUse', { toolName: 'create' }, state);
  assert.equal(result?.permissionDecision, 'deny');
  assert.match(result.permissionDecisionReason, /spawn failed/);
});

test('postToolUse warns immediately and attempts recovery when a child is working', async () => {
  const state = fixture();
  const result = await supervise('postToolUse', { toolName: 'powershell' }, state);
  assert.match(result?.additionalContext ?? '', /subagent.*working.*monitor/i);
  assert.deepEqual(state.calls, ['ensure']);
});

test('agentStop holds the main turn once when recovery fails and a child is working', async () => {
  const state = fixture();
  assert.equal((await supervise('agentStop', {}, state))?.decision, 'block');
  assert.equal(await supervise('agentStop', { stop_hook_active: true }, state), null);
  assert.equal(await supervise('agentStop', { agentId: 'child' }, state), null);
  assert.equal(await supervise('agentStop', {}, fixture(false, false)), null);
});

test('agentStop permits ending after recovery and never holds a turn for accounting alone', async () => {
  assert.equal(await supervise('agentStop', {}, fixture(true)), null);
  const state = fixture(false, false);
  state.report = () => ['main usage'];
  assert.equal(await supervise('agentStop', {}, state), null);
});

test('agentStop warns about a working child even when its monitor is healthy', async () => {
  const messages = [];
  assert.equal(await supervise('agentStop', {}, { ...fixture(true), progress: (line) => messages.push(line) }), null);
  assert.ok(messages.some((line) => /subagent.*working.*monitor/i.test(line)));
});

test('session lifecycle starts and stops its own monitor without forcing a turn', async () => {
  const state = fixture(true);
  assert.equal(await supervise('sessionStart', {}, state), null);
  assert.equal(await supervise('sessionEnd', {}, state), null);
  assert.deepEqual(state.calls, ['ensure', 'stop']);
});

test('ending a child session does not stop the parent monitor', async () => {
  const state = fixture(true);
  assert.equal(await supervise('sessionEnd', { agentId: 'child' }, state), null);
  assert.deepEqual(state.calls, []);
});

test('failed tools also recover and warn about a missing monitor', async () => {
  assert.match((await supervise('postToolUseFailure', {}, fixture()))?.additionalContext ?? '', /monitor/i);
});

test('postToolUse forwards only new monitor notifications', async () => {
  const state = fixture(true);
  let unread = ['Plan: Progress=1/2 done'];
  state.monitor.unread = async () => { const lines = unread; unread = []; return lines; };
  assert.match((await supervise('postToolUse', {}, state))?.additionalContext ?? '', /Progress=1\/2 done/);
  assert.equal(await supervise('postToolUse', {}, state), null);
});

test('accounting and notification failures do not hide a missing watcher', async () => {
  const state = fixture();
  state.report = () => { throw new Error('unreadable accounting'); };
  state.monitor.unread = async () => { throw new Error('unreadable cursor'); };
  assert.equal((await supervise('agentStop', {}, state))?.decision, 'block');
  assert.match((await supervise('postToolUse', {}, state))?.additionalContext ?? '', /monitor/i);
});

test('the repository hook adapter uses only native events and the shared script', () => {
  const config = JSON.parse(readFileSync(new URL('../../.github/hooks/copilot-supervision.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.keys(config.hooks).sort(),
    ['agentStop', 'postToolUse', 'postToolUseFailure', 'preToolUse', 'sessionEnd', 'sessionStart', 'subagentStart', 'subagentStop']);
  for (const [event, hooks] of Object.entries(config.hooks)) {
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0].command, `node agents/tools/copilot-supervision.mjs ${event}`);
    assert.equal(hooks[0].timeoutSec, 10);
  }
});

test('the executable hook denies protected work on a real startup error without editing the target', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'copilot-hook-denial-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const blocked = join(folder, 'not-a-directory');
  writeFileSync(blocked, 'blocked');
  const hook = fileURLToPath(new URL('./copilot-supervision.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [hook, 'preToolUse'], {
    input: JSON.stringify({ sessionId: 'native-denial-test', toolName: 'create', toolArgs: { path: 'src/denied.txt' } }),
    env: { ...process.env, RPG_GAME_PROGRESS_DIR: blocked }, encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  const output = JSON.parse(result.stdout);
  assert.equal(output.permissionDecision, 'deny');
  assert.match(output.permissionDecisionReason, /monitor/i);
});

test('the executable stop hook blocks once even when its audit directory is unavailable', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'copilot-stop-denial-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const blocked = join(folder, 'not-a-directory');
  writeFileSync(blocked, 'blocked');
  const transcript = join(folder, 'session-state', 'native-stop-test');
  mkdirSync(transcript, { recursive: true });
  writeFileSync(join(transcript, 'events.jsonl'), `${JSON.stringify({
    type: 'subagent.started', timestamp: '2026-12-05T10:00:00Z', agentId: 'working-child', data: {},
  })}\n`);
  const hook = fileURLToPath(new URL('./copilot-supervision.mjs', import.meta.url));
  const call = (active) => {
    const result = spawnSync(process.execPath, [hook, 'agentStop'], {
      input: JSON.stringify({ sessionId: 'native-stop-test', stop_hook_active: active }),
      env: { ...process.env, COPILOT_HOME: folder, RPG_GAME_PROGRESS_DIR: blocked }, encoding: 'utf8',
    });
    assert.equal(result.status, 0);
    return result.stdout.trim().split('\n').map(JSON.parse).find((row) => row.decision);
  };
  assert.equal(call(false)?.decision, 'block');
  assert.equal(call(true), undefined);
});
