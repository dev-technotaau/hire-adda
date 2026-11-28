import { prisma } from '../config/prisma';
import { holdsStageFeature } from '../config/stage-features';
import {
  applicantStandingsAmong,
  skillGapReportWith,
  type ApplicantStanding,
  type SkillGapReport,
  type StandingPeers,
} from '../matching/engine';
import { careerStage } from './career-stage';
import { bandClauses, bandFor, stageSearchContext, type StageBand } from './stage-insights.service';
import { fresherFriendlyClause, isAmbiguousSkill } from './stage-job-filters';
import { stageFeatureOn } from './stage-settings.service';

/** A report without the names also found in ordinary words ("Move", "Later") */
function withoutAmbiguous<T extends SkillGapReport>(report: T): T {
  return {
    ...report,
    skills: report.skills.filter((s) => !isAmbiguousSkill(s.name)),
    strengths: report.strengths.filter((s) => !isAmbiguousSkill(s)),
  };
}

/**
 * Candidate Premium's matching for each career stage
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md (27 Nov 2026):
 *  - FP1 (fresher toolkit): the skills that open the most entry-level jobs
 *    near them ("Add SQL: 120 more entry-level jobs in Pune match you well"):
 *    the skill gap report (matching/engine.ts) read on fresher-friendly jobs
 *    in their city, else across India;
 *  - EP2 (career toolkit): next-level roles they're close to: the same report
 *    on the jobs one band up (Mid → Senior), the step that gets them there;
 *  - FP3 / EP3: where they stand among a job's applicants at their stage
 *    (freshers among freshers, the rest among similar years), beside the
 *    standing among everyone (applicant standing, Premium).
 * No AI; the reports are kept as long as the skill gap report is.
 */

const NEXT_BAND: Record<StageBand['label'], StageBand | null> = {
  JUNIOR: { label: 'MID', min: 3, max: 6 },
  MID: { label: 'SENIOR', min: 6, max: 10 },
  SENIOR: { label: 'LEAD', min: 10, max: null },
  LEAD: null,
};

/** Fewer jobs than this in their city: the fresher report reads all of India */
const MIN_CITY_JOBS = 10;

export interface StageCoach {
  /** Switched on (Settings); off, nothing else is filled */
  enabled: boolean;
  stage: 'FRESHER' | 'EXPERIENCED';
  /** Not on the plan's toolkit for their stage (nothing is computed) */
  locked: boolean;
  /** FP1 */
  fresherSkills: (SkillGapReport & { city: string | null }) | null;
  /** EP2 */
  nextLevel: (SkillGapReport & { band: StageBand }) | null;
}

async function profileStage(userId: string) {
  const profile = await prisma.candidateProfile.findUnique({
    where: { userId },
    select: {
      experienceLevel: true,
      experienceYears: true,
      totalExperienceMonths: true,
      workStatus: true,
      hasCareerBreak: true,
      experience: true,
      education: true,
    },
  });
  if (!profile) return null;
  const years =
    profile.experienceYears > 0
      ? profile.experienceYears
      : profile.totalExperienceMonths
        ? profile.totalExperienceMonths / 12
        : 0;
  return { view: careerStage(profile), years };
}

export async function stageCoach(userId: string): Promise<StageCoach | null> {
  const p = await profileStage(userId);
  if (!p) return null;
  const fresher = p.view.stage === 'FRESHER';
  if (!(await stageFeatureOn('stageCoach'))) {
    return {
      enabled: false,
      stage: p.view.stage,
      locked: false,
      fresherSkills: null,
      nextLevel: null,
    };
  }
  const holds = await holdsStageFeature(userId, fresher ? 'fresherToolkit' : 'careerToolkit');
  if (!holds) {
    return {
      enabled: true,
      stage: p.view.stage,
      locked: true,
      fresherSkills: null,
      nextLevel: null,
    };
  }

  if (fresher) {
    const ctx = await stageSearchContext(userId);
    const city = ctx?.city ?? null;
    let report = city
      ? await skillGapReportWith(userId, {
          key: `entry-near:${city}`,
          filter: [fresherFriendlyClause(), { term: { placeCities: city } }],
        })
      : null;
    let where: string | null = city;
    if (!report || report.jobs < MIN_CITY_JOBS) {
      report = await skillGapReportWith(userId, {
        key: 'entry',
        filter: [fresherFriendlyClause()],
      });
      where = null;
    }
    return {
      enabled: true,
      stage: 'FRESHER',
      locked: false,
      fresherSkills: report ? withoutAmbiguous({ ...report, city: where }) : null,
      nextLevel: null,
    };
  }

  const next = NEXT_BAND[bandFor(p.years).label];
  const clauses = next ? bandClauses(next) : null;
  const report =
    next && clauses
      ? await skillGapReportWith(userId, {
          key: `next-level:${next.label}`,
          filter: clauses.filter,
          mustNot: clauses.mustNot,
        })
      : null;
  return {
    enabled: true,
    stage: 'EXPERIENCED',
    locked: false,
    fresherSkills: null,
    nextLevel: report && next ? withoutAmbiguous({ ...report, band: next }) : null,
  };
}

/**
 * Standing among peers for jobs a candidate applied to (FP3, EP3): null
 * when they don't hold their stage's toolkit. `label` says who the peers are.
 */
export async function peerStandings(
  userId: string,
  jobIds: string[]
): Promise<{ label: string; standings: Map<string, ApplicantStanding> } | null> {
  const p = await profileStage(userId);
  if (!p) return null;
  const fresher = p.view.stage === 'FRESHER';
  if (!(await holdsStageFeature(userId, fresher ? 'fresherToolkit' : 'careerToolkit'))) {
    return null;
  }
  const band = bandFor(p.years);
  const peers: StandingPeers = fresher
    ? { kind: 'FRESHERS' }
    : { kind: 'YEARS', min: band.label === 'JUNIOR' ? 1 : band.min, max: band.max };
  const label = fresher
    ? 'freshers'
    : band.max === null
      ? `applicants with ${band.min}+ years`
      : `applicants with ${peers.kind === 'YEARS' ? peers.min : band.min}–${band.max} years`;
  return { label, standings: await applicantStandingsAmong(userId, jobIds, peers) };
}
