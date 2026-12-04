'use client';

/**
 * The candidate's anonymous profile (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md EP4, §9.4), in Settings →
 * Privacy. Candidate Premium turns it on; it always turns off. Employers who
 * find them in the CV database see their experience, skills, education and
 * city, never their name, photo, current company, contact details or CV, and
 * ask to connect. Companies they applied to, and those that unlocked, saved or
 * had them delivered before they turned it on, see them as before.
 *
 * For experienced candidates: a fresher doesn't see this card (30 Nov 2026).
 * One who had it on before they became a fresher does, to turn it off.
 */

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, Eye, EyeOff, Handshake } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { candidateService } from '@/services/candidate.service';
import type { ApiError } from '@/types/api';

export default function AnonymousProfileCard() {
  const queryClient = useQueryClient();
  const upgrade = useUpgradeModal();
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS,
    queryFn: () => candidateService.getAnonymous(),
    staleTime: 60_000,
  });

  const toggle = useMutation({
    mutationFn: (on: boolean) => candidateService.setAnonymous(on),
    onSuccess: (state) => {
      queryClient.setQueryData(QUERY_KEYS.CANDIDATES.ANONYMOUS, state);
      // Their menu's link to the requests can come or go with it
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.MENU });
      queryClient.invalidateQueries({ queryKey: ['candidate', 'employer-view'] });
      showToast.success(
        state.on
          ? 'You’re anonymous to employers who find you in the CV database'
          : 'Employers see your name and profile again',
      );
    },
    onError: (err) => {
      const e = err as unknown as ApiError;
      if (e?.code === 'PLAN_REQUIRED') {
        upgrade.open({ feature: 'feature.candidate_anonymous_profile' });
        return;
      }
      showToast.error(e?.message || 'Couldn’t change your anonymous profile');
      // What's shown may be out of date (their career stage changed elsewhere)
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.ANONYMOUS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.MENU });
    },
  });

  // Not open to them (a fresher, or the site has it off) and not on: nothing
  // to show (the server's rule, anonymous-profile.service.ts)
  if (isLoading || !data || !data.showSwitch) return null;

  const locked = !data.entitled && !data.on;

  return (
    <Card variant="bordered">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100">
          <EyeOff className="h-5 w-5 text-slate-700" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-[var(--text)]">
            Anonymous profile
            {!data.entitled && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                <Crown className="h-3 w-3" aria-hidden="true" /> Premium
              </span>
            )}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Look for a job quietly. Employers who find you in the CV database see your experience,
            skills, education and city, not your name, photo, current company, contact details or
            resume. They ask to connect, and you decide.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        <div className="rounded-lg border border-[var(--border)] p-4">
          <Switch
            id="anonymous-profile"
            label="Be anonymous to employers"
            description={
              data.on
                ? `Employers who can’t see you yet see you as “${data.label}”.`
                : `They would see you as “${data.label}”.`
            }
            checked={data.on}
            disabled={toggle.isPending || locked || (!data.on && !data.available)}
            onChange={(e) => toggle.mutate(e.target.checked)}
          />
        </div>

        <ul className="space-y-1 text-xs text-[var(--text-muted)]">
          <li>
            • Companies you apply to see you as usual: applying shares your profile with them.
          </li>
          <li>
            • Companies that unlocked, saved or were sent your profile before you turned this on
            still see you.
          </li>
          <li>• Hire Adda’s own team always sees your full profile, to help you.</li>
          <li>• Turning it off shows your profile to employers again at once.</li>
        </ul>

        {locked && (
          <Button
            size="sm"
            onClick={() => upgrade.open({ feature: 'feature.candidate_anonymous_profile' })}
          >
            <Crown className="mr-1.5 h-4 w-4" aria-hidden="true" /> Get Candidate Premium
          </Button>
        )}
        {data.on && !data.experienced ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Your profile says you’re a student or fresher, and the anonymous profile is for
            experienced candidates. Yours stays on, but if you turn it off, you can’t turn it on
            again unless your career stage changes.
          </p>
        ) : (
          data.on &&
          !data.entitled && (
            <p className="text-xs text-[var(--text-secondary)]">
              Your plan has ended. Your profile stays anonymous; if you turn it off, you’ll need
              Candidate Premium to turn it on again.
            </p>
          )
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <Link href={ROUTES.CANDIDATE.CONNECT_REQUESTS}>
            <Button size="sm" variant="outline">
              <Handshake className="mr-1.5 h-4 w-4" aria-hidden="true" /> Requests to connect
              {data.pendingRequests > 0 && (
                <span className="bg-primary ml-1.5 rounded-full px-1.5 text-xs font-semibold text-white">
                  {data.pendingRequests}
                </span>
              )}
            </Button>
          </Link>
          <Link href={ROUTES.CANDIDATE.PROFILE_PREVIEW}>
            <Button size="sm" variant="ghost">
              <Eye className="mr-1.5 h-4 w-4" aria-hidden="true" /> See how employers see you
            </Button>
          </Link>
        </div>
      </div>
      {upgrade.modal}
    </Card>
  );
}
