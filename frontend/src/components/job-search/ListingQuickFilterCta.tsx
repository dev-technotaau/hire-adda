'use client';

/**
 * A filter suggestion between the cards of the public job listing (12 Nov
 * 2026): "Looking for better pay?" with salary floors, "How do you like to
 * work?" with work modes. Picking one applies that filter, as the filter
 * panel would. Shown only while that filter isn't set; it can be hidden for
 * the rest of the visit (sessionStorage).
 *
 * The listing renders it after its results arrive (never on the server),
 * so reading sessionStorage while rendering is safe here.
 */

import { useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';

const HIDDEN_KEY = 'ha_listing_hidden_ctas';

function hiddenIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

const TONES = {
  success: {
    box: 'border-emerald-200/80 from-emerald-50 via-white to-white',
    chip: 'hover:border-emerald-400 hover:text-emerald-700 focus-visible:outline-emerald-600',
  },
  accent: {
    box: 'border-accent/25 from-accent-50 via-white to-white',
    chip: 'hover:border-accent hover:text-accent-700 focus-visible:outline-[var(--accent)]',
  },
};

interface Props {
  /** Names it for hiding and for click tracking */
  id: string;
  art: ReactNode;
  title: string;
  description: string;
  options: Array<{ label: string; value: string }>;
  onPick: (value: string) => void;
  tone?: keyof typeof TONES;
}

export default function ListingQuickFilterCta({
  id,
  art,
  title,
  description,
  options,
  onPick,
  tone = 'success',
}: Props) {
  const [hidden, setHidden] = useState(() => hiddenIds().includes(id));
  if (hidden) return null;

  const hide = () => {
    setHidden(true);
    try {
      window.sessionStorage.setItem(HIDDEN_KEY, JSON.stringify([...hiddenIds(), id]));
    } catch {
      // Storage off: hidden for this page only
    }
  };
  const look = TONES[tone];

  return (
    <div
      role="region"
      aria-label={title}
      className={cn(
        '@container relative overflow-hidden rounded-2xl border bg-gradient-to-r p-4 pr-10 sm:p-5 sm:pr-11',
        look.box,
      )}
    >
      <Tooltip content="Hide this suggestion" className="absolute top-2 right-2">
        <button
          type="button"
          onClick={hide}
          aria-label="Hide this suggestion"
          className="rounded-full p-1.5 text-[var(--text-muted)] transition-colors hover:bg-white hover:text-[var(--text)]"
        >
          <X className="h-4 w-4" />
        </button>
      </Tooltip>
      <div className="flex items-center gap-4">
        <div className="hidden shrink-0 @md:block">{art}</div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[var(--text)] @lg:text-base">{title}</p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)] @lg:text-sm">{description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {options.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => onPick(option.value)}
                className={cn(
                  'rounded-full border border-[var(--border)] bg-white px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap text-[var(--text)] shadow-sm transition-all hover:-translate-y-px hover:shadow focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0',
                  look.chip,
                )}
                data-track-cta={`listing_filter_${id}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
