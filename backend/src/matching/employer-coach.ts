/**
 * The employer's side of the match coach (20 Nov 2026, the employer job
 * plans), in three parts:
 *
 * - The applicant breakdown: one person against one job, as the employer
 *   reads it: everything the job asks checked (met, close, missing,
 *   unknown), what holds the match down, a verdict (shortlist, worth a look,
 *   a stretch, not a fit), and the one change to the job that would lift
 *   them most, with the score they'd reach.
 * - The job coach: the job against its talent pool (the people employers may
 *   find who are most like it): how many fit it strongly or well, what
 *   rules out most of those who fit on role and skills, the changes to the
 *   job that would reach more of them (each scored again over the whole
 *   pool), and what people in the role have and ask (their skills, years,
 *   pay expectations, notice).
 * - Close fits: people the job fits a little (35–54%) whom one of those
 *   changes lifts to 60% or more, each with that change.
 *
 * Only what the employer may see already reaches the words: a profile's
 * card fields and the match's own reasons. Never age, gender or anything a
 * candidate keeps private; nothing about interviews. Pure: no database.
 */
import type { CandidateFeatures, JobFeatures, Place, SkillAsked } from './features';
import { NOTICE_DAYS, NOTICE_PREF_DAYS } from './features';
import {
  AREA_LABEL,
  MODE_LABEL,
  TYPE_LABEL,
  explainMatch,
  lpa,
  rangeText,
  scoreMatch,
  yearsText,
  type MatchExplanation,
  type MatchLabel,
  type MatchLimit,
} from './score';
import type { CheckStatus, RequirementCheck } from './coach';
import { skillCredit } from './vocabulary';

// ── Shared ─────────────────────────────────────────────────────────────

/** A strong match: what instant alerts and the "strong" counts use. */
export const STRONG = 70;
/** A good match. */
export const GOOD = 55;
/** A close fit reaches this with one change to the job. */
export const CLOSE_FIT_TARGET = 60;
/** A close fit starts here. */
export const CLOSE_FIT_FROM = 35;

const EDUCATION_TEXT: Readonly<Record<number, string>> = {
  1: 'Class 10',
  2: 'Class 12',
  3: 'A diploma',
  4: 'A bachelor’s degree',
  5: 'A master’s degree',
  6: 'A PhD',
  7: 'Post-doctoral work',
};

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const words = (code: string) => upper(code.toLowerCase().replace(/_/g, ' '));

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** How well a profile covers one skill a job asks: the best credit and which skill gave it. */
function skillRead(want: SkillAsked, c: CandidateFeatures): { credit: number; via: string | null } {
  let credit = 0;
  let via: string | null = null;
  for (const have of c.skills) {
    const base = skillCredit(want.key, have.key);
    if (base <= 0) continue;
    const value = base * (0.7 + 0.3 * have.strength);
    if (value > credit) {
      credit = value;
      via = have.name;
    }
  }
  return { credit, via };
}

/** The skills a job's skills fit reads: its required ones, else its nice-to-have ones. */
const askedSkills = (j: JobFeatures) => (j.skills.length ? j.skills : j.niceSkills);

function statusOf(score: number | null, met: number, partly: number): CheckStatus {
  if (score === null) return 'unknown';
  return score >= met ? 'met' : score >= partly ? 'partly' : 'missing';
}

/** The job's pay as the employer wrote it (theirs to see, shown or not). */
function payText(j: JobFeatures): string {
  const { salaryMin: min, salaryMax: max } = j;
  if (min !== null && max !== null && max > min) return `${lpa(min)} – ${lpa(max)}`;
  if (max !== null) return `Up to ${lpa(max)}`;
  return min !== null ? `From ${lpa(min)}` : 'Pay';
}

/** The longest notice a job accepts, in days. */
const acceptsDays = (j: JobFeatures) =>
  j.noticePrefs.length ? Math.max(...j.noticePrefs.map((n) => NOTICE_PREF_DAYS[n] ?? 0)) : 365;

/** The job's notice preference that accepts `days`. */
function noticePrefFor(days: number): string {
  if (days <= 0) return 'IMMEDIATE';
  if (days <= 15) return 'FIFTEEN_DAYS';
  if (days <= 30) return 'ONE_MONTH';
  if (days <= 60) return 'TWO_MONTHS';
  return days <= 90 ? 'THREE_MONTHS' : 'NEGOTIABLE';
}

const placeKey = (p: Place) => (p.city ?? p.state ?? p.label).toLowerCase();

// ── Changes to a job ───────────────────────────────────────────────────

export type JobChangeKind =
  | 'experience'
  | 'skill'
  | 'remote'
  | 'hybrid'
  | 'place'
  | 'pay'
  | 'education'
  | 'notice'
  | 'licence'
  | 'languages';

/** A change the employer could make to the job, and the job with it made. */
interface JobChangeSpec {
  id: string;
  kind: JobChangeKind;
  title: string;
  detail: string;
  apply: (j: JobFeatures) => JobFeatures;
}

function lessExperience(j: JobFeatures, min: number): JobChangeSpec | null {
  const from = j.expMin ?? 0;
  if (min >= from || (j.expMax !== null && min > j.expMax)) return null;
  return {
    id: `experience:min:${min}`,
    kind: 'experience',
    title: min <= 0 ? 'Open it to freshers too' : `Accept ${min}+ years`,
    detail: `Instead of ${rangeText(j.expMin, j.expMax)}`,
    apply: (x) => ({ ...x, expMin: min }),
  };
}

function moreExperience(j: JobFeatures, max: number): JobChangeSpec | null {
  if (j.expMax === null || max <= j.expMax) return null;
  return {
    id: `experience:max:${max}`,
    kind: 'experience',
    title: `Accept up to ${max} years`,
    detail: `Instead of ${rangeText(j.expMin, j.expMax)}`,
    apply: (x) => ({ ...x, expMax: max }),
  };
}

function skillOptional(j: JobFeatures, skill: SkillAsked): JobChangeSpec | null {
  // A job's last must-have would turn its nice-to-haves into what it asks
  if (j.skills.length < 2 || !j.skills.some((s) => s.key === skill.key)) return null;
  return {
    id: `skill:${skill.key}`,
    kind: 'skill',
    title: `Make ${skill.name} nice to have`,
    detail: 'Instead of a must-have skill',
    apply: (x) => ({
      ...x,
      skills: x.skills.filter((s) => s.key !== skill.key),
      niceSkills: [...x.niceSkills, skill],
    }),
  };
}

const REMOTE_CHANGE: JobChangeSpec = {
  id: 'remote',
  kind: 'remote',
  title: 'Hire remotely',
  detail: 'Open the role to people anywhere',
  apply: (x) => ({ ...x, remote: true, workMode: 'REMOTE' }),
};

const HYBRID_CHANGE: JobChangeSpec = {
  id: 'hybrid',
  kind: 'hybrid',
  title: 'Allow hybrid work',
  detail: 'Instead of on-site only',
  apply: (x) => ({ ...x, workMode: 'HYBRID' }),
};

function addPlace(place: Place): JobChangeSpec {
  return {
    id: `place:${placeKey(place)}`,
    kind: 'place',
    title: `Add ${place.label} as a location`,
    detail: 'Hire there as well',
    apply: (x) => ({ ...x, anyPlace: false, places: [...x.places, place] }),
  };
}

function payUpTo(j: JobFeatures, top: number): JobChangeSpec | null {
  const now = j.salaryMax ?? j.salaryMin;
  if (now === null || top <= now) return null;
  const rounded =
    top >= 100_000 ? Math.round(top / 10_000) * 10_000 : Math.round(top / 1000) * 1000;
  return {
    id: `pay:${rounded}`,
    kind: 'pay',
    title: `Pay up to ${lpa(rounded)}`,
    detail: `Now ${lower(payText(j))}`,
    apply: (x) => ({ ...x, salaryMax: rounded }),
  };
}

function educationTo(j: JobFeatures, rank: number): JobChangeSpec | null {
  if (j.educationRank === null || rank >= j.educationRank || rank < 1) return null;
  return {
    id: `education:${rank}`,
    kind: 'education',
    title: `Accept ${lower(EDUCATION_TEXT[rank] ?? 'less education')}`,
    detail: `Instead of ${lower(EDUCATION_TEXT[j.educationRank] ?? 'what you ask')}`,
    apply: (x) => ({ ...x, educationRank: rank, degrees: [] }),
  };
}

function noticeUpTo(j: JobFeatures, days: number): JobChangeSpec | null {
  if (!j.noticePrefs.length || days <= acceptsDays(j)) return null;
  const pref = noticePrefFor(days);
  return {
    id: `notice:${pref}`,
    kind: 'notice',
    title:
      pref === 'NEGOTIABLE' ? 'Make the notice period negotiable' : `Accept ${days} days’ notice`,
    detail: 'People who can’t join as soon as you ask',
    apply: (x) => ({ ...x, noticePrefs: [...x.noticePrefs, pref] }),
  };
}

const LICENCE_CHANGE: JobChangeSpec = {
  id: 'licence',
  kind: 'licence',
  title: 'Make the driving licence optional',
  detail: 'If the work can be done without one',
  apply: (x) => ({ ...x, drivingLicense: null }),
};

function languagesOptional(languages: string[]): JobChangeSpec | null {
  if (!languages.length) return null;
  const names = languages.map(upper);
  return {
    id: `languages:${languages.join('+')}`,
    kind: 'languages',
    title: `Make ${joinList(names)} optional`,
    detail: 'If the work doesn’t need it',
    apply: (x) => ({ ...x, languages: x.languages.filter((l) => !languages.includes(l)) }),
  };
}

// ── The applicant breakdown ────────────────────────────────────────────

export type EmployerVerdictKind = 'SHORTLIST' | 'CONSIDER' | 'STRETCH' | 'NOT_A_FIT';

export interface EmployerVerdict {
  kind: EmployerVerdictKind;
  title: string;
  detail: string;
}

/** What holds a match down, in words. */
export interface EmployerBlocker {
  key: MatchLimit['key'];
  cap: number;
  text: string;
}

/** A change to the job, scored for one person or a pool. */
export interface ScoredChange {
  id: string;
  kind: JobChangeKind;
  title: string;
  detail: string;
  /** The score with the change made */
  projected: number;
  /** The points it adds */
  gain: number;
}

export interface ApplicantBreakdown {
  score: number;
  label: MatchLabel;
  /** How much of what the job asks their profile says, 0–1 */
  confidence: number;
  verdict: EmployerVerdict;
  checklist: RequirementCheck[];
  blockers: EmployerBlocker[];
  /** What fits, most telling first */
  strengths: string[];
  /** What doesn't, most telling first */
  concerns: string[];
  /** The one change to the job that lifts them most (5 points or more) */
  oneChange: ScoredChange | null;
}

/** What a plan without the breakdown sees: the match, its top reasons and main gap. */
export interface BreakdownPreview {
  score: number;
  label: MatchLabel;
  reasons: string[];
  gap: string | null;
  /** How many of the job's requirements they meet, partly meet, miss */
  checks: { met: number; partly: number; missing: number };
}

function employerChecklist(
  c: CandidateFeatures,
  j: JobFeatures,
  ex: MatchExplanation
): RequirementCheck[] {
  const { parts } = ex;
  const out: RequirementCheck[] = [];
  const adj = (key: string) => ex.adjustments.find((a) => a.key === key);

  out.push({
    group: 'role',
    label: j.title,
    status: statusOf(parts.role.score, 0.8, 0.5),
    detail:
      parts.role.score === null
        ? 'Their profile doesn’t name a role'
        : (parts.role.reason ?? parts.role.gap ?? 'Partly this kind of role'),
  });

  for (const want of askedSkills(j).slice(0, 15)) {
    const { credit, via } = skillRead(want, c);
    const status: CheckStatus = !c.skills.length
      ? 'unknown'
      : credit >= 0.65
        ? 'met'
        : credit >= 0.3
          ? 'partly'
          : 'missing';
    out.push({
      group: 'skills',
      label: want.name,
      status,
      detail:
        status === 'met'
          ? via && via.toLowerCase() !== want.name.toLowerCase()
            ? `Lists ${via}`
            : 'Lists it'
          : status === 'partly'
            ? `Close: lists ${via}`
            : status === 'unknown'
              ? 'No skills on their profile'
              : 'Doesn’t list it',
    });
  }
  if (j.skills.length && j.niceSkills.length) {
    for (const nice of j.niceSkills.slice(0, 8)) {
      const { credit, via } = skillRead(nice, c);
      out.push({
        group: 'niceSkills',
        label: nice.name,
        status: credit >= 0.65 ? 'met' : 'missing',
        detail:
          credit >= 0.65
            ? via && via.toLowerCase() !== nice.name.toLowerCase()
              ? `Lists ${via}`
              : 'Lists it'
            : 'Not listed (nice to have)',
      });
    }
  }

  if (j.expMin !== null || j.expMax !== null) {
    out.push({
      group: 'experience',
      label: upper(rangeText(j.expMin, j.expMax)),
      status: statusOf(parts.experience.score, 0.9, 0.5),
      detail: c.years > 0 ? `Has ${yearsText(c.years)}` : 'A fresher, or no experience listed',
    });
  }

  const where = j.remote
    ? 'Remote'
    : j.anyPlace
      ? 'Anywhere in India'
      : j.places
          .map((p) => p.label)
          .slice(0, 2)
          .join(', ');
  if (where) {
    out.push({
      group: 'location',
      label: where,
      status: statusOf(parts.location.score, 0.9, 0.55),
      detail:
        parts.location.score === null
          ? 'Doesn’t say where they live or want to work'
          : (parts.location.reason ?? parts.location.gap),
    });
  }

  if (j.salaryMin !== null || j.salaryMax !== null) {
    out.push({
      group: 'pay',
      label: payText(j),
      status: statusOf(parts.salary.score, 1, 0.5),
      detail:
        c.expectedAnnual === null
          ? 'Doesn’t say what they expect'
          : (parts.salary.reason ?? parts.salary.gap),
    });
  }

  if (j.type) {
    out.push({
      group: 'jobType',
      label: TYPE_LABEL[j.type] ?? words(j.type),
      status: statusOf(parts.jobType.score, 1, 0.6),
      detail:
        parts.jobType.score === null
          ? 'Doesn’t say which job types they want'
          : (parts.jobType.reason ?? parts.jobType.gap),
    });
  }
  if (j.workMode) {
    out.push({
      group: 'workMode',
      label: MODE_LABEL[j.workMode] ?? words(j.workMode),
      status: statusOf(parts.workMode.score, 1, 0.6),
      detail:
        parts.workMode.score === null
          ? 'Doesn’t say how they want to work'
          : (parts.workMode.reason ?? parts.workMode.gap),
    });
  }
  if (j.educationRank !== null) {
    out.push({
      group: 'education',
      label: EDUCATION_TEXT[j.educationRank] ?? 'Education',
      status: statusOf(parts.education.score, 1, 0.45),
      detail:
        parts.education.score === null
          ? 'No education on their profile'
          : (parts.education.reason ??
            parts.education.gap ??
            'Meets the level; a different degree than you name'),
    });
  }
  if (j.area && j.area !== 'OTHER' && AREA_LABEL[j.area]) {
    out.push({
      group: 'field',
      label: upper(AREA_LABEL[j.area]),
      status: statusOf(parts.domain.score, 0.7, 0.4),
      detail:
        parts.domain.reason ??
        (parts.domain.score === null ? 'Doesn’t say their field' : 'Works in another field'),
    });
  }

  if (j.noticePrefs.length) {
    const item = adj('notice');
    const days = acceptsDays(j);
    out.push({
      group: 'notice',
      label:
        days >= 365
          ? 'Notice period negotiable'
          : days === 0
            ? 'Join now'
            : `Join within ${days} days`,
      status: item ? (item.met ? 'met' : 'missing') : 'unknown',
      detail: item?.text ?? 'Doesn’t say their notice period',
    });
  }
  if (j.shift) {
    const item = adj('shift');
    out.push({
      group: 'shift',
      label: `${words(j.shift)} shift`,
      status: item ? (item.met ? 'met' : 'missing') : 'unknown',
      detail: item ? (item.met ? 'Works this shift' : item.text) : 'Doesn’t say which shift',
    });
  }
  if (j.drivingLicense) {
    const item = adj('licence');
    out.push({
      group: 'licence',
      label: `${words(j.drivingLicense)} driving licence`,
      status: item?.met ? 'met' : 'missing',
      detail: item?.text,
    });
  }
  if (j.languages.length) {
    const item = adj('languages');
    out.push({
      group: 'languages',
      label: joinList(j.languages.map(upper)),
      status: item ? (item.met ? 'met' : 'missing') : 'unknown',
      detail: item
        ? item.met
          ? 'Speaks them'
          : item.text
        : 'Doesn’t list the languages they speak',
    });
  }
  return out;
}

function employerBlockers(ex: MatchExplanation): EmployerBlocker[] {
  return ex.limits.map((limit) => {
    let text: string;
    if (limit.key === 'work') {
      text = `Their role and skills fit this job only in part, which keeps the match at ${limit.cap}% or less`;
    } else if (limit.key === 'otherWork') {
      text = `Different work from this job, so the match stays at ${limit.cap}% or less`;
    } else {
      const gap = ex.parts[limit.key].gap;
      const label = ex.result.dimensions.find((d) => d.key === limit.key)?.label ?? 'This';
      text = gap
        ? `${gap}: that keeps the match at ${limit.cap}% or less`
        : `${label} keeps the match at ${limit.cap}% or less`;
    }
    return { key: limit.key, cap: limit.cap, text };
  });
}

function employerVerdict(ex: MatchExplanation, blockers: EmployerBlocker[]): EmployerVerdict {
  const { score, reasons, gaps, confidence } = ex.result;
  const hard = blockers.find((b) => b.cap <= 50);
  const unsure =
    confidence < 0.5 ? ' Their profile leaves parts of this unknown, so it’s a rough read.' : '';
  // A cap that barely bites (the work fit holding 97 at 95) doesn't stand in the way
  if (score >= STRONG && !blockers.some((b) => b.cap < 75)) {
    return {
      kind: 'SHORTLIST',
      title: 'Shortlist: a strong fit',
      detail: `${reasons[0] ? `${reasons[0]}.` : 'They fit what this job asks.'}${unsure}`,
    };
  }
  if (score >= GOOD && !hard) {
    return {
      kind: 'CONSIDER',
      title: 'Worth a look',
      detail: gaps[0]
        ? `Most of what you ask fits. Check this: ${lower(gaps[0])}.${unsure}`
        : `${reasons[0] ? `${reasons[0]}.` : 'Most of what you ask fits.'}${unsure}`,
    };
  }
  if (score >= 40 && !hard) {
    return {
      kind: 'STRETCH',
      title: 'A stretch',
      detail: `${gaps[0] ? `${gaps[0]}.` : 'Parts of this job are outside their profile.'}${unsure}`,
    };
  }
  return {
    kind: 'NOT_A_FIT',
    title: 'Not a fit for this job',
    detail: `${hard ? `${hard.text}.` : gaps[0] ? `${gaps[0]}.` : 'Their profile points to different work.'}${unsure}`,
  };
}

/** The changes to the job that would meet one person where they fall short. */
function changesFor(c: CandidateFeatures, j: JobFeatures, ex: MatchExplanation): JobChangeSpec[] {
  const { parts } = ex;
  const out: Array<JobChangeSpec | null> = [];
  const adj = (key: string) => ex.adjustments.find((a) => a.key === key);

  if (parts.experience.score !== null && parts.experience.score < 0.9) {
    const min = j.expMin ?? 0;
    if (c.years < min) {
      if (min - c.years <= 4) out.push(lessExperience(j, Math.max(0, Math.floor(c.years))));
    } else if (j.expMax !== null) {
      out.push(moreExperience(j, Math.ceil(c.years)));
    }
  }
  if (c.skills.length && j.skills.length >= 2) {
    const missing = j.skills.filter((want) => skillRead(want, c).credit < 0.65);
    for (const want of missing.slice(0, 3)) out.push(skillOptional(j, want));
  }
  if (!j.remote && parts.location.score !== null && parts.location.score < 0.55) {
    const home = c.preferredPlaces[0] ?? c.currentPlace;
    if (home) out.push(addPlace(home));
    out.push(REMOTE_CHANGE);
  }
  if (
    parts.salary.score !== null &&
    parts.salary.score < 0.75 &&
    c.expectedAnnual !== null &&
    c.expectedAnnual <= 1.5 * ((j.salaryMax ?? j.salaryMin) as number)
  ) {
    out.push(payUpTo(j, c.expectedAnnual));
  }
  if (parts.workMode.score !== null && parts.workMode.score < 0.6 && j.workMode === 'ON_SITE') {
    if (c.workModes.includes('HYBRID')) out.push(HYBRID_CHANGE);
    else if (c.workModes.includes('REMOTE')) out.push(REMOTE_CHANGE);
  }
  if (parts.education.score !== null && parts.education.score < 0.45 && c.educationRank !== null) {
    out.push(educationTo(j, c.educationRank));
  }
  const notice = adj('notice');
  if (notice && !notice.met && c.notice && NOTICE_DAYS[c.notice] !== undefined) {
    out.push(noticeUpTo(j, NOTICE_DAYS[c.notice]));
  }
  const licence = adj('licence');
  if (licence && !licence.met) out.push(LICENCE_CHANGE);
  const languages = adj('languages');
  if (languages && !languages.met) out.push(languagesOptional(languages.missing ?? []));
  const seen = new Set<string>();
  return out.filter((x): x is JobChangeSpec => {
    if (!x || seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  });
}

/** Everything the breakdown says about candidate `c` for job `j`. */
export function applicantBreakdown(c: CandidateFeatures, j: JobFeatures): ApplicantBreakdown {
  const ex = explainMatch(c, j, { perspective: 'employer' });
  const score = ex.result.score;
  const blockers = employerBlockers(ex);
  let oneChange: ScoredChange | null = null;
  for (const change of changesFor(c, j, ex)) {
    const projected = scoreMatch(c, change.apply(j), { perspective: 'employer' }).score;
    const gain = projected - score;
    if (gain >= 5 && (!oneChange || gain > oneChange.gain)) {
      oneChange = {
        id: change.id,
        kind: change.kind,
        title: change.title,
        detail: change.detail,
        projected,
        gain,
      };
    }
  }
  return {
    score,
    label: ex.result.label,
    confidence: ex.result.confidence,
    verdict: employerVerdict(ex, blockers),
    checklist: employerChecklist(c, j, ex),
    blockers,
    strengths: ex.result.reasons,
    concerns: ex.result.gaps,
    oneChange,
  };
}

/** Whether a person lists every must-have skill of the job (false when it names none). */
export function meetsMustHaves(c: CandidateFeatures, j: JobFeatures): boolean {
  return j.skills.length > 0 && j.skills.every((want) => skillRead(want, c).credit >= 0.65);
}

/**
 * A close fit: the change to the job that lifts someone it fits a little
 * (35–54%) to CLOSE_FIT_TARGET or more, the highest it reaches; else null.
 */
export function closeFitChange(
  c: CandidateFeatures,
  j: JobFeatures,
  ex: MatchExplanation = explainMatch(c, j, { perspective: 'employer' })
): ScoredChange | null {
  const score = ex.result.score;
  if (score < CLOSE_FIT_FROM || score >= GOOD) return null;
  let best: ScoredChange | null = null;
  for (const change of changesFor(c, j, ex)) {
    const projected = scoreMatch(c, change.apply(j), { perspective: 'employer' }).score;
    if (projected >= CLOSE_FIT_TARGET && (!best || projected > best.projected)) {
      best = {
        id: change.id,
        kind: change.kind,
        title: change.title,
        detail: change.detail,
        projected,
        gain: projected - score,
      };
    }
  }
  return best;
}

/** The breakdown as a plan without it sees it. */
export function breakdownPreview(b: ApplicantBreakdown): BreakdownPreview {
  const count = (status: CheckStatus) => b.checklist.filter((x) => x.status === status).length;
  return {
    score: b.score,
    label: b.label,
    reasons: b.strengths.slice(0, 3),
    gap: b.concerns[0] ?? null,
    checks: { met: count('met'), partly: count('partly'), missing: count('missing') },
  };
}

// ── The job coach ──────────────────────────────────────────────────────

export type PoolLimitKey =
  | 'experience'
  | 'location'
  | 'salary'
  | 'workMode'
  | 'jobType'
  | 'education'
  | 'skills'
  | 'notice'
  | 'licence'
  | 'languages';

/** What rules out people who fit on role and skills. */
export interface PoolLimit {
  key: PoolLimitKey;
  /** Their share, 0–1 */
  share: number;
  text: string;
}

/** A change to the job, scored over the whole pool. */
export interface PoolChange {
  id: string;
  kind: JobChangeKind;
  title: string;
  detail: string;
  /** Strong matches it adds (70%+) */
  strongGain: number;
  /** Good matches or better it adds (55%+) */
  goodGain: number;
  /** Close fits it lifts to 60%+ */
  lifted: number;
}

/** What people in the role have and ask, from the pool. */
export interface RoleMarket {
  /** How many of the pool do this kind of work */
  people: number;
  /** The skills they list most, with the share listing each */
  topSkills: Array<{ name: string; share: number }>;
  /** The job's must-haves fewer than one in five of them list */
  rareSkills: string[];
  /** Their years of experience (a quarter below, the middle, a quarter above) */
  years: { p25: number; median: number; p75: number } | null;
  /** The pay they expect a year, in rupees */
  pay: { p25: number; median: number; p75: number } | null;
  /** The share who can join within a month, of those who say */
  joinSoonShare: number | null;
}

export interface JobCoachReport {
  /** How many people were read (the likeliest fits, up to a limit) */
  pool: number;
  /** The read stopped at its limit: more people may fit */
  capped: boolean;
  /** How many fit strongly (70%+), well (55–69%) and fairly (40–54%) */
  bands: { strong: number; good: number; fair: number };
  /** What rules out most of those who fit on role and skills, most first */
  limits: PoolLimit[];
  /** The changes that reach more of them, most first */
  changes: PoolChange[];
  /** What people in the role have and ask */
  market: RoleMarket | null;
  /**
   * The pay similar live jobs at other companies show (the middle half of
   * the top of each, a year): filled by the engine (benchmark.ts
   * similarJobsPay), null with too few showing pay
   */
  jobPay: { p25: number; p75: number } | null;
  /** Things about the job worth knowing (many must-haves, a narrow range, hidden pay) */
  notes: string[];
  /** One line: what limits the job most, or how it stands */
  headline: string;
  /** How many close fits one change reaches */
  closeFits: number;
}

/** A person one change to the job lifts to a good match. */
export interface CloseFit {
  userId: string;
  profileId: string;
  score: number;
  change: { id: string; kind: JobChangeKind; title: string };
  projected: number;
}

/** What a plan without the coach sees: the headline, and how many changes help. */
export interface JobCoachPreview {
  headline: string;
  changes: number;
}

/** People needed in a group before the coach speaks of shares. */
const MIN_FOR_SHARES = 8;
/** The changes the coach lists at most. */
const MAX_CHANGES = 6;

interface Scored {
  c: CandidateFeatures;
  ex: MatchExplanation;
  score: number;
}

function partScore(s: Scored, key: 'role' | 'skills'): number | null {
  return s.ex.parts[key].score;
}

/** Whether a person falls short of the job on one point. */
function fallsShort(s: Scored, key: PoolLimitKey): boolean {
  const p = s.ex.parts;
  switch (key) {
    case 'experience':
      return p.experience.score !== null && p.experience.score < 0.9;
    case 'location':
      return p.location.score !== null && p.location.score < 0.55;
    case 'salary':
      return p.salary.score !== null && p.salary.score < 0.75;
    case 'workMode':
      return p.workMode.score !== null && p.workMode.score < 0.6;
    case 'jobType':
      return p.jobType.score !== null && p.jobType.score < 0.6;
    case 'education':
      return p.education.score !== null && p.education.score < 0.45;
    case 'skills':
      return p.skills.score !== null && p.skills.score < 0.5;
    case 'notice':
    case 'licence':
    case 'languages':
      return s.ex.adjustments.some((a) => a.key === key && !a.met);
  }
}

function quantiles(values: number[]): { p25: number; median: number; p75: number } | null {
  if (values.length < 5) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.round(q * (sorted.length - 1))];
  return { p25: at(0.25), median: at(0.5), p75: at(0.75) };
}

/** The middle value (the upper one of an even count). */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const tenths = (share: number) => Math.max(1, Math.round(share * 10));

function mostCommon<T>(items: T[], key: (item: T) => string): { item: T; count: number } | null {
  const counts = new Map<string, { item: T; count: number }>();
  for (const item of items) {
    const k = key(item);
    const had = counts.get(k);
    if (had) had.count += 1;
    else counts.set(k, { item, count: 1 });
  }
  let best: { item: T; count: number } | null = null;
  for (const v of counts.values()) if (!best || v.count > best.count) best = v;
  return best;
}

/** What people in the role have and ask (null with too few of them). */
function roleMarket(j: JobFeatures, inRole: Scored[]): RoleMarket | null {
  if (inRole.length < MIN_FOR_SHARES) return null;
  const n = inRole.length;
  const skillCounts = new Map<string, { name: string; count: number }>();
  for (const { c } of inRole) {
    for (const s of c.skills) {
      const had = skillCounts.get(s.key);
      if (had) had.count += 1;
      else skillCounts.set(s.key, { name: s.name, count: 1 });
    }
  }
  const topSkills = [...skillCounts.values()]
    .filter((s) => s.count / n >= 0.15)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((s) => ({ name: s.name, share: Math.round((s.count / n) * 100) / 100 }));
  const rareSkills = j.skills
    .filter((want) => inRole.filter(({ c }) => skillRead(want, c).credit >= 0.65).length / n < 0.2)
    .map((want) => want.name)
    .slice(0, 5);
  const notices = inRole
    .map(({ c }) => (c.notice ? NOTICE_DAYS[c.notice] : undefined))
    .filter((d): d is number => d !== undefined);
  return {
    people: n,
    topSkills,
    rareSkills,
    years: quantiles(inRole.map(({ c }) => c.years)),
    pay: quantiles(
      inRole.map(({ c }) => c.expectedAnnual).filter((p): p is number => p !== null && p > 0)
    ),
    joinSoonShare:
      notices.length >= 5
        ? Math.round((notices.filter((d) => d <= 30).length / notices.length) * 100) / 100
        : null,
  };
}

/** Things about the job itself worth knowing. */
function jobNotes(j: JobFeatures): string[] {
  const notes: string[] = [];
  if (j.skills.length > 8) {
    notes.push(
      `You ask for ${j.skills.length} must-have skills. Fewer must-haves, with the rest as nice to have, reach more people.`
    );
  }
  if (j.expMin !== null && j.expMax !== null && j.expMin >= 3 && j.expMax - j.expMin <= 1) {
    notes.push(`A narrow range (${rangeText(j.expMin, j.expMax)}) leaves few people inside it.`);
  }
  if (j.salaryMin === null && j.salaryMax === null) {
    notes.push('No pay given, so pay expectations can’t be checked against the job.');
  } else if (!j.salaryShown) {
    notes.push(
      'Your pay is hidden from candidates. Matching still reads it, so people whose expectations it can’t meet rank lower.'
    );
  }
  return notes;
}

/** The pool-wide changes worth trying, from where people fall short. */
function poolChanges(j: JobFeatures, onWork: Scored[], inRole: Scored[]): JobChangeSpec[] {
  const out: Array<JobChangeSpec | null> = [];
  const short = (key: PoolLimitKey) => onWork.filter((s) => fallsShort(s, key));

  const exp = short('experience');
  const under = exp.filter((s) => s.c.years < (j.expMin ?? 0));
  const over = exp.filter((s) => s.c.years >= (j.expMin ?? 0));
  if (under.length >= 3 && (j.expMin ?? 0) >= 1) {
    const min = j.expMin as number;
    out.push(lessExperience(j, Math.max(0, min - Math.max(1, Math.round(min * 0.4)))));
  }
  if (over.length >= 3 && j.expMax !== null) {
    out.push(moreExperience(j, j.expMax + Math.max(2, Math.round(j.expMax * 0.5))));
  }

  if (j.skills.length >= 2 && inRole.length) {
    const missed = j.skills
      .map((want) => ({
        want,
        share: inRole.filter(({ c }) => skillRead(want, c).credit < 0.65).length / inRole.length,
      }))
      .filter((m) => m.share >= 0.3)
      .sort((a, b) => b.share - a.share)
      .slice(0, 2);
    for (const m of missed) out.push(skillOptional(j, m.want));
  }

  const away = short('location');
  if (!j.remote && away.length >= 3) {
    const jobCities = new Set(j.places.map(placeKey));
    const homes = away
      .map((s) => s.c.preferredPlaces[0] ?? s.c.currentPlace)
      .filter((p): p is Place => !!p && !!p.city && !jobCities.has(placeKey(p)));
    const top = mostCommon(homes, placeKey);
    if (top && top.count >= 3) out.push(addPlace(top.item));
    if (away.length / Math.max(1, onWork.length) >= 0.3) out.push(REMOTE_CHANGE);
  }

  if (j.workMode === 'ON_SITE' && short('workMode').length >= 3) out.push(HYBRID_CHANGE);

  const pay = short('salary')
    .map((s) => s.c.expectedAnnual)
    .filter((p): p is number => p !== null);
  const top = j.salaryMax ?? j.salaryMin;
  if (pay.length >= 3 && top !== null) out.push(payUpTo(j, Math.min(median(pay), 1.5 * top)));

  if (j.educationRank !== null && j.educationRank > 1 && short('education').length >= 3) {
    out.push(educationTo(j, j.educationRank - 1));
  }

  const late = short('notice')
    .map((s) => (s.c.notice ? NOTICE_DAYS[s.c.notice] : undefined))
    .filter((d): d is number => d !== undefined);
  if (late.length >= 3) out.push(noticeUpTo(j, median(late)));

  if (j.drivingLicense && short('licence').length >= 3) out.push(LICENCE_CHANGE);

  const tongues = short('languages').flatMap(
    (s) => s.ex.adjustments.find((a) => a.key === 'languages')?.missing ?? []
  );
  const tongue = mostCommon(tongues, (t) => t);
  if (tongue && tongue.count >= 3) out.push(languagesOptional([tongue.item]));

  const seen = new Set<string>();
  return out.filter((x): x is JobChangeSpec => {
    if (!x || seen.has(x.id)) return false;
    seen.add(x.id);
    return true;
  });
}

/** What rules out people who fit on role and skills, most first. */
function poolLimits(j: JobFeatures, onWork: Scored[], inRole: Scored[]): PoolLimit[] {
  if (onWork.length < MIN_FOR_SHARES) return [];
  const n = onWork.length;
  const out: PoolLimit[] = [];
  const add = (key: PoolLimitKey, count: number, text: (t: number) => string, of = n) => {
    const share = count / Math.max(1, of);
    if (count >= 3 && share >= 0.15) {
      out.push({ key, share: Math.round(share * 100) / 100, text: text(tenths(share)) });
    }
  };

  const exp = onWork.filter((s) => fallsShort(s, 'experience'));
  const under = exp.filter((s) => s.c.years < (j.expMin ?? 0)).length;
  const range = rangeText(j.expMin, j.expMax);
  add(
    'experience',
    exp.length,
    (t) =>
      `${t} in 10 people who fit on role and skills have ${under >= exp.length / 2 ? 'fewer' : 'more'} years than the ${range} you ask`
  );

  const place = j.places[0]?.label ?? 'the job';
  add(
    'location',
    onWork.filter((s) => fallsShort(s, 'location')).length,
    (t) => `${t} in 10 of them live elsewhere and aren’t open to moving to ${place}`
  );
  add(
    'salary',
    onWork.filter((s) => fallsShort(s, 'salary')).length,
    (t) => `${t} in 10 of them expect more than this job pays`
  );
  const modeShort = onWork.filter((s) => fallsShort(s, 'workMode'));
  const wanted = mostCommon(
    modeShort.flatMap((s) => s.c.workModes.filter((m) => m !== j.workMode)),
    (m) => m
  );
  add(
    'workMode',
    modeShort.length,
    (t) =>
      `${t} in 10 of them prefer ${wanted ? (MODE_LABEL[wanted.item] ?? words(wanted.item)).toLowerCase() : 'another way of'} work`
  );
  add(
    'jobType',
    onWork.filter((s) => fallsShort(s, 'jobType')).length,
    (t) =>
      `${t} in 10 of them want other work than ${(TYPE_LABEL[j.type ?? ''] ?? 'this job type').toLowerCase()}`
  );
  add(
    'education',
    onWork.filter((s) => fallsShort(s, 'education')).length,
    (t) => `${t} in 10 of them list less education than you ask`
  );
  if (inRole.length >= MIN_FOR_SHARES && j.skills.length) {
    const lacking = inRole.filter((s) => fallsShort(s, 'skills'));
    const missed = mostCommon(
      lacking.flatMap(({ c }) => j.skills.filter((want) => skillRead(want, c).credit < 0.65)),
      (want) => want.key
    );
    add(
      'skills',
      lacking.length,
      (t) =>
        `${t} in 10 people in this role list too few of your must-have skills${missed ? `; ${missed.item.name} is the one most lack` : ''}`,
      inRole.length
    );
  }
  add(
    'notice',
    onWork.filter((s) => fallsShort(s, 'notice')).length,
    (t) => `${t} in 10 of them need longer than you give to join`
  );
  add(
    'licence',
    onWork.filter((s) => fallsShort(s, 'licence')).length,
    (t) => `${t} in 10 of them don’t list the driving licence you ask`
  );
  add(
    'languages',
    onWork.filter((s) => fallsShort(s, 'languages')).length,
    (t) => `${t} in 10 of them don’t list a language you ask`
  );
  return out.sort((a, b) => b.share - a.share).slice(0, 4);
}

function headlineOf(report: Omit<JobCoachReport, 'headline'>): string {
  const top = report.limits[0];
  if (top) return `What limits this job most: ${lower(top.text)}.`;
  if (report.pool === 0) return 'Few people on Hire Adda are like this job yet.';
  if (report.bands.strong >= 10) {
    return 'Plenty of people fit this job strongly: nothing in it rules out many of them.';
  }
  return report.bands.strong + report.bands.good > 0
    ? 'Nothing in this job rules out many of the people who fit it.'
    : 'Few people fit this job closely yet; the changes below show what would reach more.';
}

/**
 * The job coach for job `j` over its talent pool (the people employers may
 * find who are most like it, read by the caller), and its close fits. Each
 * change is tried by scoring the pool again with it made; people too far
 * off for any change to matter (below 30%) aren't scored again.
 */
export function analyseJobPool(
  j: JobFeatures,
  people: CandidateFeatures[],
  opts: { capped?: boolean } = {}
): { report: JobCoachReport; closeFits: CloseFit[] } {
  const scored: Scored[] = people.map((c) => {
    const ex = explainMatch(c, j, { perspective: 'employer' });
    return { c, ex, score: ex.result.score };
  });
  const bands = {
    strong: scored.filter((s) => s.score >= STRONG).length,
    good: scored.filter((s) => s.score >= GOOD && s.score < STRONG).length,
    fair: scored.filter((s) => s.score >= 40 && s.score < GOOD).length,
  };
  // Those who fit on role or skills: what else rules them out is the job's to change
  const onWork = scored.filter(
    (s) => Math.max(partScore(s, 'role') ?? 0, partScore(s, 'skills') ?? 0) >= 0.7
  );
  // Those who do this kind of work: the market for the role
  const inRole = scored.filter((s) => (partScore(s, 'role') ?? 0) >= 0.7);

  const baseStrong = bands.strong;
  const baseGood = bands.strong + bands.good;
  const best = new Map<number, { change: JobChangeSpec; projected: number }>();
  const changes: PoolChange[] = [];
  for (const change of poolChanges(j, onWork, inRole)) {
    const changed = change.apply(j);
    let strong = 0;
    let good = 0;
    let lifted = 0;
    scored.forEach((s, i) => {
      const projected =
        s.score < 30 ? s.score : scoreMatch(s.c, changed, { perspective: 'employer' }).score;
      if (projected >= STRONG) strong += 1;
      if (projected >= GOOD) good += 1;
      if (s.score >= CLOSE_FIT_FROM && s.score < GOOD && projected >= CLOSE_FIT_TARGET) {
        lifted += 1;
        const had = best.get(i);
        if (!had || projected > had.projected) best.set(i, { change, projected });
      }
    });
    const strongGain = strong - baseStrong;
    const goodGain = good - baseGood;
    if (goodGain >= 1 || strongGain >= 1) {
      changes.push({
        id: change.id,
        kind: change.kind,
        title: change.title,
        detail: change.detail,
        strongGain,
        goodGain,
        lifted,
      });
    }
  }
  changes.sort((a, b) => b.goodGain - a.goodGain || b.strongGain - a.strongGain);

  const closeFits: CloseFit[] = [...best.entries()]
    .map(([i, { change, projected }]) => ({
      userId: scored[i].c.userId,
      profileId: scored[i].c.profileId,
      score: scored[i].score,
      change: { id: change.id, kind: change.kind, title: change.title },
      projected,
    }))
    .sort((a, b) => b.projected - a.projected || b.score - a.score);

  const partial = {
    pool: scored.length,
    capped: opts.capped === true,
    bands,
    limits: poolLimits(j, onWork, inRole),
    changes: changes.slice(0, MAX_CHANGES),
    market: roleMarket(j, inRole),
    // What similar jobs pay is read from the jobs, by the engine
    jobPay: null,
    notes: jobNotes(j),
    closeFits: closeFits.length,
  };
  return { report: { ...partial, headline: headlineOf(partial) }, closeFits };
}

/** The coach as a plan without it sees it. */
export function jobCoachPreview(report: JobCoachReport): JobCoachPreview {
  return { headline: report.headline, changes: report.changes.length };
}
