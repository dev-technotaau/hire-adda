/**
 * The typefaces a resume can use (25 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Nine open-licensed families (SIL OFL 1.1, from Fontsource), bundled twice:
 * - backend/src/assets/fonts/resume/: embedded in the PDF as data: URIs, so
 *   Chromium never fetches anything while it prints;
 * - frontend/public/resume-fonts/: the same files, which the live preview
 *   loads from the site itself (the page's CSP allows font-src 'self').
 * Same files in both places, so the preview and the PDF set text alike.
 * Each family ships latin and latin-ext subsets (latin-ext holds the rupee
 * sign); the browser loads latin-ext only for the characters that need it.
 * Every file is a static instance: a variable font, or bold or italic the
 * browser fakes, prints as a Type 3 font (several times the size). The
 * templates use only the weights listed here, with font-synthesis off.
 *
 * Families differ in x-height (EB Garamond's lowercase is a fifth smaller
 * than Inter's at the same size), so each has a size factor: a template set
 * in one pairing reads at the same size in any other.
 *
 * A template has its own pairing; a candidate can choose another (three are
 * free, the rest come with Premium: resume-design.ts). The Liberation fonts
 * on the server stay the fallback, so a missing file degrades to Arial- or
 * Times-like text, never to boxes.
 */
import fs from 'fs';
import path from 'path';

export type FontFamilyId =
  | 'inter'
  | 'source-sans-3'
  | 'source-serif-4'
  | 'ibm-plex-sans'
  | 'ibm-plex-mono'
  | 'manrope'
  | 'playfair-display'
  | 'poppins'
  | 'eb-garamond';

interface FontFamily {
  /** The CSS family name */
  name: string;
  /** What to fall back to (the server has Liberation) */
  fallback: string;
  /** The bundled weights and styles: "400-normal" */
  variants: string[];
  /** Size factor for an even x-height across families (1: as set) */
  sizeAdjust: number;
}

const SANS = "'Liberation Sans', Arial, Helvetica, sans-serif";
const SERIF = "'Liberation Serif', 'Times New Roman', Georgia, serif";
const MONO = "'Liberation Mono', 'Courier New', monospace";

export const FONT_FAMILIES: Record<FontFamilyId, FontFamily> = {
  inter: {
    name: 'Inter',
    fallback: SANS,
    variants: ['400-normal', '500-normal', '600-normal', '700-normal', '800-normal'],
    sizeAdjust: 0.95,
  },
  'source-sans-3': {
    name: 'Source Sans 3',
    fallback: SANS,
    variants: ['400-normal', '500-normal', '600-normal', '700-normal'],
    sizeAdjust: 1.03,
  },
  'source-serif-4': {
    name: 'Source Serif 4',
    fallback: SERIF,
    variants: ['400-normal', '600-normal', '700-normal', '400-italic'],
    sizeAdjust: 1.03,
  },
  'ibm-plex-sans': {
    name: 'IBM Plex Sans',
    fallback: SANS,
    variants: ['400-normal', '500-normal', '600-normal', '700-normal'],
    sizeAdjust: 0.97,
  },
  'ibm-plex-mono': {
    name: 'IBM Plex Mono',
    fallback: MONO,
    variants: ['400-normal', '500-normal', '600-normal'],
    sizeAdjust: 0.96,
  },
  manrope: {
    name: 'Manrope',
    fallback: SANS,
    variants: ['400-normal', '500-normal', '600-normal', '700-normal', '800-normal'],
    sizeAdjust: 0.95,
  },
  'playfair-display': {
    name: 'Playfair Display',
    fallback: SERIF,
    variants: ['400-normal', '600-normal', '700-normal', '400-italic'],
    sizeAdjust: 0.98,
  },
  poppins: {
    name: 'Poppins',
    fallback: SANS,
    variants: ['400-normal', '500-normal', '600-normal', '700-normal'],
    sizeAdjust: 0.93,
  },
  'eb-garamond': {
    name: 'EB Garamond',
    fallback: SERIF,
    variants: ['400-normal', '500-normal', '600-normal', '400-italic'],
    sizeAdjust: 1.14,
  },
};

export type FontPairingId =
  | 'inter'
  | 'sans'
  | 'source'
  | 'serif'
  | 'garamond'
  | 'manrope'
  | 'poppins'
  | 'playfair'
  | 'plex';

export interface FontPairing {
  id: FontPairingId;
  label: string;
  /** How it reads, in two or three words */
  mood: string;
  /** Names, section headings and entry titles */
  heading: FontFamilyId;
  /** Everything else */
  body: FontFamilyId;
}

/** The pairings a candidate can choose from, in the order the panel lists them. */
export const FONT_PAIRINGS: FontPairing[] = [
  { id: 'inter', label: 'Inter', mood: 'Modern and clean', heading: 'inter', body: 'inter' },
  {
    id: 'sans',
    label: 'Source Sans',
    mood: 'Friendly and clear',
    heading: 'source-sans-3',
    body: 'source-sans-3',
  },
  {
    id: 'source',
    label: 'Source',
    mood: 'Classic and readable',
    heading: 'source-serif-4',
    body: 'source-sans-3',
  },
  {
    id: 'serif',
    label: 'Source Serif',
    mood: 'Warm and literary',
    heading: 'source-serif-4',
    body: 'source-serif-4',
  },
  {
    id: 'garamond',
    label: 'Garamond',
    mood: 'Elegant and timeless',
    heading: 'eb-garamond',
    body: 'eb-garamond',
  },
  {
    id: 'manrope',
    label: 'Manrope',
    mood: 'Geometric and calm',
    heading: 'manrope',
    body: 'manrope',
  },
  {
    id: 'poppins',
    label: 'Poppins',
    mood: 'Bold and confident',
    heading: 'poppins',
    body: 'inter',
  },
  {
    id: 'playfair',
    label: 'Playfair',
    mood: 'Editorial and expressive',
    heading: 'playfair-display',
    body: 'inter',
  },
  {
    id: 'plex',
    label: 'IBM Plex',
    mood: 'Technical and precise',
    heading: 'ibm-plex-sans',
    body: 'ibm-plex-sans',
  },
];

export function fontPairing(id: string | undefined | null): FontPairing | undefined {
  return FONT_PAIRINGS.find((p) => p.id === id);
}

/** The CSS font-family value for a family, with its fallbacks. */
export function fontStack(id: FontFamilyId): string {
  const f = FONT_FAMILIES[id];
  return `'${f.name}', ${f.fallback}`;
}

export function fontSizeAdjust(id: FontFamilyId): number {
  return FONT_FAMILIES[id]?.sizeAdjust ?? 1;
}

// Fontsource's subsets (identical for every family above)
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF';

const FONT_DIR = path.join(__dirname, '../assets/fonts/resume');
/** Where the live preview loads the same files from (frontend/public/resume-fonts) */
export const PREVIEW_FONT_BASE = '/resume-fonts';

const dataUris = new Map<string, string | null>();

/** A bundled font file as a data: URI (read once); null when the file is missing. */
function fontDataUri(file: string): string | null {
  if (dataUris.has(file)) return dataUris.get(file) ?? null;
  let uri: string | null = null;
  try {
    uri = `data:font/woff2;base64,${fs.readFileSync(path.join(FONT_DIR, file)).toString('base64')}`;
  } catch {
    uri = null; // the Liberation fallback takes over
  }
  dataUris.set(file, uri);
  return uri;
}

/**
 * @font-face rules for these families: file URLs on the site for the live
 * preview, the files themselves (data: URIs) for the PDF.
 */
export function fontFaceCss(families: Iterable<FontFamilyId>, mode: 'preview' | 'pdf'): string {
  const rules: string[] = [];
  for (const id of new Set(families)) {
    const family = FONT_FAMILIES[id];
    if (!family) continue;
    for (const variant of family.variants) {
      const [weight, style] = variant.split('-');
      for (const [subset, range] of [
        ['latin', LATIN],
        ['latin-ext', LATIN_EXT],
      ] as const) {
        const file = `${id}-${subset}-${weight}-${style}.woff2`;
        const src =
          mode === 'pdf' ? fontDataUri(file) : `${PREVIEW_FONT_BASE}/${encodeURIComponent(file)}`;
        if (!src) continue;
        rules.push(
          `@font-face{font-family:'${family.name}';font-style:${style};font-weight:${weight};font-display:block;src:url("${src}") format('woff2');unicode-range:${range};}`
        );
      }
    }
  }
  return rules.join('\n');
}
