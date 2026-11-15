import { prisma } from '../config/prisma';
import { JobStatus, SubscriptionStatus } from '@prisma/client';

/**
 * Platform-360 context for the WhatsApp inbox: a compact, read-only snapshot of
 * the platform account behind a WaContact, so an agent can see who they're
 * talking to without leaving the conversation.
 *
 * For a candidate: their profile (headline, current role, experience, place,
 * top skills, CV), recent applications and saved jobs. For an employer (the
 * company's owner or a member of its team): the company, its jobs on Hire Adda
 * by state with the latest few, and the plan (the owner's, for a team member).
 *
 * Best-effort by design — every section degrades to `null` (or empty) if it
 * can't resolve, and a contact with no linked platform user returns
 * `{ user: null }`. Nothing here mutates state.
 */

export interface PlatformContextApplication {
  id: string;
  jobTitle: string | null;
  status: string;
  appliedAt: Date;
}

export interface PlatformContextPlan {
  name: string;
  status: string;
  currentEnd: Date | null;
}

export interface PlatformContextCandidate {
  headline: string | null;
  currentRole: string | null;
  currentCompany: string | null;
  experienceYears: number | null;
  location: string | null;
  /** The first few skills on the profile */
  skills: string[];
  hasResume: boolean;
  openToWork: string | null;
  applicationsTotal: number;
}

export interface PlatformContextSavedJob {
  jobId: string;
  title: string;
  company: string | null;
  status: string;
  savedAt: Date;
}

export interface PlatformContextEmployer {
  companyId: string;
  companyName: string;
  verified: boolean;
  /** OWNER for the company's owner, else their team role */
  teamRole: string;
  /** Jobs posted on Hire Adda (not imported ones), by state */
  jobs: { open: number; draft: number; closed: number };
  recentJobs: Array<{
    id: string;
    title: string;
    status: string;
    applications: number;
    publishedAt: Date | null;
  }>;
}

export interface PlatformContext {
  user: { id: string; name: string; email: string; role: string } | null;
  applications?: PlatformContextApplication[];
  plan?: PlatformContextPlan | null;
  profileCompleteness?: number | null;
  candidate?: PlatformContextCandidate | null;
  savedJobs?: PlatformContextSavedJob[];
  employer?: PlatformContextEmployer | null;
}

const SUBSCRIPTION_ACTIVE_STATUSES = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.AUTHENTICATED,
  SubscriptionStatus.PENDING_CANCEL,
];

const SKILLS_SHOWN = 8;

async function activePlan(userId: string): Promise<PlatformContextPlan | null> {
  const subscription = await prisma.subscription
    .findFirst({
      where: { userId, status: { in: SUBSCRIPTION_ACTIVE_STATUSES } },
      orderBy: { createdAt: 'desc' },
      select: {
        status: true,
        currentEnd: true,
        plan: { select: { name: true } },
      },
    })
    .catch(() => null);
  return subscription
    ? {
        name: subscription.plan?.name ?? 'Unknown plan',
        status: subscription.status,
        currentEnd: subscription.currentEnd,
      }
    : null;
}

/** The company an employer account works for: its own, else the team it joined */
async function employerCompany(
  userId: string,
  ownCompany: { id: string; companyName: string; isVerified: boolean; userId: string | null } | null
): Promise<{
  company: { id: string; companyName: string; isVerified: boolean; userId: string | null };
  teamRole: string;
} | null> {
  if (ownCompany) return { company: ownCompany, teamRole: 'OWNER' };
  const membership = await prisma.employerTeamMember
    .findFirst({
      where: { userId, status: 'ACTIVE' },
      orderBy: { joinedAt: 'desc' },
      select: {
        role: true,
        company: { select: { id: true, companyName: true, isVerified: true, userId: true } },
      },
    })
    .catch(() => null);
  return membership?.company ? { company: membership.company, teamRole: membership.role } : null;
}

async function employerContext(
  company: { id: string; companyName: string; isVerified: boolean },
  teamRole: string
): Promise<PlatformContextEmployer> {
  // Jobs posted here, not ones imported from other boards
  const own = { companyId: company.id, sourceId: null };
  const [byStatus, recent] = await Promise.all([
    prisma.jobPost
      .groupBy({ by: ['status'], where: own, _count: { _all: true } })
      .catch(() => [] as Array<{ status: JobStatus; _count: { _all: number } }>),
    prisma.jobPost
      .findMany({
        where: own,
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          title: true,
          status: true,
          publishedAt: true,
          _count: { select: { applications: true } },
        },
      })
      .catch(() => []),
  ]);
  const count = (statuses: JobStatus[]) =>
    byStatus
      .filter((r) => statuses.includes(r.status))
      .reduce((n, r) => n + (r._count?._all ?? 0), 0);
  return {
    companyId: company.id,
    companyName: company.companyName,
    verified: company.isVerified,
    teamRole,
    jobs: {
      open: count([JobStatus.OPEN]),
      draft: count([JobStatus.DRAFT]),
      closed: count([JobStatus.CLOSED, JobStatus.EXPIRED]),
    },
    recentJobs: recent.map((j) => ({
      id: j.id,
      title: j.title,
      status: j.status,
      applications: j._count?.applications ?? 0,
      publishedAt: j.publishedAt,
    })),
  };
}

export async function getPlatformContext(contactId: string): Promise<PlatformContext> {
  const contact = await prisma.waContact
    .findUnique({ where: { id: contactId }, select: { userId: true } })
    .catch(() => null);

  if (!contact?.userId) return { user: null };
  const userId = contact.userId;

  const user = await prisma.user
    .findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        candidateProfile: {
          select: {
            id: true,
            profileCompleteness: true,
            headline: true,
            currentRole: true,
            currentCompany: true,
            experienceYears: true,
            currentLocation: true,
            city: true,
            state: true,
            skills: true,
            resume: true,
            openToWork: true,
          },
        },
        companyProfile: {
          select: { id: true, companyName: true, isVerified: true, userId: true },
        },
      },
    })
    .catch(() => null);

  if (!user) return { user: null };

  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  const profile = user.candidateProfile ?? null;

  // Recent applications belong to the CandidateProfile (JobApplication.candidateId
  // → CandidateProfile.id), so this section only resolves for candidate accounts.
  const candidateId = profile?.id ?? null;
  const [applications, applicationsTotal, savedJobs] = candidateId
    ? await Promise.all([
        prisma.jobApplication
          .findMany({
            where: { candidateId },
            orderBy: { appliedAt: 'desc' },
            take: 5,
            select: {
              id: true,
              status: true,
              appliedAt: true,
              job: { select: { title: true } },
            },
          })
          .then((rows) =>
            rows.map((r) => ({
              id: r.id,
              jobTitle: r.job?.title ?? null,
              status: r.status,
              appliedAt: r.appliedAt,
            }))
          )
          .catch(() => [] as PlatformContextApplication[]),
        prisma.jobApplication.count({ where: { candidateId } }).catch(() => 0),
        prisma.savedJob
          .findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 5,
            select: {
              createdAt: true,
              job: {
                select: {
                  id: true,
                  title: true,
                  status: true,
                  company: { select: { companyName: true } },
                },
              },
            },
          })
          .then((rows) =>
            rows
              .filter((r) => r.job)
              .map((r) => ({
                jobId: r.job.id,
                title: r.job.title,
                company: r.job.company?.companyName ?? null,
                status: r.job.status,
                savedAt: r.createdAt,
              }))
          )
          .catch(() => [] as PlatformContextSavedJob[]),
      ])
    : [[] as PlatformContextApplication[], 0, [] as PlatformContextSavedJob[]];

  const candidate: PlatformContextCandidate | null = profile
    ? {
        headline: profile.headline ?? null,
        currentRole: profile.currentRole ?? null,
        currentCompany: profile.currentCompany ?? null,
        experienceYears:
          typeof profile.experienceYears === 'number' ? profile.experienceYears : null,
        location:
          profile.currentLocation ??
          ([profile.city, profile.state].filter(Boolean).join(', ') || null),
        skills: (profile.skills ?? []).slice(0, SKILLS_SHOWN),
        hasResume: !!profile.resume,
        openToWork: profile.openToWork ?? null,
        applicationsTotal,
      }
    : null;

  // An employer: the company they own, or the team they work in
  const employment = await employerCompany(userId, user.companyProfile ?? null);
  const employer = employment
    ? await employerContext(employment.company, employment.teamRole).catch(() => null)
    : null;

  // Their own plan; a team member works under the owner's
  let plan = await activePlan(userId);
  if (!plan && employment?.company.userId && employment.company.userId !== userId) {
    plan = await activePlan(employment.company.userId);
  }

  return {
    user: {
      id: user.id,
      name: fullName || user.email,
      email: user.email,
      role: user.role,
    },
    applications,
    plan,
    profileCompleteness: profile?.profileCompleteness ?? null,
    candidate,
    savedJobs,
    employer,
  };
}
