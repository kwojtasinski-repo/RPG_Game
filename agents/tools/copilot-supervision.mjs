// Copilot's native hook adapter calls this shared entry point with the event name.
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CopilotMonitor } from './copilot-monitor.mjs';
import { describeAgent, updateSession } from './copilot-session.mjs';
import { defaultFolder, readJson, repoFolder, shortHash, writeJson } from './progress-log.mjs';
import { parseHeader } from './plan-header.mjs';

const protectedTools = new Set([
  'task', 'Agent', 'Task', 'write_agent', 'SendMessage', 'edit', 'Edit', 'create', 'Write',
  'apply_patch', 'str_replace_editor', 'powershell', 'bash', 'Bash',
]);

export function protectedCall(input) {
  return protectedTools.has(input.toolName ?? input.tool_name);
}

export function sessionFor(root, input, event, folder = defaultFolder()) {
  const raw = input.sessionId ?? input.session_id;
  const base = join(repoFolder(folder, resolve(root)), 'copilot-parents');
  const alias = (id) => join(base, `${shortHash(id)}.json`);
  const sessionId = readJson(alias(raw), {}).sessionId ?? raw;
  const childId = input.agentId ?? input.agent_id;
  if (event === 'subagentStart' && childId) {
    writeJson(alias(childId), { sessionId });
  }
  return sessionId;
}

export async function supervise(event, input, { monitor, previousPlan = null, working = () => false, report = () => [], progress = () => {} }) {
  const childId = input.agentId ?? input.agent_id;
  if (event === 'sessionEnd') {
    if (!childId) {
      monitor.stop();
    }
    return null;
  }
  if (event === 'subagentStop') {
    for (const line of report(childId)) {
      monitor.notify(line);
    }
    return null;
  }
  if (event === 'agentStop' && childId) {
    return null;
  }
  const switching = previousPlan && monitor.plan !== previousPlan && working();
  if (switching) {
    monitor.plan = previousPlan;
  }
  let error;
  let ready = false;
  const wasMissing = !monitor.live();
  try {
    ready = await monitor.ensure();
  } catch (failure) {
    error = failure.message;
  }
  const missing = `No live Copilot monitor. Automatic startup did not complete${error ? `: ${error}` : '.'} Repair the monitor and retry; do not bypass the guard (agents/progress.md#when-you-delegate).`;
  if (event === 'preToolUse') {
    if (switching && protectedCall(input)) {
      return { permissionDecision: 'deny', permissionDecisionReason: 'A child is still using this session\'s previous plan watcher. Finish that round before switching plans, or use a separate session.' };
    }
    return !ready && protectedCall(input)
      ? { permissionDecision: 'deny', permissionDecisionReason: missing }
      : null;
  }
  if (event === 'agentStop') {
    try {
      for (const line of report()) {
        progress(line);
      }
    } catch (failure) {
      progress(`Copilot accounting unavailable: ${failure.message}`);
    }
    const active = working();
    if (active) {
      progress(`A subagent is still working. ${ready ? 'Its Copilot monitor is live.' : missing}`);
    }
    if (!ready && active && !input.stop_hook_active && !input.stopHookActive) {
      return { decision: 'block', reason: `A subagent is working. ${missing}` };
    }
    return null;
  }
  if (event === 'postToolUse' || event === 'postToolUseFailure') {
    const lines = [];
    if (wasMissing && working()) {
      lines.push(`A subagent is working and its monitor was missing. ${ready ? 'The hook restarted it and verified its heartbeat.' : missing}`);
    }
    if (!childId) {
      try {
        lines.push(...await monitor.unread());
      } catch {
        // A broken notification cursor must not hide the warning above.
      }
    }
    return lines.length > 0 ? { additionalContext: lines.join('\n') } : null;
  }
  if (event === 'sessionStart' && !ready) {
    return { additionalContext: missing };
  }
  return null;
}

export function selectPlan(root, input) {
  const folder = resolve(root, 'plans');
  const active = existsSync(folder) ? readdirSync(folder, { recursive: true })
    .filter((name) => name.endsWith('-implementation.md'))
    .map((name) => join(folder, name))
    .filter((file) => parseHeader(readFileSync(file, 'utf8')).Status === 'IN_PROGRESS') : [];
  const args = input.toolArgs ?? input.tool_input;
  const text = JSON.stringify([input.initialPrompt, args]).replaceAll('\\\\', '/');
  const named = active.filter((file) => text.includes(relative(root, file).replaceAll('\\', '/')));
  return named.length === 1 ? named[0] : active.length === 1 ? active[0] : null;
}

export function reportSession(monitor, id, now = Date.now()) {
  const session = existsSync(monitor.transcriptPath) ? updateSession(readFileSync(monitor.transcriptPath, 'utf8')) : { agents: {} };
  const before = readJson(monitor.files.reports, {});
  const lines = [];
  for (const [agentId, agent] of Object.entries(session.agents)) {
    if ((id && id !== agentId) || agent.calls === 0 || agent.calls <= (before[agentId] ?? 0)) {
      continue;
    }
    lines.push(describeAgent(agentId, { ...agent, active: false }, now));
    before[agentId] = agent.calls;
  }
  writeJson(monitor.files.reports, before);
  return lines;
}

export async function main(event) {
  let input;
  try {
    const text = readFileSync(0, 'utf8');
    input = text.trim() ? JSON.parse(text) : {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Error('Hook payload is not an object');
    }
    const rawSessionId = input.sessionId ?? input.session_id;
    if (typeof rawSessionId !== 'string' || !rawSessionId) {
      throw new Error('Hook payload has no session id');
    }
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const sessionId = sessionFor(root, input, event);
    const monitor = new CopilotMonitor({ root, sessionId });
    const previousPlan = readJson(monitor.files.request, {}).plan ?? null;
    monitor.plan = selectPlan(root, input) ?? previousPlan;
    if (rawSessionId !== sessionId) {
      input.agentId ??= rawSessionId;
    }
    const working = () => {
      const state = existsSync(monitor.transcriptPath)
        ? updateSession(readFileSync(monitor.transcriptPath, 'utf8')) : readJson(monitor.files.usage, { agents: {} });
      return Object.entries(state.agents).some(([id, agent]) => id !== 'main' && agent.active);
    };
    const output = await supervise(event, input, {
      monitor, previousPlan, working,
      report: (id) => reportSession(monitor, id),
      progress: (message) => console.log(JSON.stringify({ type: 'progress', message })),
    });
    if (output) {
      console.log(JSON.stringify(output));
    }
    try {
      appendFileSync(resolve(monitor.folder, 'hooks.jsonl'), `${JSON.stringify({
        event, at: Date.now(), tool: input.toolName ?? input.tool_name, child: input.agentId ?? input.agent_id,
        ready: monitor.live(), decision: output?.permissionDecision ?? output?.decision,
      })}\n`);
    } catch {
      // An unavailable audit directory must not suppress a denial or stop decision.
    }
  } catch (error) {
    if (event === 'preToolUse' && (!input || protectedCall(input))) {
      console.log(JSON.stringify({ permissionDecision: 'deny', permissionDecisionReason: `Copilot monitor check failed: ${error.message}` }));
    } else {
      console.error(`Copilot monitor: ${error.message}`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'status') {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const folder = repoFolder(defaultFolder(), root);
    const ids = process.argv[3] ? [process.argv[3]] : (existsSync(folder) ? readdirSync(folder) : [])
      .filter((name) => name.startsWith('copilot-'))
      .map((name) => readJson(join(folder, name, 'request.json'), {}).sessionId).filter(Boolean);
    const sessions = ids.map((sessionId) => {
      const monitor = new CopilotMonitor({ root, sessionId });
      monitor.plan = readJson(monitor.files.request, {}).plan ?? null;
      const session = readJson(monitor.files.usage, { agents: {} });
      return {
        sessionId, live: monitor.live(), heartbeat: readJson(monitor.files.heartbeat, null),
        usage: Object.entries(session.agents).map(([id, agent]) => describeAgent(id, agent)),
      };
    });
    console.log(JSON.stringify({ sessions }));
    process.exitCode = sessions.some((session) => session.live) ? 0 : 1;
  } else {
    await main(process.argv[2]);
  }
}
