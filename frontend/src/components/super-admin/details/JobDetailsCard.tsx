'use client';

import Link from 'next/link';
import { ClipboardList } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import { APPLY_METHOD_LABELS, POSTING_VISIBILITY_LABELS } from '@/constants/enums';
import type { Job } from '@/types/job';
import DetailsCard, {
  detailDate,
  detailLabel,
  detailLink,
  detailNumber,
  detailYesNo,
  type DetailGroup,
} from './DetailsCard';

const SEO_MODE_LABELS: Record<string, string> = {
  INDEX_MARKUP: 'Indexed, with job markup',
  INDEX_NO_MARKUP: 'Indexed, without job markup',
  CANONICAL_SOURCE: 'Points search engines to its source',
  NOINDEX: 'Not indexed',
};

const ORIGIN_LABELS: Record<string, string> = {
  NATIVE: 'Posted on Hire Adda',
  EXTERNAL: 'From an external source',
};

const linkClass = 'text-primary hover:underline';

/** A walk-in's older details, kept as one record ({ date, time, venue… }). */
function walkInRecord(details: Record<string, unknown> | null | undefined) {
  if (!details || typeof details !== 'object') return null;
  const names: Record<string, string> = {
    date: 'Date',
    time: 'Time',
    venue: 'Venue',
    contactPerson: 'Contact',
    contactPhone: 'Contact phone',
  };
  const lines = Object.entries(details)
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(([k, v]) => `${names[k] ?? k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`);
  return lines.length ? lines.join('\n') : null;
}

/**
 * The posting record of a job on the super admin's job page (9 Nov 2026):
 * the fields the Overview didn't show (when it went live and closed, who
 * posted it, search visibility, the client it hires for, the contact phone,
 * walk-in and external source details), with the empty ones marked.
 */
export default function JobDetailsCard({ job }: { job: Job }) {
  const walkInDates = [detailDate(job.walkInStartDate), detailDate(job.walkInEndDate)]
    .filter(Boolean)
    .join(' – ');

  const groups: DetailGroup[] = [
    {
      title: 'Posting',
      rows: [
        {
          label: 'Public job page',
          value: job.slug ? (
            <a
              href={ROUTES.PUBLIC.JOB_DETAIL(job.slug)}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              /jobs/{job.slug}
            </a>
          ) : null,
        },
        { label: 'Job ID', value: <span className="font-mono text-xs">{job.id}</span> },
        { label: 'Origin', value: detailLabel(ORIGIN_LABELS, job.origin) },
        {
          label: 'Posted by',
          value: job.createdById ? (
            <Link href={ROUTES.SUPER_ADMIN.USER_DETAIL(job.createdById)} className={linkClass}>
              Their account ({job.createdById.slice(0, 8)}…)
            </Link>
          ) : null,
        },
        { label: 'Went live', value: detailDate(job.publishedAt, true) },
        { label: 'Scheduled to go live', value: detailDate(job.scheduledPublishAt, true) },
        { label: 'Expires', value: detailDate(job.expiresAt, true) },
        { label: 'Expiry reminder sent', value: detailDate(job.lastExpirationWarning, true) },
        { label: 'Closed', value: detailDate(job.closedAt, true) },
        { label: 'Why it closed', value: job.closedReason },
        { label: 'Listed in job search', value: detailYesNo(job.publicSearchable) },
        { label: 'Search engines', value: detailLabel(SEO_MODE_LABELS, job.seoMode) },
        {
          label: 'Who can see it',
          value: detailLabel(POSTING_VISIBILITY_LABELS, job.postingVisibility),
        },
        { label: 'How candidates apply', value: detailLabel(APPLY_METHOD_LABELS, job.applyMethod) },
        { label: 'External apply link', value: detailLink(job.externalApplyUrl), wide: true },
      ],
    },
    {
      title: 'Hiring',
      rows: [
        { label: 'Openings', value: detailNumber(job.numberOfOpenings) },
        { label: 'Hired through Hire Adda', value: detailNumber(job._hiredCount ?? 0) },
        { label: 'Hired elsewhere (recorded)', value: detailNumber(job.offlineHiresCount ?? 0) },
        { label: 'Applications', value: detailNumber(job._applicationCount ?? 0) },
        { label: 'Visits', value: detailNumber(job.views ?? 0) },
        { label: 'Shares', value: detailNumber(job.shareCount ?? 0) },
        { label: 'Reference code', value: job.referenceCode },
      ],
    },
    {
      title: 'Hiring for and contact',
      rows: [
        { label: 'Hiring for (client company)', value: job.clientCompanyName },
        { label: 'Contact person', value: job.contactPerson },
        { label: 'Designation', value: job.contactPersonDesignation },
        { label: 'Contact email', value: job.contactEmail },
        { label: 'Contact phone', value: job.contactPhone },
        { label: 'Call / WhatsApp HR allowed', value: detailYesNo(job.allowDirectHrContact) },
      ],
    },
    {
      title: 'Walk-in',
      rows: [
        { label: 'Walk-in drive', value: detailYesNo(job.isWalkIn) },
        { label: 'Dates', value: walkInDates || null },
        { label: 'Time', value: job.walkInTime },
        { label: 'Venue', value: job.walkInVenue },
        { label: 'Contact', value: job.walkInContactPerson },
        { label: 'Contact phone', value: job.walkInContactPhone },
        { label: 'Instructions', value: job.walkInInstructions, wide: true },
        ...(walkInRecord(job.walkInDetails)
          ? [
              {
                label: 'Earlier walk-in details',
                value: walkInRecord(job.walkInDetails),
                wide: true,
              },
            ]
          : []),
      ],
    },
    ...(job.origin === 'EXTERNAL'
      ? [
          {
            title: 'External source',
            rows: [
              { label: 'Job ID at the source', value: job.sourceId },
              { label: 'Posted at the source', value: detailDate(job.sourcePostedAt, true) },
              {
                label: 'Source gave the experience',
                value: detailYesNo(job.experienceKnown),
              },
              { label: 'Source gave the job type', value: detailYesNo(job.jobTypeKnown) },
              {
                label: 'Warehouse record',
                value: job.externalLinkId ? (
                  <Link
                    href={ROUTES.SUPER_ADMIN.XJ_RECORD(job.externalLinkId)}
                    className={linkClass}
                  >
                    Open the record
                  </Link>
                ) : null,
              },
              { label: 'At its source', value: detailLink(job.externalSourceUrl), wide: true },
            ],
          },
        ]
      : []),
  ];

  return (
    <DetailsCard
      title="Posting record"
      icon={<ClipboardList className="h-5 w-5" />}
      description="The job's record beyond what's shown above. Empty fields say Not provided."
      groups={groups}
    />
  );
}
