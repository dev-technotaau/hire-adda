'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  BadgeCheck,
  Eye,
  EyeOff,
  Star,
  Trash2,
  Mail,
  Phone,
  Globe,
  CheckCircle,
  Ban,
  Undo2,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import { promptDialog } from '@/components/ui/dialog-service';
import Button from '@/components/ui/Button';
import Switch from '@/components/ui/Switch';
import Spinner from '@/components/ui/Spinner';
import Badge from '@/components/ui/Badge';
import { showToast } from '@/components/ui/Toast';
import {
  superAdminVendorsService,
  type SaVendorLead,
} from '@/services/super-admin-vendors.service';
import { ROUTES } from '@/constants/routes';
import type { ApiError } from '@/types/api';
import { useListHref } from '@/hooks/use-url-state';
import { usePermissions } from '@/hooks/use-permissions';
import FollowUpFunnel from '@/components/super-admin/vendor-activity/FollowUpFunnel';
import { activityHref } from '@/components/super-admin/vendor-activity/labels';

const day = (v: string) => new Date(v).toLocaleDateString('en-IN');

/** Where an accepted request stands in the "Did you hire through them?" follow-up. */
function followUpLine(lead: SaVendorLead): string {
  if (lead.hireOutcome === 'HIRED') {
    return lead.hireVoidedAt
      ? 'Hire recorded, then removed by Hire Adda'
      : `Hired through them${lead.hireOutcomeAt ? ` (said ${day(lead.hireOutcomeAt)})` : ''}`;
  }
  if (lead.hireOutcome === 'NOT_HIRED') {
    return `Not hired${lead.hireOutcomeAt ? ` (said ${day(lead.hireOutcomeAt)})` : ''}`;
  }
  const asked = lead.followUpSentAt
    ? `Asked "Did you hire?" ${lead.followUpCount ?? 1} time${(lead.followUpCount ?? 1) === 1 ? '' : 's'}, last ${day(lead.followUpSentAt)}`
    : 'Not asked yet';
  return lead.followUpAt ? `${asked} · next ask ${day(lead.followUpAt)}` : `${asked} · no answer`;
}

export default function SuperAdminVendorDetailPage() {
  // "Back to …" returns to the list as it was left
  const listHref = useListHref('/super-admin/vendors');
  const params = useParams();
  const id = String(params?.id ?? '');
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['super-admin', 'vendors', id],
    queryFn: () => superAdminVendorsService.detail(id),
    enabled: Boolean(id),
  });

  const verifyToggle = useMutation({
    mutationFn: (next: boolean) => superAdminVendorsService.setVerified(id, next),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'vendors', id] });
      showToast.success('Verification updated');
    },
    onError: (err) => {
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed');
    },
  });

  const visibilityToggle = useMutation({
    mutationFn: ({ next, reason }: { next: boolean; reason?: string }) =>
      superAdminVendorsService.setVisibility(id, next, reason),
    onSuccess: (_v, vars) => {
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'vendors', id] });
      showToast.success(vars.next ? 'Hide lifted' : 'Vendor hidden');
    },
    onError: (err) => {
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed');
    },
  });

  // Recorded hires: remove a fake or mistaken one, or put it back
  const { can } = usePermissions();
  const canManageHires = can('vendors.placements');
  // The vendor activity page names employers: its links need the leads permission
  const canSeeActivity = can('vendors.leads');
  const voidHire = useMutation({
    mutationFn: ({ leadId, reason }: { leadId: string; reason: string }) =>
      superAdminVendorsService.voidHire(leadId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'vendors'] });
      showToast.success('Hire removed', 'It no longer counts. The vendor has been told.');
    },
    onError: (err) => {
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed');
    },
  });
  const restoreHire = useMutation({
    mutationFn: (leadId: string) => superAdminVendorsService.restoreHire(leadId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'vendors'] });
      showToast.success('Hire restored');
    },
    onError: (err) => {
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed');
    },
  });

  const deleteReview = useMutation({
    mutationFn: ({ reviewId, reason }: { reviewId: string; reason: string }) =>
      superAdminVendorsService.deleteReview(reviewId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['super-admin', 'vendors', id] });
      showToast.success('Review deleted');
    },
    onError: (err) => {
      const apiErr = err as unknown as ApiError;
      showToast.error(apiErr.message || 'Failed');
    },
  });

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="vendors.view">
        <div className="flex min-h-[40dvh] items-center justify-center">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  if (!data) {
    return (
      <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="vendors.view">
        <Card padding="lg">
          <p className="text-sm text-[var(--text-muted)]">Vendor not found.</p>
          <Link
            href={listHref}
            className="text-primary mt-3 inline-flex items-center gap-1 text-sm"
          >
            <ArrowLeft className="h-4 w-4" /> Back to vendors
          </Link>
        </Card>
      </DashboardLayout>
    );
  }

  const {
    vendor,
    companyVerified,
    leads,
    reviews,
    leadCounts,
    ratingStats,
    activeSubscription,
    connections,
    connectCount,
    connectionsRedacted,
    connectUsage,
    followUps,
    savedCount,
    placements,
    hires,
    leadsRedacted,
    reviewsRedacted,
  } = data;
  const activityScope = { vendor: vendor.id };

  return (
    <DashboardLayout requiredRole={['ADMIN', 'SUPER_ADMIN']} requiredPermission="vendors.view">
      <div className="space-y-6">
        <Link
          href={listHref}
          className="text-primary inline-flex items-center gap-1.5 text-sm hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Back to vendors
        </Link>

        {/* Identity + actions */}
        <Card padding="lg">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-16 w-16 flex-none items-center justify-center overflow-hidden rounded-xl bg-[var(--bg-secondary)]">
                {vendor.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={vendor.logo}
                    alt={vendor.businessName}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <Building2 className="h-8 w-8 text-[var(--text-muted)]" />
                )}
              </div>
              <div>
                <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
                  {vendor.businessName}
                  {vendor.isVerified && (
                    <BadgeCheck className="h-5 w-5 text-blue-600" aria-label="Verified" />
                  )}
                </h1>
                <p className="text-sm text-[var(--text-muted)]">
                  Owner: {vendor.user.email} · slug <span className="font-mono">{vendor.slug}</span>
                </p>
                <div className="mt-2 flex flex-wrap gap-3 text-sm text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1">
                    <Mail className="h-3.5 w-3.5" /> {vendor.contactEmail}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" /> {vendor.contactPhone}
                  </span>
                  {vendor.website && (
                    <a
                      href={vendor.website}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary inline-flex items-center gap-1 hover:underline"
                    >
                      <Globe className="h-3.5 w-3.5" /> Website
                    </a>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-2 lg:items-end">
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                <BadgeCheck className="h-4 w-4 text-blue-600" />
                <span className="text-sm">Verified</span>
                <Switch
                  checked={vendor.isVerified}
                  onChange={(e) => verifyToggle.mutate(e.target.checked)}
                />
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                {vendor.hiddenByAdminAt ? (
                  <EyeOff className="h-4 w-4 text-red-600" />
                ) : (
                  <Eye className="h-4 w-4 text-emerald-600" />
                )}
                <span className="text-sm">Hidden by Hire Adda</span>
                <Switch
                  checked={Boolean(vendor.hiddenByAdminAt)}
                  disabled={visibilityToggle.isPending}
                  onChange={async (e) => {
                    const hide = e.target.checked;
                    if (!hide) {
                      visibilityToggle.mutate({ next: true });
                      return;
                    }
                    const reason = await promptDialog({
                      title: 'Hide vendor',
                      label:
                        'Why? The vendor sees this reason, and can’t list itself again until staff lift the hide.',
                      defaultValue: '',
                    });
                    // Cancelled: nothing changes
                    if (reason === null) return;
                    visibilityToggle.mutate({ next: false, reason: reason || undefined });
                  }}
                />
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Vendor&apos;s own setting: {vendor.isPublic ? 'public' : 'hidden'}
              </p>
            </div>
          </div>
          {vendor.hiddenByAdminAt && (
            <div className="mt-4 rounded-lg border-l-4 border-red-500 bg-red-50 p-3 text-sm dark:bg-red-900/20">
              <p className="font-semibold text-red-900 dark:text-red-100">
                Hidden by Hire Adda since{' '}
                {new Date(vendor.hiddenByAdminAt).toLocaleDateString('en-IN')}
              </p>
              <p className="mt-1 text-xs text-red-800 dark:text-red-200/80">
                {vendor.hiddenByAdminReason
                  ? `Reason the vendor sees: ${vendor.hiddenByAdminReason}. `
                  : 'No reason given. '}
                Out of the directory and auto-match whatever the vendor&apos;s own switch says.
              </p>
            </div>
          )}
          {/* 22 Nov 2026: only verified companies' vendor profiles are listed */}
          {!companyVerified && (
            <div className="mt-4 rounded-lg border-l-4 border-amber-500 bg-amber-50 p-3 text-sm dark:bg-amber-900/20">
              <p className="font-semibold text-amber-900 dark:text-amber-100">
                Company not verified
              </p>
              <p className="mt-1 text-xs text-amber-800 dark:text-amber-200/80">
                Out of the directory and auto-match, and closed to new hiring requests, until the
                company is verified. The vendor can still edit the profile; nothing on it changes.
              </p>
            </div>
          )}
          {!activeSubscription && (
            <div className="mt-4 rounded-lg border-l-4 border-amber-500 bg-amber-50 p-3 text-sm dark:bg-amber-900/20">
              <p className="font-semibold text-amber-900 dark:text-amber-100">
                No active VENDOR_CONNECT subscription
              </p>
              <p className="mt-1 text-xs text-amber-800 dark:text-amber-200/80">
                This vendor won&apos;t appear in the public directory whatever its own visibility
                setting — listing requires <code>feature.vendor_listing</code>.
              </p>
            </div>
          )}
          {activeSubscription && (
            <div className="mt-4 rounded-lg border-l-4 border-emerald-500 bg-emerald-50 p-3 text-sm dark:bg-emerald-900/20">
              <p className="font-semibold text-emerald-900 dark:text-emerald-100">
                Subscribed: {activeSubscription.plan.name}
              </p>
              <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-200/80">
                Valid until {new Date(activeSubscription.validUntil).toLocaleDateString('en-IN')}
              </p>
            </div>
          )}
        </Card>

        {/* Stats */}
        <div className="grid gap-3 sm:grid-cols-5">
          <StatCard label="Pending leads" value={leadCounts.PENDING ?? 0} />
          <StatCard label="Responded" value={leadCounts.RESPONDED ?? 0} />
          <StatCard label="Accepted" value={leadCounts.ACCEPTED ?? 0} />
          <StatCard label="Hires recorded" value={placements} />
          <StatCard
            label="Avg rating"
            value={
              ratingStats.avg != null ? `${ratingStats.avg.toFixed(1)} (${ratingStats.count})` : '—'
            }
          />
        </div>

        {/* Leads */}
        <Card padding="lg">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-[var(--text)]">Recent leads</h2>
            {/* The latest 50 here; every one, filterable, on the activity page */}
            {canSeeActivity && !leadsRedacted && leads.length > 0 && (
              <Link
                href={activityHref('requests', activityScope)}
                className="text-primary text-sm font-medium hover:underline"
              >
                See all requests →
              </Link>
            )}
          </div>
          {leadsRedacted ? (
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              This vendor has leads, but they name the employers who sent them — viewing that needs
              the vendor leads permission.
            </p>
          ) : leads.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No leads received.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {leads.map((lead) => (
                <li key={lead.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm text-[var(--text)]">
                        {lead.requirementText}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {new Date(lead.createdAt).toLocaleString('en-IN')}
                        {lead.jobPost ? ` · Job: ${lead.jobPost.title}` : ' · Direct'}
                        {lead.employer ? ` · From ${lead.employer.email}` : ''}
                      </p>
                      {lead.status === 'ACCEPTED' && (
                        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                          {followUpLine(lead)}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant={
                        lead.status === 'PENDING'
                          ? 'warning'
                          : lead.status === 'ACCEPTED'
                            ? 'success'
                            : lead.status === 'DECLINED' || lead.status === 'EXPIRED'
                              ? 'error'
                              : 'neutral'
                      }
                    >
                      {lead.status.toLowerCase()}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Recorded hires: the follow-up's "yes, we hired", which counts on the
            vendor's profile and in matching; staff remove fake or mistaken ones */}
        <Card padding="lg">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-[var(--text)]">Recorded hires</h2>
            <p className="text-xs text-[var(--text-muted)]">
              {placements} counting · employers answer &quot;Did you hire through them?&quot; a
              month after the vendor accepts
            </p>
          </div>
          {leadsRedacted ? (
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Recorded hires name the employers — viewing them needs the vendor leads permission.
            </p>
          ) : hires.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No hire recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {hires.map((h) => {
                const employerName =
                  h.employer.companyProfile?.companyName ||
                  [h.employer.firstName, h.employer.lastName].filter(Boolean).join(' ') ||
                  h.employer.email;
                return (
                  <li key={h.id} className="py-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-[var(--text)]">
                          {employerName}
                          <span className="ml-1 font-normal text-[var(--text-muted)]">
                            ({h.employer.email})
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {h.jobPost ? `Job: ${h.jobPost.title} · ` : ''}
                          Accepted{' '}
                          {h.respondedAt
                            ? new Date(h.respondedAt).toLocaleDateString('en-IN')
                            : '—'}
                          {' · '}hire recorded{' '}
                          {h.hireOutcomeAt
                            ? new Date(h.hireOutcomeAt).toLocaleDateString('en-IN')
                            : '—'}
                          {h.followUpCount > 0
                            ? ` · asked ${h.followUpCount} time${h.followUpCount === 1 ? '' : 's'}`
                            : ' · answered before we asked'}
                        </p>
                        {h.hireVoidedAt && (
                          <p className="mt-1 text-xs text-red-700">
                            Removed {new Date(h.hireVoidedAt).toLocaleDateString('en-IN')}
                            {h.hireVoidedByName ? ` by ${h.hireVoidedByName}` : ''}
                            {h.hireVoidReason ? `: ${h.hireVoidReason}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-none items-center gap-2">
                        <Badge variant={h.hireVoidedAt ? 'neutral' : 'success'} size="sm">
                          {h.hireVoidedAt ? 'Removed' : 'Counts'}
                        </Badge>
                        {canManageHires &&
                          (h.hireVoidedAt ? (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={restoreHire.isPending && restoreHire.variables === h.id}
                              onClick={() => restoreHire.mutate(h.id)}
                            >
                              <Undo2 className="mr-1 h-3.5 w-3.5" /> Restore
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={voidHire.isPending && voidHire.variables?.leadId === h.id}
                              onClick={async () => {
                                const reason = await promptDialog({
                                  title: 'Remove this hire?',
                                  message:
                                    'It stops counting on the vendor’s profile and in matching, and the employer can’t change the answer. The vendor is told the reason.',
                                  label: 'Reason',
                                  placeholder: 'e.g. The employer account belongs to the vendor.',
                                  confirmLabel: 'Remove',
                                  multiline: true,
                                  required: true,
                                });
                                if (reason?.trim()) {
                                  voidHire.mutate({ leadId: h.id, reason: reason.trim() });
                                }
                              }}
                            >
                              <Ban className="mr-1 h-3.5 w-3.5 text-[var(--error)]" /> Remove
                            </Button>
                          ))}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* The hire follow-up of the requests it accepted (22 Nov 2026) */}
        <Card padding="lg">
          <h2 className="mb-3 text-lg font-semibold text-[var(--text)]">Hire follow-up</h2>
          {followUps.accepted === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">
              It hasn&apos;t accepted a request yet, so there is nothing to follow up.
            </p>
          ) : (
            <FollowUpFunnel funnel={followUps} scope={canSeeActivity ? activityScope : undefined} />
          )}
        </Card>

        {/* Employer connects (22 Nov 2026) and the job board */}
        <Card padding="lg">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold text-[var(--text)]">Employer connects</h2>
            {canSeeActivity && !connectionsRedacted && connectCount > 0 && (
              <Link
                href={activityHref('connects', activityScope)}
                className="text-primary text-sm font-medium hover:underline"
              >
                See all connects →
              </Link>
            )}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[var(--border)] p-3">
              <p className="text-xs tracking-wider text-[var(--text-muted)] uppercase">
                Employers connected
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--text)]">{connectCount}</p>
            </div>
            {/* Its pool this cycle: 30 a cycle, unused ones lapse at renewal */}
            <div className="rounded-lg border border-[var(--border)] p-3">
              <p className="text-xs tracking-wider text-[var(--text-muted)] uppercase">
                Connects this cycle
              </p>
              {connectUsage ? (
                <>
                  <p className="mt-1 text-2xl font-bold text-[var(--text)]">
                    {connectUsage.remaining}
                    <span className="text-sm font-normal text-[var(--text-muted)]">
                      {' '}
                      of {connectUsage.total} left
                    </span>
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">{connectUsage.used} used</p>
                </>
              ) : (
                <p className="mt-1 text-sm text-[var(--text-muted)]">No plan, no connects</p>
              )}
            </div>
            <div className="rounded-lg border border-[var(--border)] p-3">
              <p className="text-xs tracking-wider text-[var(--text-muted)] uppercase">
                Postings saved
              </p>
              <p className="mt-1 text-2xl font-bold text-[var(--text)]">{savedCount}</p>
            </div>
          </div>
          {connectionsRedacted ? (
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              This vendor has connected with employers, but the list names them — viewing it needs
              the vendor leads permission.
            </p>
          ) : connectCount === 0 ? (
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              No employers connected with yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {connections.map((c) => (
                <li key={c.companyId} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {c.companySlug ? (
                        <Link
                          href={ROUTES.PUBLIC.COMPANY_PUBLIC(c.companySlug)}
                          className="text-primary text-sm font-medium hover:underline"
                        >
                          {c.companyName}
                        </Link>
                      ) : (
                        <p className="text-sm font-medium text-[var(--text)]">{c.companyName}</p>
                      )}
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {c.source === 'JOB_BOARD'
                          ? 'From the job board'
                          : c.source === 'BACKFILL'
                            ? 'A job-board reveal before 22 Nov 2026'
                            : 'From the employer marketplace'}
                      </p>
                    </div>
                    <span className="flex-none text-xs text-[var(--text-muted)]">
                      {new Date(c.connectedAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Reviews + moderation */}
        <Card padding="lg">
          <h2 className="text-lg font-semibold text-[var(--text)]">Reviews</h2>
          {reviewsRedacted ? (
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              This vendor has reviews, but they name their authors — viewing that needs the vendor
              reviews permission.
            </p>
          ) : reviews.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No reviews submitted.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {reviews.map((r) => (
                <li key={r.id} className="rounded-lg border border-[var(--border)] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--text)]">
                        {[r.reviewer?.firstName, r.reviewer?.lastName].filter(Boolean).join(' ') ||
                          r.reviewer?.email ||
                          'Anonymous'}
                        {r.verified && (
                          <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-200">
                            <CheckCircle className="h-3 w-3" /> Verified
                          </span>
                        )}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1 text-amber-500">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <Star
                            key={n}
                            className={
                              n <= r.rating ? 'h-3.5 w-3.5 fill-current' : 'h-3.5 w-3.5 opacity-30'
                            }
                          />
                        ))}
                      </div>
                      {r.text && (
                        <p className="mt-1 text-sm text-[var(--text-secondary)]">{r.text}</p>
                      )}
                      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                        {new Date(r.createdAt).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        const reason = await promptDialog({
                          title: 'Delete review',
                          label: 'Reason for deleting this review (audit log)',
                          defaultValue: 'spam',
                        });
                        if (reason !== null) deleteReview.mutate({ reviewId: r.id, reason });
                      }}
                      isLoading={
                        deleteReview.isPending && deleteReview.variables?.reviewId === r.id
                      }
                    >
                      <Trash2 className="h-4 w-4 text-[var(--error)]" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <Card padding="md">
      <p className="text-xs tracking-wider text-[var(--text-muted)] uppercase">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--text)]">{value}</p>
    </Card>
  );
}
