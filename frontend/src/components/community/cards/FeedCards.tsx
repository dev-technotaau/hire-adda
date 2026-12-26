'use client';

import { useEffect, useRef, useState } from 'react';
import type { FeedFilters, FeedSummary } from '@/lib/community/api';
import { cardsFor, RAIL_CARDS, type BetweenCard, type CardFacts } from '@/lib/community/cards';
import type { Plan } from '@/types/billing';
import { cn } from '@/lib/utils';
import Card from './cards';
import type { HiddenCards } from './use-hidden-cards';
import { useViewer } from './use-viewer';

/** Where the feed's cards go: beside the posts, and between them (docs/community-feed/PLAN.md 5.10). */

/** What the cards show that isn't about who's looking. The server reads it. */
export interface CardData {
  summary: FeedSummary | null;
  /** Open jobs on the whole site */
  openJobs: number | null;
}

export interface Cards {
  facts: CardFacts;
  plan: Plan | null;
}

/** Null: there are none. "waiting": it isn't known yet who's looking. */
export function useCards(
  on: boolean,
  data: CardData,
  feed: CardFacts['feed'],
): Cards | 'waiting' | null {
  const found = useViewer();
  if (!on || found?.viewer.kind === 'staff') return null;
  if (!found) return 'waiting';
  const { viewer, plan } = found;
  return {
    plan,
    facts: {
      viewer,
      onSale: plan ? plan.features.filter((f) => f.included).map((f) => f.key) : null,
      summary: data.summary,
      openJobs: data.openJobs,
      feed,
    },
  };
}

/**
 * Beside the posts, on wider screens. A short rail stays in view below the
 * header. A taller one scrolls with the posts until its last card, which
 * then stays in view, clear of the floating buttons.
 */
export function CardRail({
  cards,
  onApply,
}: {
  cards: Cards | 'waiting';
  onApply?: (filters: FeedFilters) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <aside aria-label="More from Hire Adda" className="hidden min-w-0 lg:block">
      <div
        ref={box}
        className="sticky space-y-4"
        style={{
          top: `min(6rem + var(--launch-bar-h, 0px), 100dvh - ${height}px - 8.5rem)`,
        }}
      >
        {cards !== 'waiting' &&
          cardsFor(RAIL_CARDS, cards.facts).map((name) => (
            <Card
              key={name}
              name={name}
              where="rail"
              facts={cards.facts}
              plan={cards.plan}
              onApply={onApply}
            />
          ))}
      </div>
    </aside>
  );
}

/**
 * A card between posts. Hiding it leaves a note that only screen readers
 * hear, and keeps the keyboard's place there.
 */
export function CardSlot({
  name,
  cards,
  hidden,
  onApply,
  as: Box = 'li',
  className,
}: {
  name: BetweenCard;
  cards: Cards;
  hidden: HiddenCards;
  onApply?: (filters: FeedFilters) => void;
  as?: 'li' | 'div';
  className?: string;
}) {
  const note = useRef<HTMLParagraphElement>(null);
  const justHidden = useRef(false);
  const gone = hidden.now.has(name);
  useEffect(() => {
    if (gone && justHidden.current) note.current?.focus({ preventScroll: true });
    justHidden.current = false;
  }, [gone]);

  if (gone) {
    return (
      <Box className="sr-only">
        <p ref={note} tabIndex={-1}>
          Hidden for the rest of your visit
        </p>
      </Box>
    );
  }
  return (
    <Box className={cn('min-w-0', className)}>
      <Card
        name={name}
        where="between"
        facts={cards.facts}
        plan={cards.plan}
        onApply={onApply}
        onHide={() => {
          justHidden.current = true;
          hidden.hide(name);
        }}
        onDone={() => hidden.finish(name)}
      />
    </Box>
  );
}
