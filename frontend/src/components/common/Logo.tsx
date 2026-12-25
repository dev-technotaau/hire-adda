'use client';

import Image from 'next/image';
import Link from 'next/link';
import Tooltip from '@/components/ui/Tooltip';
import { useLater, type Later } from '@/hooks/use-later';
import { useMotionOk } from '@/hooks/use-motion-ok';
import { useStill } from '@/hooks/use-still';
import { cn } from '@/lib/utils';

/**
 * The logo's robot, able to move. It comes once the page is up, and not at all
 * for someone who wants less motion or saves data, or on a phone with little
 * memory: the picture is whole without it.
 */
const ROBOT: Later<typeof import('@/components/mascot/LogoMascot')> = {
  file: null,
  load: () => import('@/components/mascot/LogoMascot'),
};

interface LogoProps {
  href?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  /**
   * At the top of a page its robot is alive (components/mascot/LogoMascot.tsx).
   * 'show': it greets whoever arrives. 'calm', where people work: it blinks and
   * looks at the mouse, and walks only for whoever points at it.
   */
  robot?: 'show' | 'calm';
  /** The robot in a muffler, with snow on its head (components/launch/Winter.tsx SeasonLogo) */
  winter?: boolean;
}

// The logo grows on every device, but mobile bumps are tuned to the
// surface each tier lands on so nothing overflows the chrome:
//   - `md` is the header/footer tier and lands in the DENSEST surface,
//     the mobile dashboard header (hamburger + logo on the left; search
//     icon, billing badge, bell and avatar menu on the right, all
//     shrink-0). The logo SVG is 205×48, so each +1 px of height adds
//     ~4.3 px of width — the mobile `md` is therefore raised only
//     modestly. Desktop (`sm:`) headers are a roomy 80 px (h-20) with
//     no hamburger past `lg`, so `md` grows to a prominent 70 px there.
//   - `sm` lands in the mobile sidebar header (logo + close only) and
//     `lg` on centered, unconstrained auth cards — both can grow more.
//   sm: 48 px → 64 px  (mobile sidebar)
//   md: 52 px → 70 px  (public header, dashboard header, footer, onboarding, MFA gates)
//   lg: 64 px → 96 px  (auth pages, portal login)
const sizeStyles = {
  sm: 'h-12 sm:h-16',
  md: 'h-[52px] sm:h-[70px]',
  lg: 'h-16 sm:h-24',
} as const;

export default function Logo({
  href = '/',
  className,
  size = 'md',
  robot,
  winter = false,
}: LogoProps) {
  const still = useStill();
  const wanted = useMotionOk() && !still && robot !== undefined;
  const { file } = useLater(ROBOT, wanted);
  const alive = wanted ? file : null;

  return (
    <Tooltip content="Go to homepage">
      <Link href={href} className="relative flex items-center">
        <Image
          src={winter ? '/icons/logo-winter.svg' : '/icons/logo.svg'}
          alt="HireAdda"
          width={205}
          height={48}
          className={cn(
            sizeStyles[size],
            'w-auto',
            className,
            // The picture's own robot gives way to the one that lies over it:
            // this is between the robot and the first letters
            alive && '[clip-path:inset(0_0_0_35.5%)]',
          )}
          priority
          fetchPriority="high"
        />
        {alive && <alive.LogoMascot winter={winter} calm={robot === 'calm'} />}
      </Link>
    </Tooltip>
  );
}
