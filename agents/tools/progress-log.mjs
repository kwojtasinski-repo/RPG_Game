// The event log that the hook and the watcher share: one JSON line per event, one file per session.
// Each event is one appendFileSync call. A reader skips a line it cannot parse, because that line may be still being written.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const sources = ['git', 'task-list', 'heartbeat'];
export const maxSummary = 200;

export function defaultFolder() {
  // The override keeps tests and the payload capture apart from real sessions.
  return process.env.RPG_GAME_PROGRESS_DIR || join(tmpdir(), 'rpg-game-progress');
}

export function shortHash(text) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

// A session id from the hook payload wins. Without one, the repository and the adapter name the session.
export function sessionKey({ sessionId, root, adapter }) {
  return sessionId ? `session:${sessionId}` : `repo:${root}|adapter:${adapter}`;
}

// Files shared by every session of one repository: the heartbeat, the latest session and the reminder time.
export function repoFolder(folder, root) {
  return join(folder, `repo-${shortHash(root)}`);
}

export function truncate(text, max) {
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const readAttempts = 20;

// Another process may be writing the file this moment, and a cursor read as missing would deliver the whole log again.
// So a file that exists but cannot be read or parsed is read again a few times before the fallback is used.
// A rename over the file was measured on Windows and made it worse: readers then fail while the file is replaced.
export function readJson(file, fallback) {
  for (let attempt = 0; attempt < readAttempts; attempt += 1) {
    if (!existsSync(file)) {
      return fallback;
    }
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      // Being written. Read again.
    }
  }
  return fallback;
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value)}\n`);
}

// `at` is milliseconds from the caller's clock. The log never reads the clock itself.
export function openProgressLog({ folder = defaultFolder(), key }) {
  mkdirSync(folder, { recursive: true });
  // The key is hashed, so a session id from a payload can never name a path outside the folder.
  const prefix = `session-${shortHash(key)}`;
  const file = join(folder, `${prefix}.events.jsonl`);
  const cursorFile = (consumer) => join(folder, `${prefix}.cursor-${consumer}.json`);
  const idleFile = (consumer) => join(folder, `${prefix}.idle-${consumer}.json`);
  const readText = () => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const linesOf = (text) => text.split(/\r?\n/).filter((line) => line.trim() !== '');

  function readAll() {
    // The id is the line number, not a stored value: two writers cannot take the same id, because the file order is the only order.
    // A line that cannot be parsed still takes its number, so the ids after it never move.
    return linesOf(readText()).flatMap((line, index) => {
      try {
        return [{ ...JSON.parse(line), id: index + 1 }];
      } catch {
        return [];
      }
    });
  }

  return {
    file,
    // The git fingerprint belongs to the session, so every session's log gets the file facts, not only the first one to see them.
    gitStateFile: join(folder, `${prefix}.git-state.json`),
    readAll,
    append({ at, source, kind, summary }) {
      if (!sources.includes(source)) {
        throw new RangeError(`Unknown event source: ${source}`);
      }
      const text = readText();
      const id = linesOf(text).length + 1;
      const event = { id, at: new Date(at).toISOString(), source, kind, summary: truncate(summary, maxSummary) };
      // A writer that died mid-line left no line end. Without this the new event would be glued to the broken line and lost.
      const start = text === '' || text.endsWith('\n') ? '' : '\n';
      appendFileSync(file, `${start}${JSON.stringify(event)}\n`);
      return event;
    },
    readSince(cursor) {
      return readAll().filter((event) => event.id > cursor);
    },
    loadCursor(consumer) {
      const lastId = readJson(cursorFile(consumer), { lastId: 0 }).lastId ?? 0;
      // A cursor beyond the end means the log was lost or cleaned up. Starting again delivers the new events instead of skipping them.
      return lastId > linesOf(readText()).length ? 0 : lastId;
    },
    saveCursor(consumer, lastId) {
      writeJson(cursorFile(consumer), { lastId });
    },
    // The id of the last work event for which an idle exit was given, or null. It keeps the idle exit to one per quiet stretch.
    loadIdleMark(consumer) {
      return readJson(idleFile(consumer), { eventId: null }).eventId ?? null;
    },
    saveIdleMark(consumer, eventId) {
      writeJson(idleFile(consumer), { eventId });
    },
    reset() {
      for (const name of readdirSync(folder)) {
        if (name.startsWith(`${prefix}.`)) {
          rmSync(join(folder, name));
        }
      }
    },
  };
}
