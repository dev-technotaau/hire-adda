'use client';

/**
 * What a job states about who may apply, on its card (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md H2, H3): "Immediate joiners
 * only", "Accepts up to 2 months' notice", "Open to the 2025, 2026 batch",
 * "B.Tech (Computer Science, Information Technology)". From the employer's
 * own fields, or for an imported job what its description says plainly
 * (read with fixed patterns); nothing is shown when the job says nothing.
 */

import { CalendarClock, GraduationCap } from 'lucide-react';
import { NOTICE_PERIOD_PREFERENCE_LABELS, SPECIFIC_DEGREE_LABELS } from '@/constants/enums';
import type { Job } from '@/types/job';

const NOTICE_ORDER = ['IMMEDIATE', 'FIFTEEN_DAYS', 'ONE_MONTH', 'TWO_MONTHS', 'THREE_MONTHS'];

/** "Immediate joiners only", "Accepts up to 2 months' notice", "Notice period negotiable" */
export function noticeMark(notice: readonly string[] | undefined): string | null {
  if (!notice?.length) return null;
  const longest = [...notice]
    .filter((n) => NOTICE_ORDER.includes(n))
    .sort((a, b) => NOTICE_ORDER.indexOf(b) - NOTICE_ORDER.indexOf(a))[0];
  if (!longest) return notice.includes('NEGOTIABLE') ? 'Notice period negotiable' : null;
  if (longest === 'IMMEDIATE') return 'Immediate joiners only';
  return NOTICE_MARK[longest] ?? `Notice: ${NOTICE_PERIOD_PREFERENCE_LABELS[longest] ?? longest}`;
}

const NOTICE_MARK: Record<string, string> = {
  FIFTEEN_DAYS: 'Accepts up to 15 days’ notice',
  ONE_MONTH: 'Accepts up to 1 month’s notice',
  TWO_MONTHS: 'Accepts up to 2 months’ notice',
  THREE_MONTHS: 'Accepts up to 3 months’ notice',
};

/** "Open to the 2026 batch", "Open to the 2024, 2025, 2026 batches", "2021–2026 batches" */
export function batchMark(batches: readonly number[] | undefined): string | null {
  if (!batches?.length) return null;
  const years = [...batches].sort((a, b) => a - b);
  if (years.length === 1) return `Open to the ${years[0]} batch`;
  const contiguous = years.every((y, i) => i === 0 || y === years[i - 1] + 1);
  if (years.length > 3 && contiguous) return `Open to the ${years[0]}–${years.at(-1)} batches`;
  return `Open to the ${years.join(', ')} batches`;
}

/** "B.Tech/B.E. (Computer Science, Information Technology)", at most two of each */
export function degreeMark(
  degrees: readonly string[] | undefined,
  branches: readonly string[] | undefined,
): string | null {
  const named = (degrees ?? [])
    .filter((d) => d !== 'ANY_GRADUATE' && d !== 'ANY_POSTGRADUATE')
    .map((d) => SPECIFIC_DEGREE_LABELS[d] ?? d);
  const fields = branches ?? [];
  if (!named.length && !fields.length) return null;
  const more = (list: readonly string[], n: number) =>
    list.length > n ? `${list.slice(0, n).join(', ')} +${list.length - n}` : list.join(', ');
  if (!named.length) return more(fields, 2);
  return fields.length ? `${more(named, 2)} (${more(fields, 2)})` : more(named, 3);
}

export default function JobEligibilityMarks({
  job,
}: {
  job: Pick<Job, 'noticePeriodPreference' | 'specificDegrees' | 'degreeSpecializations'> & {
    eligibleBatches?: number[];
  };
}) {
  const notice = noticeMark(job.noticePeriodPreference);
  const batch = batchMark(job.eligibleBatches);
  const degree = degreeMark(job.specificDegrees, job.degreeSpecializations);
  if (!notice && !batch && !degree) return null;
  const chip =
    'inline-flex max-w-full items-center gap-1 truncate rounded-full bg-[var(--bg-tertiary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]';
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {notice && (
        <span className={chip}>
          <CalendarClock className="h-3 w-3 shrink-0" aria-hidden="true" />
          {notice}
        </span>
      )}
      {batch && (
        <span className={chip}>
          <GraduationCap className="h-3 w-3 shrink-0" aria-hidden="true" />
          {batch}
        </span>
      )}
      {degree && <span className={chip}>{degree}</span>}
    </div>
  );
}
