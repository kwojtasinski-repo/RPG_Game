import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedFiles, decideStop, setupReason, toOutput } from './on-stop.mjs';
import { reason } from './memory-check.mjs';

function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'on-stop-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
  git('init', '-q');
  writeFileSync(join(root, 'code.txt'), 'one\n');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
  return root;
}

const noDocs = () => [];
const stop = (root, options = {}) => {
  let calls = 0;
  const runCheck = options.runCheck ?? (() => []);
  const output = decideStop({
    root,
    input: options.input ?? {},
    env: options.env ?? {},
    stateFolder: join(root, '.git', 'state'),
    now: 0,
    runDocs: options.runDocs ?? noDocs,
    changed: options.changed ?? [],
    runCheck: (r) => { calls += 1; return runCheck(r); },
  });
  return { output, calls: () => calls };
};
const broken = () => ['missing .claude/skills/x/SKILL.md'];

test('a code change never starts the setup check', (t) => {
  const { output, calls } = stop(repository(t), { changed: ['src/App.cs'], runCheck: broken });
  assert.equal(output, null);
  assert.equal(calls(), 0);
});

for (const file of ['AGENTS.md', 'CLAUDE.md', 'agents/routing.md', '.claude/skills/x/SKILL.md', '.github/agents/a.agent.md', '.agents/skills/x/SKILL.md', '.codex/hooks.json']) {
  test(`a change to ${file} starts the setup check`, (t) => {
    const { output } = stop(repository(t), { changed: [file], runCheck: broken });
    assert.equal(output.reason, setupReason(broken()));
  });
}

test('writing the memory files never asks the memory question again', (t) => {
  const root = repository(t);
  writeFileSync(join(root, 'code.txt'), 'two\n');
  const { output, calls } = stop(root, { changed: ['agents/decisions.md', 'agents/project-state.md', 'code.txt'], runCheck: broken });
  assert.equal(output, null);
  assert.equal(calls(), 0);
});

test('changed docs get the link check, only for those files', (t) => {
  let seen;
  const runDocs = (root, files) => { seen = files; return ['docs/a.md links to a missing file b.md']; };
  const { output } = stop(repository(t), { changed: ['docs/a.md', 'docs/pic.png', 'src/App.cs'], runDocs });
  assert.deepEqual(seen, ['docs/a.md']);
  assert.equal(output.decision, 'block');
});

test('setup or docs changes go on to the memory question', (t) => {
  const root = repository(t);
  writeFileSync(join(root, 'code.txt'), 'two\n');
  assert.equal(stop(root, { changed: ['docs/a.md'] }).output.reason, reason);
});

test('a code change alone never forces a turn', (t) => {
  const root = repository(t);
  writeFileSync(join(root, 'code.txt'), 'two\n');
  assert.equal(stop(root, { changed: ['code.txt'] }).output, null);
});

test('the same problem is raised once', (t) => {
  const root = repository(t);
  assert.equal(stop(root, { changed: ['AGENTS.md'], runCheck: broken }).output.decision, 'block');
  assert.equal(stop(root, { changed: ['AGENTS.md'], runCheck: broken }).output, null);
});

test('a problem that returns after a fix is raised again', (t) => {
  const root = repository(t);
  stop(root, { changed: ['AGENTS.md'], runCheck: broken });
  stop(root, { changed: ['AGENTS.md'] });
  assert.equal(stop(root, { changed: ['AGENTS.md'], runCheck: broken }).output.decision, 'block');
});

test('a new problem is raised', (t) => {
  const root = repository(t);
  stop(root, { changed: ['AGENTS.md'], runCheck: broken });
  assert.equal(stop(root, { changed: ['AGENTS.md'], runCheck: () => ['another'] }).output.decision, 'block');
});

test('a forced turn is never forced again', (t) => {
  assert.equal(stop(repository(t), { changed: ['AGENTS.md'], runCheck: broken, input: { stop_hook_active: true } }).output, null);
});

test('the hook can be switched off', (t) => {
  assert.equal(stop(repository(t), { changed: ['AGENTS.md'], runCheck: broken, env: { AGENT_STOP_HOOK: 'off' } }).output, null);
});

test('the reason shows at most ten problems', () => {
  const problems = Array.from({ length: 15 }, (_, index) => `problem ${index}`);
  assert.equal(setupReason(problems).split('\n').filter((line) => line.startsWith('- ')).length, 10);
});

test('the Copilot adapter sends a block in both shapes', () => {
  assert.deepEqual(toOutput({ decision: 'block', reason: 'r' }, 'copilot'), {
    decision: 'block',
    reason: 'r',
    hookSpecificOutput: { hookEventName: 'Stop', decision: 'block', reason: 'r' },
  });
});

test('other tools get the plain shape', () => {
  assert.deepEqual(toOutput({ decision: 'block', reason: 'r' }, 'default'), { decision: 'block', reason: 'r' });
});

test('changed files are listed by path', (t) => {
  const root = repository(t);
  writeFileSync(join(root, 'code.txt'), 'two\n');
  writeFileSync(join(root, 'new.txt'), 'x\n');
  assert.deepEqual(changedFiles(root).sort(), ['code.txt', 'new.txt']);
});
