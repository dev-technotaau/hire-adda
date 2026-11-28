'use client';

/**
 * Candidate Premium's stage alerts (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md H1–H3 and §9.1): switches for
 * an alert when a walk-in drive opens near them, when a job takes their
 * notice period, and when a new job is open to their degree and batch. Each
 * is one of their job alerts (it shows on the Job Alerts page too); what its
 * profile needs is said when it's missing. Without the plan, the card says
 * what the plan adds.
 */

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, Crown } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { candidateService } from '@/services/candidate.service';
import type { StageAlertKind } from '@/types/stage-insights';
import { profileLinkFor } from './ProfileStrength';

const HINT: Record<StageAlertKind, string> = {
  WALK_IN: 'When a walk-in drive opens within 30 km of you',
  NOTICE: 'When a job in your role takes your notice period',
  ELIGIBLE: 'When a new job is open to your degree, field or batch',
};

const NEEDS_SECTION: Record<StageAlertKind, 'personal' | 'experience' | 'education'> = {
  WALK_IN: 'personal',
  NOTICE: 'experience',
  ELIGIBLE: 'education',
};

export default function StageAlertsCard({ onUpgrade }: { onUpgrade: () => void }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.STAGE_ALERTS,
    queryFn: () => candidateService.getStageAlerts(),
    staleTime: 60_000,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (on: StageAlertKind[]) => candidateService.setStageAlerts(on),
    onSuccess: (state) => {
      qc.setQueryData(QUERY_KEYS.CANDIDATES.STAGE_ALERTS, state);
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.JOB_ALERTS });
      showToast.success('Stage alerts saved');
    },
    onError: () => showToast.error('Could not save. Try again.'),
  });
  // Switched off for the site (Career Stage → Settings): nothing to show
  if (!data || data.enabled === false) return null;
  const on = data.kinds.filter((k) => k.on).map((k) => k.kind);
  const toggle = (kind: StageAlertKind, next: boolean) =>
    save.mutate(next ? [...new Set([...on, kind])] : on.filter((k) => k !== kind));

  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50">
          <BellRing className="h-4 w-4 text-amber-700" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 font-semibold text-[var(--text)]">
            Stage alerts
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              <Crown className="h-3 w-3" aria-hidden="true" /> Premium
            </span>
          </h3>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Hear about the jobs your stage depends on, within the hour. Your quiet hours still
            apply.
          </p>
        </div>
      </div>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {data.kinds.map((k) => (
          <li key={k.kind} className="flex items-center justify-between gap-3 py-2.5">
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--text)]">{k.name}</p>
              <p className="text-xs text-[var(--text-muted)]">
                {k.needs ? (
                  <Link
                    href={profileLinkFor({ section: NEEDS_SECTION[k.kind] })}
                    className="text-primary font-medium hover:underline"
                  >
                    {k.needs}
                  </Link>
                ) : (
                  HINT[k.kind]
                )}
              </p>
            </div>
            {data.entitled ? (
              <Switch
                checked={k.on}
                disabled={save.isPending || (Boolean(k.needs) && !k.on)}
                onChange={(e) => toggle(k.kind, e.target.checked)}
                aria-label={k.name}
              />
            ) : null}
          </li>
        ))}
      </ul>
      {!data.entitled ? (
        <div className="mt-3">
          <Button size="sm" onClick={onUpgrade}>
            Get stage alerts with Premium
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          They’re also on your{' '}
          <Link href={ROUTES.CANDIDATE.JOB_ALERTS} className="text-primary hover:underline">
            Job Alerts
          </Link>
          , where you can change how often they come.
        </p>
      )}
    </Card>
  );
}
