/**
 * Which candidates an employer may be shown from the CV database
 * (9 Nov 2026).
 *
 * Three things keep a candidate away from an employer:
 * - their account is deactivated or suspended, or they asked for it to be
 *   deleted (account-deletion/, 23 Dec 2026);
 * - they listed the employer's company among those to keep away from
 *   (CandidateProfile.blockedCompanies, "Hide from these companies",
 *   matched loosely by utils/blocked-companies.ts);
 * - their profile is private (Settings → Privacy, 11 Nov 2026:
 *   profileVisibility PRIVATE, "Only employers you apply to").
 *
 * Finding new people (the search, similar candidates, recommendations)
 * leaves such candidates out, and also those who turned off "Allow
 * employers to search your resume" (resumeSearchable): DISCOVERABLE_CANDIDATE.
 * Everything reached by a candidate's id (their profile, resume, an unlock,
 * an export, shortlisting, the saved list and candidate lists) refuses the
 * candidates kept away, or leaves them out, unless the candidate applied to
 * one of the company's jobs: then they chose to show it their profile. An
 * application the employer made itself (shortlisting or selecting from the
 * CV database) doesn't count, or shortlisting would undo the candidate's
 * choice. Turning the search off doesn't close a profile an employer already
 * reached: it stops new employers finding it.
 *
 * None of this applies to staff (ADMIN, SUPER_ADMIN): callers check the role.
 *
 * Also here: what a CV-database card carries (toCandidateCard) and the
 * contact paywall for cards (withContactPaywall).
 */
import { CandidateProfileVisibility, type Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { NotFoundError } from '../exceptions';
import { blocksCompany } from '../utils/blocked-companies';
import { getContactVisibilitySet } from './cv-unlock.service';
import { CANDIDATE_MADE } from './application-origin';
import { getActiveEntitlementsForUser } from './entitlement.service';
import { companyAccessWhere, findAccessibleCompany } from './employer-context.service';

/** Accounts an employer may be shown: active, not suspended and not being deleted. */
export const LIVE_CANDIDATE = {
  user: { isActive: true, isSuspended: false, deletionRequestedAt: null },
} satisfies Prisma.CandidateProfileWhereInput;

/**
 * Candidates employers may find (the search, similar candidates,
 * recommendations, Assisted Hiring shortlists): live accounts whose profile
 * isn't private and who let employers search their resume. The candidates
 * index carries the same as `searchable` (search.service candidateDocument).
 */
export const DISCOVERABLE_CANDIDATE = {
  ...LIVE_CANDIDATE,
  profileVisibility: CandidateProfileVisibility.EMPLOYERS,
  resumeSearchable: true,
} satisfies Prisma.CandidateProfileWhereInput;

/** Whether employers may find this candidate (DISCOVERABLE_CANDIDATE, for a row in hand). */
export function isDiscoverable(profile: {
  profileVisibility?: CandidateProfileVisibility | null;
  resumeSearchable?: boolean | null;
}): boolean {
  return (
    profile.profileVisibility !== CandidateProfileVisibility.PRIVATE &&
    profile.resumeSearchable !== false
  );
}

// Who made an application (application-origin.ts, shared with cv-unlock.service)
export { EMPLOYER_MADE_SOURCES } from './application-origin';

/** The name candidates' lists are matched against: the employer's company (null: none). */
export async function companyNameFor(employerUserId: string): Promise<string | null> {
  const company = await findAccessibleCompany(employerUserId, { companyName: true });
  return company?.companyName ?? null;
}

const STATE_SELECT = {
  id: true,
  userId: true,
  blockedCompanies: true,
  profileVisibility: true,
  resumeSearchable: true,
  user: { select: { isActive: true, isSuspended: true, deletionRequestedAt: true } },
} satisfies Prisma.CandidateProfileSelect;

type CandidateState = Prisma.CandidateProfileGetPayload<{ select: typeof STATE_SELECT }>;

function keptAway(state: CandidateState, companyName: string | null): boolean {
  return (
    !state.user.isActive ||
    state.user.isSuspended ||
    state.user.deletionRequestedAt !== null ||
    state.profileVisibility === CandidateProfileVisibility.PRIVATE ||
    blocksCompany(state.blockedCompanies ?? [], companyName)
  );
}

/**
 * Of these candidates, the ones kept away from the employer, with whether
 * each applied to one of the company's jobs. Reads the database as it is
 * now (the search index can lag). `ids` may be user ids or candidate profile
 * ids: pages use both. `discovery`: finding new people, where a candidate
 * who turned off the resume search is left out too.
 */
async function hiddenStates(
  employerUserId: string,
  ids: string[],
  {
    companyName,
    withApplied,
    discovery = false,
  }: { companyName?: string | null; withApplied: boolean; discovery?: boolean }
): Promise<{ states: CandidateState[]; hidden: CandidateState[]; applied: Set<string> }> {
  const [states, name] = await Promise.all([
    prisma.candidateProfile.findMany({
      where: { OR: [{ id: { in: ids } }, { userId: { in: ids } }] },
      select: STATE_SELECT,
    }),
    companyName === undefined ? companyNameFor(employerUserId) : Promise.resolve(companyName),
  ]);
  const hidden = states.filter(
    (s) => keptAway(s, name) || (discovery && s.resumeSearchable === false)
  );
  let applied = new Set<string>();
  if (withApplied && hidden.length > 0) {
    const rows = await prisma.jobApplication.findMany({
      where: {
        candidateId: { in: hidden.map((s) => s.id) },
        job: { company: companyAccessWhere(employerUserId) },
        ...CANDIDATE_MADE,
      },
      select: { candidateId: true },
      distinct: ['candidateId'],
    });
    applied = new Set(rows.map((r) => r.candidateId));
  }
  return { states, hidden, applied };
}

/**
 * Finding new people: the rows without the candidates kept away from the
 * employer or who turned off the resume search, applicants included (the
 * company has them through their applications). `userIdOf` gives each row's
 * candidate user id; a row without one, or whose candidate is gone, is left
 * out too.
 */
export async function withoutHiddenCandidates<T>(
  employerUserId: string,
  rows: T[],
  userIdOf: (row: T) => string | null | undefined,
  companyName?: string | null
): Promise<T[]> {
  const ids = [...new Set(rows.map(userIdOf).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return [];
  const { states, hidden } = await hiddenStates(employerUserId, ids, {
    companyName,
    withApplied: false,
    discovery: true,
  });
  const shown = new Set(states.map((s) => s.userId));
  for (const s of hidden) shown.delete(s.userId);
  return rows.filter((row) => {
    const id = userIdOf(row);
    return Boolean(id && shown.has(id));
  });
}

/**
 * Reached by id: which of these ids the employer may open. Ids that aren't
 * candidates at all come back too (the caller's own lookup says not found).
 */
export async function candidatesOpenTo(
  employerUserId: string,
  ids: string[]
): Promise<Set<string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return new Set();
  const { hidden, applied } = await hiddenStates(employerUserId, unique, { withApplied: true });
  const closed = new Set<string>();
  for (const s of hidden) {
    if (applied.has(s.id)) continue;
    closed.add(s.id);
    closed.add(s.userId);
  }
  return new Set(unique.filter((id) => !closed.has(id)));
}

/** Reached by id, one candidate: "Candidate not found" (404) unless the employer may open them. */
export async function assertCandidateOpenTo(
  employerUserId: string,
  idOrUserId: string
): Promise<void> {
  const open = await candidatesOpenTo(employerUserId, [idOrUserId]);
  if (!open.has(idOrUserId)) throw new NotFoundError('Candidate not found');
}

/** The rows the employer may open (`userIdOf` gives each row's candidate user id). */
export async function openRowsOnly<T>(
  employerUserId: string,
  rows: T[],
  userIdOf: (row: T) => string | null | undefined
): Promise<T[]> {
  const ids = rows.map(userIdOf).filter((id): id is string => Boolean(id));
  const open = await candidatesOpenTo(employerUserId, ids);
  return rows.filter((row) => {
    const id = userIdOf(row);
    return Boolean(id && open.has(id));
  });
}

/**
 * Saving candidates and adding them to lists (9 Nov 2026): with an employer
 * plan (the CV database, or job posting) any candidate the employer may open;
 * without one, only those who applied to one of the company's jobs. Before,
 * an employer with no plan could keep anyone whose id they had. Of these
 * candidate user ids, the ones the employer may keep.
 */
export async function collectableCandidateIds(
  employerUserId: string,
  userIds: string[]
): Promise<Set<string>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  if (unique.length === 0) return new Set();
  const snapshot = await getActiveEntitlementsForUser(employerUserId);
  if (snapshot.features['feature.cv_db_access'] || snapshot.features['feature.job_post']) {
    return new Set(unique);
  }
  const applied = await prisma.jobApplication.findMany({
    where: {
      candidate: { userId: { in: unique } },
      job: { company: companyAccessWhere(employerUserId) },
      ...CANDIDATE_MADE,
    },
    select: { candidate: { select: { userId: true } } },
  });
  return new Set(applied.map((a) => a.candidate.userId));
}

/** The refusal when an employer without a plan saves or lists a candidate. */
export const COLLECT_PLAN_MESSAGE =
  'Saving candidates or adding them to lists needs a CV Database or job posting plan (your own applicants excepted).';

// ── What a card carries ──────────────────────────────────────────────────

/**
 * What a CV-database card shows of a candidate: the Find Candidates page's
 * cards and compare view, and the saved list's cards. Search results, the
 * saved list, recommendations and similar candidates send these and nothing
 * more: no date of birth, address, passport, category, the companies they
 * keep away from or the parsed resume.
 */
const CARD_FIELDS = [
  'id',
  'userId',
  'headline',
  'currentRole',
  'currentCompany',
  'currentLocation',
  'experienceYears',
  'skills',
  'workStatus',
  'noticePeriod',
  'openToWork',
  'willingToRelocate',
  'preferredWorkMode',
  'preferredJobType',
  'expectedSalaryMin',
  'expectedSalaryMax',
  'salaryCurrency',
  'profileCompleteness',
  'highestEducationLevel',
  'education',
  'updatedAt',
  // The contact paywall decides these (null when locked)
  'phone',
  'contactUnlocked',
  // Added by the services that send cards
  'hasVerifiedBadge',
  'hasProfileBoost',
  // What the candidate's verifications show (candidate-trust.ts)
  'idVerified',
  'verifiedEmployments',
  'matchScore',
  '_score',
  '_highlight',
] as const;

const CARD_USER_FIELDS = [
  'id',
  'firstName',
  'lastName',
  'avatar',
  'lastActiveAt',
  'isEmailVerified',
  'isMobileVerified',
  'isWhatsappVerified',
  // The contact paywall decides these (null when locked)
  'email',
  'mobileNumber',
  'whatsappNumber',
] as const;

/** The database fields a card is made from (with the contacts the paywall then decides on). */
export const CANDIDATE_CARD_SELECT = {
  id: true,
  userId: true,
  headline: true,
  currentRole: true,
  currentCompany: true,
  currentLocation: true,
  experienceYears: true,
  skills: true,
  workStatus: true,
  noticePeriod: true,
  openToWork: true,
  willingToRelocate: true,
  preferredWorkMode: true,
  preferredJobType: true,
  expectedSalaryMin: true,
  expectedSalaryMax: true,
  salaryCurrency: true,
  profileCompleteness: true,
  highestEducationLevel: true,
  education: true,
  updatedAt: true,
  phone: true,
  resume: true,
  blockedCompanies: true,
  user: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      avatar: true,
      lastActiveAt: true,
      isEmailVerified: true,
      isMobileVerified: true,
      isWhatsappVerified: true,
      email: true,
      mobileNumber: true,
      whatsappNumber: true,
    },
  },
} satisfies Prisma.CandidateProfileSelect;

type AnyRow = Record<string, unknown>;

/** Each entry of a JSON list without the given keys (anything that isn't an object stays as it is). */
function withoutEntryKeys(list: unknown, keys: string[]): unknown {
  if (!Array.isArray(list)) return list;
  return list.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const copy = { ...(entry as Record<string, unknown>) };
    for (const key of keys) delete copy[key];
    return copy;
  });
}

const EMPLOYER_HIDDEN_NULL = [
  'passportNumber',
  'passportExpiryDate',
  'addressLine1',
  'addressLine2',
  'pincode',
  'latitude',
  'longitude',
  'parsedResumeData',
  'notificationPreferences',
  'dob',
  'maritalStatus',
  'category',
] as const;
const EMPLOYER_HIDDEN_EMPTY = ['blockedCompanies', 'preferredBenefits'] as const;

/**
 * What an employer never gets of a candidate, unlocked or not: the rule of
 * the profile page's employer view (candidate.service, 9 and 12 Nov 2026),
 * the passport, the home address and exact point, the companies they hide
 * from, the raw parsed resume, their notification settings, date of birth,
 * marital status, reservation category, what each past job paid and extra
 * resumes' file links; and since 28 Nov 2026 the benefits that matter to
 * them, which can tell what an employer must not weigh (maternity, fertility
 * support). Applicants' profiles came with the whole row; only the fields a
 * row holds are touched.
 */
export function withoutEmployerHiddenFields<T extends AnyRow>(candidate: T): T {
  const out: AnyRow = { ...candidate };
  for (const field of EMPLOYER_HIDDEN_NULL) if (field in out) out[field] = null;
  for (const field of EMPLOYER_HIDDEN_EMPTY) if (field in out) out[field] = [];
  if ('experience' in out) out.experience = withoutEntryKeys(out.experience, ['annualCtc']);
  if ('additionalResumes' in out) {
    out.additionalResumes = withoutEntryKeys(out.additionalResumes, ['url']);
  }
  return out as T;
}

/**
 * A row (database or search index) as a card: only the card's fields.
 * `resume` says whether there is one; the file comes through the resume
 * endpoint, under the paywall. Put the row through the paywall first: the
 * contacts are kept as they are.
 */
export function toCandidateCard(row: AnyRow): AnyRow {
  const card: AnyRow = {};
  for (const field of CARD_FIELDS) {
    if (row[field] !== undefined) card[field] = row[field];
  }
  card.resume = row.resume || row.hasResume ? true : null;
  const user = row.user as AnyRow | null | undefined;
  if (user) {
    const out: AnyRow = {};
    for (const field of CARD_USER_FIELDS) {
      if (user[field] !== undefined) out[field] = user[field];
    }
    card.user = out;
  }
  return card;
}

/**
 * The contact paywall on cards (cv-unlock.service getContactVisibilitySet):
 * email and phones only for candidates the company may contact (unlocked,
 * applied themselves to one of its jobs that is still open, delivered by
 * Assisted Hiring, or an unlimited-unlock plan), and `contactUnlocked` on
 * each. Fails closed: when the check can't be made, every contact is held
 * back.
 */
export async function withContactPaywall<T extends AnyRow>(
  employerUserId: string,
  rows: T[]
): Promise<T[]> {
  const userIdOf = (row: T) =>
    (row.userId as string | undefined) ?? ((row.user as AnyRow | undefined)?.id as string);
  let all = false;
  let visible = new Set<string>();
  try {
    ({ all, visible } = await getContactVisibilitySet(
      employerUserId,
      rows.map(userIdOf).filter(Boolean)
    ));
  } catch (err) {
    logger.warn('Contact visibility lookup failed: cards sent without contacts', {
      employerUserId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return rows.map((row) => {
    const unlocked = all || visible.has(userIdOf(row));
    if (unlocked) return { ...row, contactUnlocked: true };
    const user = row.user as AnyRow | undefined;
    return {
      ...row,
      phone: null,
      alternatePhone: null,
      alternateEmail: null,
      email: null,
      mobileNumber: null,
      whatsappNumber: null,
      // A referee's email and phone unlock with the candidate's own, as on
      // the profile page (candidate.service); a card has no referees
      ...('references' in row
        ? { references: withoutEntryKeys(row.references, ['email', 'phone']) }
        : {}),
      user: user ? { ...user, email: null, mobileNumber: null, whatsappNumber: null } : user,
      contactUnlocked: false,
    };
  });
}

/**
 * The contact paywall on the applications an employer reads (22 Nov 2026):
 * each application's candidate goes through withContactPaywall, so their
 * email and phones show only while the company may contact them. A
 * candidate's own application to a job that is still open is enough; once
 * the job closes, expires or is paused they are locked again, unless the
 * company unlocked them (cv-unlock.service getContactVisibilitySet). Before,
 * an applicant's contact came with the application whatever the job's state.
 * Each candidate gets `contactUnlocked`. Staff and the candidate themselves
 * don't come through here.
 */
export async function withApplicantContactPaywall<T extends { candidate: AnyRow }>(
  employerUserId: string,
  applications: T[]
): Promise<T[]> {
  if (applications.length === 0) return applications;
  const candidates = await withContactPaywall(
    employerUserId,
    applications.map((application) => withoutEmployerHiddenFields(application.candidate))
  );
  return applications.map((application, i) => ({
    ...application,
    candidate: candidates[i] as T['candidate'],
  }));
}
