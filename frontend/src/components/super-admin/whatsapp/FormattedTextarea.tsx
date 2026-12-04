'use client';

import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { useFieldId } from '@/hooks/use-field-id';
import { applyWaFormat, hasWaFormatting, waFormatForKey } from '@/lib/wa-format';
import WaFormatToolbar from '@/components/super-admin/whatsapp/WaFormatToolbar';
import MessageText from '@/components/super-admin/whatsapp/MessageText';
import TrackedLinkPicker, {
  insertAtCaret,
} from '@/components/super-admin/whatsapp/TrackedLinkPicker';

interface FormattedTextareaProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  id?: string;
  className?: string;
  /** A note under the box */
  helperText?: string;
  disabled?: boolean;
  /**
   * One line of text (a footer): Enter does not break the line, and a pasted
   * line break becomes a space.
   */
  singleLine?: boolean;
  /** Show how WhatsApp will render it, under the box (default on) */
  preview?: boolean;
  /**
   * The tracked-link button (default on): put in a link that counts its clicks
   * and credits each to the person who clicked. Off where the customer types
   * the text (a QR code's message) or the text is approved once for everyone.
   */
  linkPicker?: boolean;
  /** A box inside a chat: the links are read with the inbox (see TrackedLinkPicker) */
  inChat?: boolean;
}

/**
 * A text box for anything WhatsApp formats: the formatting bar with all eight
 * of WhatsApp's formats (bold, italic, strikethrough, monospace, inline code,
 * bulleted and numbered lists, quotes), their keyboard shortcuts, and a preview
 * of the message as the customer will see it. The markers are plain text that
 * WhatsApp renders on the recipient's device.
 *
 * Shared by every editor of a WhatsApp message: welcome and away messages,
 * keyword replies, saved replies, FAQ answers, bot steps, captions, interactive
 * message bodies and footers, send-later messages and ad welcome messages.
 */
export default function FormattedTextarea({
  value,
  onChange,
  label,
  placeholder,
  rows = 4,
  maxLength,
  id,
  className,
  helperText,
  disabled = false,
  singleLine = false,
  preview = true,
  linkPicker = true,
  inChat = false,
}: FormattedTextareaProps) {
  // Nothing gives it an id, so its label went nowhere (30 Nov 2026)
  const { fieldId } = useFieldId(id, label);
  const ref = useRef<HTMLTextAreaElement>(null);

  const applyFormat = (marker: string) => {
    const el = ref.current;
    if (!el || disabled) return;
    const r = applyWaFormat(value, el.selectionStart, el.selectionEnd, marker);
    const next = singleLine ? r.value.replace(/\r?\n/g, ' ') : r.value;
    if (maxLength != null && next.length > maxLength) return;
    onChange(next);
    // Restore focus + selection after React re-renders the controlled value.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(r.selectionStart, r.selectionEnd);
    });
  };

  const insertLink = (url: string) => {
    const el = ref.current;
    const r = insertAtCaret(value, el, url);
    if (maxLength != null && r.value.length > maxLength) return;
    onChange(r.value);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(r.caret, r.caret);
    });
  };

  const showPreview = preview && !!value.trim() && hasWaFormatting(value);

  return (
    <div className={className}>
      {label && (
        <label htmlFor={fieldId} className="mb-1 block text-sm font-medium text-[var(--text)]">
          {label}
        </label>
      )}
      <div className="overflow-hidden rounded-lg border border-[var(--border)] focus-within:border-[var(--primary)]">
        <div className="flex items-center gap-1 border-b border-[var(--border)] bg-[var(--bg-secondary)] px-1.5 py-0.5">
          <WaFormatToolbar onFormat={applyFormat} disabled={disabled} />
          {linkPicker && (
            <TrackedLinkPicker onInsert={insertLink} inChat={inChat} disabled={disabled} />
          )}
          <span className="ml-auto hidden pr-1 text-[10px] text-[var(--text-muted)] sm:inline">
            WhatsApp formatting
          </span>
        </div>
        <textarea
          ref={ref}
          id={fieldId}
          value={value}
          onChange={(e) =>
            onChange(singleLine ? e.target.value.replace(/\r?\n/g, ' ') : e.target.value)
          }
          onKeyDown={(e) => {
            const f = waFormatForKey(e);
            if (f) {
              e.preventDefault();
              applyFormat(f.marker);
              return;
            }
            if (singleLine && e.key === 'Enter') e.preventDefault();
          }}
          rows={singleLine ? 1 : rows}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          dir="auto"
          className={cn(
            'block w-full resize-none bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] outline-none disabled:opacity-60',
          )}
        />
      </div>
      <div className="mt-0.5 flex items-start justify-between gap-2">
        {helperText ? (
          <p className="text-[11px] text-[var(--text-muted)]">{helperText}</p>
        ) : (
          <span />
        )}
        {maxLength != null && (
          <p className="shrink-0 text-right text-[10px] text-[var(--text-muted)]">
            {value.length}/{maxLength}
          </p>
        )}
      </div>
      {showPreview && (
        <div className="mt-1 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5">
          <p className="mb-0.5 text-[10px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
            Preview
          </p>
          <MessageText text={value} className="text-sm text-[var(--text)]" />
        </div>
      )}
    </div>
  );
}
