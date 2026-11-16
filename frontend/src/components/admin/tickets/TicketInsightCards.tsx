'use client';

/**
 * Who is asking (helpdesk plan D7): the requester's account, or the
 * account their email belongs to when they wrote in signed out; the company
 * behind a work email (on Hire Adda already, or read from its website);
 * and their other tickets and hiring enquiries.
 */

import Link from 'next/link';
import {
  BadgeCheck,
  Briefcase,
  Building2,
  ExternalLink,
  Globe,
  Mail,
  MapPin,
  Phone,
  ShieldAlert,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Avatar from '@/components/ui/Avatar';
import Spinner from '@/components/ui/Spinner';
import { ROUTES } from '@/constants/routes';
import { TICKET_CATEGORY_LABELS } from '@/constants/support-categories';
import { formatDate, formatRelativeDate } from '@/lib/utils';
import { TICKET_STATUS_COLORS, TICKET_STATUS_LABELS } from '@/types/ticket';
import type { SupportTicket, TicketInsights } from '@/types/ticket';
import Tooltip from '@/components/ui/Tooltip';

const ROLE_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  SUPER_ADMIN: 'error',
  ADMIN: 'warning',
  EMPLOYER: 'info',
  CANDIDATE: 'success',
};

export function RequesterCard({
  ticket,
  insights,
  loading,
  userDetailHref,
}: {
  ticket: SupportTicket;
  insights: TicketInsights | undefined;
  loading: boolean;
  userDetailHref: (id: string) => string;
}) {
  const r = insights?.requester;
  const name = r
    ? [r.firstName, r.lastName].filter(Boolean).join(' ') || r.email
    : ticket.requesterName || ticket.guestName || 'Unknown';
  const email = r?.email ?? ticket.requesterEmail ?? ticket.guestEmail;
  const avatar = r?.avatar || r?.candidateProfile?.profileImage || r?.companyProfile?.logo || null;
  return (
    <Card>
      <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">Requester</h3>
      <div className="flex items-start gap-3">
        <Avatar src={avatar} firstName={r?.firstName ?? name} lastName={r?.lastName} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[var(--text)]">{name}</p>
          {email && (
            <a
              href={`mailto:${email}`}
              className="hover:text-primary block truncate text-xs text-[var(--text-muted)]"
            >
              {email}
            </a>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {r ? (
              <Badge variant={ROLE_VARIANT[r.role] ?? 'neutral'} size="sm">
                {r.role}
              </Badge>
            ) : (
              <Badge variant="neutral" size="sm">
                Guest
              </Badge>
            )}
            {insights?.emailKind === 'work' && (
              <Badge variant="info" size="sm">
                Work email
              </Badge>
            )}
            {insights?.emailKind === 'personal' && (
              <Badge variant="neutral" size="sm">
                Personal email
              </Badge>
            )}
            {insights?.emailKind === 'disposable' && (
              <Badge variant="error" size="sm">
                Throwaway email
              </Badge>
            )}
            {r && !r.isActive && (
              <Badge variant="error" size="sm">
                Deactivated
              </Badge>
            )}
            {r?.isSuspended && (
              <Badge variant="error" size="sm">
                Suspended
              </Badge>
            )}
          </div>
        </div>
      </div>

      {loading && !insights && (
        <div className="mt-3 flex justify-center">
          <Spinner size="sm" />
        </div>
      )}

      {r?.matchedByEmail && (
        <p className="mt-3 rounded-md bg-[var(--info-light)] px-2.5 py-1.5 text-xs text-[var(--info)]">
          Wrote in signed out, but this email has a Hire Adda account.
        </p>
      )}

      {(ticket.requesterPhone || r?.mobileNumber) && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
          <Phone className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          <a
            href={`tel:${(ticket.requesterPhone || r?.mobileNumber || '').replace(/\s+/g, '')}`}
            className="hover:text-primary"
          >
            {ticket.requesterPhone || r?.mobileNumber}
          </a>
          {ticket.callbackWindow && (
            <span className="text-[var(--text-muted)]">
              · call back {ticket.callbackWindow.toLowerCase()}
            </span>
          )}
          {r?.isMobileVerified && !ticket.requesterPhone && (
            <BadgeCheck className="h-3.5 w-3.5 text-[var(--success)]" />
          )}
        </p>
      )}

      {r && (
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          <dt className="text-[var(--text-muted)]">Member since</dt>
          <dd className="text-right text-[var(--text)]">{formatDate(r.createdAt, 'MMM yyyy')}</dd>
          <dt className="text-[var(--text-muted)]">Last sign-in</dt>
          <dd className="text-right text-[var(--text)]">
            {r.lastLoginAt ? formatRelativeDate(r.lastLoginAt) : 'Never'}
          </dd>
          <dt className="text-[var(--text-muted)]">Email verified</dt>
          <dd className="text-right text-[var(--text)]">{r.isEmailVerified ? 'Yes' : 'No'}</dd>
          {r.candidateProfile?.currentRole && (
            <>
              <dt className="text-[var(--text-muted)]">Role</dt>
              <dd className="truncate text-right text-[var(--text)]">
                {r.candidateProfile.currentRole}
              </dd>
            </>
          )}
          {r.candidateProfile?.experienceYears != null && r.role === 'CANDIDATE' && (
            <>
              <dt className="text-[var(--text-muted)]">Experience</dt>
              <dd className="text-right text-[var(--text)]">
                {r.candidateProfile.experienceYears} yrs
              </dd>
            </>
          )}
          {r.candidateProfile?.city && (
            <>
              <dt className="text-[var(--text-muted)]">City</dt>
              <dd className="truncate text-right text-[var(--text)]">{r.candidateProfile.city}</dd>
            </>
          )}
          <dt className="text-[var(--text-muted)]">Tickets</dt>
          <dd className="text-right text-[var(--text)]">{r.ticketCount}</dd>
          {r.plans.length > 0 && (
            <>
              <dt className="text-[var(--text-muted)]">Plan</dt>
              <dd className="truncate text-right text-[var(--text)]">
                <Tooltip content={r.plans.map((p) => p.name).join(', ')}>
                  <span className="block truncate">
                    {r.plans[0].name}
                    {r.plans.length > 1 ? ` +${r.plans.length - 1}` : ''}
                  </span>
                </Tooltip>
              </dd>
            </>
          )}
        </dl>
      )}
      {r?.candidateProfile?.headline && (
        <p className="mt-2 line-clamp-2 text-xs text-[var(--text-secondary)]">
          {r.candidateProfile.headline}
        </p>
      )}
      {r && (
        <Link
          href={userDetailHref(r.id)}
          className="text-primary mt-3 inline-flex items-center gap-1 text-xs hover:underline"
        >
          View user profile <ExternalLink className="h-3 w-3" />
        </Link>
      )}
    </Card>
  );
}

export function CompanyCard({
  insights,
  loading,
}: {
  /** The ticket's insights, or a hiring enquiry's company lookup (same fields) */
  insights: Pick<TicketInsights, 'company' | 'web' | 'emailKind' | 'domain'> | null | undefined;
  loading: boolean;
}) {
  if (loading && !insights) return null;
  if (!insights) return null;
  const c = insights.company;
  const web = insights.web;
  if (!c && !web) {
    if (insights.emailKind === 'personal' || insights.emailKind === 'disposable') return null;
    if (!insights.domain) return null;
    return (
      <Card>
        <h3 className="mb-2 text-sm font-medium text-[var(--text-secondary)]">Company</h3>
        <p className="text-xs text-[var(--text-muted)]">
          No company found for <span className="font-mono">{insights.domain}</span>, and its website
          couldn&apos;t be read.
        </p>
      </Card>
    );
  }

  if (c) {
    const location = [c.city, c.state].filter(Boolean).join(', ');
    return (
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-medium text-[var(--text-secondary)]">Company</h3>
          <span className="text-[10px] font-medium tracking-wide text-[var(--text-muted)] uppercase">
            On Hire Adda
          </span>
        </div>
        <div className="flex items-start gap-3">
          {c.logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={c.logo}
              alt=""
              className="h-10 w-10 shrink-0 rounded-lg border border-[var(--border)] object-contain"
            />
          ) : (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-secondary)]">
              <Building2 className="h-5 w-5 text-[var(--text-muted)]" />
            </span>
          )}
          <div className="min-w-0">
            <p className="flex items-center gap-1 truncate text-sm font-medium text-[var(--text)]">
              {c.companyName}
              {c.isVerified && (
                <BadgeCheck
                  className="h-4 w-4 shrink-0 text-[var(--success)]"
                  aria-label="Verified"
                />
              )}
            </p>
            <p className="truncate text-xs text-[var(--text-muted)]">
              {[c.industry, c.companySize ? `${c.companySize} people` : null]
                .filter(Boolean)
                .join(' · ') || '—'}
            </p>
            {location && (
              <p className="mt-0.5 flex items-center gap-1 text-xs text-[var(--text-muted)]">
                <MapPin className="h-3 w-3" /> {location}
              </p>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {!c.userId && (
            <Badge variant="neutral" size="sm">
              Unclaimed profile
            </Badge>
          )}
          {c.userId && (
            <Badge variant="info" size="sm">
              Registered employer
            </Badge>
          )}
          <Badge variant="neutral" size="sm">
            {c._count.jobs} jobs
          </Badge>
          {c._count.teamMembers > 0 && (
            <Badge variant="neutral" size="sm">
              {c._count.teamMembers} team
            </Badge>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-xs">
          {c.slug && (
            <Link
              href={`/companies/${c.slug}`}
              target="_blank"
              className="text-primary inline-flex items-center gap-1 hover:underline"
            >
              Company page <ExternalLink className="h-3 w-3" />
            </Link>
          )}
          {c.website && (
            <a
              href={c.website}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-primary inline-flex items-center gap-1 hover:underline"
            >
              Website <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium text-[var(--text-secondary)]">Company</h3>
        <span className="text-[10px] font-medium tracking-wide text-[var(--text-muted)] uppercase">
          From its website
        </span>
      </div>
      <div className="flex items-start gap-3">
        {web!.iconDataUri ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={web!.iconDataUri}
            alt=""
            className="h-10 w-10 shrink-0 rounded-lg border border-[var(--border)] object-contain"
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-secondary)]">
            <Globe className="h-5 w-5 text-[var(--text-muted)]" />
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-[var(--text)]">
            {web!.name || web!.domain}
          </p>
          <p className="font-mono text-xs text-[var(--text-muted)]">{web!.domain}</p>
        </div>
      </div>
      {web!.description && (
        <p className="mt-2 line-clamp-3 text-xs text-[var(--text-secondary)]">{web!.description}</p>
      )}
      <p className="mt-2 text-[11px] text-[var(--text-muted)]">Not on Hire Adda yet.</p>
      <a
        href={web!.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="text-primary mt-2 inline-flex items-center gap-1 text-xs hover:underline"
      >
        Visit website <ExternalLink className="h-3 w-3" />
      </a>
    </Card>
  );
}

export function HistoryCard({ insights }: { insights: TicketInsights | undefined }) {
  if (!insights || (insights.history.length === 0 && insights.enquiries.length === 0)) return null;
  return (
    <Card>
      <h3 className="mb-3 text-sm font-medium text-[var(--text-secondary)]">
        Earlier from this requester
      </h3>
      <ul className="space-y-2">
        {insights.history.map((h) => (
          <li key={h.id}>
            <Link href={ROUTES.ADMIN.TICKET_DETAIL(h.id)} className="group block">
              <span className="flex items-center justify-between gap-2">
                <span className="group-hover:text-primary truncate text-xs font-medium text-[var(--text)]">
                  {h.subject}
                </span>
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${TICKET_STATUS_COLORS[h.status]}`}
                >
                  {TICKET_STATUS_LABELS[h.status]}
                </span>
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                <span className="font-mono">{h.ticketNumber}</span> ·{' '}
                {TICKET_CATEGORY_LABELS[h.category] ?? h.category} ·{' '}
                {formatRelativeDate(h.createdAt)}
                {h.satisfaction === 'NOT_SATISFIED' && (
                  <ShieldAlert
                    className="ml-1 inline h-3 w-3 text-[var(--error)]"
                    aria-label="Rated not satisfied"
                  />
                )}
              </span>
            </Link>
          </li>
        ))}
        {insights.enquiries.map((e) => (
          <li key={e.id}>
            <Link
              href={ROUTES.SUPER_ADMIN.HIRING_ENQUIRY_DETAIL(e.id)}
              className="group flex items-center gap-2"
            >
              <Briefcase className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
              <span className="group-hover:text-primary truncate text-xs text-[var(--text)]">
                Hiring enquiry {e.enquiryNumber} · {e.companyName}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {insights.email && (
        <a
          href={`mailto:${insights.email}`}
          className="mt-3 inline-flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          <Mail className="h-3 w-3" /> Email them directly
        </a>
      )}
    </Card>
  );
}
