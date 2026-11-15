'use client';

import { useRef, type RefObject } from 'react';
import {
  Bold,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Strikethrough,
  Table,
  type LucideIcon,
} from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { promptDialog } from '@/components/ui/dialog-service';
import { cn } from '@/lib/utils';
import {
  FLOW_FORMATS,
  RICH_IMAGE_MAX_BYTES,
  RICH_IMAGE_TYPES,
  TABLE_TEMPLATE,
  imageMarkdown,
  insertBlock,
  insertLink,
  toggleEmphasis,
  toggleLines,
  toggleStrike,
  type FlowEdit,
  type FlowFormatId,
} from '@/lib/flow-markdown';

const ICON: Record<FlowFormatId, LucideIcon> = {
  bold: Bold,
  italic: Italic,
  strike: Strikethrough,
  bullet: List,
  number: ListOrdered,
  link: Link2,
  heading: Heading1,
  subheading: Heading2,
  table: Table,
  image: ImagePlus,
};

/**
 * The formatting bar for text inside a WhatsApp Flow, in Meta's markdown for
 * Flows (not WhatsApp's chat markers): bold, italic, strikethrough, bulleted
 * and numbered lists and links on a text or small print, and on a rich text
 * block headings, tables and images too.
 *
 * The buttons keep the box's selection (a press would otherwise blur it, and
 * the selection to format would be gone by the time the handler ran).
 */
export default function FlowFormatToolbar({
  value,
  target,
  onEdit,
  rich = false,
  disabled = false,
  className,
}: {
  value: string;
  /** The box being formatted: its selection is what each button formats */
  target: RefObject<HTMLTextAreaElement | null>;
  /** The edited text, and where its selection goes */
  onEdit: (edit: FlowEdit) => void;
  /** A rich text block: headings, tables and images as well */
  rich?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  // Where an image picked from the file dialog goes
  const pending = useRef<{ start: number; end: number } | null>(null);
  const formats = FLOW_FORMATS.filter((f) => rich || !f.richOnly);

  const selection = () => {
    const el = target.current;
    return {
      start: el?.selectionStart ?? value.length,
      end: el?.selectionEnd ?? value.length,
    };
  };

  const apply = async (id: FlowFormatId) => {
    const { start, end } = selection();
    switch (id) {
      case 'bold':
      case 'italic':
        onEdit(toggleEmphasis(value, start, end, id));
        return;
      case 'strike':
        onEdit(toggleStrike(value, start, end));
        return;
      case 'bullet':
      case 'number':
      case 'heading':
      case 'subheading':
        onEdit(toggleLines(value, start, end, id));
        return;
      case 'table':
        onEdit(insertBlock(value, start, end, TABLE_TEMPLATE));
        return;
      case 'image':
        pending.current = { start, end };
        fileRef.current?.click();
        return;
      case 'link': {
        const url = await promptDialog({
          title: 'Link',
          label: 'Address it opens',
          placeholder: 'https://',
          defaultValue: 'https://',
          confirmLabel: 'Add link',
          required: true,
        });
        if (url === null) return;
        if (!/^https?:\/\/\S+$/i.test(url.trim())) {
          showToast.error('Enter an address starting with https://');
          return;
        }
        onEdit(insertLink(value, start, end, url.trim()));
        return;
      }
      default:
        return;
    }
  };

  const onImage = (file: File | undefined) => {
    const at = pending.current ?? selection();
    pending.current = null;
    if (!file) return;
    if (!RICH_IMAGE_TYPES.includes(file.type)) {
      showToast.error('A PNG, JPEG or WebP image');
      return;
    }
    if (file.size > RICH_IMAGE_MAX_BYTES) {
      showToast.error(
        `Images go inside the form itself, so ${Math.round(RICH_IMAGE_MAX_BYTES / 1024)} KB at most`,
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const alt = file.name.replace(/\.[^.]+$/, '');
      onEdit(insertBlock(value, at.start, at.end, imageMarkdown(alt, reader.result)));
    };
    reader.onerror = () => showToast.error('The image could not be read');
    reader.readAsDataURL(file);
  };

  return (
    <div
      role="toolbar"
      aria-label="Flow formatting"
      className={cn('flex flex-wrap items-center gap-0.5', className)}
    >
      {formats.map((f) => {
        const Icon = ICON[f.id];
        const tip = f.shortcut ? `${f.label} (Ctrl+${f.shortcut.toUpperCase()})` : f.label;
        return (
          <Tooltip key={f.id} content={tip}>
            <button
              type="button"
              aria-label={f.label}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void apply(f.id)}
              className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-40"
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
        );
      })}
      {rich && (
        <input
          ref={fileRef}
          type="file"
          accept={RICH_IMAGE_TYPES.join(',')}
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            onImage(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      )}
    </div>
  );
}
