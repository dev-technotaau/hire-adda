'use client';

import { fresherLine } from '@/lib/career-stage';
import { useState, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  User,
  MapPin,
  Briefcase,
  Building2,
  Mail,
  Phone,
  BookmarkX,
  Clock,
  Activity,
  FileText,
  CheckCircle,
  XCircle,
  Search,
  Bookmark,
  Pencil,
  Star,
  UserCheck,
  ChevronDown,
  X,
  Download,
  FileDown,
  Lock,
  CheckSquare,
  Square,
  GitCompareArrows,
  EyeOff,
} from 'lucide-react';
import AnonymousBadge from '@/components/candidate-search/AnonymousBadge';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { useTeamContext } from '@/hooks/use-team-context';
import { useUrlNumber, useUrlPageSize } from '@/hooks/use-url-state';
import BrandIcon from '@/components/common/BrandIcon';
import Card from '@/components/ui/Card';
import PremiumLockBadge from '@/components/billing/PremiumLockBadge';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import Tag from '@/components/ui/Tag';
import Pagination from '@/components/ui/Pagination';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Tooltip from '@/components/ui/Tooltip';
import PresenceIndicator from '@/components/ui/PresenceIndicator';
import { showToast } from '@/components/ui/Toast';
import CompareBar from '@/components/candidates/CompareBar';
import CompareModal from '@/components/candidates/CompareModal';
import { employerService } from '@/services/employer.service';
import { candidateService } from '@/services/candidate.service';
import { openDocumentInNewTab } from '@/lib/open-document';
import { cvUnlockService, type UnlockResult } from '@/services/cv-unlock.service';
import UnlockContactButton from '@/components/billing/UnlockContactButton';
import {
  PipelineUnlockNote,
  addCandidatesToJob,
  bulkPipelineMessage,
  isOutOfCvUnlocks,
  pipelineOutcome,
} from '@/components/billing/PipelineUnlockNote';
import Modal from '@/components/ui/Modal';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { useEntitlements } from '@/hooks/use-entitlements';
import { jobService } from '@/services/job.service';
import { QUERY_KEYS, PAGINATION } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { WORK_STATUS_LABELS, NOTICE_PERIOD_LABELS, WORK_MODE_LABELS } from '@/constants/enums';
import { cn, formatRelativeDate } from '@/lib/utils';
import { usePopoverPlacement, widthStyle } from '@/hooks/use-popover-placement';
import { formatSalaryAsLPA } from '@/utils/format';
import type { CandidateProfile } from '@/types/candidate';
import type { ApiError } from '@/types/api';
import SearchField from '@/components/ui/SearchField';

export default function SavedCandidatesPage() {
  // On a team: shortlisting or selecting for a job moves applicants ("Manage
  // applicants" and seeing jobs); unlocks and exports spend the company's CV
  // unlocks ("Unlock contacts")
  const team = useTeamContext();
  const { refetch: refetchEntitlements } = useEntitlements();
  // Buying CV unlocks, when adding a candidate to a job finds none left
  const upgrade = useUpgradeModal();
  const canPipeline = team.can('applications.manage') && team.can('jobs.view');
  const canUnlock = team.can('candidates.unlock');
  const queryClient = useQueryClient();
  // The page lives in the address, so a reload or coming back keeps it
  const [page, setPage] = useUrlNumber('page', 1);
  const [pageSize, setPageSize] = useUrlPageSize('size', PAGINATION.CANDIDATES_PER_PAGE);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Contacts revealed THIS session (card-level / bulk unlocks) — the
  // saved-list payload stays stripped until refetch.
  const [unlockedMap, setUnlockedMap] = useState<Record<string, UnlockResult>>({});
  const [bulkUnlocking, setBulkUnlocking] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [jobPickerOpen, setJobPickerOpen] = useState(false);
  const [jobPickerAction, setJobPickerAction] = useState<'shortlist' | 'select'>('shortlist');
  const [jobPickerCandidateId, setJobPickerCandidateId] = useState('');
  // The bulk bar's "Shortlist to a job": the picker adds all of these
  const [jobPickerBulkIds, setJobPickerBulkIds] = useState<string[] | null>(null);
  const [confirmBulkRemove, setConfirmBulkRemove] = useState(false);
  const [jobSearch, setJobSearch] = useState('');
  const [actionedCandidates, setActionedCandidates] = useState<
    Record<string, 'shortlisted' | 'selected'>
  >({});

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.EMPLOYERS.SAVED_CANDIDATES, page, pageSize],
    queryFn: () => employerService.getSavedCandidates(page, pageSize),
  });

  // Remove only, never a toggle: one already gone isn't saved again
  const bulkRemoveMutation = useMutation({
    mutationFn: (ids: string[]) => employerService.removeSavedCandidates(ids),
    onSuccess: (res, ids) => {
      const removed = res.data?.removed ?? ids.length;
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.SAVED_CANDIDATES });
      showToast.success(`${removed} candidate${removed === 1 ? '' : 's'} removed from saved`);
      setCompareIds((prev) => prev.filter((id) => !ids.includes(id)));
      setConfirmBulkRemove(false);
      clearSelection();
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || 'Failed to update list');
    },
  });

  const toggleSaveMutation = useMutation({
    mutationFn: (id: string) => employerService.toggleSavedCandidate(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.SAVED_CANDIDATES });
      showToast.success('Candidate removed from saved');
    },
    onError: () => {
      showToast.error('Failed to update list');
    },
  });

  const { data: myJobsData } = useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, 'picker'],
    queryFn: () => jobService.getMyJobs(1, 100),
    enabled: jobPickerOpen,
  });

  // Adding someone from the CV database to a job uses a CV unlock unless the
  // company has their contact already (PipelineUnlockNote); the contact it
  // unlocks shows on their card straight away
  const afterPipeline = (
    res: Awaited<ReturnType<typeof employerService.shortlistCandidateForJob>>,
    candidateId: string,
    action: 'shortlist' | 'select',
  ) => {
    setJobPickerOpen(false);
    setActionedCandidates((prev) => ({
      ...prev,
      [candidateId]: action === 'shortlist' ? ('shortlisted' as const) : ('selected' as const),
    }));
    const outcome = pipelineOutcome(res, action);
    if (outcome.contact) {
      const contact = outcome.contact;
      setUnlockedMap((prev) => ({ ...prev, [candidateId]: contact }));
    }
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
    mutationFn: ({ candidateId, jobId }: { candidateId: string; jobId: string }) =>
      employerService.shortlistCandidateForJob(candidateId, jobId),
    onSuccess: (res, vars) => afterPipeline(res, vars.candidateId, 'shortlist'),
    onError: (err) => pipelineFailed(err, 'Failed to shortlist'),
  });

  const selectMutation = useMutation({
    mutationFn: ({ candidateId, jobId }: { candidateId: string; jobId: string }) =>
      employerService.selectCandidateForJob(candidateId, jobId),
    onSuccess: (res, vars) => afterPipeline(res, vars.candidateId, 'select'),
    onError: (err) => pipelineFailed(err, 'Failed to select'),
  });

  const bulkExportMutation = useMutation({
    mutationFn: (candidateIds: string[]) =>
      employerService.bulkExportCandidates({ candidateIds, format: 'xlsx' }),
    onSuccess: () => {
      showToast.success("Export queued! You'll receive an email when ready.");
      clearSelection();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to queue export');
    },
  });

  const bulkExportResumesMutation = useMutation({
    mutationFn: (candidateIds: string[]) => employerService.bulkExportResumes(candidateIds),
    onSuccess: () => {
      showToast.success("Resume export queued! You'll receive an email with a ZIP download link.");
      clearSelection();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to queue resume export');
    },
  });

  // The bulk bar's "Shortlist to a job": each selected candidate in turn, as
  // their card's Shortlist would (a CV unlock for each locked contact)
  const bulkShortlistMutation = useMutation({
    mutationFn: ({ ids, jobId }: { ids: string[]; jobId: string }) =>
      addCandidatesToJob(ids, jobId, 'shortlist'),
    onSuccess: (r) => {
      setJobPickerOpen(false);
      setJobPickerBulkIds(null);
      if (r.added.length > 0) {
        setActionedCandidates((prev) => ({
          ...prev,
          ...Object.fromEntries(r.added.map((id) => [id, 'shortlisted' as const])),
        }));
      }
      if (Object.keys(r.contacts).length > 0) {
        setUnlockedMap((prev) => ({ ...prev, ...r.contacts }));
      }
      if (r.unlocksUsed > 0) void refetchEntitlements();
      const msg = bulkPipelineMessage(r, 'shortlist');
      if (msg.ok) showToast.success(msg.text);
      else showToast.error(msg.text);
      if (r.outOfUnlocks > 0) upgrade.open({ feature: 'feature.cv_db_access' });
      if (r.added.length > 0) clearSelection();
    },
  });

  const openJobPicker = (candidateId: string, action: 'shortlist' | 'select') => {
    setJobPickerCandidateId(candidateId);
    setJobPickerBulkIds(null);
    setJobPickerAction(action);
    setJobSearch('');
    setJobPickerOpen(true);
  };

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  const candidates = data?.data?.items || [];
  // The candidate the job picker is for: is their contact still locked?
  const pickerCandidate = candidates.find((c) => c.id === jobPickerCandidateId);
  const pickerLocked = Boolean(
    pickerCandidate &&
    pickerCandidate.contactUnlocked === false &&
    !unlockedMap[jobPickerCandidateId],
  );
  const pagination = data?.data;
  // The bulk bar's Shortlist acts on the selected candidates on this page, as
  // its Unlock does: their cards say whose contacts are locked
  const selectedOnPage = candidates.filter((c) => selectedIds.has(c.id));
  const bulkLockedCount = (jobPickerBulkIds ?? []).filter((id) => {
    const c = candidates.find((x) => x.id === id);
    return Boolean(c && c.contactUnlocked === false && !unlockedMap[id]);
  }).length;
  const openBulkShortlist = () => {
    setJobPickerBulkIds(selectedOnPage.map((c) => c.id));
    setJobPickerAction('shortlist');
    setJobSearch('');
    setJobPickerOpen(true);
  };

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(candidates.map((c) => c.id)));
  }, [candidates]);

  const handleToggleCompare = useCallback((candidateId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(candidateId)) {
        return prev.filter((id) => id !== candidateId);
      }
      if (prev.length >= 3) {
        showToast.error('You can compare up to 3 candidates');
        return prev;
      }
      return [...prev, candidateId];
    });
  }, []);

  const compareCandidates = useMemo(
    () =>
      compareIds
        .map((id) => candidates.find((c) => c.id === id))
        .filter((c): c is CandidateProfile => c !== undefined),
    [compareIds, candidates],
  );

  // Bulk unlock — burns 1 CV unlock per locked selected candidate
  // (already-unlocked / applicants come back cached at no cost).
  async function handleBulkUnlock() {
    // Anonymous candidates are asked to connect, one by one, never unlocked
    // (STAGE-FEATURES EP4)
    const anonymousPicked = candidates.filter(
      (c) => selectedIds.has(c.id) && c.anonymous && !unlockedMap[c.id],
    ).length;
    const targets = candidates.filter(
      (c) =>
        selectedIds.has(c.id) && !c.anonymous && c.contactUnlocked === false && !unlockedMap[c.id],
    );
    if (targets.length === 0) {
      if (anonymousPicked) {
        showToast.info(
          `${anonymousPicked} selected ${anonymousPicked === 1 ? 'candidate is' : 'candidates are'} anonymous: ask each to connect from their card`,
        );
      } else {
        showToast.success('All selected candidates are already unlocked');
      }
      return;
    }
    setBulkUnlocking(true);
    let fresh = 0;
    let cached = 0;
    let failed = 0;
    for (const c of targets) {
      try {
        const res = await cvUnlockService.unlock(c.userId ?? c.id);
        setUnlockedMap((prev) => ({ ...prev, [c.id]: res }));
        if (res.cached) cached += 1;
        else fresh += 1;
      } catch {
        failed += 1;
      }
    }
    setBulkUnlocking(false);
    const parts: string[] = [];
    if (fresh) parts.push(`${fresh} unlocked (${fresh} CV unlock${fresh === 1 ? '' : 's'} used)`);
    if (cached) parts.push(`${cached} already unlocked`);
    if (failed) parts.push(`${failed} failed`);
    if (anonymousPicked) parts.push(`${anonymousPicked} anonymous (ask to connect)`);
    const summary = parts.join(' · ');
    if (failed && !fresh && !cached) showToast.error(summary);
    else showToast.success(summary);
  }

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Saved Candidates</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Manage your shortlisted candidates
            </p>
          </div>
          <Link href={ROUTES.EMPLOYER.CANDIDATES}>
            <Button
              variant="outline"
              leftIcon={<Search className="h-4 w-4" />}
              tooltip="Search candidates"
            >
              Search Candidates
            </Button>
          </Link>
        </div>

        {/* Bulk Actions Toolbar */}
        {selectedIds.size > 0 && (
          <Card className="border-primary bg-primary/5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Tooltip content="Toggle select all">
                  <button
                    onClick={() => {
                      if (selectedIds.size === candidates.length) {
                        clearSelection();
                      } else {
                        selectAll();
                      }
                    }}
                    className="text-primary hover:text-primary-dark flex cursor-pointer items-center gap-1.5 text-sm font-medium"
                  >
                    {selectedIds.size === candidates.length ? (
                      <CheckSquare className="h-4 w-4" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                    {selectedIds.size === candidates.length ? 'Deselect' : 'Select'} all on page
                  </button>
                </Tooltip>
                <span className="text-sm font-medium text-[var(--text)]">
                  {selectedIds.size} candidate{selectedIds.size !== 1 ? 's' : ''} selected
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {canPipeline && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={openBulkShortlist}
                    disabled={selectedOnPage.length === 0 || bulkShortlistMutation.isPending}
                    isLoading={bulkShortlistMutation.isPending}
                    tooltip={
                      selectedOnPage.length === 0
                        ? 'Select candidates on this page to shortlist them'
                        : 'Shortlist the selected candidates for one of your jobs'
                    }
                  >
                    <Star className="mr-1.5 h-4 w-4" />
                    Shortlist to a job
                  </Button>
                )}
                {canUnlock && (
                  <PremiumLockBadge feature="feature.bulk_download" variant="inline">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => bulkExportMutation.mutate(Array.from(selectedIds))}
                      disabled={bulkExportMutation.isPending}
                      isLoading={bulkExportMutation.isPending}
                      tooltip="Export as XLSX"
                    >
                      <Download className="mr-1.5 h-4 w-4" />
                      Export
                    </Button>
                  </PremiumLockBadge>
                )}
                {canUnlock && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleBulkUnlock()}
                    disabled={bulkUnlocking}
                    isLoading={bulkUnlocking}
                    tooltip="Unlock contacts & resumes — 1 CV unlock per locked candidate"
                  >
                    <Lock className="mr-1.5 h-4 w-4" />
                    Unlock
                  </Button>
                )}
                {canUnlock && (
                  <PremiumLockBadge feature="feature.bulk_download" variant="inline">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => bulkExportResumesMutation.mutate(Array.from(selectedIds))}
                      disabled={bulkExportResumesMutation.isPending}
                      isLoading={bulkExportResumesMutation.isPending}
                      tooltip="Export resumes as ZIP"
                    >
                      <FileDown className="mr-1.5 h-4 w-4" />
                      Export Resumes
                    </Button>
                  </PremiumLockBadge>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmBulkRemove(true)}
                  disabled={bulkRemoveMutation.isPending}
                  className="text-error border-error/30"
                  tooltip="Remove the selected candidates from your saved list"
                >
                  <BookmarkX className="mr-1.5 h-4 w-4" />
                  Remove from saved
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearSelection}
                  tooltip="Clear selection"
                >
                  <X className="mr-1.5 h-4 w-4" />
                  Clear
                </Button>
              </div>
            </div>
          </Card>
        )}

        <div className="space-y-3">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <Card key={i}>
                <Skeleton variant="card" />
              </Card>
            ))
          ) : candidates.length > 0 ? (
            candidates.map((candidate) => (
              <SavedCandidateCard
                key={candidate.id}
                candidate={candidate}
                unlockedContact={unlockedMap[candidate.id]}
                onUnlocked={(res) => setUnlockedMap((prev) => ({ ...prev, [candidate.id]: res }))}
                isSelected={selectedIds.has(candidate.id)}
                onToggleSelect={() => toggleSelect(candidate.id)}
                onRemove={() => toggleSaveMutation.mutate(candidate.id)}
                isRemoving={
                  toggleSaveMutation.isPending && toggleSaveMutation.variables === candidate.id
                }
                onShortlist={
                  canPipeline ? () => openJobPicker(candidate.id, 'shortlist') : undefined
                }
                onSelect={canPipeline ? () => openJobPicker(candidate.id, 'select') : undefined}
                isComparing={compareIds.includes(candidate.id)}
                onToggleCompare={() => handleToggleCompare(candidate.id)}
                actionedStatus={actionedCandidates[candidate.id]}
              />
            ))
          ) : (
            <EmptyState
              icon={Bookmark}
              title="No saved candidates"
              description="Save candidates from search results to review them later."
              action={
                <Link href={ROUTES.EMPLOYER.CANDIDATES}>
                  <Button size="sm" tooltip="Browse candidates">
                    Browse Candidates
                  </Button>
                </Link>
              }
            />
          )}
        </div>

        {pagination && pagination.total > 0 && (
          <Pagination
            currentPage={page}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
            totalItems={pagination.total}
            pageSize={pageSize}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
          />
        )}
        {/* Job Picker Modal */}
        {/* Buying CV unlocks (adding a candidate to a job found none left) */}
        {upgrade.modal}
        {jobPickerOpen && (
          <div className="overlay-safe fixed inset-0 z-50 flex items-center justify-center bg-black/50">
            <div
              data-lenis-prevent
              className="max-h-full w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl bg-[var(--bg)] shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] p-4">
                <h3 className="text-lg font-semibold text-[var(--text)]">
                  {jobPickerBulkIds
                    ? `Shortlist ${jobPickerBulkIds.length} candidate${jobPickerBulkIds.length === 1 ? '' : 's'} for a job`
                    : `${jobPickerAction === 'shortlist' ? 'Shortlist' : 'Select'} for Job`}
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
                  locked={jobPickerBulkIds ? bulkLockedCount > 0 : pickerLocked}
                  lockedCount={jobPickerBulkIds ? bulkLockedCount : 1}
                  onBuy={() => {
                    setJobPickerOpen(false);
                    upgrade.open({ feature: 'feature.cv_db_access' });
                  }}
                />
                {jobPickerBulkIds && selectedIds.size > jobPickerBulkIds.length && (
                  <p className="mb-3 text-xs text-[var(--text-muted)]">
                    Only the {jobPickerBulkIds.length} selected on this page are added. Shortlist
                    the others from their page.
                  </p>
                )}
                {bulkShortlistMutation.isPending && (
                  <p className="mb-3 text-xs text-[var(--text-muted)]">
                    Adding them one at a time…
                  </p>
                )}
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
                            if (jobPickerBulkIds) {
                              bulkShortlistMutation.mutate({
                                ids: jobPickerBulkIds,
                                jobId: job.id,
                              });
                            } else if (jobPickerAction === 'shortlist') {
                              shortlistMutation.mutate({
                                candidateId: jobPickerCandidateId,
                                jobId: job.id,
                              });
                            } else {
                              selectMutation.mutate({
                                candidateId: jobPickerCandidateId,
                                jobId: job.id,
                              });
                            }
                          }}
                          disabled={
                            shortlistMutation.isPending ||
                            selectMutation.isPending ||
                            bulkShortlistMutation.isPending
                          }
                          className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[var(--bg-secondary)] disabled:opacity-50"
                        >
                          <div>
                            <p className="font-medium text-[var(--text)]">{job.title}</p>
                            <p className="text-xs text-[var(--text-muted)]">{job.location}</p>
                          </div>
                        </button>
                      </Tooltip>
                    ))}
                  {(myJobsData?.data?.items || []).filter(
                    (job: { status: string; title: string }) =>
                      job.status === 'OPEN' &&
                      job.title.toLowerCase().includes(jobSearch.toLowerCase()),
                  ).length === 0 && (
                    <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                      No open jobs found.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Bulk remove: a confirm, as it acts on many at once */}
        <Modal
          isOpen={confirmBulkRemove}
          onClose={() => setConfirmBulkRemove(false)}
          title="Remove from saved"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setConfirmBulkRemove(false)}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={() => bulkRemoveMutation.mutate(Array.from(selectedIds))}
                isLoading={bulkRemoveMutation.isPending}
                disabled={selectedIds.size === 0}
              >
                Remove {selectedIds.size}
              </Button>
            </div>
          }
        >
          <p className="text-sm text-[var(--text-secondary)]">
            Remove {selectedIds.size} selected candidate{selectedIds.size === 1 ? '' : 's'} from
            your saved list? You can save them again from Find Candidates.
          </p>
        </Modal>

        {/* Comparison Features */}
        <CompareBar
          candidates={compareCandidates}
          onRemove={(id) => setCompareIds((prev) => prev.filter((cid) => cid !== id))}
          onClear={() => setCompareIds([])}
          onCompare={() => setShowCompare(true)}
        />

        <CompareModal
          isOpen={showCompare}
          onClose={() => setShowCompare(false)}
          candidates={compareCandidates}
          onRemove={(id) => {
            setCompareIds((prev) => prev.filter((cid) => cid !== id));
            if (compareCandidates.length <= 1) {
              setShowCompare(false);
            }
          }}
        />
      </div>
    </DashboardLayout>
  );
}

function SavedCandidateCard({
  candidate,
  isSelected,
  onToggleSelect,
  onRemove,
  isRemoving,
  onShortlist,
  onSelect,
  isComparing,
  onToggleCompare,
  actionedStatus,
  unlockedContact,
  onUnlocked,
}: {
  candidate: CandidateProfile;
  isSelected: boolean;
  onToggleSelect: () => void;
  onRemove: () => void;
  isRemoving: boolean;
  /** Absent: the person's role can't move applicants */
  onShortlist?: () => void;
  onSelect?: () => void;
  isComparing: boolean;
  onToggleCompare: () => void;
  actionedStatus?: 'shortlisted' | 'selected';
  /** Contact revealed via a card/bulk unlock this session. */
  unlockedContact?: UnlockResult;
  onUnlocked?: (result: UnlockResult) => void;
}) {
  const [contactOpen, setContactOpen] = useState(false);
  // The Contact menu hangs from the button's right edge, or its left where
  // only that keeps it on a phone's screen (the button can wrap to the left)
  const contactRef = useRef<HTMLDivElement>(null);
  const contactMenu = usePopoverPlacement(contactRef, contactOpen, 140, {
    align: 'right',
    width: 192,
  });
  // Prefer the freshly-unlocked contacts over the (stripped) list payload.
  const contactEmail = unlockedContact?.email || candidate.user?.email;
  const contactPhone = unlockedContact?.phone || candidate.user?.mobileNumber || candidate.phone;
  const contactWhatsapp = candidate.user?.whatsappNumber || contactPhone;
  const isContactLocked =
    candidate.contactUnlocked === false && !unlockedContact && !contactEmail && !contactPhone;
  const name = candidate.user
    ? `${candidate.user.firstName || ''} ${candidate.user.lastName || ''}`.trim()
    : 'Anonymous';

  const lastActive = candidate.user?.lastActiveAt;
  const isRecentlyActive = (() => {
    const ts = lastActive ? new Date(lastActive) : new Date(candidate.updatedAt);
    const fourteenDaysAgo = new Date();
    fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);
    return ts >= fourteenDaysAgo;
  })();

  return (
    <Card
      className={`transition-all hover:shadow-sm ${isSelected ? 'border-primary bg-primary/5' : 'hover:border-primary/20'}`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 gap-4">
          <Tooltip content={isSelected ? 'Deselect' : 'Select'} className="mt-1 shrink-0">
            <button
              type="button"
              onClick={onToggleSelect}
              aria-label={isSelected ? 'Deselect' : 'Select'}
              className="hover:text-primary cursor-pointer text-[var(--text-muted)]"
            >
              {isSelected ? (
                <CheckSquare className="text-primary h-5 w-5" />
              ) : (
                <Square className="h-5 w-5" />
              )}
            </button>
          </Tooltip>
          <div className="bg-primary-light flex h-12 w-12 shrink-0 items-center justify-center rounded-full">
            {candidate.anonymous ? (
              <EyeOff className="h-6 w-6 text-slate-500" aria-hidden="true" />
            ) : candidate.user?.avatar ? (
              <img
                src={candidate.user.avatar}
                alt={name}
                className="h-12 w-12 rounded-full object-cover"
              />
            ) : (
              <User className="text-primary h-6 w-6" />
            )}
          </div>
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-semibold text-[var(--text)]">
              <Link
                href={ROUTES.EMPLOYER.CANDIDATE_DETAIL(candidate.id)}
                className="hover:text-primary transition-colors"
              >
                {name}
              </Link>
              <PresenceIndicator userId={candidate.userId} />
              {candidate.anonymous && <AnonymousBadge />}
            </p>
            {candidate.headline && (
              <p className="line-clamp-1 text-sm text-[var(--text-secondary)]">
                {candidate.headline}
              </p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
              {candidate.currentLocation && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" /> {candidate.currentLocation}
                </span>
              )}
              <span className="flex items-center gap-1">
                <Briefcase className="h-3.5 w-3.5" />{' '}
                {fresherLine(candidate) ?? `${candidate.experienceYears} yrs exp`}
              </span>
              {candidate.currentCompany && (
                <span className="flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5" /> {candidate.currentCompany}
                </span>
              )}
              {candidate.currentRole && <span>{candidate.currentRole}</span>}
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" /> Updated {formatRelativeDate(candidate.updatedAt)}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap gap-1.5">
              {candidate.workStatus && WORK_STATUS_LABELS[candidate.workStatus] && (
                <Badge
                  variant={candidate.workStatus === 'ACTIVELY_LOOKING' ? 'success' : 'neutral'}
                  size="sm"
                >
                  {WORK_STATUS_LABELS[candidate.workStatus]}
                </Badge>
              )}
              {candidate.noticePeriod && (
                <Badge variant="info" size="sm">
                  {NOTICE_PERIOD_LABELS[candidate.noticePeriod]}
                </Badge>
              )}
              {candidate.preferredWorkMode?.map((mode) => (
                <Badge key={mode} variant="neutral" size="sm">
                  {WORK_MODE_LABELS[mode]}
                </Badge>
              ))}
              <Badge variant={isRecentlyActive ? 'success' : 'neutral'} size="sm">
                <Activity className="mr-0.5 h-3 w-3" />
                {lastActive
                  ? `Active ${formatRelativeDate(lastActive)}`
                  : isRecentlyActive
                    ? 'Active'
                    : 'Inactive'}
              </Badge>
            </div>

            {/* Special Badges */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {candidate.noticePeriod === 'IMMEDIATE' && (
                <Badge variant="success" size="sm">
                  ⚡ Immediate Joiner
                </Badge>
              )}
              {candidate.workStatus === 'ACTIVELY_LOOKING' && (
                <Badge variant="info" size="sm">
                  🔍 Actively Looking
                </Badge>
              )}
              {candidate.openToWork === 'OPEN_TO_OFFERS' && (
                <Badge variant="info" size="sm">
                  💼 Open to Offers
                </Badge>
              )}
              {candidate.willingToRelocate && (
                <Badge variant="neutral" size="sm">
                  📍 Open to Relocation
                </Badge>
              )}
            </div>

            {/* Activity timestamps */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-[var(--text-muted)]">
              {candidate.updatedAt && (
                <span className="flex items-center gap-0.5">
                  <Pencil className="h-2.5 w-2.5" /> Modified{' '}
                  {formatRelativeDate(candidate.updatedAt)}
                </span>
              )}
            </div>

            {(candidate.skills?.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {candidate.skills.slice(0, 6).map((skill) => (
                  <Tag key={skill} label={skill} size="sm" variant="primary" />
                ))}
                {candidate.skills.length > 6 && (
                  <Tag label={`+${candidate.skills.length - 6}`} size="sm" />
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          {actionedStatus && (
            <Badge variant="success" size="sm">
              {actionedStatus === 'shortlisted' ? 'Shortlisted' : 'Selected'}
            </Badge>
          )}
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {onShortlist && onSelect && !candidate.anonymous && (
              <>
                <Tooltip content="Shortlist for a job">
                  <button
                    type="button"
                    onClick={onShortlist}
                    className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      actionedStatus === 'shortlisted'
                        ? 'text-success border-[var(--success)] bg-[var(--success)]/10'
                        : 'hover:border-primary hover:text-primary hover:bg-primary-light border-[var(--border)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Star className="h-3.5 w-3.5" /> Shortlist
                  </button>
                </Tooltip>
                <Tooltip content="Select for a job">
                  <button
                    type="button"
                    onClick={onSelect}
                    className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      actionedStatus === 'selected'
                        ? 'text-success border-[var(--success)] bg-[var(--success)]/10'
                        : 'hover:border-primary hover:text-primary hover:bg-primary-light border-[var(--border)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Select
                  </button>
                </Tooltip>
              </>
            )}
            <Tooltip content={isComparing ? 'Remove from comparison' : 'Add to comparison'}>
              <button
                type="button"
                onClick={onToggleCompare}
                aria-label={isComparing ? 'Remove from comparison' : 'Add to comparison'}
                className={`rounded-lg border p-2 transition-colors ${
                  isComparing
                    ? 'border-primary bg-primary-light text-primary'
                    : 'hover:border-primary hover:text-primary hover:bg-primary-light border-[var(--border)] text-[var(--text-secondary)]'
                }`}
              >
                <GitCompareArrows className="h-4 w-4" />
              </button>
            </Tooltip>
            <div ref={contactRef} className="relative">
              <Tooltip content="Contact candidate">
                <button
                  type="button"
                  onClick={() => setContactOpen(!contactOpen)}
                  className="hover:border-primary hover:text-primary hover:bg-primary-light flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors"
                >
                  <Phone className="h-3.5 w-3.5" /> Contact <ChevronDown className="h-3 w-3" />
                </button>
              </Tooltip>
              {contactOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setContactOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    className={cn(
                      'absolute z-50 w-48 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1 shadow-lg',
                      contactMenu.align === 'right' ? 'right-0' : 'left-0',
                      contactMenu.side === 'top' ? 'bottom-full mb-1' : 'top-full mt-1',
                    )}
                    style={widthStyle(contactMenu.width)}
                  >
                    {contactEmail && (
                      <a
                        href={`mailto:${contactEmail}`}
                        onClick={() => setContactOpen(false)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                      >
                        <Mail className="h-3.5 w-3.5" /> Email
                      </a>
                    )}
                    {contactPhone && (
                      <a
                        href={`tel:${contactPhone}`}
                        onClick={() => setContactOpen(false)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                      >
                        <Phone className="h-3.5 w-3.5" /> Call
                      </a>
                    )}
                    {contactWhatsapp && (
                      <a
                        href={`https://wa.me/${(contactWhatsapp || '').replace(/\D/g, '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setContactOpen(false)}
                        className="flex items-center gap-2 rounded-md px-3 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
                      >
                        <BrandIcon name="whatsapp" className="h-3.5 w-3.5" /> WhatsApp
                      </a>
                    )}
                    {isContactLocked && (
                      <div className="space-y-1.5 p-2">
                        <p className="text-xs text-[var(--text-muted)]">
                          {candidate.anonymous
                            ? 'Anonymous: ask to connect (free; 1 CV unlock if they accept)'
                            : 'Unlock contact & resume (1 CV unlock)'}
                        </p>
                        <UnlockContactButton
                          compact
                          candidateId={candidate.userId ?? candidate.id}
                          onUnlocked={onUnlocked}
                          anonymous={candidate.anonymous ?? null}
                          connect={candidate.connect ?? null}
                        />
                      </div>
                    )}
                    {!isContactLocked && !contactEmail && !contactPhone && !contactWhatsapp && (
                      <p className="px-3 py-2 text-xs text-[var(--text-muted)]">
                        No contact info available
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={ROUTES.EMPLOYER.CANDIDATE_DETAIL(candidate.id)}>
              <Button size="sm" tooltip="View profile">
                View Profile
              </Button>
            </Link>
            {candidate.resume &&
              (isContactLocked ? (
                // Resume embeds contacts, so it's behind the same paywall.
                // When locked, open the unlock prompt (the Contact dropdown
                // reads "Unlock contact & resume") rather than linking
                // straight to the file.
                <Tooltip content="Unlock this candidate (1 CV unlock) to download their resume">
                  <button
                    type="button"
                    onClick={() => setContactOpen(true)}
                    className="hover:border-primary hover:text-primary hover:bg-primary-light flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--text-secondary)] transition-colors"
                  >
                    <Lock className="h-4 w-4" />
                    Resume
                  </button>
                </Tooltip>
              ) : (
                <Tooltip content="Download resume">
                  {/* The CV itself, with the company's footer (cv-trace.service):
                      employer cards carry `resume: true`, never the file's address */}
                  <button
                    type="button"
                    onClick={() =>
                      openDocumentInNewTab(() =>
                        candidateService.getResumeFile(candidate.id),
                      ).catch((err: unknown) =>
                        showToast.error(
                          (err as ApiError)?.message || 'The resume couldn’t be downloaded',
                        ),
                      )
                    }
                    className="hover:border-primary hover:text-primary hover:bg-primary-light flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--text-secondary)] transition-colors"
                  >
                    <FileText className="h-4 w-4" />
                    Resume
                  </button>
                </Tooltip>
              ))}
            <Tooltip content="Remove from saved">
              <button
                type="button"
                onClick={onRemove}
                disabled={isRemoving}
                aria-label="Remove from saved"
                className="hover:text-error flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--error)] hover:bg-red-50 disabled:opacity-50"
              >
                <BookmarkX className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>

          {candidate.expectedSalaryMin && (
            <p className="text-sm font-semibold text-[var(--text)]">
              {(candidate.salaryCurrency || 'INR').toUpperCase() === 'INR' ? (
                formatSalaryAsLPA(candidate.expectedSalaryMin, candidate.expectedSalaryMax)
              ) : (
                <>
                  {candidate.expectedSalaryMin.toLocaleString()}
                  {candidate.expectedSalaryMax
                    ? ` - ${candidate.expectedSalaryMax.toLocaleString()}`
                    : '+'}
                  <span className="text-xs font-normal text-[var(--text-muted)]">
                    {' '}
                    {candidate.salaryCurrency}/yr
                  </span>
                </>
              )}
            </p>
          )}

          {/* Verification Status */}
          <div className="flex items-center gap-2">
            <Tooltip
              content={candidate.user?.isEmailVerified ? 'Email verified' : 'Email not verified'}
            >
              <span
                className="flex items-center gap-0.5 text-xs"
                aria-label={
                  candidate.user?.isEmailVerified ? 'Email verified' : 'Email not verified'
                }
              >
                <Mail className="h-3 w-3 text-[var(--text-muted)]" />
                {candidate.user?.isEmailVerified ? (
                  <CheckCircle className="text-success h-3 w-3" />
                ) : (
                  <XCircle className="h-3 w-3 text-[var(--text-muted)]" />
                )}
              </span>
            </Tooltip>
            <Tooltip
              content={candidate.user?.isMobileVerified ? 'Mobile verified' : 'Mobile not verified'}
            >
              <span
                className="flex items-center gap-0.5 text-xs"
                aria-label={
                  candidate.user?.isMobileVerified ? 'Mobile verified' : 'Mobile not verified'
                }
              >
                <Phone className="h-3 w-3 text-[var(--text-muted)]" />
                {candidate.user?.isMobileVerified ? (
                  <CheckCircle className="text-success h-3 w-3" />
                ) : (
                  <XCircle className="h-3 w-3 text-[var(--text-muted)]" />
                )}
              </span>
            </Tooltip>
            <Tooltip
              content={
                candidate.user?.isWhatsappVerified ? 'WhatsApp verified' : 'WhatsApp not verified'
              }
            >
              <span
                className="flex items-center gap-0.5 text-xs"
                aria-label={
                  candidate.user?.isWhatsappVerified ? 'WhatsApp verified' : 'WhatsApp not verified'
                }
              >
                <BrandIcon name="whatsapp" className="h-3 w-3 text-[var(--text-muted)]" />
                {candidate.user?.isWhatsappVerified ? (
                  <CheckCircle className="text-success h-3 w-3" />
                ) : (
                  <XCircle className="h-3 w-3 text-[var(--text-muted)]" />
                )}
              </span>
            </Tooltip>
          </div>

          {/* Profile Completeness */}
          <Tooltip content={`Profile ${candidate.profileCompleteness}% complete`}>
            <div className="flex items-center gap-1.5">
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
                <div
                  className={`h-full rounded-full transition-all ${
                    candidate.profileCompleteness >= 80
                      ? 'bg-[var(--success)]'
                      : candidate.profileCompleteness >= 50
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--error)]'
                  }`}
                  style={{ width: `${candidate.profileCompleteness}%` }}
                />
              </div>
              <span className="text-[10px] font-medium text-[var(--text-muted)]">
                {candidate.profileCompleteness}%
              </span>
            </div>
          </Tooltip>
        </div>
      </div>
    </Card>
  );
}
