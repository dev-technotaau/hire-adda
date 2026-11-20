'use client';

import { Gauge, Info, ListChecks, Lock, TrendingUp, Users } from 'lucide-react';
import EmployerPlanTeaser from '@/components/matching/employer/EmployerPlanTeaser';
import { FEATURE_KEYS } from '@/types/entitlement';
import { cn } from '@/lib/utils';
import type { EmployerCoachData, JobCoachReport, PoolChange } from '@/types/match';

/** Rupees a year as people say them ("₹4.5 LPA"), as the backend writes them. */
export function lpa(annual: number): string {
  if (annual >= 100_000) {
    const lakhs = annual / 100_000;
    return `₹${lakhs >= 10 ? Math.round(lakhs) : Math.round(lakhs * 10) / 10} LPA`;
  }
  return `₹${Math.round(annual).toLocaleString('en-IN')} a year`;
}

const years = (n: number) => `${Math.round(n * 2) / 2} year${n === 1 ? '' : 's'}`;

/** "+12 good matches, 5 strong": what a change adds over the pool. */
function gainText(change: PoolChange): string {
  const parts: string[] = [];
  if (change.goodGain > 0) {
    parts.push(`+${change.goodGain} good match${change.goodGain === 1 ? '' : 'es'}`);
  }
  if (change.strongGain > 0) parts.push(`${change.strongGain} of them strong`);
  if (!parts.length && change.strongGain > 0) parts.push(`+${change.strongGain} strong`);
  return parts.join(', ');
}

function Band({ label, count, tone }: { label: string; count: number; tone: string }) {
  return (
    <div className={cn('rounded-xl px-1.5 py-2 text-center sm:px-3', tone)}>
      <p className="text-lg font-bold">{count}</p>
      <p className="text-[11px] font-medium">{label}</p>
    </div>
  );
}

/**
 * The job coach (the employer job plans, 20 Nov 2026; backend
 * matching/employer-coach.ts): how many people like the job fit it, what
 * rules out most of those who fit on role and skills, the changes that would
 * reach more of them, what people in the role have and ask. Without the
 * plan: the headline and how many changes help.
 */
export default function JobCoachPanel({
  data,
  draft = false,
}: {
  data: EmployerCoachData;
  /** The post and edit forms: a job still being written */
  draft?: boolean;
}) {
  const report: JobCoachReport | undefined = data.coach;
  if (!report) {
    const preview = data.preview;
    if (!preview) return null;
    return (
      <div className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <Gauge className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {preview.headline}
        </p>
        <EmployerPlanTeaser
          feature={FEATURE_KEYS.JOB_COACH}
          title={
            preview.changes > 0
              ? `${preview.changes} change${preview.changes === 1 ? '' : 's'} would reach more good matches`
              : 'See what limits this job and who it reaches'
          }
          text="How many people fit it strongly or well, what rules most of them out, and the changes that would reach more, each scored."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 text-sm font-medium text-[var(--text)]">
        <Gauge className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        {report.headline}
      </p>

      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
          <Users className="h-3.5 w-3.5" aria-hidden />
          Among the {report.pool}
          {report.capped ? '+' : ''} people most like this job
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Band
            label="Strong (70%+)"
            count={report.bands.strong}
            tone="bg-[var(--success-light)] text-[var(--success-dark)]"
          />
          <Band
            label="Good (55–69%)"
            count={report.bands.good}
            tone="bg-[var(--info-light)] text-blue-700 dark:text-blue-300"
          />
          <Band
            label="Fair (40–54%)"
            count={report.bands.fair}
            tone="bg-[var(--warning-light)] text-[var(--warning-dark)]"
          />
        </div>
      </div>

      {report.limits.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            What rules people out
          </p>
          <ul className="space-y-2">
            {report.limits.map((limit) => (
              <li key={limit.key} className="text-xs text-[var(--text-secondary)]">
                <div className="flex items-start gap-2">
                  <Lock
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning-dark)]"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">{limit.text}</span>
                </div>
                <div
                  className="mt-1 ml-5 h-1.5 overflow-hidden rounded-full bg-[var(--bg-tertiary)]"
                  aria-hidden
                >
                  <div
                    className="h-full rounded-full bg-[var(--warning)]"
                    style={{ width: `${Math.round(limit.share * 100)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.changes.length > 0 && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            <TrendingUp className="h-3.5 w-3.5" aria-hidden />
            Changes that reach more people{' '}
            <span className="font-normal">(only what suits the role)</span>
          </p>
          <ul className="space-y-1.5">
            {report.changes.map((change) => (
              <li
                key={change.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--border)] p-2.5"
              >
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-sm font-medium text-[var(--text)]">{change.title}</p>
                  <p className="text-xs text-[var(--text-muted)]">{change.detail}</p>
                </div>
                <span className="ml-auto shrink-0 rounded-full bg-[var(--success-light)] px-2 py-0.5 text-xs font-semibold text-[var(--success-dark)]">
                  {gainText(change)}
                </span>
              </li>
            ))}
          </ul>
          {!draft && report.closeFits > 0 && (
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              {report.closeFits} {report.closeFits === 1 ? 'person is' : 'people are'} one of these
              changes from a good match (close fits).
            </p>
          )}
        </div>
      )}

      {(report.market || report.jobPay) && (
        <div className="rounded-xl border border-[var(--border)] p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
            <ListChecks className="h-3.5 w-3.5" aria-hidden />
            The market for this role
            {report.market ? ` (${report.market.people} people like it)` : ''}
          </p>
          <dl className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
            {/* What similar jobs at other companies pay, from those that show it */}
            {report.jobPay && (
              <div>
                <dt className="text-[var(--text-muted)]">Similar jobs pay</dt>
                <dd className="font-medium text-[var(--text)]">
                  {lpa(report.jobPay.p25)} – {lpa(report.jobPay.p75)}
                </dd>
              </div>
            )}
            {report.market?.years && (
              <div>
                <dt className="text-[var(--text-muted)]">Experience</dt>
                <dd className="font-medium text-[var(--text)]">
                  {report.market.years.p75 <= 0
                    ? 'Mostly freshers'
                    : `Most have ${years(report.market.years.p25)}–${years(report.market.years.p75)}`}
                </dd>
              </div>
            )}
            {report.market?.pay && (
              <div>
                <dt className="text-[var(--text-muted)]">Expected pay</dt>
                <dd className="font-medium text-[var(--text)]">
                  Most expect {lpa(report.market.pay.p25)} – {lpa(report.market.pay.p75)}
                </dd>
              </div>
            )}
            {report.market && report.market.joinSoonShare !== null && (
              <div>
                <dt className="text-[var(--text-muted)]">Joining</dt>
                <dd className="font-medium text-[var(--text)]">
                  {Math.round(report.market.joinSoonShare * 100)}% can join within a month
                </dd>
              </div>
            )}
          </dl>
          {report.market && report.market.topSkills.length > 0 && (
            <div className="mt-2">
              <p className="mb-1 text-xs text-[var(--text-muted)]">Skills they list most</p>
              <ul className="flex flex-wrap gap-1.5">
                {report.market.topSkills.map((s) => (
                  <li
                    key={s.name}
                    className="rounded-full border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--text-secondary)]"
                  >
                    {s.name} · {Math.round(s.share * 100)}%
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.market && report.market.rareSkills.length > 0 && (
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              Few of them list {report.market.rareSkills.join(', ')}: consider making{' '}
              {report.market.rareSkills.length === 1 ? 'it' : 'some'} nice to have.
            </p>
          )}
        </div>
      )}

      {report.notes.length > 0 && (
        <ul className="space-y-1">
          {report.notes.map((note) => (
            <li key={note} className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {note}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
