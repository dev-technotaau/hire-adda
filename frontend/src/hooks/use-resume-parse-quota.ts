'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';
import { candidateService } from '@/services/candidate.service';
import { QUERY_KEYS } from '@/constants/config';
import type { ApiResponse } from '@/types/api';
import type { ResumeParseQuota } from '@/types/resume-parse';

/**
 * The candidate's AI resume-parse allowance for this month (1 free, 5 on
 * Candidate Premium). The parse endpoint enforces it; the UI uses this to show
 * the counter and to switch the parse buttons off once it's used up. Pass
 * `enabled: false` for non-candidates: the endpoint is candidate-only.
 */
export function useResumeParseQuota(enabled = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA,
    queryFn: () => candidateService.getResumeParseQuota(),
    enabled,
    staleTime: 30_000,
  });
  return { ...query, quota: query.data?.data };
}

/**
 * After a parse starts: put the allowance the response returned into the cache
 * so every counter updates at once, then refetch to confirm.
 */
export function updateResumeParseQuota(
  queryClient: QueryClient,
  quota: ResumeParseQuota | undefined,
): void {
  if (quota) {
    queryClient.setQueryData<ApiResponse<ResumeParseQuota>>(
      QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA,
      (prev) => ({ status: 'success', message: prev?.message ?? '', data: quota }),
    );
  }
  void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.RESUME_PARSE_QUOTA });
}

export default useResumeParseQuota;
