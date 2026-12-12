// Reports what changed since the last tool call: task-list updates, changed files, and a reminder to start the watcher.
// A PostToolUse hook. It never fails the tool call: errors go to stderr only.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './progress-analyzer.mjs';
import { collectGit, readHeartbeat, runGitStatus } from './progress-collectors.mjs';
import { defaultFolder, maxSummary, openProgressLog, readJson, repoFolder, sessionKey, truncate, writeJson } from './progress-log.mjs';

const recentChangeMs = 30 * 60000;
const reminderEveryMs = 10 * 60000;
const heartbeatMs = 10000;
const quietMs = 5 * 60000;
const maxTitle = 120;

// Each adapter's host reads a different field. The Copilot and Codex lines are kept apart for that reason.
const shapes = {
  claude: (message) => ({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message } }),
  copilot: (message) => ({ additionalContext: message }),
  // Codex shows systemMessage to the author only. The model reads additionalContext.
  codex: (message) => ({ systemMessage: message, hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: message } }),
};

// Tool names and argument shapes are written from memory: not verified.
// Check them with agents/tools/capture-hook-payload.mjs before relying on them.
const taskLists = {
  claude: {
    tool: 'TodoWrite',
    list: 'todos',
    read: (item) => ({ title: item.status === 'in_progress' ? (item.activeForm ?? item.content) : item.content, done: item.status === 'completed', active: item.status === 'in_progress' }),
  },
  codex: {
    tool: 'update_plan',
    list: 'plan',
    read: (item) => ({ title: item.step, done: item.status === 'completed', active: item.status === 'in_progress' }),
  },
  copilot: {
    tool: 'manage_todo_list',
    list: 'todoList',
    read: (item) => ({ title: item.title, done: item.status === 'completed', active: item.status === 'in-progress' }),
  },
};

function parseArguments(value) {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' ? value : null;
}

// Returns a line such as "done 2/5, current: Write tests", or null when the call is not a task-list update.
// Only this summary is stored. The raw arguments are never kept.
export function taskListSummary(adapter, input) {
  const reader = taskLists[adapter];
  if (!reader || (input.tool_name ?? input.toolName) !== reader.tool) {
    return null;
  }
  const list = parseArguments(input.tool_input ?? input.toolArgs)?.[reader.list];
  if (!Array.isArray(list)) {
    return null;
  }
  const items = list.map((item) => reader.read(item ?? {}));
  const done = items.filter((item) => item.done).length;
  const current = items.find((item) => item.active);
  const text = `done ${done}/${items.length}${current ? `, current: ${truncate(current.title ?? '', maxTitle)}` : ''}`;
  return truncate(text, maxSummary);
}

function reminderDue(file, at) {
  const last = readJson(file, {}).reminderAt;
  return last === undefined || at - last >= reminderEveryMs;
}

export function run(input, adapter, options = {}) {
  if (!Object.hasOwn(shapes, adapter)) {
    throw new RangeError(`Unknown progress hook adapter: ${adapter}`);
  }
  const root = resolve(input.root ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  const folder = options.folder ?? defaultFolder();
  const at = (options.now ?? Date.now)();
  const repo = repoFolder(folder, root);
  const key = sessionKey({ sessionId: input.session_id ?? input.sessionId, root, adapter });
  // The watcher started without a session id reads the session of the latest hook call.
  writeJson(join(repo, 'last-session.json'), { key });
  const log = openProgressLog({ folder, key });
  const lines = [];

  const summary = taskListSummary(adapter, input);
  const lastTasks = log.readAll().filter((event) => event.source === 'task-list').at(-1);
  if (summary !== null && summary !== lastTasks?.summary) {
    log.append({ at, source: 'task-list', kind: 'progress', summary });
  }

  let newestChangeMs = 0;
  try {
    newestChangeMs = collectGit({ root, log, stateFile: log.gitStateFile, at, runGit: options.runGit ?? runGitStatus }).newestChangeMs;
  } catch (error) {
    process.stderr.write(`progress hook: ${error.message}\n`);
  }

  const unread = log.readSince(log.loadCursor('hook'));
  if (unread.length > 0) {
    log.saveCursor('hook', unread.at(-1).id);
  }
  lines.push(...unread.map((event) => `${event.source}: ${event.summary}`));

  const beat = readHeartbeat(join(repo, 'heartbeat'));
  const events = [...log.readAll(), ...(beat === null ? [] : [{ source: 'heartbeat', at: new Date(beat).toISOString() }])];
  const watcherDead = analyze({ events, now: at, quietMs, heartbeatMs }).some((signal) => signal.name === 'watcher-dead');
  const reminderFile = join(repo, 'hook-reminder.json');
  if (watcherDead && at - newestChangeMs < recentChangeMs && reminderDue(reminderFile, at)) {
    writeJson(reminderFile, { reminderAt: at });
    lines.push('Files changed in the last 30 min and no watcher is running. Start: node agents/tools/watch-activity.mjs');
  }

  if (lines.length === 0) {
    return null;
  }
  return shapes[adapter](`Progress since the last check:\n${lines.join('\n')}`);
}

// Entry point for the hook commands. A hook must never fail the tool call, so errors go to stderr only.
export function main(adapter) {
  try {
    const text = readFileSync(0, 'utf8');
    const payload = JSON.parse(text.trim() === '' ? '{}' : text);
    // A payload that is not an object carries no session or tool call; the git facts are still worth reporting.
    const input = payload !== null && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const result = run(input, adapter);
    if (result) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    }
  } catch (error) {
    process.stderr.write(`progress hook: ${error.message}\n`);
  }
  process.exitCode = 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}
