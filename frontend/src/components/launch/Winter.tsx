'use client';

/**
 * The winter the public and sign-in pages wear until the end of January 2027
 * (user, 25 Dec 2026): snow over the top of each page, snow on the header's
 * buttons, the logo's robot in a muffler, and a snowy morning above the
 * footer. The dates: lib/launch.ts. The drawings: NewYear.tsx.
 */
import { useState, type ComponentProps } from 'react';
import { Snowflake } from 'lucide-react';
import Logo from '@/components/common/Logo';
import Tooltip from '@/components/ui/Tooltip';
import { usePauseOffscreen } from '@/hooks/use-pause-offscreen';
import { useStill, useTurnedOff } from '@/hooks/use-still';
import { cn } from '@/lib/utils';
import { turnMotion, useArt, useWinter } from './season';

interface SeasonLogoProps extends Omit<ComponentProps<typeof Logo>, 'winter'> {
  /** The usual logo all the same: the staff portal has no season */
  plain?: boolean;
}

/** The site's logo, dressed for the season. After it, it is just <Logo>. */
export function SeasonLogo({ plain = false, ...props }: SeasonLogoProps) {
  const winter = useWinter() && !plain;
  return <Logo {...props} winter={winter} />;
}

/** Settled snow, for a button in a box of its own (`relative`) */
export function WinterCap() {
  const winter = useWinter();
  const { art } = useArt();
  return winter && art ? (
    <span aria-hidden="true">
      <art.ButtonSnow />
    </span>
  ) : null;
}

interface PageSnowProps {
  /** Behind the page's own content, which needs a z-index: snow never falls over a form */
  behind?: boolean;
  /** There is a header of 5rem over the top of the page */
  underHeader?: boolean;
}

/**
 * Snow over the top of the page, for 20 seconds. It takes no room and no taps,
 * and scrolls away with what it falls on. Its button stays when the snow has
 * gone: it turns off everything of the season that moves, and on again.
 * On a public page it goes right after the header and falls over the page; on
 * a sign-in page (`behind`) it fills the box it is in, behind the form.
 */
export function PageSnow({ behind = false, underHeader = false }: PageSnowProps) {
  const winter = useWinter();
  const { art } = useArt();
  const still = useStill();
  const turnedOff = useTurnedOff();
  const [melted, setMelted] = useState(false);
  const pauseOffscreen = usePauseOffscreen<HTMLDivElement>();
  // Where nothing ever moves there is nothing to turn on
  if (!winter || !art || (still && !turnedOff)) return null;

  const snow = !still && !melted && (
    <div
      ref={pauseOffscreen}
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute',
        behind ? 'inset-0' : 'inset-x-0 -top-20 h-[min(100dvh,56rem)]',
      )}
    >
      <art.PageFlakes onMelted={() => setMelted(true)} />
    </div>
  );
  const label = turnedOff ? 'Turn on the animations' : 'Turn off the animations';
  const button = (
    <div
      className={cn(
        'absolute right-3 sm:right-5',
        behind ? 'z-20' : '-mt-20',
        underHeader ? 'top-24' : 'top-4',
      )}
    >
      <Tooltip content={label} position="left">
        <button
          type="button"
          onClick={() => {
            // On again means all of it: the snow over this page falls once more
            setMelted(false);
            turnMotion(turnedOff);
          }}
          aria-label={label}
          data-track-area="winter"
          data-track-cta={turnedOff ? 'animations_on' : 'animations_off'}
          className={cn(
            'relative flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-white/90 shadow-sm transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:outline-none',
            turnedOff ? 'text-[var(--text-muted)]' : 'text-primary',
          )}
        >
          <Snowflake className="h-4 w-4" aria-hidden="true" />
          {turnedOff && (
            // Struck through, with a white edge to part it from the flake
            <span
              aria-hidden="true"
              className="absolute h-5 w-0.5 -rotate-45 rounded-full bg-current ring-1 ring-white"
            />
          )}
        </button>
      </Tooltip>
    </div>
  );

  return (
    <div
      className={cn('motion-reduce:hidden print:hidden', behind ? 'contents' : 'relative z-30 h-0')}
    >
      {snow}
      {button}
    </div>
  );
}

/** Above the footer: a winter morning in India, and our wishes for the year */
export function WinterMorning() {
  const winter = useWinter();
  const { art, fresh, without } = useArt();
  const pauseOffscreen = usePauseOffscreen<HTMLElement>();
  if (!winter) return null;

  const wishes = (
    <div className="absolute inset-x-0 bottom-5 flex items-end justify-center gap-4 sm:bottom-3.5 sm:gap-8">
      {art && (
        <div aria-hidden="true" className="w-[92px] sm:w-32">
          <art.Robot />
        </div>
      )}
      <div className="text-center">
        <p className="text-primary-dark text-xl font-extrabold tracking-tight whitespace-nowrap sm:text-3xl">
          Happy New Year<span className={cn(art && 'sr-only')}> 2027</span>
        </p>
        {art && (
          <div aria-hidden="true" className="mx-auto mt-1 w-[158px] sm:mt-2 sm:w-56">
            <art.Year />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <section
      ref={pauseOffscreen}
      aria-label="New Year wishes"
      data-nosnippet
      data-fresh={fresh || undefined}
      // Its height is kept from the start, so nothing moves when the drawing
      // arrives. The snow covers the footer's top line (`-mb-px`)
      className="relative -mb-px h-[210px] overflow-hidden bg-gradient-to-b from-transparent via-[#e3edfb] via-30% to-[#bcd5f5] to-80% sm:h-[250px] lg:h-[270px] print:hidden"
    >
      {art ? <art.Morning>{wishes}</art.Morning> : without && wishes}
    </section>
  );
}

/** The same morning along the lower edge of a plain sign-in page, behind its card */
export function WinterBackdrop() {
  const winter = useWinter();
  const { art, fresh } = useArt();
  const pauseOffscreen = usePauseOffscreen<HTMLDivElement>();
  if (!winter || !art) return null;

  return (
    <div
      ref={pauseOffscreen}
      aria-hidden="true"
      data-fresh={fresh || undefined}
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[270px] bg-gradient-to-b from-transparent to-[#cfe0f7] to-80% print:hidden"
    >
      <art.Morning />
    </div>
  );
}
