/**
 * Formatting inside a WhatsApp Flow: Meta's own markdown, not WhatsApp's chat
 * markers (Flows components reference, checked 15 Nov 2026).
 *
 * A text (TextBody) and small print (TextCaption) take a limited syntax once
 * `markdown: true` is set on them (Flow JSON 5.1 and later): **bold**,
 * *italic*, ~~strikethrough~~, `+ ` bullets, `1. ` numbers and
 * [links](https://…). A rich text block (RichText, 5.1 and later) takes all of
 * that and # / ## headings, tables, and images inline as base64 (Meta takes no
 * image addresses there).
 *
 * Here: the edits the builder's formatting bar makes, whether a text uses any
 * of it, and the limits that go with it. FlowMarkdown draws it for the preview.
 */

export type FlowFormatId =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'bullet'
  | 'number'
  | 'link'
  | 'heading'
  | 'subheading'
  | 'table'
  | 'image';

export interface FlowFormat {
  id: FlowFormatId;
  label: string;
  /** Ctrl+<key> in the box */
  shortcut?: string;
  /** A rich text block only: headings, tables and images */
  richOnly?: boolean;
}

export const FLOW_FORMATS: readonly FlowFormat[] = [
  { id: 'bold', label: 'Bold', shortcut: 'b' },
  { id: 'italic', label: 'Italic', shortcut: 'i' },
  { id: 'strike', label: 'Strikethrough' },
  { id: 'bullet', label: 'Bulleted list' },
  { id: 'number', label: 'Numbered list' },
  { id: 'link', label: 'Link' },
  { id: 'heading', label: 'Heading', richOnly: true },
  { id: 'subheading', label: 'Subheading', richOnly: true },
  { id: 'table', label: 'Table', richOnly: true },
  { id: 'image', label: 'Image', richOnly: true },
];

/** The text after an edit, and what is selected in it. */
export interface FlowEdit {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/** A table to start from: a header row, its separator and one row. */
export const TABLE_TEMPLATE = '| Column 1 | Column 2 |\n| --- | --- |\n| Cell | Cell |';

/**
 * The largest image put into a rich text block. Meta takes an image there only
 * as base64 inside the design itself, so every one makes the design that much
 * bigger to upload and to open on the customer's phone.
 */
export const RICH_IMAGE_MAX_BYTES = 300 * 1024;

/** The image types Meta lists for a rich text block (WebP needs iOS 14.6) */
export const RICH_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const starsBefore = (s: string, at: number): number => {
  let n = 0;
  while (n < at && s[at - 1 - n] === '*') n += 1;
  return n;
};
const starsAfter = (s: string, at: number): number => {
  let n = 0;
  while (at + n < s.length && s[at + n] === '*') n += 1;
  return n;
};

/**
 * Bold (`**`) or italic (`*`) on or off around the selection. The two share a
 * character, so the run of stars on each side says which is on: two is bold,
 * one italic, three both (Meta's own `***really important***`).
 */
export function toggleEmphasis(
  value: string,
  start: number,
  end: number,
  kind: 'bold' | 'italic',
): FlowEdit {
  const width = kind === 'bold' ? 2 : 1;
  let s = start;
  let e = end;
  // A selection holding its own stars: the text inside them is what is meant
  const lead = starsAfter(value, s);
  const trail = starsBefore(value, e);
  if (lead > 0 && lead === trail && e - s > lead + trail) {
    s += lead;
    e -= trail;
  }
  const run = Math.min(starsBefore(value, s), starsAfter(value, e));
  const on = run >= 3 || run === width;
  if (on) {
    return {
      value: value.slice(0, s - width) + value.slice(s, e) + value.slice(e + width),
      selectionStart: s - width,
      selectionEnd: e - width,
    };
  }
  const mark = '*'.repeat(width);
  return {
    value: value.slice(0, s) + mark + value.slice(s, e) + mark + value.slice(e),
    selectionStart: s + width,
    selectionEnd: e + width,
  };
}

/** Strikethrough (`~~`) on or off around the selection. */
export function toggleStrike(value: string, start: number, end: number): FlowEdit {
  const selected = value.slice(start, end);
  if (selected.length >= 4 && selected.startsWith('~~') && selected.endsWith('~~')) {
    const inner = selected.slice(2, -2);
    return {
      value: value.slice(0, start) + inner + value.slice(end),
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }
  if (start >= 2 && value.slice(start - 2, start) === '~~' && value.slice(end, end + 2) === '~~') {
    return {
      value: value.slice(0, start - 2) + selected + value.slice(end + 2),
      selectionStart: start - 2,
      selectionEnd: end - 2,
    };
  }
  return {
    value: `${value.slice(0, start)}~~${selected}~~${value.slice(end)}`,
    selectionStart: start + 2,
    selectionEnd: end + 2,
  };
}

type LineKind = 'bullet' | 'number' | 'heading' | 'subheading';

const LINE_HAS: Record<LineKind, RegExp> = {
  bullet: /^[+-] /,
  number: /^\d+\. /,
  heading: /^# /,
  subheading: /^## /,
};
/** Any list or heading a line starts with */
const ANY_LINE_MARK = /^(?:[+-] |\d+\. |#{1,2} )/;

const lineMark = (kind: LineKind, n: number): string =>
  kind === 'bullet' ? '+ ' : kind === 'number' ? `${n}. ` : kind === 'heading' ? '# ' : '## ';

/**
 * A list or a heading on or off for every line the selection touches. On, it
 * takes the place of whatever list or heading those lines had (bullets become
 * numbers); off when every line already has it.
 */
export function toggleLines(value: string, start: number, end: number, kind: LineKind): FlowEdit {
  const from = value.lastIndexOf('\n', start - 1) + 1;
  // A selection ending at the start of a line does not take that line in
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  let to = value.indexOf('\n', last);
  if (to < 0) to = value.length;
  const lines = value.slice(from, to).split('\n');
  if (lines.every((l) => !l.trim())) {
    const mark = lineMark(kind, 1);
    return {
      value: value.slice(0, start) + mark + value.slice(end),
      selectionStart: start + mark.length,
      selectionEnd: start + mark.length,
    };
  }
  const has = LINE_HAS[kind];
  const allHave = lines.every((l) => !l.trim() || has.test(l));
  let n = 0;
  const block = lines
    .map((l) => {
      if (!l.trim()) return l;
      const bare = l.replace(ANY_LINE_MARK, '');
      if (allHave) return bare;
      n += 1;
      return lineMark(kind, n) + bare;
    })
    .join('\n');
  return {
    value: value.slice(0, from) + block + value.slice(to),
    selectionStart: from,
    selectionEnd: from + block.length,
  };
}

/** The selection as a link to `url`: `[text](url)`, the caret after it. */
export function insertLink(value: string, start: number, end: number, url: string): FlowEdit {
  const text = value.slice(start, end).replace(/[[\]]/g, '') || 'link';
  const md = `[${text}](${url})`;
  const caret = start + md.length;
  return {
    value: value.slice(0, start) + md + value.slice(end),
    selectionStart: caret,
    selectionEnd: caret,
  };
}

/** A block (a table, an image) on lines of its own where the caret is, selected. */
export function insertBlock(value: string, start: number, end: number, block: string): FlowEdit {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trail = !after || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const at = before.length + lead.length;
  return {
    value: before + lead + block + trail + after,
    selectionStart: at,
    selectionEnd: at + block.length,
  };
}

/** An image for a rich text block, inline as base64 (the only way Meta takes one). */
export const imageMarkdown = (alt: string, dataUrl: string): string =>
  `![${alt.replace(/[[\]\n]/g, ' ').trim()}](${dataUrl})`;

/** Whether a text uses any of the formatting a text or small print takes. */
export function hasFlowMarkdown(text: string): boolean {
  return (
    /\*\*[^*\n]+\*\*/.test(text) ||
    /(^|[^*])\*[^\s*][^*\n]*\*(?!\*)/.test(text) ||
    /~~[^~\n]+~~/.test(text) ||
    /\[[^\]\n]+\]\([^)\s]+\)/.test(text) ||
    /^(?:[+-] |\d+\. )/m.test(text)
  );
}

/** The formatting a Ctrl+key press asks for in a box, or null. */
export function flowFormatForKey(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): 'bold' | 'italic' | null {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return null;
  const key = e.key.toLowerCase();
  return key === 'b' ? 'bold' : key === 'i' ? 'italic' : null;
}

/** "Flow JSON 6.3" as [6, 3], to compare versions by number */
export function flowVersion(v: unknown): [number, number] | null {
  const m = typeof v === 'string' ? /^(\d+)\.(\d+)$/.exec(v.trim()) : null;
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Whether version `v` is `major.minor` or later (an unreadable one is not) */
export function versionAtLeast(v: unknown, major: number, minor: number): boolean {
  const ver = flowVersion(v);
  return !!ver && (ver[0] > major || (ver[0] === major && ver[1] >= minor));
}
