'use client';

/**
 * The logo's robot, lost in the fog beside a signpost: for a page or a search
 * that finds nothing (user, 25 Dec 2026). It looks to one side and the other,
 * then waits. The way back is the page's own words and buttons, so this says
 * nothing to a screen reader. It fills the box it is in (LostRobot.tsx, which
 * also loads it only when it is needed). The offline page has it in its own
 * HTML, where nothing else could be loaded.
 */
import { useWinter } from '@/components/launch/season';
import { usePauseOffscreen } from '@/hooks/use-pause-offscreen';
import { cn } from '@/lib/utils';
import css from './LostRobotScene.module.css';
import Mascot, { type Scene } from './Mascot';

const LOOKS_AROUND: Scene = [
  ['rest', 0.8],
  ['search', 7.8],
];

export default function LostRobotScene({ everyday = false }: { everyday?: boolean }) {
  // `everyday`: never in its winter clothes
  const winter = useWinter() && !everyday;
  const pauseOffscreen = usePauseOffscreen<HTMLDivElement>();
  return (
    <div ref={pauseOffscreen} aria-hidden="true" className="relative h-full w-full overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(closest-side,#d3e2f7_35%,transparent)]" />
      <Fog className={cn(css.far, 'top-[20%] left-[10%] h-[15%] w-[52%] opacity-80')} />
      <Signpost />
      <Mascot
        opening={LOOKS_AROUND}
        winter={winter}
        className="absolute bottom-[11%] left-[12%] h-[68%] w-[56%]"
      />
      <Fog className={cn(css.near, 'bottom-[8%] left-[22%] h-[17%] w-[62%]')} />
      <Fog className={cn(css.far, 'bottom-[2%] left-[6%] h-[16%] w-[58%] opacity-90')} />
    </div>
  );
}

const Fog = ({ className }: { className: string }) => (
  <div className={cn('absolute rounded-full bg-white blur-[9px]', className)} />
);

/** Two boards: one points on, one points back */
function Signpost() {
  return (
    <svg viewBox="0 0 80 120" className="absolute right-[13%] bottom-[12%] h-[62%]">
      <path d="M37 14h7v104h-7z" fill="#8a5a2b" stroke="#06152a" strokeWidth="2.6" />
      <path
        d="M12 24h50l12 10-12 10H12z"
        fill="#fb9006"
        stroke="#06152a"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M68 54H20L8 64l12 10h48z"
        fill="#fff"
        stroke="#06152a"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M24 34h26M30 64h28" stroke="#06152a" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
