/**
 * The community feed's fixed colours (docs/community-feed/PLAN.md 5.13, 6.8).
 *
 * Posts take only these, so no post can be hard to read: every text colour
 * reads at 4.5:1 or better on white and on every highlight, and white text
 * does on every part of every background and publisher picture. Anything
 * else is dropped when a post is saved (text.ts).
 *
 * The editor offers the same ones: frontend/src/lib/community/palette.ts.
 * __tests__/palette.test.ts checks the contrast and that the two lists match.
 */

/** Text colours, besides the normal near-black */
export const POST_TEXT_COLOURS = [
  '#374151', // grey
  '#1e40af', // blue
  '#115e59', // teal
  '#166534', // green
  '#9a3412', // orange
  '#991b1b', // red
  '#9d174d', // pink
  '#6b21a8', // purple
] as const;

/** Highlights behind text */
export const POST_HIGHLIGHTS = [
  '#fef9c3', // yellow
  '#dcfce7', // green
  '#dbeafe', // blue
  '#ffedd5', // orange
  '#fce7f3', // pink
  '#f3f4f6', // grey
] as const;

/** Backgrounds for a short text-only post: [from, to], under white text */
export const POST_BACKGROUNDS = {
  brand: ['#133d7a', '#1e5caf'],
  ocean: ['#1e40af', '#0f766e'],
  forest: ['#14532d', '#115e59'],
  dusk: ['#6b21a8', '#be185d'],
  ember: ['#9a3412', '#b91c1c'],
  plum: ['#4c1d95', '#7e22ce'],
  rose: ['#9d174d', '#be123c'],
  night: ['#0f172a', '#1e3a8a'],
} as const satisfies Record<string, readonly [string, string]>;

export type PostBackground = keyof typeof POST_BACKGROUNDS;
export const POST_BACKGROUND_KEYS = Object.keys(POST_BACKGROUNDS) as [
  PostBackground,
  ...PostBackground[],
];

/** Behind a publisher's letter: [from, to], under a white letter */
export const PUBLISHER_GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ['#1e40af', '#0369a1'],
  ['#0f766e', '#047857'],
  ['#6b21a8', '#be185d'],
  ['#9a3412', '#b91c1c'],
  ['#4338ca', '#7e22ce'],
  ['#be123c', '#9d174d'],
  ['#166534', '#0f766e'],
  ['#1e3a8a', '#4338ca'],
  ['#86198f', '#6b21a8'],
  ['#334155', '#1e40af'],
];

/** The same gradient for the same publisher, whatever case or spaces the name is typed in */
export function gradientFor(nameKey: string): number {
  // FNV-1a: the same in every process, spread evenly over the gradients
  let hash = 0x811c9dc5;
  for (const ch of nameKey) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % PUBLISHER_GRADIENTS.length;
}
