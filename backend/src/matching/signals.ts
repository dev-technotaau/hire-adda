/**
 * What a candidate has done, read to order their matches (19 Nov 2026):
 * jobs they applied to (here or on the employer's site) leave their
 * recommendations; jobs they turned down say what not to show, by the reason
 * they gave; jobs they saved or applied to and companies they follow say what
 * to show more of. These move a job up or down the list. They never change
 * its match score: that stays how well the job fits their profile.
 */
import { ExternalApplyStatus } from '@prisma/client';
import prisma from '../config/prisma';
import { resolveIndiaPlace } from '../ingest/geo/india-places';
import type { JobFeatures } from './features';
import { titleSimilarity } from './score';
import { roleWords, type RoleWords } from './vocabulary';

/** Why a candidate turned a job down (DismissedRecommendation.reason). */
export const DISMISS_REASONS = [
  'ROLE',
  'LOCATION',
  'SALARY',
  'COMPANY',
  'SENIORITY',
  'OTHER',
] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];

export interface CandidateSignals {
  /** Jobs to leave out: applied to here or on the employer's site, or turned down */
  excluded: Set<string>;
  /** Companies they turned a job down for (company id → times) */
  refusedCompanies: Map<string, number>;
  /** Titles they turned down as the wrong role or level */
  refusedTitles: RoleWords[];
  /** Places they turned jobs down for */
  refusedPlaces: Set<string>;
  /** Titles of jobs they saved or applied to */
  likedTitles: RoleWords[];
  /** Companies of jobs they saved or applied to */
  likedCompanies: Set<string>;
  followedCompanies: Set<string>;
  /**
   * What they searched for lately (their own search history, 60 days; 20 Nov
   * 2026): the words typed, with their role words. Recommendations look for
   * those jobs too and rank them a little higher.
   */
  searched: Array<{ text: string; words: RoleWords }>;
  /** Places they searched in lately (city or state, lower case) */
  searchedPlaces: Set<string>;
  /** Titles of jobs they clicked to apply to on an employer's site lately */
  clickedTitles: RoleWords[];
}

export const NO_SIGNALS: CandidateSignals = {
  excluded: new Set(),
  refusedCompanies: new Map(),
  refusedTitles: [],
  refusedPlaces: new Set(),
  likedTitles: [],
  likedCompanies: new Set(),
  followedCompanies: new Set(),
  searched: [],
  searchedPlaces: new Set(),
  clickedTitles: [],
};

/** How far back searches and clicks count. */
const RECENT_MS = 60 * 24 * 60 * 60 * 1000;

/** A candidate's signals: the last few hundred of each. */
export async function loadSignals(userId: string, profileId: string): Promise<CandidateSignals> {
  const since = new Date(Date.now() - RECENT_MS);
  const [applied, elsewhere, dismissed, saved, follows, searches, clicks] = await Promise.all([
    prisma.jobApplication.findMany({
      where: { candidateId: profileId },
      select: { jobId: true, job: { select: { title: true, companyId: true } } },
      orderBy: { appliedAt: 'desc' },
      take: 300,
    }),
    prisma.externalApplication.findMany({
      where: { userId, status: ExternalApplyStatus.APPLIED },
      select: { jobPostId: true, jobPost: { select: { title: true, companyId: true } } },
      orderBy: { firstClickAt: 'desc' },
      take: 300,
    }),
    prisma.dismissedRecommendation.findMany({
      where: { userId },
      select: {
        jobId: true,
        reason: true,
        job: { select: { title: true, companyId: true, location: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }),
    prisma.savedJob.findMany({
      where: { userId },
      select: { job: { select: { title: true, companyId: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.companyFollow.findMany({
      where: { userId },
      select: { companyId: true },
      take: 200,
    }),
    // Their own job searches (the search history they see), most used first
    prisma.searchHistory.findMany({
      where: { userId, searchType: 'JOB', lastSeenAt: { gte: since } },
      select: { query: true, location: true, hits: true },
      orderBy: [{ hits: 'desc' }, { lastSeenAt: 'desc' }],
      take: 20,
    }),
    // Jobs they went to apply to on the employer's site (whatever they answered)
    prisma.externalApplication.findMany({
      where: { userId, status: ExternalApplyStatus.CLICKED, firstClickAt: { gte: since } },
      select: { jobPost: { select: { title: true } } },
      orderBy: { firstClickAt: 'desc' },
      take: 40,
    }),
  ]);

  const excluded = new Set<string>();
  const likedTitles: RoleWords[] = [];
  const likedCompanies = new Set<string>();
  const like = (title: string | undefined, companyId: string | undefined) => {
    if (title && likedTitles.length < 40) likedTitles.push(roleWords(title));
    if (companyId) likedCompanies.add(companyId);
  };
  for (const a of applied) {
    excluded.add(a.jobId);
    like(a.job?.title, a.job?.companyId);
  }
  for (const e of elsewhere) {
    excluded.add(e.jobPostId);
    like(e.jobPost?.title, e.jobPost?.companyId);
  }
  for (const s of saved) like(s.job?.title, s.job?.companyId);

  const refusedCompanies = new Map<string, number>();
  const refusedTitles: RoleWords[] = [];
  const refusedPlaces = new Set<string>();
  for (const d of dismissed) {
    excluded.add(d.jobId);
    const reason = d.reason as DismissReason | null;
    if (d.job?.companyId && (reason === 'COMPANY' || reason === null)) {
      refusedCompanies.set(d.job.companyId, (refusedCompanies.get(d.job.companyId) ?? 0) + 1);
    }
    if (
      d.job?.title &&
      (reason === 'ROLE' || reason === 'SENIORITY') &&
      refusedTitles.length < 60
    ) {
      refusedTitles.push(roleWords(d.job.title));
    }
    if (reason === 'LOCATION' && d.job?.location) {
      const place = resolveIndiaPlace(d.job.location);
      refusedPlaces.add((place?.city ?? place?.state ?? d.job.location.trim()).toLowerCase());
    }
  }

  // Searches that name work ("data analyst"), not only a place or a company id
  const searched: CandidateSignals['searched'] = [];
  const searchedPlaces = new Set<string>();
  for (const s of searches) {
    const text = (s.query ?? '').trim().slice(0, 60);
    const words = roleWords(text);
    if (text && words.core.length && searched.length < 6) {
      if (!searched.some((q) => q.text.toLowerCase() === text.toLowerCase())) {
        searched.push({ text, words });
      }
    }
    const place = s.location ? resolveIndiaPlace(s.location) : null;
    const label = place?.city ?? place?.state;
    if (label) searchedPlaces.add(label.toLowerCase());
  }
  const clickedTitles = clicks
    .map((c) => c.jobPost?.title)
    .filter((t): t is string => !!t)
    .slice(0, 30)
    .map((t) => roleWords(t));

  return {
    excluded,
    refusedCompanies,
    refusedTitles,
    refusedPlaces,
    likedTitles,
    likedCompanies,
    followedCompanies: new Set(follows.map((f) => f.companyId)),
    searched,
    searchedPlaces,
    clickedTitles,
  };
}

/**
 * Why a job is in a candidate's list beyond its fit, for its card ("Like
 * your search “data analyst”"), or null.
 */
export function contextReason(job: JobFeatures, s: CandidateSignals): string | null {
  if (job.companyId && s.followedCompanies.has(job.companyId)) return 'From a company you follow';
  const words = roleWords(job.title);
  const search = s.searched.find((q) => titleSimilarity(q.words, words) >= 0.7);
  if (search) return `Like your search “${search.text}”`;
  if (s.likedTitles.some((t) => titleSimilarity(t, words) >= 0.8)) {
    return 'Like jobs you saved or applied to';
  }
  if (s.clickedTitles.some((t) => titleSimilarity(t, words) >= 0.8)) {
    return 'Like jobs you looked into';
  }
  if (job.companyId && s.likedCompanies.has(job.companyId)) {
    return 'From a company you were interested in';
  }
  return null;
}

/**
 * Points a job's place in the list moves by (not its score): newer jobs and
 * companies they follow or applied to lead; companies, roles and places they
 * turned down sink; a native employer leads an external posting a little.
 */
export function rankBoost(job: JobFeatures, s: CandidateSignals, now = Date.now()): number {
  let points = 0;
  if (job.postedAt) {
    const days = (now - job.postedAt.getTime()) / 86_400_000;
    if (days <= 3) points += 3;
    else if (days <= 7) points += 2;
    else if (days <= 14) points += 1;
    else if (days > 60) points -= 4;
    else if (days > 30) points -= 2;
  }
  if (job.companyId) {
    if (s.followedCompanies.has(job.companyId)) points += 4;
    else if (s.likedCompanies.has(job.companyId)) points += 2;
    const refused = s.refusedCompanies.get(job.companyId) ?? 0;
    if (refused >= 2) points -= 15;
    else if (refused === 1) points -= 5;
  }
  if (
    s.likedTitles.length ||
    s.refusedTitles.length ||
    s.searched.length ||
    s.clickedTitles.length
  ) {
    const words = roleWords(job.title);
    if (s.likedTitles.some((t) => titleSimilarity(t, words) >= 0.8)) points += 2;
    if (s.refusedTitles.some((t) => titleSimilarity(t, words) >= 0.8)) points -= 8;
    // What they've been searching for lately, and looked into applying to
    if (s.searched.some((q) => titleSimilarity(q.words, words) >= 0.7)) points += 3;
    else if (s.clickedTitles.some((t) => titleSimilarity(t, words) >= 0.8)) points += 2;
  }
  if (s.refusedPlaces.size && job.places.some((p) => s.refusedPlaces.has(p.label.toLowerCase()))) {
    points -= 4;
  }
  // Places they've been searching in
  if (
    s.searchedPlaces.size &&
    job.places.some((p) => s.searchedPlaces.has((p.city ?? p.state ?? '').toLowerCase()))
  ) {
    points += 1.5;
  }
  points += 3 * (Math.min(1, job.rankWeight) - 0.6);
  return points;
}
