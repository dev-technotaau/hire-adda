'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, ExternalLink, Eye } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import PreviewSurface from '@/components/common/PreviewSurface';
import CompanyPublicView from '@/components/company-search/CompanyPublicView';
import {
  deriveAvailableCompanyTabs,
  type CompanyTabKey,
} from '@/components/company-search/company-tabs-helpers';
import { employerService } from '@/services/employer.service';
import { ROUTES } from '@/constants/routes';

/**
 * /employer/profile/preview — the company page as candidates see it
 * (Company profile → Preview as candidate).
 *
 * 11 Nov 2026: it renders the public page's own component
 * (CompanyPublicView) with the public page's own data for the company
 * (GET /employers/me/preview: the same builder, fresh, whether or not the
 * page is public just now), in the dashboard frame a signed-in candidate
 * sees it in (PublicLayout's InAppChrome has the same padding). Before, it
 * was a separate copy that had drifted: another cover and header, fields
 * candidates never see, sections they do see missing.
 *
 * Look-only (PreviewSurface): the tabs and the Jobs tab's filters work; the
 * actions (follow, apply, save, share, review, report) answer that it is a
 * preview.
 */

export default function CompanyProfilePreviewPage() {
  const searchParams = useSearchParams();
  const requested = (searchParams?.get('tab') ?? 'overview') as CompanyTabKey;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['employer', 'company-preview'],
    queryFn: () => employerService.getCompanyPreview(),
    // What the profile says now: the preview follows an edit at once
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const availableTabs = data
    ? deriveAvailableCompanyTabs(data.company)
    : new Set<CompanyTabKey>(['overview']);
  const activeTab: CompanyTabKey = availableTabs.has(requested) ? requested : 'overview';
  const slug = data?.preview.slug ?? data?.company.slug ?? '';
  const live = Boolean(data?.preview.visible && slug);

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-4">
        {/* Preview bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 sm:p-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <Link href={ROUTES.EMPLOYER.PROFILE}>
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                tooltip="Back to editing your company profile"
              >
                Back to edit
              </Button>
            </Link>
            <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)]">
              <Eye className="h-4 w-4 shrink-0" />
              Your company page, as candidates see it
            </span>
          </div>
          {live && (
            <a
              href={`/companies/${encodeURIComponent(slug)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button
                variant="outline"
                size="sm"
                leftIcon={<ExternalLink className="h-4 w-4" />}
                tooltip="Open the page candidates open, in a new tab"
              >
                Open the live page
              </Button>
            </a>
          )}
        </div>

        {/* Candidates can't open the page just now */}
        {data && !data.preview.visible && (
          <div
            role="note"
            className="flex flex-wrap items-start gap-3 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-light)] p-3 text-sm text-[var(--text)] sm:p-4"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" />
            <p className="min-w-0 flex-1">
              {data.preview.hiddenReason === 'REVIEW' ? (
                <>
                  Candidates can&apos;t open your company page while Hire Adda reviews your company.
                  This is how it will look once the review ends.
                </>
              ) : (
                <>
                  Candidates can&apos;t open your company page: &ldquo;Show company profile&rdquo;
                  is off. This is how it will look once you switch it on in{' '}
                  <Link
                    href={`${ROUTES.EMPLOYER.SETTINGS}?tab=privacy`}
                    className="text-primary font-medium hover:underline"
                  >
                    Settings → Privacy
                  </Link>
                  .
                </>
              )}
            </p>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-6">
            <Skeleton variant="rect" height={224} />
            <Card>
              <Skeleton variant="rect" height={150} />
            </Card>
            <Card>
              <Skeleton variant="rect" height={200} />
            </Card>
          </div>
        ) : isError || !data ? (
          <Card>
            <EmptyState
              icon={Eye}
              title="The preview couldn't be loaded"
              description="Your company profile is set up, but its page couldn't be loaded just now."
              action={
                <Button size="sm" onClick={() => refetch()}>
                  Try again
                </Button>
              }
            />
          </Card>
        ) : (
          <PreviewSurface message="Candidates can follow your company, apply to and save your jobs, write a review and open these links here.">
            <CompanyPublicView
              data={data}
              slug={slug}
              activeTab={activeTab}
              availableTabs={availableTabs}
              preview
            />
          </PreviewSurface>
        )}
      </div>
    </DashboardLayout>
  );
}
