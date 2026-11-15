'use client';

import { useId, useRef } from 'react';
import { cn } from '@/lib/utils';
import { applyWaFormat, hasWaFormatting, waFormatForKey } from '@/lib/wa-format';
import WaFormatToolbar from '@/components/super-admin/whatsapp/WaFormatToolbar';
import MessageText from '@/components/super-admin/whatsapp/MessageText';
import TrackedLinkPicker, {
  insertAtCaret,
} from '@/components/super-admin/whatsapp/TrackedLinkPicker';

interface FormattedInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  helperText?: string;
  error?: string;
  /** `sm` 32px tall (compact rows), `md` 40px */
  inputSize?: 'sm' | 'md';
  maxLength?: number;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  /**
   * Show how WhatsApp will render the value, under the field. Off by default:
   * these fields usually sit next to a preview of the whole message.
   */
  preview?: boolean;
  /** The tracked-link button (default on): a link in a value counts its clicks too */
  linkPicker?: boolean;
  /** A box inside a chat: the links are read with the inbox (see TrackedLinkPicker) */
  inChat?: boolean;
}

/**
 * One line of text that WhatsApp formats inside a message: a template's {{1}}
 * value, which lands in the approved body. It takes the five formats that work
 * inside a line (bold, italic, strikethrough, monospace, inline code) as
 * buttons and with the composer's shortcuts. Meta refuses a line break in a
 * template value, so the line formats (lists, quotes) are not offered.
 *
 * A token such as {{name|there}} can be formatted as a whole: the server keeps
 * the markers round the value it puts in (`*{{name}}*` → `*Asha*`).
 */
export default function FormattedInput({
  value,
  onChange,
  label,
  placeholder,
  helperText,
  error,
  inputSize = 'md',
  maxLength,
  disabled = false,
  required,
  id,
  preview = false,
  linkPicker = true,
  inChat = false,
}: FormattedInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const autoId = useId();
  const inputId = id ?? autoId;

  const applyFormat = (marker: string) => {
    const el = ref.current;
    if (!el || disabled) return;
    const r = applyWaFormat(
      value,
      el.selectionStart ?? value.length,
      el.selectionEnd ?? value.length,
      marker,
    );
    if (maxLength != null && r.value.length > maxLength) return;
    onChange(r.value);
    // Restore focus + selection after React re-renders the controlled value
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
    <div className="w-full">
      {label && (
        <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-[var(--text)]">
          {label}
          {required && <span className="text-error ml-0.5">*</span>}
        </label>
      )}
      <div
        className={cn(
          'flex w-full items-center gap-1 rounded-lg border border-[var(--border)] bg-white pr-1 transition-colors duration-200',
          'focus-within:border-primary focus-within:ring-primary/20 focus-within:ring-2',
          disabled && 'bg-[var(--bg-secondary)] opacity-60',
          error && 'border-error focus-within:border-error focus-within:ring-error/20',
        )}
      >
        <input
          ref={ref}
          id={inputId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl+B, Ctrl+I and the rest of the inline formats; a list or a
            // quote has nowhere to go in one line
            const f = waFormatForKey(e);
            if (f?.kind !== 'wrap') return;
            e.preventDefault();
            applyFormat(f.marker);
          }}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={disabled}
          required={required}
          aria-invalid={error ? true : undefined}
          dir="auto"
          className={cn(
            'min-w-0 flex-1 bg-transparent px-3 text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-muted)] disabled:cursor-not-allowed',
            inputSize === 'sm' ? 'h-8' : 'h-10',
          )}
        />
        <WaFormatToolbar
          onFormat={applyFormat}
          disabled={disabled}
          inlineOnly
          className="shrink-0 flex-nowrap"
        />
        {linkPicker && (
          <TrackedLinkPicker onInsert={insertLink} inChat={inChat} disabled={disabled} />
        )}
      </div>
      {error && <p className="text-error mt-1 text-sm">{error}</p>}
      {helperText && !error && (
        <p className="mt-1 text-sm text-[var(--text-muted)]">{helperText}</p>
      )}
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
