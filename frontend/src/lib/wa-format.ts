import {
  Bold,
  Italic,
  Strikethrough,
  SquareCode,
  Code,
  List,
  ListOrdered,
  TextQuote,
  type LucideIcon,
} from 'lucide-react';

// WhatsApp text-formatting helpers (plain-string utilities). The rich renderer
// lives in components/super-admin/whatsapp/MessageText.tsx; these are for places
// that need a plain string — compact previews and detection.
//
//   *bold*  _italic_  ~strikethrough~  ```monospace```  `inline code`
//   > quote   - / * bullet list   1. numbered list

/** Remove WhatsApp formatting markers, leaving clean readable text — for the
 *  conversation-list snippet and quoted-reply previews (single-line, truncated). */
export function stripWhatsAppFormatting(text: string): string {
  if (!text) return text;
  return text
    .replace(/```([\s\S]+?)```/g, '$1')
    .replace(/`([^`\n]+?)`/g, '$1')
    .replace(/\*(\S(?:[^*\n]*?\S)?)\*/g, '$1')
    .replace(/_(\S(?:[^_\n]*?\S)?)_/g, '$1')
    .replace(/~(\S(?:[^~\n]*?\S)?)~/g, '$1')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '')
    .replace(/^[ \t]*(\d+)\.[ \t]+/gm, '$1. ');
}

/** Whether the text likely contains any WhatsApp formatting (gates the live
 *  composer preview so plain messages stay clutter-free). */
export function hasWaFormatting(text: string): boolean {
  return /[*_~`]/.test(text) || /^[ \t]*(?:>|[-*][ \t]|\d+\.[ \t])/m.test(text);
}

// ── Editing side: the toolbar definition and the marker toggle ──

/** One of WhatsApp's formats, as a toolbar button applies it. */
export interface WaFormat {
  label: string;
  /** What it puts around a selection (`wrap`), or at the start of each line (`line`) */
  marker: string;
  kind: 'wrap' | 'line';
  /** Ctrl/Cmd + this key (+ Shift when `shift`), as in a word processor */
  shortcut: string | null;
  shift?: boolean;
  icon: LucideIcon;
}

/**
 * Every format WhatsApp renders: bold, italic, strikethrough and monospace, and
 * the four added in February 2024 (bulleted and numbered lists, quotes, inline
 * code). Described in ONE place: the composer, every editor's formatting bar and
 * the template builder all draw this list.
 */
export const WA_FORMATS: readonly WaFormat[] = [
  { label: 'Bold', marker: '*', kind: 'wrap', shortcut: 'b', icon: Bold },
  { label: 'Italic', marker: '_', kind: 'wrap', shortcut: 'i', icon: Italic },
  {
    label: 'Strikethrough',
    marker: '~',
    kind: 'wrap',
    shortcut: 'x',
    shift: true,
    icon: Strikethrough,
  },
  { label: 'Monospace', marker: '```', kind: 'wrap', shortcut: 'm', shift: true, icon: SquareCode },
  { label: 'Inline code', marker: '`', kind: 'wrap', shortcut: 'e', icon: Code },
  { label: 'Bulleted list', marker: '- ', kind: 'line', shortcut: '8', shift: true, icon: List },
  {
    label: 'Numbered list',
    marker: '1. ',
    kind: 'line',
    shortcut: '7',
    shift: true,
    icon: ListOrdered,
  },
  { label: 'Quote', marker: '> ', kind: 'line', shortcut: '9', shift: true, icon: TextQuote },
];

/** "Ctrl+Shift+8" for a format's shortcut, or null when it has none. */
export function waFormatShortcutLabel(f: WaFormat): string | null {
  if (!f.shortcut) return null;
  return `Ctrl+${f.shift ? 'Shift+' : ''}${f.shortcut.toUpperCase()}`;
}

/**
 * The format a key press asks for (Ctrl/Cmd + its key, with Shift when the
 * format needs it), or undefined. Shift+8 is read by its code: the character it
 * types differs by keyboard layout.
 */
export function waFormatForKey(e: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
  code?: string;
}): WaFormat | undefined {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return undefined;
  const key = e.code?.startsWith('Digit')
    ? e.code.slice(5)
    : e.code?.startsWith('Key')
      ? e.code.slice(3).toLowerCase()
      : e.key.toLowerCase();
  return WA_FORMATS.find((f) => f.shortcut === key && !!f.shift === e.shiftKey);
}

export interface FormatResult {
  /** The whole field's new value. */
  value: string;
  /** Where the selection should sit afterwards — INSIDE the markers. */
  selectionStart: number;
  selectionEnd: number;
}

/** What each line format looks like at the start of a line, its own or another's. */
const LINE_PREFIX: Record<string, RegExp> = {
  '- ': /^[ \t]*[-*][ \t]+/,
  '1. ': /^[ \t]*\d+\.[ \t]+/,
  '> ': /^[ \t]*>[ \t]?/,
};
const ANY_LINE_PREFIX = /^[ \t]*(?:[-*][ \t]+|\d+\.[ \t]+|>[ \t]?)/;

/**
 * Put a list or quote prefix on every line the selection touches, or take it
 * off when they all have it already. A numbered list counts 1, 2, 3 down the
 * lines, and switching a bulleted list to a numbered one (or a quote) swaps the
 * prefix rather than stacking two. Blank lines inside a selection stay blank.
 */
function applyLineFormat(value: string, start: number, end: number, prefix: string): FormatResult {
  const lineStart = value.lastIndexOf('\n', start - 1) + 1;
  // A selection ending just after a line break stops at that line, not the next
  const stop = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const found = value.indexOf('\n', stop);
  const lineEnd = found === -1 ? value.length : found;
  const lines = value.slice(lineStart, lineEnd).split('\n');
  const own = LINE_PREFIX[prefix];
  const filled = lines.filter((l) => l.trim());
  const allHave = filled.length > 0 && filled.every((l) => own.test(l));
  let n = 0;
  const next = lines
    .map((line) => {
      if (allHave) return line.replace(own, '');
      if (!line.trim() && lines.length > 1) return line;
      n += 1;
      const bare = line.replace(ANY_LINE_PREFIX, '');
      return `${prefix === '1. ' ? `${n}. ` : prefix}${bare}`;
    })
    .join('\n');
  const result = value.slice(0, lineStart) + next + value.slice(lineEnd);
  // One line: the caret at its end, ready to type. Several: the block selected.
  return lines.length === 1
    ? {
        value: result,
        selectionStart: lineStart + next.length,
        selectionEnd: lineStart + next.length,
      }
    : { value: result, selectionStart: lineStart, selectionEnd: lineStart + next.length };
}

/**
 * Apply one of WA_FORMATS (by its marker) to the selection: wrap it, or unwrap
 * it when it is already wrapped (`*` twice must not leave `**text**`, which
 * WhatsApp shows as asterisks around bold text); or, for a list or a quote,
 * prefix the lines it touches (applyLineFormat). With an empty selection a wrap
 * inserts the markers and parks the caret between them, so the operator can
 * simply type.
 */
export function applyWaFormat(
  value: string,
  start: number,
  end: number,
  marker: string,
): FormatResult {
  if (LINE_PREFIX[marker]) return applyLineFormat(value, start, end, marker);

  const selected = value.slice(start, end);
  const before = value.slice(0, start);
  const after = value.slice(end);

  // Already wrapped, either inside the selection or immediately around it.
  const wrappedInside =
    selected.length >= marker.length * 2 &&
    selected.startsWith(marker) &&
    selected.endsWith(marker);
  if (wrappedInside) {
    const inner = selected.slice(marker.length, selected.length - marker.length);
    return {
      value: before + inner + after,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }
  // Around it — but a single backtick right inside a ``` block is not inline code
  const aroundIsLonger = marker === '`' && (before.endsWith('``') || after.startsWith('``'));
  if (before.endsWith(marker) && after.startsWith(marker) && !aroundIsLonger) {
    const nextBefore = before.slice(0, before.length - marker.length);
    const nextAfter = after.slice(marker.length);
    return {
      value: nextBefore + selected + nextAfter,
      selectionStart: start - marker.length,
      selectionEnd: start - marker.length + selected.length,
    };
  }

  const inner = start + marker.length;
  return {
    value: before + marker + selected + marker + after,
    selectionStart: inner,
    selectionEnd: inner + selected.length,
  };
}
