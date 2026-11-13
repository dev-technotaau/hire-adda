import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { listOrderBy } from '../../utils/list-sort';
import { countsBy, pageArgs, paged, tableFile, tableSort } from './util';

/**
 * Applicants (External Jobs → Applicants, 9 Nov 2026): who went to apply on
 * an employer's site through us, newest first. Guests with the details they
 * gave on the apply form, candidates from their account (ingest/apply-leads.ts).
 * Contact details: the page needs `external_jobs.applicants.view`, the export
 * `.export`, and every view is in the audit trail as a staff read.
 */

export const applicantFilterSchema = z.object({
  kind: z.enum(['GUEST', 'CANDIDATE']).optional(),
  /** Name, email, mobile number or location, or the job's title or company */
  q: z.string().trim().max(200).optional(),
  jobPostId: z.string().uuid().optional(),
  sourceId: z.string().uuid().optional(),
  /** The last click on or after / before */
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

type ApplicantFilters = z.infer<typeof applicantFilterSchema>;

/** Everything but the Guest / Candidate tab, which the counts are split by. */
function scopeOf(f: ApplicantFilters): Prisma.ExternalApplyLeadWhereInput {
  const and: Prisma.ExternalApplyLeadWhereInput[] = [];
  if (f.jobPostId) and.push({ jobPostId: f.jobPostId });
  if (f.sourceId) and.push({ jobPost: { sourceId: f.sourceId } });
  if (f.from || f.to) {
    and.push({ lastAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } });
  }
  if (f.q) {
    // A number as typed ("98765 43210", "+91-98765…") against the E.164 kept
    const digits = f.q.replace(/[^\d+]/g, '');
    and.push({
      OR: [
        { name: { contains: f.q, mode: 'insensitive' } },
        { email: { contains: f.q.toLowerCase() } },
        ...(digits.replace('+', '').length >= 4 ? [{ mobileNumber: { contains: digits } }] : []),
        { location: { contains: f.q, mode: 'insensitive' } },
        { jobPost: { title: { contains: f.q, mode: 'insensitive' } } },
        { jobPost: { company: { companyName: { contains: f.q, mode: 'insensitive' } } } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

const SELECT = {
  id: true,
  kind: true,
  userId: true,
  name: true,
  email: true,
  mobileNumber: true,
  location: true,
  surface: true,
  clicks: true,
  firstAt: true,
  lastAt: true,
  jobPost: {
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      company: { select: { id: true, companyName: true, slug: true } },
      source: { select: { id: true, key: true, displayName: true } },
    },
  },
} satisfies Prisma.ExternalApplyLeadSelect;

export async function listApplicants(f: ApplicantFilters) {
  const p = pageArgs(f);
  const scope = scopeOf(f);
  const where: Prisma.ExternalApplyLeadWhereInput = {
    ...scope,
    ...(f.kind ? { kind: f.kind } : {}),
  };
  // A column picked in the table header, else the latest click first
  const orderBy = listOrderBy<Prisma.ExternalApplyLeadOrderByWithRelationInput>(
    tableSort(f),
    {
      name: (o) => ({ name: o }),
      email: (o) => ({ email: o }),
      mobile: (o) => ({ mobileNumber: { sort: o, nulls: 'last' } }),
      location: (o) => ({ location: { sort: o, nulls: 'last' } }),
      kind: (o) => ({ kind: o }),
      job: (o) => ({ jobPost: { title: o } }),
      clicks: (o) => ({ clicks: o }),
      firstAt: (o) => ({ firstAt: o }),
      lastAt: (o) => ({ lastAt: o }),
    },
    { lastAt: 'desc' },
    (o) => ({ id: o })
  );
  const [rows, total, byKind] = await Promise.all([
    prisma.externalApplyLead.findMany({
      where,
      orderBy,
      skip: p.skip,
      take: p.take,
      select: SELECT,
    }),
    prisma.externalApplyLead.count({ where }),
    prisma.externalApplyLead.groupBy({
      by: ['kind'],
      where: scope,
      _count: { _all: true },
      orderBy: { kind: 'asc' },
    }),
  ]);
  return { ...paged(rows, total, p), counts: countsBy(byKind, 'kind') };
}

const EXPORT_COLUMNS = [
  'lastClick',
  'firstClick',
  'type',
  'name',
  'email',
  'mobile',
  'location',
  'job',
  'company',
  'source',
  'clicks',
  'from',
];

/** The list as a file, as filtered (up to 20,000 rows, the latest first). */
export async function exportApplicants(f: ApplicantFilters, format: 'csv' | 'xlsx') {
  const rows = await prisma.externalApplyLead.findMany({
    where: { ...scopeOf(f), ...(f.kind ? { kind: f.kind } : {}) },
    orderBy: [{ lastAt: 'desc' }, { id: 'asc' }],
    take: 20_000,
    select: SELECT,
  });
  return tableFile(
    EXPORT_COLUMNS,
    rows.map((r) => ({
      lastClick: r.lastAt.toISOString(),
      firstClick: r.firstAt.toISOString(),
      type: r.kind === 'CANDIDATE' ? 'Candidate' : 'Guest',
      name: r.name,
      email: r.email,
      mobile: r.mobileNumber ?? '',
      location: r.location ?? '',
      job: r.jobPost.title,
      company: r.jobPost.company?.companyName ?? '',
      source: r.jobPost.source?.displayName ?? r.jobPost.source?.key ?? '',
      clicks: r.clicks,
      from: r.surface ?? '',
    })),
    format,
    'Applicants'
  );
}
