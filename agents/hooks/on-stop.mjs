// Runs when an agent ends its turn, in all three tools.
// It runs locally and costs no tokens, unless it has something to say.
// Only a forced turn costs tokens, so it is rare: code changes never force one, and the same problem is raised once.
// Any failure allows the stop: a broken hook must never wedge an agent.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, checkLinks as checkDocs } from '../setup.mjs';
import { decide, ignored } from './memory-check.mjs';

const shown = 10;
const setupPaths = ['AGENTS.md', 'CLAUDE.md', 'agents/', 'plans/', '.claude/', '.github/', '.agents/', '.codex/'];

export function setupReason(problems) {
  const list = problems.slice(0, shown).map((problem) => `- ${problem}`).join('\n');
  return `The agent setup or docs are incomplete:\n${list}\n\nUse agents/README.md to fix the affected files.`;
}

export function changedFiles(root) {
  const status = execFileSync('git', ['-C', root, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return status.split('\n').filter(Boolean).map((line) => line.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, ''));
}

export function decideStop({ root, input, env, stateFolder, now = Date.now(), runCheck = check, runDocs = checkDocs, changed = changedFiles(root) }) {
  if (input.stop_hook_active || input.stopHookActive || env.CI || env.GITHUB_ACTIONS || env.AGENT_STOP_HOOK === 'off') {
    return null;
  }
  const setupChanged = changed.some((file) => !ignored.includes(file) && setupPaths.some((path) => file === path || file.startsWith(path)));
  const docs = changed.filter((file) => file.startsWith('docs/') && file.endsWith('.md'));
  const problems = [...(setupChanged ? runCheck(root) : []), ...runDocs(root, docs)];
  if (problems.length > 0) {
    return firstTime(root, stateFolder, problems) ? { decision: 'block', reason: setupReason(problems) } : null;
  }
  rmSync(problemsFile(root, stateFolder), { force: true });
  return setupChanged || docs.length > 0 ? decide({ root, input, env, stateFolder, now }) : null;
}

function problemsFile(root, stateFolder) {
  const name = createHash('sha256').update(root).digest('hex').slice(0, 16);
  return join(stateFolder, `${name}-problems.txt`);
}

function firstTime(root, stateFolder, problems) {
  const stateFile = problemsFile(root, stateFolder);
  const current = problems.join('\n');
  if (existsSync(stateFile) && readFileSync(stateFile, 'utf8') === current) {
    return false;
  }
  mkdirSync(stateFolder, { recursive: true });
  writeFileSync(stateFile, current);
  return true;
}

// VS Code Local reads a block only inside hookSpecificOutput. The Copilot adapter sends both shapes.
export function toOutput(result, tool) {
  if (tool !== 'copilot') {
    return result;
  }
  return { ...result, hookSpecificOutput: { hookEventName: 'Stop', ...result } };
}

export function run(tool = 'default') {
  try {
    const text = readFileSync(0, 'utf8');
    const input = text.trim() === '' ? {} : JSON.parse(text);
    const cwd = input.cwd ?? process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
    const root = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const output = decideStop({ root, input, env: process.env, stateFolder: join(tmpdir(), 'agent-stop-hook', tool) });
    if (output !== null) {
      console.log(JSON.stringify(toOutput(output, tool)));
    }
  } catch {
    // Allow the stop.
  }
  process.exit(0);
}
