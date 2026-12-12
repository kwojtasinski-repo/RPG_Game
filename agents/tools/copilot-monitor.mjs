// One local monitor per Copilot session. Hooks start it; its heartbeat, not another tool's, unlocks work.
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planHeartbeat, touchHeartbeat } from './progress-collectors.mjs';
import { defaultFolder, openProgressLog, readJson, repoFolder, sessionKey, shortHash, truncate, writeJson } from './progress-log.mjs';
import { createSessionReader, describeAgent } from './copilot-session.mjs';
import { watchActivity } from './watch-activity.mjs';
import { watchPlan } from './watch-progress.mjs';

export const heartbeatLimitMs = 60000;
const idleLimitMs = 30 * 60000;
const tickMs = 2000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function monitorLeaseExpired({ ownerPid, lastActivity, now, alive = processAlive }) {
  return ownerPid ? !alive(ownerPid) : now - lastActivity >= idleLimitMs;
}

export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// Resolve the owning CLI once, not on every tick. A dead CLI must not leave an immortal watcher.
export function ownerProcess() {
  try {
    if (process.platform === 'win32') {
      const rows = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress'],
      { encoding: 'utf8', windowsHide: true, timeout: 3000 }));
      let pid = process.ppid;
      for (let depth = 0; depth < 12; depth += 1) {
        const row = rows.find((item) => item.ProcessId === pid);
        if (!row) {
          break;
        }
        if (/^copilot(?:\.exe)?$/i.test(row.Name)) {
          return pid;
        }
        pid = row.ParentProcessId;
      }
    } else {
      let pid = process.ppid;
      for (let depth = 0; depth < 12; depth += 1) {
        const text = execFileSync('ps', ['-p', String(pid), '-o', 'ppid=', '-o', 'comm='], { encoding: 'utf8', timeout: 1000 }).trim();
        const match = /^(\d+)\s+(.+)$/.exec(text);
        if (!match) {
          break;
        }
        if (/copilot/.test(match[2])) {
          return pid;
        }
        pid = Number(match[1]);
      }
    }
  } catch {
    // Session-end and the idle lease still bound the process if ancestry is unavailable.
  }
  return null;
}

export function transcriptFor(sessionId) {
  if (!/^[\w-]+$/.test(sessionId)) {
    throw new Error('Invalid Copilot session id');
  }
  return join(process.env.COPILOT_HOME || join(homedir(), '.copilot'), 'session-state', sessionId, 'events.jsonl');
}

export class CopilotMonitor {
  constructor({ root, sessionId, transcriptPath = transcriptFor(sessionId), plan = null, folder = defaultFolder(),
    now = Date.now, alive = processAlive, owner = ownerProcess, launch = spawn, startupMs = 5000 }) {
    this.root = resolve(root);
    this.sessionId = sessionId;
    this.transcriptPath = transcriptPath;
    this.plan = plan;
    this.now = now;
    this.alive = alive;
    this.owner = owner;
    this.launch = launch;
    this.startupMs = startupMs;
    this.progressFolder = folder;
    this.folder = join(repoFolder(folder, this.root), `copilot-${shortHash(sessionId)}`);
    this.files = Object.fromEntries(['heartbeat', 'request', 'usage', 'cursor', 'ended', 'lock', 'reports']
      .map((name) => [name, join(this.folder, `${name}.json`)]));
    this.files.notifications = join(this.folder, 'notifications.jsonl');
    this.files.stderr = join(this.folder, 'monitor.stderr.log');
  }

  live() {
    const beat = readJson(this.files.heartbeat, {});
    return beat.sessionId === this.sessionId && beat.root === this.root && beat.plan === this.plan
      && this.now() >= beat.at && this.now() - beat.at <= heartbeatLimitMs && this.alive(beat.pid);
  }

  async locked(action) {
    mkdirSync(this.folder, { recursive: true });
    const deadline = Date.now() + this.startupMs + 1000;
    while (true) {
      let descriptor;
      try {
        descriptor = openSync(this.files.lock, 'wx');
        writeFileSync(descriptor, JSON.stringify({ pid: process.pid, at: Date.now() }));
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw error;
        }
        const lock = readJson(this.files.lock, {});
        const age = Date.now() - (lock.at ?? statSync(this.files.lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (age > 10000 && !this.alive(lock.pid)) {
          rmSync(this.files.lock, { force: true });
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error('Monitor startup lock timed out');
        }
        await sleep(25);
        continue;
      }
      try {
        return await action();
      } finally {
        closeSync(descriptor);
        rmSync(this.files.lock, { force: true });
      }
    }
  }

  async ensure() {
    if (this.live()) {
      return true;
    }
    return this.locked(async () => {
      if (this.live()) {
        return true;
      }
      const previous = readJson(this.files.request, {});
      const request = {
        root: this.root, sessionId: this.sessionId, transcriptPath: this.transcriptPath, plan: this.plan,
        progressFolder: this.progressFolder, token: randomUUID(),
        ownerPid: this.alive(previous.ownerPid) ? previous.ownerPid : this.owner(),
      };
      rmSync(this.files.ended, { force: true });
      writeJson(this.files.request, request);
      const stderr = openSync(this.files.stderr, 'a');
      let failure;
      try {
        const child = this.launch(process.execPath, [fileURLToPath(import.meta.url), this.files.request], {
          cwd: this.root, detached: true, windowsHide: true, stdio: ['ignore', 'ignore', stderr],
        });
        child.on('error', (error) => { failure = error; });
        child.unref();
      } finally {
        closeSync(stderr);
      }
      const deadline = Date.now() + this.startupMs;
      do {
        if (failure) {
          throw failure;
        }
        if (this.live()) {
          return true;
        }
        await sleep(25);
      } while (Date.now() < deadline);
      return false;
    });
  }

  notify(message) {
    mkdirSync(this.folder, { recursive: true });
    appendFileSync(this.files.notifications, `${JSON.stringify({ at: this.now(), message: truncate(message, 600) })}\n`);
  }

  async unread() {
    return this.locked(() => {
      const lines = existsSync(this.files.notifications) ? readFileSync(this.files.notifications, 'utf8').trim().split('\n') : [];
      const previous = readJson(this.files.cursor, {}).line ?? 0;
      const start = previous > lines.length ? 0 : previous;
      writeJson(this.files.cursor, { line: lines.length });
      return lines.slice(start).flatMap((line) => {
        try { return [JSON.parse(line).message]; } catch { return []; }
      }).slice(-8);
    });
  }

  stop() {
    writeJson(this.files.ended, { at: this.now() });
  }
}

export async function runMonitor(requestFile) {
  const request = readJson(requestFile, null);
  if (!request) {
    throw new Error('Missing monitor request');
  }
  const { root, sessionId, plan, transcriptPath, token, ownerPid } = request;
  const monitor = new CopilotMonitor({ root, sessionId, plan, transcriptPath, folder: request.progressFolder });
  const read = createSessionReader(transcriptPath);
  const log = openProgressLog({ folder: request.progressFolder, key: sessionKey({ sessionId }) });
  let lastActivity = Date.now();
  let lastSize = -1;
  const reportedSteps = new Map();
  const stopped = new Error('Monitor stopped');
  const tick = async (ms) => {
    if (readJson(requestFile, {}).token !== token || existsSync(monitor.files.ended)) {
      throw stopped;
    }
    const now = Date.now();
    const size = statSync(transcriptPath, { throwIfNoEntry: false })?.size ?? 0;
    if (size !== lastSize) {
      lastActivity = now;
      lastSize = size;
    }
    if (monitorLeaseExpired({ ownerPid, lastActivity, now })) {
      throw stopped;
    }
    const session = read();
    writeJson(monitor.files.usage, session);
    for (const [id, agent] of Object.entries(session.agents)) {
      const step = Math.floor((agent.context ?? 0) / 100000);
      if (step > (reportedSteps.get(id) ?? 0)) {
        monitor.notify(describeAgent(id, agent, now));
      }
      reportedSteps.set(id, step);
    }
    const first = !monitor.live();
    writeJson(monitor.files.heartbeat, { root, sessionId, plan, pid: process.pid, at: now });
    touchHeartbeat(join(repoFolder(request.progressFolder, root), 'heartbeat'), now);
    if (first) {
      monitor.notify(`Monitor ready: pid ${process.pid}, ${plan ? `plan ${plan}` : 'activity'}, session ${sessionId.slice(0, 8)}.`);
    }
    await sleep(ms);
  };
  try {
    if (plan) {
      await watchPlan({
        path: plan, intervalMs: tickMs, emit: (line) => monitor.notify(line), sleep: tick,
        beat: (at) => touchHeartbeat(planHeartbeat(root, request.progressFolder), at),
      });
    }
    await watchActivity({
      root, log, intervalMs: tickMs, heartbeatFile: join(repoFolder(request.progressFolder, root), 'heartbeat'),
      emit: (line) => monitor.notify(line), sleep: tick,
    });
  } catch (error) {
    if (error !== stopped) {
      throw error;
    }
  } finally {
    if (readJson(monitor.files.heartbeat, {}).pid === process.pid) {
      rmSync(monitor.files.heartbeat, { force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMonitor(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
