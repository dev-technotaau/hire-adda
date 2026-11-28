/**
 * How complete a candidate's profile is: version 2 (27 Nov 2026;
 * docs/candidate-career-stage/PLAN.md §5.3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The essentials make 100%: what an employer needs to consider the candidate
 * at their career stage (services/career-stage.ts). The extras ("Stand out")
 * are counted apart and never hold the score back. Before this, one weighted
 * list asked everyone for references, a passport and publications, and
 * nobody could reach 100% (27 Nov: 8 profiles, the best at 92%).
 *
 * `CandidateProfile.profileCompleteness` keeps its meaning (0 to 100, now the
 * essentials), and the API keeps `percentage`, `completed` and `missing`.
 * The stored copy is refreshed after every change to the profile
 * (`refreshProfileCompleteness`), without touching `updatedAt`: the
 * untouched-profile reminders measure that.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { careerStage, type CareerStageInput, type CareerStageView } from './career-stage';

/** The profile page's sections (its ?section=) */
export type ProfileSection =
  | 'personal'
  | 'experience'
  | 'education'
  | 'skills'
  | 'certifications'
  | 'projects'
  | 'publications'
  | 'awards'
  | 'courses'
  | 'memberships'
  | 'volunteering'
  | 'interests'
  | 'languages'
  | 'resume'
  | 'preferences'
  | 'social';

export interface CompletenessItem {
  key: string;
  /** "Your city" */
  label: string;
  done: boolean;
  /** The section that holds it */
  section: ProfileSection;
  /** The field to bring into view (the page's ?focus=) */
  focus?: string;
  /** What to do: "Add the city you live in" */
  action: string;
  /** Why it matters, in a line */
  why: string;
  /** Its share of 100 (essentials) */
  weight?: number;
}

export interface CompletenessNextStep {
  key: string;
  /** A stage to choose or a contradiction, an essential, or an extra */
  kind: 'stage' | 'essential' | 'extra';
  label: string;
  action: string;
  why: string;
  section: ProfileSection;
  focus?: string;
}

export interface ProfileCompletenessResult {
  version: 2;
  /** The essentials, 0 to 100 (`profileCompleteness`) */
  percentage: number;
  /** The essentials done and missing, by label (as before) */
  completed: string[];
  missing: string[];
  stage: CareerStageView;
  /** The level they chose (FRESHER, ENTRY…), for links to jobs at it */
  level: string | null;
  essentials: CompletenessItem[];
  extras: { done: number; total: number; items: CompletenessItem[] };
  /** At most three, most useful first */
  nextSteps: CompletenessNextStep[];
}

/** What the score reads */
export const COMPLETENESS_PROFILE_SELECT = {
  experienceLevel: true,
  experienceYears: true,
  totalExperienceMonths: true,
  workStatus: true,
  hasCareerBreak: true,
  currentRole: true,
  currentCompany: true,
  currentLocation: true,
  city: true,
  phone: true,
  headline: true,
  bio: true,
  profileImage: true,
  skills: true,
  itSkills: true,
  skillsWithProficiency: true,
  education: true,
  experience: true,
  projects: true,
  certifications: true,
  awards: true,
  courses: true,
  testScores: true,
  volunteerExperience: true,
  publications: true,
  patents: true,
  professionalMemberships: true,
  references: true,
  languageProficiency: true,
  languages: true,
  interests: true,
  hobbies: true,
  resume: true,
  generatedResumeUrl: true,
  preferredJobType: true,
  preferredWorkMode: true,
  preferredRoleCategories: true,
  preferredIndustries: true,
  preferredLocations: true,
  expectedSalaryMin: true,
  expectedSalaryMax: true,
  noticePeriod: true,
  linkedinProfile: true,
  githubProfile: true,
  portfolioUrl: true,
  stackOverflowProfile: true,
  twitterProfile: true,
  personalBlogUrl: true,
  dribbbleProfile: true,
  behanceProfile: true,
  mediumProfile: true,
  youtubeChannel: true,
  passportNumber: true,
  hasDrivingLicense: true,
  visaStatus: true,
  workPermitStatus: true,
} satisfies Prisma.CandidateProfileSelect;

export type CompletenessProfile = Prisma.CandidateProfileGetPayload<{
  select: typeof COMPLETENESS_PROFILE_SELECT;
}>;

export interface CompletenessUser {
  firstName: string | null;
  lastName: string | null;
  mobileNumber?: string | null;
}

// ── Reading the profile ───────────────────────────────────────────────

const list = (v: unknown): Array<Record<string, unknown>> =>
  Array.isArray(v)
    ? v.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    : [];
const count = (v: unknown) => list(v).length;
const filled = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const some = (v: unknown) => Array.isArray(v) && v.some((x) => filled(x) || typeof x === 'object');

/** Their skills, from each list the profile keeps, counted once */
function skillCount(p: CompletenessProfile): number {
  const names = [
    ...(p.skills ?? []),
    ...list(p.itSkills).map((s) => s.technology),
    ...list(p.skillsWithProficiency).map((s) => s.skill),
  ]
    .filter(filled)
    .map((s) => String(s).trim().toLowerCase());
  return new Set(names).size;
}

const SKILLS_NEEDED = 3;

// ── The items ─────────────────────────────────────────────────────────

interface ItemDef {
  key: string;
  label: string;
  section: ProfileSection;
  focus?: string;
  action: string;
  why: string;
  weight: number;
  done: boolean;
}

/** The essentials for their stage, in the order they're worth doing */
function essentialsFor(
  p: CompletenessProfile,
  user: CompletenessUser,
  stage: CareerStageView
): ItemDef[] {
  const fresher = stage.stage === 'FRESHER';
  const employed = p.workStatus === 'EMPLOYED';
  const education = list(p.education);
  const work = list(p.experience);
  const resume = Boolean(p.resume || p.generatedResumeUrl);
  const skills = skillCount(p);
  const years = (p.experienceYears ?? 0) > 0 || (p.totalExperienceMonths ?? 0) > 0;

  const shared = {
    namePhone: {
      key: 'namePhone',
      label: 'Name and phone number',
      section: 'personal' as const,
      focus: 'phone',
      action: 'Add your name and phone number',
      why: 'Recruiters call the candidates they shortlist.',
      done: Boolean(
        filled(user.firstName) &&
        filled(user.lastName) &&
        (filled(p.phone) || filled(user.mobileNumber))
      ),
    },
    city: {
      key: 'city',
      label: 'Your city',
      section: 'personal' as const,
      focus: 'current-location',
      action: 'Add the city you live in',
      why: 'Employers look for people near the job.',
      done: filled(p.currentLocation) || filled(p.city),
    },
    headline: {
      key: 'headline',
      label: 'Headline',
      section: 'personal' as const,
      focus: 'headline',
      action: 'Write a headline',
      why: fresher
        ? 'The line under your name, such as “B.Com graduate, Tally and GST”. Recruiters read it first.'
        : 'The line under your name, such as “Accountant, 4 years in GST and audits”. Recruiters read it first.',
      done: filled(p.headline),
    },
    about: {
      key: 'about',
      label: 'About you',
      section: 'personal' as const,
      focus: 'bio',
      action: 'Write a few lines about yourself',
      why: fresher
        ? 'What you studied, what you’re good at and the work you want next.'
        : 'What you do, what you’re best at and what you want next.',
      done: filled(p.bio),
    },
    skills: {
      key: 'skills',
      label: `At least ${SKILLS_NEEDED} skills`,
      section: 'skills' as const,
      action:
        skills > 0
          ? `Add ${SKILLS_NEEDED - skills} more skill${SKILLS_NEEDED - skills === 1 ? '' : 's'}`
          : 'Add your skills',
      why: 'Employers search and shortlist by skills.',
      done: skills >= SKILLS_NEEDED,
    },
    preferences: {
      key: 'preferences',
      label: 'Job preferences',
      section: 'preferences' as const,
      action: 'Choose the jobs you want: type, work mode, roles or places',
      why: 'Your job suggestions and alerts are made from them.',
      done:
        p.preferredJobType.length > 0 ||
        p.preferredWorkMode.length > 0 ||
        p.preferredRoleCategories.length > 0 ||
        p.preferredIndustries.length > 0 ||
        p.preferredLocations.length > 0,
    },
    resume: {
      key: 'resume',
      label: 'A resume',
      section: 'resume' as const,
      action: fresher
        ? 'Upload your resume, or make one from your profile in a click'
        : 'Upload your resume, or make one from your profile',
      why: 'It goes with every application you send.',
      done: resume,
    },
  };

  if (fresher) {
    const withYear = education.some((e) => filled(e.endDate));
    const proof = count(p.projects) > 0 || count(p.certifications) > 0 || stage.internships > 0;
    return [
      {
        key: 'education',
        label: 'Education with its passing year',
        section: 'education',
        action:
          education.length === 0
            ? 'Add your education'
            : 'Add the passing year (the expected one, if you’re still studying)',
        why: 'Employers hiring freshers look at the qualification and the year first.',
        weight: 15,
        done: withYear,
      },
      { ...shared.skills, weight: 15 },
      { ...shared.resume, weight: 10 },
      {
        key: 'proof',
        label: 'A project, an internship or a certification',
        section: 'projects',
        action: 'Add a project, an internship or a certification',
        why: 'With little work experience, this shows what you can do. College and personal projects count.',
        weight: 10,
        done: proof,
      },
      { ...shared.headline, weight: 10 },
      { ...shared.about, weight: 10 },
      { ...shared.city, weight: 10 },
      { ...shared.namePhone, weight: 10 },
      { ...shared.preferences, weight: 10 },
    ];
  }

  const items: ItemDef[] = [
    {
      key: 'workHistory',
      label: 'Work history',
      section: 'experience',
      action: years
        ? 'Add the jobs your experience comes from, with their dates'
        : 'Add your jobs, with their dates',
      why: 'Employers judge experience by the jobs you’ve held and for how long.',
      weight: 14,
      done: work.some((e) => filled(e.startDate) && (filled(e.company) || filled(e.role))),
    },
    {
      key: 'status',
      label: employed ? 'Your current role and company' : 'Your work status',
      section: 'experience',
      action: employed ? 'Add your current role and company' : 'Choose your work status',
      why: 'Recruiters look at where you are now.',
      weight: 8,
      done:
        Boolean(p.workStatus) && (!employed || (filled(p.currentRole) && filled(p.currentCompany))),
    },
    {
      key: 'totalExperience',
      label: 'Total experience',
      section: 'experience',
      action: 'Add your total years of experience',
      why: 'Jobs are matched to you by it.',
      weight: 6,
      done: years,
    },
    { ...shared.skills, weight: 10 },
    { ...shared.resume, weight: 6 },
    { ...shared.headline, weight: 8 },
    { ...shared.about, weight: 8 },
    {
      key: 'pay',
      label: 'Expected salary',
      section: 'experience',
      action: 'Add the salary you expect',
      why: 'Jobs are matched to what you want to earn.',
      weight: 6,
      done: p.expectedSalaryMin !== null || p.expectedSalaryMax !== null,
    },
  ];
  // Asked only while employed: the profile shows it with the current job
  if (employed) {
    items.push({
      key: 'notice',
      label: 'Notice period',
      section: 'experience',
      action: 'Add your notice period',
      why: 'Employers hiring soon look for it.',
      weight: 4,
      done: Boolean(p.noticePeriod),
    });
  }
  items.push(
    {
      key: 'education',
      label: 'Education',
      section: 'education',
      action: 'Add your highest qualification',
      why: 'Employers check qualifications early.',
      weight: 8,
      done: education.length > 0,
    },
    { ...shared.city, weight: 8 },
    { ...shared.namePhone, weight: 8 },
    { ...shared.preferences, weight: 6 }
  );
  return items;
}

/** The extras, the same for every stage, in the order they're worth doing */
function extrasFor(p: CompletenessProfile, stage: CareerStageView): ItemDef[] {
  const fresher = stage.stage === 'FRESHER';
  const items: ItemDef[] = [
    {
      key: 'projects',
      label: 'Projects',
      section: 'projects',
      action: 'Add a project',
      why: 'A project shows your work in practice.',
      weight: 0,
      done: count(p.projects) > 0,
    },
    {
      key: 'certifications',
      label: 'Certifications or awards',
      section: 'certifications',
      action: 'Add a certification or an award',
      why: 'Proof of a skill stands out in a shortlist.',
      weight: 0,
      done: count(p.certifications) > 0 || count(p.awards) > 0,
    },
    {
      key: 'links',
      label: 'Links (LinkedIn, GitHub, portfolio…)',
      section: 'social',
      action: 'Add your LinkedIn, GitHub or portfolio',
      why: 'Recruiters often look you up.',
      weight: 0,
      done: [
        p.linkedinProfile,
        p.githubProfile,
        p.portfolioUrl,
        p.stackOverflowProfile,
        p.twitterProfile,
        p.personalBlogUrl,
        p.dribbbleProfile,
        p.behanceProfile,
        p.mediumProfile,
        p.youtubeChannel,
      ].some(filled),
    },
    {
      key: 'photo',
      label: 'Profile photo',
      section: 'personal',
      action: 'Add a profile photo',
      why: 'Profiles with a photo get more views.',
      weight: 0,
      done: filled(p.profileImage),
    },
    {
      key: 'languages',
      label: 'Languages',
      section: 'languages',
      action: 'Add the languages you speak',
      why: 'Many roles ask for a language.',
      weight: 0,
      done: count(p.languageProficiency) > 0 || some(p.languages),
    },
    {
      key: 'courses',
      label: 'Courses or test scores',
      section: 'courses',
      action: fresher
        ? 'Add a course or a test score (GATE, CAT…)'
        : 'Add a course or a test score',
      why: 'Learning shows where you’re heading.',
      weight: 0,
      done: count(p.courses) > 0 || count(p.testScores) > 0,
    },
    {
      key: 'volunteering',
      label: 'Volunteering',
      section: 'volunteering',
      action: 'Add volunteering',
      why: 'It shows what you care about.',
      weight: 0,
      done: count(p.volunteerExperience) > 0,
    },
    {
      key: 'publications',
      label: 'Publications or patents',
      section: 'publications',
      action: 'Add a publication or a patent',
      why: 'Research and inventions set you apart.',
      weight: 0,
      done: count(p.publications) > 0 || count(p.patents) > 0,
    },
    {
      key: 'memberships',
      label: 'Memberships',
      section: 'memberships',
      action: 'Add a professional membership',
      why: 'Professional bodies show commitment.',
      weight: 0,
      done: count(p.professionalMemberships) > 0,
    },
    {
      key: 'interests',
      label: 'Interests or hobbies',
      section: 'interests',
      action: 'Add your interests',
      why: 'They round out who you are.',
      weight: 0,
      done: some(p.interests) || some(p.hobbies),
    },
    {
      key: 'references',
      label: 'References',
      section: 'volunteering',
      action: 'Add a reference',
      why: 'Some employers ask for them.',
      weight: 0,
      done: count(p.references) > 0,
    },
    {
      key: 'documents',
      label: 'Documents (licence, passport, visa)',
      section: 'preferences',
      action: 'Add your driving licence, passport or visa',
      why: 'Some roles ask for them.',
      weight: 0,
      done: Boolean(
        filled(p.passportNumber) ||
        p.hasDrivingLicense ||
        filled(p.visaStatus) ||
        filled(p.workPermitStatus)
      ),
    },
  ];
  return items;
}

/** Weights as shares of 100 that add up exactly (largest remainders) */
function shares(weights: number[]): number[] {
  const total = weights.reduce((a, w) => a + w, 0) || 1;
  const exact = weights.map((w) => (w / total) * 100);
  const out = exact.map((x) => Math.floor(x));
  let left = 100 - out.reduce((a, x) => a + x, 0);
  const order = exact
    .map((x, i) => ({ i, r: x - Math.floor(x) }))
    .sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

/** The step the stage itself asks for: choosing it, or a contradiction */
function stageSteps(stage: CareerStageView): CompletenessNextStep[] {
  const steps: CompletenessNextStep[] = [];
  if (!stage.set) {
    steps.push({
      key: 'stage',
      kind: 'stage',
      label: 'Your career stage',
      action: 'Tell us if you’re a fresher or have work experience',
      why: 'Your profile, your resume and the jobs we suggest follow it.',
      section: 'experience',
      focus: 'career-stage',
    });
  }
  for (const conflict of stage.conflicts) {
    if (conflict === 'FRESHER_EMPLOYED') {
      steps.push({
        key: 'conflict:FRESHER_EMPLOYED',
        kind: 'stage',
        label: 'You’re marked as employed',
        action: 'Add your job and switch to experienced, or change your work status',
        why: 'Your profile says fresher, so employers don’t see your job.',
        section: 'experience',
        focus: 'career-stage',
      });
    } else if (conflict === 'FRESHER_WITH_JOB') {
      steps.push({
        key: 'conflict:FRESHER_WITH_JOB',
        kind: 'stage',
        label: 'You’ve added a job',
        action: 'Switch to experienced, so employers see your experience',
        why: 'Your profile still says fresher.',
        section: 'experience',
        focus: 'career-stage',
      });
    } else if (conflict === 'EXPERIENCED_INTERNSHIPS_ONLY') {
      steps.push({
        key: 'conflict:EXPERIENCED_INTERNSHIPS_ONLY',
        kind: 'stage',
        label: 'Only internships so far?',
        action: 'Switch to fresher, so your profile and resume suit your stage',
        why: 'Fresher jobs and internships are then suggested first.',
        section: 'experience',
        focus: 'career-stage',
      });
    }
  }
  return steps;
}

const toItem = (d: ItemDef, weight?: number): CompletenessItem => ({
  key: d.key,
  label: d.label,
  done: d.done,
  section: d.section,
  ...(d.focus ? { focus: d.focus } : {}),
  action: d.action,
  why: d.why,
  ...(weight !== undefined ? { weight } : {}),
});

/** The score of a profile as it stands (no database) */
export function computeProfileCompleteness(
  profile: CompletenessProfile,
  user: CompletenessUser,
  now = new Date()
): ProfileCompletenessResult {
  const stage = careerStage(profile as unknown as CareerStageInput, now);
  const defs = essentialsFor(profile, user, stage);
  const weights = shares(defs.map((d) => d.weight));
  const essentials = defs.map((d, i) => toItem(d, weights[i]));
  const percentage = essentials.reduce((a, e) => a + (e.done ? (e.weight ?? 0) : 0), 0);
  const extras = extrasFor(profile, stage).map((d) => toItem(d));

  const nextSteps: CompletenessNextStep[] = [
    ...stageSteps(stage),
    ...essentials.filter((e) => !e.done).map((e) => ({ ...stepOf(e), kind: 'essential' as const })),
    ...extras.filter((e) => !e.done).map((e) => ({ ...stepOf(e), kind: 'extra' as const })),
  ].slice(0, 3);

  return {
    version: 2,
    percentage,
    completed: essentials.filter((e) => e.done).map((e) => e.label),
    missing: essentials.filter((e) => !e.done).map((e) => e.label),
    stage,
    level: profile.experienceLevel ?? null,
    essentials,
    extras: { done: extras.filter((e) => e.done).length, total: extras.length, items: extras },
    nextSteps,
  };
}

const stepOf = (e: CompletenessItem) => ({
  key: e.key,
  label: e.label,
  action: e.action,
  why: e.why,
  section: e.section,
  ...(e.focus ? { focus: e.focus } : {}),
});

/** What a candidate without a profile row sees (signed up, onboarding not finished) */
function notStarted(): ProfileCompletenessResult {
  return {
    version: 2,
    percentage: 0,
    completed: [],
    missing: ['Create your profile'],
    stage: {
      stage: 'FRESHER',
      detail: 'GRADUATE',
      set: false,
      conflicts: [],
      graduationYear: null,
      studying: false,
      internships: 0,
      jobs: 0,
    },
    level: null,
    essentials: [],
    extras: { done: 0, total: 0, items: [] },
    nextSteps: [],
  };
}

/** The score of a candidate's profile, read from the database (writes nothing) */
export async function getProfileCompleteness(userId: string): Promise<ProfileCompletenessResult> {
  const [profile, user] = await Promise.all([
    prisma.candidateProfile.findUnique({ where: { userId }, select: COMPLETENESS_PROFILE_SELECT }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true, mobileNumber: true },
    }),
  ]);
  if (!profile || !user) return notStarted();
  return computeProfileCompleteness(profile, user);
}

/**
 * The score, kept on the profile (`profileCompleteness`: the candidate
 * index, employer views, reminders and the staff desk read it). Written in
 * SQL so `updatedAt` stays as the candidate left it; the search-sync trigger
 * still sees the change. Reaching 100% records `profile_completed` once.
 * Never throws: a failure is logged and the score is still returned.
 */
export async function refreshProfileCompleteness(
  userId: string
): Promise<ProfileCompletenessResult> {
  const result = await getProfileCompleteness(userId);
  if (result.essentials.length === 0) return result;
  try {
    const changed = await prisma.$executeRaw`
      UPDATE "CandidateProfile" SET "profileCompleteness" = ${result.percentage}
      WHERE "userId" = ${userId} AND "profileCompleteness" IS DISTINCT FROM ${result.percentage}`;
    if (changed > 0 && result.percentage >= 100) {
      const { trackServerEvent } = await import('../tracking/ingest');
      void trackServerEvent(
        userId,
        {
          name: 'profile_completed',
          params: { completeness: 100, stage: result.stage.stage.toLowerCase() },
        },
        { role: 'CANDIDATE', dedupeKey: `profile_completed:${userId}` }
      );
    }
  } catch (err) {
    logger.warn('Profile completeness not stored', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
  }
  return result;
}

/** After a change elsewhere (an upload, a staff edit): refresh, never fail the change */
export function refreshProfileCompletenessLater(userId: string): void {
  void refreshProfileCompleteness(userId).catch(() => {});
}
