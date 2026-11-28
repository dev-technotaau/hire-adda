/**
 * A resume's colours from one accent (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A candidate picks one colour; every template derives the rest from it, so
 * any colour stays readable in any template:
 * - `accent`: rules, bands, icons and fills, as chosen;
 * - `ink`: the accent for text on white, darkened until it reaches 4.5:1
 *   (WCAG AA), so a light yellow still prints legible headings;
 * - `onAccent`: white or near-black, whichever reads better on the accent
 *   (a header band in a pale colour gets dark text);
 * - tints and shades for chips, sidebars and gradients.
 */

export interface AccentColour {
  id: string;
  name: string;
  hex: string;
}

/**
 * The palette the panel shows, in order. Every colour reads at 4.5:1 or
 * better as text on white and under white text, and stays a distinct grey
 * on a black-and-white printer. The first `FREE_COLOUR_COUNT` are free; the
 * rest, and any colour of one's own, come with Premium.
 */
export const ACCENT_PALETTE: AccentColour[] = [
  { id: 'adda-blue', name: 'Adda blue', hex: '#1e5caf' },
  { id: 'navy', name: 'Navy', hex: '#1f3a5f' },
  { id: 'graphite', name: 'Graphite', hex: '#334155' },
  { id: 'teal', name: 'Teal', hex: '#0f766e' },
  { id: 'forest', name: 'Forest', hex: '#166534' },
  { id: 'burgundy', name: 'Burgundy', hex: '#8c1d40' },
  { id: 'petrol', name: 'Petrol', hex: '#155e75' },
  { id: 'black', name: 'Black', hex: '#111827' },
  { id: 'cobalt', name: 'Cobalt', hex: '#1d4ed8' },
  { id: 'indigo', name: 'Indigo', hex: '#3730a3' },
  { id: 'plum', name: 'Plum', hex: '#6b2d5c' },
  { id: 'rust', name: 'Rust', hex: '#a3401e' },
  { id: 'ochre', name: 'Ochre', hex: '#8a5a00' },
  { id: 'crimson', name: 'Crimson', hex: '#b91c3c' },
  { id: 'emerald', name: 'Emerald', hex: '#047857' },
  { id: 'espresso', name: 'Espresso', hex: '#5a3e2b' },
];

/** The free colours: the first eight of the palette */
export const FREE_COLOUR_COUNT = 8;

export const HEX_COLOUR = /^#[0-9a-f]{6}$/;

export function isFreeColour(hex: string): boolean {
  return ACCENT_PALETTE.slice(0, FREE_COLOUR_COUNT).some((c) => c.hex === hex.toLowerCase());
}

type Rgb = [number, number, number];

function parse(hex: string): Rgb {
  const h = HEX_COLOUR.test(hex.toLowerCase()) ? hex.toLowerCase() : '#1e5caf';
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (rgb: Rgb) =>
  `#${rgb
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance */
export function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `amount` (0–1) of `to` mixed into `from` */
export function mix(from: string, to: string, amount: number): string {
  const a = parse(from);
  const b = parse(to);
  return toHex(a.map((v, i) => v + (b[i] - v) * amount) as Rgb);
}

/** The colour darkened (towards black) until it reads on `background` at `ratio`. */
function readableOn(hex: string, background: string, ratio: number): string {
  let out = hex;
  for (let step = 1; contrast(out, background) < ratio && step <= 20; step++) {
    out = mix(hex, '#0b1220', step * 0.05);
  }
  return out;
}

export interface ResumeTheme {
  accent: string;
  /** The accent for text on white (4.5:1 or better) */
  ink: string;
  /** Text on an accent fill */
  onAccent: string;
  /** Quieter text on an accent fill */
  onAccentMuted: string;
  /** Very light tint: chip and panel backgrounds */
  soft: string;
  /** Light tint: rules, borders, tracks */
  tint: string;
  /** A little deeper than the accent: gradients, dark bands */
  deep: string;
  /** A dark version for sidebars and bands that carry white text */
  dark: string;
}

/** Every colour a template uses, from one accent. */
export function resumeTheme(accentHex: string): ResumeTheme {
  const accent = toHex(parse(accentHex));
  const white = '#ffffff';
  const darkText = '#111827';
  const onAccent = contrast(white, accent) >= contrast(darkText, accent) ? white : darkText;
  const dark = readableOn(mix(accent, '#0b1220', 0.35), white, 9);
  return {
    accent,
    ink: readableOn(accent, white, 4.5),
    onAccent,
    onAccentMuted: onAccent === white ? 'rgba(255,255,255,0.78)' : 'rgba(17,24,39,0.72)',
    soft: mix(accent, white, 0.92),
    tint: mix(accent, white, 0.72),
    deep: mix(accent, '#0b1220', 0.22),
    dark,
  };
}
