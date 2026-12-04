import { gradientFor } from './palette';
import { nameKey } from './text';

/**
 * Who a post is from (PLAN.md 6.8). The default publisher (Settings: Hire
 * Adda, with its logo) unless the post names another, who gets the first
 * letter of their first name on a gradient instead of a logo.
 */

/** Put before a name, not part of it ("Mr. Ravi Kumar" → R) */
const TITLES = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'mx',
  'dr',
  'prof',
  'er',
  'adv',
  'ca',
  'cs',
  'shri',
  'sri',
  'shree',
  'smt',
  'kumari',
  'capt',
  'col',
  'major',
  'lt',
  'm/s',
  'श्री',
  'श्रीमती',
  'सुश्री',
  'डॉ',
]);

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** The letter for a publisher's picture: their first name's first, in any script. */
export function publisherLetter(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const named = words.filter(
    (w, i) => i === words.length - 1 || !TITLES.has(w.toLowerCase().replace(/\.+$/, ''))
  );
  for (const word of [...named, ...words]) {
    for (const { segment } of graphemes.segment(word)) {
      if (/[\p{L}\p{N}]/u.test(segment)) return segment.toLocaleUpperCase('en-IN');
    }
  }
  return '#';
}

/** Letters that look like others ("Нire Аdda" in Cyrillic, "H1re Adda") */
const LOOKALIKES: Record<string, string> = {
  а: 'a',
  е: 'e',
  о: 'o',
  р: 'p',
  с: 'c',
  х: 'x',
  у: 'y',
  і: 'i',
  ј: 'j',
  ѕ: 's',
  һ: 'h',
  н: 'h',
  ԁ: 'd',
  ɡ: 'g',
  ι: 'i',
  ο: 'o',
  α: 'a',
  ρ: 'p',
  '0': 'o',
  '1': 'i',
  l: 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
};

/** A name as it looks: lookalike letters as the letters they imitate, repeats as one. */
function lookOf(name: string): string {
  return [...nameKey(name)]
    .map((ch) => LOOKALIKES[ch] ?? ch)
    .join('')
    .replace(/(.)\1+/g, '$1');
}

/**
 * Whether a name could pass for Hire Adda or the default publisher: only the
 * default publisher may use those. "Hire Adda Pune" counts; a recruiter whose
 * name merely contains a short default ("HA") doesn't.
 */
export function imitatesUs(name: string, defaultName: string): boolean {
  const look = lookOf(name);
  if (!look) return false;
  const brand = lookOf('Hire Adda');
  if (look.includes(brand)) return true;
  const ours = lookOf(defaultName);
  return ours.length >= 5 ? look.includes(ours) : look === ours;
}

export interface PublisherView {
  name: string;
  line: string | null;
  /** Their picture: a logo's address, or a letter on a gradient */
  logo: string | null;
  letter: string;
  gradient: number;
  /** Hire Adda itself, not a name a post gave */
  official: boolean;
  kind: 'PERSON' | 'COMPANY';
}

/** A named publisher as people see them. */
export function namedPublisher(p: {
  name: string;
  line?: string | null;
  kind: 'PERSON' | 'COMPANY';
}): PublisherView {
  return {
    name: p.name,
    line: p.line || null,
    logo: null,
    letter: publisherLetter(p.name),
    gradient: gradientFor(nameKey(p.name)),
    official: false,
    kind: p.kind,
  };
}
