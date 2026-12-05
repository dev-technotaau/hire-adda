'use client';

/**
 * What the employer's posting form asks, on the public job page (12 Nov
 * 2026), as the signed-in candidate's job page shows it: the skills
 * (required, preferred with a star, certifications, languages), the job's
 * facts (role, education, timings, requirements and extras) and a walk-in's
 * when and where. The header carries the shift, functional area, PwD,
 * visa and diversity badges, so they aren't repeated here. The walk-in
 * contact stays off the public page (the public sanitiser strips it); a
 * signed-in candidate's job page shows it.
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { CalendarDays, Clock, Info, MapPin } from 'lucide-react';
import Card from '@/components/ui/Card';
import Tag from '@/components/ui/Tag';
import PreferredSkillTag, { PreferredSkillsIcon } from '@/components/jobs/PreferredSkillTag';
import {
  DRIVING_LICENSE_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  GENDER_PREFERENCE_LABELS,
  JOB_TYPE_LABELS,
  NOTICE_PERIOD_PREFERENCE_LABELS,
  SPECIFIC_DEGREE_LABELS,
} from '@/constants/enums';
import { WALK_IN_DETAILS_ID } from '@/lib/job-apply';
import { formatDate } from '@/lib/utils';
import { jobLanguageName } from '@/utils/format';
import type { PublicJobDetailResult } from '@/services/public-jobs.service';

type Job = PublicJobDetailResult['job'];

const label = (labels: Record<string, string>, value: string | null | undefined) =>
  value ? (labels[value] ?? value) : null;

function Group({
  title,
  icon,
  children,
}: {
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
        {icon}
        {title}
      </h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** Required skills, preferred skills (starred), certifications and languages */
export function JobSkillsCard({ job }: { job: Job }) {
  const required = job.skillsRequired ?? [];
  const preferred = job.niceToHaveSkills ?? [];
  const certifications = job.certificationsRequired ?? [];
  const languages = (job.languagesRequired ?? []).map(jobLanguageName).filter(Boolean);
  if (!required.length && !preferred.length && !certifications.length && !languages.length) {
    return null;
  }
  return (
    <Card padding="lg">
      <h2 className="mb-4 text-lg font-bold text-[var(--text)]">Skills required</h2>
      <div className="space-y-5">
        {required.length > 0 && (
          <Group title="Must have">
            {required.map((s) => (
              <Tag key={s} label={s} size="md" variant="primary" />
            ))}
          </Group>
        )}
        {preferred.length > 0 && (
          <Group
            icon={<PreferredSkillsIcon />}
            title={
              <>
                Preferred
                <span className="font-medium tracking-normal text-[var(--text-muted)] normal-case">
                  (nice to have)
                </span>
              </>
            }
          >
            {preferred.map((s) => (
              <PreferredSkillTag key={s} skill={s} />
            ))}
          </Group>
        )}
        {certifications.length > 0 && (
          <Group title="Certifications">
            {certifications.map((c) => (
              <Tag key={c} label={c} size="md" variant="outline" />
            ))}
          </Group>
        )}
        {languages.length > 0 && (
          <Group title="Languages">
            {languages.map((l) => (
              <Tag key={l} label={l} size="md" />
            ))}
          </Group>
        )}
      </div>
    </Card>
  );
}

/** A fact's words as a link to its page, when it has one (5 Dec 2026) */
function factLink(value: string | null | undefined, href: string | undefined): ReactNode {
  if (!value) return null;
  return href ? (
    <Link href={href} className="text-primary hover:underline">
      {value}
    </Link>
  ) : (
    value
  );
}

/**
 * The job's facts as label and value, and its lists as chips. `factHrefs`:
 * the pages its Role and Department name (5 Dec 2026), as links.
 */
export function JobFactsCard({
  job,
  factHrefs = {},
}: {
  job: Job;
  factHrefs?: { department?: string; role?: string };
}) {
  const age = job.ageMin || job.ageMax ? `${job.ageMin || '—'} – ${job.ageMax || '—'} years` : null;
  const notice = (job.noticePeriodPreference ?? [])
    .map((n) => NOTICE_PERIOD_PREFERENCE_LABELS[n] ?? n)
    .join(', ');
  const rows: Array<[string, ReactNode]> = (
    [
      // As the big Indian job sites name them (28 Nov 2026)
      ['Role', factLink(job.role?.trim(), factHrefs.role)],
      ['Industry type', job.industry],
      ['Department', factLink(job.department, factHrefs.department)],
      [
        'Employment type',
        job.external && job.external.jobTypeKnown === false
          ? null
          : label(JOB_TYPE_LABELS, job.type),
      ],
      ['Role category', job.roleCategory],
      ['Experience level', label(EXPERIENCE_LEVEL_LABELS, job.experienceLevel)],
      ['Education', label(EDUCATION_LEVEL_LABELS, job.educationRequired)],
      ['UG required', label(EDUCATION_LEVEL_LABELS, job.ugRequired)],
      ['PG required', label(EDUCATION_LEVEL_LABELS, job.pgRequired)],
      ['Education field', job.preferredEducationField],
      // Years of passing it's open to (STAGE-FEATURES H3)
      ['Eligible batches', job.eligibleBatches?.length ? job.eligibleBatches.join(', ') : null],
      ['Notice period', notice || null],
      ['Apply by', job.applicationDeadline ? formatDate(job.applicationDeadline) : null],
      ['Listing open until', job.expiresAt ? formatDate(job.expiresAt) : null],
      ['Age', age],
      [
        'Gender',
        job.genderPreference && job.genderPreference !== 'ANY'
          ? label(GENDER_PREFERENCE_LABELS, job.genderPreference)
          : null,
      ],
      [
        'Driving licence',
        job.drivingLicenseRequired && job.drivingLicenseRequired !== 'NONE'
          ? label(DRIVING_LICENSE_TYPE_LABELS, job.drivingLicenseRequired)
          : null,
      ],
      ['Background check', job.backgroundCheckRequired ? 'Required' : null],
      ['Passport', job.passportRequired ? 'Required' : null],
      ['Travel', job.travelRequired ? 'Required' : null],
      ['Relocation', job.relocationAssistance ? 'Assistance available' : null],
      ['Accommodation', job.accommodationProvided ? 'Provided' : null],
    ] as Array<[string, ReactNode]>
  ).filter(([, value]) => value !== null && value !== undefined && value !== '');
  const degrees = (job.specificDegrees ?? []).map((d) => SPECIFIC_DEGREE_LABELS[d] ?? d);
  const specializations = job.degreeSpecializations ?? [];
  const keywords = job.tags ?? [];
  if (
    !rows.length &&
    !degrees.length &&
    !specializations.length &&
    !keywords.length &&
    !job.bondDetails
  ) {
    return null;
  }

  return (
    <Card padding="lg">
      <h2 className="mb-4 text-lg font-bold text-[var(--text)]">Job details</h2>
      <div className="space-y-5">
        {rows.length > 0 && (
          <dl className="grid grid-cols-1 gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
            {rows.map(([term, value]) => (
              <div
                key={term}
                className="flex items-baseline justify-between gap-4 border-b border-dashed border-[var(--border)] pb-2"
              >
                <dt className="shrink-0 text-[var(--text-muted)]">{term}</dt>
                <dd className="min-w-0 text-right font-medium break-words text-[var(--text)]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {degrees.length > 0 && (
          <Group title="Accepted degrees">
            {degrees.map((d) => (
              <Tag key={d} label={d} size="sm" />
            ))}
          </Group>
        )}
        {specializations.length > 0 && (
          <Group title="Degree specializations">
            {specializations.map((s) => (
              <Tag key={s} label={s} size="sm" />
            ))}
          </Group>
        )}
        {keywords.length > 0 && (
          <Group title="Keywords">
            {keywords.map((k) => (
              <Tag key={k} label={k} size="sm" variant="outline" />
            ))}
          </Group>
        )}
        {job.bondDetails && (
          <div>
            <h3 className="mb-1.5 text-sm font-bold tracking-wider text-[var(--text)] uppercase">
              Bond / service agreement
            </h3>
            <p className="text-sm whitespace-pre-wrap text-[var(--text-secondary)]">
              {job.bondDetails}
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}

/** A walk-in's dates, time, venue and instructions (the contact: signed-in candidates) */
export function WalkInCard({ job }: { job: Job }) {
  if (!job.isWalkIn || !job.walkInVenue) return null;
  return (
    <Card id={WALK_IN_DETAILS_ID} padding="lg" className="scroll-mt-28">
      <h2 className="mb-4 text-lg font-bold text-[var(--text)]">Walk-in interview</h2>
      <ul className="space-y-2.5 text-sm text-[var(--text-secondary)]">
        {job.walkInStartDate && (
          <li className="flex items-start gap-2">
            <CalendarDays className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {formatDate(job.walkInStartDate)}
              {job.walkInEndDate ? ` – ${formatDate(job.walkInEndDate)}` : ''}
            </span>
          </li>
        )}
        {job.walkInTime && (
          <li className="flex items-start gap-2">
            <Clock className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{job.walkInTime}</span>
          </li>
        )}
        <li className="flex items-start gap-2">
          <MapPin className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{job.walkInVenue}</span>
        </li>
        {job.walkInInstructions && (
          <li className="flex items-start gap-2">
            <Info className="text-primary mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 whitespace-pre-wrap">{job.walkInInstructions}</span>
          </li>
        )}
      </ul>
      <p className="mt-4 text-xs text-[var(--text-muted)]">
        Who to ask for at the venue is shown to signed-in job seekers on the job’s page.
      </p>
    </Card>
  );
}
