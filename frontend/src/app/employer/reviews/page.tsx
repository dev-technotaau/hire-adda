'use client';

/**
 * /employer/reviews — employer's tracking dashboard for their own
 * company's reviews.
 *
 *   - KPI cards: average overall, total reviews, distribution
 *   - Filters + sort identical to the public reviews page
 *   - Per-review report button (employer can flag suspicious reviews
 *     for super-admin moderation)
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Star, Flag, AlertCircle } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { useTeamContext } from '@/hooks/use-team-context';
import {
  useUrlNumber,
  useUrlPageSize,
  useUrlParam,
  useUrlState,
  type UrlPatch,
} from '@/hooks/use-url-state';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Pagination from '@/components/ui/Pagination';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import RatingDistributionBar from '@/components/reviews/RatingDistributionBar';
import CriteriaBars from '@/components/reviews/CriteriaBars';
import ReviewFiltersBar from '@/components/reviews/ReviewFiltersBar';
import ReviewCard from '@/components/reviews/ReviewCard';
import { companyReviewService } from '@/services/company-review.service';
import type { AdminReview, ReviewChip, ReviewSort } from '@/types/review';

const PAGE_SIZE = 10;
const REVIEW_CHIPS: readonly ReviewChip[] = [
  'highly_rated',
  'critically_rated',
  'latest',
  'detailed',
  'work_life_balance',
  'salary',
  'promotions',
  'job_security',
  'skill_development',
  'work_satisfaction',
  'company_culture',
];
const REVIEW_SORTS: readonly ReviewSort[] = [
  'latest',
  'helpful',
  'highest_rated',
  'lowest_rated',
  'most_detailed',
];
/** The picked chip in the address (?chip=), as on the public reviews page. */
const chipToUrl = (chip: ReviewChip | undefined): UrlPatch => ({ chip: chip ?? null });

export default function EmployerReviewsPage() {
  // The chip, sort and page live in the address, so a reload or coming back keeps them
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGE_SIZE);
  const [chip, setChip] = useUrlState<ReviewChip | undefined>({
    read: (params) => REVIEW_CHIPS.find((c) => c === params.get('chip')),
    write: chipToUrl,
  });
  const [sort, setSort] = useUrlParam<ReviewSort>('sort', 'latest', REVIEW_SORTS);
  // ?focus= (from a "New review" notification) highlights that review: where
  // it is in the list on this page, or pinned above the list otherwise
  const [focusId, setFocusId] = useUrlParam('focus', '');
  const [reportTarget, setReportTarget] = useState<string | null>(null);
  // On a team, reporting a review is part of "Edit the company page"
  const canReport = useTeamContext().can('company.edit');

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['employer', 'reviews', 'stats'],
    queryFn: () => companyReviewService.getEmployerStats(),
  });

  const { data: list, isLoading: listLoading } = useQuery({
    queryKey: ['employer', 'reviews', 'list', page, sort, chip, pageSize],
    queryFn: () =>
      companyReviewService.listEmployer({
        page,
        limit: pageSize,
        sort,
        chip,
      }),
  });

  const items = list?.items ?? [];
  const total = list?.pagination.total ?? 0;
  const totalPages = list?.pagination.totalPages ?? 0;

  const focusInList = focusId !== '' && items.some((r) => r.id === focusId);
  const { data: focusList } = useQuery({
    queryKey: ['employer', 'reviews', 'focus', focusId],
    queryFn: () => companyReviewService.listEmployer({ reviewId: focusId, limit: 1 }),
    enabled: focusId !== '' && !listLoading && !focusInList,
  });
  const pinned = focusInList ? undefined : focusList?.items.find((r) => r.id === focusId);
  // Deleted since, or not this company's: say so rather than show nothing
  const focusGone = focusId !== '' && !focusInList && focusList !== undefined && !pinned;

  // Bring the highlighted review into view once, when it first shows
  const focusShown = focusInList || pinned !== undefined;
  const scrolledTo = useRef('');
  useEffect(() => {
    if (!focusShown || scrolledTo.current === focusId) return;
    scrolledTo.current = focusId;
    document.getElementById(`review-${focusId}`)?.scrollIntoView({ behavior: 'smooth' });
  }, [focusId, focusShown]);

  const appOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL || 'https://hireadda.com';

  const renderReview = (review: AdminReview) => (
    <ReviewCard
      key={review.id}
      review={review}
      highlight={review.id === focusId}
      shareUrl={`${appOrigin}/companies/?focus=${review.id}`}
      extra={
        canReport && (
          <button
            type="button"
            onClick={() => setReportTarget(review.id)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[var(--text-secondary)] transition-colors hover:bg-amber-50 hover:text-amber-700"
          >
            <Flag className="h-3.5 w-3.5" />
            Report
          </button>
        )
      }
    />
  );

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-bold text-[var(--text)]">Reviews & ratings</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            How candidates perceive your company. Reviews are anonymous and moderated. Suspicious
            reviews can be flagged for the Hire Adda team to investigate.
          </p>
        </header>

        {/* The review a notification pointed to, when it isn't on this page of the list */}
        {(pinned || focusGone) && (
          <section aria-label="The review from your notification" className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-[var(--text)]">
                {pinned
                  ? 'The review from your notification'
                  : 'The review from your notification is no longer available.'}
              </p>
              <button
                type="button"
                onClick={() => setFocusId('')}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Dismiss
              </button>
            </div>
            {pinned && renderReview(pinned)}
          </section>
        )}

        {/* KPI cards */}
        {statsLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} padding="lg">
                <Skeleton variant="text" lines={3} />
              </Card>
            ))}
          </div>
        ) : stats ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card padding="lg">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
                  Overall rating
                </span>
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
              </div>
              <div className="mt-1 text-3xl font-bold text-[var(--text)]">
                {stats.averageOverall ? stats.averageOverall.toFixed(1) : '—'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                from {stats.totalReviews.toLocaleString()}{' '}
                {stats.totalReviews === 1 ? 'review' : 'reviews'}
              </div>
            </Card>
            <Card padding="lg">
              <div className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
                Distribution
              </div>
              <div className="mt-2">
                <RatingDistributionBar distribution={stats.distribution} showCounts />
              </div>
            </Card>
            <Card padding="lg">
              <div className="text-xs font-medium tracking-wide text-[var(--text-muted)] uppercase">
                vs Industry
              </div>
              <div className="mt-1 text-3xl font-bold text-[var(--text)]">
                {stats.industry.diff != null
                  ? `${stats.industry.diff > 0 ? '+' : ''}${stats.industry.diff.toFixed(1)}`
                  : '—'}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {stats.industry.average != null && stats.industry.name
                  ? `${stats.industry.name} avg ${stats.industry.average.toFixed(1)}`
                  : 'Industry data unavailable'}
              </div>
            </Card>
          </div>
        ) : null}

        {stats && stats.totalReviews > 0 && (
          <Card padding="lg">
            <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">Average per criteria</h2>
            <CriteriaBars
              criteria={[
                { label: 'Work-life balance', value: stats.averageWorkLifeBalance },
                { label: 'Salary', value: stats.averageSalary },
                { label: 'Promotions', value: stats.averagePromotions },
                { label: 'Job security', value: stats.averageJobSecurity },
                { label: 'Skill development', value: stats.averageSkillDev },
                { label: 'Work satisfaction', value: stats.averageWorkSatisfaction },
                { label: 'Company culture', value: stats.averageCompanyCulture },
              ]}
            />
          </Card>
        )}

        <ReviewFiltersBar
          totalReviews={total}
          activeChip={chip}
          activeSort={sort}
          onChipClick={(c) => {
            setChip(c);
            setPage(1);
          }}
          onSortChange={(s) => {
            setSort(s);
            setPage(1);
          }}
        />

        {listLoading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Card key={i} padding="lg">
                <Skeleton variant="text" lines={5} />
              </Card>
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Star}
            title="No reviews yet"
            description="Reviews will show up here as candidates share their experience working at your company."
          />
        ) : (
          <div className="space-y-3">{items.map(renderReview)}</div>
        )}

        {total > 0 && (
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
            totalItems={total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
      </div>

      {reportTarget && (
        <ReportReviewModal reviewId={reportTarget} onClose={() => setReportTarget(null)} />
      )}
    </DashboardLayout>
  );
}

function ReportReviewModal({ reviewId, onClose }: { reviewId: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');

  const reportMutation = useMutation({
    mutationFn: () => companyReviewService.employerReport(reviewId, reason, details),
    onSuccess: () => {
      showToast.success('Report submitted — our team will review it.');
      onClose();
    },
    onError: () => {
      showToast.error('Failed to submit report. Please try again.');
    },
  });

  return (
    <Modal isOpen onClose={onClose} title="Report review" size="md">
      <div className="space-y-4">
        <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-stone-900 dark:border-amber-700/40 dark:bg-amber-900/10 dark:text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Reports are reviewed by Hire Adda&apos;s moderation team. Reviews removed without cause
            will be reinstated.
          </span>
        </div>
        <div>
          <label
            htmlFor="report-reason"
            className="mb-1 block text-sm font-medium text-[var(--text)]"
          >
            Reason
          </label>
          <Select
            id="report-reason"
            value={reason}
            onChange={(val) => setReason(val)}
            placeholder="Select a reason"
            clearable={false}
            options={[
              { value: 'false_employment', label: 'False or fabricated employment' },
              { value: 'defamation', label: 'Defamation / personal attacks' },
              { value: 'confidential_info', label: 'Discloses confidential information' },
              { value: 'spam', label: 'Spam or promotional content' },
              { value: 'other', label: 'Other' },
            ]}
            className="w-full"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-[var(--text)]">
            Details (optional)
          </label>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Provide context that helps our team review this report"
            rows={4}
            maxLength={1000}
            className="w-full resize-y rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!reason || reportMutation.isPending}
            onClick={() => reportMutation.mutate()}
          >
            Submit report
          </Button>
        </div>
      </div>
    </Modal>
  );
}
