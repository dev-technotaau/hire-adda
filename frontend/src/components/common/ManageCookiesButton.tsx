'use client';

import type { ReactNode } from 'react';
import { openCookieSettings } from '@/components/common/CookieConsent';
import Tooltip from '@/components/ui/Tooltip';

interface ManageCookiesButtonProps {
  /** Replaces the footer's text-link look (Legal & Docs shows it as a button) */
  className?: string;
  /** The label; "Manage Cookies" when not given */
  children?: ReactNode;
}

export default function ManageCookiesButton({ className, children }: ManageCookiesButtonProps) {
  return (
    <Tooltip content="Open cookie preferences">
      <button
        type="button"
        onClick={openCookieSettings}
        className={
          className ??
          'hover:text-primary text-left text-sm text-[var(--text-secondary)] transition-colors'
        }
      >
        {children ?? 'Manage Cookies'}
      </button>
    </Tooltip>
  );
}
