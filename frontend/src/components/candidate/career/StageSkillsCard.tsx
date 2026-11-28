'use client';

/**
 * "What jobs at your stage ask for" on the candidate's dashboard (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md F2 and E3). The skills open
 * jobs ask for, in the candidate's role: entry-level jobs for a fresher, jobs
 * at their level for the experienced, with which of them they list. Read from
 * live jobs (kept a day), never from opinion; replaces a card built from the
 * jobs a candidate had applied to, which was empty for nearly everyone.
 */

import Link from 'next/link';
import { Check, ListChecks, Plus } from 'lucide-react';
import Card from '@/components/ui/Card';
import { STAGE_BAND_LABEL, type StageInsights } from '@/types/stage-insights';
import { profileLinkFor } from './ProfileStrength';

export default function StageSkillsCard({ insights }: { insights: StageInsights }) {
  const s = insights.skills;
  if (!s || s.jobs === 0 || s.top.length === 0) return null;
  const level =
    s.scope === 'ENTRY' ? 'entry-level' : s.band ? STAGE_BAND_LABEL[s.band.label] : 'similar';
  const role = s.roleMatched && insights.role ? ` ${insights.role}` : '';
  const scope =
    `In ${s.jobs.toLocaleString('en-IN')} open ${level}${role} job${s.jobs === 1 ? '' : 's'}` +
    (s.roleMatched ? '' : ' across all roles');
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="bg-primary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
          <ListChecks className="text-primary h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold text-[var(--text)]">
            {s.scope === 'ENTRY'
              ? 'What entry-level jobs ask for'
              : 'What jobs at your level ask for'}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {scope}. You list {s.haveOfTop5} of the top 5.
          </p>
        </div>
      </div>

      <ul className="mt-4 space-y-2.5">
        {s.top.map((skill) => (
          <li key={skill.name} className="flex items-center gap-3">
            <span className="w-36 shrink-0 truncate text-sm text-[var(--text)] sm:w-44">
              {skill.name}
            </span>
            <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--bg-secondary)]">
              <div
                className={
                  skill.have
                    ? 'h-full rounded-full bg-emerald-500'
                    : 'bg-primary/60 h-full rounded-full'
                }
                style={{ width: `${Math.max(4, Math.min(100, skill.share))}%` }}
              />
            </div>
            <span className="w-10 shrink-0 text-right text-xs text-[var(--text-muted)] tabular-nums">
              {skill.share}%
            </span>
            <span className="flex w-20 shrink-0 justify-end">
              {skill.have ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" /> You list it
                </span>
              ) : (
                <Link
                  href={profileLinkFor({ section: 'skills' })}
                  className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add it
                </Link>
              )}
            </span>
          </li>
        ))}
      </ul>

      <p className="mt-4 text-xs text-[var(--text-muted)]">
        The share of those jobs that list each skill. Add a skill only if you have it: employers ask
        about every one.
        {!insights.role && (
          <>
            {' '}
            <Link
              href={profileLinkFor({ section: 'preferences' })}
              className="text-primary font-medium hover:underline"
            >
              Add the role you want
            </Link>{' '}
            to see what it asks for.
          </>
        )}
      </p>
    </Card>
  );
}
