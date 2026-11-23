'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BadgeCheck, Inbox, Unplug } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import Tooltip from '@/components/ui/Tooltip';
import { superAdminVendorsService } from '@/services/super-admin-vendors.service';
import FollowUpFunnel from './FollowUpFunnel';
import {
  FOLLOW_UP_HINTS,
  FOLLOW_UP_LABELS,
  FOLLOW_UP_VARIANTS,
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_VARIANTS,
  activityHref,
  connectSourceLabel,
  followUpDetail,
} from './labels';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * An employer's vendor activity (22 Nov 2026), on the Vendors tab of its page
 * in Users: the hiring requests its company sent vendors and where their hire
 * follow-ups stand (its outbound), the vendors that connected with it (its
 * inbound), whether it is open to vendors, and its own vendor side when the
 * company runs a vendor profile too. The latest 20 of each; "See all" opens
 * the vendor activity page filtered to the company. Needs `vendors.leads`.
 */
export default function EmployerVendorActivity({ userId }: { userId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['super-admin', 'employer-vendor-activity', userId],
    queryFn: () => superAdminVendorsService.employerActivity(userId),
  });

  if (isLoading) {
    return (
      <Card padding="lg" className="flex justify-center">
        <Spinner />
      </Card>
    );
  }
  if (isError || !data) {
    return (
      <Card padding="lg">
        <p className="text-sm text-[var(--text-muted)]">
          Couldn&apos;t load the vendor activity. Try again in a moment.
        </p>
      </Card>
    );
  }
  const { company, requestsSent, followUps, connectedBy, asVendor } = data;
  if (!company || !requestsSent || !followUps || !connectedBy) {
    return (
      <Card padding="lg">
        <p className="text-sm text-[var(--text-muted)]">
          This account has no company yet. Requests to vendors and vendor connects are kept on a
          company.
        </p>
      </Card>
    );
  }
  const scope = { company: company.id };

  return (
    <div className="space-y-6">
      {/* The company and where it stands with vendors */}
      <Card padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-lg font-semibold text-[var(--text)]">
              {company.companyName}
              {company.isVerified && (
                <BadgeCheck className="h-4 w-4 text-blue-600" aria-label="Verified company" />
              )}
            </h2>
            {company.viaTeam && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                This account is on the company&apos;s team: the company&apos;s activity is shown.
              </p>
            )}
          </div>
          <Tooltip
            content={
              company.openToVendors
                ? 'Vendors on Vendor Connect can find the company in Find Employers and connect with it.'
                : 'The company switched off "Let recruitment vendors find and contact your company": it is out of Find Employers and the vendor job board.'
            }
          >
            <Badge variant={company.openToVendors ? 'success' : 'neutral'} size="sm">
              {company.openToVendors ? 'Open to vendors' : 'Left the vendor marketplace'}
            </Badge>
          </Tooltip>
        </div>
        {asVendor && (
          <p className="mt-3 rounded-lg bg-[var(--bg-secondary)] p-3 text-sm text-[var(--text-secondary)]">
            The company also runs a vendor profile,{' '}
            <Link
              href={`/super-admin/vendors/${asVendor.id}`}
              className="text-primary font-medium hover:underline"
            >
              {asVendor.businessName}
            </Link>
            : {asVendor.connectsMade} employer{asVendor.connectsMade === 1 ? '' : 's'} connected
            with, {asVendor.requestsReceived} request{asVendor.requestsReceived === 1 ? '' : 's'}{' '}
            received.
          </p>
        )}
      </Card>

      {/* Outbound: requests the company sent vendors */}
      <Card padding="lg">
        <SectionHead
          title="Requests sent to vendors"
          total={requestsSent.total}
          href={activityHref('requests', scope)}
        />
        {requestsSent.total > 0 && (
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {REQUEST_STATUSES.filter((s) => (requestsSent.byStatus[s] ?? 0) > 0)
              .map((s) => `${REQUEST_STATUS_LABELS[s]} ${requestsSent.byStatus[s]}`)
              .join(' · ')}
          </p>
        )}
        {requestsSent.recent.length === 0 ? (
          <Empty icon={Inbox} text="The company hasn't sent a vendor a hiring request." />
        ) : (
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {requestsSent.recent.map((r) => (
              <li key={r.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-[var(--text)]">
                      To{' '}
                      <Link
                        href={`/super-admin/vendors/${r.vendorProfile.id}`}
                        className="text-primary font-medium hover:underline"
                      >
                        {r.vendorProfile.businessName}
                      </Link>{' '}
                      <span className="text-xs text-[var(--text-muted)]">· {day(r.createdAt)}</span>
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-sm text-[var(--text-secondary)]">
                      {r.requirementText}
                    </p>
                    {r.jobPost && (
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        Job: {r.jobPost.title}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 text-right">
                    <Badge variant={REQUEST_STATUS_VARIANTS[r.status]} size="sm">
                      {REQUEST_STATUS_LABELS[r.status]}
                    </Badge>
                    {r.followUp && (
                      <Tooltip content={FOLLOW_UP_HINTS[r.followUp]}>
                        <Badge variant={FOLLOW_UP_VARIANTS[r.followUp]} size="sm">
                          {FOLLOW_UP_LABELS[r.followUp]}
                        </Badge>
                      </Tooltip>
                    )}
                    {r.followUp && followUpDetail(r) && (
                      <span className="text-xs text-[var(--text-muted)]">{followUpDetail(r)}</span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* The hire follow-up of those requests */}
      <Card padding="lg">
        <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">Hire follow-up</h2>
        {followUps.accepted === 0 ? (
          <p className="text-sm text-[var(--text-muted)]">
            No vendor has accepted a request from the company yet, so there is nothing to follow up.
          </p>
        ) : (
          <FollowUpFunnel funnel={followUps} scope={scope} />
        )}
      </Card>

      {/* Inbound: vendors that connected with the company */}
      <Card padding="lg">
        <SectionHead
          title="Vendors that connected"
          total={connectedBy.total}
          href={activityHref('connects', scope)}
        />
        {connectedBy.recent.length === 0 ? (
          <Empty icon={Unplug} text="No vendor has connected with the company." />
        ) : (
          <ul className="mt-3 divide-y divide-[var(--border)]">
            {connectedBy.recent.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  {c.vendorUser.vendorProfile ? (
                    <Link
                      href={`/super-admin/vendors/${c.vendorUser.vendorProfile.id}`}
                      className="text-primary text-sm font-medium hover:underline"
                    >
                      {c.vendorUser.vendorProfile.businessName}
                    </Link>
                  ) : (
                    <span className="text-sm font-medium text-[var(--text)]">
                      {c.vendorUser.email}
                    </span>
                  )}
                  <p className="text-xs text-[var(--text-muted)]">
                    {connectSourceLabel(c.source)}
                    {c.actor ? ` · by ${c.actor.name ?? c.actor.email}` : ''}
                  </p>
                </div>
                <span className="text-xs whitespace-nowrap text-[var(--text-muted)]">
                  {day(c.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function SectionHead({ title, total, href }: { title: string; total: number; href: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-lg font-semibold text-[var(--text)]">
        {title} <span className="text-sm font-normal text-[var(--text-muted)]">({total})</span>
      </h2>
      {total > 0 && (
        <Link
          href={href}
          className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
        >
          See all <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </div>
  );
}

function Empty({
  icon: Icon,
  text,
}: {
  icon: React.ComponentType<{ className?: string }>;
  text: string;
}) {
  return (
    <p className="mt-3 flex items-center gap-2 text-sm text-[var(--text-muted)]">
      <Icon className="h-4 w-4" /> {text}
    </p>
  );
}
