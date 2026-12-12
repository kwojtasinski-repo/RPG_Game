// Asks an agent, once per set of changes, whether anything is worth remembering.
// It only asks. It cannot judge what matters, so the agent decides.
// All three tools accept the same output. Adapters differ only in how they start this file.
// Any failure allows the stop: a broken hook must never wedge an agent.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The files an agent writes to answer this question. Changing them never asks it again.
export const ignored = ['agents/decisions.md', 'agents/project-state.md'];
// A forced turn costs tokens, so ask at most this often.
const minutesBetweenQuestions = 30;

export const reason = [
  'Before you stop, check once:',
  '1. Did the author correct you, or decide something a future agent must know?',
  '2. Did you learn a fact that is costly to find again?',
  'If yes, add a short entry to agents/decisions.md, using its format.',
  'If no, stop now and write nothing.',
  'Do not mention this check.',
].join('\n');

const sha = (text) => createHash('sha256').update(text).digest('hex');

function git(root, args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

export function fingerprint(root) {
  const exclude = ignored.map((path) => `:(exclude)${path}`);
  const status = git(root, ['status', '--porcelain', '--', '.', ...exclude]);
  if (status.trim() === '') {
    return null;
  }
  return sha(status + git(root, ['diff', 'HEAD', '--', '.', ...exclude]));
}

export function decide({ root, input, env, stateFolder, now = Date.now() }) {
  if (input.stop_hook_active || input.stopHookActive || env.CI || env.GITHUB_ACTIONS || env.AGENT_MEMORY_CHECK === 'off') {
    return null;
  }
  const current = fingerprint(root);
  if (current === null) {
    return null;
  }
  const stateFile = join(stateFolder, `${sha(root).slice(0, 16)}.json`);
  if (existsSync(stateFile)) {
    const last = JSON.parse(readFileSync(stateFile, 'utf8'));
    if (last.fingerprint === current || now - last.askedAt < minutesBetweenQuestions * 60000) {
      return null;
    }
  }
  mkdirSync(stateFolder, { recursive: true });
  writeFileSync(stateFile, JSON.stringify({ fingerprint: current, askedAt: now }));
  return { decision: 'block', reason };
}

export function run() {
  try {
    const text = readFileSync(0, 'utf8');
    const input = text.trim() === '' ? {} : JSON.parse(text);
    const cwd = input.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
    const root = git(cwd, ['rev-parse', '--show-toplevel']).trim();
    const stateFolder = join(tmpdir(), 'agent-memory-check');
    const output = decide({ root, input, env: process.env, stateFolder });
    if (output !== null) {
      console.log(JSON.stringify(output));
    }
  } catch {
    // Allow the stop.
  }
  process.exit(0);
}
