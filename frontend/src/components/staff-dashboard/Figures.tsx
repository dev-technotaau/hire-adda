'use client';

import Link from 'next/link';
import {
  Building2,
  ExternalLink,
  Eye,
  FileText,
  IndianRupee,
  MessageSquare,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import Skeleton from '@/components/ui/Skeleton';
import type { Count, FigureKey, PeriodDays, StaffDashboardData } from '@/types/staff-dashboard';
import { Change, MiniColumns } from './pieces';
import { changeOf, count, lastPeriod, lengthOf, money } from './words';

type Figures = StaffDashboardData['figures'];

const BILLING = '/super-admin/billing';

/** Who wrote in, by the way they did */
export const WRITTEN: Array<{ key: FigureKey; one: string; many: string }> = [
  { key: 'tickets', one: 'ticket', many: 'tickets' },
  { key: 'contactMessages', one: 'message', many: 'messages' },
  { key: 'hiringEnquiries', one: 'hiring enquiry', many: 'hiring enquiries' },
  { key: 'quoteRequests', one: 'quote request', many: 'quote requests' },
];

/** The ways added up; null when one of them couldn't be counted, undefined when none is the viewer's */
export function writtenIn(figures: Figures): Count | null | undefined {
  const parts = WRITTEN.map((w) => figures[w.key]).filter((c) => c !== undefined);
  if (parts.length === 0) return undefined;
  if (parts.some((c) => c === null)) return null;
  const all = parts as Count[];
  return {
    now: all.reduce((n, c) => n + c.now, 0),
    before: all.some((c) => c.before === null)
      ? null
      : all.reduce((n, c) => n + (c.before ?? 0), 0),
    daily: all[0].daily.map((_, i) => all.reduce((n, c) => n + (c.daily[i] ?? 0), 0)),
  };
}

interface Tile {
  key: string;
  label: string;
  icon: LucideIcon;
  value: Count | null | undefined;
  /** What it counts, or what it's made of */
  note: string;
  href?: string;
  format?: (n: number) => string;
}

export default function FigureTiles({
  data,
  open,
  isSuperAdmin,
}: {
  data: StaffDashboardData;
  /** An address, if the viewer's menu has its page */
  open: (href: string) => string | undefined;
  isSuperAdmin: boolean;
}) {
  const { figures, days } = data;
  const users = isSuperAdmin ? ROUTES.SUPER_ADMIN.USERS : ROUTES.ADMIN.USERS;
  const written = WRITTEN.flatMap(({ key, one, many }) => {
    const n = figures[key]?.now ?? 0;
    return n > 0 ? [`${count(n)} ${n === 1 ? one : many}`] : [];
  });
  const writtenHref = [
    ROUTES.ADMIN.TICKETS,
    ROUTES.SUPER_ADMIN.HIRING_ENQUIRIES,
    ROUTES.SUPER_ADMIN.SUPPORT_CONTACT_MESSAGES,
    `${BILLING}/quotes`,
  ].find((href) => open(href));

  const tiles: Tile[] = [
    {
      key: 'visits',
      label: 'Visits',
      icon: Eye,
      value: figures.visits,
      note: 'Made by people, not robots',
      href: open(`${ROUTES.SUPER_ADMIN.CONVERSIONS}?tab=traffic`),
    },
    {
      key: 'candidates',
      label: 'New candidates',
      icon: UserPlus,
      value: figures.candidates,
      note: 'Accounts made',
      href: open(`${users}?role=CANDIDATE`),
    },
    {
      key: 'employers',
      label: 'New employers',
      icon: Building2,
      value: figures.employers,
      note: 'Accounts made',
      href: open(`${users}?role=EMPLOYER`),
    },
    {
      key: 'activePeople',
      label: 'Active members',
      icon: Users,
      value: figures.activePeople,
      note: 'Signed in and here',
      href: open(isSuperAdmin ? ROUTES.SUPER_ADMIN.ANALYTICS : ROUTES.ADMIN.ANALYTICS),
    },
    {
      key: 'employerSiteApplies',
      label: 'Went to apply',
      icon: ExternalLink,
      value: figures.employerSiteApplies,
      note: 'On employers’ own sites',
      href: open(ROUTES.SUPER_ADMIN.XJ_APPLICANTS),
    },
    {
      key: 'applications',
      label: 'Applied here',
      icon: FileText,
      value: figures.applications,
      note: 'To jobs posted on Hire Adda',
      href: open(ROUTES.ADMIN.APPLICATIONS),
    },
    {
      key: 'written',
      label: 'Wrote to us',
      icon: MessageSquare,
      value: writtenIn(figures),
      note: written.length ? written.join(', ') : 'Tickets, messages, enquiries, quotes',
      href: writtenHref,
    },
    {
      key: 'revenue',
      label: 'Money received',
      icon: IndianRupee,
      value: figures.revenue,
      note: 'Payments taken, tax included',
      href: open(BILLING),
      format: money,
    },
  ];
  const shown = tiles.filter((t) => t.value !== undefined);
  if (shown.length === 0) return null;

  return (
    <section aria-label={`How it is going, ${lastPeriod(days)}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-base font-semibold text-[var(--text)]">How it’s going</h2>
        <p className="text-xs text-[var(--text-muted)]">
          The {lastPeriod(days)}, against the {lengthOf(days)} before
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {shown.map((tile) => (
          <FigureTile key={tile.key} tile={tile} days={days} />
        ))}
      </div>
    </section>
  );
}

function FigureTile({ tile, days }: { tile: Tile; days: PeriodDays }) {
  const { icon: Icon, value } = tile;
  const format = tile.format ?? count;
  const body = (
    <>
      <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
        <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
        <span className="min-w-0 truncate">{tile.label}</span>
      </p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="text-2xl leading-none font-bold text-[var(--text)] tabular-nums">
          {value ? format(value.now) : '—'}
        </p>
        {value && <MiniColumns values={value.daily} />}
      </div>
      <div className="mt-2.5 space-y-0.5">
        {value ? (
          <Change {...changeOf(value, days, format)} />
        ) : (
          <p className="text-xs text-[var(--text-muted)]">Couldn’t be counted right now</p>
        )}
        <p className="text-xs text-[var(--text-muted)]">{tile.note}</p>
      </div>
    </>
  );
  const box = 'block min-w-0 rounded-xl border border-[var(--border)] bg-white p-3 sm:p-4';
  return tile.href ? (
    <Link
      href={tile.href}
      className={`${box} transition-colors hover:border-[var(--border-hover)] hover:bg-[var(--bg-secondary)]`}
    >
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

export function FiguresLoading() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} variant="rect" height={128} />
      ))}
    </div>
  );
}
