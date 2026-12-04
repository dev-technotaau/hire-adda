'use client';

import { useQuery } from '@tanstack/react-query';
import { RefreshCw, ScanText } from 'lucide-react';
import Button from '@/components/ui/Button';
import { NOTICE_PERIOD_PREFERENCE_LABELS, SPECIFIC_DEGREE_LABELS } from '@/constants/enums';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type { DescriptionReading, ReadingField, RecordDetail } from '@/types/external-jobs';
import { KV, Kpi, Section, XJ, fmtDate, fmtDateTime, fmtNum, fmtPct, useAct, useCan } from './ui';
import { benefitName, cleanBenefitItems } from '@/lib/benefits-catalog';
import { JOB_TYPE_LABELS } from '@/constants/enums';
import type { JobType } from '@/types/job';

/**
 * What a job's description says about who may apply
 * (docs/candidate-career-stage/STAGE-FEATURES.md §5, §9.2): degrees, fields
 * of study, batches, notice periods, walk-in drives and pay, read with fixed
 * patterns. Each value is shown with the words it came from, beside what the
 * live job holds; "Read again" writes the current reading to the job.
 */

const LAKH = 100_000;

function lpa(rupees: number | null | undefined): string {
  if (rupees === null || rupees === undefined) return '?';
  const l = rupees / LAKH;
  return `${l >= 10 ? Math.round(l) : Math.round(l * 10) / 10} LPA`;
}

function payText(min: number | null | undefined, max: number | null | undefined): string {
  if ((min === null || min === undefined) && (max === null || max === undefined)) return '—';
  if (min === null || min === undefined) return `Up to ${lpa(max)}`;
  if (max === null || max === undefined || max === min) return lpa(min);
  return `${lpa(min).replace(' LPA', '')}–${lpa(max)}`;
}

const labelled = (values: string[] | undefined, labels: Record<string, string>) =>
  values && values.length ? values.map((v) => labels[v] ?? v).join(', ') : '—';

const list = (values: Array<string | number> | undefined) =>
  values && values.length ? values.join(', ') : '—';

function walkInText(
  w: DescriptionReading['walkIn'] | null | undefined,
  isWalkIn?: boolean,
): string {
  if (!w && !isWalkIn) return '—';
  if (!w) return 'Walk-in';
  const parts = [
    w.startDate
      ? `${fmtDate(w.startDate)}${w.endDate ? ` to ${fmtDate(w.endDate)}` : ''}`
      : 'Date in the description',
    w.time,
    w.venue,
  ].filter(Boolean);
  return parts.join(' · ');
}

const ROWS: Array<{ field: ReadingField; label: string }> = [
  { field: 'degrees', label: 'Degrees' },
  { field: 'branches', label: 'Fields of study' },
  { field: 'batches', label: 'Batches' },
  { field: 'notice', label: 'Notice periods' },
  { field: 'walkIn', label: 'Walk-in drive' },
  { field: 'pay', label: 'Pay (a year)' },
  // Labelled lines and the benefits part (rules 2, 28 Nov 2026)
  { field: 'role', label: 'Role' },
  { field: 'industry', label: 'Industry type' },
  { field: 'department', label: 'Department' },
  { field: 'roleCategory', label: 'Role category' },
  { field: 'employmentType', label: 'Employment type' },
  { field: 'benefits', label: 'What it offers' },
];

export function DescriptionReadingSection({ d }: { d: RecordDetail }) {
  const { act, busy } = useAct();
  const { can } = useCan();
  const reading = d.reading;
  const job = d.record.jobPost;
  if (reading === undefined) return null;

  const onJob: Record<ReadingField, string> = {
    degrees: labelled(job?.specificDegrees, SPECIFIC_DEGREE_LABELS),
    branches: list(job?.degreeSpecializations),
    batches: list(job?.eligibleBatches),
    notice: labelled(job?.noticePeriodPreference, NOTICE_PERIOD_PREFERENCE_LABELS),
    walkIn: job?.isWalkIn
      ? walkInText(
          {
            startDate: job.walkInStartDate ?? null,
            endDate: job.walkInEndDate ?? null,
            time: job.walkInTime ?? null,
            venue: job.walkInVenue ?? null,
          },
          true,
        )
      : '—',
    pay: payText(job?.descriptionPayMin, job?.descriptionPayMax),
    role: job?.role || '—',
    industry: job?.industry || '—',
    department: job?.department || '—',
    roleCategory: job?.roleCategory || '—',
    employmentType:
      job?.type && job.jobTypeKnown !== false
        ? (JOB_TYPE_LABELS[job.type as JobType] ?? job.type)
        : '—',
    benefits: job?.benefitItems?.length
      ? cleanBenefitItems(job.benefitItems).map(benefitName).join(', ')
      : '—',
  };
  const readNow: Record<ReadingField, string> = reading
    ? {
        degrees: labelled(reading.degrees, SPECIFIC_DEGREE_LABELS),
        branches: list(reading.branches),
        batches: list(reading.batches),
        notice: labelled(reading.notice, NOTICE_PERIOD_PREFERENCE_LABELS),
        walkIn: walkInText(reading.walkIn),
        pay: payText(reading.pay?.min, reading.pay?.max),
        role: reading.labelled?.role || '—',
        industry: reading.labelled?.industry || '—',
        department: reading.labelled?.department || '—',
        roleCategory: reading.labelled?.roleCategory || '—',
        employmentType: reading.labelled?.employmentType
          ? (JOB_TYPE_LABELS[reading.labelled.employmentType as JobType] ??
            reading.labelled.employmentType)
          : '—',
        benefits: reading.benefits?.length
          ? reading.benefits.map((key) => benefitName({ key })).join(', ')
          : '—',
      }
    : {
        degrees: '—',
        branches: '—',
        batches: '—',
        notice: '—',
        walkIn: '—',
        pay: '—',
        role: '—',
        industry: '—',
        department: '—',
        roleCategory: '—',
        employmentType: '—',
        benefits: '—',
      };

  return (
    <Section
      title="Read from the description"
      description="What the job's text says about who may apply, read with fixed patterns (no AI). A value is filled only where the source left the field empty, under the field policy; a field a person edited stays as they set it."
      actions={
        job && can(PERM.EXTERNAL_JOBS_WAREHOUSE_EDIT) ? (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RefreshCw className="h-4 w-4" />}
            isLoading={busy === 'reread'}
            onClick={() =>
              act('reread', () => xjService.recordAction(d.record.id, { action: 'reread' }), {
                success: (r) => {
                  const written = (r as { written?: string[] }).written ?? [];
                  return written.length
                    ? `Read again: ${written.length} field(s) updated`
                    : 'Read again: the job already matches';
                },
              })
            }
          >
            Read again
          </Button>
        ) : null
      }
    >
      {!reading ? (
        <p className="text-sm text-[var(--text-muted)]">
          No normalised job to read (the raw item could not be read).
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-4 font-medium">Field</th>
                <th className="py-2 pr-4 font-medium">On the live job</th>
                <th className="py-2 pr-4 font-medium">Read now</th>
                <th className="py-2 font-medium">From the words</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(({ field, label }) => {
                const words = reading.evidence.filter((e) => e.field === field);
                return (
                  <tr
                    key={field}
                    className="border-b border-[var(--border)] align-top last:border-0"
                  >
                    <td className="py-2 pr-4 font-medium whitespace-nowrap text-[var(--text)]">
                      {label}
                    </td>
                    <td className="py-2 pr-4 text-[var(--text)]">{job ? onJob[field] : '—'}</td>
                    <td className="py-2 pr-4 text-[var(--text)]">{readNow[field]}</td>
                    <td className="py-2 text-xs text-[var(--text-muted)]">
                      {words.length ? (
                        <ul className="space-y-1">
                          {words.map((w, i) => (
                            <li key={i}>&ldquo;{w.text}&rdquo;</li>
                          ))}
                        </ul>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            Reading rules version {reading.rulesVersion}. Pay read from a description is used for
            pay comparisons only; it is never shown as the job&apos;s salary.
          </p>
        </div>
      )}
    </Section>
  );
}

/** Live external jobs with each kind of fact, and the night walk's progress (the console's home). */
export function RequirementsCoverageSection() {
  const { data } = useQuery({
    queryKey: [XJ, 'requirements-coverage'],
    queryFn: () => xjService.requirements(),
    staleTime: 5 * 60_000,
  });
  const { act, busy } = useAct();
  if (!data) return null;
  const pct = (part: number, whole: number) =>
    whole ? fmtPct(Math.round((part / whole) * 1000) / 10) : '—';
  const share = (n: number) => pct(n, data.live);
  const walk = data.walk;
  return (
    <Section
      title={
        <span className="flex items-center gap-2">
          <ScanText className="h-4 w-4 text-[var(--text-muted)]" aria-hidden />
          Read from descriptions
        </span>
      }
      description="Live external jobs whose text states each fact. Stored jobs are read by a walk at night (01:00–06:59 IST) until all are done; new and changed jobs are read as they arrive."
      actions={
        <Button
          variant="ghost"
          size="sm"
          leftIcon={<RefreshCw className="h-4 w-4" />}
          isLoading={busy === 'coverage'}
          onClick={() => act('coverage', () => xjService.requirements(true))}
        >
          Count again
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi
          label="Degrees"
          value={fmtNum(data.counts.degrees)}
          hint={share(data.counts.degrees)}
        />
        <Kpi
          label="Fields of study"
          value={fmtNum(data.counts.branches)}
          hint={share(data.counts.branches)}
        />
        <Kpi
          label="Batches"
          value={fmtNum(data.counts.batches)}
          hint={share(data.counts.batches)}
        />
        <Kpi
          label="Notice periods"
          value={fmtNum(data.counts.notice)}
          hint={share(data.counts.notice)}
        />
        <Kpi
          label="Walk-ins"
          value={fmtNum(data.counts.walkIns)}
          hint={share(data.counts.walkIns)}
        />
        <Kpi label="Pay" value={fmtNum(data.counts.pay)} hint={share(data.counts.pay)} />
      </div>
      <div className="mt-4">
        <KV
          cols={4}
          items={[
            ['Live external jobs', fmtNum(data.live)],
            [
              'Night walk',
              walk.done
                ? `Done${walk.finishedAt ? ` ${fmtDateTime(walk.finishedAt)}` : ''}`
                : walk.read
                  ? `${pct(Math.min(walk.read, walk.total), walk.total)} (${fmtNum(walk.read)} of ${fmtNum(walk.total)})`
                  : 'Not started',
            ],
            ['Jobs it updated', fmtNum(walk.filled)],
            ['Rules version', String(data.rulesVersion)],
          ]}
        />
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          Counted {fmtDateTime(data.countedAt)} (kept five minutes).
        </p>
      </div>
    </Section>
  );
}
