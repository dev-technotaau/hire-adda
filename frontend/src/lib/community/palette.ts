/**
 * The community feed's fixed colours, as the post editor offers them and the
 * cards draw them. Keep them in step with the API's list, which removes any
 * other colour when a post is saved: backend/src/community/palette.ts, where
 * __tests__/palette.test.ts checks the contrast and that both lists match.
 */

export interface PaletteColour {
  value: string;
  name: string;
}

export const POST_TEXT_COLOURS: readonly PaletteColour[] = [
  { value: '#374151', name: 'Grey' },
  { value: '#1e40af', name: 'Blue' },
  { value: '#115e59', name: 'Teal' },
  { value: '#166534', name: 'Green' },
  { value: '#9a3412', name: 'Orange' },
  { value: '#991b1b', name: 'Red' },
  { value: '#9d174d', name: 'Pink' },
  { value: '#6b21a8', name: 'Purple' },
];

export const POST_HIGHLIGHTS: readonly PaletteColour[] = [
  { value: '#fef9c3', name: 'Yellow' },
  { value: '#dcfce7', name: 'Green' },
  { value: '#dbeafe', name: 'Blue' },
  { value: '#ffedd5', name: 'Orange' },
  { value: '#fce7f3', name: 'Pink' },
  { value: '#f3f4f6', name: 'Grey' },
];

/** Behind a short text-only post: [from, to], under white text */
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

export const POST_BACKGROUND_NAMES: Record<PostBackground, string> = {
  brand: 'Hire Adda blue',
  ocean: 'Ocean',
  forest: 'Forest',
  dusk: 'Dusk',
  ember: 'Ember',
  plum: 'Plum',
  rose: 'Rose',
  night: 'Night',
};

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

/** A coloured post longer than this shows on white instead (backend check.ts) */
export const BACKGROUND_MAX_CHARS = 160;

export const gradientOf = ([from, to]: readonly [string, string]): string =>
  `linear-gradient(135deg, ${from}, ${to})`;
