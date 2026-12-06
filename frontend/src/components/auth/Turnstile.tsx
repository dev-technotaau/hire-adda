'use client';

import { useEffect, useRef, useState } from 'react';
import { Turnstile as TurnstileWidget } from '@marsidev/react-turnstile';

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';

/**
 * Whether forms show the widget, and so must wait for its token before sending.
 * A form that may send more than once takes its token from useTurnstileToken.
 */
export const TURNSTILE_ENABLED = Boolean(SITE_KEY);

// Cloudflare's "normal" widget is a fixed 300px wide; "compact" is 150px
// wide (and 140px tall). A form card on a small phone (a 280–375px screen
// less the page and card padding) has less than 300px, so it gets compact.
const NORMAL_WIDTH = 300;

interface TurnstileProps {
  onSuccess: (token: string) => void;
  onError?: () => void;
  onExpire?: () => void;
}

export default function Turnstile({ onSuccess, onError, onExpire }: TurnstileProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  // Unknown until the box is measured, so the widget renders once at the
  // right size rather than at 300px first
  const [size, setSize] = useState<'normal' | 'compact' | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const pick = () => setSize(box.clientWidth >= NORMAL_WIDTH ? 'normal' : 'compact');
    pick();
    // Follows a rotation or a resized window (the library re-renders the
    // widget when its size changes)
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(pick);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  if (!SITE_KEY) return null;

  return (
    // contain:inline-size keeps the widget from widening the box it sits in
    // (in a stacked grid the 300px widget held its column, and the page, open
    // past a narrow screen), so the measured width is the room really there
    <div ref={boxRef} className="mt-4 flex justify-center [contain:inline-size]">
      {size && (
        <TurnstileWidget
          siteKey={SITE_KEY}
          onSuccess={onSuccess}
          onError={() => {
            console.error('[Turnstile] Challenge failed');
            onError?.();
          }}
          onExpire={onExpire}
          options={{
            theme: 'light',
            size,
          }}
        />
      )}
    </div>
  );
}
