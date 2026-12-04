/**
 * Text that Postgres can save (1 Dec 2026). It refuses two things: the null
 * character, and JSON with half an emoji, which is what's left when a text
 * is cut in the middle of one. Only those are taken out.
 */
export const savable = (text: string): string => text.replace(/[\p{Cs}\0]/gu, '');

/** The start of a text, never ending in half an emoji */
export const cutText = (text: string, max: number): string => savable(text.slice(0, max));

/** A value for a JSON column, with every text in it ready to save */
export const savableJson = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, v: unknown) =>
    typeof v === 'string' ? savable(v) : v
  ) as T;
