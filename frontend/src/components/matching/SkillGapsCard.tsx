'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { GraduationCap } from 'lucide-react';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import PremiumTeaser from '@/components/matching/PremiumTeaser';
import { useEntitlements } from '@/hooks/use-entitlements';
import { recommendationService } from '@/services/recommendation.service';
import { QUERY_KEYS } from '@/constants/config';
import { FEATURE_KEYS } from '@/types/entitlement';
import { profileHref } from '@/lib/match-links';

/**
 * Skill gaps for the target role (Candidate Premium, 20 Nov 2026): across the
 * open jobs for the role they want, the skills asked most that they don't
 * list, how often each is asked, and how many of those jobs it would make a
 * good match; the asked skills they already have. Anyone else sees what it is.
 */
export default function SkillGapsCard() {
  const { hasFeature } = useEntitlements();
  const premium = hasFeature(FEATURE_KEYS.CANDIDATE_SKILL_GAPS);
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.RECOMMENDATIONS.SKILL_GAPS,
    queryFn: () => recommendationService.getSkillGaps(),
    enabled: premium,
    staleTime: 10 * 60 * 1000,
  });

  if (!premium) {
    return (
      <PremiumTeaser
        feature={FEATURE_KEYS.CANDIDATE_SKILL_GAPS}
        title="Skill gaps for your target role"
        text="The skills your target role’s jobs ask for most that you don’t list, and how many jobs each would make a good match."
      />
    );
  }
  if (isLoading) {
    return (
      <Card>
        <Skeleton variant="rect" height={120} />
      </Card>
    );
  }
  const report = data?.data;
  if (!report || !report.jobs) return null;

  return (
    <Card>
      <div className="flex items-center gap-2">
        <GraduationCap className="text-primary h-5 w-5" aria-hidden />
        <h2 className="text-base font-semibold text-[var(--text)]">
          Skill gaps{report.role ? ` for ${report.role}` : ''}
        </h2>
      </div>
      <p className="mt-1 text-xs text-[var(--text-muted)]">
        Read from {report.jobs} open job{report.jobs === 1 ? '' : 's'}{' '}
        {report.role ? 'for this role' : 'that fit you'}.
      </p>
      {report.skills.length > 0 ? (
        <ul className="mt-3 space-y-2.5">
          {report.skills.map((skill) => (
            <li key={skill.name} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--text)]">{skill.name}</span>
                <span className="text-xs text-[var(--text-muted)]">asked in {skill.share}%</span>
              </div>
              <span
                className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
                role="meter"
                aria-label={`${skill.name}: asked in ${skill.share}% of these jobs`}
                aria-valuenow={skill.share}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span
                  className="bg-primary block h-full rounded-full"
                  style={{ width: `${Math.max(4, skill.share)}%` }}
                />
              </span>
              {skill.opens > 0 && (
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Would make {skill.opens} more job{skill.opens === 1 ? '' : 's'} a good match
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-[var(--text-secondary)]">
          You list the skills these jobs ask for most.
        </p>
      )}
      {report.strengths.length > 0 && (
        <p className="mt-3 text-xs text-[var(--text-muted)]">
          You already have:{' '}
          <span className="text-[var(--text-secondary)]">{report.strengths.join(', ')}</span>
        </p>
      )}
      {report.skills.length > 0 && (
        <Link
          href={profileHref('skills')}
          className="text-primary mt-3 inline-block text-xs font-medium hover:underline"
        >
          Add the ones you know to your skills
        </Link>
      )}
    </Card>
  );
}
