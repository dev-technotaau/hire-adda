'use client';

import { X, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import Modal from '@/components/ui/Modal';
import Tooltip from '@/components/ui/Tooltip';
import { formatSalaryRange, formatRelativeDate, jobPostedAt } from '@/lib/utils';
import { formatSalaryAsLPA } from '@/utils/format';
import {
  JOB_TYPE_LABELS,
  WORK_MODE_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  SHIFT_TYPE_LABELS,
  URGENCY_LEVEL_LABELS,
} from '@/constants/enums';
import { ROUTES } from '@/constants/routes';
import { isExternalJob, jobTypeKnown } from '@/lib/external-jobs';
import ExternalApplyLink from '@/components/jobs/ExternalApplyLink';
import type { Job } from '@/types/job';
import BenefitChips from '@/components/benefits/BenefitChips';
import { usePreferredBenefits } from '@/components/benefits/use-preferred-benefits';
import { jobCardBenefitItems } from '@/lib/benefits-catalog';

interface CompareModalProps {
  isOpen: boolean;
  onClose: () => void;
  jobs: Job[];
  onRemove: (jobId: string) => void;
}

/* ─── Row helper ─── */

function CompareRow({
  label,
  values,
  highlight,
}: {
  label: string;
  values: (string | React.ReactNode)[];
  highlight?: boolean;
}) {
  // Auto-highlight: if not all values are the same string
  const shouldHighlight =
    highlight ??
    (values.length > 1 &&
      values.some((v, _, arr) => {
        const str = typeof v === 'string' ? v : '';
        const first = typeof arr[0] === 'string' ? arr[0] : '';
        return str !== first;
      }));

  return (
    <tr className={shouldHighlight ? 'bg-amber-50/50' : ''}>
      <td className="py-2.5 pr-4 align-top text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]">
        {label}
      </td>
      {values.map((v, i) => (
        <td key={i} className="px-3 py-2.5 align-top text-sm text-[var(--text)]">
          {v || <span className="text-[var(--text-muted)]">—</span>}
        </td>
      ))}
    </tr>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <tr>
      <td colSpan={4} className="pt-5 pb-2">
        <span className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          {title}
        </span>
      </td>
    </tr>
  );
}

export default function CompareModal({ isOpen, onClose, jobs, onRemove }: CompareModalProps) {
  // The benefits that matter to the candidate (D12): first in each job's row
  const preferredBenefits = usePreferredBenefits();
  if (jobs.length === 0) return null;

  const salaryDisplay = (job: Job) => {
    const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
    return showLPA
      ? formatSalaryAsLPA(job.salaryMin, job.salaryMax)
      : formatSalaryRange(job.salaryMin, job.salaryMax, job.currency);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Compare Jobs" size="full">
      <div className="-mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
        <table className="w-full min-w-[600px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)]">
              <th className="w-[140px]" />
              {jobs.map((job) => (
                <th key={job.id} className="min-w-[200px] px-3 pb-4 text-left align-top">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm leading-tight font-semibold text-[var(--text)]">
                        {job.title}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {job.isConfidential ? 'Confidential' : job.company?.companyName}
                      </p>
                    </div>
                    <Tooltip content={`Remove ${job.title}`}>
                      <button
                        type="button"
                        onClick={() => onRemove(job.id)}
                        className="shrink-0 cursor-pointer rounded-md p-1 transition-colors hover:bg-[var(--bg-secondary)]"
                        aria-label={`Remove ${job.title}`}
                      >
                        <X className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      </button>
                    </Tooltip>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* ── Overview ── */}
            <SectionHeader title="Overview" />
            <CompareRow
              label="Company"
              values={jobs.map((j) =>
                j.isConfidential ? 'Confidential' : j.company?.companyName || '—',
              )}
            />
            <CompareRow
              label="Source"
              values={jobs.map((j) =>
                isExternalJob(j)
                  ? j.sourceLabel || j.external?.attribution?.cardLabel || 'Another site'
                  : 'Hire Adda',
              )}
            />
            <CompareRow label="Location" values={jobs.map((j) => j.location || '—')} />
            <CompareRow
              label="Work Mode"
              values={jobs.map((j) => (j.workMode ? WORK_MODE_LABELS[j.workMode] : '—'))}
            />
            <CompareRow
              label="Job Type"
              values={jobs.map((j) => (j.type && jobTypeKnown(j) ? JOB_TYPE_LABELS[j.type] : '—'))}
            />
            <CompareRow
              label="Posted"
              values={jobs.map((j) => formatRelativeDate(jobPostedAt(j)))}
            />
            <CompareRow
              label="Urgency"
              values={jobs.map((j) =>
                // An external job's urgency isn't known (L9: no made-up signals).
                isExternalJob(j)
                  ? '—'
                  : j.urgencyLevel
                    ? URGENCY_LEVEL_LABELS[j.urgencyLevel]
                    : 'Normal',
              )}
            />

            {/* ── Compensation ── */}
            <SectionHeader title="Compensation" />
            <CompareRow label="Salary" values={jobs.map(salaryDisplay)} />
            {/* What each offers (28 Nov 2026): its own and its company's, the
                candidate's own benefits first */}
            <CompareRow
              label="Benefits"
              values={jobs.map((j) => {
                const items = jobCardBenefitItems(j);
                return items.length > 0 ? (
                  <BenefitChips key={j.id} items={items} max={8} preferred={preferredBenefits} />
                ) : (
                  '—'
                );
              })}
              highlight={false}
            />
            <CompareRow
              label="Inclusion"
              values={jobs.map((j) => {
                const marks: string[] = [];
                if (j.isPwdFriendly) marks.push('PwD Friendly');
                if (j.visaSponsorshipAvailable) marks.push('Visa Sponsorship');
                return marks.length > 0 ? marks.join(', ') : '—';
              })}
            />

            {/* ── Requirements ── */}
            <SectionHeader title="Requirements" />
            <CompareRow
              label="Experience"
              values={jobs.map((j) =>
                j.external && !j.external.experienceKnown
                  ? 'Not given'
                  : j.experienceLevel
                    ? EXPERIENCE_LEVEL_LABELS[j.experienceLevel]
                    : '—',
              )}
            />
            <CompareRow label="Education" values={jobs.map((j) => j.educationRequired || '—')} />
            <CompareRow
              label="Skills"
              values={jobs.map((j) =>
                j.skillsRequired?.length ? (
                  <div key={j.id} className="flex flex-wrap gap-1">
                    {j.skillsRequired.map((s, idx) => (
                      <span
                        key={`${s}-${idx}`}
                        className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                ) : (
                  '—'
                ),
              )}
              highlight={false}
            />

            {/* ── Details ── */}
            <SectionHeader title="Details" />
            <CompareRow
              label="Shift"
              values={jobs.map((j) => (j.shiftType ? SHIFT_TYPE_LABELS[j.shiftType] : '—'))}
            />
            <CompareRow
              label="Openings"
              values={jobs.map((j) => (j.numberOfOpenings ? String(j.numberOfOpenings) : '—'))}
            />
            <CompareRow
              label="Applicants"
              values={jobs.map((j) =>
                // Applicants of an external job apply on the employer's site.
                !isExternalJob(j) && j._applicationCount != null
                  ? String(j._applicationCount)
                  : '—',
              )}
            />
            <CompareRow
              label="Apply Method"
              values={jobs.map((j) =>
                isExternalJob(j)
                  ? "On the employer's site"
                  : j.applyMethod === 'IN_PLATFORM'
                    ? 'In-platform'
                    : j.applyMethod === 'EXTERNAL_URL'
                      ? 'External link'
                      : j.applyMethod === 'EMAIL'
                        ? 'Email'
                        : j.applyMethod === 'WALK_IN'
                          ? 'Walk-in'
                          : '—',
              )}
            />
            <CompareRow
              label="Apply"
              highlight={false}
              values={jobs.map((j) =>
                isExternalJob(j) ? (
                  <ExternalApplyLink
                    key={j.id}
                    jobId={j.id}
                    surface="compare"
                    source={j.sourceLabel}
                    className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
                  >
                    Apply on employer&apos;s site <ExternalLink className="h-3.5 w-3.5" />
                  </ExternalApplyLink>
                ) : (
                  <Link
                    key={j.id}
                    href={ROUTES.CANDIDATE.JOB_DETAIL(j.id)}
                    className="text-primary text-sm font-medium hover:underline"
                  >
                    View &amp; apply
                  </Link>
                ),
              )}
            />
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
