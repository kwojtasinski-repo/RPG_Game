import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function readCodexChild(text, parentId) {
  const rows = text.split('\n').flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const meta = rows.find((row) => row.type === 'session_meta')?.payload;
  if (!parentId || meta?.parent_thread_id !== parentId || !meta.source?.subagent?.thread_spawn) {
    return null;
  }
  let active = false;
  let started;
  let elapsedMs = 0;
  let calls = 0;
  let usage;
  let context;
  for (const row of rows) {
    if (row.type !== 'event_msg') { continue; }
    const event = row.payload;
    if (event.type === 'task_started') {
      active = true;
      started = Date.parse(row.timestamp);
    } else if (['task_complete', 'turn_aborted'].includes(event.type)) {
      active = false;
      elapsedMs += Math.max(0, Date.parse(row.timestamp) - started) || 0;
    } else if (event.type === 'token_count' && event.info?.total_token_usage) {
      const current = event.info.total_token_usage;
      if (!usage || current.total_tokens > usage.total_tokens) { calls += 1; }
      usage = current;
      context = event.info.last_token_usage?.input_tokens;
    }
  }
  return { id: meta.id, active, elapsedMs, calls, context, cache: usage?.cached_input_tokens, output: usage?.output_tokens };
}

export function readCodexChildren(input) {
  if (typeof input.transcript_path !== 'string' || !input.transcript_path) { return []; }
  const folder = dirname(resolve(input.transcript_path));
  try {
    return readdirSync(folder).filter((name) => /^rollout-.*\.jsonl$/.test(name)).flatMap((name) => {
      try {
        const path = join(folder, name);
        const child = readCodexChild(readFileSync(path, 'utf8'), input.session_id);
        return child ? [child] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}
