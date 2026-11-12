'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Text cut at a few lines with a "Read more" that shows the rest (12 Nov
 * 2026: a leader's bio on the company page had no way past three lines).
 * The button shows only when the text is really cut. It carries
 * `data-preview-allow`, so the employer's "Preview as candidate" can open it
 * too (components/common/PreviewSurface.tsx).
 */

const CLAMP: Record<2 | 3 | 4 | 5, string> = {
  2: 'line-clamp-2',
  3: 'line-clamp-3',
  4: 'line-clamp-4',
  5: 'line-clamp-5',
};

export default function ExpandableText({
  text,
  lines = 3,
  className,
  buttonClassName,
}: {
  text: string;
  lines?: 2 | 3 | 4 | 5;
  className?: string;
  buttonClassName?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);

  return (
    <>
      <p ref={ref} className={cn('whitespace-pre-line', className, !open && CLAMP[lines])}>
        {text}
      </p>
      {(cut || open) && (
        <button
          type="button"
          data-preview-allow
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            'text-primary mt-1 cursor-pointer text-xs font-semibold hover:underline',
            buttonClassName,
          )}
        >
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  );
}
