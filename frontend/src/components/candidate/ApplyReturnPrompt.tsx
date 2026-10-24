'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { useAuthStore } from '@/store/auth.store';
import { QUERY_KEYS } from '@/constants/config';
import { externalJobsService } from '@/services/external-jobs.service';
import { EXTERNAL_APPLICATIONS_KEY } from './ExternalApplicationsList';

/**
 * "Did you apply?" (external-jobs-free-routes-scope.md §3.9, task 2.8). A
 * candidate who opened a job on the employer's site is asked, on coming
 * back, whether they applied; the answer files it under "Applied
 * elsewhere". "Later" hides the question for this browser session.
 */

const DISMISSED_KEY = 'ha_apply_prompt_later';

function readDismissed(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    return new Set(JSON.parse(window.sessionStorage.getItem(DISMISSED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

function saveDismissed(ids: Set<string>) {
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids].slice(-50)));
  } catch {
    // Storage may be unavailable (private mode); the prompt just comes back.
  }
}

export default function ApplyReturnPrompt() {
  const isCandidate = useAuthStore((s) => s.user?.role === 'CANDIDATE');
  const queryClient = useQueryClient();
  const [dismissed, setDismissed] = useState<Set<string>>(readDismissed);

  // Refetched when the window regains focus: the candidate coming back from
  // the employer's site is the moment to ask.
  const pending = useQuery({
    queryKey: [...EXTERNAL_APPLICATIONS_KEY, 'pending'],
    queryFn: () => externalJobsService.pendingPrompts(),
    enabled: isCandidate,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });

  const answer = useMutation({
    mutationFn: ({ jobId, status }: { jobId: string; status: 'APPLIED' | 'NOT_APPLIED' }) =>
      externalJobsService.markApplication(jobId, status),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: EXTERNAL_APPLICATIONS_KEY });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.JOBS.APPLIED });
      if (vars.status === 'APPLIED') {
        showToast.success('Saved', 'Find it under My Applications → Applied elsewhere.');
      }
    },
    onError: () => showToast.error('Couldn’t save your answer'),
  });

  const prompt = isCandidate ? pending.data?.find((p) => !dismissed.has(p.id)) : undefined;
  if (!prompt) return null;

  const later = () => {
    const next = new Set(dismissed).add(prompt.id);
    setDismissed(next);
    saveDismissed(next);
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Did you apply?"
      className="fixed inset-x-4 bottom-24 z-50 rounded-xl border border-[var(--border)] bg-white p-4 shadow-lg sm:inset-x-auto sm:right-20 sm:bottom-6 sm:w-96"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--text)]">Did you apply?</p>
          <p className="mt-0.5 truncate text-sm text-[var(--text-secondary)]">
            {prompt.jobPost.title}
            {prompt.jobPost.company?.companyName ? ` at ${prompt.jobPost.company.companyName}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={later}
          aria-label="Ask me later"
          className="cursor-pointer rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 flex gap-2">
        <Button
          size="sm"
          isLoading={answer.isPending && answer.variables?.status === 'APPLIED'}
          disabled={answer.isPending}
          onClick={() => answer.mutate({ jobId: prompt.jobPostId, status: 'APPLIED' })}
        >
          Yes, I applied
        </Button>
        <Button
          size="sm"
          variant="outline"
          isLoading={answer.isPending && answer.variables?.status === 'NOT_APPLIED'}
          disabled={answer.isPending}
          onClick={() => answer.mutate({ jobId: prompt.jobPostId, status: 'NOT_APPLIED' })}
        >
          No
        </Button>
        <Button size="sm" variant="ghost" onClick={later}>
          Later
        </Button>
      </div>
    </div>
  );
}
