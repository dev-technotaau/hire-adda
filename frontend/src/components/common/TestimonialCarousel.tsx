'use client';

/**
 * TestimonialCarousel — reusable, auto-advancing testimonial slider.
 *
 * Used on the enhanced candidate & employer auth pages (between the CTA banner
 * and the FAQ). One active testimonial card at a time with a directional slide
 * transition, prev/next arrows and clickable dots.
 *
 *   • variant="employer" — emphasises the company via a logo tile (real logo
 *     image if provided, else a brand monogram fallback).
 *   • variant="candidate" — emphasises the person via an initials avatar.
 *
 * Behaviour: auto-advances (~6.5s), pauses on hover/focus, and honours the
 * user's `prefers-reduced-motion` setting (no autoplay when reduced).
 *
 * LIGHT-MODE ONLY — the surrounding auth pages are light-only.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Pause, Play, Quote, Star } from 'lucide-react';

export interface Testimonial {
  /** The testimonial body. */
  quote: string;
  /** Person's full name. */
  name: string;
  /** Person's designation, e.g. "Head of HR" (employer) or "Software Engineer" (candidate). */
  title: string;
  /** Company / context line, e.g. "TalentEdge Solutions" or "Now at a leading fintech". */
  company: string;
  /** Optional company logo path (employer). Falls back to a monogram tile if missing/broken. */
  logo?: string;
  /** Optional headshot photo path (candidate). Falls back to a monogram avatar if missing/broken. */
  avatar?: string;
  /** Star rating 1–5. */
  rating: number;
}

interface TestimonialCarouselProps {
  variant: 'employer' | 'candidate';
  heading: string;
  subheading?: string;
  testimonials: Testimonial[];
  /** Tailwind background utility for the section wrapper. */
  className?: string;
}

const AUTOPLAY_MS = 6500;

/** Two-letter monogram: first letters of the first two words, else first two chars. */
function monogram(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0]?.slice(0, 2) ?? '').toUpperCase();
}

const slide = {
  enter: (dir: number) => ({ x: dir > 0 ? 48 : -48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir > 0 ? -48 : 48, opacity: 0 }),
};

export default function TestimonialCarousel({
  variant,
  heading,
  subheading,
  testimonials,
  className = 'bg-[var(--bg-secondary)]',
}: TestimonialCarouselProps) {
  const count = testimonials.length;
  const [[index, dir], setPage] = useState<[number, number]>([0, 0]);
  const [isPlaying, setIsPlaying] = useState(true);
  const reducedMotion = useReducedMotion();
  const paused = useRef(false);

  const paginate = useCallback(
    (direction: number) => {
      setPage(([i]) => [(((i + direction) % count) + count) % count, direction]);
    },
    [count],
  );

  const goTo = useCallback((target: number) => {
    setPage(([i]) => [target, target >= i ? 1 : -1]);
  }, []);

  // Auto-advance while playing; hover/focus transiently pauses via the ref, and
  // the Pause/Play control fully stops it (interval cleared) per WCAG 2.2.2.
  // Disabled entirely for users who prefer reduced motion.
  useEffect(() => {
    if (count <= 1 || !isPlaying || reducedMotion) return;
    const id = window.setInterval(() => {
      if (!paused.current) setPage(([i]) => [(i + 1) % count, 1]);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [count, isPlaying, reducedMotion]);

  if (count === 0) return null;

  const t = testimonials[index];

  return (
    <section className={`${className} px-4 py-14 sm:py-20`} aria-label={heading}>
      <div className="mx-auto max-w-4xl">
        <div className="mb-10 text-center">
          <h2 className="text-3xl font-bold text-[var(--text)] sm:text-4xl">{heading}</h2>
          {subheading && (
            <p className="mx-auto mt-3 max-w-2xl text-[var(--text-secondary)]">{subheading}</p>
          )}
        </div>

        <div
          className="relative"
          role="group"
          aria-roledescription="carousel"
          aria-label={`${heading} — testimonial ${index + 1} of ${count}`}
          onMouseEnter={() => {
            paused.current = true;
          }}
          onMouseLeave={() => {
            paused.current = false;
          }}
          onFocusCapture={() => {
            paused.current = true;
          }}
          onBlurCapture={() => {
            paused.current = false;
          }}
        >
          <div className="overflow-hidden">
            <AnimatePresence mode="wait" custom={dir} initial={false}>
              <motion.figure
                key={index}
                custom={dir}
                variants={slide}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: reducedMotion ? 0 : 0.4, ease: 'easeOut' }}
                className="mx-auto flex min-h-[280px] max-w-2xl flex-col rounded-3xl border border-[var(--border)] bg-white p-7 shadow-sm sm:min-h-[260px] sm:p-10"
              >
                <Quote className="text-primary/25 h-9 w-9 flex-none" aria-hidden />

                <div
                  className="mt-3 flex gap-0.5"
                  role="img"
                  aria-label={`Rated ${t.rating} out of 5`}
                >
                  {Array.from({ length: t.rating }).map((_, i) => (
                    <Star
                      key={i}
                      className="h-4 w-4 fill-[var(--warning)] text-[var(--warning)]"
                      aria-hidden
                    />
                  ))}
                </div>

                <blockquote className="mt-4 flex-1 text-lg leading-relaxed text-[var(--text-secondary)] sm:text-xl">
                  &ldquo;{t.quote}&rdquo;
                </blockquote>

                <figcaption className="mt-6 flex items-center gap-4">
                  {variant === 'employer' ? (
                    <LogoTile name={t.company} logo={t.logo} />
                  ) : (
                    <Avatar name={t.name} avatar={t.avatar} />
                  )}
                  <div>
                    <p className="font-semibold text-[var(--text)]">{t.name}</p>
                    <p className="text-sm text-[var(--text-muted)]">
                      {t.title} &middot; {t.company}
                    </p>
                  </div>
                </figcaption>
              </motion.figure>
            </AnimatePresence>
          </div>

          {count > 1 && (
            <div className="mt-6 flex items-center justify-center gap-4">
              {!reducedMotion && (
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? 'Pause testimonials' : 'Play testimonials'}
                  className="hover:border-primary hover:text-primary flex h-10 w-10 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-white text-[var(--text-secondary)] transition-colors"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => paginate(-1)}
                aria-label="Previous testimonial"
                className="hover:border-primary hover:text-primary flex h-10 w-10 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-white text-[var(--text-secondary)] transition-colors"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2">
                {testimonials.map((item, i) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => goTo(i)}
                    aria-label={`Go to testimonial ${i + 1}`}
                    aria-current={i === index}
                    className={`h-2 rounded-full transition-all ${
                      i === index
                        ? 'bg-primary w-6'
                        : 'w-2 bg-[var(--border)] hover:bg-[var(--text-muted)]'
                    }`}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => paginate(1)}
                aria-label="Next testimonial"
                className="hover:border-primary hover:text-primary flex h-10 w-10 flex-none items-center justify-center rounded-full border border-[var(--border)] bg-white text-[var(--text-secondary)] transition-colors"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Employer — company logo tile: real logo image if provided, else a brand monogram. */
function LogoTile({ name, logo }: { name: string; logo?: string }) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(logo) && !failed;

  return (
    <div className="flex h-12 w-12 flex-none items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-sm">
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={logo}
          alt={name}
          className="h-full w-full object-contain p-1.5"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="from-primary to-primary-hover flex h-full w-full items-center justify-center bg-gradient-to-br text-sm font-bold text-white">
          {monogram(name)}
        </span>
      )}
    </div>
  );
}

/** Candidate — headshot photo if provided, else an initials avatar. */
function Avatar({ name, avatar }: { name: string; avatar?: string }) {
  const [failed, setFailed] = useState(false);

  if (avatar && !failed) {
    return (
      <div className="h-12 w-12 flex-none overflow-hidden rounded-full ring-2 ring-[var(--border)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={avatar}
          alt={name}
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div className="bg-primary-light flex h-12 w-12 flex-none items-center justify-center rounded-full">
      <span className="text-primary text-sm font-bold">{monogram(name)}</span>
    </div>
  );
}
