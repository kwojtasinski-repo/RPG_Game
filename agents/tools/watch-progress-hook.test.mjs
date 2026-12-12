import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { run, taskListSummary } from './watch-progress-hook.mjs';
import { touchHeartbeat } from './progress-collectors.mjs';
import { openProgressLog, repoFolder, sessionKey } from './progress-log.mjs';

const T0 = Date.parse('2026-11-21T10:00:00Z');
const minute = 60000;

// The root holds a changed file with a fixed modification time. The folder holds the event log and the state.
function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'progress-hook-repo-'));
  const folder = mkdtempSync(join(tmpdir(), 'progress-hook-state-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });
  mkdirSync(join(root, 'src'), { recursive: true });
  const file = join(root, 'src', 'Foo.cs');
  writeFileSync(file, 'x');
  utimesSync(file, new Date(T0 - 10 * minute), new Date(T0 - 10 * minute));
  return { root, folder, changed: () => ' M src/Foo.cs\0' };
}

const todoPayload = (session, todos) => ({
  session_id: session,
  tool_name: 'TodoWrite',
  tool_input: { todos },
});

test('run_ProducesClaudeHookOutputForNewTaskListEvents', (t) => {
  const { root, folder } = setup(t);
  const payload = todoPayload('s-claude', [
    { content: 'Write tests', status: 'in_progress', activeForm: 'Writing tests' },
    { content: 'Read docs', status: 'completed' },
  ]);
  const result = run({ ...payload, root }, 'claude', { folder, now: () => T0, runGit: () => '' });
  assert.equal(result.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(result.hookSpecificOutput.additionalContext, /task-list: done 1\/2, current: Writing tests/);
});

test('run_UsesCopilotOutputAndDoesNotRepeatEvents', (t) => {
  const { root, folder, changed } = setup(t);
  const payload = { session_id: 's-copilot', root, toolName: 'manage_todo_list', toolArgs: JSON.stringify({ todoList: [{ id: 1, title: 'Step one', status: 'in-progress' }] }) };
  const options = { folder, now: () => T0, runGit: changed };
  const first = run(payload, 'copilot', options);
  assert.match(first.additionalContext, /git: 1 files changed: src\/Foo\.cs/);
  assert.match(first.additionalContext, /task-list: done 0\/1, current: Step one/);
  assert.equal(run(payload, 'copilot', { ...options, now: () => T0 + minute }), null);
});

test('run_AttributesNativeCopilotFileEventsToItsCamelCaseSessionId', (t) => {
  const { root, folder, changed } = setup(t);
  run({ root, sessionId: 'native-copilot' }, 'copilot', { folder, now: () => T0, runGit: changed });
  const log = openProgressLog({ folder, key: sessionKey({ sessionId: 'native-copilot', root, adapter: 'copilot' }) });
  assert.ok(log.readAll().some((event) => event.source === 'git'));
});

test('run_RejectsUnknownAdapter', (t) => {
  const { root, folder } = setup(t);
  assert.throws(() => run({ root }, 'unknown', { folder }), RangeError);
});

test('run_RemindsOnceWhenFilesChangedAndNoWatcherHeartbeat', (t) => {
  const { root, folder, changed } = setup(t);
  const input = { session_id: 's-reminder', root };
  const first = run(input, 'copilot', { folder, now: () => T0, runGit: changed });
  assert.match(first.additionalContext, /node agents\/tools\/watch-activity\.mjs/);
  assert.equal(run(input, 'copilot', { folder, now: () => T0 + minute, runGit: changed }), null);
  assert.equal(run(input, 'copilot', { folder, now: () => T0 + 9 * minute, runGit: changed }), null);
});

test('run_RemindsAgainAfterTenMinutes', (t) => {
  const { root, folder, changed } = setup(t);
  const input = { session_id: 's-again', root };
  run(input, 'copilot', { folder, now: () => T0, runGit: changed });
  const later = run(input, 'copilot', { folder, now: () => T0 + 11 * minute, runGit: changed });
  assert.match(later.additionalContext, /watch-activity/);
});

test('run_ReturnsNullWhenTheHeartbeatIsFreshAndNothingChanged', (t) => {
  const { root, folder } = setup(t);
  touchHeartbeat(join(repoFolder(folder, root), 'heartbeat'), T0);
  const input = { session_id: 's-fresh', root };
  const result = run(input, 'codex', { folder, now: () => T0 + 5000, runGit: () => '' });
  assert.equal(result, null);
});

test('run_DoesNotRemindWhileTheHeartbeatIsFresh', (t) => {
  const { root, folder, changed } = setup(t);
  touchHeartbeat(join(repoFolder(folder, root), 'heartbeat'), T0);
  const input = { session_id: 's-watched', root };
  const result = run(input, 'copilot', { folder, now: () => T0 + 5000, runGit: changed });
  assert.match(result.additionalContext, /git: 1 files changed/);
  assert.doesNotMatch(result.additionalContext, /watch-activity/);
});

test('run_KeepsTheTaskListSummaryShortAndWithoutTheRawPayload', (t) => {
  const { root, folder } = setup(t);
  const long = 'Step title '.repeat(60);
  const payload = {
    session_id: 's-short',
    root,
    tool_name: 'update_plan',
    tool_input: { plan: [{ step: long, status: 'in_progress', note: 'SECRET-VALUE' }, { step: 'Second', status: 'pending' }] },
    secret_note: 'SECRET-VALUE',
  };
  const result = run(payload, 'codex', { folder, now: () => T0, runGit: () => '' });
  assert.doesNotMatch(result.systemMessage, /SECRET-VALUE/);
  const stored = openProgressLog({ folder, key: sessionKey({ sessionId: 's-short', root, adapter: 'codex' }) }).readAll();
  const tasks = stored.filter((event) => event.source === 'task-list');
  assert.equal(tasks.length, 1);
  assert.ok(tasks[0].summary.length <= 200);
  assert.match(tasks[0].summary, /^done 0\/2, current: Step title/);
  assert.doesNotMatch(JSON.stringify(stored), /SECRET-VALUE/);
});

test('taskListSummary_IgnoresOtherToolsAndBrokenArguments', () => {
  assert.equal(taskListSummary('claude', { tool_name: 'Bash', tool_input: {} }), null);
  assert.equal(taskListSummary('codex', { tool_name: 'update_plan', tool_input: 'not json' }), null);
  assert.equal(taskListSummary('copilot', { toolName: 'manage_todo_list', toolArgs: { todoList: 'x' } }), null);
});

test('cli_PrintsHostOutputAndNeverFails', (t) => {
  const { root, folder } = setup(t);
  const script = fileURLToPath(new URL('./watch-progress-hook.mjs', import.meta.url));
  const env = { ...process.env, RPG_GAME_PROGRESS_DIR: folder };
  const input = JSON.stringify({ root, session_id: 's-cli', tool_name: 'update_plan', tool_input: { plan: [{ step: 'Ship', status: 'completed' }] } });
  const ok = spawnSync(process.execPath, [script, 'codex'], { input, encoding: 'utf8', env });
  assert.equal(ok.status, 0);
  const out = JSON.parse(ok.stdout);
  assert.match(out.systemMessage, /task-list: done 1\/1/);
  assert.match(out.hookSpecificOutput.additionalContext, /done 1\/1/);
  const bad = spawnSync(process.execPath, [script, '--hook'], { input, encoding: 'utf8', env });
  assert.equal(bad.status, 0);
  assert.match(bad.stderr, /Unknown progress hook adapter/);
});

test('run_GivesTheFileFactsToASecondSessionToo', (t) => {
  const { root, folder, changed } = setup(t);
  touchHeartbeat(join(repoFolder(folder, root), 'heartbeat'), T0);
  run({ session_id: 's-first', root }, 'copilot', { folder, now: () => T0, runGit: changed });
  const second = run({ session_id: 's-second', root }, 'copilot', { folder, now: () => T0 + 1000, runGit: changed });
  assert.match(second.additionalContext, /git: 1 files changed: src\/Foo\.cs/);
});

test('run_KeepsTheLogsOfTwoRepositoriesApart', (t) => {
  const first = setup(t);
  const second = setup(t);
  const folder = first.folder;
  run({ root: first.root }, 'codex', { folder, now: () => T0, runGit: first.changed });
  const other = run({ root: second.root }, 'codex', { folder, now: () => T0, runGit: () => ' M src/Bar.cs\0' });
  assert.match(other.systemMessage, /src\/Bar\.cs/);
  assert.doesNotMatch(other.systemMessage, /Foo/);
});

const hookScript = fileURLToPath(new URL('./watch-progress-hook.mjs', import.meta.url));

test('cli_WritesNothingToStdoutForBrokenOrEmptyInput', (t) => {
  const { folder } = setup(t);
  const env = { ...process.env, RPG_GAME_PROGRESS_DIR: folder };
  const broken = spawnSync(process.execPath, [hookScript, 'claude'], { input: '{"session_id": ', encoding: 'utf8', env });
  assert.equal(broken.status, 0);
  assert.equal(broken.stdout, '');
  assert.match(broken.stderr, /progress hook:/);
});

test('cli_TreatsAPayloadThatIsNotAnObjectAsEmpty', (t) => {
  const { folder } = setup(t);
  const env = { ...process.env, RPG_GAME_PROGRESS_DIR: folder };
  const result = spawnSync(process.execPath, [hookScript, 'claude'], { input: 'null', encoding: 'utf8', env });
  assert.equal(result.status, 0);
  // A git error may appear when the copy under test is not inside a repository; a crash on the payload must not.
  assert.doesNotMatch(result.stderr, /Cannot read properties/);
});

// Real processes and a real git repository: the reminder time must live on disk, not in memory.
test('cli_RemindsOnlyOnceAcrossSeparateHookProcesses', (t) => {
  const { root, folder } = setup(t);
  execFileSync('git', ['init', '-q'], { cwd: root });
  const env = { ...process.env, RPG_GAME_PROGRESS_DIR: folder };
  const call = (session) => spawnSync(process.execPath, [hookScript, 'claude'], { input: JSON.stringify({ root, session_id: session }), encoding: 'utf8', env });
  writeFileSync(join(root, 'src', 'Foo.cs'), 'changed now');
  const first = call('s-one');
  assert.match(JSON.parse(first.stdout).hookSpecificOutput.additionalContext, /watch-activity/);
  const second = call('s-two');
  assert.equal(second.status, 0);
  assert.doesNotMatch(second.stdout, /watch-activity/);
});
