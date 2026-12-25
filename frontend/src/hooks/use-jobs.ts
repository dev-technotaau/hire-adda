'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { showToast } from '@/components/ui/Toast';
import { jobService } from '@/services/job.service';
import { QUERY_KEYS } from '@/constants/config';
import { useAuthStore } from '@/store/auth.store';
import type { ApiError } from '@/types/api';
import type { JobSearchFilters } from '@/types/job';
import { analytics } from '@/lib/analytics/track';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';

export function useJobSearch(filters: JobSearchFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.JOBS.SEARCH(filters as unknown as Record<string, unknown>),
    queryFn: () => jobService.searchJobs(filters),
    enabled: true,
  });
}

export function useJob(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.JOBS.DETAIL(id),
    queryFn: () => jobService.getJob(id),
    enabled: !!id,
    // A job that doesn't exist (404) or has closed (410) won't on a retry.
    retry: (failures, error) =>
      ![404, 410].includes((error as { statusCode?: number })?.statusCode ?? 0) && failures < 1,
  });
}

export function useAppliedJobs(page?: number, limit?: number, status?: string) {
  return useQuery({
    queryKey: [...QUERY_KEYS.JOBS.APPLIED, page, limit, status],
    queryFn: () => jobService.getAppliedJobs(page, limit, status),
  });
}

type AppliedIds = { applied: string[]; appliedElsewhere: string[] };
const APPLIED_IDS_KEY = [...QUERY_KEYS.JOBS.APPLIED, 'ids'];

/**
 * The candidate's "Applied" badges: every job applied to here, and every
 * external job they said they applied to on the employer's site. Under the
 * APPLIED key, so an apply refreshes it; `markApplied` shows it at once.
 */
export function useAppliedJobIds() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: APPLIED_IDS_KEY,
    queryFn: () => jobService.getAppliedJobIds(),
  });
  const applied = useMemo(() => new Set(query.data?.applied ?? []), [query.data]);
  const appliedElsewhere = useMemo(() => new Set(query.data?.appliedElsewhere ?? []), [query.data]);
  const markApplied = useCallback(
    (jobId: string) =>
      queryClient.setQueryData<AppliedIds>(APPLIED_IDS_KEY, (prev) => ({
        applied: [jobId, ...(prev?.applied ?? [])],
        appliedElsewhere: prev?.appliedElsewhere ?? [],
      })),
    [queryClient],
  );
  return { applied, appliedElsewhere, markApplied, isLoading: query.isLoading };
}

export function useSavedJobs(page?: number, limit?: number) {
  return useQuery({
    queryKey: [...QUERY_KEYS.JOBS.SAVED, page, limit],
    queryFn: () => jobService.getSavedJobs(page, limit),
  });
}

export function useMyJobs(page?: number, limit?: number, status?: string) {
  return useQuery({
    queryKey: [...QUERY_KEYS.JOBS.MY_JOBS, page, limit, status],
    queryFn: () => jobService.getMyJobs(page, limit, status),
  });
}

export function useJobApplications(jobId: string, page?: number, limit?: number, status?: string) {
  return useQuery({
    queryKey: [...QUERY_KEYS.JOBS.APPLICATIONS(jobId), page, limit, status],
    queryFn: () => jobService.getJobApplications(jobId, page, limit, status),
    enabled: !!jobId,
  });
}

export function useApplication(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.JOBS.APPLICATION_DETAIL(id),
    queryFn: () => jobService.getApplication(id),
    enabled: !!id,
  });
}

export function useApplyJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      jobId,
      coverLetter,
      screeningAnswers,
    }: {
      jobId: string;
      coverLetter?: string;
      screeningAnswers?: { questionId: string; answer: string }[];
    }) => jobService.applyToJob(jobId, { coverLetter, screeningAnswers }),
    onSuccess: (res, { jobId, coverLetter, screeningAnswers }) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.APPLIED });
      // Conversion: an application (the API records it too, same key, so
      // the ad platforms count it once). Every apply button uses this hook.
      const applicationId = res?.data?.id;
      formSucceeded('job_apply');
      analytics.track(
        {
          name: 'application_submitted',
          props: {
            jobId,
            coverLetter: Boolean(coverLetter),
            screening: screeningAnswers?.length ?? 0,
          },
        },
        applicationId ? { dedupeKey: `application_submitted:${applicationId}` } : {},
      );
    },
    onError: (err) => {
      formFailed('job_apply', errorCodeOf(err));
    },
  });
}

const SAVED_IDS_KEY = [...QUERY_KEYS.JOBS.SAVED, 'ids'];
const signedOut = (err: unknown) => (err as ApiError | null)?.statusCode === 401;

/**
 * Saving jobs, on every page that offers it (22 Dec 2026): the candidate's
 * saved jobs, for the filled bookmark, and `setSaved`, which saves a job or
 * takes it off the list, shows it at once and says what happened. Nothing is
 * read for a visitor who isn't a signed-in candidate. The saved ids are read
 * whole: the pages kept the first 100 of the saved list before, and the job
 * page said "Job saved!" when it had removed one.
 */
export function useSaveJob() {
  const queryClient = useQueryClient();
  const isCandidate = useAuthStore((s) => s.isAuthenticated && s.user?.role === 'CANDIDATE');
  const { data } = useQuery({
    queryKey: SAVED_IDS_KEY,
    queryFn: () => jobService.getSavedJobIds(),
    enabled: isCandidate,
    staleTime: 60_000,
  });
  const saved = useMemo(() => new Set(data ?? []), [data]);
  const isSaved = useCallback((jobId: string) => saved.has(jobId), [saved]);

  const mutation = useMutation({
    mutationFn: ({ jobId, save }: { jobId: string; save: boolean }) =>
      jobService.setJobSaved(jobId, save),
    onMutate: async ({ jobId, save }) => {
      await queryClient.cancelQueries({ queryKey: SAVED_IDS_KEY });
      const before = queryClient.getQueryData<string[]>(SAVED_IDS_KEY);
      queryClient.setQueryData<string[]>(SAVED_IDS_KEY, (ids = []) =>
        save ? [jobId, ...ids.filter((id) => id !== jobId)] : ids.filter((id) => id !== jobId),
      );
      return { before };
    },
    onSuccess: (_res, { save }) => {
      showToast.success(save ? 'Job saved' : 'Removed from your saved jobs');
    },
    onError: (err, { jobId, save }, context) => {
      // As it was. If nothing had been read yet, the job is taken out again
      queryClient.setQueryData<string[]>(
        SAVED_IDS_KEY,
        (ids) => context?.before ?? (save ? ids?.filter((id) => id !== jobId) : ids),
      );
      // The session has ended: they are asked to sign in instead
      if (signedOut(err)) return;
      showToast.error(
        (err as unknown as ApiError)?.message ||
          (save ? 'The job couldn’t be saved' : 'The job couldn’t be removed from your saved jobs'),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.SAVED }),
  });

  const { mutateAsync } = mutation;
  /** Whether it was saved; 'signed-out' when the session had ended (the rest is said above) */
  const setSaved = useCallback(
    (jobId: string, save: boolean): Promise<'done' | 'signed-out' | 'failed'> =>
      mutateAsync({ jobId, save }).then(
        () => 'done' as const,
        (err: unknown) => (signedOut(err) ? 'signed-out' : 'failed'),
      ),
    [mutateAsync],
  );
  return {
    saved,
    isSaved,
    setSaved,
    /** The job being saved or removed right now */
    savingId: mutation.isPending ? mutation.variables.jobId : null,
  };
}

export function useWithdrawApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (applicationId: string) => jobService.withdrawApplication(applicationId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.APPLIED });
    },
  });
}

export function useUpdateApplicationStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      applicationId,
      status,
      rejectionReason,
    }: {
      applicationId: string;
      status: string;
      rejectionReason?: string;
    }) => jobService.updateApplicationStatus(applicationId, { status, rejectionReason }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.LIST });
    },
  });
}
