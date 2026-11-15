/**
 * The languages routing knows (backend utils/wa-language.ts reads them from what
 * customers write): agents list the ones they answer in, rules match on them.
 */
export const WA_LANGUAGES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'bn', label: 'Bengali' },
  { value: 'mr', label: 'Marathi' },
  { value: 'ta', label: 'Tamil' },
  { value: 'te', label: 'Telugu' },
  { value: 'kn', label: 'Kannada' },
  { value: 'ml', label: 'Malayalam' },
  { value: 'gu', label: 'Gujarati' },
  { value: 'pa', label: 'Punjabi' },
  { value: 'or', label: 'Odia' },
  { value: 'ur', label: 'Urdu' },
];

const NAME = new Map(WA_LANGUAGES.map((l) => [l.value, l.label]));

/** "Hindi" for "hi"; the code itself when it is not one of these. */
export const languageName = (code: string | null | undefined): string =>
  code ? (NAME.get(code) ?? code) : '';
