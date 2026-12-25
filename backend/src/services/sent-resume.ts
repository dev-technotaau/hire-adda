import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { CANDIDATE_MADE } from './application-origin';
import { companyAccessWhere } from './employer-context.service';

/**
 * Which of a candidate's resumes an employer opens (22 Dec 2026).
 *
 * Applying sends the resume the candidate has that day, and the application
 * keeps it (`JobApplication.resumeSnapshot`; the file stays too,
 * resume-file-retention.ts). Their profile page, their resume builder and
 * their applications all say so: changing the resume later doesn't change
 * what an employer got. But every employer page asked for the profile's
 * resume, so an employer opened whatever the candidate had that day.
 *
 * The rule, wherever an employer opens or exports a resume:
 *  - an application's page gives the resume sent with that application;
 *  - anywhere else, a candidate who applied to the company is given by the
 *    newest resume they sent it, and one who never did by their profile's;
 *  - their resume as it is today is a second choice, asked for by name, for a
 *    company that has them from the CV database as well: it unlocked them, its
 *    plan unlocks everyone, or Assisted Hiring delivered them. Applying shares
 *    the resume sent, not each one after it.
 *
 * Whether the employer may open any resume at all is decided before this (the
 * contact paywall, a hidden or anonymous candidate: candidate.controller
 * resumeFor). Staff see the profile's, or the one an application was sent with.
 */

/** A resume a candidate sent to a company with their own application. */
export interface SentResume {
  applicationId: string;
  jobTitle: string;
  sentAt: Date;
  /** The stored file's address: for the server, never sent to a browser */
  url: string;
}

/**
 * The resumes these candidates sent to the employer's company, the newest
 * first, by candidate user id. Applications the company made itself
 * (shortlisting from the CV database) sent none.
 */
export async function resumesSentTo(
  employerUserId: string,
  candidateUserIds: string[]
): Promise<Map<string, SentResume[]>> {
  const sent = new Map<string, SentResume[]>();
  if (candidateUserIds.length === 0) return sent;
  const rows = await prisma.jobApplication.findMany({
    where: {
      candidate: { userId: { in: candidateUserIds } },
      job: { company: companyAccessWhere(employerUserId) },
      resumeSnapshot: { not: null },
      ...CANDIDATE_MADE,
    },
    select: {
      id: true,
      appliedAt: true,
      resumeSnapshot: true,
      job: { select: { title: true } },
      candidate: { select: { userId: true } },
    },
    orderBy: { appliedAt: 'desc' },
  });
  for (const row of rows) {
    if (!row.resumeSnapshot) continue;
    const list = sent.get(row.candidate.userId) ?? [];
    list.push({
      applicationId: row.id,
      jobTitle: row.job.title,
      sentAt: row.appliedAt,
      url: row.resumeSnapshot,
    });
    sent.set(row.candidate.userId, list);
  }
  return sent;
}

/**
 * Whether this person may know who applied, to which job and when (the team
 * permission "See applicants"). Without it they still open the right file:
 * only the job and the date stay out.
 */
async function seesApplicants(employerUserId: string): Promise<boolean> {
  const { getEmployerContext, hasTeamPermission } = await import('./employer-context.service');
  return hasTeamPermission(await getEmployerContext(employerUserId), 'applications.view');
}

/** What a page needs to offer the right resumes (never their addresses). */
export interface ResumeChoices {
  /** The resumes they sent this company, the newest first */
  sentResumes: Array<Omit<SentResume, 'url'>>;
  /**
   * Their profile's resume beside those: SAME, the newest one they sent;
   * OPEN, a different one the company may open; NOT_SHARED, a different one
   * it may not. Null when they have none now, or sent none (then the
   * profile's is the only one).
   */
  currentResume: 'SAME' | 'OPEN' | 'NOT_SHARED' | null;
}

/**
 * The resumes an employer's page of this candidate offers. `sentAny`: they
 * sent the company one, also for someone who may not know more than that.
 */
export async function resumeChoices(
  employerUserId: string,
  candidate: { userId: string; resume: string | null }
): Promise<{ choices: ResumeChoices; sentAny: boolean }> {
  const sent = (await resumesSentTo(employerUserId, [candidate.userId])).get(candidate.userId);
  const sentAny = Boolean(sent?.length);
  if (!sent?.length || !(await seesApplicants(employerUserId))) {
    return { choices: { sentResumes: [], currentResume: null }, sentAny };
  }
  let currentResume: ResumeChoices['currentResume'] = null;
  if (candidate.resume) {
    const { mayOpenCurrentCv } = await import('./cv-unlock.service');
    if (candidate.resume === sent[0]!.url) currentResume = 'SAME';
    else {
      currentResume = (await mayOpenCurrentCv(employerUserId, candidate.userId))
        ? 'OPEN'
        : 'NOT_SHARED';
    }
  }
  return {
    choices: { sentResumes: sent.map(({ url: _url, ...rest }) => rest), currentResume },
    sentAny,
  };
}

/**
 * Candidate cards (the CV search, the saved list) with `resumeSentAt`: when
 * the resume their button opens was sent to this company. Without it the
 * button opens their profile's. Best-effort: the cards as they were if the
 * lookup fails.
 */
export async function withResumeSentAt<T extends Record<string, unknown>>(
  employerUserId: string,
  cards: T[]
): Promise<T[]> {
  const ids = cards.map((c) => c.userId).filter((id): id is string => typeof id === 'string');
  try {
    const sent = await resumesSentTo(employerUserId, ids);
    if (sent.size === 0) return cards;
    const withDate = await seesApplicants(employerUserId);
    return cards.map((card) => {
      const newest = sent.get(String(card.userId))?.[0];
      if (!newest) return card;
      return { ...card, resume: true, ...(withDate ? { resumeSentAt: newest.sentAt } : {}) };
    });
  } catch (err) {
    logger.warn('Which resumes were sent could not be read for the candidate cards', {
      employerUserId,
      err: err instanceof Error ? err.message : err,
    });
    return cards;
  }
}

/** The resume to hand an employer, and whose application it came with. */
export interface EmployerResume {
  url: string;
  applicationId: string | null;
  /** The profile's resume today, not one that was sent */
  isCurrent: boolean;
}

/**
 * The resume an employer who may open this candidate's gets: the one sent
 * with `applicationId`; else, unless `version` asks for the current one, the
 * newest they sent the company; else their profile's.
 */
export async function resumeForEmployer(args: {
  employerUserId: string;
  candidateUserId: string;
  applicationId?: string;
  version?: 'current';
}): Promise<EmployerResume> {
  const { employerUserId, candidateUserId, applicationId, version } = args;
  const sent = (await resumesSentTo(employerUserId, [candidateUserId])).get(candidateUserId) ?? [];
  const asSent = (r: SentResume): EmployerResume => ({
    url: r.url,
    applicationId: r.applicationId,
    isCurrent: false,
  });

  if (applicationId) {
    const its = sent.find((r) => r.applicationId === applicationId);
    if (its) return asSent(its);
    // One of this candidate's, to one of the company's jobs. (Before 9 Nov
    // 2026 any application id was taken, so someone else's resume could be
    // fetched through a candidate the caller could open.)
    const application = await prisma.jobApplication.findFirst({
      where: {
        id: applicationId,
        candidate: { userId: candidateUserId },
        job: { company: companyAccessWhere(employerUserId) },
      },
      select: { id: true },
    });
    if (!application) throw new AppError('Application not found', 404, 'APPLICATION_NOT_FOUND');
    // None was sent with it: they applied without one, or the company added
    // them itself. The usual resume then, below.
  }

  const wantsCurrent = version === 'current';
  if (sent[0] && !wantsCurrent) return asSent(sent[0]);

  const profile = await prisma.candidateProfile.findUnique({
    where: { userId: candidateUserId },
    select: { resume: true },
  });
  if (!profile?.resume) {
    throw new AppError(
      sent[0]
        ? 'This candidate has no resume on their profile now. The one they sent you is with their application.'
        : 'No resume found',
      404
    );
  }
  if (sent[0] && profile.resume !== sent[0].url) {
    const { mayOpenCurrentCv } = await import('./cv-unlock.service');
    if (!(await mayOpenCurrentCv(employerUserId, candidateUserId))) {
      throw new AppError(
        'This candidate shared the resume they sent with their application, not the one on their profile now.',
        403,
        'CURRENT_RESUME_NOT_SHARED'
      );
    }
  }
  return { url: profile.resume, applicationId: applicationId ?? null, isCurrent: true };
}

/**
 * What to give instead when the resume they sent is no longer in storage
 * (some old ones were deleted by mistake, found on 18 Nov 2026): the one on
 * their profile, where the company may open it. Null where it may not, or
 * there is no other.
 */
export async function insteadOfMissing(
  employerUserId: string,
  candidateUserId: string,
  missingUrl: string
): Promise<EmployerResume | null> {
  try {
    const current = await resumeForEmployer({
      employerUserId,
      candidateUserId,
      version: 'current',
    });
    return current.url === missingUrl ? null : current;
  } catch {
    return null;
  }
}
