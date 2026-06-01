import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';

interface LogoProps {
  href?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

// Mobile heights kept identical to the prior values (current sizing on
// phones reads well next to the rest of the chrome). The `sm:` prefix
// kicks in at the 640 px tablet/desktop breakpoint and bumps each tier
// to a substantially larger height — desktop visitors get a more
// prominent brand mark in the header, footer, dashboard chrome, and
// auth flow without crowding small screens.
//   sm: 40 px → 56 px  (header on dense surfaces, mobile sidebar)
//   md: 48 px → 64 px  (public header, dashboard header, footer)
//   lg: 56 px → 80 px  (auth pages, portal login, MFA gates)
const sizeStyles = {
  sm: 'h-10 sm:h-14',
  md: 'h-12 sm:h-16',
  lg: 'h-14 sm:h-20',
} as const;

export default function Logo({ href = '/', className, size = 'md' }: LogoProps) {
  const img = (
    <Image
      src="/icons/logo.svg"
      alt="HireAdda"
      width={205}
      height={48}
      className={cn(sizeStyles[size], 'w-auto', className)}
      priority
      fetchPriority="high"
    />
  );

  if (href) {
    return (
      <Tooltip content="Go to homepage">
        <Link href={href} className="flex items-center">
          {img}
        </Link>
      </Tooltip>
    );
  }

  return img;
}
