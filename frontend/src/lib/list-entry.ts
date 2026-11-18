import type { ChangeEvent, ClipboardEvent, KeyboardEvent } from 'react';

/**
 * A list typed or pasted into one field: its items, as a chip field adds them
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Fields that collect a list (skills, languages, perks, tags…) used to add
 * whatever was in the box as one item, on Enter or the Add button. "React,
 * TypeScript" became one skill, and a column of skills copied from a document
 * became one 279-character skill on 18 Nov 2026: a browser turns a pasted
 * column's line breaks into spaces in a one-line field. Now a separator adds
 * the item before it, and a pasted list (read before the browser joins it)
 * adds every item.
 *
 * Items split on line breaks, tabs, bars and bullets, on semicolons, and on
 * commas unless the field's own values hold commas (`lines`: places such as
 * "Pune, Maharashtra", sentences such as a company's values). A comma or
 * semicolon inside brackets stays: "Microsoft Office (Word, Excel)" is one
 * skill. "&", "and" and "/" never split: "Sales & Negotiation", "R&D" and
 * "CI/CD" are one skill each.
 */

/** `list` splits on commas too; `lines` doesn't, for values that hold commas */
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
/** A list's own markers before an item: "- ", "* ", "1. ", "2) ", "(3) " */
const MARKER = /^(?:[-*–—]+|\(?\d{1,2}[.)])\s+/;
/** An item names something: a letter or a digit */
const NAMES_SOMETHING = /[\p{L}\p{N}]/u;

function ends(ch: string, depth: number, separators: ListSeparators): boolean {
  if (HARD.has(ch)) return true;
  if (depth > 0) return false;
  if (ch === ';' || ch === '；') return true;
  return separators === 'list' && (ch === ',' || ch === '，');
}

/** Walks a text, calling `cut` at each separator outside brackets (and at line breaks). */
function scan(text: string, separators: ListSeparators, cut: (at: number) => void): void {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (OPEN.includes(ch)) depth++;
    else if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1);
    else if (ends(ch, depth, separators)) {
      cut(i);
      // A new line starts afresh, whatever a bracket left open
      if (HARD.has(ch)) depth = 0;
    }
  }
}

/** The items a text names, in order, each once (letter case aside). */
export function splitListEntry(text: string, separators: ListSeparators = 'list'): string[] {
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
  let start = 0;
  scan(text, separators, (at) => {
    add(text.slice(start, at));
    start = at + 1;
  });
  add(text.slice(start));
  return items;
}

/** Whether a text holds a separator, so more than one item. */
export function hasListSeparator(text: string, separators: ListSeparators = 'list'): boolean {
  let found = false;
  scan(text, separators, () => {
    found = true;
  });
  return found;
}

/**
 * What typing has finished: the items before the last separator typed, and
 * the text still being typed after it ("React, Vu" → ["React"] and "Vu").
 */
export function takeListEntries(
  value: string,
  separators: ListSeparators = 'list',
): { items: string[]; rest: string } {
  let last = -1;
  scan(value, separators, (at) => {
    last = at;
  });
  if (last < 0) return { items: [], rest: value };
  return {
    items: splitListEntry(value.slice(0, last), separators),
    rest: value.slice(last + 1).replace(/^\s+/, ''),
  };
}

/**
 * The text a paste leaves in a field: what was before the selection, the
 * pasted text, what was after it. Read from the clipboard, so a pasted
 * column keeps its line breaks.
 */
export function pastedText(e: ClipboardEvent<HTMLInputElement>): string {
  const el = e.currentTarget;
  const pasted = e.clipboardData.getData('text');
  const from = el.selectionStart ?? el.value.length;
  const to = el.selectionEnd ?? from;
  return el.value.slice(0, from) + pasted + el.value.slice(to);
}

/** Items longer than this look like several written as one ("…Skills Customer…") */
export const LIST_ITEM_MAX_CHARS = 80;

/** Suggestion categories whose values hold commas ("Pune, Maharashtra"): split on lines only */
const COMMA_VALUES = new Set(['location', 'city']);
/** Suggestion categories whose values are short names, by what one is called */
const SHORT_NAMES: Record<string, string> = {
  skill: 'skill',
  certification: 'certification',
  language: 'language',
};

/**
 * How a list field of a suggestion category takes a list: where it splits,
 * and, for short names, the longest new item and what one is called.
 */
export function listEntryFor(category: string): {
  separators: ListSeparators;
  maxItemLength?: number;
  itemNoun?: string;
} {
  const noun = SHORT_NAMES[category];
  return {
    separators: COMMA_VALUES.has(category) ? 'lines' : 'list',
    ...(noun ? { maxItemLength: LIST_ITEM_MAX_CHARS, itemNoun: noun } : {}),
  };
}

/**
 * Handlers for a plain text field that adds to a list: a separator or Enter
 * adds what is typed, and a pasted list adds every item at once. `add`
 * receives the new items (already split, trimmed and without repeats among
 * themselves); the field keeps what is still being typed. `commit` is for an
 * Add button.
 */
export function listEntryProps(opts: {
  value: string;
  setValue: (value: string) => void;
  add: (items: string[]) => void;
  separators?: ListSeparators;
}) {
  const { value, setValue, add, separators = 'list' } = opts;
  const commit = () => {
    const items = splitListEntry(value, separators);
    if (items.length > 0) add(items);
    setValue('');
  };
  return {
    value,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const { items, rest } = takeListEntries(e.target.value, separators);
      if (items.length > 0) add(items);
      setValue(rest);
    },
    onPaste: (e: ClipboardEvent<HTMLInputElement>) => {
      if (!hasListSeparator(e.clipboardData.getData('text'), separators)) return;
      e.preventDefault();
      const items = splitListEntry(pastedText(e), separators);
      if (items.length > 0) add(items);
      setValue('');
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      commit();
    },
    commit,
  };
}

/** `current` with `items` added after it, none twice (letter case aside). */
export function withListItems(current: readonly string[] | undefined, items: readonly string[]) {
  const out = [...(current ?? [])];
  const seen = new Set(out.map((v) => v.toLowerCase()));
  for (const item of items) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
