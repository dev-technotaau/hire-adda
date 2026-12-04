'use client';

import Link from 'next/link';
import { useMemo, type ReactNode } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Bell,
  BellRing,
  Bookmark,
  Briefcase,
  Building2,
  Check,
  CheckCheck,
  CheckCircle,
  ClipboardList,
  CreditCard,
  Download,
  Eye,
  FileText,
  Fingerprint,
  Flag,
  Globe,
  Handshake,
  Headphones,
  Heart,
  Info,
  LifeBuoy,
  Megaphone,
  Plug,
  Rocket,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Star,
  UserCog,
  UserPlus,
  UserRound,
  Users,
  Webhook,
  X,
  XCircle,
  type LucideIcon,
  Target,
  Compass,
  Layers,
} from 'lucide-react';
import { useAuthStore } from '@/store/auth.store';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import Tabs from '@/components/ui/Tabs';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import HandledNote from '@/components/notifications/HandledNote';
import {
  useNotifications,
  useMarkAsRead,
  useMarkAllAsRead,
  useUnreadCount,
} from '@/hooks/use-notifications';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import { formatRelativeDate } from '@/lib/utils';
import { cn } from '@/lib/utils';
import { PAGINATION } from '@/constants/config';
import type { Notification, NotificationType } from '@/types/notification';

/**
 * Severity: the icon tile's tint and, on anything but INFO, the small badge on
 * its corner (the icon itself says what the notification is about).
 */
const TYPE_STYLES: Record<
  NotificationType,
  { label: string; icon: LucideIcon; tile: string; glyph: string; badge: string }
> = {
  INFO: {
    label: 'Information',
    icon: Info,
    tile: 'bg-primary-50 ring-primary-100',
    glyph: 'text-primary',
    badge: 'bg-primary',
  },
  SUCCESS: {
    label: 'Success',
    icon: CheckCircle,
    tile: 'bg-green-50 ring-green-100',
    glyph: 'text-green-700',
    badge: 'bg-green-600',
  },
  WARNING: {
    label: 'Warning',
    icon: AlertTriangle,
    tile: 'bg-amber-50 ring-amber-100',
    glyph: 'text-amber-700',
    badge: 'bg-amber-500',
  },
  ERROR: {
    label: 'Error',
    icon: XCircle,
    tile: 'bg-red-50 ring-red-100',
    glyph: 'text-red-700',
    badge: 'bg-red-600',
  },
};

/**
 * What a notification is about, from its category (a free string the backend
 * sets, e.g. `application_update`): the label people read and the icon. An
 * unknown category still reads well ("job_update" → "Job update").
 */
const CATEGORY_META: Record<string, { label: string; icon: LucideIcon }> = {
  job: { label: 'Jobs', icon: Briefcase },
  job_alert: { label: 'Job alert', icon: BellRing },
  job_match: { label: 'Job match', icon: Target },
  job_recommendations: { label: 'Recommendations', icon: Compass },
  similar_jobs: { label: 'Similar jobs', icon: Layers },
  saved_jobs_closing: { label: 'Saved jobs', icon: Bookmark },
  application: { label: 'Applications', icon: FileText },
  application_update: { label: 'Application', icon: FileText },
  applications_awaiting: { label: 'Applications', icon: FileText },
  candidate_recommendations: { label: 'Candidates', icon: Users },
  cv_search_alerts: { label: 'CV search', icon: Search },
  followed_company_new_job: { label: 'Following', icon: Heart },
  followed_company_update: { label: 'Following', icon: Heart },
  followed_company_jobs: { label: 'Following', icon: Heart },
  company_follower: { label: 'Followers', icon: UserPlus },
  company_new_review: { label: 'Reviews', icon: Star },
  review_auto_flagged: { label: 'Review moderation', icon: Flag },
  profile: { label: 'Profile', icon: UserRound },
  profile_views: { label: 'Profile views', icon: Eye },
  onboarding: { label: 'Getting started', icon: Rocket },
  security: { label: 'Security', icon: ShieldCheck },
  account: { label: 'Account', icon: UserCog },
  verification: { label: 'Verification', icon: BadgeCheck },
  billing: { label: 'Billing', icon: CreditCard },
  team: { label: 'Team', icon: Users },
  support_ticket: { label: 'Support', icon: LifeBuoy },
  support_ticket_escalation: { label: 'Support escalation', icon: LifeBuoy },
  hiring_enquiry: { label: 'Hiring enquiry', icon: Handshake },
  assisted_hiring: { label: 'Assisted Hiring', icon: Headphones },
  company_integrity: { label: 'Company integrity', icon: Fingerprint },
  company_claim: { label: 'Company claim', icon: Building2 },
  vendor_lead: { label: 'Vendor Connect', icon: Handshake },
  vendor_lead_response: { label: 'Vendor Connect', icon: Handshake },
  vendor_hire_followup: { label: 'Vendor Connect', icon: Handshake },
  vendor_placement: { label: 'Vendor Connect', icon: Handshake },
  vendor_contact_revealed: { label: 'Vendor Connect', icon: Handshake },
  // Requests to connect with an anonymous candidate (STAGE-FEATURES EP4)
  connect_request: { label: 'Request to connect', icon: Handshake },
  ats_connection: { label: 'ATS connection', icon: Plug },
  integrations: { label: 'Integrations', icon: Webhook },
  external_jobs: { label: 'External jobs', icon: Globe },
  community: { label: 'Community Feed', icon: Megaphone },
  export: { label: 'Export', icon: Download },
  admin: { label: 'Admin', icon: ClipboardList },
  system: { label: 'System', icon: Server },
};

function categoryMeta(category: string | null): { label: string; icon: LucideIcon | null } | null {
  if (!category) return null;
  const known = CATEGORY_META[category];
  if (known) return known;
  const words = category.replace(/[_-]+/g, ' ').trim();
  return words ? { label: words.charAt(0).toUpperCase() + words.slice(1), icon: null } : null;
}

const EXACT_TIME = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

const DAY_MS = 86_400_000;

/** The heading a notification sits under: Today, Yesterday, Last 7 days, then by month. */
function dayLabel(created: Date, now: Date): string {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = created.getTime();
  if (t >= startOfToday) return 'Today';
  if (t >= startOfToday - DAY_MS) return 'Yesterday';
  if (t >= startOfToday - 6 * DAY_MS) return 'Last 7 days';
  return created.toLocaleDateString('en-IN', {
    month: 'long',
    ...(created.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Newest first, as the server sends them: consecutive notifications under one heading. */
function groupByDay(
  items: Notification[],
  now: Date,
): Array<{ label: string; items: Notification[] }> {
  const groups: Array<{ label: string; items: Notification[] }> = [];
  for (const item of items) {
    const label = dayLabel(new Date(item.createdAt), now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}

/**
 * Filter tabs.
 *
 * Keys with `CAT:` prefix are category filters (free strings on the
 * Notification model — `followed_company_new_job`, `company_follower`,
 * etc.). The query builder below splits prefix from value before
 * sending the request.
 *
 * Other keys are NotificationType enum values (INFO/SUCCESS/…) or
 * the special "ALL" / "UNREAD" pseudo-filters.
 */
type TabDef = { key: string; label: string; icon?: typeof Info };

const COMMON_TABS: TabDef[] = [
  { key: 'ALL', label: 'All' },
  { key: 'UNREAD', label: 'Unread' },
];

const TYPE_TABS: TabDef[] = [
  { key: 'INFO', label: 'Info', icon: Info },
  { key: 'SUCCESS', label: 'Success', icon: CheckCircle },
  { key: 'WARNING', label: 'Warning', icon: AlertTriangle },
  { key: 'ERROR', label: 'Error', icon: XCircle },
];

const CANDIDATE_CATEGORY_TABS: TabDef[] = [
  { key: 'CAT:followed_company_new_job', label: 'New jobs from following', icon: Heart },
  { key: 'CAT:followed_company_update', label: 'Following updates', icon: Heart },
];

const ASSISTED_HIRING_TAB: TabDef = {
  key: 'CAT:assisted_hiring',
  label: 'Assisted Hiring',
  icon: Headphones,
};

const EMPLOYER_CATEGORY_TABS: TabDef[] = [
  { key: 'CAT:company_follower', label: 'New followers', icon: UserPlus },
  { key: 'CAT:company_new_review', label: 'New reviews', icon: Star },
  ASSISTED_HIRING_TAB,
];

const SUPER_ADMIN_CATEGORY_TABS: TabDef[] = [
  { key: 'CAT:review_auto_flagged', label: 'Auto-flagged reviews', icon: ShieldAlert },
  ASSISTED_HIRING_TAB,
];
/** Every tab any role can see; the address may only pick one of these. */
const ALL_TAB_KEYS = [
  ...COMMON_TABS,
  ...CANDIDATE_CATEGORY_TABS,
  ...EMPLOYER_CATEGORY_TABS,
  ...SUPER_ADMIN_CATEGORY_TABS,
  ...TYPE_TABS,
].map((t) => t.key);

export default function NotificationsPage() {
  // The tab and page live in the address, so a reload or Back keeps them
  const [filter, setFilter] = useUrlParam<string>('tab', 'ALL', ALL_TAB_KEYS);
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.NOTIFICATIONS_PER_PAGE);
  const role = useAuthStore((s) => s.user?.role);

  // Role-aware tab list — candidates see follow-related categories;
  // employers see new-follower / new-review categories; super-admin
  // sees review auto-flag alerts. All roles see the common +
  // type-based tabs.
  const filterTabs: TabDef[] = [
    ...COMMON_TABS,
    ...(role === 'CANDIDATE' ? CANDIDATE_CATEGORY_TABS : []),
    ...(role === 'EMPLOYER' ? EMPLOYER_CATEGORY_TABS : []),
    ...(role === 'SUPER_ADMIN' ? SUPER_ADMIN_CATEGORY_TABS : []),
    // Admins working Assisted Hiring requests get its alerts too
    ...(role === 'ADMIN' ? [ASSISTED_HIRING_TAB] : []),
    ...TYPE_TABS,
  ];

  const isCategoryFilter = filter.startsWith('CAT:');
  const queryFilters = {
    page,
    limit: pageSize,
    ...(filter === 'UNREAD' ? { isRead: false } : {}),
    ...(isCategoryFilter ? { category: filter.slice(4) } : {}),
    ...(!['ALL', 'UNREAD'].includes(filter) && !isCategoryFilter
      ? { type: filter as NotificationType }
      : {}),
  };

  const { data, isLoading, dataUpdatedAt } = useNotifications(queryFilters);
  const { data: unreadData } = useUnreadCount();
  const markRead = useMarkAsRead();
  const markAll = useMarkAllAsRead();

  const notifications = useMemo(() => data?.data?.items || [], [data]);
  const pagination = data?.data;
  const unreadCount = unreadData?.data?.count ?? 0;
  // Grouped against when the list was fetched, so a render never reads the clock
  const groups = useMemo(
    () => groupByDay(notifications, new Date(dataUpdatedAt)),
    [notifications, dataUpdatedAt],
  );

  const handleMarkRead = (id: string) => {
    markRead.mutate(id);
  };

  return (
    <DashboardLayout requiredRole={['CANDIDATE', 'EMPLOYER', 'ADMIN', 'SUPER_ADMIN']}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="text-2xl font-bold text-[var(--text)]">Notifications</h1>
              {unreadCount > 0 && (
                <span className="bg-primary-50 text-primary ring-primary-100 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset">
                  <span className="bg-primary h-1.5 w-1.5 rounded-full" aria-hidden />
                  {unreadCount > 99 ? '99+' : unreadCount} unread
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[var(--text-muted)]">Stay updated on your activity</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => markAll.mutate()}
            isLoading={markAll.isPending}
            disabled={unreadData !== undefined && unreadCount === 0}
            tooltip="Mark all notifications as read"
          >
            <CheckCheck className="mr-1.5 h-4 w-4" /> Mark All Read
          </Button>
        </div>

        <div className="overflow-x-auto">
          <Tabs
            tabs={filterTabs}
            activeTab={filter}
            onChange={(v) => {
              setFilter(v);
              setPage(1);
            }}
          />
        </div>

        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-[var(--shadow-sm)]">
          {isLoading ? (
            <NotificationListSkeleton />
          ) : notifications.length > 0 ? (
            <div className="divide-y divide-[var(--border)]/70">
              {groups.map((group, index) => (
                <NotificationGroup key={`${group.label}-${index}`} label={group.label} id={index}>
                  {group.items.map((notification) => (
                    <NotificationRow
                      key={notification.id}
                      notification={notification}
                      onMarkRead={() => handleMarkRead(notification.id)}
                    />
                  ))}
                </NotificationGroup>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Bell}
              title="No notifications"
              description={
                filter === 'UNREAD' ? "You're all caught up!" : 'No notifications in this category.'
              }
            />
          )}
        </div>

        {pagination && pagination.total > 0 && (
          <Pagination
            currentPage={page}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}

/** One day's heading and its notifications. */
function NotificationGroup({
  label,
  id,
  children,
}: {
  label: string;
  id: number;
  children: ReactNode;
}) {
  const headingId = `notifications-group-${id}`;
  return (
    <section aria-labelledby={headingId}>
      <div className="border-b border-[var(--border)]/70 bg-[var(--bg-secondary)]/60 px-4 py-2 sm:px-6">
        <h2
          id={headingId}
          className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase"
        >
          {label}
        </h2>
      </div>
      <ul role="list" className="divide-y divide-[var(--border)]/70">
        {children}
      </ul>
    </section>
  );
}

/** The tile: what it's about (category icon), tinted by severity, with a badge unless INFO. */
function NotificationIcon({ notification }: { notification: Notification }) {
  const severity = TYPE_STYLES[notification.type] ?? TYPE_STYLES.INFO;
  const category = categoryMeta(notification.category);
  const Glyph = category?.icon ?? severity.icon;
  // The badge says the severity when the tile shows the category's icon
  const showBadge = notification.type !== 'INFO' && Glyph !== severity.icon;

  return (
    <div className="relative mt-0.5 shrink-0">
      <div
        className={cn(
          'flex h-10 w-10 items-center justify-center rounded-xl ring-1 ring-inset max-[360px]:h-9 max-[360px]:w-9',
          severity.tile,
        )}
      >
        <Glyph className={cn('h-5 w-5', severity.glyph)} aria-hidden />
      </div>
      {showBadge && (
        <span
          className={cn(
            'absolute -right-1 -bottom-1 flex h-4.5 w-4.5 items-center justify-center rounded-full text-white ring-2 ring-white',
            severity.badge,
          )}
          aria-hidden
        >
          {notification.type === 'SUCCESS' ? (
            <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
          ) : notification.type === 'ERROR' ? (
            <X className="h-2.5 w-2.5" strokeWidth={3.5} />
          ) : (
            <span className="text-[11px] leading-none font-bold">!</span>
          )}
        </span>
      )}
      <span className="sr-only">{severity.label}</span>
    </div>
  );
}

function NotificationRow({
  notification,
  onMarkRead,
}: {
  notification: Notification;
  onMarkRead: () => void;
}) {
  const unread = !notification.isRead;
  const category = categoryMeta(notification.category);
  const CategoryIcon = category?.icon;
  const exact = EXACT_TIME.format(new Date(notification.createdAt));
  const relative = formatRelativeDate(notification.createdAt);

  const body = (
    <>
      <NotificationIcon notification={notification} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p
            className={cn(
              'min-w-0 text-sm leading-5',
              unread
                ? 'font-semibold text-[var(--text)]'
                : 'font-medium text-[var(--text-secondary)]',
            )}
          >
            {notification.title}
            {unread && <span className="sr-only"> (unread)</span>}
          </p>
          <Tooltip content={exact} inline className="mt-0.5 shrink-0 max-sm:hidden">
            <time
              dateTime={notification.createdAt}
              className="text-xs whitespace-nowrap text-[var(--text-muted)]"
            >
              {relative}
            </time>
          </Tooltip>
        </div>
        <p
          className={cn(
            'mt-1 text-sm leading-relaxed',
            unread ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]',
          )}
        >
          {notification.message}
        </p>
        <HandledNote notification={notification} className="mt-2" />
        {/* The category; on phones the time too (beside the title from sm up) */}
        <div
          className={cn(
            'mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5',
            !category && 'sm:hidden',
          )}
        >
          {category && (
            <span className="inline-flex max-w-full shrink-0 items-center gap-1 rounded-md bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-[var(--text-secondary)] ring-1 ring-[var(--border)]/60 ring-inset">
              {CategoryIcon && <CategoryIcon className="h-3 w-3 shrink-0" aria-hidden />}
              <span className="truncate">{category.label}</span>
            </span>
          )}
          <Tooltip content={exact} inline className="sm:hidden">
            <time
              dateTime={notification.createdAt}
              className="text-xs whitespace-nowrap text-[var(--text-muted)]"
            >
              {relative}
            </time>
          </Tooltip>
        </div>
      </div>
    </>
  );

  return (
    <li
      className={cn(
        'group relative flex transition-colors',
        unread
          ? 'bg-primary-50/70 hover:bg-primary-50'
          : 'bg-white hover:bg-[var(--bg-secondary)]/60',
      )}
    >
      {/* Unread: a dot in the gutter, level with the title */}
      {unread && (
        <span
          className="bg-primary absolute top-5.5 left-1 h-2 w-2 rounded-full sm:left-2.5"
          aria-hidden
        />
      )}
      {notification.link ? (
        <Link
          href={notification.link}
          // Opening it is reading it, as from the bell
          onClick={() => {
            if (unread) onMarkRead();
          }}
          className="focus-visible:outline-primary flex min-w-0 flex-1 gap-3 py-4 pl-4 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:gap-4 sm:pl-6"
        >
          {body}
        </Link>
      ) : (
        <div className="flex min-w-0 flex-1 gap-3 py-4 pl-4 sm:gap-4 sm:pl-6">{body}</div>
      )}
      {/* Outside the link: a button can't sit inside one */}
      <div className="flex w-11 shrink-0 justify-center pt-3.5 sm:w-14">
        {unread && (
          <Tooltip content="Mark as read">
            <button
              type="button"
              onClick={onMarkRead}
              aria-label={`Mark "${notification.title}" as read`}
              // Shown on hover or focus where there's a mouse; always on touch screens
              className="hover:text-primary focus-visible:ring-primary rounded-lg p-1.5 text-[var(--text-muted)] opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-white hover:shadow-sm focus-visible:opacity-100 focus-visible:ring-2 focus-visible:outline-none [@media(hover:none)]:p-2 [@media(hover:none)]:opacity-100"
            >
              <Check className="h-4 w-4" />
            </button>
          </Tooltip>
        )}
      </div>
    </li>
  );
}

/** Rows shaped like the real ones while the list loads. */
function NotificationListSkeleton() {
  return (
    <ul role="list" className="divide-y divide-[var(--border)]/70" aria-busy="true">
      {Array.from({ length: 5 }).map((_, i) => (
        <li key={i} className="flex gap-3 px-4 py-4 sm:gap-4 sm:px-6">
          <Skeleton variant="rect" width={40} height={40} className="shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 pt-0.5">
            <Skeleton variant="text" lines={2} />
          </div>
        </li>
      ))}
    </ul>
  );
}
