'use client';

/**
 * Apply and Save on the public job pages and cards (22 Dec 2026): one answer
 * for the job page, the listing's cards and the home page's.
 *
 *  - Signed out: sign in or sign up first, then the candidate's own job page,
 *    which finishes it (`?action=apply|save`): the apply form opens, or the
 *    job is saved. They came back to the public page before, where nothing
 *    did.
 *  - A signed-in candidate: Apply opens that page's apply form; Save saves
 *    right here (on the cards it did nothing).
 *  - Signed in with another kind of account: told that it's for candidates.
 */

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { showToast } from '@/components/ui/Toast';
import { ROUTES } from '@/constants/routes';
import { useAuthGate } from '@/hooks/use-auth-gate';
import { useSaveJob } from '@/hooks/use-jobs';
import { continueAddress } from '@/lib/auth-intent';
import { candidateApplyHref } from '@/lib/job-apply';
import { withRedirect } from '@/lib/safe-redirect';
import { useAuthStore } from '@/store/auth.store';

const FOR_CANDIDATES = {
  apply: 'Applying is for candidate accounts. Sign in with one to apply to this job.',
  save: 'Saving jobs is for candidate accounts. Sign in with one to save this job.',
} as const;

export function usePublicJobActions() {
  const router = useRouter();
  const { gatedAction, isAuthenticated } = useAuthGate();
  const role = useAuthStore((s) => s.user?.role);
  const { isSaved, setSaved, savingId } = useSaveJob();

  /** Whether to go on as a candidate; otherwise they've been sent to sign in, or told why not. */
  const asCandidate = useCallback(
    (intent: 'apply' | 'save', jobId: string): boolean => {
      if (gatedAction(intent, { redirectTo: ROUTES.CANDIDATE.JOB_DETAIL(jobId) })) return false;
      if (role && role !== 'CANDIDATE') {
        showToast.info(FOR_CANDIDATES[intent]);
        return false;
      }
      return true;
    },
    [gatedAction, role],
  );

  const apply = useCallback(
    (jobId: string) => {
      if (asCandidate('apply', jobId)) window.location.href = candidateApplyHref(jobId);
    },
    [asCandidate],
  );
  const toggleSave = useCallback(
    (jobId: string) => {
      if (!asCandidate('save', jobId)) return;
      const save = !isSaved(jobId);
      void setSaved(jobId, save).then((outcome) => {
        if (outcome !== 'signed-out') return;
        // A page left open until the session ended still looked signed in:
        // they sign in now, and the job is saved after that
        const back = ROUTES.CANDIDATE.JOB_DETAIL(jobId);
        router.push(
          withRedirect(ROUTES.AUTH.LOGIN_CANDIDATE, save ? continueAddress(back, 'save') : back),
        );
      });
    },
    [asCandidate, isSaved, setSaved, router],
  );

  return {
    isAuthenticated,
    asCandidate,
    apply,
    toggleSave,
    setSaved,
    isSaved,
    /** This job is being saved or unsaved right now */
    isSaving: (jobId: string) => savingId === jobId,
  };
}
