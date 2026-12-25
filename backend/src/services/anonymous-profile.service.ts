import {
  ConnectRequestStatus,
  NotificationType,
  TeamMemberStatus,
  type Prisma,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError, NotFoundError } from '../exceptions';
import { holdsStageFeature } from '../config/stage-features';
import { roleSearchText } from '../matching/vocabulary';
import { CANDIDATE_MADE } from './application-origin';
import { careerStage, type CareerStageInput } from './career-stage';
import { companyAccessWhere, findAccessibleCompany } from './employer-context.service';
import { stageFeatureOn } from './stage-settings.service';

/**
 * The anonymous profile
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md EP4 and §9.4 (27 Nov 2026).
 * A candidate on Candidate Premium can be anonymous to employers: they see
 * the experience, skills, city and education, never the name, photo, current
 * company, contact details or the CV file, until the candidate accepts their
 * request to connect.
 *
 * The rules:
 *  - For experienced candidates (career-stage.ts, the stage the whole site
 *    reads): a fresher isn't shown it and can't turn it on, plan or not, and
 *    staff can't turn it on for one. It hides a search from a current
 *    employer; a fresher it would only hide from the employers who'd hire
 *    them. Someone who had it on before they became a fresher keeps it
 *    (turning it off for them would show who they are): they can turn it off,
 *    not on again, and answer their requests either way. Until 30 Nov 2026
 *    only the plan and the site's switch were checked.
 *  - Employers only. Staff (super admin, admin, Assisted Hiring and CV
 *    specialists, any staff role) always see everything: every caller here
 *    is an employer path, and staff paths never call it.
 *  - Nobody loses a right they had. An employer sees the candidate as before
 *    when the candidate applied to one of its jobs (applying is consent), or
 *    when, before they turned anonymity on, the company unlocked or saved them.
 *  - Assisted Hiring isn't affected (the owner, 28 Nov 2026): Hire Adda's team
 *    delivers those profiles, so the company sees them in full there, and a
 *    delivery (whenever it was) opens the candidate to that company
 *    everywhere, as an application does.
 *  - An employer who may not see them asks to connect instead of unlocking.
 *    No credit is spent until the candidate accepts; then the unlock happens
 *    as usual, from the company's own credits. A decline spends nothing.
 *  - Per company: everyone working there (owner and team) shares what the
 *    company may see, as with unlocks.
 *  - The name never matches an employer's search (the index leaves it out:
 *    search.service candidateDocument) and cards show a stand-in
 *    ("Senior Data Analyst · 6 years · Retail · Pune").
 *  - Turning it off restores everything at once; turning it on hides the
 *    candidate from new employers at once. It never turns off by itself: a
 *    lapsed plan doesn't expose anyone (they can't turn it on again without it).
 */

export const ANONYMOUS_CODE = 'ANONYMOUS_CANDIDATE';
const MESSAGE_MAX = 500;
/** After a candidate declines, how long before the same company can ask again */
export const ASK_AGAIN_AFTER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * A company's requests, so candidates aren't flooded: new ones in a day, and
 * ones waiting for an answer at once (withdrawing one makes room)
 */
export const MAX_REQUESTS_PER_DAY = 50;
export const MAX_PENDING_REQUESTS = 200;

// ── Who sees whom ─────────────────────────────────────────────────────

interface AnonymousRow {
  id: string;
  userId: string;
  anonymousSince: Date | null;
}

/** The users working in the employer's company (owner and active team), or just them. */
async function companyUsers(
  employerUserId: string
): Promise<{ companyId: string | null; userIds: string[] }> {
  const company = await findAccessibleCompany(employerUserId, {
    id: true,
    userId: true,
    teamMembers: { where: { status: TeamMemberStatus.ACTIVE }, select: { userId: true } },
  });
  if (!company) return { companyId: null, userIds: [employerUserId] };
  const ids = new Set<string>([employerUserId]);
  if (company.userId) ids.add(company.userId);
  for (const m of company.teamMembers ?? []) if (m.userId) ids.add(m.userId);
  return { companyId: company.id, userIds: [...ids] };
}

/**
 * Of these candidates (user ids or profile ids), the user ids whose identity
 * this employer may not see. Empty for any candidate who isn't anonymous.
 * Fails closed: when the check can't be made, every anonymous one is hidden.
 */
export async function identityHiddenFrom(
  employerUserId: string,
  candidateIds: string[]
): Promise<Set<string>> {
  const ids = [...new Set(candidateIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const anon: AnonymousRow[] = await prisma.candidateProfile.findMany({
    where: { anonymousToEmployers: true, OR: [{ userId: { in: ids } }, { id: { in: ids } }] },
    select: { id: true, userId: true, anonymousSince: true },
  });
  if (!anon.length) return new Set();
  const hidden = new Set(anon.map((a) => a.userId));
  try {
    const { companyId, userIds } = await companyUsers(employerUserId);
    const anonUserIds = anon.map((a) => a.userId);
    const since = new Map(anon.map((a) => [a.userId, a.anonymousSince]));
    const before = (userId: string, at: Date | null | undefined) => {
      const s = since.get(userId);
      return Boolean(at && (!s || at.getTime() < s.getTime()));
    };
    const { resolveBillingUserId } = await import('./entitlement.service');
    const billingUserId = await resolveBillingUserId(employerUserId);
    const [applied, accepted, unlocks, saved, delivered] = await Promise.all([
      // Applying is consent: their own application to any of the company's jobs
      prisma.jobApplication.findMany({
        where: {
          candidate: { userId: { in: anonUserIds } },
          job: { company: companyAccessWhere(employerUserId) },
          ...CANDIDATE_MADE,
        },
        select: { candidate: { select: { userId: true } } },
        distinct: ['candidateId'],
      }),
      companyId
        ? prisma.candidateConnectRequest.findMany({
            where: {
              companyId,
              candidateUserId: { in: anonUserIds },
              status: ConnectRequestStatus.ACCEPTED,
            },
            select: { candidateUserId: true },
          })
        : Promise.resolve([]),
      // The company's unlocks (any of its people, or its credit pool)
      prisma.resourceLedger.findMany({
        where: {
          refType: 'CV_UNLOCK',
          reason: 'CONSUME',
          refId: { in: anonUserIds },
          OR: [
            { userId: { in: userIds } },
            { entitlementResource: { entitlement: { userId: billingUserId } } },
          ],
        },
        select: { refId: true, createdAt: true },
      }),
      prisma.savedCandidate.findMany({
        where: { employerId: { in: userIds }, candidateId: { in: anonUserIds } },
        select: { candidateId: true, savedAt: true },
      }),
      prisma.assistedHiringMatchedProfile.findMany({
        where: {
          candidateUserId: { in: anonUserIds },
          deliveredAt: { not: null },
          request: {
            OR: [
              { company: companyAccessWhere(employerUserId) },
              { companyId: null, employerId: employerUserId },
            ],
          },
        },
        select: { candidateUserId: true, deliveredAt: true },
      }),
    ]);
    for (const a of applied) hidden.delete(a.candidate.userId);
    for (const r of accepted) hidden.delete(r.candidateUserId);
    for (const u of unlocks) if (u.refId && before(u.refId, u.createdAt)) hidden.delete(u.refId);
    for (const s of saved) if (before(s.candidateId, s.savedAt)) hidden.delete(s.candidateId);
    // Delivered by Hire Adda's team, whenever: the company has their profile
    for (const d of delivered) if (d.candidateUserId) hidden.delete(d.candidateUserId);
  } catch (err) {
    logger.warn('Anonymous profile: access check failed, keeping them anonymous', {
      employerUserId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return hidden;
}

/** One candidate: whether this employer may see who they are. */
export async function identityOpenTo(
  employerUserId: string,
  candidateId: string
): Promise<boolean> {
  return !(await identityHiddenFrom(employerUserId, [candidateId])).size;
}

/** Refuse what would show an anonymous candidate (their contact, their CV): 409, ask to connect. */
export async function assertIdentityOpen(
  employerUserId: string,
  candidateId: string
): Promise<void> {
  if (!(await identityOpenTo(employerUserId, candidateId))) {
    throw new AppError(
      'This candidate is anonymous. Ask to connect: once they accept, you can unlock them as usual.',
      409,
      ANONYMOUS_CODE
    );
  }
}

// ── What employers see instead ────────────────────────────────────────

export interface StandInSource {
  headline?: string | null;
  currentRole?: string | null;
  /** Kept out of the label ("SDE-2 @ Amazon" reads "SDE-2") */
  currentCompany?: string | null;
  experienceYears?: number | null;
  totalExperienceMonths?: number | null;
  currentIndustry?: string | null;
  city?: string | null;
  currentLocation?: string | null;
  experienceLevel?: string | null;
}

/** "Senior Data Analyst · 6 years · Retail · Pune": who they are without their name. */
export function standInLabel(p: StandInSource): string {
  const company = p.currentCompany?.trim().toLowerCase() || null;
  // The role alone: never "at <company>" or "@ <company>", nor the company's name
  const roleOf = (text: string | null | undefined) => {
    const role = roleSearchText(text)
      .split(/\s*@\s*|\s+at\s+/i)[0]
      .trim();
    if (!role) return '';
    if (company && company.length >= 2 && role.toLowerCase().includes(company)) return '';
    return role;
  };
  const role =
    roleOf(p.currentRole) ||
    roleOf(p.headline) ||
    (p.experienceLevel === 'FRESHER' ? 'Fresher' : 'Candidate');
  const years =
    p.experienceYears && p.experienceYears > 0
      ? Math.round(p.experienceYears)
      : p.totalExperienceMonths
        ? Math.round(p.totalExperienceMonths / 12)
        : 0;
  const place = (p.city || p.currentLocation?.split(',')[0] || '').trim();
  return [
    role,
    years > 0 ? `${years} year${years === 1 ? '' : 's'}` : null,
    p.currentIndustry?.trim() || null,
    place || null,
  ]
    .filter(Boolean)
    .join(' · ');
}

type AnyRow = Record<string, unknown>;

/** A company's name taken out of free text ("Senior Analyst at Infosys" → "Senior Analyst at their company"). */
export function withoutCompany(text: unknown, company: string | null): unknown {
  if (typeof text !== 'string' || !company || company.trim().length < 2) return text;
  const escaped = company.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escaped, 'gi'), 'their company');
}

const CONTACT_FIELDS = [
  'phone',
  'alternatePhone',
  'alternateEmail',
  'email',
  'mobileNumber',
  'whatsappNumber',
] as const;

const IDENTITY_LINKS = [
  'linkedinProfile',
  'githubProfile',
  'portfolioUrl',
  'stackOverflowProfile',
  'twitterProfile',
  'personalBlogUrl',
  'dribbbleProfile',
  'behanceProfile',
  'mediumProfile',
  'youtubeChannel',
  'videoResumeUrl',
  // The photo (CandidateProfile.profileImage; the others are other shapes' names)
  'profileImage',
  'profilePhoto',
  'coverPhoto',
  'avatar',
  'resume',
  'resumeUrl',
  'resumeOriginalName',
  'generatedResumeUrl',
  'dob',
  'dateOfBirth',
  'address',
  'addressLine1',
  'addressLine2',
  'latitude',
  'longitude',
  'pincode',
  'passportNumber',
] as const;

/**
 * A candidate row (a card, or the full profile an employer's page reads) as
 * an anonymous candidate shows to an employer who may not see them: the name
 * is the stand-in, no photo, current company, contact, links that name them,
 * referees or CV; the current job's company and the company named in their
 * headline or summary taken out. `anonymous.label` says what the stand-in is.
 */
export function maskIdentity<T extends AnyRow>(row: T, label: string): T {
  const out: AnyRow = { ...row };
  // Their current company: the profile's field, else the current job's
  const ongoingJob = Array.isArray(row.experience)
    ? (row.experience as AnyRow[]).find(
        (e) => e && typeof e === 'object' && (e.isCurrent || !e.endDate)
      )
    : undefined;
  const company =
    typeof row.currentCompany === 'string' && row.currentCompany.trim()
      ? row.currentCompany
      : typeof ongoingJob?.company === 'string'
        ? ongoingJob.company
        : null;
  out.currentCompany = null;
  for (const f of CONTACT_FIELDS) if (f in out) out[f] = null;
  for (const f of IDENTITY_LINKS) if (f in out) out[f] = null;
  out.contactUnlocked = false;
  out.headline = withoutCompany(row.headline, company);
  if ('currentRole' in out) out.currentRole = withoutCompany(row.currentRole, company);
  out.bio = withoutCompany(row.bio, company);
  out.summary = withoutCompany(row.summary, company);
  if (Array.isArray(row.experience)) {
    out.experience = (row.experience as AnyRow[]).map((e) => {
      if (!e || typeof e !== 'object') return e;
      // The current company named in any job's text, too
      const told = {
        ...e,
        description: withoutCompany(e.description, company),
        keyAchievements: Array.isArray(e.keyAchievements)
          ? (e.keyAchievements as unknown[]).map((k) => withoutCompany(k, company))
          : e.keyAchievements,
      };
      return e.isCurrent || !e.endDate
        ? { ...told, company: 'Current employer (hidden)', reportingTo: null }
        : told;
    });
  }
  if (Array.isArray(row.projects)) {
    out.projects = (row.projects as AnyRow[]).map((p) =>
      p && typeof p === 'object' ? { ...p, url: null, client: null } : p
    );
  }
  if (Array.isArray(row.certifications)) {
    out.certifications = (row.certifications as AnyRow[]).map((c) =>
      c && typeof c === 'object' ? { ...c, url: null, credentialId: null } : c
    );
  }
  for (const f of ['publications', 'patents'] as const) {
    if (Array.isArray(row[f])) {
      out[f] = (row[f] as AnyRow[]).map((x) =>
        x && typeof x === 'object' ? { ...x, url: null, authors: null, inventors: null } : x
      );
    }
  }
  if ('references' in out) out.references = [];
  // Extra resumes: their file names often carry the name ("Priya_Sharma_CV.pdf")
  if ('additionalResumes' in out) out.additionalResumes = [];
  if (Array.isArray(row.courses)) {
    out.courses = (row.courses as AnyRow[]).map((c) =>
      c && typeof c === 'object' ? { ...c, url: null } : c
    );
  }
  // Verified jobs (candidate-trust.ts): the current one names the current company
  if (Array.isArray(row.verifiedEmployments)) {
    const current = company?.trim().toLowerCase() || null;
    out.verifiedEmployments = (row.verifiedEmployments as AnyRow[]).map((v) => {
      if (!v || typeof v !== 'object') return v;
      const name = typeof v.companyName === 'string' ? v.companyName.trim().toLowerCase() : '';
      const ongoing = !v.to || (typeof v.to === 'string' && /present|current|now/i.test(v.to));
      return ongoing || (current && name === current)
        ? { ...v, companyName: 'Current employer (hidden)' }
        : v;
    });
  }
  // A search's marked words could show the name or company: none
  if ('_highlight' in out) out._highlight = {};
  const user = row.user as AnyRow | null | undefined;
  if (user) {
    out.user = {
      ...user,
      firstName: label,
      lastName: '',
      avatar: null,
      email: null,
      mobileNumber: null,
      whatsappNumber: null,
    };
  }
  if ('firstName' in out) out.firstName = label;
  if ('lastName' in out) out.lastName = '';
  if ('fullName' in out) out.fullName = label;
  if ('name' in out) out.name = label;
  out.anonymous = { label };
  return out as T;
}

const LABEL_SELECT = {
  userId: true,
  headline: true,
  currentRole: true,
  currentCompany: true,
  experienceYears: true,
  totalExperienceMonths: true,
  currentIndustry: true,
  city: true,
  currentLocation: true,
  experienceLevel: true,
} satisfies Prisma.CandidateProfileSelect;

/**
 * Of these candidates (user ids), those anonymous to this employer, each with
 * its stand-in and the company's request to connect (null: none yet).
 */
export async function hiddenCandidates(
  employerUserId: string,
  candidateUserIds: string[]
): Promise<Map<string, { label: string; connect: ConnectRequestStatus | null }>> {
  const out = new Map<string, { label: string; connect: ConnectRequestStatus | null }>();
  const hidden = await identityHiddenFrom(employerUserId, candidateUserIds);
  if (!hidden.size) return out;
  const [profiles, requests] = await Promise.all([
    prisma.candidateProfile.findMany({
      where: { userId: { in: [...hidden] } },
      select: LABEL_SELECT,
    }),
    connectStatusFor(employerUserId, [...hidden]),
  ]);
  const labels = new Map(profiles.map((p) => [p.userId, standInLabel(p)]));
  for (const id of hidden) {
    out.set(id, {
      label: labels.get(id) ?? 'Anonymous candidate',
      connect: requests.get(id) ?? null,
    });
  }
  return out;
}

/**
 * Rows an employer is shown (cards, search hits, list rows, exports), each
 * masked where its candidate is anonymous to this employer, with the
 * employer's request to connect on it (`connect`: PENDING, DECLINED…).
 * `userIdOf` gives each row's candidate user id.
 */
export async function withIdentityMask<T extends AnyRow>(
  employerUserId: string,
  rows: T[],
  userIdOf: (row: T) => string | null | undefined = (row) =>
    (row.userId as string | undefined) ??
    ((row.user as AnyRow | undefined)?.id as string | undefined)
): Promise<T[]> {
  const ids = rows.map(userIdOf).filter((id): id is string => Boolean(id));
  const hidden = await hiddenCandidates(employerUserId, ids);
  if (!hidden.size) return rows;
  return rows.map((row) => {
    const id = userIdOf(row);
    const h = id ? hidden.get(id) : undefined;
    if (!h) return row;
    return { ...maskIdentity(row, h.label), connect: h.connect };
  });
}

// ── Requests to connect ───────────────────────────────────────────────

/** This employer's company's request for each candidate, when there is one. */
export async function connectStatusFor(
  employerUserId: string,
  candidateUserIds: string[]
): Promise<Map<string, ConnectRequestStatus>> {
  const out = new Map<string, ConnectRequestStatus>();
  if (!candidateUserIds.length) return out;
  const { companyId } = await companyUsers(employerUserId);
  if (!companyId) return out;
  const rows = await prisma.candidateConnectRequest.findMany({
    where: { companyId, candidateUserId: { in: candidateUserIds } },
    select: { candidateUserId: true, status: true },
  });
  for (const r of rows) out.set(r.candidateUserId, r.status);
  return out;
}

async function candidateUserIdOf(idOrUserId: string): Promise<string> {
  const profile = await prisma.candidateProfile.findFirst({
    where: { OR: [{ userId: idOrUserId }, { id: idOrUserId }] },
    select: { userId: true },
  });
  if (!profile) throw new NotFoundError('Candidate not found');
  return profile.userId;
}

/**
 * An employer asks to connect with a candidate anonymous to it. Nothing is
 * spent. A declined or withdrawn request can be asked again (it reopens);
 * one already pending or accepted is left as it is.
 */
export async function requestConnect(
  employerUserId: string,
  candidateIdOrUserId: string,
  input: { message?: string | null; jobId?: string | null } = {}
): Promise<{ status: ConnectRequestStatus; id: string }> {
  const candidateUserId = await candidateUserIdOf(candidateIdOrUserId);
  // The candidate must be one this employer may open at all (candidate-visibility.ts)
  const { assertCandidateOpenTo } = await import('./candidate-visibility');
  await assertCandidateOpenTo(employerUserId, candidateUserId);
  if (await identityOpenTo(employerUserId, candidateUserId)) {
    throw new AppError(
      'You can already see this candidate: unlock them as usual.',
      409,
      'NOT_ANONYMOUS'
    );
  }
  const company = await findAccessibleCompany(employerUserId, { id: true, companyName: true });
  if (!company) throw new AppError('Set up your company first', 400, 'NO_COMPANY');
  // The request names the company, so a confidential job is never named with
  // it (the dialog doesn't offer one either)
  let jobId: string | null = null;
  if (input.jobId) {
    const job = await prisma.jobPost.findFirst({
      where: {
        id: input.jobId,
        isConfidential: false,
        company: companyAccessWhere(employerUserId),
      },
      select: { id: true },
    });
    jobId = job?.id ?? null;
  }
  const message = input.message?.trim().slice(0, MESSAGE_MAX) || null;
  const existing = await prisma.candidateConnectRequest.findUnique({
    where: { candidateUserId_companyId: { candidateUserId, companyId: company.id } },
  });
  if (existing && (existing.status === 'PENDING' || existing.status === 'ACCEPTED')) {
    return { status: existing.status, id: existing.id };
  }
  // Not a flood: so many a day, so many waiting at once (per company)
  const [today, waiting] = await Promise.all([
    prisma.candidateConnectRequest.count({
      where: {
        companyId: company.id,
        OR: [
          { createdAt: { gte: new Date(Date.now() - DAY_MS) } },
          // A request asked again counts on the day it's asked again
          {
            status: ConnectRequestStatus.PENDING,
            updatedAt: { gte: new Date(Date.now() - DAY_MS) },
          },
        ],
      },
    }),
    prisma.candidateConnectRequest.count({
      where: { companyId: company.id, status: ConnectRequestStatus.PENDING },
    }),
  ]);
  if (today >= MAX_REQUESTS_PER_DAY) {
    throw new AppError(
      `Your company has asked ${MAX_REQUESTS_PER_DAY} candidates to connect in the last 24 hours. You can ask more tomorrow.`,
      429,
      'CONNECT_DAILY_LIMIT'
    );
  }
  if (waiting >= MAX_PENDING_REQUESTS) {
    throw new AppError(
      `Your company has ${MAX_PENDING_REQUESTS} requests waiting for an answer. Withdraw some, or wait for answers, before asking more.`,
      429,
      'CONNECT_PENDING_LIMIT'
    );
  }
  // A decline is respected: the same company asks again only after a while
  if (existing?.status === ConnectRequestStatus.DECLINED) {
    const answered = (existing.respondedAt ?? existing.updatedAt).getTime();
    const again = new Date(answered + ASK_AGAIN_AFTER_DAYS * DAY_MS);
    if (again.getTime() > Date.now()) {
      throw new AppError(
        `This candidate declined your company’s request. You can ask again from ${again.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}.`,
        409,
        'DECLINED_RECENTLY'
      );
    }
  }
  const row = existing
    ? await prisma.candidateConnectRequest.update({
        where: { id: existing.id },
        data: {
          status: ConnectRequestStatus.PENDING,
          requestedById: employerUserId,
          jobId,
          message,
          respondedAt: null,
        },
      })
    : await prisma.candidateConnectRequest.create({
        data: {
          candidateUserId,
          companyId: company.id,
          requestedById: employerUserId,
          jobId,
          message,
        },
      });
  void notifyCandidateOfRequest(candidateUserId, company.companyName, row.id, {
    jobId,
    message,
  }).catch((err) =>
    logger.warn('Connect request: candidate not told', {
      requestId: row.id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { status: row.status, id: row.id };
}

/** An employer takes back a pending request. */
export async function withdrawConnect(
  employerUserId: string,
  candidateIdOrUserId: string
): Promise<void> {
  const candidateUserId = await candidateUserIdOf(candidateIdOrUserId);
  const { companyId } = await companyUsers(employerUserId);
  if (!companyId) return;
  await prisma.candidateConnectRequest.updateMany({
    where: { candidateUserId, companyId, status: ConnectRequestStatus.PENDING },
    data: { status: ConnectRequestStatus.WITHDRAWN },
  });
}

export interface CandidateConnectRequestView {
  id: string;
  status: ConnectRequestStatus;
  company: {
    id: string;
    name: string;
    logo: string | null;
    slug: string | null;
    isVerified: boolean;
  };
  job: { id: string; title: string } | null;
  message: string | null;
  createdAt: Date;
  respondedAt: Date | null;
}

/** A candidate's requests to connect, pending first. */
export async function candidateConnectRequests(
  candidateUserId: string
): Promise<CandidateConnectRequestView[]> {
  const rows = await prisma.candidateConnectRequest.findMany({
    where: { candidateUserId, status: { not: ConnectRequestStatus.WITHDRAWN } },
    orderBy: [{ createdAt: 'desc' }],
    take: 100,
    include: {
      company: {
        select: { id: true, companyName: true, logo: true, slug: true, isVerified: true },
      },
    },
  });
  // Without a job made confidential since: the request names its company
  const jobIds = rows.map((r) => r.jobId).filter((id): id is string => Boolean(id));
  const jobs = jobIds.length
    ? await prisma.jobPost.findMany({
        where: { id: { in: jobIds }, isConfidential: false },
        select: { id: true, title: true },
      })
    : [];
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const order = { PENDING: 0, ACCEPTED: 1, DECLINED: 2, WITHDRAWN: 3 } as const;
  return rows
    .map((r) => ({
      id: r.id,
      status: r.status,
      company: {
        id: r.company.id,
        name: r.company.companyName,
        logo: r.company.logo,
        slug: r.company.slug,
        isVerified: r.company.isVerified,
      },
      job: r.jobId ? (jobById.get(r.jobId) ?? null) : null,
      message: r.message,
      createdAt: r.createdAt,
      respondedAt: r.respondedAt,
    }))
    .sort((a, b) => order[a.status] - order[b.status]);
}

/**
 * The candidate answers. Accepting lets the company see them and unlocks
 * them as usual from the company's own credits (when it has none left, it
 * sees who they are and unlocks them itself later). Declining spends nothing.
 */
export async function respondToConnect(
  candidateUserId: string,
  requestId: string,
  accept: boolean
): Promise<{ status: ConnectRequestStatus; unlocked: boolean }> {
  const row = await prisma.candidateConnectRequest.findFirst({
    where: { id: requestId, candidateUserId },
    include: { company: { select: { companyName: true } } },
  });
  if (!row) throw new NotFoundError('Request not found');
  const status = accept ? ConnectRequestStatus.ACCEPTED : ConnectRequestStatus.DECLINED;
  // Taken once: a second click, or the same request answered in two tabs,
  // finds it answered (and can't unlock twice)
  const taken = await prisma.candidateConnectRequest.updateMany({
    where: { id: row.id, status: ConnectRequestStatus.PENDING },
    data: { status, respondedAt: new Date() },
  });
  if (taken.count !== 1) {
    throw new AppError('This request was already answered', 409, 'ALREADY_ANSWERED');
  }
  // Who acts for the company now: the person who asked, or, when they no
  // longer work there, the company's owner (the unlock is the company's, and
  // only its people hear who the candidate is)
  const actorId = await companyActorFor(row.requestedById, row.companyId);
  let unlocked = false;
  if (accept && actorId) {
    try {
      const { unlockContact } = await import('./cv-unlock.service');
      await unlockContact({
        employerUserId: actorId,
        candidateId: candidateUserId,
        requesterRole: 'EMPLOYER',
      });
      unlocked = true;
      await prisma.candidateConnectRequest.update({
        where: { id: row.id },
        data: { unlockedAt: new Date() },
      });
    } catch (err) {
      // No credits left, or the seat can't unlock: they see who the candidate
      // is now, and unlock them themselves when they can
      logger.info('Connect request accepted; the unlock waits for the employer', {
        requestId: row.id,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }
  if (!actorId) return { status, unlocked };
  void notifyEmployerOfAnswer(actorId, candidateUserId, accept, unlocked).catch((err) =>
    logger.warn('Connect request: employer not told of the answer', {
      requestId: row.id,
      err: err instanceof Error ? err.message : err,
    })
  );
  return { status, unlocked };
}

/**
 * The user who acts for a company on an answered request: the one who asked
 * while they still work there, else the company's owner (null: neither).
 */
async function companyActorFor(requestedById: string, companyId: string): Promise<string | null> {
  const [theirs, company] = await Promise.all([
    findAccessibleCompany(requestedById, { id: true }).catch(() => null),
    prisma.companyProfile.findUnique({ where: { id: companyId }, select: { userId: true } }),
  ]);
  if (theirs?.id === companyId) return requestedById;
  return company?.userId ?? null;
}

// ── The candidate's switch ────────────────────────────────────────────

/** Turning it on for a fresher: refused, for the candidate and for staff */
export const EXPERIENCED_ONLY_CODE = 'EXPERIENCED_ONLY';

/** What their career stage is read from (career-stage.ts) */
const STAGE_SELECT = {
  experienceLevel: true,
  experienceYears: true,
  totalExperienceMonths: true,
  experience: true,
} satisfies Prisma.CandidateProfileSelect;

/** It's for experienced candidates: chosen, or read from their jobs until they choose. */
const isExperienced = (profile: CareerStageInput | null) =>
  careerStage(profile ?? {}).stage === 'EXPERIENCED';

export interface AnonymousState {
  on: boolean;
  since: Date | null;
  /** They hold the plan's anonymous profile */
  entitled: boolean;
  /** Switched on for the site (Settings) */
  available: boolean;
  /** Their career stage: a fresher can't turn it on, plan or not */
  experienced: boolean;
  /**
   * Their Settings show the switch: it's on (so it can be turned off), or
   * it's open to them (the site offers it, and they're experienced)
   */
  showSwitch: boolean;
  /** Their requests page and its link show: as the switch does, or they have requests */
  showRequests: boolean;
  /** What employers see in place of their name */
  label: string;
  pendingRequests: number;
}

/**
 * The candidate's anonymous profile. Their menus are decided from it on every
 * page (candidate-menu.service.ts), so a new account with no profile yet gets
 * an answer too: off, and not for them.
 */
export async function anonymousState(candidateUserId: string): Promise<AnonymousState> {
  const [profile, entitled, available, pending, listed] = await Promise.all([
    prisma.candidateProfile.findUnique({
      where: { userId: candidateUserId },
      select: {
        ...LABEL_SELECT,
        ...STAGE_SELECT,
        anonymousToEmployers: true,
        anonymousSince: true,
      },
    }),
    holdsStageFeature(candidateUserId, 'anonymousProfile'),
    stageFeatureOn('anonymousProfile'),
    prisma.candidateConnectRequest.count({
      where: { candidateUserId, status: ConnectRequestStatus.PENDING },
    }),
    // Whether their page lists any (candidateConnectRequests): one is enough
    prisma.candidateConnectRequest.count({
      where: { candidateUserId, status: { not: ConnectRequestStatus.WITHDRAWN } },
      take: 1,
    }),
  ]);
  const on = profile?.anonymousToEmployers ?? false;
  const experienced = isExperienced(profile);
  const showSwitch = on || (available && experienced);
  return {
    on,
    since: profile?.anonymousSince ?? null,
    entitled,
    available,
    experienced,
    showSwitch,
    showRequests: showSwitch || listed > 0,
    label: standInLabel(profile ?? {}),
    pendingRequests: pending,
  };
}

/**
 * Turn it on (experienced candidates, on Candidate Premium, while the site
 * offers it) or off (always). `staff`: a staff member sets it for the
 * candidate (the staff editor). The plan and the site's switch aren't needed
 * then; the career stage still is.
 */
export async function setAnonymous(
  candidateUserId: string,
  on: boolean,
  opts: { staff?: boolean } = {}
): Promise<AnonymousState> {
  const current = await prisma.candidateProfile.findUnique({
    where: { userId: candidateUserId },
    select: { ...STAGE_SELECT, anonymousToEmployers: true },
  });
  if (!current) throw new NotFoundError('Candidate profile not found');
  if (current.anonymousToEmployers !== on) {
    if (on) await assertMayTurnOn(candidateUserId, current, opts.staff === true);
    await prisma.candidateProfile.update({
      where: { userId: candidateUserId },
      data: { anonymousToEmployers: on, anonymousSince: on ? new Date() : null },
    });
  }
  return anonymousState(candidateUserId);
}

/**
 * Refuse a candidate it isn't open to. The career stage comes before the
 * plan, so a fresher is never told to buy Premium for it.
 */
async function assertMayTurnOn(
  candidateUserId: string,
  profile: CareerStageInput,
  staff: boolean
): Promise<void> {
  if (!staff && !(await stageFeatureOn('anonymousProfile'))) {
    throw new AppError('The anonymous profile isn’t available right now', 409, 'FEATURE_OFF');
  }
  if (!isExperienced(profile)) {
    throw new AppError(
      staff
        ? 'The anonymous profile is for experienced candidates, and this candidate is a fresher. If that’s wrong, change their career stage first.'
        : 'The anonymous profile is for experienced candidates. If you’ve worked before, update your career stage in your profile first.',
      409,
      EXPERIENCED_ONLY_CODE
    );
  }
  if (!staff && !(await holdsStageFeature(candidateUserId, 'anonymousProfile'))) {
    throw new AppError('The anonymous profile comes with Candidate Premium', 403, 'PLAN_REQUIRED');
  }
}

// ── Notifications ─────────────────────────────────────────────────────

async function notifyCandidateOfRequest(
  candidateUserId: string,
  companyName: string,
  requestId: string,
  extra: { jobId: string | null; message: string | null }
): Promise<void> {
  const { notificationService } = await import('./notification.service');
  const { env } = await import('../config/env');
  const { connectRequestEmail } = await import('../templates/email/connect-request');
  const [user, job] = await Promise.all([
    prisma.user.findUnique({
      where: { id: candidateUserId },
      select: { email: true, firstName: true },
    }),
    extra.jobId
      ? prisma.jobPost.findUnique({ where: { id: extra.jobId }, select: { title: true } })
      : Promise.resolve(null),
  ]);
  const link = '/candidate/connect-requests';
  const tmpl = connectRequestEmail({
    candidateName: user?.firstName ?? null,
    companyName,
    jobTitle: job?.title ?? null,
    message: extra.message,
    requestsUrl: `${env.FRONTEND_URL ?? 'https://hireadda.in'}${link}`,
  });
  await notificationService.send({
    userId: candidateUserId,
    title: 'An employer wants to connect',
    message: `${companyName} would like to see your profile. Accept to let them see who you are, or decline: they still won’t know who you are.`,
    type: NotificationType.INFO,
    category: 'connect_request',
    link,
    metadata: { requestId },
    channels: user?.email ? ['in_app', 'email', 'fcm', 'web_push'] : ['in_app', 'fcm', 'web_push'],
    ...(user?.email && {
      emailOptions: { to: user.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text },
    }),
  });
  // WhatsApp (#74, 28 Nov 2026): to their verified number, honouring their
  // WhatsApp setting and the inbox's opt-outs, as every notice does
  const { profileAccessRequestWhatsapp } = await import('../templates/whatsapp');
  await notificationService.sendWhatsappTemplate(
    candidateUserId,
    profileAccessRequestWhatsapp(
      companyName,
      `${env.FRONTEND_URL ?? 'https://hireadda.in'}${link}`
    ),
    { category: 'connect_request', method: 'notifyCandidateOfRequest' }
  );
}

async function notifyEmployerOfAnswer(
  employerUserId: string,
  candidateUserId: string,
  accepted: boolean,
  unlocked: boolean
): Promise<void> {
  const { notificationService } = await import('./notification.service');
  const { env } = await import('../config/env');
  const { connectAnsweredEmail } = await import('../templates/email/connect-request');
  const [profile, employer] = await Promise.all([
    prisma.candidateProfile.findUnique({
      where: { userId: candidateUserId },
      select: { ...LABEL_SELECT, user: { select: { firstName: true, lastName: true } } },
    }),
    prisma.user.findUnique({
      where: { id: employerUserId },
      select: { email: true, firstName: true },
    }),
  ]);
  const fullName = [profile?.user?.firstName, profile?.user?.lastName].filter(Boolean).join(' ');
  const name = accepted
    ? fullName || 'The candidate'
    : profile
      ? standInLabel(profile)
      : 'The candidate';
  const link = `/employer/candidates/${candidateUserId}`;
  const tmpl = connectAnsweredEmail({
    recipientName: employer?.firstName ?? null,
    candidateName: name,
    accepted,
    unlocked,
    profileUrl: `${env.FRONTEND_URL ?? 'https://hireadda.in'}${link}`,
  });
  await notificationService.send({
    userId: employerUserId,
    title: accepted ? 'Request to connect accepted' : 'Request to connect declined',
    message: accepted
      ? unlocked
        ? `${name} accepted: their profile and contact details are open to you now.`
        : `${name} accepted: you can see their profile now. Unlock their contact details when you’re ready.`
      : `${name} declined your request. Nothing was spent.`,
    type: accepted ? NotificationType.SUCCESS : NotificationType.INFO,
    category: 'connect_request',
    link,
    metadata: { candidateUserId, accepted },
    channels: employer?.email
      ? ['in_app', 'email', 'fcm', 'web_push']
      : ['in_app', 'fcm', 'web_push'],
    ...(employer?.email && {
      emailOptions: { to: employer.email, subject: tmpl.subject, html: tmpl.html, text: tmpl.text },
    }),
  });
  // WhatsApp on an accept only (#75, 28 Nov 2026), when the name is theirs to
  // see: a decline has nothing to act on and names nobody
  if (accepted) {
    const { connectRequestAcceptedWhatsapp } = await import('../templates/whatsapp');
    await notificationService.sendWhatsappTemplate(
      employerUserId,
      connectRequestAcceptedWhatsapp(
        fullName || 'the candidate',
        `${env.FRONTEND_URL ?? 'https://hireadda.in'}${link}`
      ),
      { category: 'connect_request', method: 'notifyEmployerOfAnswer' }
    );
  }
}
