// Reports new events from the shared log, and signals such as a quiet tree or a dead watcher. It only reports and starts nothing.
//
// Usage: node agents/tools/watch-activity.mjs [options]
//   (default)        stream: prints events and signals until stopped, or until --timeout-s runs out. Exit 0
//   --wait           exits at the first new event, with a code: 10 event, 13 idle, 14 time limit, 1 error
//   --timeout-s N    time limit in seconds
//   --idle-min N     with --wait: exit 13 once when the last event is N minutes old
//   --interval-ms N  tick, default 5000, at least 100. Each tick reads git, touches the heartbeat and reads the log
//   --session ID     read the log of this session; default is the session the last hook call used, read again on every tick
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from './progress-analyzer.mjs';
import { collectGit, runGitStatus, touchHeartbeat } from './progress-collectors.mjs';
import { defaultFolder, openProgressLog, readJson, repoFolder, sessionKey } from './progress-log.mjs';

export const exitCodes = { change: 10, idle: 13, timeout: 14, error: 1 };
const defaultTickMs = 5000;
// Each tick runs git. A shorter tick would keep a core busy for nothing.
const minimumTickMs = 100;
const quietMs = 5 * 60000;
const heartbeatMs = 10000;
const usage = 'usage: node agents/tools/watch-activity.mjs [--wait] [--timeout-s N] [--idle-min N] [--interval-ms N] [--session ID]';

const clock = (ms) => new Date(ms).toTimeString().slice(0, 8);
const formatEvent = (event) => `${clock(Date.parse(event.at))} ${event.source}: ${event.summary}`;
const defaultSleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function watchActivity({
  log, openLog = () => log, root, heartbeatFile, stateFile,
  wait = false, timeoutMs = Infinity, idleMs = Infinity, intervalMs = defaultTickMs,
  now = Date.now, sleep = defaultSleep, emit = console.log, runGit = runGitStatus, consumer = 'watcher',
}) {
  const started = now();
  const shown = new Set();
  while (true) {
    const time = now();
    // The session can change while the watcher runs (a hook call may start a new one), so the log is resolved on every tick.
    const log = openLog();
    try {
      collectGit({ root, log, stateFile: stateFile ?? log.gitStateFile, at: time, runGit });
    } catch (error) {
      // A failed git call is reported. The next tick tries again, and the time limit still ends a wait.
      emit(`${clock(time)} error: ${error.message}`);
    }
    touchHeartbeat(heartbeatFile, time);

    // Read the cursor again on every tick, so an event written during the sleep is returned, not lost.
    const unread = log.readSince(log.loadCursor(consumer));
    if (unread.length > 0) {
      for (const event of unread) {
        emit(formatEvent(event));
      }
      log.saveCursor(consumer, unread.at(-1).id);
      if (wait) {
        return exitCodes.change;
      }
    }

    // This watcher's own tick stands in for the heartbeat, so a live watcher is never reported dead.
    const all = log.readSince(0);
    const active = analyze({ events: [...all, { source: 'heartbeat', at: new Date(time).toISOString() }], now: time, quietMs, heartbeatMs });
    for (const signal of active) {
      if (!shown.has(signal.name)) {
        shown.add(signal.name);
        emit(`${clock(time)} signal ${signal.name}: ${signal.text}`);
      }
    }
    for (const name of [...shown]) {
      if (!active.some((signal) => signal.name === name)) {
        shown.delete(name);
      }
    }

    if (time - started >= timeoutMs) {
      emit('stopped: time limit reached');
      return wait ? exitCodes.timeout : 0;
    }
    // A blocking loop calls again and again with a time limit shorter than the idle time, so the quiet time is
    // counted from the last event in the log, not from the start of this call. The mark on disk keeps it to one
    // idle exit per quiet stretch; without it every later call would exit 13 at once.
    const lastWork = all.filter((event) => event.source !== 'heartbeat').at(-1);
    const quietSince = lastWork ? Date.parse(lastWork.at) : started;
    const quietId = lastWork?.id ?? 0;
    if (wait && time - quietSince >= idleMs && log.loadIdleMark(consumer) !== quietId) {
      log.saveIdleMark(consumer, quietId);
      emit(`no change for ${Math.round((time - quietSince) / 60000)} min`);
      return exitCodes.idle;
    }
    await sleep(intervalMs);
  }
}

export function parseArguments(argv) {
  const options = { wait: false };
  // A missing value or the next option in its place is an error, not a silent default.
  const value = (index) => (argv[index] === undefined || argv[index].startsWith('--') ? undefined : argv[index]);
  const number = (index) => (value(index) === undefined || value(index).trim() === '' ? Number.NaN : Number(value(index)));
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--wait') {
      options.wait = true;
    } else if (argument === '--timeout-s') {
      index += 1;
      options.timeoutMs = number(index) * 1000;
    } else if (argument === '--idle-min') {
      index += 1;
      options.idleMs = number(index) * 60000;
    } else if (argument === '--interval-ms') {
      index += 1;
      options.intervalMs = number(index);
    } else if (argument === '--session') {
      index += 1;
      if (value(index) === undefined) {
        return { error: `--session needs a value; ${usage}` };
      }
      options.sessionId = value(index);
    } else {
      return { error: `unknown option ${argument}; ${usage}` };
    }
  }
  const numbers = [options.timeoutMs, options.idleMs, options.intervalMs].filter((item) => item !== undefined);
  if (numbers.some((item) => Number.isNaN(item) || item <= 0)) {
    return { error: `numeric options must be positive numbers; ${usage}` };
  }
  if (options.intervalMs !== undefined && options.intervalMs < minimumTickMs) {
    return { error: `--interval-ms must be at least ${minimumTickMs}; ${usage}` };
  }
  return { options };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { options, error } = parseArguments(process.argv.slice(2));
  if (error) {
    console.error(error);
    process.exitCode = exitCodes.error;
  } else {
    try {
      const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
      const folder = defaultFolder();
      const repo = repoFolder(folder, root);
      const { sessionId, ...watch } = options;
      const openLog = () => openProgressLog({
        folder,
        key: sessionId ? sessionKey({ sessionId }) : readJson(join(repo, 'last-session.json'), {}).key ?? sessionKey({ root, adapter: 'default' }),
      });
      process.exitCode = await watchActivity({ ...watch, openLog, root, heartbeatFile: join(repo, 'heartbeat') });
    } catch (failure) {
      console.error(failure.message);
      process.exitCode = exitCodes.error;
    }
  }
}
