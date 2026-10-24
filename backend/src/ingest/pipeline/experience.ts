import { ExperienceLevel } from '@prisma/client';

/**
 * Experience: a range read from what the source states (master §6.3).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * From the source's experience field first, then the first explicit
 * statement in the requirements or description ("3-6 years of experience",
 * "5+ years", "minimum 2 years", "freshers"). Nothing stated means
 * `experienceKnown = false`: the job then stays out of experience filters and
 * fresher pages instead of claiming 0 years. The level comes from the
 * source's own seniority value when a mapping rule matches it, else from the
 * stated minimum.
 */

export interface ParsedExperience {
  min: number;
  max: number | null;
  known: boolean;
}

const YEARS = '(?:years?|yrs?\\.?|yoe)';

const RANGE = new RegExp(
  `(\\d{1,2}(?:\\.\\d)?)\\s*(?:\\+\\s*)?(?:-|–|—|to)\\s*(\\d{1,2}(?:\\.\\d)?)\\s*\\+?\\s*${YEARS}`,
  'i'
);
const PLUS = new RegExp(`(\\d{1,2}(?:\\.\\d)?)\\s*(?:\\+|plus)\\s*${YEARS}`, 'i');
const MINIMUM = new RegExp(
  `(?:minimum|min\\.?|at\\s+least|atleast|over|more\\s+than)\\s*(?:of\\s*)?(\\d{1,2}(?:\\.\\d)?)\\s*${YEARS}`,
  'i'
);
const PLAIN = new RegExp(
  `(\\d{1,2}(?:\\.\\d)?)\\s*${YEARS}\\s+(?:of\\s+)?(?:\\w+\\s+){0,3}experience`,
  'i'
);
const FRESHER =
  /\b(freshers?(\s+can\s+apply|\s+welcome)?|no\s+(prior\s+)?experience\s+(required|needed)|0\s*(?:-|to)\s*1\s*years?|entry[-\s]level\s+(?:role|position)|new\s+grad(uate)?s?)\b/i;

function clampYears(n: number): number {
  return Math.max(0, Math.min(50, Math.round(n)));
}

/** Parse one piece of text; null when it states no experience. */
export function parseExperienceText(text: string | null | undefined): ParsedExperience | null {
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ');
  const range = t.match(RANGE);
  if (range) {
    const a = clampYears(Number(range[1]));
    const b = clampYears(Number(range[2]));
    if (b >= a && b - a <= 30) return { min: a, max: b, known: true };
  }
  const plus = t.match(PLUS) ?? t.match(MINIMUM);
  if (plus) return { min: clampYears(Number(plus[1])), max: null, known: true };
  if (FRESHER.test(t)) return { min: 0, max: 1, known: true };
  const plain = t.match(PLAIN);
  if (plain) {
    const n = clampYears(Number(plain[1]));
    return { min: n, max: null, known: true };
  }
  return null;
}

/** Sentences of a description that talk about experience, first ones first. */
function experienceSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?•\n])\s+/)
    .filter((s) => /experience|years?|yrs|fresher/i.test(s))
    .slice(0, 40);
}

/** The experience a job states, from its field or its text. */
export function parseExperience(input: {
  experienceText?: string | null;
  requirements?: string | null;
  description?: string | null;
}): ParsedExperience {
  const fromField = parseExperienceText(input.experienceText);
  if (fromField) return fromField;
  for (const text of [input.requirements, input.description]) {
    if (!text) continue;
    for (const sentence of experienceSentences(text)) {
      const parsed = parseExperienceText(sentence);
      if (parsed) return parsed;
    }
  }
  return { min: 0, max: null, known: false };
}

/** The level for a stated minimum (used when no mapping rule gave one). */
export function levelForYears(min: number): ExperienceLevel {
  if (min <= 0) return ExperienceLevel.FRESHER;
  if (min <= 2) return ExperienceLevel.ENTRY;
  if (min <= 5) return ExperienceLevel.MID;
  if (min <= 9) return ExperienceLevel.SENIOR;
  if (min <= 14) return ExperienceLevel.LEAD;
  return ExperienceLevel.EXECUTIVE;
}
