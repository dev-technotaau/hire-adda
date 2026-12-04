/**
 * The feed's banner (docs/community-feed/PLAN.md 5.2). __tests__/cards.test.ts
 * checks its white text against every colour that can be behind it.
 */

/** Deep blue to a brighter one, from the left */
export const BANNER_STOPS = ['#081b45', '#0e336f', '#1b5fb3'] as const;
/** The light over it from the top right, where it's strongest */
export const BANNER_LIGHT = { colour: '#38bdf8', strength: 0.22 } as const;
/** The lines across it, where one is */
export const BANNER_LINES = { colour: '#ffffff', strength: 0.14 } as const;

const rgba = (hex: string, strength: number): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16} ${(n >> 8) & 255} ${n & 255} / ${strength})`;
};

const [deep, blue, bright] = BANNER_STOPS;

export const BANNER_BACKGROUND = {
  backgroundColor: blue,
  backgroundImage: [
    `radial-gradient(70% 130% at 100% 0%, ${rgba(BANNER_LIGHT.colour, BANNER_LIGHT.strength)}, transparent)`,
    `linear-gradient(100deg, ${deep}, ${blue} 45%, ${bright})`,
  ].join(', '),
} as const;

/** The longest end of a heading that gets its own colour */
const SHORT = 28;

/** A heading, and the words after its last comma when they're few enough to stand out */
export function headingParts(heading: string): [start: string, end: string] {
  const comma = heading.lastIndexOf(',');
  const end = comma > 0 ? heading.slice(comma + 1).trim() : '';
  return end && end.length <= SHORT ? [heading.slice(0, comma + 1), end] : [heading, ''];
}
