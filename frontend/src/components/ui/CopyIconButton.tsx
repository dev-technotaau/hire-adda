'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';

const TICK_MS = 1500;

interface CopyIconButtonProps {
  value: string;
  /** What it copies, for the tooltip and screen readers: "Copy user ID" */
  label: string;
}

/** A small copy button to stand beside a value: an ID, a reference, a number. */
export default function CopyIconButton({ value, label }: CopyIconButtonProps) {
  const [copied, setCopied] = useState(false);
  const reset = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(reset.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.clearTimeout(reset.current);
      reset.current = window.setTimeout(() => setCopied(false), TICK_MS);
    } catch {
      // A browser can refuse the clipboard: never a tick for a copy that didn't happen
      showToast.error('Copy didn’t work: select the text and copy it');
    }
  };

  return (
    <Tooltip content={copied ? 'Copied' : label} inline>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? 'Copied' : label}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-tertiary)] hover:text-[var(--text)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]/40 focus-visible:outline-none"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
    </Tooltip>
  );
}
