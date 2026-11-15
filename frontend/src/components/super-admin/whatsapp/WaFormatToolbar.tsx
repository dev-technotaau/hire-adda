'use client';

import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';
import { WA_FORMATS, waFormatShortcutLabel } from '@/lib/wa-format';

/**
 * WhatsApp's eight formats as one row of buttons: bold, italic, strikethrough,
 * monospace, inline code, bulleted and numbered lists, and quotes. Drawn by the
 * composer and every editor whose text WhatsApp formats, so none of them offers
 * fewer than the rest.
 *
 * The buttons keep the field's selection (a press would otherwise blur it, and
 * the selection to format would be gone by the time the handler ran).
 */
export default function WaFormatToolbar({
  onFormat,
  disabled = false,
  className,
  size = 'sm',
  inlineOnly = false,
}: {
  /** Called with the format's marker; apply it with applyWaFormat */
  onFormat: (marker: string) => void;
  disabled?: boolean;
  className?: string;
  /** Icon size: `sm` 14px (compact editors), `md` 16px */
  size?: 'sm' | 'md';
  /**
   * The five formats inside a line only (bold, italic, strikethrough,
   * monospace, inline code): for a one-line value, such as a template's {{1}},
   * where a list or a quote cannot start
   */
  inlineOnly?: boolean;
}) {
  const formats = inlineOnly ? WA_FORMATS.filter((f) => f.kind === 'wrap') : WA_FORMATS;
  return (
    <div
      role="toolbar"
      aria-label="WhatsApp formatting"
      className={cn('flex flex-wrap items-center gap-0.5', className)}
    >
      {formats.map((f) => {
        const shortcut = waFormatShortcutLabel(f);
        return (
          <Tooltip key={f.label} content={shortcut ? `${f.label} (${shortcut})` : f.label}>
            <button
              type="button"
              aria-label={f.label}
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onFormat(f.marker)}
              className="rounded p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-40"
            >
              <f.icon className={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'} aria-hidden="true" />
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
