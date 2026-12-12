// Watches the header of a plan and prints one line when Status, Progress, Blockers or Now change.
// It only notifies. It never starts another agent. Contract: agents/progress.md.
//
// Usage: node agents/tools/watch-progress.mjs [plan] [options]
//   no plan          watches the one plan in plans/ whose Status is IN_PROGRESS; with none or several it lists them and exits 1
//   --plans N        the folder to look in, default plans/ of this repository
//   (default)        stream mode: runs until stopped, or until Status becomes READY_FOR_VALIDATION. Exit 0 at the end
//   --wait           blocking mode: exits at the first change, with a code that says why (10 change, 11 blockers, 12 ready, 13 idle, 14 time limit)
//   --timeout-s N    stop after N seconds
//   --idle-min N     blocking: exit 13 after N minutes without a change. Stream: print a reminder every N minutes
//   --interval-ms N  poll interval, default 2000
//   --subagents      also print a line each time a Claude Code subagent's context grows by another 100k (subagent-usage.mjs)
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasBlockers, headerKeys, parseHeader } from './plan-header.mjs';
import { planHeartbeat, touchHeartbeat } from './progress-collectors.mjs';
import { createUsageReporter } from './subagent-usage.mjs';

export const exitCodes = { change: 10, blockers: 11, ready: 12, idle: 13, timeout: 14, error: 1 };
const maxValue = 160;

function shorten(value) {
  return value.length > maxValue ? `${value.slice(0, maxValue - 1)}…` : value;
}

function describe(header, at) {
  const fields = headerKeys.map((key) => `${key}=${shorten(header[key] || '-')}`).join(' | ');
  return `${at.toTimeString().slice(0, 8)} ${fields}`;
}

const changed = (before, after) => headerKeys.some((key) => before[key] !== after[key]);
const handoffStates = new Set(['READY_FOR_VALIDATION', 'PASS', 'CHANGES_REQUESTED']);

export async function watchPlan({ path, wait = false, intervalMs = 2000, timeoutMs = Infinity, idleMs = Infinity, emit = console.log, sleep = (ms) => new Promise((done) => setTimeout(done, ms)), now = Date.now, usageLines = () => [], beat = () => {} }) {
  const read = () => parseHeader(readFileSync(path, 'utf8'));
  let last;
  try {
    last = read();
  } catch (error) {
    emit(`cannot read ${path}: ${error.code ?? error.message}`);
    return exitCodes.error;
  }
  emit(describe(last, new Date(now())));
  if (handoffStates.has(last.Status)) return wait ? exitCodes.ready : 0;
  if (wait && hasBlockers(last)) return exitCodes.blockers;
  const started = now();
  let lastChange = started;
  let reminded = started;
  while (true) {
    beat(now());
    await sleep(intervalMs);
    const time = now();
    // Subagent weight is information only: it never ends a wait and does not count as a change of the plan.
    for (const line of usageLines()) {
      emit(line);
    }
    let current = last;
    try {
      current = read();
    } catch {
      // The file may be mid-save. Keep the last state and try again.
    }
    if (changed(last, current)) {
      last = current;
      lastChange = time;
      reminded = time;
      emit(describe(current, new Date(time)));
      if (hasBlockers(current)) {
        if (wait) {
          return exitCodes.blockers;
        }
      } else if (handoffStates.has(current.Status)) {
        return wait ? exitCodes.ready : 0;
      }
      if (wait) {
        return exitCodes.change;
      }
    }
    if (time - started >= timeoutMs) {
      emit('stopped: time limit reached');
      return wait ? exitCodes.timeout : 0;
    }
    if (time - lastChange >= idleMs) {
      if (wait) {
        emit(`no change for ${Math.round(idleMs / 60000)} min`);
        return exitCodes.idle;
      }
      if (time - reminded >= idleMs) {
        reminded = time;
        emit(`${new Date(time).toTimeString().slice(0, 8)} no change for ${Math.round((time - lastChange) / 60000)} min`);
      }
    }
  }
}

// The plan whose Status is IN_PROGRESS. Used when the author gives no path.
export function findActivePlans(folder) {
  return readdirSync(folder)
    .filter((name) => name.endsWith('-implementation.md'))
    .map((name) => join(folder, name))
    .filter((path) => parseHeader(readFileSync(path, 'utf8')).Status === 'IN_PROGRESS');
}

function parseArguments(argv) {
  const options = { path: undefined, wait: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--wait') {
      options.wait = true;
    } else if (argument === '--subagents') {
      options.subagents = true;
    } else if (argument === '--timeout-s') {
      options.timeoutMs = Number(argv[++index]) * 1000;
    } else if (argument === '--idle-min') {
      options.idleMs = Number(argv[++index]) * 60000;
    } else if (argument === '--plans') {
      options.plans = resolve(argv[++index]);
    } else if (argument === '--interval-ms') {
      options.intervalMs = Number(argv[++index]);
    } else if (argument.startsWith('--')) {
      return { error: `unknown option ${argument}` };
    } else {
      options.path = resolve(argument);
    }
  }
  const numbers = [options.timeoutMs, options.idleMs, options.intervalMs].filter((value) => value !== undefined);
  if (numbers.some((value) => Number.isNaN(value) || value <= 0)) {
    return { error: 'usage: node agents/tools/watch-progress.mjs [plan] [--wait] [--timeout-s N] [--idle-min N] [--interval-ms N]' };
  }
  return { options };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { options, error } = parseArguments(process.argv.slice(2));
  if (error) {
    console.error(error);
    process.exitCode = exitCodes.error;
  } else {
    const { plans = resolve(dirname(fileURLToPath(import.meta.url)), '../../plans'), subagents, ...watch } = options;
    if (subagents) {
      watch.usageLines = createUsageReporter();
    }
    if (!watch.path) {
      const active = findActivePlans(plans);
      if (active.length !== 1) {
        console.error(active.length === 0 ? 'no plan has Status: IN_PROGRESS; give the path of a plan' : ['several plans are IN_PROGRESS; give one of:', ...active].join('\n'));
        process.exitCode = exitCodes.error;
        process.exit();
      }
      watch.path = active[0];
    }
    const heartbeat = planHeartbeat(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
    watch.beat = (time) => touchHeartbeat(heartbeat, time);
    process.exitCode = await watchPlan(watch);
  }
}
