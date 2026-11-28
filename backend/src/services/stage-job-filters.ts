import { NoticePeriodPreference } from '@prisma/client';

/**
 * Job search clauses for each career stage
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md (27 Nov 2026): F1, E1, E5
 * and H1–H3. One definition each, used by the job search filters
 * (search.service) and the stage cards that count and aggregate the same jobs
 * (stage-insights.service), so a card's "412 jobs" is the list its link opens.
 * OpenSearch query clauses over the jobs index; a field the live index doesn't
 * have yet (before its rebuild) simply matches nothing.
 */

type Clause = Record<string, unknown>;

const missing = (field: string): Clause => ({ bool: { must_not: [{ exists: { field } }] } });

/**
 * F1: open to freshers for real. The job's known experience starts at 0 or 1
 * year, or it's an internship. A level tag alone doesn't count: on imported
 * jobs it's often a guess.
 */
export function fresherFriendlyClause(): Clause {
  return {
    bool: {
      should: [
        {
          bool: {
            filter: [{ range: { experienceMin: { lte: 1 } } }],
            must_not: [{ term: { experienceKnown: false } }],
          },
        },
        { term: { type: 'INTERNSHIP' } },
      ],
      minimum_should_match: 1,
    },
  };
}

/**
 * E1: at a candidate's level, a year either side: the job asks no more than
 * a year over their experience and isn't capped more than a year under it.
 * Only jobs whose experience is known.
 */
export function atLevelClauses(years: number): { filter: Clause[]; mustNot: Clause[] } {
  const y = Math.max(0, Math.min(50, Math.round(years)));
  return {
    filter: [
      { range: { experienceMin: { lte: y + 1 } } },
      {
        bool: {
          should: [
            missing('experienceMax'),
            { range: { experienceMax: { gte: Math.max(0, y - 1) } } },
          ],
          minimum_should_match: 1,
        },
      },
    ],
    mustNot: [{ term: { experienceKnown: false } }],
  };
}

/** What a job's level says against a candidate's years (E1's mark on cards). */
export function levelFit(
  job: {
    experienceMin?: number | null;
    experienceMax?: number | null;
    experienceKnown?: boolean | null;
  },
  years: number
): 'ABOVE' | 'BELOW' | 'FITS' | null {
  if (job.experienceKnown === false) return null;
  const min = typeof job.experienceMin === 'number' ? job.experienceMin : null;
  const max = typeof job.experienceMax === 'number' ? job.experienceMax : null;
  if (min === null && max === null) return null;
  if (min !== null && min > years + 1) return 'ABOVE';
  if (max !== null && max < years - 1) return 'BELOW';
  return 'FITS';
}

/**
 * E5: descriptions that welcome a career break or a returnship. Phrases, not
 * words: "break" alone is in every shift description.
 */
export const RETURNER_PHRASES = [
  'career break',
  'career-break',
  'returnship',
  'return to work',
  'returning to work',
  'return-to-work',
  'restart your career',
  'career restart',
  'relaunch your career',
  'second career',
  'women returning',
  'returning professionals',
  'back to work programme',
  'back to work program',
];

export function returnerClause(): Clause {
  return {
    bool: {
      should: RETURNER_PHRASES.flatMap((p) => [
        { match_phrase: { title: p } },
        { match_phrase: { description: p } },
        { match_phrase: { requirements: p } },
      ]),
      minimum_should_match: 1,
    },
  };
}

/**
 * H1: walk-in drives not yet over. A drive with dates counts until its last
 * day; one whose dates are only in its description, for three weeks after
 * it's published.
 */
export function walkInUpcomingClauses(): Clause[] {
  return [
    { term: { isWalkIn: true } },
    {
      bool: {
        should: [
          { range: { walkInEndDate: { gte: 'now/d' } } },
          {
            bool: {
              filter: [missing('walkInEndDate'), { range: { walkInStartDate: { gte: 'now/d' } } }],
            },
          },
          {
            bool: {
              filter: [
                missing('walkInEndDate'),
                missing('walkInStartDate'),
                { range: { publishedAt: { gte: 'now-21d/d' } } },
              ],
            },
          },
        ],
        minimum_should_match: 1,
      },
    },
  ];
}

/** Notice periods, shortest first (as jobs state them). */
const NOTICE_ORDER: NoticePeriodPreference[] = [
  NoticePeriodPreference.IMMEDIATE,
  NoticePeriodPreference.FIFTEEN_DAYS,
  NoticePeriodPreference.ONE_MONTH,
  NoticePeriodPreference.TWO_MONTHS,
  NoticePeriodPreference.THREE_MONTHS,
];

/**
 * H2: jobs that accept a notice period: those that state it, a longer one
 * (a job that takes two months' notice takes one), or "negotiable". Jobs that
 * state nothing aren't included: the filter promises an accepting job.
 */
export function noticeWithinClause(notice: NoticePeriodPreference): Clause | null {
  if (notice === NoticePeriodPreference.NEGOTIABLE) {
    return { terms: { noticePeriodPreference: [NoticePeriodPreference.NEGOTIABLE] } };
  }
  const at = NOTICE_ORDER.indexOf(notice);
  if (at < 0) return null;
  return {
    terms: {
      noticePeriodPreference: [...NOTICE_ORDER.slice(at), NoticePeriodPreference.NEGOTIABLE],
    },
  };
}

/** A candidate's notice in the jobs' terms; serving notice counts the days left. */
export function noticeBucket(input: {
  noticePeriod?: string | null;
  servingNoticePeriod?: boolean | null;
  lastWorkingDay?: Date | string | null;
  now?: Date;
}): NoticePeriodPreference | null {
  if (input.servingNoticePeriod && input.lastWorkingDay) {
    const last = new Date(input.lastWorkingDay);
    if (!Number.isNaN(last.getTime())) {
      const days = Math.ceil((last.getTime() - (input.now ?? new Date()).getTime()) / 86_400_000);
      return days <= 0
        ? NoticePeriodPreference.IMMEDIATE
        : days <= 15
          ? NoticePeriodPreference.FIFTEEN_DAYS
          : days <= 30
            ? NoticePeriodPreference.ONE_MONTH
            : days <= 60
              ? NoticePeriodPreference.TWO_MONTHS
              : NoticePeriodPreference.THREE_MONTHS;
    }
  }
  switch (input.noticePeriod) {
    case 'IMMEDIATE':
      return NoticePeriodPreference.IMMEDIATE;
    case 'FIFTEEN_DAYS':
      return NoticePeriodPreference.FIFTEEN_DAYS;
    case 'THIRTY_DAYS':
      return NoticePeriodPreference.ONE_MONTH;
    case 'SIXTY_DAYS':
      return NoticePeriodPreference.TWO_MONTHS;
    case 'NINETY_DAYS':
    case 'MORE_THAN_NINETY_DAYS':
      return NoticePeriodPreference.THREE_MONTHS;
    default:
      return null;
  }
}

export interface Eligibility {
  /** Year of passing */
  batch?: number | null;
  /** SpecificDegree values, with ANY_GRADUATE / ANY_POSTGRADUATE where they hold one */
  degrees?: string[];
  /** Fields of study, as jobs label them */
  branches?: string[];
}

/**
 * H3: jobs open to a candidate's batch, degree and field of study. Each of
 * the three counts only where the job states it, and the job must state at
 * least one of the candidate's: a job that says nothing isn't "open to you".
 */
export function openToClauses(e: Eligibility): Clause[] {
  const clauses: Clause[] = [];
  const stated: Clause[] = [];
  const fits = (field: string, values: Array<string | number>) => ({
    bool: { should: [missing(field), { terms: { [field]: values } }], minimum_should_match: 1 },
  });
  if (e.batch) {
    clauses.push(fits('eligibleBatches', [e.batch]));
    stated.push({ exists: { field: 'eligibleBatches' } });
  }
  if (e.degrees?.length) {
    clauses.push(fits('specificDegrees', e.degrees));
    stated.push({ exists: { field: 'specificDegrees' } });
  }
  if (e.branches?.length) {
    clauses.push(fits('degreeSpecializations', e.branches));
    stated.push({ exists: { field: 'degreeSpecializations' } });
  }
  if (!stated.length) return [];
  return [...clauses, { bool: { should: stated, minimum_should_match: 1 } }];
}

/**
 * Skill names the job reader also finds in ordinary words ("Move", "Branch",
 * "Later", "Metal"…): measured on live fresher jobs, 27 Nov 2026. Kept off
 * the career-stage cards and reports, which would otherwise tell a fresher to
 * learn "Move". The reader itself is unchanged (ingest/pipeline/skills.ts).
 */
export const AMBIGUOUS_SKILL_NAMES: readonly string[] = [
  'Move',
  'Branch',
  'LESS',
  'Less',
  'Segment',
  'Adjust',
  'Foundation',
  'Later',
  'Metal',
  'Hypothesis',
  'Outreach',
  'Lean',
  'Go',
  'Scalability',
  'Pipeline',
  'Spring',
  'Express',
  'Shell',
  'Chef',
];

const AMBIGUOUS = new Set(AMBIGUOUS_SKILL_NAMES.map((s) => s.toLowerCase()));

/** Whether a skill name is one of those ordinary words. */
export function isAmbiguousSkill(name: string): boolean {
  return AMBIGUOUS.has(name.trim().toLowerCase());
}
