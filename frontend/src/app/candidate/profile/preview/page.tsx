'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  Handshake,
  Lock,
  Phone,
  Star,
  UserCheck,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import PreviewSurface from '@/components/common/PreviewSurface';
import CandidateEmployerView from '@/components/candidate-search/CandidateEmployerView';
import {
  deriveAvailableCandidateTabs,
  type CandidateTabKey,
} from '@/components/candidate-search/CandidateDetailTabs';
import { candidateService } from '@/services/candidate.service';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/lib/utils';

/**
 * /candidate/profile/preview — my profile as an employer sees it (Profile →
 * Preview as employer).
 *
 * 11 Nov 2026: it renders the employer page's own component
 * (CandidateEmployerView) with the employer page's own shaping of the
 * profile (GET /candidates/me/employer-view: what an employer never gets is
 * gone, the contact locked or visible), under a look-only copy of the
 * employer's toolbar (shortlist, select, unlock, contact, save, download).
 * Before, it was a separate copy built from the candidate's full profile,
 * so it showed what employers can't see (the contact, before an unlock) and
 * had drifted from their page.
 *
 * The switch shows both views an employer can have: before they unlock the
 * contact (the CV database), and after (an unlock, or a company the
 * candidate applied to). Look-only (PreviewSurface): the tabs work; the
 * employer's actions answer that it is a preview.
 */

type ContactMode = 'locked' | 'visible';

/** Anonymous (Candidate Premium, EP4): the two views read differently */
const ANONYMOUS_HINTS: Record<ContactMode, string> = {
  locked:
    'You’re anonymous: an employer in the CV database sees your experience, skills, education and city, never your name, photo, current company, contact details or resume. They can ask to connect.',
  visible:
    'An employer whose job you applied to, or whose request to connect you accepted: they see you as usual, and your contact once they unlock it.',
};

const MODES: Array<{ key: ContactMode; label: string; hint: string }> = [
  {
    key: 'locked',
    label: 'Before they unlock you',
    hint: 'An employer searching the CV database: your email, phone and resume stay locked until they spend a CV unlock.',
  },
  {
    key: 'visible',
    label: 'After they unlock you',
    hint: 'An employer who unlocked your contact, or one whose job you applied to: they see your email, phone and resume (and your applications to their jobs).',
  },
];

export default function ProfilePreviewPage() {
  const searchParams = useSearchParams();
  const requested = (searchParams?.get('tab') ?? 'overview') as CandidateTabKey;
  const [mode, setMode] = useState<ContactMode>('locked');

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['candidate', 'employer-view', mode],
    queryFn: () => candidateService.getEmployerViewPreview(mode),
    // What the profile says now: the preview follows an edit at once
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const profile = data?.data;
  const availableTabs = profile
    ? deriveAvailableCandidateTabs(profile)
    : new Set<CandidateTabKey>(['overview']);
  const activeTab: CandidateTabKey = availableTabs.has(requested) ? requested : 'overview';
  const contactLocked = profile?.contactUnlocked === false;
  const activeMode = MODES.find((m) => m.key === mode) ?? MODES[0];
  const anonymousOn = Boolean(data?.data.preview.anonymousToEmployers);
  // The stand-in this view shows (locked view while anonymous)
  const masked = Boolean(profile?.anonymous);

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-4">
        {/* Preview bar */}
        <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
              <Link href={ROUTES.CANDIDATE.PROFILE}>
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<ArrowLeft className="h-4 w-4" />}
                  tooltip="Back to editing your profile"
                >
                  Back to edit
                </Button>
              </Link>
              <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-[var(--text-secondary)]">
                <Eye className="h-4 w-4 shrink-0" />
                Your profile, as employers see it
              </span>
            </div>
            {/* Which employer: before or after they unlock the contact */}
            <div
              role="radiogroup"
              aria-label="Which employer's view"
              className="inline-flex max-w-full flex-wrap rounded-lg border border-[var(--border)] bg-white p-0.5"
            >
              {MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  role="radio"
                  aria-checked={mode === m.key}
                  onClick={() => setMode(m.key)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors sm:text-sm',
                    mode === m.key
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-[var(--text-muted)] sm:text-sm">
            {anonymousOn ? ANONYMOUS_HINTS[mode] : activeMode.hint}
          </p>
        </div>

        {/* Their anonymous profile (Settings → Privacy) */}
        {anonymousOn && (
          <div
            role="note"
            className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-[var(--text)] sm:p-4"
          >
            <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
            <p className="min-w-0 flex-1">
              Your anonymous profile is on. Change it in{' '}
              <Link
                href={`${ROUTES.CANDIDATE.SETTINGS}?tab=privacy`}
                className="text-primary font-medium hover:underline"
              >
                Settings → Privacy
              </Link>
              .
            </p>
          </div>
        )}

        {/* Who can open the profile at all */}
        {data?.data.preview.profileVisibility === 'PRIVATE' && (
          <div
            role="note"
            className="flex items-start gap-3 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-light)] p-3 text-sm text-[var(--text)] sm:p-4"
          >
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" />
            <p className="min-w-0 flex-1">
              Your profile is private: only employers whose jobs you applied to can open it. Change
              it in{' '}
              <Link
                href={`${ROUTES.CANDIDATE.SETTINGS}?tab=privacy`}
                className="text-primary font-medium hover:underline"
              >
                Settings → Privacy
              </Link>
              .
            </p>
          </div>
        )}
        {data?.data.preview.profileVisibility !== 'PRIVATE' &&
          data?.data.preview.resumeSearchable === false && (
            <div
              role="note"
              className="flex items-start gap-3 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-light)] p-3 text-sm text-[var(--text)] sm:p-4"
            >
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--warning-dark)]" />
              <p className="min-w-0 flex-1">
                Employers can&apos;t find you in the CV database: &ldquo;Allow employers to search
                your resume&rdquo; is off. Employers whose jobs you applied to still see this.
                Change it in{' '}
                <Link
                  href={`${ROUTES.CANDIDATE.SETTINGS}?tab=privacy`}
                  className="text-primary font-medium hover:underline"
                >
                  Settings → Privacy
                </Link>
                .
              </p>
            </div>
          )}

        {isLoading ? (
          <div className="space-y-6">
            <Card>
              <Skeleton variant="rect" height={200} />
            </Card>
            <Card>
              <Skeleton variant="rect" height={150} />
            </Card>
            <Card>
              <Skeleton variant="rect" height={200} />
            </Card>
          </div>
        ) : isError || !profile ? (
          <Card>
            <EmptyState
              icon={Eye}
              title="The preview couldn't be loaded"
              description="Your profile couldn't be loaded just now."
              action={
                <Button size="sm" onClick={() => refetch()}>
                  Try again
                </Button>
              }
            />
          </Card>
        ) : (
          <PreviewSurface message="Employers can shortlist you for a job, unlock and use your contact details, save you and download your resume here.">
            <div className="space-y-6">
              {/* The employer's toolbar, as it stands for this view */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="ghost" size="sm" tooltip="Go back">
                  <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
                </Button>
                <div className="relative flex flex-wrap items-center gap-2">
                  {/* Anonymous: employers ask to connect; no shortlist or unlock before */}
                  {masked ? (
                    <Button
                      size="sm"
                      variant="primary"
                      className="whitespace-nowrap"
                      tooltip="Free to ask; you decide"
                    >
                      <Handshake className="mr-1.5 h-3.5 w-3.5 flex-none" /> Ask to connect
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" variant="primary" tooltip="Shortlist for a job">
                        <Star className="mr-1.5 h-4 w-4" /> Shortlist
                      </Button>
                      <Button size="sm" variant="outline" tooltip="Select for a job">
                        <UserCheck className="mr-1.5 h-4 w-4" /> Select
                      </Button>
                    </>
                  )}
                  {contactLocked && !masked && (
                    <span>
                      <Button
                        variant="primary"
                        size="sm"
                        className="whitespace-nowrap"
                        tooltip="Uses 1 CV unlock"
                      >
                        <Lock className="mr-1.5 h-3.5 w-3.5 flex-none" /> Unlock
                      </Button>
                    </span>
                  )}
                  <div className="relative max-sm:static">
                    <Button variant="outline" size="sm" tooltip="Contact candidate">
                      <Phone className="mr-1.5 h-4 w-4" /> Contact{' '}
                      <ChevronDown className="ml-1 h-3 w-3" />
                    </Button>
                  </div>
                  <Button variant="ghost" size="sm" tooltip="Save candidate">
                    <Bookmark className="h-4 w-4" />
                  </Button>
                  {profile.resume && (
                    <Button variant="ghost" size="sm" tooltip="Download resume">
                      <Download className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <CandidateEmployerView
                profile={profile}
                activeTab={activeTab}
                availableTabs={availableTabs}
                // Never reached: the preview answers the click (PreviewSurface)
                onResumeDownload={() => undefined}
              />
            </div>
          </PreviewSurface>
        )}
      </div>
    </DashboardLayout>
  );
}
