// Collectors put facts into the event log: which files changed, and that the watcher is alive.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defaultFolder, readJson, repoFolder, writeJson } from './progress-log.mjs';

// Only these folders count as work. Build output and caches stay out of the log.
export const watchedFolders = ['src', 'tests', 'plans', 'docs', 'agents'];
const shownNames = 3;
// The hook has 10 seconds in all. A git call that hangs must not use them up.
const gitTimeoutMs = 5000;

// --no-optional-locks: a background status must not take the index lock and break the author's own git command.
// -z: real file names, without quoting or octal escapes, and no line ends to split.
// --untracked-files=all: each file in a new folder, so a second edit inside that folder is seen too.
export function runGitStatus(root) {
  const pathspec = watchedFolders.map((folder) => `${folder}/`);
  return execFileSync(
    'git',
    ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', ...pathspec],
    { cwd: root, encoding: 'utf8', timeout: gitTimeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
  );
}

// Entries are "XY path", separated by NUL. A rename or copy is followed by one more entry, the old path, which is skipped.
export function changedPaths(porcelain) {
  const fields = porcelain.split('\0');
  const paths = [];
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (field.length <= 3) {
      continue;
    }
    paths.push(field.slice(3));
    if (/[RC]/.test(field.slice(0, 2))) {
      index += 1;
    }
  }
  return paths;
}

function modifiedTime(file) {
  return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
}

const names = (entries) => {
  const list = entries.map((entry) => entry.path);
  const more = list.length > shownNames ? ` (+${list.length - shownNames})` : '';
  return `${list.slice(0, shownNames).join(', ')}${more}`;
};

// With an earlier state, the files touched since then are named, newest first: the total alone does not say what moved.
export function describeChanges(entries, previousFingerprint = '') {
  const before = new Set(previousFingerprint.split('\n'));
  const touched = previousFingerprint === ''
    ? []
    : entries.filter((entry) => !before.has(`${entry.path}@${entry.mtimeMs}`)).sort((a, b) => b.mtimeMs - a.mtimeMs);
  return touched.length > 0
    ? `${entries.length} files changed, latest: ${names(touched)}`
    : `${entries.length} files changed: ${names(entries)}`;
}

// The fingerprint is the path and modification time of each changed file. A second edit to a file
// already listed still changes it. One event is written per change of the fingerprint, never for the same state.
export function collectGit({ root, log, stateFile, at, runGit = runGitStatus }) {
  const entries = changedPaths(runGit(root)).sort().map((path) => ({ path, mtimeMs: modifiedTime(join(root, path)) }));
  const fingerprint = entries.map((entry) => `${entry.path}@${entry.mtimeMs}`).join('\n');
  const previous = readJson(stateFile, { fingerprint: '' }).fingerprint;
  const newestChangeMs = entries.reduce((newest, entry) => Math.max(newest, entry.mtimeMs), 0);
  if (fingerprint !== previous) {
    const summary = entries.length > 0 ? describeChanges(entries, previous) : 'no changed files in the watched folders';
    log.append({ at, source: 'git', kind: 'changed', summary });
    writeJson(stateFile, { fingerprint });
  }
  return { newestChangeMs };
}

// The watcher writes the time of its last tick here on every tick. The hook reads it.
export function touchHeartbeat(file, at) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, String(at));
}

// The plan watcher has its own file: the activity watcher being alive says nothing about it.
export const planHeartbeat = (root, folder = defaultFolder()) => join(repoFolder(folder, root), 'plan-watcher-heartbeat');

export function readHeartbeat(file) {
  const text = existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
  return /^\d+$/.test(text) ? Number(text) : null;
}
