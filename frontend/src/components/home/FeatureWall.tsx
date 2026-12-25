'use client';

import { useId, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown } from 'lucide-react';
import Button from '@/components/ui/Button';
import { usePauseOffscreen } from '@/hooks/use-pause-offscreen';
import { cn } from '@/lib/utils';
import css from './TrustMarquee.module.css';

export interface FeatureGroup {
  title: string;
  features: (readonly [icon: string, label: string])[];
}

/**
 * The rows of features (TrustMarquee.tsx). They drift past while they are on the
 * screen. "See all features" stops them and lays them all out by group, for
 * whoever wants to read them or can't read what moves.
 */
export default function FeatureWall({ groups }: { groups: FeatureGroup[] }) {
  const [all, setAll] = useState(false);
  const id = useId();
  const wall = useRef<HTMLDivElement>(null);
  const pauseOffscreen = usePauseOffscreen<HTMLDivElement>();

  const toggle = () => {
    setAll(!all);
    if (!all) return;
    // The page has just become much shorter: back to the rows, not somewhere further down
    requestAnimationFrame(() =>
      wall.current?.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );
  };

  return (
    <div ref={pauseOffscreen}>
      <div ref={wall} id={id} data-all={all || undefined} className={css.wall}>
        {groups.map(({ title, features }) => (
          <div key={title} className={css.row}>
            <h3 className={css.title}>{title}</h3>
            <ul className={css.pills} style={{ '--pills': features.length } as CSSProperties}>
              {features.map(([icon, label]) => (
                <li key={label}>
                  <svg aria-hidden="true">
                    <use href={`/icons/features.svg#${icon}`} />
                  </svg>
                  {label}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-8 text-center">
        <Button
          variant="outline"
          className="rounded-full bg-white"
          aria-expanded={all}
          aria-controls={id}
          onClick={toggle}
          data-track-area="features"
          data-track-cta={all ? 'features_less' : 'features_all'}
          rightIcon={
            <ChevronDown
              className={cn('h-4 w-4 transition-transform', all && 'rotate-180')}
              aria-hidden="true"
            />
          }
        >
          {all ? 'Show less' : 'See all features'}
        </Button>
      </div>
    </div>
  );
}
