import { gradientOf, PUBLISHER_GRADIENTS } from '@/lib/community/palette';
import type { Publisher } from '@/lib/community/types';
import { cn } from '@/lib/utils';

/**
 * A publisher's picture (docs/community-feed/PLAN.md 6.8): the default
 * publisher's logo, or the first letter of any other's first name on their
 * own gradient. Their name is always beside it, so it's only decoration.
 */

const SIZES = {
  sm: 'h-8 w-8 text-sm',
  md: 'h-11 w-11 text-lg',
  lg: 'h-14 w-14 text-2xl',
} as const;

export default function PublisherAvatar({
  publisher,
  size = 'md',
  className,
}: {
  publisher: Pick<Publisher, 'logo' | 'letter' | 'gradient'>;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  if (publisher.logo) {
    return (
      // Already the size it's shown at
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={publisher.logo}
        alt=""
        width={56}
        height={56}
        loading="lazy"
        decoding="async"
        className={cn(
          'shrink-0 rounded-full border border-[var(--border)] bg-white object-contain',
          SIZES[size],
          className,
        )}
      />
    );
  }
  const gradient = PUBLISHER_GRADIENTS[publisher.gradient % PUBLISHER_GRADIENTS.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full leading-none font-bold text-white select-none',
        SIZES[size],
        className,
      )}
      style={{ backgroundImage: gradientOf(gradient) }}
    >
      {publisher.letter}
    </span>
  );
}
