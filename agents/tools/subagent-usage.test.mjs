import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createUsageReporter, parseUsage, subagentFinished } from './subagent-usage.mjs';

const answer = (id, context) => JSON.stringify({
  type: 'assistant',
  timestamp: '2026-12-05T10:00:00Z',
  message: { id, usage: { input_tokens: 1, cache_read_input_tokens: context - 1, output_tokens: 10 } },
});
const endTurn = JSON.stringify({ type: 'assistant', message: { id: 'z', stop_reason: 'end_turn' } });
const toolUse = JSON.stringify({ type: 'assistant', message: { id: 'y', stop_reason: 'tool_use' } });
const toolResult = JSON.stringify({ type: 'user', message: { role: 'user', content: [] } });
const endsTurn = JSON.stringify({ type: 'user', toolEndsTurn: true, message: { role: 'user', content: [] } });
const other = JSON.stringify({ type: 'system', subtype: 'info' });

function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'subagent-usage-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const subagents = join(folder, 'session', 'subagents');
  mkdirSync(subagents, { recursive: true });
  const file = join(subagents, 'agent-abcdef123456.jsonl');
  let seconds = 1000;
  // A set modification time: two writes in one test must never look like the same state of the file.
  const write = (...lines) => {
    writeFileSync(file, lines.join('\n'));
    seconds += 1;
    utimesSync(file, seconds, seconds);
  };
  return { folder, write, report: createUsageReporter({ folder, now: () => 0 }) };
}

test('parseUsage_RepeatedMessageIdAndBrokenLine_ShouldCountEachAnswerOnce', () => {
  const usage = parseUsage([answer('a', 50), answer('a', 50), answer('b', 70), '{"half'].join('\n'));
  assert.deepEqual({ context: usage.context, calls: usage.calls, output: usage.output }, { context: 70, calls: 2, output: 20 });
});

test('parseUsage_NoModelAnswer_ShouldGiveNull', () => {
  assert.equal(parseUsage('{"type":"user"}'), null);
});

test('subagentFinished_LastUserEntryEndsTheTurn_ShouldBeFinished', () => {
  assert.equal(subagentFinished([toolUse, endsTurn, other].join('\n')), true);
});

test('subagentFinished_LastAssistantEntryIsEndTurn_ShouldBeFinished', () => {
  assert.equal(subagentFinished([toolUse, endTurn, other, '{"half'].join('\n')), true);
});

test('subagentFinished_EndsInToolUse_ShouldBeWorking', () => {
  assert.equal(subagentFinished([endTurn, toolResult, toolUse].join('\n')), false);
});

test('subagentFinished_ResumedAfterEndTurn_ShouldBeWorking', () => {
  assert.equal(subagentFinished([endTurn, toolResult].join('\n')), false);
});

test('subagentFinished_EmptyOrNoTurnEntries_ShouldBeWorking', () => {
  assert.equal(subagentFinished(''), false);
  assert.equal(subagentFinished(other), false);
});

test('reporter_ContextBelowTheFirstStep_ShouldSayNothing', (t) => {
  const { write, report } = setup(t);
  write(answer('a', 99000));
  assert.deepEqual(report(), []);
});

test('reporter_ContextReachesANewStep_ShouldReportItOnce', (t) => {
  const { write, report } = setup(t);
  write(answer('a', 120000));
  const first = report();
  write(answer('a', 120000), answer('b', 150000));
  const sameStep = report();
  write(answer('a', 120000), answer('b', 210000));
  const nextStep = report();
  assert.match(first[0], /^subagent abcdef12: context 120k \| calls 1 /);
  assert.deepEqual(sameStep, []);
  assert.match(nextStep[0], /context 210k \| calls 2 /);
});
