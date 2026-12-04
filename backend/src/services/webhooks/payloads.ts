import type { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import {
  applicationDashboardUrl,
  candidateDashboardUrl,
  companyPublicUrl,
  cvLink,
  jobDashboardUrl,
  jobPublicUrl,
} from './links';
import { benefitGroupOf, benefitName, jobOwnBenefitItems } from '../benefits-catalog';

/**
 * What webhook messages and the integrations API say about a job, an
 * application and a candidate (11 Nov 2026). One shape for both, so an
 * integration can fetch exactly what an event announced.
 *
 * A company sees what its dashboard shows it, no more:
 *   - its own jobs in full (the salary too, whether shown publicly or not);
 *   - a candidate only while the company may open them
 *     (candidate-visibility.ts: they applied, or they're open to it); else
 *     `candidate` is null;
 *   - contact details and the CV only under the contact paywall
 *     (cv-unlock.service: they applied to its jobs, it unlocked them, Assisted
 *     Hiring delivered them, or an unlimited plan); else null.
 */

export const JOB_SELECT = {
  id: true,
  companyId: true,
  title: true,
  status: true,
  type: true,
  workMode: true,
  location: true,
  additionalLocations: true,
  experienceMin: true,
  experienceMax: true,
  salaryMin: true,
  salaryMax: true,
  currency: true,
  salaryType: true,
  salaryDisclosed: true,
  numberOfOpenings: true,
  referenceCode: true,
  isConfidential: true,
  publishedAt: true,
  expiresAt: true,
  applicationDeadline: true,
  closedAt: true,
  closedReason: true,
  slug: true,
  publicSearchable: true,
  origin: true,
  createdAt: true,
  updatedAt: true,
  // The job fields and offer of 28 Nov 2026 (docs/benefits-and-job-fields)
  role: true,
  summary: true,
  keyTechnicalSkills: true,
  preferredSkillsText: true,
  benefitItems: true,
  jobPerks: true,
  accommodationProvided: true,
  relocationAssistance: true,
} satisfies Prisma.JobPostSelect;

export type JobRow = Prisma.JobPostGetPayload<{ select: typeof JOB_SELECT }>;

const CANDIDATE_SELECT = {
  id: true,
  userId: true,
  headline: true,
  currentRole: true,
  currentCompany: true,
  currentLocation: true,
  experienceYears: true,
  skills: true,
  phone: true,
  resume: true,
  user: { select: { firstName: true, lastName: true, email: true, mobileNumber: true } },
} satisfies Prisma.CandidateProfileSelect;

export const APPLICATION_SELECT = {
  id: true,
  status: true,
  source: true,
  appliedAt: true,
  updatedAt: true,
  rejectionReason: true,
  resumeSnapshot: true,
  jobId: true,
  job: { select: JOB_SELECT },
  candidate: { select: CANDIDATE_SELECT },
} satisfies Prisma.JobApplicationSelect;

export type ApplicationRow = Prisma.JobApplicationGetPayload<{
  select: typeof APPLICATION_SELECT;
}>;

const num = (v: Prisma.Decimal | number | null | undefined) =>
  v === null || v === undefined ? null : Number(v);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

const LIVE_ONCE = new Set(['OPEN', 'PAUSED', 'CLOSED', 'EXPIRED']);

/** A job as messages and the API show it to its own company. */
export function serializeJob(job: JobRow): Record<string, unknown> {
  const locations = [
    ...new Set([job.location, ...(job.additionalLocations ?? [])].filter(Boolean)),
  ];
  return {
    id: job.id,
    title: job.title,
    status: job.status,
    type: job.type,
    workMode: job.workMode,
    location: job.location,
    locations,
    experience: { min: job.experienceMin, max: job.experienceMax },
    salary: {
      min: num(job.salaryMin),
      max: num(job.salaryMax),
      currency: job.currency,
      period: job.salaryType,
      disclosed: job.salaryDisclosed,
    },
    openings: job.numberOfOpenings,
    reference: job.referenceCode,
    role: job.role ?? null,
    summary: job.summary ?? null,
    // Rich text (HTML), as the job page shows it
    keyTechnicalSkills: job.keyTechnicalSkills ?? null,
    preferredSkillsText: job.preferredSkillsText ?? null,
    // What the job offers (its own list, services/benefits-catalog.ts):
    // catalogue items by key, the company's own items as "custom"
    benefits: jobOwnBenefitItems(job).map((item) => ({
      key: item.key,
      name: benefitName(item),
      group: benefitGroupOf(item) ?? null,
      note: item.note ?? null,
    })),
    confidential: job.isConfidential,
    origin: job.origin,
    // A draft (or one waiting for review) hasn't gone live yet
    postedAt: LIVE_ONCE.has(job.status) ? iso(job.publishedAt) : null,
    expiresAt: iso(job.expiresAt),
    applicationDeadline: iso(job.applicationDeadline),
    closedAt: iso(job.closedAt),
    closedReason: job.closedReason,
    createdAt: iso(job.createdAt),
    updatedAt: iso(job.updatedAt),
    url: jobPublicUrl(job),
    dashboardUrl: jobDashboardUrl(job.id),
  };
}

/** Where an application came from: the candidate, or the company itself (CV database). */
function applicationSource(source: string | null): string {
  if (!source) return 'CANDIDATE';
  return source;
}

/** An application (without its job and candidate). */
export function serializeApplication(
  app: Pick<
    ApplicationRow,
    'id' | 'status' | 'source' | 'appliedAt' | 'updatedAt' | 'rejectionReason'
  >,
  extra: { previousStatus?: string | null } = {}
): Record<string, unknown> {
  return {
    id: app.id,
    status: app.status,
    previousStatus: extra.previousStatus ?? null,
    source: applicationSource(app.source),
    appliedAt: iso(app.appliedAt),
    updatedAt: iso(app.updatedAt),
    rejectionReason: app.rejectionReason ?? null,
    dashboardUrl: applicationDashboardUrl(app.id),
  };
}

export interface ViewerScope {
  companyId: string;
  /** The company's owner: visibility and the paywall are the company's */
  ownerUserId: string;
}

/**
 * Which of these candidates the company may open, and whose contact it may
 * see, in two queries for a whole page.
 */
export async function candidateAccess(
  scope: ViewerScope,
  candidateUserIds: string[]
): Promise<{ open: Set<string>; contact: Set<string>; anonymous?: Map<string, string> }> {
  const ids = [...new Set(candidateUserIds.filter(Boolean))];
  if (ids.length === 0) return { open: new Set(), contact: new Set() };
  const [{ candidatesOpenTo }, { getContactVisibilitySet }, { hiddenCandidates }] =
    await Promise.all([
      import('../candidate-visibility'),
      import('../cv-unlock.service'),
      import('../anonymous-profile.service'),
    ]);
  const [open, visibility, hidden] = await Promise.all([
    candidatesOpenTo(scope.ownerUserId, ids),
    getContactVisibilitySet(scope.ownerUserId, ids),
    // Anonymous candidates the company may not see (anonymous-profile.service.ts)
    hiddenCandidates(scope.ownerUserId, ids),
  ]);
  const contact = visibility.all ? new Set(ids) : visibility.visible;
  const anonymous = new Map([...hidden].map(([id, h]) => [id, h.label]));
  return { open, contact, anonymous };
}

type CandidateRow = Prisma.CandidateProfileGetPayload<{ select: typeof CANDIDATE_SELECT }>;

/** A candidate as the company may see them; null when it may not open them. */
export function serializeCandidate(
  candidate: CandidateRow,
  access: { open: Set<string>; contact: Set<string>; anonymous?: Map<string, string> },
  cv: { applicationId: string; companyId: string; hasCv: boolean } | null
): Record<string, unknown> | null {
  if (!access.open.has(candidate.userId)) return null;
  // Anonymous to the company: the stand-in, no company, contact or CV
  const anonymousLabel = access.anonymous?.get(candidate.userId) ?? null;
  const contactVisible = !anonymousLabel && access.contact.has(candidate.userId);
  const name = anonymousLabel
    ? anonymousLabel
    : [candidate.user?.firstName, candidate.user?.lastName].filter(Boolean).join(' ');
  return {
    id: candidate.id,
    name: name || null,
    ...(anonymousLabel ? { anonymous: true } : {}),
    headline: anonymousLabel ? null : (candidate.headline ?? null),
    currentRole: candidate.currentRole ?? null,
    currentCompany: anonymousLabel ? null : (candidate.currentCompany ?? null),
    location: candidate.currentLocation ?? null,
    experienceYears: candidate.experienceYears ?? null,
    skills: (candidate.skills ?? []).slice(0, 30),
    contact: contactVisible
      ? {
          email: candidate.user?.email ?? null,
          phone: candidate.phone ?? candidate.user?.mobileNumber ?? null,
        }
      : null,
    // The CV goes with the contact (it holds the same details)
    cv: contactVisible && cv?.hasCv ? cvLink(cv.applicationId, cv.companyId) : null,
    profileUrl: candidateDashboardUrl(candidate.id),
  };
}

/** Applications with their job and candidate, as one company may see them. */
export async function serializeApplications(
  rows: ApplicationRow[],
  scope: ViewerScope,
  extra: Map<string, { previousStatus?: string | null }> = new Map()
): Promise<Array<Record<string, unknown>>> {
  const access = await candidateAccess(
    scope,
    rows.map((r) => r.candidate.userId)
  );
  return rows.map((row) => ({
    application: serializeApplication(row, extra.get(row.id) ?? {}),
    job: serializeJob(row.job),
    candidate: serializeCandidate(row.candidate, access, {
      applicationId: row.id,
      companyId: scope.companyId,
      hasCv: Boolean(row.resumeSnapshot || row.candidate.resume),
    }),
  }));
}

/** The company's owner for visibility (null for a company with no owner yet). */
export async function scopeOfCompany(companyId: string): Promise<ViewerScope | null> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: { id: true, userId: true },
  });
  return company?.userId ? { companyId: company.id, ownerUserId: company.userId } : null;
}

/** One application's message data, as its company sees it; null when gone. */
export async function applicationData(
  applicationId: string,
  extra: { previousStatus?: string | null } = {}
): Promise<{ companyId: string; data: Record<string, unknown> } | null> {
  const row = await prisma.jobApplication.findUnique({
    where: { id: applicationId },
    select: APPLICATION_SELECT,
  });
  if (!row) return null;
  const scope = await scopeOfCompany(row.job.companyId);
  if (!scope) return null;
  const [data] = await serializeApplications([row], scope, new Map([[row.id, extra]]));
  return { companyId: row.job.companyId, data };
}

/** One job's message data; null when gone. */
export async function jobData(
  jobId: string,
  extra: Record<string, unknown> = {}
): Promise<{ companyId: string; data: Record<string, unknown> } | null> {
  const job = await prisma.jobPost.findUnique({ where: { id: jobId }, select: JOB_SELECT });
  if (!job) return null;
  return { companyId: job.companyId, data: { job: serializeJob(job), ...extra } };
}

/** The company as company events show it. */
export async function companyData(companyId: string): Promise<Record<string, unknown> | null> {
  const company = await prisma.companyProfile.findUnique({
    where: { id: companyId },
    select: {
      id: true,
      companyName: true,
      slug: true,
      isVerified: true,
      publicSearchable: true,
    },
  });
  if (!company) return null;
  return {
    id: company.id,
    name: company.companyName,
    slug: company.slug,
    isVerified: company.isVerified,
    url: company.publicSearchable ? companyPublicUrl(company.slug) : null,
  };
}

/** A person (team member or staff) by name, for "updated by" and "unlocked by". */
export async function personRef(
  userId: string | null | undefined
): Promise<{ id: string; name: string | null } | null> {
  if (!userId) return null;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, firstName: true, lastName: true, role: true },
  });
  if (!user) return null;
  // Staff act as "Hire Adda", never by name
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
    return { id: 'hire-adda', name: 'Hire Adda' };
  }
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  return { id: user.id, name: name || null };
}
