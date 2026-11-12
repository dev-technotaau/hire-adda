'use client';

import type { ReactNode } from 'react';
import { showToast } from '@/components/ui/Toast';

/**
 * PreviewSurface — makes a "see it as they see it" preview look-only
 * (11 Nov 2026: the employer's Preview as candidate, the candidate's Preview
 * as employer).
 *
 * The page inside renders exactly as the other side sees it, but its actions
 * mustn't act for the person previewing: following their own company,
 * applying to or saving their own job, sharing it, counting analytics,
 * reporting or reviewing their own company, downloading their own CV as an
 * employer. A click on a link or button is answered with `message` instead,
 * except:
 *   - controls inside `[data-preview-allow]`: the tabs, and the Jobs tab's
 *     filters and pages, which the preview needs to move around;
 *   - links to another site (and mailto:/tel:) or to a `#` anchor:
 *     harmless, and what the viewer would open.
 * Keyboard activation arrives as a click too, so it is covered.
 */
export default function PreviewSurface({
  children,
  message,
}: {
  children: ReactNode;
  /** What the other side can do here, e.g. "Candidates can follow, apply and open links here." */
  message: string;
}) {
  return (
    <div
      onClickCapture={(e) => {
        const target = e.target as HTMLElement | null;
        const control = target?.closest<HTMLElement>(
          'a[href], button, [role="button"], [role="link"], summary',
        );
        if (!control || !e.currentTarget.contains(control)) return;
        if (control.closest('[data-preview-allow]')) return;
        if (control instanceof HTMLAnchorElement) {
          const href = control.getAttribute('href') ?? '';
          if (href.startsWith('#')) return;
          // Another site, mailto: or tel: ("null" origin)
          if (control.origin !== window.location.origin) return;
        }
        e.preventDefault();
        e.stopPropagation();
        showToast.info('This is a preview', { id: 'preview-surface', description: message });
      }}
    >
      {children}
    </div>
  );
}
