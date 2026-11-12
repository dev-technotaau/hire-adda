/**
 * Search highlighting: the words a search matched, marked in what a result
 * shows.
 *
 * The server marks them (OpenSearch's highlighter, backend
 * services/search.service.ts `highlightFor`): each result carries
 * `_highlight`, a field's text HTML-escaped with `<mark>…</mark>` around the
 * matched words, typos, synonyms and stems included ("developers" for
 * "developer", "JavaScript" for "js"). Only `<mark>` is markup there; it is
 * read as text, never set as HTML.
 *
 * Where the server marked nothing (a field shown differently from how it's
 * indexed, a list that didn't come from a search), the words typed are
 * marked where a word starts with them: "dev" marks "Developer", never the
 * "dev" inside "Webdev".
 */

/** A piece of shown text, marked or not. */
export interface MarkedPart {
  text: string;
  marked: boolean;
}

/** What the server marked in a result: each field's fragments. */
export type SearchHighlights = Record<string, string[] | undefined>;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

/** The text of an HTML-escaped fragment (the highlighter's `html` encoder). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const MARK_TAG = /<\/?mark>/gi;

/** A fragment's text without its marks. */
export function plainOf(fragment: string): string {
  return decodeEntities(fragment.replace(MARK_TAG, ''));
}

/**
 * A server fragment as parts: the words in `<mark>` marked, the rest plain.
 * A stray or unclosed tag is dropped, never shown.
 */
export function parseMarked(fragment: string): MarkedPart[] {
  const parts: MarkedPart[] = [];
  const re = /<mark>([\s\S]*?)<\/mark>/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  const push = (raw: string, marked: boolean) => {
    const text = decodeEntities(raw.replace(MARK_TAG, ''));
    if (!text) return;
    const prev = parts[parts.length - 1];
    // Neighbouring marks read as one ("<mark>full</mark> <mark>stack</mark>")
    if (prev && prev.marked === marked) prev.text += text;
    else parts.push({ text, marked });
  };
  while ((m = re.exec(fragment))) {
    if (m.index > last) push(fragment.slice(last, m.index), false);
    push(m[1], true);
    last = re.lastIndex;
  }
  if (last < fragment.length) push(fragment.slice(last), false);
  // "<mark>full</mark> <mark>stack</mark>": the space between joins the mark
  for (let i = 1; i < parts.length - 1; i++) {
    if (!parts[i].marked && parts[i - 1].marked && parts[i + 1].marked && !parts[i].text.trim()) {
      parts[i - 1].text += parts[i].text + parts[i + 1].text;
      parts.splice(i, 2);
      i--;
    }
  }
  return parts;
}

const normalise = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** Whether a fragment shows the same text as `text` (so its marks fit it). */
export function sameText(fragment: string, text: string): boolean {
  return normalise(plainOf(fragment)) === normalise(text);
}

/** Whether any part is marked. */
export const hasMarks = (parts: MarkedPart[] | null | undefined) =>
  Boolean(parts?.some((p) => p.marked));

/**
 * The words of a search worth marking: operators, excluded words
 * ("-php", "NOT php") and quotes out; one-letter words only when they're a
 * name of something ("c", "r" aren't marked; "c#" and "c++" are).
 */
export function searchTerms(query: string | null | undefined): string[] {
  if (!query) return [];
  const terms: string[] = [];
  // "field:value" (value quoted or not) stays one token, as the search reads it
  const tokens =
    query.replace(/[“”„″]/g, '"').match(/[+-]?[A-Za-z][A-Za-z_]{1,19}:"[^"]*"|[+-]?"[^"]*"|\S+/g) ??
    [];
  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i];
    if (token === 'AND' || token === 'OR') continue;
    if (token === 'NOT') {
      i++;
      continue;
    }
    if (token.startsWith('-') && token.length > 1) continue;
    // "skill:react" marks "react"
    const fielded = token.match(/^\+?[A-Za-z][A-Za-z_]{1,19}:(.+)$/);
    if (fielded) token = fielded[1];
    const value = token.replace(/^\+/, '').replace(/"/g, '').trim();
    for (const word of value.split(/[\s,;/|]+/)) {
      const clean = word.replace(/^[^\p{L}\p{N}.#+]+|[^\p{L}\p{N}#+]+$/gu, '');
      if (clean.length >= 2 || /[#+]/.test(clean)) terms.push(clean);
    }
  }
  // Longest first, so "javascript" is marked whole before "java" could be
  return [...new Set(terms.map((t) => t.toLowerCase()))].sort((a, b) => b.length - a.length);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Lower case without accents ("Résumé" → "resume"), one character for one,
 * so a match's offsets are those of the text as shown.
 */
function foldForMatch(text: string): string {
  let out = '';
  for (const ch of text) {
    const folded = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const lower = ch.toLowerCase();
    out += folded.length === ch.length ? folded : lower.length === ch.length ? lower : ch;
  }
  return out;
}

/** Edits between two short strings, stopping early past `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      curr[j] =
        a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1]);
      best = Math.min(best, curr[j]);
    }
    if (best > max) return max + 1;
    prev = curr;
  }
  return prev[b.length];
}

/**
 * How well a suggestion fits what's typed, best first: 0 starts with it, 1
 * has every typed word at a word's start ("web dev" → "Senior Web
 * Developer"), 2 has it anywhere, 3 a typo away ("banglore" → "Bangalore");
 * -1 doesn't fit. Case and accents aside.
 */
export function matchRank(text: string, typed: string): number {
  const q = foldForMatch(typed).trim().replace(/\s+/g, ' ');
  if (!q) return 0;
  const t = foldForMatch(text).trim();
  if (!t) return -1;
  if (t.startsWith(q)) return 0;
  const words = t.split(/[^\p{L}\p{N}#+.]+/u).filter(Boolean);
  const typedWords = q.split(' ').filter(Boolean);
  if (typedWords.every((w) => words.some((x) => x.startsWith(w)))) return 1;
  if (t.includes(q)) return 2;
  const near = typedWords.every((w) => {
    // Short words are names of things ("go", "qa", "hr"): no typo forgiven
    if (w.length < 4) return words.some((x) => x.startsWith(w));
    const allowed = w.length <= 5 ? 1 : 2;
    return words.some(
      (x) =>
        editDistance(w, x.slice(0, w.length), allowed) <= allowed ||
        editDistance(w, x, allowed) <= allowed,
    );
  });
  return near ? 3 : -1;
}

/**
 * `text` with the search's words marked where a word starts with them, case
 * and accents aside. Null when nothing matches (show the text as it is).
 */
export function markWords(text: string, query: string | null | undefined): MarkedPart[] | null {
  const terms = searchTerms(query).map(foldForMatch);
  if (!text || terms.length === 0) return null;
  const folded = foldForMatch(text);
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${terms.map(escapeRegExp).join('|')})`, 'gu');
  const ranges: Array<[number, number]> = [];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(folded))) {
    const start = m.index + m[1].length;
    ranges.push([start, start + m[2].length]);
    // A zero-width boundary can't loop: the match always has a term
    pattern.lastIndex = start + m[2].length;
  }
  if (ranges.length === 0) return null;
  const parts: MarkedPart[] = [];
  let last = 0;
  for (const [start, end] of ranges) {
    if (start > last) parts.push({ text: text.slice(last, start), marked: false });
    parts.push({ text: text.slice(start, end), marked: true });
    last = end;
  }
  if (last < text.length) parts.push({ text: text.slice(last), marked: false });
  return parts;
}

/**
 * How to show a field's text with its matches marked: the server's marks
 * when its fragment shows the same text, else the typed words at word
 * starts, else null (plain).
 */
export function highlightParts(
  text: string,
  marked: string[] | string | null | undefined,
  query?: string | null,
): MarkedPart[] | null {
  if (!text) return null;
  const fragments = Array.isArray(marked) ? marked : marked ? [marked] : [];
  const fitting = fragments.find((f) => sameText(f, text));
  if (fitting) {
    const parts = parseMarked(fitting);
    if (hasMarks(parts)) return parts;
  }
  return markWords(text, query);
}

/** The values (skills, tags) the server marked in a list field, as plain text. */
export function markedValues(marked: string[] | null | undefined): Set<string> {
  const values = new Set<string>();
  for (const fragment of marked ?? []) {
    if (/<mark>/i.test(fragment)) values.add(normalise(plainOf(fragment)));
  }
  return values;
}

/** Whether a list value (a skill chip) matched the search. */
export function valueMatches(
  value: string,
  markedSet: Set<string>,
  query?: string | null,
): boolean {
  if (markedSet.has(normalise(value))) return true;
  return hasMarks(markWords(value, query));
}

/**
 * The best passage of a long field for a result's snippet ("…built REST
 * APIs in <mark>Node.js</mark>…"), as parts, with an ellipsis where it was
 * cut. Null when the server sent none.
 */
export function snippetParts(marked: string[] | null | undefined): MarkedPart[] | null {
  const fragment = marked?.find((f) => /<mark>/i.test(f));
  if (!fragment) return null;
  const parts = parseMarked(fragment.trim());
  if (!hasMarks(parts)) return null;
  const first = parts[0];
  const last = parts[parts.length - 1];
  // A passage from the middle of a sentence reads as one
  if (first && !first.marked && first.text && !/^[\p{Lu}\d"“(]/u.test(first.text.trimStart())) {
    first.text = `…${first.text.trimStart()}`;
  }
  if (last && !last.marked && !/[.!?]["”)]?$/.test(last.text.trimEnd())) {
    last.text = `${last.text.trimEnd()}…`;
  }
  return parts;
}
