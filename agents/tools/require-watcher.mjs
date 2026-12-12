// Keeps the plan watcher on during plan work. Contract: agents/progress.md.
// PreToolUse: refuses to start or resume a subagent that carries out a plan when no watcher is alive.
// Stop: refuses to end the turn while a subagent is still writing and no watcher is alive.
// PreToolUse on file edit tools: the same for changes under src/ or tests/.
// PostToolUse: says so right after any call, when a subagent is working and the watcher is gone.
// It never fails a call by its own error: then it says nothing.
import { readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planHeartbeat, readHeartbeat } from './progress-collectors.mjs';
import { defaultProjectFolder, findTranscripts, subagentFinished } from './subagent-usage.mjs';
import { findActivePlans } from './watch-progress.mjs';
import { readCodexChildren } from './codex-rollouts.mjs';

// Far above the 2 s tick: a loaded machine can delay the watcher for many seconds.
const aliveMs = 60000;
const workingMs = 2 * 60000;
const watchedRoles = ['implementer', 'final-validator'];
const codexDelegation = new Set(['collaborationspawn_agent', 'collaborationfollowup_task']);
const codePath = /^(src|tests)\//;
const codexCodeEdit = (input) => typeof input.tool_input?.command === 'string'
  && input.tool_name === 'apply_patch'
  && input.tool_input.command.split('\n').some((line) => {
    const path = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)\r?$/.exec(line)?.[1];
    return path && codePath.test(relative(input.cwd, resolve(input.toolCwd ?? input.cwd, path)).replaceAll('\\', '/'));
  });

// A subagent cannot start the watcher, so its own edits are never held (its calls carry agent_id).
const changesCode = (input) => ['Edit', 'Write'].includes(input.tool_name)
  && !input.agent_id
  && /^(src|tests)\//.test(relative(input.cwd ?? '.', input.tool_input?.file_path ?? '').replaceAll('\\', '/'));

// A recently written transcript is not enough: a subagent that ended its turn is finished. Unreadable counts as working.
const stillWorking = ({ path }) => {
  try {
    return !subagentFinished(readFileSync(path, 'utf8'));
  } catch {
    return true;
  }
};

const howToStart = (plan) => `Start it first, with Monitor: node agents/tools/watch-progress.mjs ${plan} --subagents (agents/progress.md#when-you-delegate).`;

export function decide(input, { activePlans, beat, subagentWorking, now, adapter = 'claude', startWatcher = () => {} }) {
  if (activePlans.length === 0 || (beat !== null && now - beat <= aliveMs)) {
    return null;
  }
  const start = adapter === 'codex'
    ? activePlans.length === 1
      ? 'The hook starts the watcher. Retry after its first heartbeat (agents/progress.md#when-you-delegate).'
      : 'Select the plan and start its watcher explicitly (agents/progress.md#when-you-delegate).'
    : howToStart(activePlans[0]);
  if (input.hook_event_name === 'PreToolUse') {
    const codexWork = adapter === 'codex' && (codexDelegation.has(input.tool_name) || codexCodeEdit(input));
    const delegates = codexWork
      || changesCode(input)
      || input.tool_name === 'SendMessage'
      || (input.tool_name === 'Agent' && watchedRoles.includes(input.tool_input?.subagent_type));
    if (codexWork && activePlans.length === 1) { startWatcher(activePlans[0]); }
    return delegates
      ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `No plan watcher is running. ${start}` } }
      : null;
  }
  if (input.hook_event_name === 'PostToolUse' && !input.agent_id && subagentWorking()) {
    if (adapter === 'codex' && activePlans.length === 1) { startWatcher(activePlans[0]); }
    return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: `A subagent is working and no plan watcher is running. ${start}` } };
  }
  // stop_hook_active: this turn was already held once. Holding it again could loop.
  if (input.hook_event_name === 'Stop' && !input.stop_hook_active && subagentWorking()) {
    if (adapter === 'codex' && activePlans.length === 1) { startWatcher(activePlans[0]); }
    return { decision: 'block', reason: `A subagent is working and no plan watcher is running. ${start}` };
  }
  return null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}

export function main(adapter = 'claude') {
  try {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const plans = join(root, 'plans');
    const now = Date.now();
    const input = JSON.parse(readFileSync(0, 'utf8'));
    let children;
    const codexChildren = () => children ??= readCodexChildren(input);
    // The repository root, not the folder the session happens to be in, says what is under src/ and tests/.
    const result = decide({ ...input, cwd: root, toolCwd: input.cwd }, {
      activePlans: readdirSync(plans).length > 0 ? findActivePlans(plans).map((path) => `plans/${path.slice(plans.length + 1)}`) : [],
      // Read twice: a read that meets the write in progress gives nothing.
      beat: readHeartbeat(planHeartbeat(root)) ?? readHeartbeat(planHeartbeat(root)),
      subagentWorking: () => adapter === 'codex'
        ? codexChildren().some((child) => child.active)
        : findTranscripts(defaultProjectFolder(root), now - workingMs).some(stillWorking),
      startWatcher: (plan) => {
        const child = spawn(process.execPath, [join(root, 'agents/tools/watch-progress.mjs'), plan, '--timeout-s', '1800'], {
          cwd: root, detached: true, windowsHide: true, stdio: 'ignore',
        });
        child.on('error', (error) => process.stderr.write(`watcher start: ${error.message}\n`));
        child.unref();
      },
      now,
      adapter,
    });
    const measured = adapter === 'codex' && input.hook_event_name === 'Stop'
      ? codexChildren().filter((child) => child.calls > 0) : [];
    const systemMessage = measured.map((child) =>
      `Subagent ${child.id}: input ${child.context ?? 'unknown'}, usage samples ${child.calls}, cached ${child.cache ?? 'unknown'}, output ${child.output ?? 'unknown'}, completed turns ${child.elapsedMs} ms`).join('\n');
    if (result || systemMessage) {
      process.stdout.write(`${JSON.stringify({ ...result, ...(systemMessage ? { systemMessage } : {}) })}\n`);
    }
  } catch (error) {
    process.stderr.write(`watcher hook: ${error.message}\n`);
  }
}
