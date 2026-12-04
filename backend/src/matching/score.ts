/**
 * How well a candidate and a job fit, 0–100 (19 Nov 2026).
 *
 * One score for both sides: the candidate's "92% match" on a job is the
 * employer's "92% match" on the candidate. It is absolute, not ranked
 * against the other results, so 90 means a close fit on any page and 30 a
 * poor one.
 *
 * Nine parts, each weighed (MATCH_WEIGHTS). A part either side leaves
 * unstated (most external jobs give no pay) is left out and the rest
 * re-weighed, so missing data never counts as a mismatch; a small factor
 * for how much was known keeps a job that says almost nothing from scoring
 * as a perfect fit. What rules a job out (another line of work, far too
 * little experience, a city they won't work in, an internship for someone
 * after a full-time job) caps the score. Each part says why, for the
 * reasons and gaps the pages show.
 *
 * Pure: no database, no clock except a job's age where asked.
 */
import type { CandidateFeatures, JobFeatures, Place } from './features';
import { NOTICE_DAYS, NOTICE_PREF_DAYS } from './features';
import { areaCloseness, roleWords, skillCredit, type RoleWords } from './vocabulary';

export type Perspective = 'candidate' | 'employer';

export type MatchDimensionKey =
  | 'role'
  | 'skills'
  | 'experience'
  | 'location'
  | 'domain'
  | 'salary'
  | 'jobType'
  | 'workMode'
  | 'education';

/** Each part's weight (they add up to 100). */
export const MATCH_WEIGHTS: Readonly<Record<MatchDimensionKey, number>> = {
  role: 24,
  skills: 26,
  experience: 14,
  location: 14,
  domain: 6,
  salary: 5,
  jobType: 4,
  workMode: 4,
  education: 3,
};

const DIMENSION_LABELS: Readonly<Record<MatchDimensionKey, string>> = {
  role: 'Role',
  skills: 'Skills',
  experience: 'Experience',
  location: 'Location',
  domain: 'Field',
  salary: 'Pay',
  jobType: 'Job type',
  workMode: 'Work mode',
  education: 'Education',
};

export type MatchLabel = 'Excellent' | 'Strong' | 'Good' | 'Fair' | 'Low';

export interface MatchDimension {
  key: MatchDimensionKey;
  label: string;
  weight: number;
  /** 0–1; null when either side doesn't say */
  score: number | null;
}

export interface MatchResult {
  /** 0–100 */
  score: number;
  label: MatchLabel;
  /** How much of the weight was known, 0–1 */
  confidence: number;
  dimensions: MatchDimension[];
  /** What fits, most telling first */
  reasons: string[];
  /** What doesn't, most telling first */
  gaps: string[];
  /** The job's skills the candidate has (the job's spelling) */
  matchedSkills: string[];
  /** The job's skills the candidate doesn't list */
  missingSkills: string[];
}

/** The word for a score: Excellent 85+, Strong 70+, Good 55+, Fair 40+, Low below. */
export function matchLabel(score: number): MatchLabel {
  if (score >= 85) return 'Excellent';
  if (score >= 70) return 'Strong';
  if (score >= 55) return 'Good';
  if (score >= 40) return 'Fair';
  return 'Low';
}

interface Outcome {
  score: number | null;
  reason?: string;
  gap?: string;
  /** The most the whole score may be, when this part rules the job out */
  cap?: number;
}

// ── Wording ────────────────────────────────────────────────────────────

/** Rupees a year as people say them: "₹4.5 LPA", "₹85,000 a year". */
export function lpa(annual: number): string {
  if (annual >= 100_000) {
    const lakhs = annual / 100_000;
    return `₹${lakhs >= 10 ? Math.round(lakhs) : Math.round(lakhs * 10) / 10} LPA`;
  }
  return `₹${Math.round(annual).toLocaleString('en-IN')} a year`;
}

export function yearsText(years: number): string {
  if (years <= 0) return 'no experience yet';
  if (years < 1) return 'under a year';
  const rounded = Math.round(years * 2) / 2;
  return `${rounded} year${rounded === 1 ? '' : 's'}`;
}

export function rangeText(min: number | null, max: number | null): string {
  const lo = min ?? 0;
  if (max === null) return lo <= 0 ? 'any experience' : `${lo}+ years`;
  if (lo <= 0 && max <= 1) return 'freshers';
  return `${lo}–${max} years`;
}

export const TYPE_LABEL: Readonly<Record<string, string>> = {
  FULL_TIME: 'Full time',
  PART_TIME: 'Part time',
  CONTRACT: 'Contract',
  INTERNSHIP: 'Internship',
  FREELANCE: 'Freelance',
};
export const MODE_LABEL: Readonly<Record<string, string>> = {
  ON_SITE: 'On-site',
  REMOTE: 'Remote',
  HYBRID: 'Hybrid',
};
export const AREA_LABEL: Readonly<Record<string, string>> = {
  IT_SOFTWARE: 'IT & software',
  IT_HARDWARE: 'IT hardware',
  SALES: 'sales',
  MARKETING: 'marketing',
  HR: 'HR',
  FINANCE: 'finance & accounts',
  ITES_BPO: 'customer service & BPO',
  ENGINEERING: 'engineering',
  PRODUCTION: 'production',
  PHARMA: 'pharma',
  BANKING: 'banking',
  LEGAL: 'legal',
  MEDIA: 'media & design',
  HOSPITALITY: 'hospitality',
  RETAIL: 'retail',
  LOGISTICS: 'logistics',
  EDUCATION: 'education',
  HEALTHCARE: 'healthcare',
  REAL_ESTATE: 'real estate',
};

const list = (items: string[], max: number) => {
  const shown = items.slice(0, max);
  return items.length > max ? `${shown.join(', ')} +${items.length - max}` : shown.join(', ');
};

// ── Places ─────────────────────────────────────────────────────────────

/** Great-circle distance in km. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** How close two places are for a daily commute: 1 the same city, 0 far apart. */
export function placeCloseness(a: Place, b: Place): number {
  if (a.city && b.city && a.city === b.city) return 1;
  if (a.lat != null && a.lon != null && b.lat != null && b.lon != null) {
    const d = km({ lat: a.lat, lon: a.lon }, { lat: b.lat, lon: b.lon });
    if (d <= 40) return 0.92;
    if (d <= 90) return 0.7;
  }
  // Two towns of one district (services/places: every district of India)
  if (a.district && b.district && a.district === b.district && a.state === b.state) return 0.8;
  if (a.state && b.state && a.state === b.state) return a.city && b.city ? 0.4 : 0.6;
  return 0;
}

// ── The parts ──────────────────────────────────────────────────────────

/**
 * How alike two roles read, 0–1: the work words they share (each way, so an
 * extra word on either side costs little), a little for the same kind of
 * post, and at least 0.55 for the same role family.
 */
export function titleSimilarity(a: RoleWords, b: RoleWords): number {
  if (!a.core.length || !b.core.length) {
    return a.nouns.some((n) => b.nouns.includes(n)) && (a.core.length || b.core.length) === 0
      ? 0.25
      : 0;
  }
  const shared = a.core.filter((w) => b.core.includes(w)).length;
  const inB = shared / a.core.length;
  const inA = shared / b.core.length;
  const dice = (2 * shared) / (a.core.length + b.core.length);
  let sim = 0.5 * Math.max(inA, inB) + 0.3 * Math.min(inA, inB) + 0.2 * dice;
  if (sim > 0 && a.nouns.some((n) => b.nouns.includes(n))) sim = Math.min(1, sim + 0.08);
  if (a.families.some((f) => b.families.includes(f))) sim = Math.max(sim, 0.55);
  return Math.min(1, sim);
}

function roleFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (!c.roles.length) return { score: null };
  // The title and the job's Role (another name for it, D9) count in full;
  // the role category and department a little less
  const named = [j.title, ...(j.titleAliases ?? [])];
  const jobWords = [...named, ...j.titleExtras].map((t) => roleWords(t));
  // A title that names only the kind of post ("Executive") says nothing of the work
  if (!jobWords.some((jw) => jw.core.length)) return { score: null };
  let best = 0;
  let bestRole = c.roles[0];
  for (const role of c.roles) {
    const words = roleWords(role.text);
    jobWords.forEach((jw, i) => {
      const sim = titleSimilarity(words, jw) * role.weight * (i < named.length ? 1 : 0.85);
      if (sim > best) {
        best = sim;
        bestRole = role;
      }
    });
  }
  const score = Math.min(1, best);
  const name = `“${bestRole.text}”`;
  if (score >= 0.8) {
    return {
      score,
      reason:
        p === 'candidate'
          ? `Matches your ${bestRole.desired ? 'target role' : 'role'} ${name}`
          : `${bestRole.desired ? 'Looking for' : 'Works as'} ${name}`,
    };
  }
  if (score >= 0.5) {
    return {
      score,
      reason: p === 'candidate' ? `Close to your role ${name}` : `Related role: ${name}`,
    };
  }
  const first = c.roles[0];
  return {
    score,
    gap:
      score < 0.3
        ? p === 'candidate'
          ? `A different role from “${first.text}”`
          : `Their role: “${first.text}”`
        : undefined,
  };
}

function skillsFit(
  c: CandidateFeatures,
  j: JobFeatures,
  p: Perspective
): Outcome & { matched: string[]; missing: string[] } {
  const wants = j.skills.length ? j.skills : j.niceSkills;
  if (!wants.length) return { score: null, matched: [], missing: [] };
  if (!c.skills.length) {
    return {
      score: null,
      matched: [],
      missing: wants.map((w) => w.name),
      gap: p === 'candidate' ? 'Add your skills to see how you fit' : undefined,
    };
  }
  let total = 0;
  const matched: string[] = [];
  const missing: string[] = [];
  for (const want of wants) {
    let credit = 0;
    for (const have of c.skills) {
      const base = skillCredit(want.key, have.key);
      if (base > 0) credit = Math.max(credit, base * (0.7 + 0.3 * have.strength));
    }
    total += credit;
    // A related skill counts for part of the score, but they still don't list it
    if (credit >= 0.65) matched.push(want.name);
    else missing.push(want.name);
  }
  const n = wants.length;
  const denom = n <= 6 ? n : 6 + (n - 6) * 0.5;
  let score = Math.min(1, total / denom);
  if (j.skills.length && j.niceSkills.length) {
    let bonus = 0;
    for (const nice of j.niceSkills) {
      if (c.skills.some((have) => skillCredit(nice.key, have.key) >= 0.9)) bonus += 0.04;
    }
    score = Math.min(1, score + Math.min(0.1, bonus));
  }
  const out: Outcome & { matched: string[]; missing: string[] } = { score, matched, missing };
  if (matched.length) {
    out.reason =
      p === 'candidate'
        ? `You have ${matched.length} of ${n} skills asked: ${list(matched, 4)}`
        : `Has ${matched.length} of ${n} skills: ${list(matched, 4)}`;
  }
  if (missing.length && score < 0.85) {
    out.gap =
      p === 'candidate'
        ? `Skills you don't list: ${list(missing, 3)}`
        : `Doesn't list ${list(missing, 3)}`;
  }
  return out;
}

function experienceFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (j.expMin === null && j.expMax === null) return { score: null };
  const min = Math.max(0, j.expMin ?? 0);
  const max = j.expMax;
  const top = max ?? min + (min < 2 ? 4 : 8);
  const y = c.years;
  const asks = rangeText(j.expMin, max);
  const have = yearsText(y);
  const theirs = y <= 0 ? 'A fresher' : `${have[0].toUpperCase()}${have.slice(1)} of experience`;
  if (y >= min && y <= top) {
    return {
      score: 1,
      reason:
        p === 'candidate'
          ? y <= 0 || (min <= 0 && (max ?? 0) <= 1)
            ? 'Open to freshers'
            : `Your ${have} fit the ${asks} asked`
          : `${theirs} (you ask ${asks})`,
    };
  }
  if (y < min) {
    const short = min - y;
    const score =
      short <= 0.5 ? 0.9 : short <= 1 ? 0.75 : short <= 2 ? 0.5 : short <= 3 ? 0.3 : 0.1;
    return {
      score,
      gap:
        score < 0.9
          ? p === 'candidate'
            ? `Asks ${asks}; you have ${have}`
            : `${theirs}; you ask ${asks}`
          : undefined,
      cap: short > 4 ? 40 : short > 2 ? 55 : undefined,
    };
  }
  const over = y - top;
  const score = over <= 1 ? 0.9 : over <= 3 ? 0.75 : over <= 6 ? 0.5 : 0.3;
  return {
    score,
    gap:
      score < 0.75
        ? p === 'candidate'
          ? `A ${asks} role; you have ${have}`
          : `More senior: ${have} (you ask ${asks})`
        : undefined,
    cap: over > 8 ? 65 : undefined,
  };
}

function locationFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (j.remote) {
    const wantsOnSite =
      c.workModes.length > 0 && !c.workModes.includes('REMOTE') && !c.workModes.includes('HYBRID');
    return {
      score: wantsOnSite ? 0.75 : 1,
      reason: p === 'candidate' ? 'Remote: work from anywhere' : 'Remote role',
    };
  }
  if (j.anyPlace) return { score: 0.8, reason: 'Hiring across India' };
  if (!j.places.length) return { score: null };
  const mine: Array<{ place: Place; preferred: boolean }> = [
    ...c.preferredPlaces.map((place) => ({ place, preferred: true })),
    ...(c.currentPlace ? [{ place: c.currentPlace, preferred: false }] : []),
  ];
  if (!mine.length) {
    return c.anywhere
      ? {
          score: 0.85,
          reason: p === 'candidate' ? 'You are open to any location' : 'Open to any location',
        }
      : { score: null };
  }
  let best = 0;
  let bestJob = j.places[0];
  let bestMine = mine[0];
  for (const jp of j.places) {
    for (const m of mine) {
      const s = placeCloseness(jp, m.place);
      if (s > best || (s === best && m.preferred && !bestMine.preferred)) {
        best = s;
        bestJob = jp;
        bestMine = m;
      }
    }
  }
  const jobLabel = bestJob.label;
  if (best >= 0.9) {
    return {
      score: best,
      reason:
        p === 'candidate'
          ? bestMine.preferred
            ? `In ${jobLabel}, where you want to work`
            : `In ${jobLabel}, where you live`
          : bestMine.preferred
            ? `Wants to work in ${bestMine.place.label}`
            : `Lives in ${bestMine.place.label}`,
    };
  }
  if (best >= 0.65) {
    return {
      score: best,
      reason:
        p === 'candidate'
          ? `In ${jobLabel}, near ${bestMine.place.label}`
          : `${bestMine.preferred ? 'Wants' : 'Lives'} near ${jobLabel} (${bestMine.place.label})`,
    };
  }
  if (c.anywhere) {
    return {
      score: Math.max(best, 0.75),
      reason:
        p === 'candidate' ? `In ${jobLabel}; you're open to any location` : 'Open to any location',
    };
  }
  if (c.willingToRelocate) {
    return {
      score: Math.max(best, 0.55),
      reason:
        p === 'candidate'
          ? `In ${jobLabel}; you're open to relocating`
          : `Open to relocating to ${jobLabel}`,
    };
  }
  return {
    score: best,
    gap:
      p === 'candidate'
        ? c.preferredPlaces.length
          ? `In ${jobLabel}, outside the places you want`
          : `In ${jobLabel}, away from ${bestMine.place.label}`
        : `Based in ${mine[mine.length - 1].place.label}, not open to relocating`,
    cap: best < 0.3 ? 50 : undefined,
  };
}

function domainFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  let area: number | null = null;
  if (j.area && j.area !== 'OTHER' && c.areas.length) {
    area = Math.max(...c.areas.map((a) => areaCloseness(j.area as string, a)));
  }
  let industry: number | null = null;
  if (j.industry && c.industries.length) {
    const ji = j.industry;
    industry = c.industries.some((i) => i === ji || i.includes(ji) || ji.includes(i)) ? 1 : 0;
  }
  if (area === null && industry === null) return { score: null };
  const score = Math.max(area ?? 0, industry ?? 0);
  if (score >= 0.7 && j.area && AREA_LABEL[j.area]) {
    return {
      score,
      reason:
        p === 'candidate'
          ? `In your field: ${AREA_LABEL[j.area]}`
          : `Works in ${AREA_LABEL[j.area]}`,
    };
  }
  return { score };
}

function salaryFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (c.expectedAnnual === null || (j.salaryMin === null && j.salaryMax === null)) {
    return { score: null };
  }
  const top = (j.salaryMax ?? j.salaryMin) as number;
  const want = c.expectedAnnual;
  if (top >= want) {
    return {
      score: 1,
      reason:
        p === 'candidate'
          ? j.salaryShown
            ? `Pays up to ${lpa(top)}, meeting your ${lpa(want)}`
            : 'Pay meets your expectation'
          : `Expects ${lpa(want)}, within your pay`,
    };
  }
  const ratio = top / want;
  const score = ratio >= 0.9 ? 0.75 : ratio >= 0.8 ? 0.5 : ratio >= 0.65 ? 0.25 : 0.05;
  return {
    score,
    gap:
      p === 'candidate'
        ? j.salaryShown
          ? `Pays up to ${lpa(top)}; you expect ${lpa(want)}`
          : 'Pay may be below your expectation'
        : `Expects ${lpa(want)}, above your pay`,
    cap: ratio < 0.7 ? 60 : undefined,
  };
}

function jobTypeFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (!j.type || !c.jobTypes.length) return { score: null };
  const label = TYPE_LABEL[j.type] ?? j.type;
  if (c.jobTypes.includes(j.type)) {
    return {
      score: 1,
      reason: p === 'candidate' ? `${label}, as you prefer` : `Wants ${label.toLowerCase()} work`,
    };
  }
  const wants = c.jobTypes.map((t) => (TYPE_LABEL[t] ?? t).toLowerCase()).join(' or ');
  const internshipClash =
    (j.type === 'INTERNSHIP') !== c.jobTypes.includes('INTERNSHIP') &&
    (j.type === 'INTERNSHIP' || c.jobTypes.every((t) => t === 'INTERNSHIP'));
  if (internshipClash) {
    return {
      score: 0,
      gap: p === 'candidate' ? `${label}; you want ${wants}` : `Wants ${wants}`,
      cap: 50,
    };
  }
  const flexible = new Set(['PART_TIME', 'FREELANCE', 'CONTRACT']);
  const gap = p === 'candidate' ? `${label}; you want ${wants}` : `Wants ${wants}`;
  // Part-time or freelance work for someone after a full-time job (or the
  // reverse) is a different job, not a detail
  const fullTimeOnly = c.jobTypes.every((t) => t === 'FULL_TIME' || t === 'CONTRACT');
  if (fullTimeOnly && (j.type === 'PART_TIME' || j.type === 'FREELANCE')) {
    return { score: 0.2, gap, cap: 70 };
  }
  const flexibleOnly = c.jobTypes.every((t) => t === 'PART_TIME' || t === 'FREELANCE');
  if (flexibleOnly && j.type === 'FULL_TIME') return { score: 0.4, gap, cap: 75 };
  const score =
    flexible.has(j.type) && c.jobTypes.some((t) => flexible.has(t))
      ? 0.6
      : j.type === 'CONTRACT' && c.jobTypes.includes('FULL_TIME')
        ? 0.4
        : 0.3;
  return { score, gap };
}

function workModeFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (!j.workMode || !c.workModes.length) return { score: null };
  const label = MODE_LABEL[j.workMode] ?? j.workMode;
  if (c.workModes.includes(j.workMode)) {
    return {
      score: 1,
      reason: p === 'candidate' ? `${label}, as you prefer` : `Wants ${label.toLowerCase()} work`,
    };
  }
  const wants = (m: string) => c.workModes.includes(m);
  let score = 0.5;
  let cap: number | undefined;
  if (j.workMode === 'ON_SITE') {
    if (wants('HYBRID')) score = 0.6;
    else {
      score = 0.15;
      cap = 60;
    }
  } else if (j.workMode === 'HYBRID') score = wants('REMOTE') ? 0.5 : 0.85;
  else if (j.workMode === 'REMOTE') score = 0.85;
  const wanted = c.workModes.map((m) => (MODE_LABEL[m] ?? m).toLowerCase()).join(' or ');
  return {
    score,
    gap:
      score < 0.7
        ? p === 'candidate'
          ? `${label}; you prefer ${wanted}`
          : `Prefers ${wanted}`
        : undefined,
    cap,
  };
}

function educationFit(c: CandidateFeatures, j: JobFeatures, p: Perspective): Outcome {
  if (j.educationRank === null || c.educationRank === null) return { score: null };
  if (c.educationRank >= j.educationRank) {
    const degreeMiss = j.degrees.length > 0 && c.degree !== null && !j.degrees.includes(c.degree);
    return {
      score: degreeMiss ? 0.7 : 1,
      reason: degreeMiss
        ? undefined
        : p === 'candidate'
          ? 'You meet the education asked'
          : 'Meets the education you ask',
    };
  }
  const short = j.educationRank - c.educationRank;
  return {
    score: short === 1 ? 0.45 : 0.1,
    gap:
      p === 'candidate' ? 'Asks for more education than you list' : 'Below the education you ask',
    cap: short >= 2 ? 60 : undefined,
  };
}

/** One small thing a job asks beside the nine parts, and whether the candidate meets it. */
export interface MatchAdjustment {
  key: 'notice' | 'shift' | 'licence' | 'languages';
  met: boolean;
  /** What the pages say about it */
  text: string;
  /** The languages asked that they don't list */
  missing?: string[];
}

/** Small things that add or take a few points: notice, shift, licence, languages. */
function adjustments(
  c: CandidateFeatures,
  j: JobFeatures,
  p: Perspective
): { points: number; reasons: string[]; gaps: string[]; items: MatchAdjustment[] } {
  let points = 0;
  const reasons: string[] = [];
  const gaps: string[] = [];
  const items: MatchAdjustment[] = [];
  if (j.noticePrefs.length && c.notice) {
    const accepts = Math.max(...j.noticePrefs.map((n) => NOTICE_PREF_DAYS[n] ?? 0));
    const days = NOTICE_DAYS[c.notice];
    if (days !== undefined) {
      if (days <= accepts) {
        points += 1;
        const text =
          days === 0
            ? p === 'candidate'
              ? 'They want people who can join now, as you can'
              : 'Can join immediately'
            : p === 'candidate'
              ? 'Your notice period suits them'
              : `Can join within ${days} days`;
        reasons.push(text);
        items.push({ key: 'notice', met: true, text });
      } else {
        points -= 4;
        const text =
          p === 'candidate' ? 'They prefer a shorter notice period' : `Notice period: ${days} days`;
        gaps.push(text);
        items.push({ key: 'notice', met: false, text });
      }
    }
  }
  if (j.shift && c.shift) {
    if (j.shift === c.shift || j.shift === 'FLEXIBLE' || c.shift === 'FLEXIBLE') {
      points += 1;
      items.push({ key: 'shift', met: true, text: 'The shift suits you' });
    } else {
      points -= 3;
      const text =
        p === 'candidate'
          ? `${j.shift[0]}${j.shift.slice(1).toLowerCase()} shift; you prefer ${c.shift.toLowerCase()}`
          : `Prefers ${c.shift.toLowerCase()} shifts`;
      gaps.push(text);
      items.push({ key: 'shift', met: false, text });
    }
  }
  if (j.drivingLicense) {
    const has = c.drivingLicense;
    const covers =
      has !== null &&
      (has === j.drivingLicense ||
        has === 'BOTH' ||
        (has === 'HEAVY_VEHICLE' && j.drivingLicense === 'FOUR_WHEELER'));
    if (covers) {
      points += 2;
      const text =
        p === 'candidate'
          ? 'You have the driving licence asked'
          : 'Has the driving licence you ask';
      reasons.push(text);
      items.push({ key: 'licence', met: true, text });
    } else {
      points -= 8;
      const text =
        p === 'candidate'
          ? 'Needs a driving licence you don’t list'
          : 'No matching driving licence';
      gaps.push(text);
      items.push({ key: 'licence', met: false, text });
    }
  }
  if (j.languages.length && c.languages.length) {
    const missing = j.languages.filter((l) => !c.languages.includes(l));
    if (!missing.length) {
      points += 1;
      items.push({ key: 'languages', met: true, text: 'You speak the languages asked' });
    } else {
      points -= Math.min(6, 3 * missing.length);
      const names = missing.map((m) => m[0].toUpperCase() + m.slice(1));
      const text =
        p === 'candidate' ? `Asks for ${list(names, 2)}` : `Doesn't list ${list(names, 2)}`;
      gaps.push(text);
      items.push({ key: 'languages', met: false, text, missing });
    }
  }
  return { points, reasons, gaps, items };
}

// ── The score ──────────────────────────────────────────────────────────

/** What holds a score down: a part that rules the job out, or the work fit as a whole. */
export interface MatchLimit {
  key: MatchDimensionKey | 'work' | 'otherWork';
  /** The most the score may be while it holds */
  cap: number;
}

/** A part as the scorer read it: its 0–1 fit, what fits, what doesn't, its cap. */
export interface MatchPart {
  score: number | null;
  reason?: string;
  gap?: string;
  cap?: number;
}

/**
 * A match with how it was reached (20 Nov 2026, the match coach): each
 * part's own read, the caps that held the score below what it would
 * otherwise be (tightest first), and the small things beside the parts.
 */
export interface MatchExplanation {
  result: MatchResult;
  parts: Record<MatchDimensionKey, MatchPart>;
  limits: MatchLimit[];
  adjustments: MatchAdjustment[];
}

/** How well candidate `c` and job `j` fit, with why and what holds it down. */
export function explainMatch(
  c: CandidateFeatures,
  j: JobFeatures,
  opts: { perspective?: Perspective } = {}
): MatchExplanation {
  const p = opts.perspective ?? 'candidate';
  const skills = skillsFit(c, j, p);
  const outcomes: Record<MatchDimensionKey, Outcome> = {
    role: roleFit(c, j, p),
    skills,
    experience: experienceFit(c, j, p),
    location: locationFit(c, j, p),
    domain: domainFit(c, j, p),
    salary: salaryFit(c, j, p),
    jobType: jobTypeFit(c, j, p),
    workMode: workModeFit(c, j, p),
    education: educationFit(c, j, p),
  };

  let known = 0;
  let sum = 0;
  const dimensions: MatchDimension[] = [];
  for (const key of Object.keys(MATCH_WEIGHTS) as MatchDimensionKey[]) {
    const weight = MATCH_WEIGHTS[key];
    const score = outcomes[key].score;
    dimensions.push({
      key,
      label: DIMENSION_LABELS[key],
      weight,
      score: score === null ? null : Math.round(score * 100) / 100,
    });
    if (score !== null) {
      known += weight;
      sum += weight * score;
    }
  }

  const confidence = known / 100;
  let score = known > 0 ? (sum / known) * 100 * (0.85 + 0.15 * confidence) : 0;

  // What rules the job out
  const caps: MatchLimit[] = [];
  for (const key of Object.keys(outcomes) as MatchDimensionKey[]) {
    const cap = outcomes[key].cap;
    if (cap !== undefined) caps.push({ key, cap });
  }
  const role = outcomes.role.score;
  const skill = outcomes.skills.score;
  const otherWork =
    role !== null ? role < 0.2 && (skill === null || skill < 0.25) : skill !== null && skill < 0.1;
  if (otherWork) caps.push({ key: 'otherWork', cap: role !== null ? 35 : 40 });
  // A job is a fit when its work is: the better of the role and skills fit
  // bounds the score, and with neither known it can't be called a fit (a
  // profile that says only "fresher" isn't an 87% match for every fresher job)
  const work = role === null && skill === null ? null : Math.max(role ?? 0, skill ?? 0);
  caps.push({ key: 'work', cap: work === null ? 40 : 35 + 65 * work });
  const ceiling = Math.min(100, ...caps.map((x) => x.cap));

  const extra = adjustments(c, j, p);
  // What it would be with nothing ruling the job out
  const uncapped = Math.max(0, Math.min(100, Math.round(score + extra.points)));
  score = Math.max(0, Math.round(Math.min(ceiling, Math.min(score, ceiling) + extra.points)));

  const ranked = (Object.keys(outcomes) as MatchDimensionKey[]).map((key) => ({
    key,
    outcome: outcomes[key],
    weight: MATCH_WEIGHTS[key],
  }));
  const reasons = ranked
    .filter((r) => r.outcome.reason && (r.outcome.score ?? 0) >= 0.5)
    .sort((a, b) => b.weight * (b.outcome.score ?? 0) - a.weight * (a.outcome.score ?? 0))
    .map((r) => r.outcome.reason as string)
    .concat(extra.reasons);
  const gaps = ranked
    .filter((r) => r.outcome.gap)
    .sort(
      (a, b) =>
        b.weight * (1 - (b.outcome.score ?? 0.5)) - a.weight * (1 - (a.outcome.score ?? 0.5))
    )
    .map((r) => r.outcome.gap as string)
    .concat(extra.gaps);

  const parts = {} as Record<MatchDimensionKey, MatchPart>;
  for (const key of Object.keys(outcomes) as MatchDimensionKey[]) {
    const o = outcomes[key];
    parts[key] = { score: o.score, reason: o.reason, gap: o.gap, cap: o.cap };
  }

  return {
    result: {
      score,
      label: matchLabel(score),
      confidence: Math.round(confidence * 100) / 100,
      dimensions,
      reasons: reasons.slice(0, 5),
      gaps: gaps.slice(0, 4),
      matchedSkills: skills.matched,
      missingSkills: skills.missing,
    },
    parts,
    // The caps that bit: each below what the score would otherwise be
    limits: caps
      .filter((x) => Math.round(x.cap) < uncapped)
      .map((x) => ({ key: x.key, cap: Math.round(x.cap) }))
      .sort((a, b) => a.cap - b.cap),
    adjustments: extra.items,
  };
}

/** How well candidate `c` and job `j` fit, with why. */
export function scoreMatch(
  c: CandidateFeatures,
  j: JobFeatures,
  opts: { perspective?: Perspective } = {}
): MatchResult {
  return explainMatch(c, j, opts).result;
}
