import { useId } from 'react';
import { BadgePercent } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * What a longer option saves (23 Dec 2026), in the brand's orange with white
 * words: a seal beside a big price, and a pill where there is less room. The
 * percent comes from the plan's own prices (lib/plan-terms.ts).
 */

/** A rosette's edge: 16 points between two circles, softened by a round stroke */
const EDGE = Array.from({ length: 32 }, (_, i) => {
  const r = i % 2 ? 38.5 : 43;
  const a = (Math.PI * i) / 16;
  return `${(48 + r * Math.sin(a)).toFixed(2)},${(48 - r * Math.cos(a)).toFixed(2)}`;
}).join(' ');

/** The seal: decorative, so the words beside it must say the saving too. */
export function SavingSeal({ percent, className }: { percent: number; className?: string }) {
  const id = useId();
  return (
    <svg
      viewBox="0 0 96 96"
      className={cn('drop-shadow-[0_4px_8px_rgb(168_88_6/0.28)]', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}-fill`} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#ffb038" />
          <stop offset="0.5" stopColor="#f5880a" />
          <stop offset="1" stopColor="#dd6b02" />
        </linearGradient>
        <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="48" cy="48" r="40" />
        </clipPath>
      </defs>
      <polygon
        points={EDGE}
        fill={`url(#${id}-fill)`}
        stroke={`url(#${id}-fill)`}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <circle
        cx="48"
        cy="48"
        r="34.5"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="1.25"
        strokeDasharray="2.5 3.2"
        strokeLinecap="round"
      />
      {/* One slow sheen, for people whose device allows motion */}
      <g clipPath={`url(#${id}-clip)`}>
        <rect
          x="0"
          y="4"
          width="34"
          height="88"
          fill={`url(#${id}-shine)`}
          className="animate-cta-shine motion-reduce:hidden"
        />
      </g>
      <text
        x="48"
        y="52"
        textAnchor="middle"
        fill="#fff"
        fontSize="24"
        fontWeight="800"
        letterSpacing="-0.8"
      >
        {percent}%
      </text>
      <text
        x="48.8"
        y="66"
        textAnchor="middle"
        fill="#fff"
        fontSize="10.5"
        fontWeight="700"
        letterSpacing="2"
      >
        OFF
      </text>
    </svg>
  );
}

const PILL = {
  /** On white and light tints */
  solid: 'bg-secondary text-white shadow-sm',
  /** On the orange and dark banners, where an orange pill would be lost */
  onColour: 'bg-white text-secondary-dark shadow-sm',
} as const;

/** "16% off", small enough for a tile's edge, a banner or a menu. */
export function SavingPill({
  percent,
  tone = 'solid',
  className,
}: {
  percent: number;
  tone?: keyof typeof PILL;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-4 font-bold whitespace-nowrap',
        PILL[tone],
        className,
      )}
    >
      <BadgePercent className="h-3 w-3" aria-hidden="true" />
      {percent}% off
    </span>
  );
}
