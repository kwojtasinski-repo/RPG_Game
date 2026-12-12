// Says how heavy each Claude Code subagent session is, from the transcript it writes. It only reads and starts nothing.
// The transcript format is internal to Claude Code and not documented: a change there shows up as "no subagent".
//
// Usage: node agents/tools/subagent-usage.mjs [--minutes N] [--dir FOLDER]
//   --minutes N    only transcripts written in the last N minutes, default 60
//   --dir FOLDER   where to look, default the Claude Code folder of this repository
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function defaultProjectFolder(root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), home = homedir()) {
  return join(home, '.claude', 'projects', root.replace(/[^a-zA-Z0-9]/g, '-'));
}

// One model answer is written as several lines with the same message id, so usage is counted once per id.
export function parseUsage(text) {
  const answers = new Map();
  let first;
  let last;
  for (const line of text.split('\n')) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const time = Date.parse(entry?.timestamp);
    if (!Number.isNaN(time)) {
      first ??= time;
      last = time;
    }
    if (entry?.type === 'assistant' && entry.message?.usage) {
      answers.set(entry.message.id, entry.message.usage);
    }
  }
  if (answers.size === 0) {
    return null;
  }
  const usages = [...answers.values()];
  const latest = usages.at(-1);
  return {
    context: (latest.input_tokens ?? 0) + (latest.cache_read_input_tokens ?? 0) + (latest.cache_creation_input_tokens ?? 0),
    calls: usages.length,
    cacheRead: usages.reduce((sum, usage) => sum + (usage.cache_read_input_tokens ?? 0), 0),
    output: usages.reduce((sum, usage) => sum + (usage.output_tokens ?? 0), 0),
    // From the first line to the last, so the pauses between two rounds of a resumed agent count too.
    ageMs: first === undefined ? 0 : last - first,
  };
}

// Transcripts lie in <project>/<session>/subagents/agent-<id>.jsonl.
export function findTranscripts(folder, sinceMs) {
  const list = (path) => {
    try {
      return readdirSync(path);
    } catch {
      return [];
    }
  };
  return list(folder).flatMap((session) => {
    const subagents = join(folder, session, 'subagents');
    return list(subagents)
      .filter((name) => name.startsWith('agent-') && name.endsWith('.jsonl'))
      .map((name) => ({ path: join(subagents, name), modifiedMs: statSync(join(subagents, name), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
      .filter((file) => file.modifiedMs >= sinceMs);
  });
}

// A subagent is finished when its last user or assistant entry ends the turn. Other entry types say nothing about that.
// A resumed agent appends a new user entry, so it reads as working again. An empty transcript is working.
export function subagentFinished(text) {
  let last;
  for (const line of text.split('\n')) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (entry?.type === 'user' || entry?.type === 'assistant') {
      last = entry;
    }
  }
  if (last === undefined) {
    return false;
  }
  return last.type === 'user' ? last.toolEndsTurn === true : last.message?.stop_reason === 'end_turn';
}

const thousands = (value) => `${Math.round(value / 1000)}k`;

export function describeUsage(path, usage) {
  const id = basename(path, '.jsonl').replace(/^agent-/, '').slice(0, 8);
  return `subagent ${id}: context ${thousands(usage.context)} | calls ${usage.calls} | cache read ${thousands(usage.cacheRead)} | output ${thousands(usage.output)} | age ${Math.round(usage.ageMs / 60000)} min`;
}

// Returns a function that gives the lines for subagents whose context reached a new step since its last call.
// A step is not a limit: the caller judges whether the session is too heavy for what it delivers.
export function createUsageReporter({ folder = defaultProjectFolder(), stepTokens = 100000, recentMs = 10 * 60000, now = Date.now } = {}) {
  const seen = new Map();
  return () => findTranscripts(folder, now() - recentMs).flatMap(({ path, modifiedMs }) => {
    const before = seen.get(path) ?? { modifiedMs: 0, step: 0 };
    if (before.modifiedMs === modifiedMs) {
      return [];
    }
    let usage;
    try {
      usage = parseUsage(readFileSync(path, 'utf8'));
    } catch {
      return [];
    }
    const step = usage ? Math.floor(usage.context / stepTokens) : 0;
    seen.set(path, { modifiedMs, step });
    return step > before.step ? [describeUsage(path, usage)] : [];
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argument = (name) => {
    const index = process.argv.indexOf(name);
    return index < 0 ? undefined : process.argv[index + 1];
  };
  const minutes = Number(argument('--minutes') ?? 60);
  const files = findTranscripts(argument('--dir') ?? defaultProjectFolder(), Date.now() - minutes * 60000);
  const lines = files.flatMap(({ path }) => {
    const usage = parseUsage(readFileSync(path, 'utf8'));
    return usage ? [describeUsage(path, usage)] : [];
  });
  console.log(lines.length > 0 ? lines.join('\n') : `no subagent transcript written in the last ${minutes} min`);
}
