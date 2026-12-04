/**
 * A text's parts while staff choose where its posts start (PLAN.md 6.7).
 * The server cuts it in the same places (backend imports/split.ts), and
 * leaves out parts with no words, so these do too.
 */

export interface TextPart {
  /** Its first line, from 0 */
  start: number;
  /** The line after its last */
  end: number;
  /** It has something to post */
  hasWords: boolean;
}

const WORDS = /[\p{L}\p{N}]/u;

/** Where each part starts and ends. Anything before the first start isn't in one. */
export function textParts(lines: readonly string[], starts: readonly number[]): TextPart[] {
  const from = [...new Set(starts)]
    .filter((at) => at >= 0 && at < lines.length)
    .sort((a, b) => a - b);
  return from.map((start, i) => {
    const end = from[i + 1] ?? lines.length;
    return { start, end, hasWords: lines.slice(start, end).some((line) => WORDS.test(line)) };
  });
}

/** Start a post at this line. One that was left out stays left out before it. */
export const splitAt = (starts: readonly number[], line: number): number[] =>
  [...new Set([...starts, line])].sort((a, b) => a - b);

/** Join the part that starts here with the one above it, which decides if it's left out. */
export const joinAbove = <T extends { starts: number[]; skip: number[] }>(
  setup: T,
  start: number,
): T => ({
  ...setup,
  starts: setup.starts.filter((at) => at !== start),
  skip: setup.skip.filter((at) => at !== start),
});

/** Leave a part out, or put it back. */
export const toggleSkip = <T extends { skip: number[] }>(setup: T, start: number): T => ({
  ...setup,
  skip: setup.skip.includes(start)
    ? setup.skip.filter((at) => at !== start)
    : [...setup.skip, start].sort((a, b) => a - b),
});
