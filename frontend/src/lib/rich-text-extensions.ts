import type { Extensions } from '@tiptap/react';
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

export function richTextExtensions(kind: RichTextKind, placeholder?: string): Extensions {
  return [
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
