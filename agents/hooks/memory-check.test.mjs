import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decide, reason } from './memory-check.mjs';

function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'memory-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
  git('init', '-q');
  mkdirSync(join(root, 'agents'));
  writeFileSync(join(root, 'code.txt'), 'one\n');
  writeFileSync(join(root, 'agents/decisions.md'), 'log\n');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base');
  return { root, stateFolder: join(root, '.git', 'test-state') };
}

const ask = ({ root, stateFolder }, input = {}, env = {}, now = 0) => decide({ root, input, env, stateFolder, now });
const thirtyMinutes = 30 * 60000;

test('no changes: the stop is allowed', (t) => {
  assert.equal(ask(repository(t)), null);
});

test('changes: the agent is asked once', (t) => {
  const repo = repository(t);
  writeFileSync(join(repo.root, 'code.txt'), 'two\n');
  assert.deepEqual(ask(repo), { decision: 'block', reason });
  assert.equal(ask(repo), null);
});

test('a new file counts as a change', (t) => {
  const repo = repository(t);
  writeFileSync(join(repo.root, 'new.txt'), 'x\n');
  assert.deepEqual(ask(repo), { decision: 'block', reason });
});

test('new changes after a check ask again', (t) => {
  const repo = repository(t);
  writeFileSync(join(repo.root, 'code.txt'), 'two\n');
  ask(repo);
  writeFileSync(join(repo.root, 'code.txt'), 'three\n');
  assert.deepEqual(ask(repo, {}, {}, thirtyMinutes), { decision: 'block', reason });
});

test('new changes within thirty minutes do not ask again', (t) => {
  const repo = repository(t);
  writeFileSync(join(repo.root, 'code.txt'), 'two\n');
  ask(repo);
  writeFileSync(join(repo.root, 'code.txt'), 'three\n');
  assert.equal(ask(repo, {}, {}, thirtyMinutes - 1), null);
});

test('writing the memory file does not ask again', (t) => {
  const repo = repository(t);
  writeFileSync(join(repo.root, 'code.txt'), 'two\n');
  ask(repo);
  writeFileSync(join(repo.root, 'agents/decisions.md'), 'log\nentry\n');
  assert.equal(ask(repo), null);
});

test('a change only to the memory file does not ask', (t) => {
  const repo = repository(t);
  writeFileSync(join(repo.root, 'agents/decisions.md'), 'log\nentry\n');
  assert.equal(ask(repo), null);
});

for (const input of [{ stop_hook_active: true }, { stopHookActive: true }]) {
  test(`a forced turn is never forced again: ${Object.keys(input)[0]}`, (t) => {
    const repo = repository(t);
    writeFileSync(join(repo.root, 'code.txt'), 'two\n');
    assert.equal(ask(repo, input), null);
  });
}

for (const env of [{ CI: 'true' }, { GITHUB_ACTIONS: 'true' }, { AGENT_MEMORY_CHECK: 'off' }]) {
  test(`switched off by ${Object.keys(env)[0]}`, (t) => {
    const repo = repository(t);
    writeFileSync(join(repo.root, 'code.txt'), 'two\n');
    assert.equal(ask(repo, {}, env), null);
  });
}
