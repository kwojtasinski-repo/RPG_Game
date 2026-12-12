// The header of a plan: the lines before the first blank line.
// The watcher and the check both read it here, so the format has one home (agents/progress.md).

export const maxHeaderLines = 6;
export const headerKeys = ['Status', 'Progress', 'Blockers', 'Now'];

// "N/M done" or "N/M done: <name>", or "phase <name>, <what now>".
export const progressPattern = /^(\d+)\/(\d+) done(: .+)?$|^phase [^,]+, .+$/;

export function headerLines(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const end = lines.findIndex((line) => line.trim() === '');
  return end === -1 ? lines : lines.slice(0, end);
}

export function parseHeader(text) {
  const values = Object.fromEntries(headerKeys.map((key) => [key, '']));
  for (const line of headerLines(text)) {
    const match = /^(Status|Progress|Blockers|Now):\s*(.*)$/.exec(line);
    if (match) {
      values[match[1]] = match[2].trim();
    }
  }
  return values;
}

// "none", "None." and "none, superseded" mean no blocker. An empty value counts as none too.
export function hasBlockers(header) {
  return !/^(none\b.*|-|)$/i.test(header.Blockers);
}
