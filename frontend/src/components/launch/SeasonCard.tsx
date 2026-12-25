'use client';

import type { ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import type { Scene } from '@/components/mascot/Mascot';
import { cn } from '@/lib/utils';

// Its room is kept, so nothing moves when it arrives
const Mascot = dynamic(() => import('@/components/mascot/Mascot'), { ssr: false });

const CHEER: Scene = [['announce', 1.95]];

interface SeasonCardProps {
  title: string;
  text: string;
  /** Something good has just happened: its robot calls out once. Otherwise it stands. */
  cheers?: boolean;
  /** In place of the robot */
  figure?: ReactNode;
  /** Beside the words from a tablet up, under them on a phone */
  action?: ReactNode;
  /** Under the words, as wide as the card on a phone */
  children?: ReactNode;
  /** A name for the clicks inside (`data-track-area`) */
  area: string;
  onClose?: () => void;
}

/** A calm winter card for a dashboard: the logo's robot stands in the snow beside the words */
export default function SeasonCard({
  title,
  text,
  cheers = false,
  figure,
  action,
  children,
  area,
  onClose,
}: SeasonCardProps) {
  return (
    <section
      aria-label={title}
      data-track-area={area}
      className="relative rounded-2xl border border-[#cfe0f7] bg-gradient-to-r from-[#e6effc] via-[#f3f8fe] to-white p-4 shadow-sm sm:p-5"
    >
      {/* The snow it stands in. Only this is cut to the card's corners: the lists
          of the fields inside must open past its edge */}
      <div
        aria-hidden="true"
        className="absolute inset-0 hidden overflow-hidden rounded-2xl sm:block"
      >
        <svg
          viewBox="0 0 400 40"
          preserveAspectRatio="none"
          className="absolute bottom-0 left-0 h-9 w-96 text-white"
        >
          <path d="M0 14C50 2 110 4 170 16S320 34 400 40H0z" fill="currentColor" />
        </svg>
      </div>
      <div className="relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 sm:gap-x-5">
        <div className={cn('self-end', children && 'sm:row-span-2')}>
          {figure ?? (
            <div className="-mb-1 h-16 w-[4.5rem] sm:h-20 sm:w-[5.6rem]">
              <Mascot opening={cheers ? CHEER : undefined} winter className="h-full w-full" />
            </div>
          )}
        </div>
        <div
          className={cn(
            'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6',
            children && 'sm:self-end',
          )}
        >
          <div className={onClose && 'pr-7 sm:pr-0'}>
            <h2 className="text-primary-dark text-lg font-extrabold tracking-tight">{title}</h2>
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{text}</p>
          </div>
          {action && <div className={onClose ? 'shrink-0 sm:mr-8' : 'shrink-0'}>{action}</div>}
        </div>
        {children && <div className="col-span-2 sm:col-span-1 sm:col-start-2">{children}</div>}
      </div>
      {onClose && (
        <Tooltip content="Close" position="left" className="absolute top-2 right-2">
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close: ${title}`}
            data-track-cta={`${area}_close`}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </Tooltip>
      )}
    </section>
  );
}
