import type { LucideIcon } from 'lucide-react';
import type { NavStructure } from '@/components/layout/Sidebar';
import { NAV_COUNTER_META, type NavCounterKey, type NavCounts } from '@/types/nav-counters';

/**
 * What waits for the person reading, taken from their own menu: every page
 * that carries a counter, with the number the menu shows. A console added to
 * the menu with a counter is here from that day on; the list this replaces
 * was written by hand and knew 11 queues of 32.
 */

/** The page's view of just that queue, where it opens on more */
const QUEUE_VIEW: Partial<Record<NavCounterKey, string>> = {
  verifications: '?status=PENDING',
  jobsToReview: '?tab=review',
  reviewsToModerate: '?tab=flagged',
  reviewReports: '?tab=reports',
  contactMessages: '?read=false',
  refundsPending: '?status=PENDING',
  quoteRequests: '?status=NEW',
  failedWebhooks: '?status=FAILED',
  analyticsAlerts: '?tab=attention',
  xjConnectRequests: '?tab=connections',
  xjSuspectRuns: '?suspect=open',
  xjCompanyReview: '?tab=company',
  xjOptOutRequests: '?tab=requests',
  // Reports of employers' own jobs too, as the counter has them
  xjReports: '?origin=',
};

/** Money and someone waiting for an answer come before upkeep */
const FIRST: readonly NavCounterKey[] = [
  'disputes',
  'failedWebhooks',
  'refundRequests',
  'supportTickets',
  'hiringEnquiries',
  'quoteRequests',
  'assistedHiring',
  'contactMessages',
  'jobsToReview',
  'verifications',
  'companyClaims',
];

export interface WaitingRow {
  key: string;
  count: number;
  /** What waits, without the number: "Tickets to answer" */
  what: string;
  /** Where it is worked: "Support · Support Tickets" */
  where: string;
  href: string;
  icon: LucideIcon;
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** "7 tickets to answer" → "Tickets to answer": the number has its own box */
const withoutNumber = (label: string) => sentence(label.replace(/^[\d,]+\s+/, ''));

export function waitingRows(
  menu: NavStructure,
  counts: NavCounts,
  unread: { whatsapp: number; email: number },
): WaitingRow[] {
  const rows: WaitingRow[] = [];
  for (const group of menu.groups) {
    for (const item of group.items) {
      const base = {
        where: `${group.label} · ${item.label}`,
        href: item.href,
        icon: item.icon,
      };
      for (const key of item.counters ?? []) {
        const count = counts[key] ?? 0;
        if (count <= 0) continue;
        rows.push({
          ...base,
          key,
          count,
          what: withoutNumber(NAV_COUNTER_META[key].label(count)),
          href: `${item.href}${QUEUE_VIEW[key] ?? ''}`,
        });
      }
      if (item.whatsappUnread && unread.whatsapp > 0) {
        rows.push({
          ...base,
          key: 'whatsappUnread',
          count: unread.whatsapp,
          what: `Unread WhatsApp ${unread.whatsapp === 1 ? 'message' : 'messages'}`,
        });
      }
      if (item.emailUnread && unread.email > 0) {
        rows.push({
          ...base,
          key: 'emailUnread',
          count: unread.email,
          what: `Unread email ${unread.email === 1 ? 'reply' : 'replies'}`,
        });
      }
    }
  }
  const place = (key: string) => {
    const i = FIRST.indexOf(key as NavCounterKey);
    return i === -1 ? FIRST.length : i;
  };
  // A stable sort: the rest keep the menu's order
  return rows.sort((a, b) => place(a.key) - place(b.key));
}
