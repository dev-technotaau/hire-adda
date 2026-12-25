import type { ReactNode } from 'react';
import Link from 'next/link';
import BrandIcon from '@/components/common/BrandIcon';
import type { NavGroup, NavStructure } from '@/components/layout/Sidebar';
import { StatusPill } from '@/components/super-admin/visits/viz';
import { ROUTES } from '@/constants/routes';
import type { ConsoleFigures, ConsoleKey, StaffDashboardData } from '@/types/staff-dashboard';
import { IconBox, UNREAD } from './pieces';
import { count, howLong, lastPeriod, shortDate } from './words';

const SA = ROUTES.SUPER_ADMIN;

interface Line {
  label: string;
  value: ReactNode;
  /** Under the name, smaller: "45 found nothing" */
  sub?: string;
  href?: string;
}

type Part<K extends ConsoleKey> = Partial<ConsoleFigures[K]>;
/** A number, or a dash when it couldn't be told; nothing when it isn't the viewer's */
const line = (label: string, value: number | null | undefined, more: Partial<Line> = {}): Line[] =>
  value === undefined ? [] : [{ label, value: value === null ? '—' : count(value), ...more }];

/** "80% opened": a share only once there is something to share */
const shareOf = (part: number | null | undefined, whole: number | null | undefined) =>
  part && whole ? `${Math.round((part / whole) * 100)}%` : null;

export const ENGINE: Record<
  NonNullable<ConsoleFigures['externalJobs']['engine']>,
  { word: string; tone: 'good' | 'warning' | 'neutral' }
> = {
  RUNNING: { word: 'Running', tone: 'good' },
  PAUSED: { word: 'Paused', tone: 'warning' },
  STOPPED: { word: 'Stopped', tone: 'warning' },
  OFF_IN_CODE: { word: 'Switched off', tone: 'neutral' },
};

interface Card {
  /** The menu section it speaks for, by its name there */
  group: string;
  lines: (data: StaffDashboardData, isSuperAdmin: boolean) => Line[] | null | undefined;
  /** A word beside the title */
  badge?: (data: StaffDashboardData) => ReactNode;
  /** Said under the numbers */
  note?: (data: StaffDashboardData) => string | null;
}

const card = <K extends ConsoleKey>(
  group: string,
  key: K,
  lines: (part: Part<K>, isSuperAdmin: boolean) => Line[],
  more: Omit<Card, 'group' | 'lines'> = {},
): Card => ({
  group,
  lines: (data, isSuperAdmin) => {
    const part = data.consoles[key] as Part<K> | null | undefined;
    return part ? lines(part, isSuperAdmin) : part;
  },
  ...more,
});

export const CARDS: Card[] = [
  card(
    'External Jobs',
    'externalJobs',
    (c) => [
      ...line('Live now', c.live, { href: SA.XJ_JOBS }),
      ...line('Added', c.added, { href: SA.XJ }),
      ...line('Closed', c.closed, { href: SA.XJ }),
    ],
    {
      badge: ({ consoles }) => {
        const engine = consoles.externalJobs?.engine;
        return engine ? (
          <StatusPill tone={ENGINE[engine].tone}>{ENGINE[engine].word}</StatusPill>
        ) : null;
      },
      // A stopped engine is why no job was added: said, not left to be guessed
      note: ({ consoles }) => {
        const c = consoles.externalJobs;
        if (!c?.engine || c.engine === 'RUNNING') return null;
        const since = c.engineSince ? ` since ${shortDate(c.engineSince)}` : '';
        const last = c.lastAdded ? ` The last new job went live on ${shortDate(c.lastAdded)}.` : '';
        return `The engine has been ${ENGINE[c.engine].word.toLowerCase()}${since}, so no new jobs come in.${last}`;
      },
    },
  ),
  card('Analytics & Insights', 'analytics', (c) => [
    ...line('Searches typed', c.searches, {
      href: SA.SEARCH_INSIGHTS,
      sub: c.searchesNothing ? `${count(c.searchesNothing)} found nothing` : undefined,
    }),
    ...line('Requests by AI agents', c.agentRequests, { href: SA.AI_AGENTS }),
    ...line('Jobs shared', c.jobShares, { href: SA.JOB_SHARES }),
    ...line('Resumes read', c.resumesRead, { href: SA.RESUME_INSIGHTS }),
  ]),
  card('People & Access', 'people', (c, isSuperAdmin) => {
    const users = isSuperAdmin ? SA.USERS : ROUTES.ADMIN.USERS;
    return [
      ...line('Candidates in all', c.candidates, { href: `${users}?role=CANDIDATE` }),
      ...line('Employers in all', c.employers, { href: `${users}?role=EMPLOYER` }),
      ...line('Companies with a team', c.teams, { href: '/super-admin/teams' }),
      ...line('Staff accounts', c.staff, { href: SA.ADMINS }),
    ];
  }),
  card('Content & Moderation', 'content', (c, isSuperAdmin) => [
    ...line('Employers’ own live jobs', c.employerJobs, {
      href: isSuperAdmin
        ? `${SA.JOBS}?origin=NATIVE&status=OPEN`
        : `${ROUTES.ADMIN.JOBS}?status=OPEN`,
    }),
    ...line('Applications in all', c.applications, { href: ROUTES.ADMIN.APPLICATIONS }),
    ...line('Verified companies', c.verifiedCompanies, { href: ROUTES.ADMIN.VERIFICATIONS }),
    ...line('Company reviews shown', c.reviews, { href: '/super-admin/reviews' }),
  ]),
  card('Community', 'community', (c) => [
    ...line('Posts published', c.posts, { href: SA.COMMUNITY.FEED }),
    ...line('Views', c.views, { href: SA.COMMUNITY.INSIGHTS }),
    ...line('Contact taps', c.contacts, { href: SA.COMMUNITY.INSIGHTS }),
  ]),
  card('Vendors & Hiring', 'hiring', (c) => [
    ...line('Vendors in all', c.vendors, { href: '/super-admin/vendors' }),
    ...line('Requests to vendors', c.vendorRequests, { href: '/super-admin/vendors/activity' }),
    ...line('Employers unlocked', c.connects, { href: '/super-admin/vendors/activity' }),
    ...line('Assisted hiring in hand', c.assistedOpen, { href: SA.ASSISTED_HIRING }),
  ]),
  card('Support', 'support', (c) => [
    ...line('Open tickets', c.ticketsOpen, { href: ROUTES.ADMIN.TICKETS }),
    ...line('Open hiring enquiries', c.enquiriesOpen, { href: SA.HIRING_ENQUIRIES }),
    ...(c.firstReplySeconds === undefined
      ? []
      : [
          {
            label: 'Usual first reply',
            value: c.firstReplySeconds === null ? 'None sent' : howLong(c.firstReplySeconds),
            href: SA.TICKETS,
          },
        ]),
  ]),
  card(
    'WhatsApp',
    'whatsapp',
    (c) => [
      ...line('Sent', c.sent, {
        href: SA.WHATSAPP_ANALYTICS,
        sub: shareOf(c.delivered, c.sent) ? `${shareOf(c.delivered, c.sent)} delivered` : undefined,
      }),
      ...line('Received', c.received, { href: SA.WHATSAPP }),
    ],
    {
      note: ({ consoles }) => {
        const c = consoles.whatsapp;
        return c && !c.sent && !c.received && c.lastMessage
          ? `The last message was on ${shortDate(c.lastMessage)}.`
          : null;
      },
    },
  ),
  card('Email', 'email', (c) => [
    ...line('Campaign emails sent', c.sent, {
      href: SA.EMAIL_ANALYTICS,
      sub: shareOf(c.opened, c.sent) ? `${shareOf(c.opened, c.sent)} opened` : undefined,
    }),
    ...line('Bounced', c.bounced, { href: SA.EMAIL_SUPPRESSION }),
    ...line('Contacts in all', c.contacts, { href: SA.EMAIL_CONTACTS }),
  ]),
  card('Billing & Finance', 'billing', (c) => [
    ...line('Orders paid', c.ordersPaid, { href: '/super-admin/billing/orders?status=PAID' }),
    ...line('Orders not paid', c.ordersUnpaid, { href: '/super-admin/billing/orders' }),
    ...line('Paid plans running', c.activePlans, { href: '/super-admin/billing' }),
    ...line('Subscriptions', c.subscriptions, { href: '/super-admin/billing/subscriptions' }),
  ]),
];

/** A few numbers from every console, so none has to be opened just to look */
export default function Consoles({
  data,
  menu,
  open,
  isSuperAdmin,
}: {
  data: StaffDashboardData;
  /** The viewer's own menu: a section they don't have has no card */
  menu: NavStructure;
  /** An address, if that menu has its page */
  open: (href: string) => string | undefined;
  isSuperAdmin: boolean;
}) {
  const shown = CARDS.flatMap((c) => {
    const group = menu.groups.find((g) => g.label === c.group);
    const lines = c.lines(data, isSuperAdmin);
    if (!group || lines === undefined || lines?.length === 0) return [];
    return [{ card: c, group, lines }];
  });
  if (shown.length === 0) return null;
  return (
    <section aria-label="Every part of Hire Adda">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-base font-semibold text-[var(--text)]">Every part of Hire Adda</h2>
        <p className="text-xs text-[var(--text-muted)]">
          The {lastPeriod(data.days)}, unless it says “in all” or it is open now
        </p>
      </div>
      {/* Columns, not rows: the cards differ in height, and rows left holes under the short ones */}
      <div className="gap-3 md:columns-2 xl:columns-3">
        {shown.map(({ card: c, group, lines }) => (
          <ConsoleCard
            key={c.group}
            group={group}
            lines={lines?.map((l) => ({ ...l, href: l.href && open(l.href) })) ?? null}
            badge={c.badge?.(data)}
            note={c.note?.(data) ?? null}
          />
        ))}
      </div>
    </section>
  );
}

function ConsoleCard({
  group,
  lines,
  badge,
  note,
}: {
  group: NavGroup;
  lines: Line[] | null;
  badge?: ReactNode;
  note: string | null;
}) {
  const Icon = group.icon;
  return (
    <div className="mb-3 break-inside-avoid rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="flex items-center gap-2.5">
        {group.brandIcon ? (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--success-light)]">
            <BrandIcon name={group.brandIcon} className="h-4 w-4" />
          </span>
        ) : (
          <IconBox icon={Icon} />
        )}
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text)]">
          {group.label}
        </h3>
        {badge}
      </div>
      {lines === null ? (
        <p className="mt-3 text-sm text-[var(--text-muted)]">{UNREAD}</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--border)]">
          {lines.map((l) => (
            <li key={l.label}>
              {l.href ? (
                <Link
                  href={l.href}
                  className="group flex items-baseline justify-between gap-3 py-2 text-sm"
                >
                  <LineBody line={l} />
                </Link>
              ) : (
                <div className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <LineBody line={l} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-1 text-xs text-[var(--text-secondary)]">{note}</p>}
    </div>
  );
}

function LineBody({ line: l }: { line: Line }) {
  return (
    <>
      <span className="min-w-0 text-[var(--text-secondary)]">
        <span className="group-hover:underline">{l.label}</span>
        {l.sub && <span className="block text-xs text-[var(--text-muted)]">{l.sub}</span>}
      </span>
      <span className="shrink-0 font-semibold text-[var(--text)] tabular-nums">{l.value}</span>
    </>
  );
}
