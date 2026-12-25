/**
 * "Needs you now" comes from the staff menu itself (24 Dec 2026): a queue the
 * menu counts can't be missing from the dashboard, as 21 of 32 were.
 */
// Its smooth scrolling is a module Jest can't load
jest.mock('@/hooks/use-box-smooth-scroll', () => ({ useBoxSmoothScroll: () => undefined }));

import { getNavStructure } from '@/components/layout/Sidebar';
import { NAV_COUNTER_META, type NavCounterKey, type NavCounts } from '@/types/nav-counters';
import { waitingRows } from '../attention';

const menu = getNavStructure('SUPER_ADMIN');
const none = { whatsapp: 0, email: 0 };
/** The candidates' and employers' own counters */
const NOT_STAFF = new Set<NavCounterKey>([
  'myTicketsAwaitingReply',
  'myVerificationChanges',
  'myPlansExpiring',
  'applicationUpdates',
  'savedJobsClosingSoon',
  'connectRequestsPending',
  'newApplications',
  'jobsExpiringSoon',
  'assistedHiringDelivered',
  'vendorLeadsPending',
  'vendorHireFollowUps',
  'subscriptionsHalted',
]);
const STAFF = (Object.keys(NAV_COUNTER_META) as NavCounterKey[]).filter((k) => !NOT_STAFF.has(k));

it('has every staff queue once', () => {
  const counts = Object.fromEntries(STAFF.map((key) => [key, 1])) as NavCounts;
  const rows = waitingRows(menu, counts, { whatsapp: 1, email: 1 });
  expect(rows.map((r) => r.key).sort()).toEqual([...STAFF, 'whatsappUnread', 'emailUnread'].sort());
});

it('shows only what waits, money and people waiting for an answer first', () => {
  const rows = waitingRows(
    menu,
    { analyticsAlerts: 7, supportTickets: 2, disputes: 1, xjDuplicates: 0 },
    none,
  );
  expect(rows.map((r) => [r.count, r.what, r.where])).toEqual([
    [1, 'Dispute open', 'Billing & Finance · Disputes'],
    [2, 'Tickets to answer', 'Support · Support Tickets'],
    [7, 'Analytics alerts needing attention', 'Analytics & Insights · Conversions'],
  ]);
});

it('opens the list with just that work in it', () => {
  const href = (key: NavCounterKey) => waitingRows(menu, { [key]: 1 }, none)[0]?.href;
  expect(href('analyticsAlerts')).toBe('/super-admin/conversions?tab=attention');
  expect(href('jobsToReview')).toBe('/super-admin/jobs?tab=review');
  // Support tickets opened Ticket Analytics before
  expect(href('supportTickets')).toBe('/admin/tickets');
});

it('has nothing when nothing waits', () => {
  expect(waitingRows(menu, {}, none)).toEqual([]);
});
