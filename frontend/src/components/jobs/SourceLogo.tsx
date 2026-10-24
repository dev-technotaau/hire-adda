import type { SourceLogoInfo } from '@/types/job';

/**
 * The logo a source's licence requires on every advert, linked when the
 * licence gives a link (L7; Adzuna: "Jobs by Adzuna", at least 116×23 px).
 * Renders nothing for sources without one.
 */
export default function SourceLogo({
  logo,
  className,
}: {
  logo: SourceLogoInfo | null | undefined;
  className?: string;
}) {
  if (!logo?.logoUrl) return null;
  const [minWidth, minHeight] = logo.minLogoPx ?? [undefined, undefined];
  const img = (
    // A third-party label at the size its licence sets: next/image would resize it.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logo.logoUrl}
      alt={`Jobs by ${logo.sourceName}`}
      loading="lazy"
      style={{ minWidth, minHeight }}
      className="h-auto w-auto shrink-0"
    />
  );
  return logo.linkUrl ? (
    <a
      href={logo.linkUrl}
      target="_blank"
      rel={`${logo.rel} noopener`}
      className={className ?? 'inline-flex shrink-0'}
      onClick={(e) => e.stopPropagation()}
    >
      {img}
    </a>
  ) : (
    <span className={className ?? 'inline-flex shrink-0'}>{img}</span>
  );
}
