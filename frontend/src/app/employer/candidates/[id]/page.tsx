'use client';

import { useState, useCallback, useRef } from 'react';
import { useParams, useRouter, notFound, useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Mail,
  Phone,
  Bookmark,
  Download,
  Star,
  UserCheck,
  X,
  Search,
  ChevronDown,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { useTeamContext } from '@/hooks/use-team-context';
import { useClickOutside } from '@/hooks/use-click-outside';
import BrandIcon from '@/components/common/BrandIcon';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import UnlockContactButton from '@/components/billing/UnlockContactButton';
import {
  PipelineUnlockNote,
  isOutOfCvUnlocks,
  pipelineOutcome,
} from '@/components/billing/PipelineUnlockNote';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import {
  deriveAvailableCandidateTabs,
  type CandidateTabKey,
} from '@/components/candidate-search/CandidateDetailTabs';
import { useEntitlements } from '@/hooks/use-entitlements';
import { cvUnlockService, type UnlockResult } from '@/services/cv-unlock.service';
import Skeleton from '@/components/ui/Skeleton';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { candidateService } from '@/services/candidate.service';
import { openDocumentInNewTab } from '@/lib/open-document';
import { employerService } from '@/services/employer.service';
import { jobService } from '@/services/job.service';
import { QUERY_KEYS } from '@/constants/config';
import type { CandidateProfile } from '@/types/candidate';
import type { JobApplication } from '@/types/job';
import type { ApiError } from '@/types/api';
// The profile itself (header, tabs, panels, sidebar, applications): shared
// with the candidate's own "Preview as employer"
import CandidateEmployerView from '@/components/candidate-search/CandidateEmployerView';
import SimilarCandidatesPanel from '@/components/matching/SimilarCandidatesPanel';
import CandidateFitForJob from '@/components/matching/employer/CandidateFitForJob';
import SearchField from '@/components/ui/SearchField';

export default function EmployerCandidateDetailPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = (searchParams?.get('tab') ?? 'overview') as CandidateTabKey;
  const queryClient = useQueryClient();
  const id = params.id as string;

  const { data, isLoading, error } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.DETAIL(id),
    queryFn: () => candidateService.getCandidateProfile(id),
    enabled: !!id,
  });

  const [jobPickerOpen, setJobPickerOpen] = useState(false);
  const [jobPickerAction, setJobPickerAction] = useState<'shortlist' | 'select'>('shortlist');
  const [jobSearch, setJobSearch] = useState('');
  const [contactOpen, setContactOpen] = useState(false);
  const contactMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(contactMenuRef, () => setContactOpen(false), contactOpen);
  const [actionedStatus, setActionedStatus] = useState<'shortlisted' | 'selected' | null>(null);
  const { hasFeature, refetch: refetchEntitlements } = useEntitlements();
  // Buying CV unlocks, when adding the candidate to a job finds none left
  const upgrade = useUpgradeModal();
  const [unlockedContact, setUnlockedContact] = useState<UnlockResult | null>(null);
  // An unlock here shows the contact at once, then the profile again: what
  // comes with the unlock (the alternates, the referees' contact) appears too
  const onContactUnlocked = (res: UnlockResult) => {
    setUnlockedContact(res);
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.DETAIL(id) });
  };
  // On a team: shortlisting or selecting for a job moves applicants ("Manage
  // applicants" and seeing jobs), saving is part of the CV database
  const team = useTeamContext();
  const canPipeline = team.can('applications.manage') && team.can('jobs.view');
  const canSave = team.can('candidates.search');

  const { data: myJobsData } = useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, 'picker'],
    queryFn: () => jobService.getMyJobs(1, 100),
    enabled: jobPickerOpen,
  });

  const toggleSaveMutation = useMutation({
    mutationFn: () => employerService.toggleSavedCandidate(data?.data?.userId || id),
    onSuccess: (res) => {
      const saved = res.data?.saved ?? false;
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.SAVED_CANDIDATES });
      showToast.success(saved ? 'Candidate saved!' : 'Candidate removed from saved');
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'Failed to save candidate');
    },
  });

  // Adding them to a job from the CV database uses a CV unlock unless the
  // company has their contact already (PipelineUnlockNote); the contact it
  // unlocks shows straight away
  const afterPipeline = (
    res: Awaited<ReturnType<typeof employerService.shortlistCandidateForJob>>,
    action: 'shortlist' | 'select',
  ) => {
    setJobPickerOpen(false);
    setActionedStatus(action === 'shortlist' ? 'shortlisted' : 'selected');
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.DETAIL(id) });
    const outcome = pipelineOutcome(res, action);
    if (outcome.contact) setUnlockedContact(outcome.contact);
    if (outcome.usedUnlock) void refetchEntitlements();
    showToast.success(outcome.message);
  };
  const pipelineFailed = (err: unknown, fallback: string) => {
    if (isOutOfCvUnlocks(err)) {
      setJobPickerOpen(false);
      upgrade.open({ feature: 'feature.cv_db_access' });
      return;
    }
    const e = err as unknown as ApiError;
    showToast.error(e.message || fallback);
  };

  const shortlistMutation = useMutation({
    mutationFn: (jobId: string) => employerService.shortlistCandidateForJob(id, jobId),
    onSuccess: (res) => afterPipeline(res, 'shortlist'),
    onError: (err) => pipelineFailed(err, 'Failed to shortlist candidate'),
  });

  const selectMutation = useMutation({
    mutationFn: (jobId: string) => employerService.selectCandidateForJob(id, jobId),
    onSuccess: (res) => afterPipeline(res, 'select'),
    onError: (err) => pipelineFailed(err, 'Failed to select candidate'),
  });

  const { data: candidateAppsData } = useQuery({
    queryKey: [...QUERY_KEYS.EMPLOYERS.APPLICATIONS, 'candidate', id],
    queryFn: () => employerService.getAllApplications({ candidateId: id, limit: 50 }),
    enabled: !!id,
  });

  if (error) {
    notFound();
  }

  const profile = data?.data as CandidateProfile | undefined;
  // Anonymous to this company (STAGE-FEATURES EP4): they're asked to connect;
  // a job's pipeline takes them once they accept (the server refuses before)
  const anonymous = profile?.anonymous ?? null;
  // Adding them to a job would use a CV unlock (their contact is still locked)
  const pickerLocked = profile?.contactUnlocked === false && !unlockedContact;
  const candidateApplications = (candidateAppsData?.data?.items || []) as JobApplication[];

  // Contacts already visible on the profile payload (prior unlock,
  // applicant, unlimited plan) — feed the Contact dropdown without
  // requiring a redundant unlock round-trip.
  const effectiveContact =
    unlockedContact ??
    (profile?.contactUnlocked && (profile.user?.email || profile.phone)
      ? {
          email: profile.user?.email ?? '',
          phone: profile.phone ?? profile.user?.mobileNumber ?? null,
          alternateEmail: profile.alternateEmail ?? null,
          alternatePhone: profile.alternatePhone ?? null,
          cached: true,
        }
      : null);

  // Tab availability derived from candidate data — auto-hides empty tabs.
  const availableTabs = profile
    ? deriveAvailableCandidateTabs(profile)
    : new Set<CandidateTabKey>(['overview']);
  const activeTab: CandidateTabKey = availableTabs.has(requestedTab) ? requestedTab : 'overview';

  const resumeOwnerId = profile?.userId ?? id;
  const handleResumeDownload = useCallback(
    async (applicationId?: string) => {
      if (!resumeOwnerId) return;
      // The CV opens in a new tab with the company's footer on it (cv-trace.service)
      try {
        await openDocumentInNewTab(() =>
          candidateService.getResumeFile(resumeOwnerId, applicationId),
        );
      } catch (err) {
        // Surface the backend's reason — e.g. the contact-paywall nudge
        // "Unlock this candidate (1 CV unlock) to download their resume."
        const apiErr = err as unknown as ApiError;
        showToast.error(apiErr?.message ?? 'Failed to download resume');
      }
    },
    [resumeOwnerId],
  );

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        {/* Top Bar: the actions wrap under Back on a phone */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => router.back()} tooltip="Go back">
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
          </Button>
          <div className="relative flex flex-wrap items-center gap-2">
            {actionedStatus && (
              <Badge variant="success" size="sm">
                {actionedStatus === 'shortlisted' ? 'Shortlisted' : 'Selected'}
              </Badge>
            )}
            {canPipeline && !anonymous && (
              <>
                <Button
                  size="sm"
                  variant={actionedStatus === 'shortlisted' ? 'outline' : 'primary'}
                  className={
                    actionedStatus === 'shortlisted'
                      ? 'border-[var(--success)]/30 text-[var(--success)]'
                      : ''
                  }
                  onClick={() => {
                    setJobPickerAction('shortlist');
                    setJobPickerOpen(true);
                  }}
                  tooltip="Shortlist for a job"
                >
                  <Star
                    className={`mr-1.5 h-4 w-4${actionedStatus === 'shortlisted' ? 'fill-current' : ''}`}
                  />{' '}
                  Shortlist
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className={
                    actionedStatus === 'selected'
                      ? 'border-[var(--success)]/30 text-[var(--success)]'
                      : ''
                  }
                  onClick={() => {
                    setJobPickerAction('select');
                    setJobPickerOpen(true);
                  }}
                  tooltip="Select for a job"
                >
                  <UserCheck className="mr-1.5 h-4 w-4" /> Select
                </Button>
              </>
            )}

            {/* Direct unlock — contacts + resume sit behind 1 CV unlock,
                so surface the action right in the toolbar instead of
                burying it inside the Contact dropdown. */}
            {profile && profile.contactUnlocked === false && !effectiveContact && (
              <UnlockContactButton
                compact
                candidateId={profile.userId}
                onUnlocked={onContactUnlocked}
                anonymous={anonymous}
                connect={profile.connect ?? null}
              />
            )}

            {/* Contact dropdown. Below sm it opens across the whole row of
                actions, under it: the button can wrap to the left edge, where
                a menu hung from its right edge opened off the screen */}
            <div ref={contactMenuRef} className="relative max-sm:static">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setContactOpen(!contactOpen)}
                tooltip="Contact candidate"
              >
                <Phone className="mr-1.5 h-4 w-4" /> Contact{' '}
                <ChevronDown className="ml-1 h-3 w-3" />
              </Button>
              {contactOpen && (
                <div className="absolute top-full right-0 z-50 mt-1 w-72 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 shadow-lg max-sm:left-0 max-sm:w-auto">
                  {effectiveContact ? (
                    <div className="space-y-1.5">
                      {effectiveContact.email && (
                        <a
                          href={`mailto:${effectiveContact.email}`}
                          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                          onClick={() => setContactOpen(false)}
                        >
                          <Mail className="h-4 w-4 flex-shrink-0" /> {effectiveContact.email}
                        </a>
                      )}
                      {effectiveContact.phone && (
                        <a
                          href={`tel:${effectiveContact.phone}`}
                          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                          onClick={() => setContactOpen(false)}
                        >
                          <Phone className="h-4 w-4 flex-shrink-0" /> {effectiveContact.phone}
                        </a>
                      )}
                      {effectiveContact.phone && (
                        <a
                          href={`https://wa.me/${effectiveContact.phone.replace(/\D/g, '')}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                          onClick={() => setContactOpen(false)}
                        >
                          <BrandIcon name="whatsapp" className="h-4 w-4 flex-shrink-0" /> WhatsApp
                        </a>
                      )}
                      {/* The alternates the unlock includes (12 Nov 2026: fetched, never listed) */}
                      {effectiveContact.alternateEmail && (
                        <a
                          href={`mailto:${effectiveContact.alternateEmail}`}
                          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                          onClick={() => setContactOpen(false)}
                        >
                          <Mail className="h-4 w-4 flex-shrink-0" />
                          <span className="min-w-0 truncate">
                            {effectiveContact.alternateEmail}
                          </span>
                          <span className="ml-auto shrink-0 text-xs text-[var(--text-muted)]">
                            Alternate
                          </span>
                        </a>
                      )}
                      {effectiveContact.alternatePhone && (
                        <a
                          href={`tel:${effectiveContact.alternatePhone}`}
                          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                          onClick={() => setContactOpen(false)}
                        >
                          <Phone className="h-4 w-4 flex-shrink-0" />
                          <span className="min-w-0 truncate">
                            {effectiveContact.alternatePhone}
                          </span>
                          <span className="ml-auto shrink-0 text-xs text-[var(--text-muted)]">
                            Alternate
                          </span>
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2 p-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        {anonymous
                          ? 'This candidate is anonymous. Ask to connect: once they accept, you see who they are and their contact is unlocked as usual.'
                          : 'Unlock this candidate’s contact details using 1 CV unlock from your plan.'}
                      </p>
                      <UnlockContactButton
                        candidateId={profile?.userId ?? String(id)}
                        onUnlocked={onContactUnlocked}
                        anonymous={anonymous}
                        connect={profile?.connect ?? null}
                      />
                      {hasFeature('feature.cv_db_access') ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await cvUnlockService.unlock(
                                profile?.userId ?? String(id),
                              );
                              setUnlockedContact(res);
                            } catch {
                              /* error surfaced by UnlockContactButton retry */
                            }
                          }}
                          className="hidden"
                          aria-hidden
                        />
                      ) : null}
                    </div>
                  )}
                </div>
              )}
            </div>

            {canSave && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => toggleSaveMutation.mutate()}
                isLoading={toggleSaveMutation.isPending}
                tooltip="Save candidate"
              >
                <Bookmark className="h-4 w-4" />
              </Button>
            )}
            {profile?.resume && (
              <Button
                variant="ghost"
                size="sm"
                tooltip="Download resume. It carries your company’s name and a reference at the foot of each page."
                onClick={() => handleResumeDownload()}
              >
                <Download className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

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
        ) : profile ? (
          <>
            <CandidateEmployerView
              profile={profile}
              activeTab={activeTab}
              availableTabs={availableTabs}
              onResumeDownload={handleResumeDownload}
              applications={candidateApplications}
            />
            {/* How they fit one of the company's live jobs, the one they came
                from first (the employer plans, 20 Nov 2026) */}
            <div className="mt-6">
              <CandidateFitForJob
                candidateId={profile.id}
                initialJobId={searchParams?.get('forJob')}
              />
            </div>
            {/* Candidates like this one, with how each fits the company's jobs (20 Nov 2026) */}
            <div className="mt-6">
              <SimilarCandidatesPanel profileId={profile.id} />
            </div>
          </>
        ) : null}

        {/* Job Picker Modal */}
        {/* Buying CV unlocks (adding the candidate to a job found none left) */}
        {upgrade.modal}
        {jobPickerOpen && (
          <div className="overlay-safe fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div
              data-lenis-prevent
              className="max-h-full w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl bg-[var(--bg)] shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
                <h3 className="text-lg font-semibold text-[var(--text)]">
                  {jobPickerAction === 'shortlist' ? 'Shortlist' : 'Select'} for Job
                </h3>
                <Tooltip content="Close">
                  <button
                    onClick={() => setJobPickerOpen(false)}
                    aria-label="Close"
                    className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </Tooltip>
              </div>
              <div className="p-4">
                <PipelineUnlockNote
                  locked={pickerLocked}
                  onBuy={() => {
                    setJobPickerOpen(false);
                    upgrade.open({ feature: 'feature.cv_db_access' });
                  }}
                />
                <div className="relative mb-3">
                  <SearchField
                    leftIcon={<Search className="h-4 w-4" />}
                    placeholder="Search your jobs..."
                    value={jobSearch}
                    onChange={(e) => setJobSearch(e.target.value)}
                    className="focus:border-primary w-full rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] py-2 pr-3 pl-10 text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none"
                  />
                </div>
                <div data-lenis-prevent className="max-h-72 space-y-1 overflow-y-auto">
                  {(myJobsData?.data?.items || [])
                    .filter(
                      (job: { title: string; status: string }) =>
                        job.status === 'OPEN' &&
                        job.title.toLowerCase().includes(jobSearch.toLowerCase()),
                    )
                    .map((job: { id: string; title: string; location: string }) => (
                      <Tooltip key={job.id} content={`Select ${job.title}`}>
                        <button
                          type="button"
                          onClick={() => {
                            if (jobPickerAction === 'shortlist') {
                              shortlistMutation.mutate(job.id);
                            } else {
                              selectMutation.mutate(job.id);
                            }
                          }}
                          disabled={shortlistMutation.isPending || selectMutation.isPending}
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[var(--bg-secondary)] disabled:opacity-50"
                        >
                          <div>
                            <p className="font-medium text-[var(--text)]">{job.title}</p>
                            <p className="text-xs text-[var(--text-muted)]">{job.location}</p>
                          </div>
                          <Star className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        </button>
                      </Tooltip>
                    ))}
                  {(myJobsData?.data?.items || []).filter(
                    (job: { status: string; title: string }) =>
                      job.status === 'OPEN' &&
                      job.title.toLowerCase().includes(jobSearch.toLowerCase()),
                  ).length === 0 && (
                    <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                      No open jobs found. Post a job first.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
