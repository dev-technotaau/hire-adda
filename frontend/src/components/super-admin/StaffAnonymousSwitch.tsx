'use client';

/**
 * A candidate's anonymous profile, set by staff in the candidate profile
 * editor (STAGE-FEATURES EP4, §9.2; PUT /super-admin/users/:id/candidate-anonymous).
 * Staff may turn it on without the plan (a candidate asked the help desk, say)
 * and off. It's for experienced candidates, so never on for a fresher: their
 * saved career stage decides (30 Nov 2026). Staff themselves always see
 * everything; this only changes what employers see. Saves at once, apart from
 * the profile's Save Changes.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff } from 'lucide-react';
import Card from '@/components/ui/Card';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import type { ApiError } from '@/types/api';
import type { AnonymousState } from '@/types/anonymous-profile';

/** Refresh it when the candidate's profile is saved: their career stage decides. */
export const staffAnonymousKey = (userId: string) =>
  ['super-admin', 'candidate-anonymous', userId] as const;

const SINCE = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function explain(state: AnonymousState): string {
  if (state.on) {
    const since = state.since ? ` (since ${SINCE.format(new Date(state.since))})` : '';
    const fresher = state.experienced
      ? ''
      : ' They’re a fresher now, so once it’s off it can’t be turned on again.';
    return `Employers who can’t see them yet see “${state.label}”${since}. You always see everything.${fresher}`;
  }
  if (!state.experienced) {
    return 'It’s for experienced candidates, and this candidate is a fresher. If that’s wrong, change their career stage below and save the profile first.';
  }
  return `Candidate Premium’s anonymous profile${state.entitled ? '' : ' (not on their plan; staff can still turn it on)'}. Employers would see “${state.label}”.`;
}

export default function StaffAnonymousSwitch({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const key = staffAnonymousKey(userId);
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => adminService.getCandidateAnonymous(userId),
  });
  const toggle = useMutation({
    mutationFn: (on: boolean) => adminService.setCandidateAnonymous(userId, on),
    onSuccess: (state) => {
      queryClient.setQueryData(key, state);
      showToast.success(
        state.on ? 'They’re anonymous to employers now' : 'Employers see their name again',
      );
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError)?.message || 'The change wasn’t saved');
      // What's shown may be out of date (their career stage changed elsewhere)
      queryClient.invalidateQueries({ queryKey: key });
    },
  });

  if (!data) return null;

  return (
    <Card padding="sm">
      <div className="flex flex-wrap items-start gap-3">
        <EyeOff className="mt-1 h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <Switch
            id="staff-anonymous-profile"
            label="Anonymous to employers"
            description={explain(data)}
            checked={data.on}
            disabled={toggle.isPending || (!data.on && !data.experienced)}
            onChange={(e) => toggle.mutate(e.target.checked)}
          />
          {data.pendingRequests > 0 && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {data.pendingRequests} request{data.pendingRequests === 1 ? '' : 's'} to connect
              waiting for their answer.
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}
