import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { decide } from './require-watcher.mjs';

const now = 1_000_000;
const dead = { activePlans: ['plans/09-x-implementation.md'], beat: null, subagentWorking: () => true, now };
const delegation = { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'implementer' } };

for (const tool_name of ['collaborationspawn_agent', 'collaborationfollowup_task']) {
  test(`Codex ${tool_name} requires a live plan watcher`, () => {
    const input = { hook_event_name: 'PreToolUse', tool_name };
    const starts = [];
    const state = { ...dead, adapter: 'codex', startWatcher: (plan) => starts.push(plan) };
    const output = decide(input, state).hookSpecificOutput;
    assert.equal(output.permissionDecision, 'deny');
    assert.match(output.permissionDecisionReason, /first heartbeat/);
    assert.equal(decide(input, { ...state, beat: now }), null);
    assert.deepEqual(starts, dead.activePlans);
  });
}

test('Codex starts a watcher before applying an edit under src', () => {
  const starts = [];
  const state = { ...dead, adapter: 'codex', startWatcher: (plan) => starts.push(plan) };
  const input = { hook_event_name: 'PreToolUse', tool_name: 'apply_patch', cwd: process.cwd(),
    tool_input: { command: '*** Begin Patch\n*** Add File: src/probe.txt\n+ok\n*** End Patch' } };
  assert.equal(decide(input, state).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(decide(input, { ...state, beat: now }), null);
  assert.equal(decide({ ...input, tool_input: { command: input.tool_input.command.replace('src/', 'docs/') } }, state), null);
  assert.deepEqual(starts, dead.activePlans);
});

test('Codex restarts a missing watcher when a child is working and holds Stop once', () => {
  const starts = [];
  const state = { ...dead, adapter: 'codex', startWatcher: (plan) => starts.push(plan) };
  const input = { hook_event_name: 'Stop' };
  assert.equal(decide(input, state).decision, 'block');
  assert.equal(decide({ ...input, stop_hook_active: true }, state), null);
  assert.deepEqual(starts, dead.activePlans);
});

test('decide_ImplementerWithoutAWatcher_ShouldBeDenied', () => {
  assert.equal(decide(delegation, dead).hookSpecificOutput.permissionDecision, 'deny');
});

test('decide_ResumeWithAStaleHeartbeat_ShouldBeDenied', () => {
  const result = decide({ hook_event_name: 'PreToolUse', tool_name: 'SendMessage' }, { ...dead, beat: now - 120000 });
  assert.equal(result.hookSpecificOutput.permissionDecision, 'deny');
});

test('decide_LiveWatcher_ShouldAllow', () => {
  assert.equal(decide(delegation, { ...dead, beat: now - 2000 }), null);
});

test('decide_NoPlanInProgress_ShouldAllow', () => {
  assert.equal(decide(delegation, { ...dead, activePlans: [] }), null);
});

test('decide_SearchSubagent_ShouldAllow', () => {
  assert.equal(decide({ ...delegation, tool_input: { subagent_type: 'Explore' } }, dead), null);
});

test('decide_StopWhileASubagentWorks_ShouldBlockOnce', () => {
  assert.equal(decide({ hook_event_name: 'Stop' }, dead).decision, 'block');
  assert.equal(decide({ hook_event_name: 'Stop', stop_hook_active: true }, dead), null);
});

test('decide_StopWithNoWorkingSubagent_ShouldAllow', () => {
  assert.equal(decide({ hook_event_name: 'Stop' }, { ...dead, subagentWorking: () => false }), null);
});

const edit = (file, extra = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', cwd: process.cwd(), tool_input: { file_path: join(process.cwd(), file) }, ...extra });

test('decide_OwnEditOfCodeWithoutAWatcher_ShouldBeDenied', () => {
  assert.equal(decide(edit('src/A.cs'), dead).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(decide(edit('tests/B.cs'), dead).hookSpecificOutput.permissionDecision, 'deny');
});

test('decide_EditOutsideCodeOrBySubagent_ShouldAllow', () => {
  assert.equal(decide(edit('docs/a.md'), dead), null);
  assert.equal(decide(edit('src/A.cs', { agent_id: 'abc' }), dead), null);
});

test('decide_AfterACallWhileASubagentWorks_ShouldRemind', () => {
  assert.match(decide({ hook_event_name: 'PostToolUse' }, dead).hookSpecificOutput.additionalContext, /no plan watcher/);
  assert.equal(decide({ hook_event_name: 'PostToolUse', agent_id: 'abc' }, dead), null);
  assert.equal(decide({ hook_event_name: 'PostToolUse' }, { ...dead, subagentWorking: () => false }), null);
});
