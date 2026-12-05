import Link from 'next/link';
import { CirclePlay, ExternalLink } from 'lucide-react';
import Card from '@/components/ui/Card';
import { officePhotoAlt } from '@/lib/image-alt';
import type { VideoEmbed } from '@/lib/video-embed';

/** An office photo as the company page has it */
export interface OfficePhoto {
  url: string;
  caption?: string;
  location?: string;
}

/** The office photos a company's JSON holds, each with an address */
export function officePhotosOf(value: unknown): OfficePhoto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((p: { url?: unknown; caption?: unknown; location?: unknown } | null) =>
    p && typeof p.url === 'string' && p.url
      ? [
          {
            url: p.url,
            ...(typeof p.caption === 'string' && p.caption ? { caption: p.caption } : {}),
            ...(typeof p.location === 'string' && p.location ? { location: p.location } : {}),
          },
        ]
      : [],
  );
}

/** Tiles in a row on a wide screen: the video, then photos */
const TILES = 3;

/**
 * The company's video and its first office photos, on the Overview tab (owner
 * decision, 4 Dec 2026). The Gallery tab (`?tab=gallery`) is a view of the
 * same page, whose canonical address is the page itself, so search engines
 * never saw what was only there. The Gallery tab still has every photo.
 *
 * Wide screens: one row of three, the video first. Phones: the video across
 * the card, then two photos. No 'use client': the page renders on the server.
 */
export default function OfficeMediaStrip({
  companyName,
  city,
  video,
  photos,
  galleryHref,
}: {
  companyName: string;
  /** The company's city, for a photo with no place of its own */
  city?: string | null;
  video: VideoEmbed | null;
  photos: OfficePhoto[];
  /** The Gallery tab, when the page has one */
  galleryHref?: string;
}) {
  const shown = photos.slice(0, video ? TILES - 1 : TILES);
  if (!video && shown.length === 0) return null;
  const more = photos.length > shown.length;
  const heading =
    video && photos.length > 0 ? 'Photos and video' : video ? 'Company video' : 'Office photos';

  return (
    <Card padding="lg">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-bold text-[var(--text)]">{heading}</h2>
        {more && galleryHref && (
          <Link
            // This page's own Gallery tab (also in the employer's preview)
            href={galleryHref}
            scroll={false}
            className="text-primary text-sm font-medium hover:underline"
          >
            See all {photos.length} photos
          </Link>
        )}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {video && (
          <li className="col-span-2 sm:col-span-1">
            {video.kind === 'link' ? (
              // Not a YouTube or Vimeo link: no player to embed, so it opens where it lives
              <a
                href={video.watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] px-3 text-center text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--border-hover)]"
              >
                <CirclePlay className="text-primary h-8 w-8" aria-hidden="true" />
                <span>
                  Watch {companyName}&apos;s video
                  <ExternalLink
                    className="ml-1 inline h-3.5 w-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </span>
              </a>
            ) : (
              // YouTube's no-cookie player or Vimeo's (lib/video-embed.ts; both in the CSP frame-src)
              <div className="aspect-video overflow-hidden rounded-xl bg-black">
                <iframe
                  src={video.embedUrl}
                  title={`${companyName} video`}
                  loading="lazy"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full"
                />
              </div>
            )}
            <p className="mt-1 px-1 text-xs text-[var(--text-muted)]">Company video</p>
          </li>
        )}
        {shown.map((photo, i) => {
          const words = [photo.caption, photo.location].filter(Boolean).join(' · ');
          return (
            // The third has no room beside the others on a phone
            <li key={`${photo.url}-${i}`} className={i === 2 ? 'max-sm:hidden' : undefined}>
              {/* Office photos come in as they were uploaded, as on the Gallery tab */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photo.url}
                alt={officePhotoAlt({
                  company: companyName,
                  caption: photo.caption,
                  location: photo.location,
                  city,
                  index: i,
                  count: photos.length,
                })}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full rounded-xl object-cover"
              />
              {words && <p className="mt-1 px-1 text-xs text-[var(--text-muted)]">{words}</p>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
