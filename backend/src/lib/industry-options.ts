import { decodeEntities } from '../ingest/pipeline/text';

/**
 * What an Industry filter offers: the values open jobs or listed companies
 * really hold, as written by their sources. So `value` stays exactly as stored,
 * for the search to match, while `label` is made fit to read: feeds send
 * "Research &amp; Development", and both "TELECOMMUNICATIONS" and
 * "Telecommunications", which the search treats as one.
 */
export interface IndustryOption {
  value: string;
  label: string;
  /** Open jobs or listed companies that hold it */
  count: number;
}

const MAX_OPTIONS = 100;

const isAllCaps = (text: string): boolean => /[A-Z]/.test(text) && text === text.toUpperCase();

/** "TELECOMMUNICATIONS" as "Telecommunications"; a short one like "BPO" stays. */
const softened = (text: string): string =>
  text.length <= 4 && !/\s/.test(text)
    ? text
    : text.toLowerCase().replace(/(^|[\s/&-])([a-z])/g, (_, gap: string, c: string) => {
        return gap + c.toUpperCase();
      });

export function industryOptions(
  rows: Array<{ industry: string | null | undefined; count: number }>
): IndustryOption[] {
  const sameName = new Map<string, Array<{ raw: string; count: number }>>();
  for (const { industry, count } of rows) {
    const raw = industry?.trim();
    // `|` joins picks (lib/filter-picks.ts), so a value holding one couldn't be asked for.
    if (!raw || raw.includes('|')) continue;
    const key = raw.toLowerCase();
    sameName.set(key, [...(sameName.get(key) ?? []), { raw, count }]);
  }
  return [...sameName.values()]
    .map((variants) => {
      const mostUsed = variants.reduce((a, b) => (b.count > a.count ? b : a));
      const written = variants.find((v) => !isAllCaps(v.raw))?.raw ?? softened(mostUsed.raw);
      return {
        value: mostUsed.raw,
        label: decodeEntities(written),
        count: variants.reduce((sum, v) => sum + v.count, 0),
      };
    })
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, MAX_OPTIONS);
}
