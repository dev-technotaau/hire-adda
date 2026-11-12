import type { SuggestionList } from './text';

/**
 * Where the suggestion lists' values live (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every field of a candidate profile, a company and a job whose value is
 * typed into a box that suggests from a list: the list it feeds, where the
 * value is in the record, and whether it's saved in the list's spelling.
 * One registry serves everything that reads or writes those values:
 *
 *  - harvest (catalog.ts): the values each record uses, counted once per
 *    record, so a list knows how many people and live jobs use a value;
 *  - saving (canonicalizeForSave): a value typed in another spelling of an
 *    entry ("reactjs", or one an admin merged) is saved as the entry reads;
 *  - an admin's merge or rename can rewrite the records that use the old
 *    spelling (admin.ts).
 *
 * Left out on purpose: names that identify the record itself (a job's title,
 * a company's own name) are harvested but never rewritten; private lists and
 * people's names (a candidate's blocked companies, references, who they
 * reported to) are never harvested.
 *
 * Keep each field's list the same as the form box that suggests for it
 * (frontend components/profile, employer-profile and the job forms).
 */

export type OwnerKind = 'CANDIDATE' | 'COMPANY' | 'JOB';

type Item = Record<string, unknown>;

/** Where in the record the value is. */
type Shape =
  /** A text column */
  | { kind: 'string'; column: string }
  /** A text-array column */
  | { kind: 'list'; column: string }
  /** A JSON array of objects: the first of `props` that holds text */
  | { kind: 'objects'; column: string; props: readonly string[] }
  /** A JSON array of objects, each with a list of values under `prop` */
  | { kind: 'objectLists'; column: string; prop: string }
  /** A JSON array of plain values or of objects with the value under `prop` */
  | { kind: 'mixed'; column: string; prop: string };

export interface FieldSpec {
  /** Stable id, kept on each use (SuggestionUse.field) */
  field: string;
  /** How the admin pages name it */
  label: string;
  shape: Shape;
  /** The list it feeds; for an entry of a JSON array, it can depend on the entry */
  list: SuggestionList | ((item: Item) => SuggestionList | null);
  /**
   * Saved in the list's spelling and rewritten by merges. False for names
   * that identify the record (a job's title, a company's own name).
   */
  canonical: boolean;
}

const isSchool = (item: Item) =>
  item.educationLevel === 'TENTH' || item.educationLevel === 'TWELFTH';
const unlessSchool =
  (list: SuggestionList) =>
  (item: Item): SuggestionList | null =>
    isSchool(item) ? null : list;

const str = (column: string): Shape => ({ kind: 'string', column });
const list = (column: string): Shape => ({ kind: 'list', column });
const objects = (column: string, ...props: string[]): Shape => ({
  kind: 'objects',
  column,
  props,
});

const CANDIDATE_FIELDS: FieldSpec[] = [
  { field: 'skills', label: 'Skills', shape: list('skills'), list: 'skill', canonical: true },
  {
    field: 'skillsWithProficiency.skill',
    label: 'Skills with proficiency',
    shape: objects('skillsWithProficiency', 'skill'),
    list: 'skill',
    canonical: true,
  },
  {
    field: 'itSkills.technology',
    label: 'IT skills',
    shape: objects('itSkills', 'technology'),
    list: 'skill',
    canonical: true,
  },
  {
    field: 'projects.technologies',
    label: 'Project technologies',
    shape: { kind: 'objectLists', column: 'projects', prop: 'technologies' },
    list: 'skill',
    canonical: true,
  },
  {
    field: 'languages',
    label: 'Languages',
    shape: list('languages'),
    list: 'language',
    canonical: true,
  },
  {
    field: 'languageProficiency.language',
    label: 'Languages with proficiency',
    shape: objects('languageProficiency', 'language'),
    list: 'language',
    canonical: true,
  },
  { field: 'hobbies', label: 'Hobbies', shape: list('hobbies'), list: 'hobby', canonical: true },
  {
    field: 'interests',
    label: 'Interests',
    shape: list('interests'),
    list: 'interest',
    canonical: true,
  },
  {
    field: 'currentRole',
    label: 'Current role',
    shape: str('currentRole'),
    list: 'role_category',
    canonical: true,
  },
  {
    field: 'currentCompany',
    label: 'Current company',
    shape: str('currentCompany'),
    list: 'company',
    canonical: true,
  },
  {
    field: 'currentLocation',
    label: 'Current location',
    shape: str('currentLocation'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'hometown',
    label: 'Hometown',
    shape: str('hometown'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'currentIndustry',
    label: 'Current industry',
    shape: str('currentIndustry'),
    list: 'industry',
    canonical: true,
  },
  {
    field: 'currentDepartment',
    label: 'Current department',
    shape: str('currentDepartment'),
    list: 'department',
    canonical: true,
  },
  {
    field: 'nationality',
    label: 'Nationality',
    shape: str('nationality'),
    list: 'nationality',
    canonical: true,
  },
  {
    field: 'preferredLocations',
    label: 'Preferred locations',
    shape: list('preferredLocations'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'preferredRoleCategories',
    label: 'Preferred roles',
    shape: list('preferredRoleCategories'),
    list: 'role_category',
    canonical: true,
  },
  {
    field: 'preferredIndustries',
    label: 'Preferred industries',
    shape: list('preferredIndustries'),
    list: 'industry',
    canonical: true,
  },
  {
    field: 'experience.company',
    label: 'Past jobs: company',
    shape: objects('experience', 'company'),
    list: 'company',
    canonical: true,
  },
  {
    field: 'experience.role',
    label: 'Past jobs: role',
    // Entries from before the forms named it `role`
    shape: objects('experience', 'role', 'title', 'designation'),
    list: 'role_category',
    canonical: true,
  },
  {
    field: 'experience.location',
    label: 'Past jobs: location',
    shape: objects('experience', 'location'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'experience.industry',
    label: 'Past jobs: industry',
    shape: objects('experience', 'industry'),
    list: 'industry',
    canonical: true,
  },
  {
    field: 'experience.department',
    label: 'Past jobs: department',
    shape: objects('experience', 'department'),
    list: 'department',
    canonical: true,
  },
  {
    field: 'education.institution',
    label: 'Education: institution',
    shape: objects('education', 'institution'),
    // 10th and 12th are schools; the rest colleges and universities
    list: (item) => (isSchool(item) ? 'school' : 'institution'),
    canonical: true,
  },
  {
    // A school entry keeps its board's code here ("CBSE"): not a degree
    field: 'education.degree',
    label: 'Education: degree',
    shape: objects('education', 'degree'),
    list: unlessSchool('degree'),
    canonical: true,
  },
  {
    // The forms keep the branch in `field`; `fieldOfStudy` is older data
    field: 'education.field',
    label: 'Education: branch',
    shape: objects('education', 'field', 'fieldOfStudy'),
    list: unlessSchool('field_of_study'),
    canonical: true,
  },
  {
    field: 'education.specialization',
    label: 'Education: specialisation',
    shape: objects('education', 'specialization'),
    list: unlessSchool('field_of_study'),
    canonical: true,
  },
  {
    field: 'certifications.name',
    label: 'Certifications',
    shape: objects('certifications', 'name'),
    list: 'certification',
    canonical: true,
  },
  {
    field: 'certifications.issuer',
    label: 'Certification issuers',
    shape: objects('certifications', 'issuer', 'issuingOrg'),
    list: 'company',
    canonical: true,
  },
  {
    field: 'awards.issuer',
    label: 'Award issuers',
    shape: objects('awards', 'issuer'),
    list: 'company',
    canonical: true,
  },
  {
    field: 'testScores.testName',
    label: 'Tests taken',
    shape: objects('testScores', 'testName'),
    list: 'test_score',
    canonical: true,
  },
  {
    field: 'publications.publisher',
    label: 'Publishers',
    shape: objects('publications', 'publisher'),
    list: 'publisher',
    canonical: true,
  },
  {
    field: 'volunteerExperience.cause',
    label: 'Volunteering: cause',
    shape: objects('volunteerExperience', 'cause'),
    list: 'volunteer_cause',
    canonical: true,
  },
  {
    field: 'volunteerExperience.organization',
    label: 'Volunteering: organisation',
    shape: objects('volunteerExperience', 'organization'),
    list: 'company',
    canonical: true,
  },
  {
    field: 'volunteerExperience.role',
    label: 'Volunteering: role',
    shape: objects('volunteerExperience', 'role'),
    list: 'role_category',
    canonical: true,
  },
  {
    field: 'professionalMemberships.organization',
    label: 'Memberships: organisation',
    shape: objects('professionalMemberships', 'organization'),
    list: 'professional_org',
    canonical: true,
  },
  {
    field: 'professionalMemberships.role',
    label: 'Memberships: role',
    shape: objects('professionalMemberships', 'role'),
    list: 'role_category',
    canonical: true,
  },
];

const COMPANY_FIELDS: FieldSpec[] = [
  {
    field: 'companyName',
    label: 'Company name',
    shape: str('companyName'),
    list: 'company',
    canonical: false,
  },
  {
    field: 'industry',
    label: 'Industry',
    shape: str('industry'),
    list: 'industry',
    canonical: true,
  },
  {
    field: 'subIndustry',
    label: 'Sub-industry',
    shape: str('subIndustry'),
    list: 'sub_industry',
    canonical: true,
  },
  {
    field: 'headquarters',
    label: 'Headquarters',
    shape: str('headquarters'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'locations',
    label: 'Office locations',
    shape: list('locations'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'techStack',
    label: 'Tech stack',
    shape: list('techStack'),
    list: 'skill',
    canonical: true,
  },
  {
    field: 'specialties',
    label: 'Specialties',
    shape: list('specialties'),
    list: 'skill',
    canonical: true,
  },
  {
    field: 'benefits',
    label: 'Benefits',
    shape: list('benefits'),
    list: 'benefit',
    canonical: true,
  },
  {
    field: 'coreValues',
    label: 'Core values',
    shape: list('coreValues'),
    list: 'core_value',
    canonical: true,
  },
  {
    field: 'employeeResourceGroups',
    label: 'Employee resource groups',
    shape: list('employeeResourceGroups'),
    list: 'erg',
    canonical: true,
  },
  {
    field: 'investors',
    label: 'Investors',
    shape: list('investors'),
    list: 'investor',
    canonical: true,
  },
  {
    field: 'productsServices',
    label: 'Products & services',
    shape: list('productsServices'),
    list: 'product_service',
    canonical: true,
  },
  {
    field: 'contactPersonDesignation',
    label: 'Contact person’s designation',
    shape: str('contactPersonDesignation'),
    list: 'role_category',
    canonical: true,
  },
];

const JOB_FIELDS: FieldSpec[] = [
  { field: 'title', label: 'Job title', shape: str('title'), list: 'job_title', canonical: false },
  {
    field: 'location',
    label: 'Location',
    shape: str('location'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'additionalLocations',
    label: 'Other locations',
    shape: list('additionalLocations'),
    list: 'location',
    canonical: true,
  },
  {
    field: 'industry',
    label: 'Industry',
    shape: str('industry'),
    list: 'industry',
    canonical: true,
  },
  {
    field: 'department',
    label: 'Department',
    shape: str('department'),
    list: 'department',
    canonical: true,
  },
  {
    field: 'roleCategory',
    label: 'Role category',
    shape: str('roleCategory'),
    list: 'role_category',
    canonical: true,
  },
  {
    field: 'skillsRequired',
    label: 'Skills required',
    shape: list('skillsRequired'),
    list: 'skill',
    canonical: true,
  },
  {
    field: 'niceToHaveSkills',
    label: 'Nice-to-have skills',
    shape: list('niceToHaveSkills'),
    list: 'skill',
    canonical: true,
  },
  {
    field: 'certificationsRequired',
    label: 'Certifications required',
    shape: list('certificationsRequired'),
    list: 'certification',
    canonical: true,
  },
  {
    field: 'languagesRequired',
    label: 'Languages required',
    shape: { kind: 'mixed', column: 'languagesRequired', prop: 'language' },
    list: 'language',
    canonical: true,
  },
  { field: 'jobPerks', label: 'Perks', shape: list('jobPerks'), list: 'benefit', canonical: true },
  {
    field: 'degreeSpecializations',
    label: 'Degree specialisations',
    shape: list('degreeSpecializations'),
    list: 'field_of_study',
    canonical: true,
  },
  {
    field: 'preferredEducationField',
    label: 'Preferred education field',
    shape: str('preferredEducationField'),
    list: 'field_of_study',
    canonical: true,
  },
];

export const SUGGESTION_FIELDS: Record<OwnerKind, readonly FieldSpec[]> = {
  CANDIDATE: CANDIDATE_FIELDS,
  COMPANY: COMPANY_FIELDS,
  JOB: JOB_FIELDS,
};

/** The record columns the fields read, per kind (for `select`). */
export function fieldColumns(kind: OwnerKind): string[] {
  return [...new Set(SUGGESTION_FIELDS[kind].map((f) => f.shape.column))];
}

/** A field by its id, for labels. */
export function fieldSpec(kind: OwnerKind, field: string): FieldSpec | undefined {
  return SUGGESTION_FIELDS[kind].find((f) => f.field === field);
}

const isItem = (value: unknown): value is Item =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;

/** The prop of an object entry that holds the value: the first with text. */
const propOf = (item: Item, props: readonly string[]) => props.find((p) => text(item[p]) !== null);

const listOf = (spec: FieldSpec, item: Item): SuggestionList | null =>
  typeof spec.list === 'function' ? spec.list(item) : spec.list;

/** One value a record uses: the list and the text as written. */
export interface FieldValue {
  list: SuggestionList;
  text: string;
}

/** The values one field of a record (or of a payload being saved) holds. */
export function valuesOf(spec: FieldSpec, record: Record<string, unknown>): FieldValue[] {
  const value = record[spec.shape.column];
  const out: FieldValue[] = [];
  const add = (list: SuggestionList | null, v: unknown) => {
    const t = text(v);
    if (list && t !== null) out.push({ list, text: t });
  };
  const shape = spec.shape;
  switch (shape.kind) {
    case 'string':
      add(listOf(spec, {}), value);
      break;
    case 'list':
      if (Array.isArray(value)) for (const v of value) add(listOf(spec, {}), v);
      break;
    case 'objects':
      if (Array.isArray(value)) {
        for (const item of value) {
          if (!isItem(item)) continue;
          const prop = propOf(item, shape.props);
          if (prop) add(listOf(spec, item), item[prop]);
        }
      }
      break;
    case 'objectLists':
      if (Array.isArray(value)) {
        for (const item of value) {
          if (!isItem(item)) continue;
          const inner = item[shape.prop];
          if (Array.isArray(inner)) for (const v of inner) add(listOf(spec, item), v);
        }
      }
      break;
    case 'mixed':
      if (Array.isArray(value)) {
        for (const item of value) {
          if (isItem(item)) add(listOf(spec, item), item[shape.prop]);
          else add(listOf(spec, {}), item);
        }
      }
      break;
  }
  return out;
}

/** What a value becomes, or null to keep it as it is. */
export type Replace = (list: SuggestionList, text: string) => string | null;

/** A list of texts with `replace` applied, without the repeats it makes (any case). */
function replaceList(values: unknown[], list: SuggestionList | null, replace: Replace): unknown[] {
  const seen = new Set<string>();
  const out: unknown[] = [];
  let changed = false;
  for (const v of values) {
    const t = text(v);
    const next = list && t !== null ? (replace(list, t) ?? v) : v;
    if (next !== v) changed = true;
    if (typeof next === 'string') {
      const k = next.toLowerCase();
      if (seen.has(k)) {
        changed = true;
        continue;
      }
      seen.add(k);
    }
    out.push(next);
  }
  return changed ? out : values;
}

/**
 * One field of a record with `replace` applied to its values: the new value
 * of its column, or undefined when nothing changes. Other fields sharing the
 * column (an education entry's institution and degree) go through it in turn.
 */
export function rewriteField(
  spec: FieldSpec,
  record: Record<string, unknown>,
  replace: Replace
): unknown {
  const value = record[spec.shape.column];
  const shape = spec.shape;
  switch (shape.kind) {
    case 'string': {
      const list = listOf(spec, {});
      const t = text(value);
      if (!list || t === null) return undefined;
      const next = replace(list, t);
      return next !== null && next !== value ? next : undefined;
    }
    case 'list': {
      if (!Array.isArray(value)) return undefined;
      const next = replaceList(value, listOf(spec, {}), replace);
      return next !== value ? next : undefined;
    }
    case 'objects': {
      if (!Array.isArray(value)) return undefined;
      let changed = false;
      const next = value.map((item) => {
        if (!isItem(item)) return item;
        const prop = propOf(item, shape.props);
        const list = listOf(spec, item);
        if (!prop || !list) return item;
        const replaced = replace(list, item[prop] as string);
        if (replaced === null || replaced === item[prop]) return item;
        changed = true;
        return { ...item, [prop]: replaced };
      });
      return changed ? next : undefined;
    }
    case 'objectLists': {
      if (!Array.isArray(value)) return undefined;
      let changed = false;
      const next = value.map((item) => {
        if (!isItem(item) || !Array.isArray(item[shape.prop])) return item;
        const inner = item[shape.prop] as unknown[];
        const replaced = replaceList(inner, listOf(spec, item), replace);
        if (replaced === inner) return item;
        changed = true;
        return { ...item, [shape.prop]: replaced };
      });
      return changed ? next : undefined;
    }
    case 'mixed': {
      if (!Array.isArray(value)) return undefined;
      let changed = false;
      const next = value.map((item) => {
        if (isItem(item)) {
          const list = listOf(spec, item);
          const t = text(item[shape.prop]);
          if (!list || t === null) return item;
          const replaced = replace(list, t);
          if (replaced === null || replaced === t) return item;
          changed = true;
          return { ...item, [shape.prop]: replaced };
        }
        const list = listOf(spec, {});
        const t = text(item);
        if (!list || t === null) return item;
        const replaced = replace(list, t);
        if (replaced === null || replaced === t) return item;
        changed = true;
        return replaced;
      });
      return changed ? next : undefined;
    }
  }
}

/**
 * A record (or payload) with `replace` applied to the given fields: only the
 * columns that change, ready for an update. Fields sharing a column apply
 * one after another, so none undoes another's change.
 */
export function rewriteRecord(
  kind: OwnerKind,
  record: Record<string, unknown>,
  replace: Replace,
  only: (spec: FieldSpec) => boolean = (spec) => spec.canonical
): Record<string, unknown> {
  const working: Record<string, unknown> = { ...record };
  const changed: Record<string, unknown> = {};
  for (const spec of SUGGESTION_FIELDS[kind]) {
    if (!only(spec) || working[spec.shape.column] === undefined) continue;
    const next = rewriteField(spec, working, replace);
    if (next !== undefined) {
      working[spec.shape.column] = next;
      changed[spec.shape.column] = next;
    }
  }
  return changed;
}
