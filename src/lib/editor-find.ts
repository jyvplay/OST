/** Literal, non-overlapping Editor find/replace. Offsets are UTF-16 offsets in
 * the original document, never offsets into a case-converted copy. */
export interface FindMatch { index: number; line: number; column: number; length: number }
export const EDITOR_FIND_LIMIT = 10_000;

export function findMatches(text: string, query: string, caseSensitive = false): FindMatch[] {
  if (!query) throw new Error("Type something to find first");
  // Unicode simple case folding in RegExp preserves original match offsets.
  // It deliberately does not implement multi-character folds such as ß -> ss.
  // Escaping makes every query literal, including regex metacharacters.
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(pattern, caseSensitive ? "gu" : "giu");
  const out: FindMatch[] = [];
  let line = 1, lineStart = 0, scanned = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (out.length === EDITOR_FIND_LIMIT) throw new Error(`More than ${EDITOR_FIND_LIMIT} matches; narrow the search before replacing`);
    // Each prefix is scanned at most once, including text between matches.
    for (let i = scanned; i < match.index; i++) {
      if (text.charCodeAt(i) === 10) { line++; lineStart = i + 1; }
    }
    scanned = match.index;
    out.push({ index: match.index, line, column: match.index - lineStart + 1, length: match[0].length });
  }
  return out;
}

export function replaceAll(text: string, query: string, replacement: string, caseSensitive = false): { text: string; count: number } {
  const matches = findMatches(text, query, caseSensitive);
  if (!matches.length) return { text, count: 0 };
  const parts: string[] = [];
  let cursor = 0;
  for (const m of matches) {
    parts.push(text.slice(cursor, m.index), replacement);
    cursor = m.index + m.length;
  }
  parts.push(text.slice(cursor));
  return { text: parts.join(""), count: matches.length };
}

/** Replace an exactly selected match; otherwise retain the historical first-match
 * behavior. The caller can restore the returned caret after updating its buffer. */
export function replaceSelectedOrFirst(text: string, query: string, replacement: string, start: number, end: number, caseSensitive = false): { text: string; count: number; index: number; caret: number } {
  const matches = findMatches(text, query, caseSensitive);
  if (!matches.length) return { text, count: 0, index: 0, caret: start };
  const selected = matches.findIndex((m) => m.index === start && m.index + m.length === end);
  const index = selected < 0 ? 0 : selected;
  const match = matches[index];
  return { text: text.slice(0, match.index) + replacement + text.slice(match.index + match.length), count: matches.length, index: index + 1, caret: match.index + replacement.length };
}

/** Replace only the nth match (1-based, as shown in the find bar). */
export function replaceOne(text: string, query: string, replacement: string, n: number, caseSensitive = false): { text: string; count: number } {
  const matches = findMatches(text, query, caseSensitive);
  const m = matches[n - 1];
  if (!m) return { text, count: 0 };
  return { text: text.slice(0, m.index) + replacement + text.slice(m.index + m.length), count: matches.length };
}
