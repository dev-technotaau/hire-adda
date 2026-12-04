/**
 * What the match engine knows about a candidate and a job (19 Nov 2026):
 * each read once into plain values the scorer compares, from a database row
 * or a search document alike. Nothing here reads the database.
 */
import type { Prisma } from '@prisma/client';
import { hubCoordinates, jobPlacesOf, resolveIndiaPlace } from '../ingest/geo/india-places';
import { placeModel } from '../services/places/model';
import { compactKey } from '../services/places/normalize';
import { FAMILY_AREA, familiesOf, fold, functionalAreaCode, skillKey } from './vocabulary';
import {
  benefitKeysOf,
  cleanPreferredBenefits,
  jobCompanyBenefitItems,
  jobOwnBenefitItems,
} from '../services/benefits-catalog';

export interface Place {
  city: string | null;
  state: string | null;
  lat: number | null;
  lon: number | null;
  /** As written, for reasons ("Pune") */
  label: string;
  /**
   * Its district (services/places, 3 Dec 2026): two towns of one district
   * are close enough to commute between ("Chakan" and "Pune")
   */
  district?: string | null;
}

/** A town's district in the place search's model (services/places), or null */
function districtOfTown(city: string | null, state: string | null): string | null {
  if (!city || !state) return null;
  try {
    const m = placeModel();
    return m.cityIn.get(`${state}|${compactKey(city)}`)?.district ?? null;
  } catch {
    return null;
  }
}

export interface SkillHeld {
  key: string;
  name: string;
  /** How well they know it, 0–1 (their proficiency; 0.9 when unstated) */
  strength: number;
}

export interface SkillAsked {
  key: string;
  name: string;
}

export interface CandidateFeatures {
  userId: string;
  profileId: string;
  /** The roles they want or do, each with how much it says about what they want */
  roles: Array<{ text: string; weight: number; desired: boolean }>;
  skills: SkillHeld[];
  /** Years of experience; 0 for a fresher */
  years: number;
  level: string | null;
  currentPlace: Place | null;
  preferredPlaces: Place[];
  /** "Anywhere" among their preferred places */
  anywhere: boolean;
  willingToRelocate: boolean;
  /** Expected pay a year, in rupees */
  expectedAnnual: number | null;
  jobTypes: string[];
  workModes: string[];
  shift: string | null;
  /** Functional area codes: their own, their department's and their roles' */
  areas: string[];
  industries: string[];
  educationRank: number | null;
  degree: string | null;
  notice: string | null;
  languages: string[];
  drivingLicense: string | null;
  blockedCompanies: string[];
  /**
   * The benefits that matter to them (28 Nov 2026, D12): catalogue keys. A
   * Premium list leans toward jobs offering them (priorities.ts); never the score.
   */
  preferredBenefits?: string[];
}

export interface JobFeatures {
  id: string;
  title: string;
  /**
   * The job's Role (28 Nov 2026, D9): another name the employer gave it, read
   * as the title is ("Backend Developer" for "Senior Engineer - Payments")
   */
  titleAliases?: string[];
  /** Role category and department, read as more title */
  titleExtras: string[];
  /**
   * What the job offers (benefits catalogue keys): its own items and its
   * company's where it shows them (services/benefits-catalog.ts)
   */
  benefitKeys?: string[];
  skills: SkillAsked[];
  niceSkills: SkillAsked[];
  places: Place[];
  /** Worked from anywhere */
  remote: boolean;
  workMode: string | null;
  /** "Pan India", "Multiple locations": no one place */
  anyPlace: boolean;
  expMin: number | null;
  expMax: number | null;
  level: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  /** The employer shows its pay (reasons never name hidden pay) */
  salaryShown: boolean;
  type: string | null;
  area: string | null;
  industry: string | null;
  educationRank: number | null;
  degrees: string[];
  shift: string | null;
  noticePrefs: string[];
  languages: string[];
  drivingLicense: string | null;
  postedAt: Date | null;
  origin: 'NATIVE' | 'EXTERNAL';
  rankWeight: number;
  companyId: string | null;
  companyName: string | null;
  /**
   * The plan the job was posted on, for "matched first" (20 Nov 2026): 2 a
   * Premium job (Top Search Visibility), 1 a Standard one (Top Listing
   * Boost), 0 otherwise. Orders equal fits only, never the score.
   */
  paidTier: 0 | 1 | 2;
}

// ── Scales ─────────────────────────────────────────────────────────────

export const EDUCATION_RANK: Readonly<Record<string, number>> = {
  TENTH: 1,
  TWELFTH: 2,
  DIPLOMA: 3,
  BACHELORS: 4,
  MASTERS: 5,
  PHD: 6,
  POST_DOCTORAL: 7,
};

/** The years each experience level usually means. */
export const LEVEL_YEARS: Readonly<Record<string, [number, number]>> = {
  FRESHER: [0, 1],
  ENTRY: [0, 2],
  MID: [2, 6],
  SENIOR: [5, 12],
  LEAD: [8, 25],
  EXECUTIVE: [12, 40],
};

const PROFICIENCY_STRENGTH: Readonly<Record<string, number>> = {
  EXPERT: 1,
  ADVANCED: 0.95,
  INTERMEDIATE: 0.85,
  BEGINNER: 0.6,
};

/** Notice periods as days, for the job's preference. */
export const NOTICE_DAYS: Readonly<Record<string, number>> = {
  IMMEDIATE: 0,
  FIFTEEN_DAYS: 15,
  THIRTY_DAYS: 30,
  SIXTY_DAYS: 60,
  NINETY_DAYS: 90,
  MORE_THAN_NINETY_DAYS: 120,
};

/** The longest notice each of a job's preferences accepts (days). */
export const NOTICE_PREF_DAYS: Readonly<Record<string, number>> = {
  IMMEDIATE: 0,
  FIFTEEN_DAYS: 15,
  ONE_MONTH: 30,
  TWO_MONTHS: 60,
  THREE_MONTHS: 90,
  NEGOTIABLE: 365,
};

const ANYWHERE =
  /\b(any ?where|any location|pan india|all india|across india|all over india|anywhere in india|open to (?:any|all)|multiple locations?|various locations?|multiple cities)\b/;
const REMOTE = /\b(remote|wfh|work from home|home based|virtual)\b/;

// ── Small readers ──────────────────────────────────────────────────────

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value as string);
  return Number.isFinite(n) ? n : null;
}

/**
 * Pay a year in rupees. Monthly and hourly pay are scaled up; an "annual"
 * figure small enough to be lakhs (6.5) or a month's pay (25,000) is read so.
 */
export function annualPay(value: unknown, salaryType?: string | null): number | null {
  const n = num(value);
  if (n === null || n <= 0) return null;
  if (salaryType === 'MONTHLY') return n * 12;
  if (salaryType === 'HOURLY') return n * 8 * 22 * 12;
  if (n < 200) return n * 100_000;
  if (n < 30_000) return n * 12;
  return n;
}

function texts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function records(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object');
}

function placeOf(
  text: string | null | undefined,
  lat?: number | null,
  lon?: number | null
): Place | null {
  const label = (text ?? '').trim();
  if (!label) return null;
  const resolved = resolveIndiaPlace(label);
  if (!resolved || (!resolved.city && !resolved.state)) {
    return lat != null && lon != null ? { city: null, state: null, lat, lon, label } : null;
  }
  // A neighbourhood ("Andheri") sits at its city's centre
  const hub = resolved.city
    ? (hubCoordinates(resolved.city) ?? hubCoordinates(resolved.within ?? null))
    : null;
  return {
    city: resolved.city,
    state: resolved.state,
    lat: lat ?? resolved.latitude ?? hub?.[0] ?? null,
    lon: lon ?? resolved.longitude ?? hub?.[1] ?? null,
    label: resolved.city ?? resolved.state ?? label,
    district: districtOfTown(resolved.within ?? resolved.city, resolved.state),
  };
}

function dedupeSkills<T extends { key: string }>(items: T[], better: (a: T, b: T) => boolean): T[] {
  const out = new Map<string, T>();
  for (const item of items) {
    if (!item.key) continue;
    const had = out.get(item.key);
    if (!had || better(item, had)) out.set(item.key, item);
  }
  return [...out.values()];
}

// ── Candidates ─────────────────────────────────────────────────────────

/** The profile fields the engine reads. */
export const CANDIDATE_MATCH_SELECT = {
  id: true,
  userId: true,
  headline: true,
  currentRole: true,
  currentDepartment: true,
  currentIndustry: true,
  functionalArea: true,
  preferredRoleCategories: true,
  experience: true,
  skills: true,
  skillsWithProficiency: true,
  itSkills: true,
  experienceYears: true,
  totalExperienceMonths: true,
  experienceLevel: true,
  workStatus: true,
  currentLocation: true,
  city: true,
  state: true,
  latitude: true,
  longitude: true,
  preferredLocations: true,
  willingToRelocate: true,
  expectedSalaryMin: true,
  expectedSalaryMax: true,
  salaryCurrency: true,
  preferredJobType: true,
  preferredWorkMode: true,
  preferredShift: true,
  preferredIndustries: true,
  highestEducationLevel: true,
  highestDegree: true,
  noticePeriod: true,
  languages: true,
  languageProficiency: true,
  hasDrivingLicense: true,
  drivingLicenseType: true,
  blockedCompanies: true,
  // What matters most to them (priorities.ts): orders a Premium list, never scores
  matchPriorities: true,
  // The benefits that matter to them (D12): a Premium list leans toward them too
  preferredBenefits: true,
  updatedAt: true,
} satisfies Prisma.CandidateProfileSelect;

export type CandidateMatchRow = Prisma.CandidateProfileGetPayload<{
  select: typeof CANDIDATE_MATCH_SELECT;
}>;

/** Years from a work history: each entry's start to its end (or now). */
function historyYears(history: Array<Record<string, unknown>>): number {
  let months = 0;
  for (const h of history) {
    const start = h.startDate ? new Date(String(h.startDate)) : null;
    if (!start || Number.isNaN(start.getTime())) continue;
    const endRaw = h.isCurrent || !h.endDate ? new Date() : new Date(String(h.endDate));
    const end = Number.isNaN(endRaw.getTime()) ? new Date() : endRaw;
    months += Math.max(
      0,
      (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth()
    );
  }
  return Math.round((months / 12) * 10) / 10;
}

export function candidateFeatures(row: CandidateMatchRow): CandidateFeatures {
  const history = records(row.experience);
  const roles: CandidateFeatures['roles'] = [];
  const addRole = (text: unknown, weight: number, desired: boolean) => {
    if (typeof text !== 'string' || !text.trim()) return;
    const t = text.trim();
    if (roles.some((r) => r.text.toLowerCase() === t.toLowerCase())) return;
    roles.push({ text: t, weight, desired });
  };
  for (const r of row.preferredRoleCategories ?? []) addRole(r, 1, true);
  addRole(row.currentRole, 0.95, false);
  addRole(row.headline, 0.85, false);
  for (const h of history.slice(0, 3)) addRole(h.role ?? h.title ?? h.designation, 0.75, false);

  const proficiency = new Map<string, number>();
  for (const s of records(row.skillsWithProficiency)) {
    const k = skillKey(String(s.skill ?? ''));
    if (k) proficiency.set(k, PROFICIENCY_STRENGTH[String(s.proficiency ?? '')] ?? 0.9);
  }
  const held: SkillHeld[] = [];
  const hold = (name: string, strength?: number) => {
    const key = skillKey(name);
    if (key) {
      held.push({ key, name: name.trim(), strength: strength ?? proficiency.get(key) ?? 0.9 });
    }
  };
  // Entries saved before lists were split ("Communication, Teamwork, …" as one)
  // read as their parts; never split on & or / ("R&D", "CI/CD")
  for (const s of row.skills ?? []) for (const part of s.split(/[,;|\n]/)) hold(part);
  for (const s of records(row.skillsWithProficiency)) hold(String(s.skill ?? ''));
  for (const s of records(row.itSkills)) hold(String(s.technology ?? s.name ?? ''));
  const skills = dedupeSkills(held, (a, b) => a.strength > b.strength);

  let years = row.experienceYears > 0 ? row.experienceYears : 0;
  if (!years && row.totalExperienceMonths) years = row.totalExperienceMonths / 12;
  if (!years && history.length) years = historyYears(history);

  const currentText =
    row.currentLocation?.trim() || [row.city, row.state].filter(Boolean).join(', ') || null;
  const currentPlace = placeOf(currentText, row.latitude, row.longitude);
  let anywhere = false;
  const preferredPlaces: Place[] = [];
  for (const text of row.preferredLocations ?? []) {
    if (ANYWHERE.test(fold(text))) {
      anywhere = true;
      continue;
    }
    const place = placeOf(text);
    if (place && !preferredPlaces.some((p) => p.label === place.label)) preferredPlaces.push(place);
  }

  const areas = new Set<string>();
  for (const a of [
    functionalAreaCode(row.functionalArea),
    functionalAreaCode(row.currentDepartment),
  ]) {
    if (a) areas.add(a);
  }
  for (const role of roles.filter((r) => r.weight >= 0.95)) {
    for (const family of familiesOf(role.text)) {
      const area = FAMILY_AREA[family];
      if (area && area !== 'OTHER') areas.add(area);
    }
  }

  const expected =
    (row.salaryCurrency ?? 'INR').toUpperCase() === 'INR'
      ? (annualPay(row.expectedSalaryMin) ?? annualPay(row.expectedSalaryMax))
      : null;

  const languages = new Set<string>();
  for (const l of row.languages ?? []) if (fold(l)) languages.add(fold(l));
  for (const l of records(row.languageProficiency)) {
    const name = fold(String(l.language ?? ''));
    if (name) languages.add(name);
  }

  return {
    userId: row.userId,
    profileId: row.id,
    roles,
    skills,
    years: Math.max(0, Math.round(years * 10) / 10),
    level: row.experienceLevel ?? null,
    currentPlace,
    preferredPlaces,
    anywhere,
    willingToRelocate: row.willingToRelocate === true,
    expectedAnnual: expected,
    jobTypes: [...(row.preferredJobType ?? [])],
    workModes: [...(row.preferredWorkMode ?? [])],
    shift: row.preferredShift ?? null,
    areas: [...areas],
    industries: [row.currentIndustry, ...(row.preferredIndustries ?? [])]
      .map((i) => fold(i))
      .filter(Boolean),
    educationRank: row.highestEducationLevel
      ? (EDUCATION_RANK[row.highestEducationLevel] ?? null)
      : null,
    degree: row.highestDegree ?? null,
    notice: row.noticePeriod ?? null,
    languages: [...languages],
    drivingLicense:
      row.hasDrivingLicense && row.drivingLicenseType && row.drivingLicenseType !== 'NONE'
        ? row.drivingLicenseType
        : null,
    blockedCompanies: [...(row.blockedCompanies ?? [])],
    preferredBenefits: cleanPreferredBenefits(row.preferredBenefits),
  };
}

// ── Jobs ───────────────────────────────────────────────────────────────

/** The job fields the engine reads, from the database. */
export const JOB_MATCH_SELECT = {
  id: true,
  title: true,
  role: true,
  roleCategory: true,
  department: true,
  skillsRequired: true,
  niceToHaveSkills: true,
  location: true,
  additionalLocations: true,
  latitude: true,
  longitude: true,
  isRemote: true,
  workMode: true,
  experienceMin: true,
  experienceMax: true,
  experienceKnown: true,
  experienceLevel: true,
  salaryMin: true,
  salaryMax: true,
  salaryType: true,
  salaryDisclosed: true,
  currency: true,
  type: true,
  jobTypeKnown: true,
  functionalArea: true,
  industry: true,
  educationRequired: true,
  specificDegrees: true,
  shiftType: true,
  noticePeriodPreference: true,
  languagesRequired: true,
  drivingLicenseRequired: true,
  sourcePostedAt: true,
  publishedAt: true,
  createdAt: true,
  origin: true,
  isConfidential: true,
  companyId: true,
  // The plan it was posted on (paidTier): "matched first" among equal fits
  isFeatured: true,
  isPremium: true,
  // What it offers (benefitKeys): its own items, and its company's where it shows them
  benefitItems: true,
  jobPerks: true,
  accommodationProvided: true,
  relocationAssistance: true,
  clientCompanyName: true,
  company: {
    select: { companyName: true, benefitItems: true, benefits: true, structuredPerks: true },
  },
} satisfies Prisma.JobPostSelect;

export type JobMatchRow = Prisma.JobPostGetPayload<{ select: typeof JOB_MATCH_SELECT }>;

/** The search document fields the engine reads (its `_source`). */
export const JOB_DOC_FIELDS = [
  'id',
  'title',
  'role',
  'roleCategory',
  'department',
  'skills',
  'niceToHaveSkills',
  'location',
  'additionalLocations',
  'placeCities',
  'placeStates',
  'location_geo',
  'isRemote',
  'workMode',
  'experienceMin',
  'experienceMax',
  'experienceKnown',
  'experienceLevel',
  'salaryMin',
  'salaryMax',
  'salaryType',
  'salaryDisclosed',
  'currency',
  'type',
  'jobTypeKnown',
  'functionalArea',
  'industry',
  'educationRequired',
  'specificDegrees',
  'shiftType',
  'noticePeriodPreference',
  'languagesRequired',
  'drivingLicenseRequired',
  'postedAt',
  'publishedAt',
  'createdAt',
  'origin',
  'rankWeight',
  'companyId',
  'companyName',
  'isConfidential',
  'isFeatured',
  'isPremium',
  'benefitKeys',
];

interface JobFields {
  id: string;
  title: string;
  role?: string | null;
  /** Benefits catalogue keys, as the index or the row gives them */
  benefitKeys?: unknown;
  roleCategory?: string | null;
  department?: string | null;
  skills: unknown;
  niceToHaveSkills?: unknown;
  location?: string | null;
  additionalLocations?: unknown;
  /** Places as the index files them, when read from it */
  placeCities?: unknown;
  placeStates?: unknown;
  points?: Array<{ lat: number; lon: number }>;
  isRemote?: boolean | null;
  workMode?: string | null;
  experienceMin?: unknown;
  experienceMax?: unknown;
  experienceKnown?: boolean | null;
  experienceLevel?: string | null;
  salaryMin?: unknown;
  salaryMax?: unknown;
  salaryType?: string | null;
  salaryDisclosed?: boolean | null;
  currency?: string | null;
  type?: string | null;
  jobTypeKnown?: boolean | null;
  functionalArea?: string | null;
  industry?: string | null;
  educationRequired?: string | null;
  specificDegrees?: unknown;
  shiftType?: string | null;
  noticePeriodPreference?: unknown;
  languagesRequired?: unknown;
  drivingLicenseRequired?: string | null;
  postedAt?: unknown;
  origin?: string | null;
  rankWeight?: unknown;
  companyId?: string | null;
  companyName?: string | null;
  isConfidential?: boolean | null;
  isFeatured?: boolean | null;
  isPremium?: boolean | null;
}

function dateOf(value: unknown): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

function geoPoints(value: unknown): Array<{ lat: number; lon: number }> {
  const list =
    Array.isArray(value) && !(value.length === 2 && typeof value[0] === 'number') ? value : [value];
  const out: Array<{ lat: number; lon: number }> = [];
  for (const p of list) {
    if (!p) continue;
    if (Array.isArray(p) && p.length === 2) out.push({ lon: Number(p[0]), lat: Number(p[1]) });
    else if (typeof p === 'object' && 'lat' in p && 'lon' in p) {
      out.push({
        lat: Number((p as { lat: unknown }).lat),
        lon: Number((p as { lon: unknown }).lon),
      });
    }
  }
  return out.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}

function asked(names: string[], cap: number): SkillAsked[] {
  return dedupeSkills(
    names.map((name) => ({ key: skillKey(name), name: name.trim() })),
    () => false
  ).slice(0, cap);
}

function buildJob(f: JobFields): JobFeatures {
  const locationText = f.location ?? '';
  const others = texts(f.additionalLocations);
  const folded = fold([locationText, ...others].join(' '));

  const places: Place[] = [];
  const indexedCities = texts(f.placeCities);
  const points = f.points ?? [];
  if (indexedCities.length) {
    indexedCities.forEach((city, i) => {
      const hub = hubCoordinates(city);
      const state = resolveIndiaPlace(city)?.state ?? null;
      const point = i === 0 && points[0] ? points[0] : null;
      places.push({
        city,
        state,
        lat: point?.lat ?? hub?.[0] ?? null,
        lon: point?.lon ?? hub?.[1] ?? null,
        label: city,
        district: districtOfTown(city, state),
      });
    });
  } else {
    for (const p of jobPlacesOf(locationText, others)) {
      // A neighbourhood ("Andheri") sits at its city's centre
      const hub = p.city ? (hubCoordinates(p.city) ?? hubCoordinates(p.within ?? null)) : null;
      const point = places.length === 0 && points[0] ? points[0] : null;
      places.push({
        city: p.city,
        state: p.state,
        lat: point?.lat ?? hub?.[0] ?? null,
        lon: point?.lon ?? hub?.[1] ?? null,
        label: p.city ?? p.state ?? locationText,
        district: districtOfTown(p.within ?? p.city, p.state),
      });
    }
  }
  if (!places.length) {
    for (const state of texts(f.placeStates)) {
      places.push({ city: null, state, lat: null, lon: null, label: state });
    }
  }

  const remote = f.workMode === 'REMOTE' || f.isRemote === true || REMOTE.test(folded);
  const expKnown = f.experienceKnown !== false;
  const levelBand = f.experienceLevel ? LEVEL_YEARS[f.experienceLevel] : undefined;
  let expMin = expKnown ? num(f.experienceMin) : null;
  let expMax = expKnown ? num(f.experienceMax) : null;
  if (expMin === null && expMax === null && levelBand) [expMin, expMax] = levelBand;

  const currencyInr = (f.currency ?? 'INR').toUpperCase() === 'INR';
  let salaryMin = currencyInr ? annualPay(f.salaryMin, f.salaryType) : null;
  let salaryMax = currencyInr ? annualPay(f.salaryMax, f.salaryType) : null;
  if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
    [salaryMin, salaryMax] = [salaryMax, salaryMin];
  }

  const languages = new Set<string>();
  for (const l of records(f.languagesRequired)) {
    const name = fold(String(l.language ?? ''));
    if (name) languages.add(name);
  }

  const rankWeight = num(f.rankWeight);
  return {
    id: f.id,
    title: f.title ?? '',
    titleAliases: f.role?.trim() ? [f.role.trim()] : [],
    titleExtras: [f.roleCategory, f.department].filter((t): t is string => !!t && !!t.trim()),
    benefitKeys: texts(f.benefitKeys),
    skills: asked(texts(f.skills), 15),
    niceSkills: asked(texts(f.niceToHaveSkills), 10),
    places,
    remote,
    workMode: f.workMode ?? (f.isRemote ? 'REMOTE' : null),
    anyPlace: !places.length && (ANYWHERE.test(folded) || /^india$/.test(folded)),
    expMin,
    expMax,
    level: f.experienceLevel ?? null,
    salaryMin,
    salaryMax,
    salaryShown: f.salaryDisclosed !== false,
    type: f.jobTypeKnown === false ? null : (f.type ?? null),
    area: functionalAreaCode(f.functionalArea),
    industry: f.industry ? fold(f.industry) : null,
    educationRank: f.educationRequired ? (EDUCATION_RANK[f.educationRequired] ?? null) : null,
    degrees: texts(f.specificDegrees),
    shift: f.shiftType ?? null,
    noticePrefs: texts(f.noticePeriodPreference),
    languages: [...languages],
    drivingLicense:
      f.drivingLicenseRequired && f.drivingLicenseRequired !== 'NONE'
        ? f.drivingLicenseRequired
        : null,
    postedAt: dateOf(f.postedAt),
    origin: f.origin === 'EXTERNAL' ? 'EXTERNAL' : 'NATIVE',
    rankWeight: rankWeight ?? (f.origin === 'EXTERNAL' ? 0.6 : 1),
    companyId: f.isConfidential ? null : (f.companyId ?? null),
    companyName: f.isConfidential ? null : (f.companyName ?? null),
    paidTier: f.isPremium === true ? 2 : f.isFeatured === true ? 1 : 0,
  };
}

/**
 * A job still being written (the post and edit forms' job coach, 20 Nov
 * 2026): the form's matching fields, as the database would keep them.
 */
export interface JobDraftFields {
  title: string;
  role?: string | null;
  roleCategory?: string | null;
  department?: string | null;
  skillsRequired?: string[];
  niceToHaveSkills?: string[];
  location?: string | null;
  additionalLocations?: string[];
  workMode?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  experienceLevel?: string | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryType?: string | null;
  salaryDisclosed?: boolean | null;
  currency?: string | null;
  type?: string | null;
  functionalArea?: string | null;
  industry?: string | null;
  educationRequired?: string | null;
  specificDegrees?: string[];
  shiftType?: string | null;
  noticePeriodPreference?: string[];
  languagesRequired?: Array<{ language: string }>;
  drivingLicenseRequired?: string | null;
}

/** A job being written, read as the engine reads a saved one. */
export function jobFeaturesFromDraft(draft: JobDraftFields, id = 'draft'): JobFeatures {
  return buildJob({
    ...draft,
    id,
    title: draft.title ?? '',
    skills: draft.skillsRequired ?? [],
    isRemote: draft.workMode === 'REMOTE',
    origin: 'NATIVE',
    postedAt: new Date(),
  });
}

export function jobFeaturesFromRow(row: JobMatchRow): JobFeatures {
  return buildJob({
    ...row,
    // Its own items and its company's where it shows them, as the index has them
    benefitKeys: benefitKeysOf([
      ...jobOwnBenefitItems(row),
      ...jobCompanyBenefitItems(row, row.isConfidential ? null : row.company),
    ]),
    skills: row.skillsRequired,
    points:
      row.latitude != null && row.longitude != null && !row.isConfidential
        ? [{ lat: row.latitude, lon: row.longitude }]
        : [],
    postedAt: row.sourcePostedAt ?? row.publishedAt ?? row.createdAt,
    companyName: row.company?.companyName ?? null,
    rankWeight: null,
  });
}

/** From a jobs index document (`_source` with JOB_DOC_FIELDS). */
export function jobFeaturesFromDoc(doc: Record<string, unknown>): JobFeatures {
  return buildJob({
    ...(doc as unknown as JobFields),
    id: String(doc.id ?? ''),
    title: String(doc.title ?? ''),
    points: geoPoints(doc.location_geo),
    postedAt: doc.postedAt ?? doc.publishedAt ?? doc.createdAt,
  });
}
