/**
 * Recruiter contact for candidates: three surfaces, one rule for who the
 * recruiter is.
 *
 *  1. Recruiter contact. Name, designation, email and phone, inside the
 *     candidate's OWN application once the employer moves them to SHORTLISTED
 *     or further, for candidates on a paid plan (`feature.recruiter_contact`).
 *     A free candidate is told the contact is there (`recruiterContactLocked`)
 *     but gets none of it. Company switch: `shareContactWithShortlisted`.
 *  2. Hiring team. Name and designation only, on the job page, as a trust
 *     signal ("Posted by Priya Sharma, HR Manager"). Free for everyone.
 *     Company switch: `showHiringTeam`.
 *  3. Call HR / WhatsApp HR. The recruiter's phone, revealed on request to a
 *     logged-in candidate on a paid plan (`feature.direct_hr_contact`), on
 *     walk-in, urgent or entry-level jobs whose employer switched it on
 *     (`JobPost.allowDirectHrContact`). Each reveal is logged and rate-limited.
 *     The number itself is never part of a job payload.
 *
 * The recruiter is the job's own contact person when one is set, otherwise the
 * company contact. Confidential postings expose none of it, and none of it is
 * ever put into a notification (in-app, push, email or WhatsApp).
 */
import {
  ApplicationStatus,
  ApplyMethod,
  EducationLevel,
  JobStatus,
  UrgencyLevel,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { AuditService } from './audit.service';
import { getActiveEntitlementsForUser } from './entitlement.service';
import { toE164 } from '../utils/phone';

/** Candidate Premium feature: the recruiter contact in a moved-forward application. */
export const RECRUITER_CONTACT_FEATURE = 'feature.recruiter_contact';
/** Candidate Premium feature: the "Call HR / WhatsApp HR" number reveal. */
export const DIRECT_HR_CONTACT_FEATURE = 'feature.direct_hr_contact';

/** Company fields the rules read. Nullable throughout: callers pass partial rows. */
export interface RecruiterCompanyFields {
  contactPersonName?: string | null;
  contactPersonDesignation?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  showHiringTeam?: boolean | null;
  shareContactWithShortlisted?: boolean | null;
}

/** Job fields the rules read, with the posting company's. */
export interface RecruiterJobFields {
  isConfidential?: boolean | null;
  contactPerson?: string | null;
  contactPersonDesignation?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  allowDirectHrContact?: boolean | null;
  isWalkIn?: boolean | null;
  applyMethod?: string | null;
  urgencyLevel?: string | null;
  educationRequired?: string | null;
  company?: RecruiterCompanyFields | null;
}

/** Name and designation, as shown under "Hiring team". */
export interface HiringTeamMember {
  name: string;
  designation: string | null;
}

/** What a shortlisted candidate sees in their application. */
export interface RecruiterContact {
  name: string | null;
  designation: string | null;
  email: string | null;
  /** As the employer entered it, for display. */
  phone: string | null;
  /** For tel: links; null when there is no phone or it cannot be resolved. */
  phoneE164: string | null;
  /** Digits for wa.me links; null when there is no phone or it cannot be resolved. */
  whatsappNumber: string | null;
}

/** The number a "Call HR / WhatsApp HR" press reveals. */
export interface HrContactReveal {
  name: string | null;
  designation: string | null;
  /** As the employer entered it, for display. */
  phone: string;
  /** For tel: links; null when the number cannot be resolved to E.164. */
  phoneE164: string | null;
  /** Digits for wa.me links; null when the number cannot be resolved. */
  whatsappNumber: string | null;
}

/**
 * The company half of what the rules read. Spread into a job query's company
 * select, then strip the fields from the payload (`stripJobContacts` does).
 */
export const RECRUITER_COMPANY_SELECT = {
  contactPersonName: true,
  contactPersonDesignation: true,
  contactEmail: true,
  contactPhone: true,
  showHiringTeam: true,
  shareContactWithShortlisted: true,
} satisfies Prisma.CompanyProfileSelect;

/** Application statuses at which the candidate sees the recruiter's contact. */
export const RECRUITER_CONTACT_STATUSES: ReadonlySet<ApplicationStatus> = new Set([
  ApplicationStatus.SHORTLISTED,
  ApplicationStatus.SELECTED,
  ApplicationStatus.INTERVIEW_SCHEDULED,
  ApplicationStatus.OFFERED,
  ApplicationStatus.HIRED,
]);

/** Minimum education that marks a posting as entry-level (blue-collar). */
const ENTRY_LEVEL_EDUCATION: ReadonlySet<string> = new Set([
  EducationLevel.TENTH,
  EducationLevel.TWELFTH,
  EducationLevel.DIPLOMA,
]);

/** Distinct jobs a candidate may reveal an HR number for in 24 hours. */
export const HR_CONTACT_DAILY_LIMIT = 20;

/** AuditLog action of a reveal; the daily cap counts these rows. */
const HR_CONTACT_REVEAL_ACTION = 'JOB_HR_CONTACT_REVEALED';

const clean = (value?: string | null): string | null => value?.trim() || null;

/** The job's own contact person when set, otherwise the company contact. */
export function resolveRecruiter(job: RecruiterJobFields): HiringTeamMember | null {
  const jobName = clean(job.contactPerson);
  if (jobName) return { name: jobName, designation: clean(job.contactPersonDesignation) };
  const companyName = clean(job.company?.contactPersonName);
  if (companyName) {
    return { name: companyName, designation: clean(job.company?.contactPersonDesignation) };
  }
  return null;
}

function recruiterPhone(job: RecruiterJobFields): string | null {
  return clean(job.contactPhone) ?? clean(job.company?.contactPhone);
}

function recruiterEmail(job: RecruiterJobFields): string | null {
  return clean(job.contactEmail) ?? clean(job.company?.contactEmail);
}

/** The job page's "Hiring team", or null when it is hidden. */
export function hiringTeamFor(job: RecruiterJobFields): HiringTeamMember | null {
  // `!== true` fails closed: a query that did not select the switch hides it.
  if (job.isConfidential || job.company?.showHiringTeam !== true) return null;
  return resolveRecruiter(job);
}

/** Walk-in, urgent or immediate, or entry-level (10th / 12th / Diploma) jobs. */
export function isDirectHrEligible(job: RecruiterJobFields): boolean {
  return (
    job.isWalkIn === true ||
    job.applyMethod === ApplyMethod.WALK_IN ||
    job.urgencyLevel === UrgencyLevel.URGENT ||
    job.urgencyLevel === UrgencyLevel.IMMEDIATE ||
    (job.educationRequired != null && ENTRY_LEVEL_EDUCATION.has(job.educationRequired))
  );
}

/** Whether the job offers "Call HR / WhatsApp HR". Says nothing of the number. */
export function directHrContactAvailable(job: RecruiterJobFields): boolean {
  return (
    job.allowDirectHrContact === true &&
    !job.isConfidential &&
    isDirectHrEligible(job) &&
    recruiterPhone(job) !== null
  );
}

/** The recruiter contact a candidate sees in their application, or null. */
export function recruiterContactFor(
  status: ApplicationStatus,
  job: RecruiterJobFields
): RecruiterContact | null {
  if (!RECRUITER_CONTACT_STATUSES.has(status)) return null;
  if (job.isConfidential || job.company?.shareContactWithShortlisted !== true) return null;
  const person = resolveRecruiter(job);
  const email = recruiterEmail(job);
  const phone = recruiterPhone(job);
  if (!person && !email && !phone) return null;
  const phoneE164 = toE164(phone);
  return {
    name: person?.name ?? null,
    designation: person?.designation ?? null,
    email,
    phone,
    phoneE164,
    whatsappNumber: phoneE164 ? phoneE164.slice(1) : null,
  };
}

/** What a candidate's own application carries about the recruiter's contact. */
export interface CandidateRecruiterContact {
  /** The contact, for a candidate on a paid plan; null otherwise. */
  recruiterContact: RecruiterContact | null;
  /** True when a contact is there but the candidate's plan doesn't include it. */
  recruiterContactLocked: boolean;
}

/**
 * The recruiter contact for one of a candidate's applications. A separate read
 * on purpose: the application query is shared with employers and admins, and
 * the company's contact must not ride along into their payloads. A free
 * candidate learns only that the contact exists, which drives the upgrade
 * prompt; none of the details leave the server.
 */
export async function loadRecruiterContactForCandidate(
  userId: string,
  jobId: string,
  status: ApplicationStatus
): Promise<CandidateRecruiterContact> {
  const none: CandidateRecruiterContact = { recruiterContact: null, recruiterContactLocked: false };
  if (!RECRUITER_CONTACT_STATUSES.has(status)) return none;
  const job = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: {
      isConfidential: true,
      contactPerson: true,
      contactPersonDesignation: true,
      contactEmail: true,
      contactPhone: true,
      company: { select: RECRUITER_COMPANY_SELECT },
    },
  });
  const contact = job ? recruiterContactFor(status, job) : null;
  if (!contact) return none;

  const { features } = await getActiveEntitlementsForUser(userId);
  return features[RECRUITER_CONTACT_FEATURE]
    ? { recruiterContact: contact, recruiterContactLocked: false }
    : { recruiterContact: null, recruiterContactLocked: true };
}

/**
 * Reveal the HR number of a "Call HR / WhatsApp HR" job to a candidate.
 *
 * The route has already checked the role, the paid plan and the burst limit.
 * This checks the job's switch and eligibility and the daily cap, then logs
 * the reveal BEFORE the number leaves the server: if the log cannot be written,
 * the reveal fails.
 */
export async function revealHrContact(args: {
  userId: string;
  jobId: string;
  channel: 'CALL' | 'WHATSAPP';
  ipAddress?: string;
  userAgent?: string;
}): Promise<HrContactReveal> {
  const job = await prisma.jobPost.findUnique({
    where: { id: args.jobId },
    select: {
      id: true,
      status: true,
      isConfidential: true,
      contactPerson: true,
      contactPersonDesignation: true,
      contactPhone: true,
      allowDirectHrContact: true,
      isWalkIn: true,
      applyMethod: true,
      urgencyLevel: true,
      educationRequired: true,
      company: { select: { userId: true, ...RECRUITER_COMPANY_SELECT } },
    },
  });
  if (!job || job.status !== JobStatus.OPEN) throw new AppError('Job not found', 404);

  const phone = recruiterPhone(job);
  if (!phone || !directHrContactAvailable(job)) {
    throw new AppError('HR contact is not available for this job', 400, 'HR_CONTACT_UNAVAILABLE');
  }

  // The cap counts DISTINCT jobs: reopening a number already revealed today is
  // free, though still logged.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const revealedToday = await prisma.auditLog.findMany({
    where: {
      performedBy: args.userId,
      action: HR_CONTACT_REVEAL_ACTION,
      createdAt: { gte: since },
    },
    select: { entityId: true },
    distinct: ['entityId'],
  });
  const alreadyRevealed = revealedToday.some((row) => row.entityId === job.id);
  if (!alreadyRevealed && revealedToday.length >= HR_CONTACT_DAILY_LIMIT) {
    // 403, not 429: the frontend's API client retries every 429 after a pause,
    // which would only delay a limit that lasts until tomorrow.
    throw new AppError(
      `You can view up to ${HR_CONTACT_DAILY_LIMIT} HR numbers a day. Please try again tomorrow.`,
      403,
      'HR_CONTACT_DAILY_LIMIT'
    );
  }

  await AuditService.log(
    {
      action: HR_CONTACT_REVEAL_ACTION,
      entity: 'JobPost',
      entityId: job.id,
      performedBy: args.userId,
      // Which job and which button, never the number itself.
      details: { channel: args.channel, companyUserId: job.company.userId },
      ipAddress: args.ipAddress,
      userAgent: args.userAgent,
    },
    { throwOnError: true }
  );

  const person = resolveRecruiter(job);
  const phoneE164 = toE164(phone);
  return {
    name: person?.name ?? null,
    designation: person?.designation ?? null,
    phone,
    phoneE164,
    whatsappNumber: phoneE164 ? phoneE164.slice(1) : null,
  };
}
