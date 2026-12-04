'use client';

import type { Editor } from '@tiptap/react';
import { Ban, Check } from 'lucide-react';
import EmojiPicker from '@/components/super-admin/whatsapp/EmojiPicker';
import { POST_HIGHLIGHTS, POST_TEXT_COLOURS, type PaletteColour } from '@/lib/community/palette';
import { cn } from '@/lib/utils';
import Tooltip from './Tooltip';

/**
 * The extra tools for community posts in the rich text editor (RichTextEditor
 * with `kind="post"`): the feed's fixed text colours and highlights, all easy
 * to read, and emoji. Each opens as a strip under the toolbar, so it fits
 * any width.
 */

export type PostPanel = 'colour' | 'highlight' | 'emoji';

/** "rgb(30, 64, 175)", as browsers write it, as "#1e40af" */
export function hexOf(value: string | undefined): string | null {
  if (!value) return null;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value);
  if (!rgb) return value.toLowerCase();
  return `#${rgb
    .slice(1, 4)
    .map((n) => Number(n).toString(16).padStart(2, '0'))
    .join('')}`;
}

function Swatches({
  label,
  colours,
  current,
  onPick,
  text,
}: {
  label: string;
  colours: readonly PaletteColour[];
  current: string | null;
  onPick: (value: string | null) => void;
  /** Shown as coloured letters, not as boxes of colour */
  text?: boolean;
}) {
  const box =
    'flex h-9 w-9 items-center justify-center rounded-md border text-base font-bold transition-colors hover:border-[var(--border-hover)]';
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5 p-2">
      <Tooltip content="None">
        <button
          type="button"
          aria-label="None"
          aria-pressed={!current}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onPick(null)}
          className={cn(box, !current ? 'border-primary' : 'border-[var(--border)]')}
        >
          <Ban className="h-4 w-4 text-[var(--text-secondary)]" aria-hidden="true" />
        </button>
      </Tooltip>
      {colours.map((colour) => {
        const chosen = current === colour.value;
        return (
          <Tooltip key={colour.value} content={colour.name}>
            <button
              type="button"
              aria-label={colour.name}
              aria-pressed={chosen}
              // Keeps the words selected
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(chosen ? null : colour.value)}
              className={cn(
                box,
                chosen ? 'border-primary ring-primary/30 ring-2' : 'border-[var(--border)]',
              )}
              style={text ? { color: colour.value } : { backgroundColor: colour.value }}
            >
              {text ? 'A' : chosen && <Check className="h-4 w-4 text-slate-900" aria-hidden />}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

export function PostToolStrip({ editor, panel }: { editor: Editor; panel: PostPanel }) {
  return (
    <div className="border-b border-[var(--border)] bg-[var(--bg-secondary)]">
      {panel === 'colour' && (
        <Swatches
          text
          label="Text colour"
          colours={POST_TEXT_COLOURS}
          current={hexOf(editor.getAttributes('textStyle').color as string | undefined)}
          onPick={(value) =>
            value
              ? editor.chain().focus().setColor(value).run()
              : editor.chain().focus().unsetColor().run()
          }
        />
      )}
      {panel === 'highlight' && (
        <Swatches
          label="Highlight"
          colours={POST_HIGHLIGHTS}
          current={hexOf(editor.getAttributes('highlight').color as string | undefined)}
          onPick={(value) =>
            value
              ? editor.chain().focus().setHighlight({ color: value }).run()
              : editor.chain().focus().unsetHighlight().run()
          }
        />
      )}
      {panel === 'emoji' && (
        <EmojiPicker
          className="static w-full max-w-sm rounded-none border-0 shadow-none"
          onPick={(char) => editor.chain().focus().insertContent(char).run()}
        />
      )}
    </div>
  );
}
