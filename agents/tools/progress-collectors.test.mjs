import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { changedPaths, collectGit, describeChanges, readHeartbeat, runGitStatus, touchHeartbeat } from './progress-collectors.mjs';
import { openProgressLog } from './progress-log.mjs';

const T0 = Date.parse('2026-11-21T10:00:00Z');

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'collectors-root-'));
  const folder = mkdtempSync(join(tmpdir(), 'collectors-state-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });
  const log = openProgressLog({ folder, key: 'collect' });
  return { root, folder, log, stateFile: join(folder, 'git-state.json') };
}

function writeFile(root, path, modifiedAt) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'x');
  utimesSync(file, new Date(modifiedAt), new Date(modifiedAt));
}

test('changedPaths_ReadsPlainEntriesRenamesAndAnEmptyOutput', () => {
  assert.deepEqual(changedPaths(' M src/a.cs\0R  docs/new.md\0old.md\0?? tests/b.cs\0'), ['src/a.cs', 'docs/new.md', 'tests/b.cs']);
  assert.deepEqual(changedPaths(''), []);
});

test('describeChanges_NamesThreeFilesAndCountsTheRest', () => {
  const entries = ['a', 'b', 'c', 'd', 'e'].map((path) => ({ path, mtimeMs: 0 }));
  assert.equal(describeChanges(entries), '5 files changed: a, b, c (+2)');
  assert.equal(describeChanges(entries.slice(0, 2)), '2 files changed: a, b');
});

test('collectGit_WritesOneEventPerFingerprintChange', (t) => {
  const { root, log, stateFile } = setup(t);
  writeFile(root, 'src/A.cs', T0 - 1000);
  writeFile(root, 'tests/B.cs', T0 - 1000);
  const runGit = () => ' M src/A.cs\0?? tests/B.cs\0';
  const first = collectGit({ root, log, stateFile, at: T0, runGit });
  assert.equal(first.newestChangeMs, T0 - 1000);
  assert.equal(log.readAll().length, 1);
  assert.equal(log.readAll()[0].summary, '2 files changed: src/A.cs, tests/B.cs');
  collectGit({ root, log, stateFile, at: T0 + 5000, runGit });
  assert.equal(log.readAll().length, 1);
  writeFile(root, 'src/A.cs', T0 + 3000);
  collectGit({ root, log, stateFile, at: T0 + 6000, runGit });
  assert.equal(log.readAll().length, 2);
});

test('collectGit_ReportsACleanTreeOnce', (t) => {
  const { root, log, stateFile } = setup(t);
  writeFile(root, 'src/A.cs', T0);
  collectGit({ root, log, stateFile, at: T0, runGit: () => ' M src/A.cs\0' });
  collectGit({ root, log, stateFile, at: T0 + 1, runGit: () => '' });
  collectGit({ root, log, stateFile, at: T0 + 2, runGit: () => '' });
  const summaries = log.readAll().map((event) => event.summary);
  assert.deepEqual(summaries, ['1 files changed: src/A.cs', 'no changed files in the watched folders']);
});

test('heartbeat_IsReadBackAsTheTimeItWasTouched', (t) => {
  const { folder } = setup(t);
  const file = join(folder, 'beat', 'heartbeat');
  assert.equal(readHeartbeat(file), null);
  touchHeartbeat(file, T0);
  assert.equal(readHeartbeat(file), T0);
});

test('changedPaths_ReadsNulSeparatedEntriesWithRenamesSpacesAndNonAsciiNames', () => {
  const porcelain = ' M src/a b.cs\0R  docs/new.md\0docs/old.md\0?? docs/żółw.md\0 D tests/gone.cs\0C  src/copy.cs\0src/source.cs\0';
  assert.deepEqual(changedPaths(porcelain), ['src/a b.cs', 'docs/new.md', 'docs/żółw.md', 'tests/gone.cs', 'src/copy.cs']);
});

test('runGitStatus_ListsRenamedQuotedDeletedAndNestedUntrackedFilesByTheirRealNames', (t) => {
  const { root } = setup(t);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  writeFile(root, 'src/old.cs', T0);
  writeFile(root, 'docs/gone.md', T0);
  writeFile(root, 'build/out.txt', T0);
  git('add', '.');
  git('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'start');
  git('mv', 'src/old.cs', 'src/new name.cs');
  rmSync(join(root, 'docs', 'gone.md'));
  writeFile(root, 'docs/żółw.md', T0);
  writeFile(root, 'tests/new folder/A.cs', T0);
  writeFile(root, 'build/other.txt', T0);
  assert.deepEqual(changedPaths(runGitStatus(root)).sort(), ['docs/gone.md', 'docs/żółw.md', 'src/new name.cs', 'tests/new folder/A.cs']);
});

test('collectGit_CountsADeletedFileWithoutFailing', (t) => {
  const { root, log, stateFile } = setup(t);
  const result = collectGit({ root, log, stateFile, at: T0, runGit: () => ' D src/Gone.cs\0' });
  assert.equal(result.newestChangeMs, 0);
  assert.equal(log.readAll()[0].summary, '1 files changed: src/Gone.cs');
});

test('collectGit_SeesASecondEditOfAFileInAnUntrackedFolder', (t) => {
  const { root, log, stateFile } = setup(t);
  writeFile(root, 'tests/New/A.cs', T0);
  const runGit = () => '?? tests/New/A.cs\0';
  collectGit({ root, log, stateFile, at: T0, runGit });
  writeFile(root, 'tests/New/A.cs', T0 + 5000);
  collectGit({ root, log, stateFile, at: T0 + 6000, runGit });
  assert.equal(log.readAll().length, 2);
});

test('collectGit_NamesTheFileThatChangedSinceTheLastEventFirst', (t) => {
  const { root, log, stateFile } = setup(t);
  for (const name of ['a', 'b', 'c', 'd']) {
    writeFile(root, `src/${name}.cs`, T0);
  }
  const runGit = () => ' M src/a.cs\0 M src/b.cs\0 M src/c.cs\0 M src/d.cs\0';
  collectGit({ root, log, stateFile, at: T0, runGit });
  writeFile(root, 'src/d.cs', T0 + 5000);
  collectGit({ root, log, stateFile, at: T0 + 6000, runGit });
  assert.equal(log.readAll()[1].summary, '4 files changed, latest: src/d.cs');
});
