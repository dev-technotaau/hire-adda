import { Extension, type CommandProps, type Editor, type Extensions } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, Color } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';

/**
 * What the rich text editor (ui/RichTextEditor) can hold, by what the text
 * becomes:
 * - `page` (the site: job descriptions, help desk replies), whose sanitiser
 *   keeps headings 2–4 (backend utils/rich-text);
 * - `email`, which keeps every level;
 * - `post` (30 Nov 2026), a community post: headings 3–4, under the post's
 *   own, and the feed's fixed colours (lib/community/palette).
 *
 * `page` and `email` must keep giving exactly what they always have
 * (__tests__/rich-text-extensions.test.ts).
 */
export type RichTextKind = 'page' | 'email' | 'post';

/** The heading levels each kind keeps; the toolbar offers the first three */
export const HEADING_LEVELS: Record<RichTextKind, Array<1 | 2 | 3 | 4 | 5 | 6>> = {
  page: [2, 3, 4],
  email: [1, 2, 3, 4, 5, 6],
  post: [3, 4],
};

export type ListKind = 'bulletList' | 'orderedList';

/** Where a line's content starts and ends */
interface Line {
  start: number;
  end: number;
}

/**
 * Make each line of the text blocks the selection covers a block of its own,
 * and select those blocks for the list to take in (4 Dec 2026). A cursor
 * takes in every line of its block. A selection takes in the lines it
 * reaches, and lines outside it stay joined as they were. Empty lines
 * between them go, and so do breaks before the first line or after the
 * last. Blocks already in a list stay as they are. Says whether anything
 * changed.
 */
function splitLines({ tr, commands }: CommandProps): boolean {
  const { hardBreak, listItem } = tr.doc.type.schema.nodes;
  const { selection } = tr;
  const { $from } = selection;
  const cursor = selection.empty && $from.parent.isTextblock;
  const from = cursor ? $from.start() : selection.from;
  const to = cursor ? $from.end() : selection.to;
  const range = tr.doc.resolve(from).blockRange(tr.doc.resolve(to));
  if (!hardBreak || !range) return false;
  // What to take out: a run of breaks (and empty lines) between two lines,
  // which becomes a block break, or one before the first line or after the
  // last, which just goes
  const cuts: Array<Line & { split: boolean }> = [];
  tr.doc.nodesBetween(range.start, range.end, (block, pos) => {
    if (block.type === listItem) return false;
    if (!block.isTextblock) return true;
    const lines: Line[] = [];
    let line: Line | null = null;
    let breakFirst = false;
    for (let i = 0, at = pos + 1; i < block.childCount; i++) {
      const child = block.child(i);
      if (child.type === hardBreak) {
        if (line) lines.push(line);
        else if (lines.length === 0) breakFirst = true;
        line = null;
      } else if (!child.isText || (child.text ?? '').trim() !== '') {
        if (line) line.end = at + child.nodeSize;
        else line = { start: at, end: at + child.nodeSize };
      }
      at += child.nodeSize;
    }
    const breakLast = !line && lines.length > 0;
    if (line) lines.push(line);
    const reached = lines.flatMap((l, i) => (l.start <= to && l.end >= from ? [i] : []));
    if (reached.length === 0) return false;
    const first = reached[0];
    const last = reached[reached.length - 1];
    for (let i = Math.max(first - 1, 0); i <= Math.min(last, lines.length - 2); i++) {
      cuts.push({ start: lines[i].end, end: lines[i + 1].start, split: true });
    }
    if (breakFirst && first === 0) cuts.push({ start: pos + 1, end: lines[0].start, split: false });
    if (breakLast && last === lines.length - 1) {
      cuts.push({ start: lines[last].end, end: pos + block.nodeSize - 1, split: false });
    }
    return false;
  });
  if (cuts.length === 0) return false;
  const stepsBefore = tr.steps.length;
  // From the end back, so every place still holds when it's reached. The
  // block is split after the breaks and they're then taken out, so the end
  // of a line stays the end of its block and the start of the next is the
  // start of the next block
  for (const cut of cuts.sort((a, b) => b.start - a.start)) {
    if (cut.split) tr.split(cut.end);
    tr.delete(cut.start, cut.end);
  }
  const moved = tr.mapping.slice(stepsBefore);
  commands.setTextSelection({ from: moved.map(from, 1), to: moved.map(to, -1) });
  return true;
}

/**
 * Make what's selected a list, or take it out of one, as the toolbar's list
 * buttons and their shortcuts do (4 Dec 2026). Each line becomes an item of
 * its own. A pasted message keeps its lines together in one paragraph, joined
 * by line breaks (chatTextHtml in lib/rich-text-paste, and many sites' HTML),
 * and a list made of that paragraph had all of them as one item. Inside a
 * list it does what it always did: items are never split. The cursor, or
 * what was selected, stays where it was.
 */
export function toggleListByLines(editor: Editor, list: ListKind): boolean {
  const inList = editor.isActive('bulletList') || editor.isActive('orderedList');
  const before = editor.state.selection;
  let split = false;
  const chain = editor.chain().focus();
  if (!inList) {
    chain.command((props) => {
      if (props.dispatch) split = splitLines(props);
      return true;
    });
  }
  if (list === 'bulletList') chain.toggleBulletList();
  else chain.toggleOrderedList();
  if (split) {
    chain.command(({ tr }) => {
      tr.setSelection(before.map(tr.doc, tr.mapping));
      return true;
    });
  }
  return chain.run();
}

/** The list shortcuts, going through toggleListByLines */
const ListLines = Extension.create({
  name: 'listLines',
  // Before StarterKit's own list shortcuts
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-8': () => toggleListByLines(this.editor, 'bulletList'),
      'Mod-Shift-7': () => toggleListByLines(this.editor, 'orderedList'),
    };
  },
});

export function richTextExtensions(kind: RichTextKind, placeholder?: string): Extensions {
  return [
    // A list from a pasted message: one item per line (toggleListByLines)
    ListLines,
    // StarterKit already bundles bold/italic/underline/strike/heading/lists/
    // blockquote/horizontalRule + undo/redo. Disable its link so the custom
    // Link config below (no open-on-click) is the single link extension.
    StarterKit.configure({
      link: false,
      heading: { levels: HEADING_LEVELS[kind] },
      // Posts have no code blocks: the API would keep only their words
      ...(kind === 'post' ? { codeBlock: false as const } : {}),
    }),
    Link.configure({ openOnClick: false, HTMLAttributes: { class: 'text-primary underline' } }),
    Placeholder.configure({ placeholder: placeholder || 'Start writing...' }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyle,
    Color,
    Highlight.configure({ multicolor: true }),
  ];
}
