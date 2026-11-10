'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  Send,
  ExternalLink,
  MessageSquareReply,
  Handshake,
  Star,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import Pagination from '@/components/ui/Pagination';
import { showToast } from '@/components/ui/Toast';
import VendorReviewModal from '@/components/vendor/VendorReviewModal';
import {
  vendorService,
  type SentVendorLead,
  type VendorHireAnswer,
  type VendorLeadStatus,
} from '@/services/vendor.service';
import { ROUTES } from '@/constants/routes';
import { useUrlNumber, useUrlPageSize, useUrlParam } from '@/hooks/use-url-state';
import type { ApiError } from '@/types/api';

/**
 * Employer-side "requests sent to recruitment partners" view — the
 * return leg of the employer→vendor round-trip. Lists the hiring
 * requirements this employer sent to vendors and surfaces each vendor's
 * response. No plan gate: any employer can send requests, so any
 * employer can review them here.
 */

const STATUS_TABS: { value: VendorLeadStatus | 'ALL'; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'RESPONDED', label: 'Responded' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'EXPIRED', label: 'Expired' },
];
const STATUS_TAB_VALUES = STATUS_TABS.map((t) => t.value);

const STATUS_VARIANT: Record<
  VendorLeadStatus,
  'warning' | 'info' | 'success' | 'error' | 'neutral'
> = {
  PENDING: 'warning',
  RESPONDED: 'info',
  ACCEPTED: 'success',
  DECLINED: 'error',
  EXPIRED: 'neutral',
};

const STATUS_LABEL: Record<VendorLeadStatus, string> = {
  PENDING: 'Pending',
  RESPONDED: 'Responded',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  EXPIRED: 'Expired',
};

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function VendorRequestsPage() {
  // The open tab and page are kept in the address (?tab=, ?page=), so a
  // reload or Back keeps them
  const [activeTab, setActiveTab] = useUrlParam<VendorLeadStatus | 'ALL'>(
    'tab',
    'ALL',
    STATUS_TAB_VALUES,
  );
  const status = activeTab === 'ALL' ? undefined : activeTab;
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', 20);

  const { data, isLoading } = useQuery({
    queryKey: ['vendor', 'sent-leads', status ?? 'ALL', page, pageSize],
    queryFn: () => vendorService.listSentLeads({ status, page, limit: pageSize }),
    placeholderData: keepPreviousData,
  });

  const counts = data?.counts ?? {};
  const totalCount = Object.values(counts).reduce((sum, n) => sum + n, 0);

  // "Did you hire through them?": the answer, then a review after a hire
  const queryClient = useQueryClient();
  const [reviewing, setReviewing] = useState<{ slug: string; businessName: string } | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const answer = useMutation({
    mutationFn: (vars: { lead: SentVendorLead; answer: VendorHireAnswer }) =>
      vendorService.recordHireOutcome(vars.lead.id, vars.answer),
    onSuccess: (result, vars) => {
      queryClient.invalidateQueries({ queryKey: ['vendor', 'sent-leads'] });
      setChanging(null);
      const name = vars.lead.vendorProfile?.businessName ?? 'the partner';
      if (vars.answer === 'HIRED') {
        showToast.success('Hire recorded', `It now counts on ${name}'s profile.`);
        if (result.review && !result.review.reviewed) {
          setReviewing({ slug: result.review.slug, businessName: result.review.businessName });
        }
      } else if (vars.answer === 'NOT_YET') {
        showToast.success('Noted', 'We’ll ask again in a month.');
      } else {
        showToast.success('Thanks for letting us know');
      }
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError).message || 'Couldn’t save your answer'),
  });

  function selectTab(value: VendorLeadStatus | 'ALL') {
    setActiveTab(value);
    setPage(1);
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">
            Requests to recruitment partners
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Hiring requirements you sent to recruitment partners (vendors) — track which ones they
            accepted, declined, or replied to.
          </p>
        </div>

        {/* Status filter tabs */}
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tab) => {
            const count = tab.value === 'ALL' ? totalCount : (counts[tab.value] ?? 0);
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => selectTab(tab.value)}
                className={
                  activeTab === tab.value
                    ? 'bg-primary rounded-full px-4 py-1.5 text-sm font-medium text-white'
                    : 'rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                }
              >
                {tab.label}
                <span className="ml-1.5 text-xs opacity-80">{count}</span>
              </button>
            );
          })}
        </div>

        {isLoading ? (
          <div className="flex min-h-[30dvh] items-center justify-center">
            <Spinner size="lg" />
          </div>
        ) : (data?.items.length ?? 0) === 0 ? (
          <Card padding="lg" className="text-center">
            <Send className="mx-auto h-10 w-10 text-[var(--text-muted)]" />
            <p className="mt-3 font-medium text-[var(--text)]">
              You haven&apos;t sent any requests yet
            </p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Browse our recruitment partners and send them your hiring requirements to get started.
            </p>
            <Link href={ROUTES.VENDORS_PUBLIC.LIST} className="mt-4 inline-block">
              <Button variant="primary">Browse recruitment partners</Button>
            </Link>
          </Card>
        ) : (
          <div className="space-y-4">
            {data?.items.map((lead) => {
              const vendor = lead.vendorProfile;
              return (
                <Card key={lead.id} padding="lg">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    {/* Vendor identity */}
                    <div className="flex min-w-0 items-center gap-3">
                      {vendor?.logo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={vendor.logo}
                          alt={vendor.businessName}
                          className="h-10 w-10 flex-none rounded-lg object-contain"
                        />
                      ) : (
                        <div className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-[var(--bg-secondary)] text-[var(--text-muted)]">
                          <Building2 className="h-5 w-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {vendor ? (
                            <Link
                              href={ROUTES.VENDORS_PUBLIC.DETAIL(vendor.slug)}
                              className="text-primary truncate font-semibold hover:underline"
                            >
                              {vendor.businessName}
                            </Link>
                          ) : (
                            <span className="font-semibold text-[var(--text)]">
                              Recruitment partner
                            </span>
                          )}
                          {vendor?.isVerified && (
                            <Badge variant="success" className="inline-flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Verified
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          Sent {formatDate(lead.createdAt)}
                        </p>
                      </div>
                    </div>

                    <Badge variant={STATUS_VARIANT[lead.status]} className="shrink-0">
                      {STATUS_LABEL[lead.status]}
                    </Badge>
                  </div>

                  {/* Your request */}
                  <div className="mt-4">
                    <p className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                      Your request
                    </p>
                    <p className="mt-1 text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
                      {lead.requirementText}
                    </p>
                    {lead.jobPost && (
                      <p className="mt-2 text-xs text-[var(--text-muted)]">
                        For:{' '}
                        <Link
                          href={ROUTES.PUBLIC.JOB_DETAIL(lead.jobPost.slug)}
                          target="_blank"
                          className="text-primary inline-flex items-center gap-1 hover:underline"
                        >
                          {lead.jobPost.title} <ExternalLink className="h-3 w-3" />
                        </Link>
                      </p>
                    )}
                  </div>

                  {/* Vendor response */}
                  {lead.responseText && (
                    <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
                      <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                        <MessageSquareReply className="h-3.5 w-3.5" /> Vendor response
                      </p>
                      <p className="mt-1.5 text-sm whitespace-pre-wrap text-[var(--text)]">
                        {lead.responseText}
                      </p>
                      {lead.respondedAt && (
                        <p className="mt-2 text-xs text-[var(--text-muted)]">
                          Replied {formatDate(lead.respondedAt)}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Accepted: did it end in a hire? A yes counts on the partner's profile */}
                  {lead.status === 'ACCEPTED' && (
                    <HireOutcome
                      lead={lead}
                      busy={answer.isPending && answer.variables?.lead.id === lead.id}
                      changing={changing === lead.id}
                      onAnswer={(a) => answer.mutate({ lead, answer: a })}
                      onChange={() => setChanging(lead.id)}
                      onReview={() =>
                        lead.vendorProfile &&
                        setReviewing({
                          slug: lead.vendorProfile.slug,
                          businessName: lead.vendorProfile.businessName,
                        })
                      }
                    />
                  )}
                </Card>
              );
            })}

            <Pagination
              currentPage={page}
              totalPages={data?.pagination.pages ?? 1}
              onPageChange={setPage}
              totalItems={data?.pagination.total}
              pageSize={pageSize}
              onPageSizeChange={(s) => {
                setPageSize(s);
                setPage(1);
              }}
            />
          </div>
        )}
      </div>
      {reviewing && (
        <VendorReviewModal
          slug={reviewing.slug}
          businessName={reviewing.businessName}
          intro={`Thanks for telling us you hired through ${reviewing.businessName}. How was working with them? Your review helps other employers choose.`}
          onClose={() => setReviewing(null)}
        />
      )}
    </DashboardLayout>
  );
}

/**
 * "Did you hire through them?" on an accepted request: asked by email a month
 * after the partner accepts, and answerable here at any time. A yes records a
 * hire for the partner (shown on its profile) and asks for a review.
 */
function HireOutcome({
  lead,
  busy,
  changing,
  onAnswer,
  onChange,
  onReview,
}: {
  lead: SentVendorLead;
  busy: boolean;
  changing: boolean;
  onAnswer: (answer: VendorHireAnswer) => void;
  onChange: () => void;
  onReview: () => void;
}) {
  const name = lead.vendorProfile?.businessName ?? 'this partner';
  // Hire Adda removed the hire recorded here: the answer is locked
  if (lead.hireVoidedAt) {
    return (
      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
        <p className="text-sm text-[var(--text-secondary)]">
          Hire Adda reviewed the hire recorded for this request and removed it
          {lead.hireVoidReason ? `: ${lead.hireVoidReason}` : ''}. Contact support if that&apos;s
          wrong.
        </p>
      </div>
    );
  }
  if (lead.hireOutcome && !changing) {
    const hired = lead.hireOutcome === 'HIRED';
    return (
      <div
        className={
          hired
            ? 'mt-4 flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-emerald-900/40 dark:bg-emerald-900/10'
            : 'mt-4 flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 sm:flex-row sm:items-center sm:justify-between'
        }
      >
        <p
          className={`flex items-center gap-1.5 text-sm ${hired ? 'font-medium text-emerald-800 dark:text-emerald-200' : 'text-[var(--text-secondary)]'}`}
        >
          {hired && <Handshake className="h-4 w-4" />}
          {hired ? `You hired through ${name}.` : `You told us you didn't hire through ${name}.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {hired && !lead.reviewed && lead.vendorProfile && (
            <Button size="sm" variant="primary" onClick={onReview}>
              <Star className="mr-1 h-3.5 w-3.5" /> Review {name}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onChange}>
            Change answer
          </Button>
        </div>
      </div>
    );
  }
  // The server keeps `followUpAt` only while the next ask is still to come
  // (it clears it when it asks), so a date here is always ahead.
  const nextAsk = lead.followUpAt
    ? ` We'll ${lead.followUpSentAt ? 'ask again' : 'ask by email'} on ${formatDate(lead.followUpAt)}.`
    : '';
  return (
    <div className="mt-4 rounded-xl border border-[var(--border)] p-4">
      <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
        <Handshake className="text-primary h-4 w-4" /> Did you hire through {name}?
      </p>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        A hire counts on the partner&apos;s profile, so other employers can see who delivers.
        {nextAsk}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={() => onAnswer('HIRED')}>
          Yes, we hired
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAnswer('NOT_YET')}>
          Not yet
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => onAnswer('NOT_HIRED')}>
          No
        </Button>
      </div>
    </div>
  );
}

export const dynamic = 'force-dynamic';
