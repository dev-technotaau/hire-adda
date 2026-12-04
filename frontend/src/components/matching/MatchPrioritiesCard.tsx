'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, ListOrdered } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { useEntitlements } from '@/hooks/use-entitlements';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';
import type { ApiError } from '@/types/api';
import type { MatchPrioritiesData, MatchPriority } from '@/types/match';
import Link from 'next/link';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { ROUTES } from '@/constants/routes';

/**
 * "What matters most to you" (Candidate Premium, 20 Nov 2026; backend
 * matching/priorities.ts): up to three, most important first. Their
 * recommendations and their search's best-match order lean toward jobs that
 * do well on them; the match score stays the same. Without Premium the
 * choices show, and picking one offers the plan.
 */
export default function MatchPrioritiesCard() {
  const queryClient = useQueryClient();
  const upgrade = useUpgradeModal();
  const { hasFeature } = useEntitlements();
  // The benefits they marked (D12): one more priority in a Premium list
  const preferredBenefits = usePreferredBenefits();
  const premium = hasFeature(FEATURE_KEYS.CANDIDATE_SMART_RANKING);
  const { data } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.PRIORITIES,
    queryFn: () => recommendationService.getPriorities(),
    staleTime: 5 * 60 * 1000,
  });
  // Their picks while editing; null shows what's saved
  const [picked, setPicked] = useState<MatchPriority[] | null>(null);
  const saved = data?.priorities ?? [];
  const current = picked ?? saved;
  const max = data?.max ?? 3;
  const dirty = picked !== null && picked.join() !== saved.join();

  const save = useMutation({
    mutationFn: (list: MatchPriority[]) => recommendationService.setPriorities(list),
    onSuccess: (list) => {
      queryClient.setQueryData<MatchPrioritiesData | null>(
        QUERY_KEYS.RECOMMENDATIONS.PRIORITIES,
        (old) => (old ? { ...old, priorities: list } : old),
      );
      setPicked(null);
      queryClient.invalidateQueries({ queryKey: ['recommendations', 'feed'] });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RECOMMENDATIONS.JOBS });
      showToast.success('Saved. Your jobs now lean toward what matters most to you.');
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || 'Couldn’t save your priorities');
    },
  });

  const toggle = (key: MatchPriority) => {
    if (!premium) {
      upgrade.open({ feature: FEATURE_KEYS.CANDIDATE_SMART_RANKING });
      return;
    }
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
          <h2 className="text-base font-semibold text-[var(--text)]">What matters most to you</h2>
        </div>
        {!premium && (
          <span className="bg-primary/10 text-primary inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap">
            <Crown className="h-3 w-3" aria-hidden /> Premium
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Pick up to {max}, most important first. Your recommendations and search lean toward jobs
        that do well on them; your match scores stay the same.
      </p>
      {/* The benefits they marked count as one more priority (28 Nov 2026, D12) */}
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        {preferredBenefits.length > 0
          ? `The ${preferredBenefits.length} benefit${preferredBenefits.length === 1 ? '' : 's'} you marked count too: jobs offering them come a little higher.`
          : 'Mark the benefits that matter to you in your profile’s Preferences, and jobs offering them come a little higher too.'}{' '}
        <Link
          href={`${ROUTES.CANDIDATE.PROFILE}?section=preferences`}
          className="text-primary hover:underline"
        >
          {preferredBenefits.length > 0 ? 'Change them' : 'Mark them'}
        </Link>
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
                  onClick={() => toggle(option.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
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
