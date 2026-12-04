import {
  DrivingLicenseType,
  EducationLevel,
  GenderPreference,
  JobType,
  SalaryType,
  ShiftType,
  SpecificDegree,
  WorkMode,
} from '@prisma/client';
import { resolveIndiaPlace } from '../ingest/geo/india-places';
import { parseExperienceText } from '../ingest/pipeline/experience';
import { branchesIn, degreesIn, readRequirements } from '../ingest/pipeline/requirements';
import { parseSalaryText } from '../ingest/pipeline/salary';
import type { CommunityRoleContent } from './content';

/**
 * What one piece of a message says: "15k - 20k + incentives", "0-2 years",
 * "12th pass", "Vijay Nagar, Indore" (docs/community-feed/PLAN.md 6.4).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Mostly the imported jobs' readers (ingest/pipeline), with what WhatsApp
 * messages need besides. Nothing is guessed: what a piece doesn't say stays
 * empty. `whole` says whether the fields hold everything the piece did. If
 * not, smart fill keeps the line in the introduction too.
 */

export type RolePart = Partial<CommunityRoleContent>;

export interface Reading {
  part: RolePart;
  whole: boolean;
}

const JOINING =
  /\b(?:and|or|to|with|the|an?|is|are|for|of|in|as|any|can|also|apply|candidates?|required)\b/gi;

/** A number or a word. In Indian scripts, vowel marks come between a word's letters. */
export const LEFT_OVER = /\p{N}|[\p{L}\p{M}]{2,}/u;

/** Whether a text has nothing besides what these match, and the words between them. */
export function onlyHas(text: string, ...patterns: RegExp[]): boolean {
  let rest = text;
  for (const pattern of patterns) rest = rest.replace(pattern, ' ');
  return !LEFT_OVER.test(rest.replace(JOINING, ' '));
}

/** A list in one line, as its items: commas and semicolons split it, "&" and "/" never do. */
export const listItems = (text: string): string[] =>
  text
    .split(/[,;|•·\n]|\s[-–—]\s/)
    .map((item) => item.replace(/^\s*(?:and|&)\s+|^[\s\-–—*.]+|[\s.]+$/gi, '').trim())
    .filter((item) => /[\p{L}\p{N}]/u.test(item));

// ── Pay ───────────────────────────────────────────────────────────────

const PERIODS: Partial<Record<SalaryType, CommunityRoleContent['payPeriod']>> = {
  ANNUAL: 'YEAR',
  MONTHLY: 'MONTH',
  HOURLY: 'HOUR',
};
const A_DAY = /\b(?:per\s*day|daily|an?\s+day)\b|\/\s*day\b/gi;
const EXTRA_PAY =
  /\s*(?:\+|\bplus\b|\bwith\b|&|\band\b|,)\s*((?:[\w.]+\s+){0,3}(?:incentives?|bonus(?:es)?|commissions?|allowances?|overtime|o\.?t\.?|pf|esic?|ta\b|da\b|petrol|food|room|accommodation|perks|tips).*)$/i;
const NEGOTIABLE =
  /\bnegotiable\b|\bno\s+bar\b|\bdepends?\s+(?:up)?on\b.*|\b(?:as\s+per|based\s+on|according\s+to)\s+(?:the\s+)?(?:interview|experience|skills?|knowledge|company|industry|market|candidate)\b.*/i;
const NOT_SHARED = /\b(?:not\s+disclosed|undisclosed|confidential)\b/i;
const PAY_WORDS =
  /₹|\b(?:rs|inr|rupees?|k|l|lpa|lakhs?|lacs?|crores?|cr|thousand|per|month(?:ly)?|annum|annual(?:ly)?|year(?:ly)?|p\.?\s?[ma]\.?|day|daily|hour(?:ly)?|hr|salary|ctc|pay|package|range|up|upto|between|from|min(?:imum)?|max(?:imum)?|starting|negotiable)\b\.?|\d[\d,.]*(?:\s*(?:k|lpa|l)\b)?/gi;

/** Whether a piece looks like pay, when nothing says so. */
export const looksLikePay = (text: string): boolean =>
  /₹|\b(?:rs\.?|inr)\s*\d|\d\s*(?:k|lpa|lakhs?|lacs?)\b|\b(?:salary|ctc|stipend)\b|\d\s*\/-|\b\d{1,3},?\d{3}\b\s*(?:-|–|to|per|\/)/i.test(
    text
  ) && /\d/.test(text);

export function readPay(raw: string): Reading {
  const text = raw
    .replace(/\s*\/-/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const extra = EXTRA_PAY.exec(text);
  const base = extra ? text.slice(0, extra.index).trim() : text;
  const negotiable = NEGOTIABLE.test(base);
  const daily = new RegExp(A_DAY.source, 'i').test(base);

  // The jobs' reader doesn't take daily pay: the amounts read the same by the hour
  const { salary } = parseSalaryText(
    base.replace(NEGOTIABLE, ' ').replace(A_DAY, ' per hour ').trim()
  );
  const part: RolePart = {};
  if (salary) {
    let period = daily ? 'DAY' : (PERIODS[salary.type] ?? null);
    // "20k CTC" is said of a month's pay too
    const yearly = /\b(?:annum|annual|year|yearly|lpa|lakhs?|lacs?|p\.?\s?a)\b/i.test(base);
    if (period === 'YEAR' && !yearly && (salary.max ?? salary.min ?? 0) < 100_000) {
      period = 'MONTH';
    }
    Object.assign(part, {
      payMin: salary.min,
      payMax: salary.max,
      currency: salary.currency,
      payPeriod: period,
    });
  }
  if (negotiable) part.payNegotiable = true;
  if (NOT_SHARED.test(base) && !salary) part.payHidden = true;
  if (extra && (salary || negotiable)) part.incentives = extra[1].trim();
  const read = Object.keys(part).length > 0;
  return {
    part,
    whole:
      read && onlyHas(base, NEGOTIABLE, NOT_SHARED, PAY_WORDS) && (!extra || !!part.incentives),
  };
}

// ── Experience, education, age and gender ─────────────────────────────

const FRESHERS =
  /\b(?:freshers?|no\s+experience(?:\s+(?:is\s+)?(?:needed|required))?|without\s+experience|experience\s+(?:is\s+)?not\s+(?:needed|required|necessary|mandatory))\b/i;
const NO_FRESHERS =
  /\b(?:no|not|non)[\s-]+(?:for\s+)?freshers?\b|\bfreshers?\s+(?:please\s+)?(?:do\s+not|don['’]?t|not|excluded?)\b/i;
const BARE_YEARS = /^\D{0,24}\d{1,2}(?:\.\d)?\s*(?:\+|(?:-|–|—|to)\s*\d{1,2}(?:\.\d)?\s*\+?)?\s*$/;
const AT_MOST =
  /\b(?:up\s*to|max(?:imum)?\.?|below|under|less\s+than)\s*(\d{1,2}(?:\.\d)?)\s*(?:years?|yrs?)/i;
const SOME_YEARS = /\d{1,2}(?:\.\d)?\s*\+?\s*(?:years?|yrs?)/i;
const MONTHS = /(\d{1,2})\s*(?:(?:-|–|to)\s*(\d{1,2})\s*)?(?:months?|mths?)\b/i;
const EXPERIENCE_WORDS =
  /\d+(?:\.\d)?|\b(?:years?|yrs?|yoe|months?|mths?|exp|experienced?|min(?:imum)?|max(?:imum)?|at\s+least|up\s*to|above|below|more\s+than|freshers?|both|welcome|needed|no|not|without|work|relevant|total|plus)\b\.?/gi;

/** Whether a piece looks like experience, when nothing says so. */
export const looksLikeExperience = (text: string): boolean =>
  FRESHERS.test(text) ||
  /\d\s*\+?\s*(?:years?|yrs?)\b/i.test(text) ||
  /\bexp(?:erience)?\b.*\d/i.test(text);

export function readExperience(raw: string): Reading {
  const text = raw
    .replace(/साल|वर्ष/g, ' years ')
    .replace(/फ्रेशर्?स?|फ्रेशर/g, ' fresher ')
    .replace(/\s+/g, ' ')
    .trim();
  const freshers = FRESHERS.test(text) && !NO_FRESHERS.test(text);
  const months = MONTHS.exec(text);
  const part: RolePart = {};
  if (months && !/\b(?:years?|yrs?)\b/i.test(text)) {
    const years = (n: string) => Math.round((Number(n) / 12) * 10) / 10;
    part.experienceMin = years(months[1]);
    if (months[2]) part.experienceMax = years(months[2]);
  } else if (/\d/.test(text)) {
    const stated = BARE_YEARS.test(text) ? `${text} years` : text;
    const most = AT_MOST.exec(stated);
    const some = SOME_YEARS.exec(stated)?.[0];
    const years =
      parseExperienceText(stated) ?? (some ? parseExperienceText(`${some} of experience`) : null);
    if (most) part.experienceMax = Number(most[1]);
    else if (years) {
      part.experienceMin = years.min;
      part.experienceMax = years.max;
    }
  }
  if (freshers || part.experienceMin === 0) part.freshers = true;
  return {
    part,
    whole:
      Object.keys(part).length > 0 && !NO_FRESHERS.test(text) && onlyHas(text, EXPERIENCE_WORDS),
  };
}

/** Each level, lowest first: a role that takes several needs only the lowest */
const LEVELS: Array<[EducationLevel, RegExp]> = [
  ['TENTH', /\b(?:10th|ssc|sslc|matric(?:ulation|ulate)?|class\s*(?:10|x))\b(?!\s*\+)/i],
  ['TWELFTH', /\b(?:12th|hsc|intermediate|puc|class\s*(?:12|xii))\b|\b10\s*\+\s*2\b/i],
  ['DIPLOMA', /\b(?:diploma|iti|polytechnic)\b/i],
  [
    'BACHELORS',
    /(?<!post[\s-]{0,2})\b(?:under[\s-]?)?graduat(?:es?|ion)\b|\bbachelor|\bdegree\b|\bug\b|\bb\.?\s?(?:com|sc|tech|ca|ba|ed|pharm)\b|\bb\.\s?(?:a|e)\b|\b(?:bba|bca|llb|mbbs)\b/i,
  ],
  [
    'MASTERS',
    /\bpost[\s-]{0,2}graduat|\bmaster'?s?\s+degree\b|\bm\.?\s?(?:com|sc|tech|ed)\b|\b(?:mba|mca|pgdm|pg)\b/i,
  ],
  ['PHD', /\bph\.?\s?d\b|\bdoctorate\b/i],
];
const EDUCATION_WORDS =
  /\b(?:\d{1,2}(?:th)?|ssc|sslc|hsc|matric\w*|intermediate|puc|class|xii?|diploma|iti|polytechnic|post|under|graduat\w*|bachelor'?s?|master'?s?|degree|ug|pg|pass(?:ed|out)?|completed|holders?|minimum|min|above|and\s+above|stream|equivalent|b\.?\s?(?:com|sc|tech|ca|ba|ed|pharm|a|e)|m\.?\s?(?:com|sc|tech|ed|a)|bba|bca|llb|mbbs|mba|mca|pgdm|ph\.?\s?d|doctorate|btech|be|ca|cs|icwa|llm)\b\.?|10\s*\+\s*2/gi;

/** Whether a piece looks like education, when nothing says so. */
export const looksLikeEducation = (text: string): boolean =>
  LEVELS.some(([, pattern]) => pattern.test(text));

export function readEducation(raw: string): Reading {
  const text = raw.replace(/\s+/g, ' ').trim();
  const part: RolePart = {};
  const level = LEVELS.find(([, pattern]) => pattern.test(text))?.[0];
  if (level) part.education = level;
  const degrees = degreesIn(text);
  if (/\bany\s+(?:graduate|graduation|degree)\b/i.test(text)) {
    degrees.push(SpecificDegree.ANY_GRADUATE);
  }
  if (degrees.length > 0) part.degrees = [...new Set(degrees)];
  const subjects = branchesIn(text);
  if (subjects.length > 0) part.subjects = subjects;
  const { batches } = readRequirements({ title: '', description: text });
  if (batches.length > 0) part.batches = batches;
  return {
    part,
    whole: Object.keys(part).length > 0 && onlyHas(text, EDUCATION_WORDS),
  };
}

const AGE_WORDS =
  /\d+|\b(?:years?|yrs?|age|group|limit|between|below|under|up\s*to|upto|above|over|max(?:imum)?|min(?:imum)?|old|plus|only)\b\.?/gi;

export function readAge(raw: string): Reading {
  const numbers = (raw.match(/\d{2}/g) ?? []).map(Number).filter((n) => n >= 14 && n <= 80);
  const part: RolePart = {};
  if (numbers.length >= 2) {
    part.ageMin = Math.min(numbers[0], numbers[1]);
    part.ageMax = Math.max(numbers[0], numbers[1]);
  } else if (numbers.length === 1) {
    if (/\b(?:above|over|min|minimum|at\s+least|more\s+than)\b|\+/i.test(raw)) {
      part.ageMin = numbers[0];
    } else part.ageMax = numbers[0];
  }
  return { part, whole: numbers.length > 0 && onlyHas(raw, AGE_WORDS) };
}

const WOMEN = /\b(?:females?|women|woman|ladies|lady|girls?)\b/i;
const MEN = /\b(?:males?|men|man|gents?|boys?)\b/i;
const GENDER_WORDS =
  /\b(?:females?|women|woman|ladies|lady|girls?|males?|men|man|gents?|boys?|both|only|gender|candidates?)\b/gi;

export function readGender(raw: string): Reading {
  const women = WOMEN.test(raw);
  const men = MEN.test(raw);
  const whole = (women || men || /\b(?:any|both)\b/i.test(raw)) && onlyHas(raw, GENDER_WORDS);
  if (women === men) return { part: {}, whole };
  return { part: { gender: women ? GenderPreference.FEMALE : GenderPreference.MALE }, whole };
}

// ── Places, and how the work is done ──────────────────────────────────

const REMOTE = /\b(?:remote|work\s+from\s+home|wfh|work\s+at\s+home|online\s+work)\b/i;
const HYBRID = /\bhybrid\b/i;
const ON_SITE =
  /\b(?:on[\s-]?site|work\s+from\s+office|wfo|in[\s-]?office|office\s+(?:job|work)|field\s+(?:job|work))\b/i;

export function readWorkMode(raw: string): Reading {
  const mode = HYBRID.test(raw)
    ? WorkMode.HYBRID
    : REMOTE.test(raw)
      ? WorkMode.REMOTE
      : ON_SITE.test(raw)
        ? WorkMode.ON_SITE
        : null;
  if (!mode) return { part: {}, whole: false };
  // "Field work" says more than On Site does
  const whole = onlyHas(
    raw,
    REMOTE,
    HYBRID,
    /\b(?:on[\s-]?site|work\s+from\s+office|wfo|job|mode)\b/gi
  );
  return { part: { workMode: mode }, whole };
}

/** The city or state a piece names; null when it's an area, or nowhere we know. */
const placeIn = (text: string) => {
  const place = resolveIndiaPlace(text);
  return place && (place.city || place.state) ? place : null;
};

/** Whether a short piece names a place and nothing else. */
export const looksLikePlace = (text: string): boolean =>
  text.length <= 50 && !/\d/.test(text) && placeIn(text) !== null;

/**
 * The places a piece lists. An area stays with its city ("Vijay Nagar,
 * Indore"), and a state with the city before it.
 */
export function readPlaceList(raw: string): Reading {
  const text = raw
    .replace(/[()[\]]/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  const part: RolePart = {};
  if (REMOTE.test(text)) part.workMode = WorkMode.REMOTE;
  const places: string[] = [];
  let areas: string[] = [];
  const pieces = text
    .replace(REMOTE, ',')
    .split(/[,/;|•]|\s(?:&|and|or)\s|\s[-–—]\s/i)
    .map((piece) => piece.replace(/^[\s.\-–—]+|[\s.\-–—]+$/g, ''))
    .filter((piece) => /[\p{L}\p{M}]{2,}/u.test(piece));
  for (const piece of pieces) {
    const place = placeIn(piece);
    if (place?.city) {
      places.push([...areas, piece].join(', '));
      areas = [];
    } else if (place && places.length > 0 && areas.length === 0) {
      places[places.length - 1] += `, ${piece}`;
    } else if (place) {
      places.push([...areas, piece].join(', '));
      areas = [];
    } else areas.push(piece);
  }
  // Areas with no city after them belong to the one before ("Indore - Vijay Nagar")
  if (areas.length > 0) {
    if (places.length === 1) places[0] = `${areas.join(', ')}, ${places[0]}`;
    else places.push(areas.join(', '));
  }
  if (places.length > 0) part.places = [...new Set(places)];
  return { part, whole: Object.keys(part).length > 0 };
}

const JOB_TYPES: Array<[JobType, RegExp]> = [
  ['INTERNSHIP', /\binternships?\b/i],
  ['PART_TIME', /\bpart[\s-]?time\b/i],
  ['FREELANCE', /\bfreelanc\w*\b/i],
  ['CONTRACT', /\bcontract(?:ual)?\b|\btemporary\b/i],
  ['FULL_TIME', /\bfull[\s-]?time\b|\bpermanent\b/i],
];

export function readJobType(raw: string): Reading {
  const found = JOB_TYPES.filter(([, pattern]) => pattern.test(raw));
  if (found.length === 0) return { part: {}, whole: false };
  return {
    part: { jobType: found[found.length - 1][0] },
    // "Full time or part time" is more than one field can say
    whole:
      found.length === 1 &&
      onlyHas(raw, ...JOB_TYPES.map(([, p]) => new RegExp(p.source, 'gi')), /\bjobs?\b/gi),
  };
}

const SHIFTS: Array<[ShiftType, RegExp]> = [
  ['ROTATIONAL', /\brotat\w*\b/i],
  ['FLEXIBLE', /\bflexible\b/i],
  ['NIGHT', /\bnight\b/i],
  ['DAY', /\b(?:day|general|morning)\s+shifts?\b|\bday\b/i],
];

export function readShift(raw: string): Reading {
  const found = SHIFTS.filter(([, pattern]) => pattern.test(raw));
  if (found.length === 0) return { part: {}, whole: false };
  const several = found.length > 1 && found[0][0] !== 'ROTATIONAL';
  return {
    part: several ? {} : { shift: found[0][0] },
    // The hours themselves have no field, so a line with them is kept
    whole:
      !several && onlyHas(raw, /\b(?:rotat\w*|flexible|night|day|general|shifts?|timings?)\b/gi),
  };
}

const LICENCES: Array<[DrivingLicenseType, RegExp]> = [
  ['HEAVY_VEHICLE', /\bheavy\b|\bhmv\b/i],
  ['BOTH', /\b(?:2|two)\s*(?:and|&|\/)\s*(?:4|four)\s*wheelers?\b|\bboth\b/i],
  ['FOUR_WHEELER', /\b(?:4|four)[\s-]*wheelers?\b|\bcar\b|\blmv\b/i],
  ['TWO_WHEELER', /\b(?:2|two)[\s-]*wheelers?\b|\bbike\b/i],
];

export function readLicence(raw: string): Reading {
  const found = LICENCES.find(([, pattern]) => pattern.test(raw));
  // A bike or car of their own is more than the licence says, so the line stays
  return { part: found ? { licence: found[0] } : {}, whole: false };
}

// ── Openings, dates and times ─────────────────────────────────────────

const OPENINGS_WORD =
  '(?:nos?\\.?|numbers?|openings?|vacanc(?:y|ies)|positions?|posts?|seats?|candidates?|persons?|people|members?|requirements?)';
const OPENINGS = new RegExp(`\\b(\\d{1,5})\\s*\\+?\\s*${OPENINGS_WORD}(?![a-z])`, 'i');

/** Just a number ("5", "10+"), or the first one after a label ("approx. 10 (5 men)") */
const COUNTS = {
  bare: /^[^\p{L}\p{N}]*(\d{1,5})[^\p{L}\p{N}]*$/u,
  label: /^\D{0,15}(\d{1,5})(?!\d|(?:st|nd|rd|th)\b)/i,
};

/** How many a piece says are needed ("5 nos", "10+ openings"), or a number where one is. */
export function readOpenings(raw: string, where?: keyof typeof COUNTS): number | null {
  const text = raw.replace(/(\d),(?=\d{3}\b)/g, '$1').trim();
  const stated = OPENINGS.exec(text) ?? (where ? COUNTS[where].exec(text) : null);
  const n = stated ? Number(stated[1]) : 0;
  return n >= 1 && n <= 100_000 ? n : null;
}

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

export interface WalkInReading {
  from: string | null;
  to: string | null;
  timeFrom: string;
  timeTo: string;
  venue: string;
}

/** "10:30 AM" as "10:30"; '' when it isn't a time. */
function clockOf(text: string, half: string): string {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([AP]M)?$/i.exec(text.trim());
  if (!m) return '';
  const pm = (m[3] ?? half).toUpperCase() === 'PM';
  const hours = (Number(m[1]) % 12) + (pm ? 12 : 0);
  return `${String(hours).padStart(2, '0')}:${m[2] ?? '00'}`;
}

/** A walk-in's dates and times ("3 to 5 Dec, 10 am - 4 pm"), from lines that are about one. */
export function readWalkIn(lines: string[], now: Date): WalkInReading | null {
  const { walkIn } = readRequirements({
    title: '',
    description: lines.join('\n'),
    postedAt: now,
    now,
  });
  if (!walkIn) return null;
  const [start = '', end = ''] = (walkIn.time ?? '').split(' to ');
  let timeTo = clockOf(end, 'PM');
  // "10 to 4 PM" starts in the morning, and "1 to 4 PM" doesn't
  const half = /[AP]M/i.exec(start)?.[0] ?? '';
  let timeFrom = half
    ? clockOf(start, half)
    : ([clockOf(start, 'PM'), clockOf(start, 'AM')].find((t) => t && t < timeTo) ?? '');
  if (!timeFrom || !timeTo) {
    timeFrom = '';
    timeTo = '';
  }
  return {
    from: walkIn.startDate ? isoDay(walkIn.startDate) : null,
    to: walkIn.endDate ? isoDay(walkIn.endDate) : null,
    timeFrom,
    timeTo,
    venue: walkIn.venue ?? '',
  };
}

/** The first day a piece names. */
export const dayIn = (text: string, now: Date): string | null =>
  readWalkIn([`Walk-in interview date: ${text}`], now)?.from ?? null;
