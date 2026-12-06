'use client';

import type { ComponentProps } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

type IntentLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'prefetch'> & { href: string };

/**
 * A link in a long list (the Browse chips, Latest jobs, the footer's links)
 * that loads its page ahead only when someone is about to use it: the
 * pointer reaches it, it gets keyboard focus, or a touch starts on it.
 *
 * A plain <Link> loads every link as it comes into view, so scrolling past
 * these lists sent one request per link, each a page render on our servers:
 * 117 down /jobs and 74 down the homepage (6 Dec 2026). The same load now
 * starts a moment before the click instead.
 */
export default function IntentLink({
  href,
  onMouseEnter,
  onFocus,
  onTouchStart,
  ...props
}: IntentLinkProps) {
  const router = useRouter();
  const loadAhead = () => {
    try {
      router.prefetch(href);
    } catch {
      // Only a head start: the click works without it
    }
  };
  return (
    <Link
      {...props}
      href={href}
      prefetch={false}
      onMouseEnter={(e) => {
        loadAhead();
        onMouseEnter?.(e);
      }}
      onFocus={(e) => {
        loadAhead();
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        loadAhead();
        onTouchStart?.(e);
      }}
    />
  );
}
