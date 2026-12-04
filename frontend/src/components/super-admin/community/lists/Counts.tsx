'use client';

import {
  Eye,
  Flag,
  Forward,
  Link2,
  MousePointerClick,
  Phone,
  ThumbsDown,
  ThumbsUp,
  Users,
  Vote,
  type LucideIcon,
} from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { countLabel } from '@/components/community/RollingNumber';
import { cn } from '@/lib/utils';
import type { PostCounts, StaffRow } from '@/types/community-admin';

/** A post's counts (docs/community-feed/PLAN.md 6.5): staff always see all of them. */

export const REASON_NAMES: Record<string, string> = {
  EXPIRED: 'It has expired',
  WRONG_DETAILS: 'Wrong details',
  NO_REPLY: 'No reply',
  LOOKS_FAKE: 'Looks fake',
  NONE: 'No reason given',
};

export const CHANNEL_NAMES: Record<string, string> = {
  WHATSAPP: 'WhatsApp',
  LINKEDIN: 'LinkedIn',
  X: 'X',
  FACEBOOK: 'Facebook',
  TELEGRAM: 'Telegram',
  EMAIL: 'Email',
  COPY_LINK: 'Copied link',
  NATIVE: 'Phone’s share menu',
  WHATSAPP_TEXT: 'Share kit’s WhatsApp text',
  QR: 'Share kit’s QR code',
};

const number = (n: number): string => n.toLocaleString('en-IN');

const parts = (list: Array<[string, number]>): string =>
  list
    .filter(([, n]) => n > 0)
    .map(([name, n]) => `${name} ${number(n)}`)
    .join(', ');

export const reasonsText = (c: PostCounts): string =>
  parts(Object.entries(c.reasons).map(([key, n]) => [REASON_NAMES[key] ?? key, n ?? 0]));

/** "WhatsApp 12 (30 opened)". The share kit's links have only been opened. */
export const channelsText = (c: PostCounts): string =>
  Object.entries(c.channels)
    .filter(([, { shares, opens }]) => shares > 0 || opens > 0)
    .sort(([, a], [, b]) => b.shares - a.shares || b.opens - a.opens)
    .map(([key, { shares, opens }]) => {
      const name = CHANNEL_NAMES[key] ?? key;
      return shares > 0
        ? `${name} ${number(shares)} (${number(opens)} opened)`
        : `${name} (${number(opens)} opened)`;
    })
    .join(', ');

export const contactsText = (c: PostCounts): string =>
  parts([
    ['Call', c.calls],
    ['WhatsApp', c.whatsapps],
    ['Email', c.emails],
  ]);

interface Count {
  key: string;
  icon: LucideIcon;
  name: string;
  value: number;
  /** What it's made of */
  more?: string;
}

export function countsOf(row: StaffRow): Count[] {
  const c = row.counts;
  return [
    { key: 'views', icon: Eye, name: 'Views', value: c.views },
    {
      key: 'visitors',
      icon: Users,
      name: 'Visitors',
      value: c.visitors,
      more: 'Estimated for each day, then added up. Someone who comes back on another day counts again.',
    },
    { key: 'useful', icon: ThumbsUp, name: 'Useful', value: c.useful },
    {
      key: 'notUseful',
      icon: ThumbsDown,
      name: 'Not useful',
      value: c.notUseful,
      more: reasonsText(c),
    },
    {
      key: 'shares',
      icon: Forward,
      name: 'Shares',
      value: c.shares,
      more: [`${number(c.shareOpens)} shared links opened`, channelsText(c)]
        .filter(Boolean)
        .join('. '),
    },
    {
      key: 'contacts',
      icon: Phone,
      name: 'Contact taps',
      value: c.contacts,
      more: contactsText(c),
    },
    ...(row.post.requirement?.apply || c.applies > 0
      ? [{ key: 'applies', icon: MousePointerClick, name: 'Apply clicks', value: c.applies }]
      : []),
    { key: 'links', icon: Link2, name: 'Link clicks', value: c.links },
    ...(row.post.poll || c.votes > 0
      ? [{ key: 'votes', icon: Vote, name: 'Poll voters', value: c.votes }]
      : []),
    ...(c.reports > 0
      ? [
          {
            key: 'reports',
            icon: Flag,
            name: 'Reports',
            value: c.reports,
            more: c.openReports > 0 ? `${number(c.openReports)} still open` : 'All handled',
          },
        ]
      : []),
  ];
}

/**
 * A post's counts in a row. Hovering says what each one is made of, as does
 * its details page, which also works by touch and keyboard.
 */
export function CountsRow({ row, className }: { row: StaffRow; className?: string }) {
  if (row.publishedAt === null) return null;
  return (
    <ul className={cn('flex flex-wrap gap-x-1 gap-y-1', className)} aria-label="Counts">
      {countsOf(row).map(({ key, icon: Icon, name, value, more }) => {
        const all = `${name}: ${number(value)}${more ? `. ${more}` : ''}`;
        return (
          <li key={key}>
            <Tooltip content={all}>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium tabular-nums',
                  key === 'reports' && row.counts.openReports > 0
                    ? 'bg-red-50 text-red-900'
                    : 'text-[var(--text-secondary)]',
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sr-only">{all}</span>
                <span aria-hidden="true">{countLabel(value)}</span>
              </span>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}
