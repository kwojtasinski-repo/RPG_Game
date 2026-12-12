// Reads the event log and names what looks wrong. Pure: the time comes in as an argument, nothing is read from disk.
// Events are { at (ISO text), source, ... }. Heartbeat events are the only ones that do not count as work.

const minutes = (ms) => Math.round(ms / 60000);
const timeOf = (event) => Date.parse(event.at);
const latest = (events) => events.reduce((newest, event) => Math.max(newest, timeOf(event)), -Infinity);

export function analyze({ events, now, quietMs, heartbeatMs }) {
  const signals = [];
  const work = events.filter((event) => event.source !== 'heartbeat');

  const lastWork = latest(work);
  if (work.length > 0 && now - lastWork >= quietMs) {
    signals.push({ name: 'quiet', text: `no change for ${minutes(now - lastWork)} min` });
  }

  const tasks = work.filter((event) => event.source === 'task-list');
  if (tasks.length > 0) {
    const lastTask = latest(tasks);
    // The task list says work moved on, but no file changed after that.
    const filesSince = work.some((event) => event.source === 'git' && timeOf(event) >= lastTask);
    if (!filesSince && now - lastTask >= quietMs) {
      signals.push({ name: 'declared-without-files', text: 'the task list moved, but no file changed after it' });
    }
  }

  // No heartbeat at all counts as dead, because latest() of nothing is -Infinity.
  const lastBeat = latest(events.filter((event) => event.source === 'heartbeat'));
  if (now - lastBeat > heartbeatMs) {
    signals.push({ name: 'watcher-dead', text: 'no watcher heartbeat' });
  }

  return signals;
}
