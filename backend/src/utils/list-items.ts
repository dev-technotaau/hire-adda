/**
 * A list's items written into one entry, split as the forms split them
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The chip fields (frontend lib/list-entry.ts) split a typed or pasted list
 * into its items. This does the same for whatever reaches the API another
 * way, so "React, TypeScript" or a pasted column is never stored as one
 * skill (an employer's eleven skills arrived as one 279-character skill on
 * 18 Nov 2026). The rules match the frontend's:
 *  - items end at line breaks, tabs, bars and bullets, and at semicolons
 *    and commas outside brackets: "Microsoft Office (Word, Excel)" is one;
 *  - `lines` keeps commas, for items that hold them ("Pune, Maharashtra");
 *  - "&", "and" and "/" never split: "Sales & Negotiation", "R&D" and
 *    "CI/CD" are one item each;
 *  - a list's own markers go ("- ", "1. "), an item with no letter or digit
 *    goes, and each item is kept once, letter case aside.
 * An entry with no separator is kept whole, however long: telling where one
 * skill ends in "…Skills Customer…" is the form's job, which asks for commas.
 */

export type ListSeparators = 'list' | 'lines';

/** Always end an item, inside brackets or not */
const HARD = new Set([
  '\n',
  '\r',
  '\t',
  '|',
  '•',
  '·',
  '▪',
  '●',
  '◦',
  '‣',
  '∙',
  '■',
  '►',
  '▸',
  '➢',
  '➤',
]);
const OPEN = '([{';
const CLOSE = ')]}';
const MARKER = /^(?:[-*–—]+|\(?\d{1,2}[.)])\s+/;
const NAMES_SOMETHING = /[\p{L}\p{N}]/u;

function ends(ch: string, depth: number, separators: ListSeparators): boolean {
  if (HARD.has(ch)) return true;
  if (depth > 0) return false;
  if (ch === ';' || ch === '；') return true;
  return separators === 'list' && (ch === ',' || ch === '，');
}

/** The items one entry holds, in order, each once (letter case aside). */
export function splitListItems(text: string, separators: ListSeparators = 'list'): string[] {
  const items: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const item = raw.replace(/\s+/g, ' ').trim().replace(MARKER, '').trim();
    if (!item || !NAMES_SOMETHING.test(item)) return;
    const key = item.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    else if (ends(ch, depth, separators)) {
      add(text.slice(start, i));
      start = i + 1;
      if (HARD.has(ch)) depth = 0;
    }
  }
  add(text.slice(start));
  return items;
}

/** Every entry of a list split into the items it holds; each item once (letter case aside). */
export function listItems(
  entries: readonly string[],
  separators: ListSeparators = 'list'
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    for (const item of splitListItems(entry, separators)) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}
