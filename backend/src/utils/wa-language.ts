/**
 * The language a customer writes in, read from their message: free, instant and
 * on the server, with nothing sent anywhere.
 *
 * India's scripts each belong (here) to one language, so the script a message is
 * written in names it: Devanagari is Hindi, Tamil script Tamil, and so on.
 * Latin letters are English, unless the words are Hindi written in Latin letters
 * ("mujhe naukri chahiye"), which customers often write. Routing rules match the
 * code this returns (WaAssignmentRule.matchLanguages, WaAgent.languages).
 */

/** Codes the console names, in the order they are offered */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  bn: 'Bengali',
  mr: 'Marathi',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  gu: 'Gujarati',
  pa: 'Punjabi',
  or: 'Odia',
  ur: 'Urdu',
};

/** Each script, and the language it stands for here */
const SCRIPTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/[ऀ-ॿ]/g, 'hi'], // Devanagari (Marathi shares it; set the contact's language for those)
  [/[ঀ-৿]/g, 'bn'], // Bengali
  [/[਀-੿]/g, 'pa'], // Gurmukhi
  [/[઀-૿]/g, 'gu'], // Gujarati
  [/[଀-୿]/g, 'or'], // Odia
  [/[஀-௿]/g, 'ta'], // Tamil
  [/[ఀ-౿]/g, 'te'], // Telugu
  [/[ಀ-೿]/g, 'kn'], // Kannada
  [/[ഀ-ൿ]/g, 'ml'], // Malayalam
  [/[؀-ۿ]/g, 'ur'], // Arabic script, Urdu here
];

/** Hindi words as customers type them in Latin letters */
const HINGLISH = new Set([
  'hai',
  'hain',
  'nahi',
  'nahin',
  'kya',
  'kaise',
  'kab',
  'kahan',
  'kyun',
  'kyu',
  'mujhe',
  'mera',
  'meri',
  'mere',
  'aap',
  'aapka',
  'aapki',
  'hum',
  'humein',
  'kripya',
  'chahiye',
  'karna',
  'karo',
  'kijiye',
  'raha',
  'rahi',
  'tha',
  'thi',
  'haan',
  'theek',
  'acha',
  'accha',
  'kitna',
  'kitne',
  'naukri',
  'batao',
  'bataiye',
  'abhi',
  'kuch',
  'bhi',
  'wala',
  'wali',
]);

/**
 * The language of `text`, or null when it does not say (an emoji, a number, a
 * word or two of nothing in particular).
 */
export function detectLanguage(text: string | null | undefined): string | null {
  if (!text) return null;
  let best: string | null = null;
  let bestCount = 0;
  for (const [script, lang] of SCRIPTS) {
    const n = (text.match(script) ?? []).length;
    if (n > bestCount) {
      best = lang;
      bestCount = n;
    }
  }
  if (best && bestCount >= 2) return best;
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length === 0) return null;
  const hindi = new Set(words.filter((w) => HINGLISH.has(w)));
  if (hindi.size >= 2) return 'hi';
  // A few letters of anything Latin: English
  return words.join('').length >= 3 ? 'en' : null;
}

/** A contact's own language setting (their `language` attribute), when it is a known code. */
export function languageAttribute(attributes: unknown): string | null {
  if (!attributes || typeof attributes !== 'object' || Array.isArray(attributes)) return null;
  const raw = (attributes as Record<string, unknown>).language;
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toLowerCase();
  if (code in LANGUAGE_NAMES) return code;
  // A name typed instead of a code ("Hindi")
  const byName = Object.entries(LANGUAGE_NAMES).find(([, name]) => name.toLowerCase() === code);
  return byName ? byName[0] : null;
}
