/**
 * The match coach (20 Nov 2026, Candidate Premium): for one candidate and
 * one job, everything the job asks checked against the profile (met, partly
 * met, missing, unknown); what holds the score down said in words; the
 * steps that would lift it, each with the score it would reach (worked out
 * by scoring again with that one change made); what no profile edit can
 * change, with where to look instead; a verdict on whether to apply; and an
 * application note built from what fits.
 *
 * Steps a profile edit makes are offered only "if it's true": the coach
 * says what would change the score, never invents experience. Hidden pay is
 * never named. Pure: no database, no clock.
 */
import type { CandidateFeatures, JobFeatures, SkillAsked } from './features';
import { LEVEL_YEARS, NOTICE_DAYS, NOTICE_PREF_DAYS } from './features';
import {
  AREA_LABEL,
  MODE_LABEL,
  TYPE_LABEL,
  explainMatch,
  lpa,
  matchLabel,
  rangeText,
  yearsText,
  type MatchExplanation,
  type MatchLabel,
  type MatchLimit,
} from './score';
import { roleSearchText, skillCredit } from './vocabulary';

export type CheckStatus = 'met' | 'partly' | 'missing' | 'unknown';

export type CheckGroup =
  | 'role'
  | 'skills'
  | 'niceSkills'
  | 'experience'
  | 'location'
  | 'pay'
  | 'jobType'
  | 'workMode'
  | 'education'
  | 'field'
  | 'notice'
  | 'shift'
  | 'licence'
  | 'languages';

/** One thing the job asks, against the profile. */
export interface RequirementCheck {
  group: CheckGroup;
  /** What the job asks ("React", "2–5 years", "Pune") */
  label: string;
  status: CheckStatus;
  /** What they have, or how to find out */
  detail?: string;
}

/** Where on the profile a step is made. */
export type ProfileSection =
  | 'skills'
  | 'roles'
  | 'locations'
  | 'salary'
  | 'jobTypes'
  | 'workModes'
  | 'notice'
  | 'languages'
  | 'licence'
  | 'shift'
  | 'education'
  | 'experience';

export interface CoachStep {
  id: string;
  /** profile: a profile change, made only if it's true; gap: what a profile can't change */
  kind: 'profile' | 'gap';
  title: string;
  detail: string;
  /** The score with this step made; null when it can't be known */
  projected: number | null;
  /** How many points it adds (0 when unknown) */
  gain: number;
  section?: ProfileSection;
  /** The field in that section to bring into view (27 Nov 2026: the career stage) */
  focus?: string;
  /** A page that helps with a gap */
  action?: { label: string; href: string };
}

/** What holds the score down, in words. */
export interface CoachBlocker {
  key: MatchLimit['key'];
  /** The most the score can be while it holds */
  cap: number;
  text: string;
}

export type VerdictKind = 'APPLY' | 'APPLY_WITH_NOTE' | 'STRETCH' | 'NOT_A_FIT';

export interface CoachVerdict {
  kind: VerdictKind;
  title: string;
  detail: string;
}

export interface MatchCoach {
  score: number;
  label: MatchLabel;
  verdict: CoachVerdict;
  checklist: RequirementCheck[];
  blockers: CoachBlocker[];
  steps: CoachStep[];
  /** The score with every profile step made, when higher */
  bestCase: number | null;
  /** An application note from what fits */
  note: string;
}

/** A job that one profile step lifts from below "Good" to at least this. */
export const ONE_STEP_TARGET = 60;
/** "Only jobs I qualify for": at least this, with nothing ruling the job out. */
export const QUALIFY_MIN = 55;
/** The profile steps the coach lists at most. */
const MAX_PROFILE_STEPS = 6;

const EDUCATION_TEXT: Readonly<Record<number, string>> = {
  1: 'Class 10',
  2: 'Class 12',
  3: 'A diploma',
  4: 'A bachelor’s degree',
  5: 'A master’s degree',
  6: 'A PhD',
  7: 'Post-doctoral work',
};

// ── Small readers ──────────────────────────────────────────────────────

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const words = (code: string) => upper(code.toLowerCase().replace(/_/g, ' '));

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** How well the profile covers one skill the job asks: the best credit and which skill gave it. */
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

function payText(j: JobFeatures): string {
  const { salaryMin: min, salaryMax: max } = j;
  if (min !== null && max !== null && max > min) return `${lpa(min)} – ${lpa(max)}`;
  if (max !== null) return `Up to ${lpa(max)}`;
  return min !== null ? `From ${lpa(min)}` : 'Pay';
}

/** The longest notice a job accepts, in days. */
const acceptsDays = (j: JobFeatures) =>
  Math.max(...j.noticePrefs.map((n) => NOTICE_PREF_DAYS[n] ?? 0));

/** The notice-period choice that fits within `days`. */
function noticeWithin(days: number): string {
  let best = 'IMMEDIATE';
  for (const [key, value] of Object.entries(NOTICE_DAYS)) {
    if (value <= days && value >= (NOTICE_DAYS[best] ?? 0)) best = key;
  }
  return best;
}

/** The experience level the jobs page filters by, for someone with `years`. */
function levelFor(years: number): string {
  for (const [level, [, hi]] of Object.entries(LEVEL_YEARS)) if (years < hi) return level;
  return 'EXECUTIVE';
}

// ── The checklist ──────────────────────────────────────────────────────

function checklistOf(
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
        ? 'Add the roles you want to compare'
        : (parts.role.reason ?? parts.role.gap ?? 'Partly your kind of role'),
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
            ? `You list ${via}`
            : 'You list it'
          : status === 'partly'
            ? `Close: you list ${via}`
            : status === 'unknown'
              ? 'Add your skills to compare'
              : 'You don’t list it',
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
              ? `You list ${via}`
              : 'You list it'
            : 'Nice to have',
      });
    }
  }

  if (j.expMin !== null || j.expMax !== null) {
    out.push({
      group: 'experience',
      label: upper(rangeText(j.expMin, j.expMax)),
      status: statusOf(parts.experience.score, 0.9, 0.5),
      detail: `You have ${yearsText(c.years)}`,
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
          ? 'Add where you live and want to work'
          : (parts.location.reason ?? parts.location.gap),
    });
  }

  if (j.salaryMin !== null || j.salaryMax !== null) {
    out.push({
      group: 'pay',
      // Pay the employer doesn't show is never named
      label: j.salaryShown ? payText(j) : 'Pay not shown',
      status: statusOf(parts.salary.score, 1, 0.5),
      detail:
        parts.salary.score === null
          ? c.expectedAnnual === null
            ? 'Add your expected salary to compare'
            : undefined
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
          ? 'Pick the job types you want'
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
          ? 'Pick the work modes you want'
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
          ? 'Add your education to compare'
          : (parts.education.reason ??
            parts.education.gap ??
            'You meet the level; they name a different degree'),
    });
  }
  if (j.area && j.area !== 'OTHER' && AREA_LABEL[j.area]) {
    out.push({
      group: 'field',
      label: upper(AREA_LABEL[j.area]),
      status: statusOf(parts.domain.score, 0.7, 0.4),
      detail: parts.domain.reason,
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
      detail: item?.text ?? 'Add your notice period to compare',
    });
  }
  if (j.shift) {
    const item = adj('shift');
    out.push({
      group: 'shift',
      label: `${words(j.shift)} shift`,
      status: item ? (item.met ? 'met' : 'missing') : 'unknown',
      detail: item?.text ?? 'Add the shift you prefer',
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
      detail: item?.text ?? 'Add the languages you speak',
    });
  }
  return out;
}

// ── Steps ──────────────────────────────────────────────────────────────

/** A profile change to try: what it says, and the profile with it made. */
interface Tweak {
  id: string;
  title: string;
  detail: string;
  section: ProfileSection;
  apply: (c: CandidateFeatures) => CandidateFeatures;
}

/** How many skills a coach tries adding: the page's own reading, and a list's quick one. */
const FULL_READ = { skills: 8, nice: 3 };
const QUICK_READ = { skills: 4, nice: 0 };

/** The profile changes worth scoring, what the profile lacks to tell, and what no edit changes. */
function stepsFor(
  c: CandidateFeatures,
  j: JobFeatures,
  ex: MatchExplanation,
  read: { skills: number; nice: number } = FULL_READ
): { tweaks: Tweak[]; infos: CoachStep[]; gaps: CoachStep[] } {
  const { parts } = ex;
  const tweaks: Tweak[] = [];
  const infos: CoachStep[] = [];
  const gaps: CoachStep[] = [];
  const info = (
    id: string,
    title: string,
    detail: string,
    section: ProfileSection,
    focus?: string
  ) =>
    infos.push({
      id,
      kind: 'profile',
      title,
      detail,
      projected: null,
      gain: 0,
      section,
      ...(focus ? { focus } : {}),
    });
  const adj = (key: string) => ex.adjustments.find((a) => a.key === key);

  // Skills: each one asked that they don't list, if they know it
  if (!c.skills.length) {
    if (askedSkills(j).length) {
      info(
        'skills',
        'Add your skills',
        'This job asks for skills your profile doesn’t list yet.',
        'skills'
      );
    }
  } else {
    const missing = askedSkills(j).filter((want) => skillRead(want, c).credit < 0.65);
    for (const want of missing.slice(0, read.skills)) {
      tweaks.push({
        id: `skill:${want.key}`,
        title: `Add ${want.name} to your skills`,
        detail: 'If you know it: the job asks for it.',
        section: 'skills',
        apply: (x) => ({
          ...x,
          skills: [...x.skills, { key: want.key, name: want.name, strength: 0.85 }],
        }),
      });
    }
    if (j.skills.length && read.nice > 0) {
      const niceMissing = j.niceSkills.filter((nice) => skillRead(nice, c).credit < 0.65);
      for (const nice of niceMissing.slice(0, read.nice)) {
        tweaks.push({
          id: `nice:${nice.key}`,
          title: `Add ${nice.name} to your skills`,
          detail: 'If you know it: nice to have for this job.',
          section: 'skills',
          apply: (x) => ({
            ...x,
            skills: [...x.skills, { key: nice.key, name: nice.name, strength: 0.85 }],
          }),
        });
      }
    }
  }

  // Role
  if (parts.role.score === null) {
    if (!c.roles.length) {
      info(
        'roles',
        'Add the roles you want',
        'Your matches start from the roles you want.',
        'roles'
      );
    }
  } else if (parts.role.score < 0.8) {
    const canDo = (parts.skills.score ?? 0) >= 0.6 || (parts.domain.score ?? 0) >= 0.7;
    if (canDo) {
      tweaks.push({
        id: 'role',
        title: `Want ${j.title} roles? Add it to the roles you want`,
        detail: 'Your skills fit this kind of work.',
        section: 'roles',
        apply: (x) => ({ ...x, roles: [...x.roles, { text: j.title, weight: 1, desired: true }] }),
      });
    } else if (parts.role.score < 0.5) {
      gaps.push({
        id: 'gap:role',
        kind: 'gap',
        title: c.roles[0]
          ? `Different work from “${c.roles[0].text}”`
          : 'Different work from your profile',
        detail:
          'Your roles and skills point to other jobs. Your recommendations show the ones that fit.',
        projected: null,
        gain: 0,
        action: { label: 'See jobs that fit you', href: '/candidate/recommendations' },
      });
    }
  }

  // Experience: never something to type in
  if (parts.experience.score !== null && parts.experience.score < 0.9) {
    if (c.years < (j.expMin ?? 0)) {
      const roleText = roleSearchText(j.title) || j.title;
      gaps.push({
        id: 'gap:experience',
        kind: 'gap',
        title: parts.experience.gap ?? `They ask ${rangeText(j.expMin, j.expMax)}`,
        detail:
          'Experience can’t be added in a click. Roles like this asking for less may fit you now.',
        projected: null,
        gain: 0,
        action: {
          label: 'Find roles like this for your experience',
          href: `/candidate/jobs?keyword=${encodeURIComponent(roleText)}&experienceLevel=${levelFor(c.years)}`,
        },
      });
    } else {
      gaps.push({
        id: 'gap:seniority',
        kind: 'gap',
        title: parts.experience.gap ?? 'A more junior role than your experience',
        detail: 'You may be over-qualified. If the role interests you, say why in your note.',
        projected: null,
        gain: 0,
      });
    }
  } else if (parts.experience.score === null && c.years <= 0 && !c.level && (j.expMin ?? 0) > 0) {
    info(
      'experience',
      'Add your work experience',
      'Or mark yourself a fresher, so jobs can be matched to your level.',
      'experience',
      // The career-stage card, where marking yourself a fresher is done
      'career-stage'
    );
  }

  // Location
  if (!j.remote && !j.anyPlace && j.places.length) {
    if (parts.location.score === null) {
      info(
        'locations',
        'Add where you live and want to work',
        `This job is in ${j.places[0].label}.`,
        'locations'
      );
    } else if (parts.location.score < 0.9) {
      const place = j.places[0];
      tweaks.push({
        id: 'place',
        title: `Add ${place.label} to the places you’d work`,
        detail: 'If you’d work there.',
        section: 'locations',
        apply: (x) => ({ ...x, preferredPlaces: [...x.preferredPlaces, place] }),
      });
      if (!c.willingToRelocate) {
        tweaks.push({
          id: 'relocate',
          title: 'Say you’re open to relocating',
          detail: `If you’d move to ${place.label}.`,
          section: 'locations',
          apply: (x) => ({ ...x, willingToRelocate: true }),
        });
      }
    }
  }

  // Pay: only pay the employer shows is ever named
  const top = j.salaryMax ?? j.salaryMin;
  if (j.salaryShown && top !== null) {
    if (c.expectedAnnual === null) {
      info('salary', 'Add your expected salary', `This job pays ${lower(payText(j))}.`, 'salary');
    } else if (parts.salary.score !== null && parts.salary.score < 1) {
      const want = c.expectedAnnual;
      if (top >= 0.65 * want) {
        tweaks.push({
          id: 'salary',
          title: `Open to ${lpa(top)}? Update your expected salary`,
          detail: `You expect ${lpa(want)}. Change it only if you’d take this pay.`,
          section: 'salary',
          apply: (x) => ({ ...x, expectedAnnual: top }),
        });
      } else {
        gaps.push({
          id: 'gap:pay',
          kind: 'gap',
          title: `Pays up to ${lpa(top)}, well below the ${lpa(want)} you expect`,
          detail: 'This job is unlikely to meet your pay.',
          projected: null,
          gain: 0,
        });
      }
    }
  }

  // Job type and work mode
  if (j.type) {
    if (parts.jobType.score === null) {
      if (!c.jobTypes.length) {
        info(
          'jobTypes',
          'Pick the job types you want',
          'Full time, part time, internship…',
          'jobTypes'
        );
      }
    } else if (parts.jobType.score < 1) {
      const type = j.type;
      const label = TYPE_LABEL[type] ?? words(type);
      tweaks.push({
        id: 'jobType',
        title:
          type === 'INTERNSHIP'
            ? 'Open to an internship? Add it to the job types you want'
            : `Open to ${label.toLowerCase()} work? Add it to the job types you want`,
        detail: 'If you’d take it.',
        section: 'jobTypes',
        apply: (x) => ({ ...x, jobTypes: [...x.jobTypes, type] }),
      });
    }
  }
  if (j.workMode) {
    if (parts.workMode.score === null) {
      if (!c.workModes.length) {
        info(
          'workModes',
          'Pick the work modes you want',
          'On-site, hybrid or remote.',
          'workModes'
        );
      }
    } else if (parts.workMode.score < 1) {
      const mode = j.workMode;
      const label = MODE_LABEL[mode] ?? words(mode);
      tweaks.push({
        id: 'workMode',
        title: `Open to ${label.toLowerCase()} work? Add it to your work modes`,
        detail: 'If you’d work that way.',
        section: 'workModes',
        apply: (x) => ({ ...x, workModes: [...x.workModes, mode] }),
      });
    }
  }

  // Education: a profile may simply not list it
  if (j.educationRank !== null) {
    if (parts.education.score === null) {
      if (c.educationRank === null) {
        info(
          'education',
          'Add your education',
          'This job asks for a level of education.',
          'education'
        );
      }
    } else if (parts.education.score < 0.45) {
      gaps.push({
        id: 'gap:education',
        kind: 'gap',
        title: parts.education.gap ?? 'Asks for more education than you list',
        detail: 'If you have the qualification, add it to your education.',
        projected: null,
        gain: 0,
        action: { label: 'Update your education', href: '/candidate/profile' },
      });
    }
  }

  // The small things
  const notice = adj('notice');
  if (j.noticePrefs.length) {
    if (!notice && !c.notice) {
      info(
        'notice',
        'Add your notice period',
        'This job says how soon it wants people to join.',
        'notice'
      );
    } else if (notice && !notice.met) {
      const days = acceptsDays(j);
      const key = noticeWithin(days);
      tweaks.push({
        id: 'notice',
        title:
          days === 0
            ? 'Can you join now? Update your notice period'
            : `Can you join within ${days} days? Update your notice period`,
        detail: 'If you can.',
        section: 'notice',
        apply: (x) => ({ ...x, notice: key }),
      });
    }
  }
  const shift = adj('shift');
  if (shift && !shift.met && j.shift) {
    const wanted = j.shift;
    tweaks.push({
      id: 'shift',
      title: `Open to ${words(wanted).toLowerCase()} shifts? Update your preferred shift`,
      detail: 'If you’d work it.',
      section: 'shift',
      apply: (x) => ({ ...x, shift: wanted }),
    });
  }
  const licence = adj('licence');
  if (licence && !licence.met && j.drivingLicense) {
    const needed = j.drivingLicense;
    tweaks.push({
      id: 'licence',
      title: `Have a ${words(needed).toLowerCase()} licence? Add it to your profile`,
      detail: 'The job asks for one.',
      section: 'licence',
      apply: (x) => ({ ...x, drivingLicense: needed }),
    });
  }
  if (j.languages.length) {
    const languages = adj('languages');
    if (!languages && !c.languages.length) {
      info('languages', 'Add the languages you speak', 'This job asks for some.', 'languages');
    } else if (languages && !languages.met) {
      for (const language of (languages.missing ?? []).slice(0, 2)) {
        tweaks.push({
          id: `language:${language}`,
          title: `Speak ${upper(language)}? Add it to your languages`,
          detail: 'The job asks for it.',
          section: 'languages',
          apply: (x) => ({ ...x, languages: [...x.languages, language] }),
        });
      }
    }
  }
  return { tweaks, infos, gaps };
}

/** Each tweak scored: the score it reaches and the points it adds. */
function project(
  c: CandidateFeatures,
  j: JobFeatures,
  score: number,
  tweaks: Tweak[]
): Array<{ tweak: Tweak; step: CoachStep }> {
  return tweaks.map((tweak) => {
    const projected = explainMatch(tweak.apply(c), j).result.score;
    return {
      tweak,
      step: {
        id: tweak.id,
        kind: 'profile' as const,
        title: tweak.title,
        detail: tweak.detail,
        projected,
        gain: projected - score,
        section: tweak.section,
      },
    };
  });
}

// ── Blockers, verdict, note ────────────────────────────────────────────

function blockersOf(ex: MatchExplanation): CoachBlocker[] {
  return ex.limits.map((limit) => {
    let text: string;
    if (limit.key === 'work') {
      text = `Your role and skills fit this job only in part, which keeps the match at ${limit.cap}% or less`;
    } else if (limit.key === 'otherWork') {
      text = `This is different work from your profile, so the match stays at ${limit.cap}% or less`;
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

function verdictOf(
  ex: MatchExplanation,
  blockers: CoachBlocker[],
  steps: CoachStep[]
): CoachVerdict {
  const { score, reasons, gaps, confidence } = ex.result;
  const hard = blockers.find((b) => b.cap <= 50);
  const unsure =
    confidence < 0.5 ? ' Your profile leaves parts of this unknown, so it’s a rough read.' : '';
  const lift = steps.find((s) => s.kind === 'profile' && (s.projected ?? 0) >= 55);
  // A cap that barely bites (the work fit holding 97 at 95) doesn't stand in the way
  if (score >= 70 && !blockers.some((b) => b.cap < 75)) {
    return {
      kind: 'APPLY',
      title: 'Apply now: a strong fit',
      detail: `${reasons[0] ? `${reasons[0]}.` : 'You fit what this job asks.'}${unsure}`,
    };
  }
  if (score >= 55 && !hard) {
    return gaps[0]
      ? {
          kind: 'APPLY_WITH_NOTE',
          title: 'Apply, and speak to the gap in your note',
          detail: `Say how you’d handle this: ${lower(gaps[0])}.${unsure}`,
        }
      : {
          kind: 'APPLY_WITH_NOTE',
          title: 'Apply: a good fit',
          detail: `${reasons[0] ? `${reasons[0]}.` : 'Most of what this job asks fits you.'}${unsure}`,
        };
  }
  // One profile step away from a Good match, whatever holds it now
  if (lift) {
    return {
      kind: 'STRETCH',
      title: hard ? 'Not yet a fit' : 'A stretch',
      detail: `${hard ? `${hard.text}. ` : ''}One step could make it a ${matchLabel(lift.projected ?? 0)} match (${lift.projected}%): “${lift.title}”, if it’s true.${unsure}`,
    };
  }
  if (score >= 40 && !hard) {
    return {
      kind: 'STRETCH',
      title: 'A stretch',
      detail: `${gaps[0] ? `${gaps[0]}.` : 'Parts of this job are outside your profile.'}${unsure}`,
    };
  }
  return {
    kind: 'NOT_A_FIT',
    title: 'Not a fit for now',
    detail: `${hard ? `${hard.text}.` : gaps[0] ? `${gaps[0]}.` : 'This job asks for different work than your profile shows.'}${unsure}`,
  };
}

/**
 * An application note from what fits: the skills they have of those asked,
 * close skills for ones they don't list, their experience, where they are,
 * when they can join. Only what the profile says; they edit it before use.
 */
export function applicationNote(
  c: CandidateFeatures,
  j: JobFeatures,
  ex: MatchExplanation,
  name?: string | null
): string {
  const lines: string[] = ['Dear Hiring Team,', ''];
  lines.push(
    `I’d like to apply for the ${j.title} role${j.companyName ? ` at ${j.companyName}` : ''}.`
  );
  const asked = askedSkills(j);
  const matched = ex.result.matchedSkills;
  if (asked.length && matched.length) {
    lines.push(
      matched.length >= asked.length
        ? `I have all ${asked.length} skills you ask for: ${joinList(matched.slice(0, 6))}.`
        : `I have ${matched.length} of the ${asked.length} skills you ask for, including ${joinList(matched.slice(0, 5))}.`
    );
  }
  const close: string[] = [];
  for (const want of asked) {
    const read = skillRead(want, c);
    if (read.via && read.credit >= 0.3 && read.credit < 0.65) {
      close.push(`${read.via} (close to ${want.name})`);
    }
  }
  if (close.length) lines.push(`I’ve also worked with ${joinList(close.slice(0, 2))}.`);
  const current = c.roles.find((r) => !r.desired && r.weight >= 0.95)?.text;
  if (c.years >= 1) {
    lines.push(
      `I have ${yearsText(c.years)} of experience${current ? `, currently as ${current}` : ''}.`
    );
  } else if ((j.expMin ?? 0) <= 1) {
    lines.push('I’m at the start of my career and keen to learn on the job.');
  }
  if (j.remote) lines.push('I’m comfortable working remotely.');
  else if ((ex.parts.location.score ?? 0) >= 0.9 && c.currentPlace) {
    lines.push(`I’m based in ${c.currentPlace.label}.`);
  } else if (c.willingToRelocate && j.places[0]) {
    lines.push(`I’m open to relocating to ${j.places[0].label}.`);
  }
  const days = c.notice ? NOTICE_DAYS[c.notice] : undefined;
  if (days === 0) lines.push('I can join immediately.');
  else if (days !== undefined && days <= 90) lines.push(`I can join within ${days} days.`);
  lines.push('', 'Thank you for considering my application.');
  if (name?.trim()) lines.push(name.trim());
  return lines.join('\n');
}

// ── The coach ──────────────────────────────────────────────────────────

/** Everything the coach says about candidate `c` and job `j`. */
export function coachMatch(
  c: CandidateFeatures,
  j: JobFeatures,
  opts: { name?: string | null } = {}
): MatchCoach {
  const ex = explainMatch(c, j);
  const score = ex.result.score;
  const { tweaks, infos, gaps } = stepsFor(c, j, ex);
  const scored = project(c, j, score, tweaks)
    .filter((s) => s.step.gain >= 1)
    .sort((a, b) => b.step.gain - a.step.gain || (b.step.projected ?? 0) - (a.step.projected ?? 0))
    .slice(0, MAX_PROFILE_STEPS);
  // Every step that helps, made together
  let bestCase: number | null = null;
  if (scored.length > 1) {
    const all = scored.reduce((x, s) => s.tweak.apply(x), c);
    const best = explainMatch(all, j).result.score;
    if (best > score) bestCase = best;
  } else if (scored.length === 1) bestCase = scored[0].step.projected;
  const steps = [...scored.map((s) => s.step), ...infos, ...gaps];
  const blockers = blockersOf(ex);
  return {
    score,
    label: ex.result.label,
    verdict: verdictOf(ex, blockers, steps),
    checklist: checklistOf(c, j, ex),
    blockers,
    steps,
    bestCase,
    note: applicationNote(c, j, ex, opts.name),
  };
}

/**
 * The one profile step that lifts a job the most, when it reaches
 * ONE_STEP_TARGET from below it ("one step away"); null otherwise. Only
 * profile steps, made one at a time.
 */
export function bestOneStep(
  c: CandidateFeatures,
  j: JobFeatures,
  ex: MatchExplanation = explainMatch(c, j)
): CoachStep | null {
  const score = ex.result.score;
  if (score >= ONE_STEP_TARGET) return null;
  const { tweaks } = stepsFor(c, j, ex, QUICK_READ);
  let best: CoachStep | null = null;
  for (const { step } of project(c, j, score, tweaks)) {
    if ((step.projected ?? 0) >= ONE_STEP_TARGET && (!best || step.gain > best.gain)) best = step;
  }
  return best;
}

/**
 * "A job I qualify for": a Good match or better, with nothing ruling it out
 * (no hard cap), the experience asked (or close), at least half the skills,
 * and the driving licence when one is asked.
 */
export function qualifies(ex: MatchExplanation): boolean {
  if (ex.result.score < QUALIFY_MIN) return false;
  if (ex.limits.some((l) => l.cap <= 60)) return false;
  const experience = ex.parts.experience.score;
  if (experience !== null && experience < 0.75) return false;
  const skills = ex.parts.skills.score;
  if (skills !== null && skills < 0.5) return false;
  return !ex.adjustments.some((a) => a.key === 'licence' && !a.met);
}

/** What a free plan sees of the coach: how many steps, and how high they reach. */
export function coachPreview(coach: MatchCoach): { steps: number; bestCase: number | null } {
  return {
    steps: coach.steps.filter((s) => s.kind === 'profile' && s.projected !== null).length,
    bestCase: coach.bestCase,
  };
}
