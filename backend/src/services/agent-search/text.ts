/**
 * Text for the agent search's answers (8 Dec 2026): a value read with care,
 * one line with contact details hidden, a snippet cut around the question's
 * words, and a hit's place in its source's own order. Shared by the search
 * (index.ts) and the rest of the site's pages (site-pages.ts).
 */
import { maskText } from '../../community/contact-text';

/** The longest snippet */
export const SNIPPET_MAX = 320;

/** A string with something in it, trimmed; null otherwise */
export const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/** One line of plain text, contact details hidden */
export const masked = (value: string | null | undefined): string =>
  maskText((value ?? '').replace(/\s+/g, ' ').trim());

/**
 * Up to SNIPPET_MAX characters of a text, around the first word of the
 * question it holds. The whole text is masked first, so the cut can never
 * leave half a phone number behind.
 */
export function snippetOf(plain: string, words: string): string {
  const whole = masked(plain);
  if (whole.length <= SNIPPET_MAX) return whole;
  const lower = whole.toLowerCase();
  const at = words
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3)
    .map((w) => lower.indexOf(w))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];
  let start = at === undefined || at < 80 ? 0 : at - 80;
  if (start > 0) {
    const space = whole.indexOf(' ', start);
    start = space === -1 || space > start + 30 ? start : space + 1;
  }
  let end = Math.min(whole.length, start + SNIPPET_MAX);
  if (end < whole.length) {
    const space = whole.lastIndexOf(' ', end);
    if (space > start + SNIPPET_MAX / 2) end = space;
  }
  return `${start > 0 ? '…' : ''}${whole.slice(start, end).trim()}${end < whole.length ? '…' : ''}`;
}

/** Each hit's place in its source's own order, 0 to 1: its score against the best one. */
export function engineScores(hits: Array<{ _score?: unknown }>): number[] {
  const scores = hits.map((h) => (typeof h._score === 'number' && h._score > 0 ? h._score : 0));
  const top = Math.max(0, ...scores);
  return hits.map((_h, i) =>
    top > 0 && scores[i] > 0
      ? Math.round((scores[i] / top) * 1000) / 1000
      : Math.round((1 - i / Math.max(hits.length, 1)) * 1000) / 1000
  );
}
