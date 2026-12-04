import crypto from 'crypto';
import {
  ApplyMethod,
  type EducationLevel,
  type ExperienceLevel,
  type FunctionalArea,
  type JobSeoMode,
  NoticePeriodPreference,
  type JobType,
  Prisma,
  type SalaryType,
  SpecificDegree,
  type WorkMode,
} from '@prisma/client';
import type { NormalisedJob } from '../types';
import { SNIPPET_CHARS, type FieldPolicy } from '../policy/field-policy';
import { escapeHtml, htmlToText, truncateWords } from '../pipeline/text';
import { levelForYears } from '../pipeline/experience';
import { readRequirements, type RequirementsReading } from '../pipeline/requirements';
import {
  readTitle,
  type TitleContext,
  type TitlePlace,
  type TitleReading,
} from '../pipeline/title';
import { hubCoordinates, placeLabel, resolveIndiaPlace } from '../geo/india-places';
import { type BenefitItem, cleanBenefitItems } from '../../services/benefits-catalog';

/**
 * What an external job's JobPost holds, from its normalised record
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The field publish policy decides what is shown (free-routes §3.14); fields
 * a person edited are locked and keep their values on every sync; contact
 * fields always stay empty (master §10.3). Pure: the persist path writes it.
 */

/** Fields a super-admin may edit and lock on an external job. */
export const EDITABLE_FIELDS = [
  'title',
  'description',
  'requirements',
  'benefits',
  'location',
  'additionalLocations',
  'isRemote',
  'workMode',
  'type',
  'salaryMin',
  'salaryMax',
  'salaryType',
  'currency',
  'experienceMin',
  'experienceMax',
  'experienceLevel',
  'educationRequired',
  'functionalArea',
  'department',
  'roleCategory',
  'industry',
  'skillsRequired',
  'expiresAt',
  'numberOfOpenings',
  // Read from the description (pipeline/requirements.ts), correctable by hand
  'specificDegrees',
  'degreeSpecializations',
  'eligibleBatches',
  'noticePeriodPreference',
  'isWalkIn',
  'walkInStartDate',
  'walkInEndDate',
  'walkInTime',
  'walkInVenue',
  // The job fields and offer of 28 Nov 2026 (docs/benefits-and-job-fields):
  // a source sends none of them; Role and what it offers are read from the
  // description (pipeline/requirements.ts), all correctable by hand
  'role',
  'summary',
  'keyTechnicalSkills',
  'preferredSkillsText',
  'benefitItems',
] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

/** A record's edits and per-record field policy (`ExternalJobLink.overrides`). */
export interface RecordOverrides {
  fields?: Partial<FieldPolicy>;
  values?: Partial<Record<EditableField, unknown>>;
}

export function parseOverrides(value: unknown): RecordOverrides {
  if (!value || typeof value !== 'object') return {};
  const v = value as RecordOverrides;
  return {
    fields: v.fields && typeof v.fields === 'object' ? v.fields : undefined,
    values: v.values && typeof v.values === 'object' ? v.values : undefined,
  };
}

/** The 8-character slug suffix that stays the same for a job across runs (master §6.6). */
export function stableShortId(sourceKey: string, externalId: string): string {
  const hex = crypto.createHash('sha1').update(`${sourceKey}:${externalId}`).digest('hex');
  return BigInt(`0x${hex.slice(0, 12)}`)
    .toString(36)
    .padStart(8, '0')
    .slice(-8);
}

/** The JobPost columns an external job's content fills (the "content" part). */
export interface JobContent {
  title: string;
  description: string;
  requirements: string | null;
  benefits: string | null;
  location: string;
  additionalLocations: string[];
  latitude: number | null;
  longitude: number | null;
  isRemote: boolean;
  workMode: WorkMode | null;
  type: JobType;
  jobTypeKnown: boolean;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryType: SalaryType | null;
  currency: string;
  salaryDisclosed: boolean;
  experienceMin: number;
  experienceMax: number | null;
  experienceLevel: ExperienceLevel | null;
  experienceKnown: boolean;
  educationRequired: EducationLevel | null;
  functionalArea: FunctionalArea | null;
  department: string | null;
  roleCategory: string | null;
  industry: string | null;
  skillsRequired: string[];
  expiresAt: Date | null;
  sourcePostedAt: Date | null;
  numberOfOpenings: number | null;
  isWalkIn: boolean;
  walkInVenue: string | null;
  walkInStartDate: Date | null;
  walkInEndDate: Date | null;
  walkInTime: string | null;
  externalApplyUrl: string;
  /** Read from the description (pipeline/requirements.ts); a source never sends these */
  specificDegrees: SpecificDegree[];
  degreeSpecializations: string[];
  eligibleBatches: number[];
  noticePeriodPreference: NoticePeriodPreference[];
  /** Rupees a year, read from the description where the source gave no salary; never shown as its salary */
  descriptionPayMin: number | null;
  descriptionPayMax: number | null;
  /**
   * The job fields of 28 Nov 2026: a source sends none. Role and what the job
   * offers (catalogue items, services/benefits-catalog.ts; null for none) are
   * read from the description; any of them can be edited by hand.
   */
  role: string | null;
  summary: string | null;
  keyTechnicalSkills: string | null;
  preferredSkillsText: string | null;
  benefitItems: BenefitItem[] | null;
}

/**
 * Bump when how a job's description is judged or shown changes (the policy's
 * minimums, the note for a job without one): the engine's rejections for it
 * are decided again and live jobs without one shown again (pipeline/reconsider).
 */
export const DESCRIPTION_RULES_VERSION = 1;

/** "Kotak Mahindra Bank's", "Varun Beverages'", as HTML. */
function possessiveHtml(name: string): string {
  return `${escapeHtml(name)}${/s$/i.test(name.trim()) ? "'" : "'s"}`;
}

/** A snippet: the first lines of the text and a pointer to the full posting. */
export function snippetHtml(job: NormalisedJob): string {
  const text = truncateWords(job.descriptionText.replace(/\s+/g, ' ').trim(), SNIPPET_CHARS);
  return `<p>${escapeHtml(text)}</p><p>Read the full description on ${possessiveHtml(job.companyName)} site.</p>`;
}

/**
 * What a job's page says when its employer published no description (some
 * post none at all, Nov 2026). Nothing is written in its place: the page has
 * the job's title, place and other details, and the apply link.
 */
export function noDescriptionHtml(companyName: string): string {
  return `<p>${escapeHtml(companyName)} hasn't published a description for this job. Apply on ${possessiveHtml(companyName)} site to find out more.</p>`;
}

/** Whether a job came with no description at all. */
export function lacksDescription(job: Pick<NormalisedJob, 'descriptionText'>): boolean {
  return !job.descriptionText.trim();
}

/**
 * A warehouse record's flags: its job's, and DESCRIPTION_MISSING for a job
 * with no description, so the warehouse can find them. Kept off the job
 * itself, whose content hash a new flag would change for every live job
 * without a description.
 */
export function recordFlags(job: NormalisedJob): string[] {
  return lacksDescription(job) ? [...job.flags, 'DESCRIPTION_MISSING'] : job.flags;
}

function dateOrNull(iso: string | null): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** The JobPost columns a title's reading can fill. */
export type TitleFillable = Pick<
  JobContent,
  | 'location'
  | 'additionalLocations'
  | 'latitude'
  | 'longitude'
  | 'workMode'
  | 'isRemote'
  | 'type'
  | 'jobTypeKnown'
  | 'experienceMin'
  | 'experienceMax'
  | 'experienceKnown'
  | 'experienceLevel'
  | 'department'
>;

/** A city's name for comparing places ("Pune, Maharashtra" and "Pune" are one). */
function cityKey(label: string): string {
  return label.split(',')[0].trim().toLowerCase();
}

function placeText(p: TitlePlace): string {
  return placeLabel({ city: p.city, state: p.state, latitude: null, longitude: null }) ?? p.city;
}

/**
 * The title's city that can stand for the job's place: the first one, where
 * the source said only "India"; one in that state, where it said only a state
 * ("Tamil Nadu" → "Chennai, Tamil Nadu"). Never a place the source named.
 */
function sharperPlace(location: string, places: TitlePlace[]): TitlePlace | null {
  if (places.length === 0) return null;
  const text = location.trim();
  if (!text || /^india$/i.test(text)) return places[0];
  const place = resolveIndiaPlace(text);
  if (!place || place.city || !place.state) return null;
  return places.find((p) => p.state === place.state) ?? null;
}

/**
 * What a title says that the job doesn't (pipeline/title.ts): each field filled
 * only while the source left it empty (a place of just "India" or of just the
 * state the title's city is in, no work mode, an unknown job type or
 * experience, no department), never instead of the source's value or a
 * person's edit (`locked`); experience only where the field policy shows it.
 * Other cities the title names join the job's other locations.
 */
export function titleFills(
  reading: TitleReading,
  current: TitleFillable,
  opts: { experience: boolean; locked?: ReadonlySet<string> }
): Partial<TitleFillable> {
  const free = (field: string) => !opts.locked?.has(field);
  const out: Partial<TitleFillable> = {};

  const places = [...reading.places];
  const sharper = free('location') ? sharperPlace(current.location, places) : null;
  if (sharper) {
    places.splice(places.indexOf(sharper), 1);
    out.location = placeText(sharper);
    const coords = hubCoordinates(sharper.city);
    if (coords && current.latitude === null) {
      out.latitude = coords[0];
      out.longitude = coords[1];
    }
  }
  // A person's place for the job stands alone: a lock on it keeps out the title's.
  if (places.length > 0 && free('location') && free('additionalLocations')) {
    const have = new Set(
      [out.location ?? current.location, ...current.additionalLocations].map(cityKey)
    );
    const more = places.map(placeText).filter((label) => !have.has(cityKey(label)));
    if (more.length > 0) {
      out.additionalLocations = [...current.additionalLocations, ...more].slice(0, 20);
    }
  }

  if (reading.workMode && current.workMode === null && free('workMode')) {
    out.workMode = reading.workMode;
    if (reading.workMode === 'REMOTE' && !current.isRemote && free('isRemote')) out.isRemote = true;
  }

  if (reading.jobType && !current.jobTypeKnown && free('type')) {
    out.type = reading.jobType;
    out.jobTypeKnown = true;
  }

  if (
    reading.experience &&
    opts.experience &&
    !current.experienceKnown &&
    free('experienceMin') &&
    free('experienceMax')
  ) {
    out.experienceMin = reading.experience.min;
    out.experienceMax = reading.experience.max;
    out.experienceKnown = true;
    if (current.experienceLevel === null && free('experienceLevel')) {
      out.experienceLevel = levelForYears(reading.experience.min);
    }
  }

  if (reading.department && !current.department && free('department')) {
    out.department = reading.department;
  }
  return out;
}

/**
 * The title as shown: the role and what qualifies it, without the codes,
 * places and separators an employer's system adds (pipeline/title.ts), and
 * what else the title says, filled in where the source said nothing. Read
 * from the source's title every time, so `job.title`, the content hash and
 * the derived ids never change with these rules.
 */
export function withTitleReading(
  content: JobContent,
  job: NormalisedJob,
  fields: FieldPolicy
): JobContent {
  const reading = readTitle(job.title, { companyName: job.companyName });
  const shown = { ...content, title: reading.title || content.title };
  return { ...shown, ...titleFills(reading, shown, { experience: fields.experience }) };
}

/** The JobPost columns a description's reading can fill. */
export type RequirementFillable = Pick<
  JobContent,
  | 'specificDegrees'
  | 'degreeSpecializations'
  | 'eligibleBatches'
  | 'noticePeriodPreference'
  | 'isWalkIn'
  | 'walkInStartDate'
  | 'walkInEndDate'
  | 'walkInTime'
  | 'walkInVenue'
  | 'salaryDisclosed'
  | 'descriptionPayMin'
  | 'descriptionPayMax'
  // Labelled lines and the benefits part (D7, 28 Nov 2026)
  | 'role'
  | 'industry'
  | 'department'
  | 'roleCategory'
  | 'type'
  | 'jobTypeKnown'
  | 'benefitItems'
>;

/** The columns only the description's reading fills (a source never sends them). */
export const READ_ONLY_FROM_DESCRIPTION = [
  'specificDegrees',
  'degreeSpecializations',
  'eligibleBatches',
  'noticePeriodPreference',
  'descriptionPayMin',
  'descriptionPayMax',
] as const;

/**
 * What a job's description says, read with fixed patterns (pipeline/requirements.ts).
 * `now` only for tests: a walk-in date without a year is read against the posting date.
 */
export function readingOf(
  job: Pick<NormalisedJob, 'title' | 'descriptionText' | 'requirements' | 'sourcePostedAt'> &
    Partial<Pick<NormalisedJob, 'benefits'>>,
  now?: Date
): RequirementsReading {
  return readRequirements({
    title: job.title,
    description: job.descriptionText,
    requirements: job.requirements ? htmlToText(job.requirements) : null,
    benefits: job.benefits ? htmlToText(job.benefits) : null,
    postedAt: dateOrNull(job.sourcePostedAt),
    now,
  });
}

/**
 * What a description's reading fills: each field only while the source left
 * it empty and no person locked it, and only where the field policy shows
 * that kind of fact (degrees, branches and batches with education, notice
 * periods with requirements, a walk-in only with the full description shown,
 * pay with salary and only where the source gave none).
 */
export function requirementFills(
  reading: RequirementsReading,
  current: RequirementFillable,
  opts: { fields: FieldPolicy; locked?: ReadonlySet<string> }
): Partial<RequirementFillable> {
  const free = (field: string) => !opts.locked?.has(field);
  const { fields } = opts;
  const out: Partial<RequirementFillable> = {};

  if (fields.education) {
    if (reading.degrees.length && !current.specificDegrees.length && free('specificDegrees')) {
      out.specificDegrees = reading.degrees;
    }
    if (
      reading.branches.length &&
      !current.degreeSpecializations.length &&
      free('degreeSpecializations')
    ) {
      out.degreeSpecializations = reading.branches;
    }
    if (reading.batches.length && !current.eligibleBatches.length && free('eligibleBatches')) {
      out.eligibleBatches = reading.batches;
    }
  }

  if (
    fields.requirements &&
    reading.notice.length &&
    !current.noticePeriodPreference.length &&
    free('noticePeriodPreference')
  ) {
    out.noticePeriodPreference = reading.notice;
  }

  const walkIn = reading.walkIn;
  if (walkIn && fields.description === 'FULL') {
    if (!current.isWalkIn && free('isWalkIn')) out.isWalkIn = true;
    if (current.isWalkIn || out.isWalkIn) {
      if (walkIn.startDate && !current.walkInStartDate && free('walkInStartDate')) {
        out.walkInStartDate = walkIn.startDate;
      }
      if (walkIn.endDate && !current.walkInEndDate && free('walkInEndDate')) {
        out.walkInEndDate = walkIn.endDate;
      }
      if (walkIn.time && !current.walkInTime && free('walkInTime')) out.walkInTime = walkIn.time;
      if (walkIn.venue && !current.walkInVenue && free('walkInVenue')) {
        out.walkInVenue = walkIn.venue;
      }
    }
  }

  if (
    reading.pay &&
    fields.salary &&
    !current.salaryDisclosed &&
    current.descriptionPayMin === null &&
    current.descriptionPayMax === null
  ) {
    out.descriptionPayMin = reading.pay.min;
    out.descriptionPayMax = reading.pay.max;
  }

  // Labelled lines (D7): from a description the job shows in full, into
  // fields the source left empty
  const labelled = reading.labelled;
  if (labelled && fields.description === 'FULL') {
    if (labelled.role && !current.role && free('role')) out.role = labelled.role;
    if (labelled.industry && !current.industry && free('industry')) {
      out.industry = labelled.industry;
    }
    if (labelled.department && !current.department && free('department')) {
      out.department = labelled.department;
    }
    if (labelled.roleCategory && !current.roleCategory && free('roleCategory')) {
      out.roleCategory = labelled.roleCategory;
    }
    if (labelled.employmentType && !current.jobTypeKnown && free('type')) {
      out.type = labelled.employmentType;
      out.jobTypeKnown = true;
    }
  }

  // What it offers (D7): only from a benefits part, where the job shows its
  // benefits, and only when nothing is listed yet
  if (
    reading.benefits?.length &&
    fields.benefits &&
    fields.description === 'FULL' &&
    !current.benefitItems?.length &&
    free('benefitItems')
  ) {
    out.benefitItems = cleanBenefitItems(
      reading.benefits.map((key) => ({ key })),
      { forJob: true }
    );
  }
  return out;
}

/**
 * What the description says, filled in where the source said nothing. Read
 * from the source's text every time, so the content hash and the derived ids
 * never change with these rules (the walk in pipeline/requirements-walk.ts
 * brings stored jobs in line when they change).
 */
export function withRequirementsReading(
  content: JobContent,
  job: NormalisedJob,
  fields: FieldPolicy
): JobContent {
  return { ...content, ...requirementFills(readingOf(job), content, { fields }) };
}

/** The job's content under the field policy (before locked fields and edits). */
export function contentFor(job: NormalisedJob, fields: FieldPolicy): JobContent {
  return withRequirementsReading(
    withTitleReading(contentFromSource(job, fields), job, fields),
    job,
    fields
  );
}

/** The job's content as the source sent it, under the field policy. */
function contentFromSource(job: NormalisedJob, fields: FieldPolicy): JobContent {
  return {
    title: job.title,
    description: lacksDescription(job)
      ? noDescriptionHtml(job.companyName)
      : fields.description === 'FULL' && !job.snippetOnly
        ? job.descriptionHtml
        : snippetHtml(job),
    requirements: fields.requirements && fields.description === 'FULL' ? job.requirements : null,
    benefits: fields.benefits && fields.description === 'FULL' ? job.benefits : null,
    location: job.location,
    additionalLocations: job.additionalLocations,
    latitude: job.latitude,
    longitude: job.longitude,
    isRemote: job.isRemote,
    workMode: job.workMode,
    type: job.jobType,
    jobTypeKnown: job.jobTypeKnown,
    salaryMin: fields.salary ? job.salaryMin : null,
    salaryMax: fields.salary ? job.salaryMax : null,
    salaryType: fields.salary ? job.salaryType : null,
    currency: job.currency,
    salaryDisclosed: fields.salary && job.salaryDisclosed,
    experienceMin: fields.experience ? job.experienceMin : 0,
    experienceMax: fields.experience ? job.experienceMax : null,
    experienceLevel: fields.experience ? job.experienceLevel : null,
    experienceKnown: fields.experience && job.experienceKnown,
    educationRequired: fields.education ? job.educationRequired : null,
    functionalArea: job.functionalArea,
    department: job.department,
    roleCategory: job.roleCategory,
    industry: job.industry,
    skillsRequired: fields.skills ? job.skills : [],
    expiresAt: dateOrNull(job.sourceExpiresAt),
    sourcePostedAt: dateOrNull(job.sourcePostedAt),
    numberOfOpenings: job.numberOfOpenings,
    isWalkIn: job.isWalkIn,
    walkInVenue: job.walkInVenue,
    walkInStartDate: dateOrNull(job.walkInStartDate),
    walkInEndDate: dateOrNull(job.walkInEndDate),
    walkInTime: job.walkInTime,
    externalApplyUrl: job.applyUrl,
    specificDegrees: [],
    degreeSpecializations: [],
    eligibleBatches: [],
    noticePeriodPreference: [],
    descriptionPayMin: null,
    descriptionPayMax: null,
    role: null,
    summary: null,
    keyTechnicalSkills: null,
    preferredSkillsText: null,
    benefitItems: null,
  };
}

const DEGREE_VALUES = new Set<string>(Object.values(SpecificDegree));
const NOTICE_VALUES = new Set<string>(Object.values(NoticePeriodPreference));

/** Edited values win, then the content; values come back typed for the columns. */
export function applyEdits(content: JobContent, overrides: RecordOverrides): JobContent {
  const values = overrides.values ?? {};
  const out: JobContent = { ...content };
  for (const [key, raw] of Object.entries(values) as Array<[EditableField, unknown]>) {
    if (raw === undefined) continue;
    switch (key) {
      case 'expiresAt':
        out.expiresAt = raw ? new Date(String(raw)) : null;
        break;
      case 'walkInStartDate':
      case 'walkInEndDate':
        out[key] = raw ? new Date(String(raw)) : null;
        break;
      case 'specificDegrees':
        out.specificDegrees = (Array.isArray(raw) ? raw.map(String) : []).filter((v) =>
          DEGREE_VALUES.has(v)
        ) as SpecificDegree[];
        break;
      case 'noticePeriodPreference':
        out.noticePeriodPreference = (Array.isArray(raw) ? raw.map(String) : []).filter((v) =>
          NOTICE_VALUES.has(v)
        ) as NoticePeriodPreference[];
        break;
      case 'eligibleBatches':
        out.eligibleBatches = (Array.isArray(raw) ? raw.map(Number) : []).filter(
          (y) => Number.isInteger(y) && y >= 1990 && y <= 2100
        );
        break;
      case 'degreeSpecializations':
        out.degreeSpecializations = Array.isArray(raw)
          ? raw.map((v) => String(v).trim()).filter(Boolean)
          : [];
        break;
      case 'isWalkIn':
        out.isWalkIn = Boolean(raw);
        break;
      case 'skillsRequired':
      case 'additionalLocations':
        out[key] = Array.isArray(raw) ? raw.map(String) : [];
        break;
      case 'salaryMin':
      case 'salaryMax':
      case 'experienceMax':
      case 'numberOfOpenings':
        out[key] = raw === null || raw === '' ? null : Number(raw);
        break;
      case 'experienceMin':
        out.experienceMin = Number(raw) || 0;
        out.experienceKnown = true;
        break;
      case 'isRemote':
        out.isRemote = Boolean(raw);
        break;
      case 'type':
        out.type = raw as JobType;
        out.jobTypeKnown = true;
        break;
      case 'benefitItems': {
        const items = cleanBenefitItems(raw, { forJob: true });
        out.benefitItems = items.length ? items : null;
        break;
      }
      case 'role':
      case 'summary':
      case 'keyTechnicalSkills':
      case 'preferredSkillsText':
        out[key] = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
        break;
      default:
        (out as unknown as Record<string, unknown>)[key] = raw;
    }
  }
  if (values.salaryMin !== undefined || values.salaryMax !== undefined) {
    out.salaryDisclosed = out.salaryMin !== null || out.salaryMax !== null;
  }
  return out;
}

/** The JobPost row for a newly published external job. */
export function jobCreateData(args: {
  content: JobContent;
  companyId: string;
  sourceId: string;
  slug: string;
  seoMode: JobSeoMode;
  now: Date;
}): Prisma.JobPostUncheckedCreateInput {
  const c = args.content;
  return {
    companyId: args.companyId,
    slug: args.slug,
    publicSearchable: true,
    title: c.title,
    description: c.description,
    requirements: c.requirements,
    benefits: c.benefits,
    type: c.type,
    status: 'OPEN',
    // Unknown stays null: the column defaults to ON_SITE.
    workMode: c.workMode,
    industry: c.industry,
    department: c.department,
    roleCategory: c.roleCategory,
    functionalArea: c.functionalArea,
    experienceMin: c.experienceMin,
    experienceMax: c.experienceMax,
    experienceLevel: c.experienceLevel,
    educationRequired: c.educationRequired,
    location: c.location,
    additionalLocations: c.additionalLocations,
    latitude: c.latitude,
    longitude: c.longitude,
    isRemote: c.isRemote,
    salaryMin: c.salaryMin,
    salaryMax: c.salaryMax,
    currency: c.currency,
    salaryType: c.salaryType,
    salaryDisclosed: c.salaryDisclosed,
    skillsRequired: c.skillsRequired,
    numberOfOpenings: c.numberOfOpenings,
    // External jobs are never featured, premium or urgent (master §9.8).
    urgencyLevel: 'NORMAL',
    isFeatured: false,
    isPremium: false,
    isConfidential: false,
    postingVisibility: 'PUBLIC',
    applyMethod: ApplyMethod.EXTERNAL_URL,
    externalApplyUrl: c.externalApplyUrl,
    isWalkIn: c.isWalkIn,
    walkInVenue: c.walkInVenue,
    walkInStartDate: c.walkInStartDate,
    walkInEndDate: c.walkInEndDate,
    walkInTime: c.walkInTime,
    specificDegrees: c.specificDegrees,
    degreeSpecializations: c.degreeSpecializations,
    eligibleBatches: c.eligibleBatches,
    noticePeriodPreference: c.noticePeriodPreference,
    descriptionPayMin: c.descriptionPayMin,
    descriptionPayMax: c.descriptionPayMax,
    role: c.role,
    summary: c.summary,
    keyTechnicalSkills: c.keyTechnicalSkills,
    preferredSkillsText: c.preferredSkillsText,
    ...(c.benefitItems?.length
      ? { benefitItems: c.benefitItems as unknown as Prisma.InputJsonValue }
      : {}),
    // Contact fields stay empty: candidates apply through the source.
    contactPerson: null,
    contactEmail: null,
    contactPhone: null,
    walkInContactPerson: null,
    walkInContactPhone: null,
    expiresAt: c.expiresAt,
    publishedAt: args.now,
    origin: 'EXTERNAL',
    sourceId: args.sourceId,
    sourcePostedAt: c.sourcePostedAt,
    seoMode: args.seoMode,
    experienceKnown: c.experienceKnown,
    jobTypeKnown: c.jobTypeKnown,
  };
}

/** Columns compared and written on an update (the content part). */
const CONTENT_COLUMNS: Array<keyof JobContent> = [
  'title',
  'description',
  'requirements',
  'benefits',
  'location',
  'additionalLocations',
  'latitude',
  'longitude',
  'isRemote',
  'workMode',
  'type',
  'jobTypeKnown',
  'salaryMin',
  'salaryMax',
  'salaryType',
  'currency',
  'salaryDisclosed',
  'experienceMin',
  'experienceMax',
  'experienceLevel',
  'experienceKnown',
  'educationRequired',
  'functionalArea',
  'department',
  'roleCategory',
  'industry',
  'skillsRequired',
  'expiresAt',
  'sourcePostedAt',
  'numberOfOpenings',
  'isWalkIn',
  'walkInVenue',
  'walkInStartDate',
  'walkInEndDate',
  'walkInTime',
  'externalApplyUrl',
  'specificDegrees',
  'degreeSpecializations',
  'eligibleBatches',
  'noticePeriodPreference',
  'descriptionPayMin',
  'descriptionPayMax',
  // The job fields and offer of 28 Nov 2026
  'role',
  'summary',
  'keyTechnicalSkills',
  'preferredSkillsText',
  'benefitItems',
];

function comparable(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && value !== null && 'toNumber' in value) {
    return (value as { toNumber: () => number }).toNumber();
  }
  // A list of objects (benefitItems) as the database gives it back: Postgres
  // keeps a JSON object's keys in its own order, so they're sorted first
  if (Array.isArray(value)) return JSON.stringify(value, sortedKeys);
  return value;
}

function sortedKeys(_key: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
  );
}

/** A column's value as Prisma writes it: a JSON column's "nothing" is a database NULL */
function writable(column: string, value: unknown): unknown {
  return column === 'benefitItems' && (value === null || value === undefined)
    ? Prisma.DbNull
    : value;
}

export type FieldDiff = Record<string, { before: unknown; after: unknown }>;

/** The columns a description's reading writes (pipeline/requirements-walk.ts compares them). */
export const READING_COLUMNS = [
  'specificDegrees',
  'degreeSpecializations',
  'eligibleBatches',
  'noticePeriodPreference',
  'descriptionPayMin',
  'descriptionPayMax',
  'isWalkIn',
  'walkInStartDate',
  'walkInEndDate',
  'walkInTime',
  'walkInVenue',
  // Labelled lines and the benefits part (D7, 28 Nov 2026)
  'role',
  'industry',
  'department',
  'roleCategory',
  'type',
  'jobTypeKnown',
  'benefitItems',
] as const satisfies ReadonlyArray<keyof JobContent>;

/** What differs in the reading's columns between a live job and its content, skipping locked fields. */
export function readingChanges(
  current: Record<string, unknown>,
  next: JobContent,
  lockedFields: string[]
): Record<string, unknown> {
  const locked = new Set(lockedFields);
  const data: Record<string, unknown> = {};
  for (const column of READING_COLUMNS) {
    if (locked.has(column)) continue;
    if (comparable(current[column]) === comparable(next[column])) continue;
    data[column] = writable(column, next[column]);
  }
  return data;
}

/**
 * What changes between the live job and the new content, skipping locked
 * fields. `title`: how the job's title is read (the employer).
 */
export function diffContent(
  current: Record<string, unknown>,
  next: JobContent,
  lockedFields: string[],
  title: TitleContext = {}
): { data: Record<string, unknown>; diff: FieldDiff } {
  const locked = new Set(lockedFields);
  const data: Record<string, unknown> = {};
  const diff: FieldDiff = {};
  for (const column of CONTENT_COLUMNS) {
    if (locked.has(column)) continue;
    // Coordinates follow the location; a lock on location keeps them too.
    if ((column === 'latitude' || column === 'longitude') && locked.has('location')) continue;
    const before = comparable(current[column]);
    const after = comparable(next[column]);
    if (before === after) continue;
    // A live title that differs only by being shown clean is written by the
    // retitle walk (pipeline/retitle.ts), not reported as a change of title.
    if (
      column === 'title' &&
      typeof current.title === 'string' &&
      readTitle(current.title, title).title === after
    ) {
      continue;
    }
    data[column] = writable(column, next[column]);
    if (column !== 'latitude' && column !== 'longitude') {
      diff[column] = {
        before: column === 'description' ? summarise(current[column]) : (current[column] ?? null),
        after: column === 'description' ? summarise(next[column]) : (next[column] ?? null),
      };
    }
  }
  return { data, diff };
}

function summarise(value: unknown): unknown {
  if (typeof value !== 'string') return value ?? null;
  return {
    length: value.length,
    hash: crypto.createHash('sha1').update(value).digest('hex').slice(0, 12),
  };
}

/** The kinds of change a diff holds, for the change feed and notifications. */
export function changeKinds(diff: FieldDiff): string[] {
  const kinds = new Set<string>();
  for (const field of Object.keys(diff)) {
    if (field === 'title') kinds.add('TITLE');
    else if (field.startsWith('salary') || field === 'currency') kinds.add('SALARY');
    else if (['location', 'additionalLocations', 'isRemote', 'workMode'].includes(field)) {
      kinds.add('LOCATION');
    } else if (
      [
        'description',
        'requirements',
        'benefits',
        'summary',
        'keyTechnicalSkills',
        'preferredSkillsText',
        'benefitItems',
      ].includes(field)
    ) {
      kinds.add('DESCRIPTION');
    } else if (field === 'expiresAt') kinds.add('EXPIRY');
    else if ((READ_ONLY_FROM_DESCRIPTION as readonly string[]).includes(field)) {
      kinds.add('REQUIREMENTS');
    } else if (field === 'companyId') kinds.add('COMPANY');
    else kinds.add('OTHER');
  }
  return [...kinds];
}

/** Changes a super-admin hears about at once (free-routes §3.15). */
export const NOTABLE_KINDS = new Set(['TITLE', 'SALARY', 'LOCATION', 'COMPANY', 'REOPENED']);

/**
 * A content hash over everything that would change the public job. The
 * workplace's own fields (18 Nov 2026) are left out, so adding them made no
 * stored job look changed: a workplace the job shows is in `location`, which counts.
 */
export function contentHash(job: NormalisedJob): string {
  const { unmapped: _unmapped, site: _site, siteKey: _siteKey, ...rest } = job;
  return crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex');
}
