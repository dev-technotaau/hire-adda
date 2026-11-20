'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, ListOrdered } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';
import type { ApiError } from '@/types/api';
import type { HiringPrioritiesData, HiringPriority } from '@/types/match';

/**
 * "What matters most for this job" (the employer job plans, 20 Nov 2026;
 * backend matching/hiring-priorities.ts): up to three, most important
 * first. The job's applicants by best match, its matched candidates and the
 * CV search ranked for it lean toward people who do well on them; match
 * scores stay the same. Without the plan the choices show, and picking one
 * offers it.
 */
export default function HiringPrioritiesCard({
  jobId,
  canEdit = true,
}: {
  jobId: string;
  /** A team member who can't edit jobs sees them only */
  canEdit?: boolean;
}) {
  const queryClient = useQueryClient();
  const upgrade = useUpgradeModal();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_PRIORITIES(jobId),
    queryFn: () => recommendationService.getHiringPriorities(jobId),
    staleTime: 5 * 60 * 1000,
  });
  const [picked, setPicked] = useState<HiringPriority[] | null>(null);
  const saved = data?.priorities ?? [];
  const current = picked ?? saved;
  const max = data?.max ?? 3;
  const active = data?.active ?? false;
  const dirty = picked !== null && picked.join() !== saved.join();

  // A save is audited as a job update (JOB_UPDATE) on the backend
  const save = useMutation({
    mutationFn: (list: HiringPriority[]) => recommendationService.setHiringPriorities(jobId, list),
    onSuccess: (list) => {
      queryClient.setQueryData<HiringPrioritiesData | null>(
        QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_PRIORITIES(jobId),
        (old) => (old ? { ...old, priorities: list } : old),
      );
      setPicked(null);
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RECOMMENDATIONS.CANDIDATES(jobId) });
      queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.RECOMMENDATIONS.EMPLOYER_CLOSE_FITS(jobId),
      });
      queryClient.invalidateQueries({ queryKey: ['jobs', 'applications', jobId] });
      showToast.success('Saved. This job’s applicants and matches now lean your way.');
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || 'Couldn’t save the priorities');
    },
  });

  const toggle = (key: HiringPriority) => {
    if (!active) {
      upgrade.open({ feature: FEATURE_KEYS.HIRING_PRIORITIES });
      return;
    }
    if (!canEdit) return;
    const list = [...current];
    const at = list.indexOf(key);
    if (at >= 0) list.splice(at, 1);
    else if (list.length < max) list.push(key);
    else {
      showToast.info(`Pick up to ${max}. Remove one to choose another.`);
      return;
    }
    setPicked(list);
  };

  if (!data) return null;

  return (
    <Card>
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListOrdered className="text-primary h-5 w-5" aria-hidden />
          <h2 className="text-base font-semibold text-[var(--text)]">
            What matters most for this job
          </h2>
        </div>
        {!active && (
          <span className="bg-primary/10 text-primary inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap">
            <Crown className="h-3 w-3" aria-hidden /> Standard
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Pick up to {max}, most important first. Applicants by best match, matched candidates, close
        fits and your CV search for this job lean toward people who do well on them; match scores
        stay the same.
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {data.options.map((option) => {
          const order = current.indexOf(option.key);
          const on = order >= 0;
          return (
            <li key={option.key}>
              <Tooltip content={option.hint}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={active && !canEdit}
                  onClick={() => toggle(option.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors disabled:cursor-default',
                    on
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'hover:border-primary/40 border-[var(--border)] text-[var(--text-secondary)]',
                  )}
                >
                  {on && (
                    <span className="bg-primary flex h-4 w-4 items-center justify-center rounded-full text-[10px] text-white">
                      {order + 1}
                    </span>
                  )}
                  {option.label}
                </button>
              </Tooltip>
            </li>
          );
        })}
      </ul>
      {dirty && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => save.mutate(current)} isLoading={save.isPending}>
            Save priorities
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>
            Cancel
          </Button>
        </div>
      )}
      {upgrade.modal}
    </Card>
  );
}
