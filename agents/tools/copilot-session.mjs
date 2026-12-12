// Native Copilot accounting and lifecycle events. No prompts or tool results are retained.
import { closeSync, openSync, readSync, statSync } from 'node:fs';

export function updateSession(text, state = { agents: {} }) {
  for (const line of text.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object') {
      continue;
    }
    if (['session.shutdown', 'session.end'].includes(event.type)) {
      state.ended = true;
    }
    if (!['session.usage_record', 'assistant.turn_start', 'assistant.turn_end', 'assistant.message',
      'subagent.started', 'subagent.completed', 'subagent.failed', 'subagent.cancelled'].includes(event.type)) {
      continue;
    }
    const id = typeof event.agentId === 'string' ? event.agentId : 'main';
    const at = Date.parse(event.timestamp);
    if (!Number.isFinite(at)) {
      continue;
    }
    if (!Object.hasOwn(state.agents, id)) {
      Object.defineProperty(state.agents, id, { enumerable: true, configurable: true, writable: true, value: {
        name: id === 'main' ? 'main' : 'subagent', active: false, startedAt: at, lastAt: at,
        context: null, calls: 0, cacheRead: null, cacheWrite: null, output: null, modelMs: null, sequences: {},
      } });
    }
    const agent = state.agents[id];
    agent.lastAt = Math.max(agent.lastAt, at);
    if (typeof event.data?.agentName === 'string') {
      agent.name = event.data.agentName;
    }
    if (event.type === 'assistant.message') {
      agent.pendingTools = Array.isArray(event.data?.toolRequests) && event.data.toolRequests.length > 0;
    }
    if (['subagent.started', 'assistant.turn_start'].includes(event.type)) {
      agent.active = true;
    } else if (['subagent.completed', 'subagent.failed', 'subagent.cancelled'].includes(event.type)
      || (event.type === 'assistant.turn_end' && !agent.pendingTools)) {
      agent.active = false;
    }
    const usage = event.type === 'session.usage_record' ? event.data?.usage : null;
    if (!usage) {
      continue;
    }
    const { sourceSessionId, sequence } = usage.accounting ?? {};
    if (typeof sourceSessionId === 'string' && Number.isInteger(sequence)) {
      if (sequence <= (Object.hasOwn(agent.sequences, sourceSessionId) ? agent.sequences[sourceSessionId] : -1)) {
        continue;
      }
      Object.defineProperty(agent.sequences, sourceSessionId, { value: sequence, enumerable: true, configurable: true, writable: true });
    }
    agent.calls += 1;
    // Copilot inputTokens already includes cache reads and writes.
    if (Number.isFinite(usage.inputTokens)) {
      agent.context = usage.inputTokens;
    }
    for (const [field, key] of Object.entries({
      cacheRead: 'cacheReadTokens', cacheWrite: 'cacheWriteTokens', output: 'outputTokens', modelMs: 'duration',
    })) {
      if (Number.isFinite(usage[key])) {
        agent[field] = (agent[field] ?? 0) + usage[key];
      }
    }
  }
  return state;
}

// Only the monitor owns this reader. Incomplete UTF-8/JSON lines stay on disk until the next tick.
export function createSessionReader(path) {
  let offset = 0;
  let state = { agents: {} };
  return () => {
    const size = statSync(path, { throwIfNoEntry: false })?.size ?? 0;
    if (size < offset) {
      offset = 0;
      state = { agents: {} };
    }
    if (size <= offset) {
      return state;
    }
    const descriptor = openSync(path, 'r');
    let buffer;
    try {
      buffer = Buffer.alloc(size - offset);
      buffer = buffer.subarray(0, readSync(descriptor, buffer, 0, buffer.length, offset));
    } finally {
      closeSync(descriptor);
    }
    const complete = buffer.lastIndexOf(10) + 1;
    if (complete > 0) {
      updateSession(buffer.subarray(0, complete).toString('utf8'), state);
      offset += complete;
    }
    return state;
  };
}

export function describeAgent(id, agent, now = Date.now()) {
  const value = (number) => number ?? 'unknown';
  const elapsed = Math.max(0, (agent.active ? now : agent.lastAt) - agent.startedAt);
  return `${id === 'main' ? 'main' : `subagent ${id.slice(0, 8)}`} (${agent.name}): context ${value(agent.context)} | calls ${agent.calls} | cache read ${value(agent.cacheRead)} | cache write ${value(agent.cacheWrite)} | output ${value(agent.output)} | model ${value(agent.modelMs)} ms | elapsed ${elapsed} ms`;
}
