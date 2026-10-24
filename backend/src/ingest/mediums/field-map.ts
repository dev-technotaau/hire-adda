import { z } from 'zod';
import type { RawJob, RawJobFields, RawLocation } from '../types';

/**
 * Field maps: how a generic medium reads a source's items (free-routes §3.3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * One map per source, from a common field name to where the value sits in
 * the source's item: a JSON path (`title`, `location.city`,
 * `locations[*].name`, `$.salary.min`), an element path for XML and RSS
 * (`title`, `company/name`, `@id`, `salary/@currency`), or a column name for
 * CSV and spreadsheets. Presets cover Indeed-style XML, schema.org JobPosting
 * JSON and RSS; the console's field-map editor edits the rest, with a
 * test-fetch preview.
 */

export const MAPPABLE_FIELDS = [
  'externalId',
  'title',
  'companyName',
  'companyWebsite',
  'companyLogoUrl',
  'description',
  'requirements',
  'benefits',
  'location',
  'city',
  'region',
  'country',
  'remote',
  'workplaceType',
  'employmentType',
  'department',
  'category',
  'industry',
  'experienceText',
  'experienceLevel',
  'educationText',
  'salaryText',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryPeriod',
  'skills',
  'postedAt',
  'updatedAt',
  'expiresAt',
  'applyUrl',
  'sourceUrl',
  'originalSource',
  'openings',
  'referenceCode',
  'status',
] as const;
export type MappableField = (typeof MAPPABLE_FIELDS)[number];

export const fieldMapSchema = z
  .partialRecord(z.enum(MAPPABLE_FIELDS), z.string().trim().min(1).max(300))
  .refine((m) => Boolean(m.title), { message: 'The field map needs at least a title' });
export type FieldMap = z.infer<typeof fieldMapSchema>;

/** A getter reads a path from one item; arrays come back as arrays. */
export type PathGetter = (item: unknown, path: string) => unknown;

/** JSON paths: `a.b`, `a[0].b`, `a[*].b`, `$.a`; `[*]` collects. */
export const jsonGetter: PathGetter = (item, path) => {
  const tokens = path
    .replace(/^\$\.?/, '')
    .split(/\.|(?=\[)/)
    .filter(Boolean);
  let current: unknown[] = [item];
  for (const token of tokens) {
    const next: unknown[] = [];
    const index = token.match(/^\[(\d+|\*)\]$/);
    for (const value of current) {
      if (value === null || value === undefined) continue;
      if (index) {
        if (!Array.isArray(value)) continue;
        if (index[1] === '*') next.push(...value);
        else next.push(value[Number(index[1])]);
      } else if (typeof value === 'object' && !Array.isArray(value)) {
        next.push((value as Record<string, unknown>)[token]);
      } else if (Array.isArray(value)) {
        // A property of each element ("locations.name" without [*]).
        for (const el of value) {
          if (el && typeof el === 'object') next.push((el as Record<string, unknown>)[token]);
        }
      }
    }
    current = next;
  }
  const values = current.filter((v) => v !== undefined && v !== null);
  if (values.length === 0) return undefined;
  return path.includes('[*]') || values.length > 1 ? values : values[0];
};

function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const parts = value.map(asText).filter((v): v is string => Boolean(v));
    return parts.length ? parts.join(', ') : null;
  }
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    // schema.org-ish objects: a name or value carries the text.
    return asText(o.name ?? o.value ?? o['#text'] ?? null);
  }
  const s = String(value).trim();
  return s || null;
}

function asNumber(value: unknown): number | null {
  const t = asText(value);
  if (!t) return null;
  const n = Number(t.replace(/[,\s]/g, '').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function asList(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.map(asText).filter((v): v is string => Boolean(v));
  const t = asText(value);
  return t ? t.split(/\s*[,;|]\s*/).filter(Boolean) : [];
}

const CLOSED_WORDS =
  /^(closed|inactive|expired|filled|deleted|archived|removed|cancelled|canceled|false|0)$/i;

/** Read one item through a field map into a RawJob. */
export function mapItem(
  item: unknown,
  map: FieldMap,
  get: PathGetter,
  extra: Partial<RawJobFields> = {}
): RawJob {
  // A path may list alternatives, "a||b": the first that has a value wins
  // (feeds that name the same element differently between versions).
  const read = (field: MappableField): unknown => {
    const path = map[field];
    if (!path) return undefined;
    for (const p of path.split('||')) {
      const value = get(item, p.trim());
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return undefined;
  };
  const text = (field: MappableField) => asText(read(field));

  const locations: RawLocation[] = [];
  const locationTexts = asList(read('location'));
  const city = text('city');
  const region = text('region');
  const country = text('country');
  if (locationTexts.length) {
    for (const t of locationTexts.flatMap((l) => l.split(/\s*;\s*/))) {
      locations.push({ text: t, country });
    }
  } else if (city || region || country) {
    locations.push({ city, region, country });
  }
  const remoteRaw = text('remote');
  const status = text('status');

  return {
    externalId: text('externalId'),
    raw: item,
    fields: {
      title: text('title'),
      companyName: text('companyName'),
      companyWebsite: text('companyWebsite'),
      companyLogoUrl: text('companyLogoUrl'),
      description: text('description'),
      descriptionIsHtml: true,
      requirements: text('requirements'),
      benefits: text('benefits'),
      locations,
      remote:
        remoteRaw === null
          ? null
          : /^(true|yes|1|remote|fully remote|telecommute)$/i.test(remoteRaw),
      workplaceType:
        text('workplaceType') ??
        (remoteRaw && /remote|telecommute/i.test(remoteRaw) ? remoteRaw : null),
      employmentType: text('employmentType'),
      department: text('department'),
      category: text('category'),
      industry: text('industry'),
      experienceText: text('experienceText'),
      experienceLevel: text('experienceLevel'),
      educationText: text('educationText'),
      salaryText: text('salaryText'),
      salaryMin: asNumber(read('salaryMin')),
      salaryMax: asNumber(read('salaryMax')),
      salaryCurrency: text('salaryCurrency'),
      salaryPeriod: text('salaryPeriod'),
      skills: asList(read('skills')),
      postedAt: text('postedAt'),
      updatedAt: text('updatedAt'),
      expiresAt: text('expiresAt'),
      applyUrl: text('applyUrl'),
      sourceUrl: text('sourceUrl'),
      originalSource: text('originalSource'),
      openings: asNumber(read('openings')),
      referenceCode: text('referenceCode'),
      closed: status ? CLOSED_WORDS.test(status) : undefined,
      ...extra,
    },
  };
}

// ── Presets ────────────────────────────────────────────────────────────

/** Indeed-style XML (the de-facto Job Sync feed format), items are <job>. */
export const INDEED_XML_MAP: FieldMap = {
  externalId: 'referencenumber',
  title: 'title',
  companyName: 'company',
  sourceUrl: 'url',
  applyUrl: 'url',
  description: 'description',
  city: 'city',
  region: 'state',
  country: 'country',
  remote: 'remotetype',
  postedAt: 'date',
  expiresAt: 'expirationdate',
  salaryText: 'salary',
  educationText: 'education',
  employmentType: 'jobtype',
  category: 'category',
  experienceText: 'experience',
  originalSource: 'sourcename',
};

/** schema.org JobPosting objects (a JSON feed, or JSON-LD on a page). */
export const JOBPOSTING_JSON_MAP: FieldMap = {
  externalId: 'identifier.value',
  title: 'title',
  companyName: 'hiringOrganization.name',
  companyWebsite: 'hiringOrganization.sameAs',
  companyLogoUrl: 'hiringOrganization.logo',
  description: 'description',
  city: 'jobLocation.address.addressLocality',
  region: 'jobLocation.address.addressRegion',
  country: 'jobLocation.address.addressCountry',
  workplaceType: 'jobLocationType',
  employmentType: 'employmentType',
  category: 'occupationalCategory',
  industry: 'industry',
  experienceText: 'experienceRequirements',
  educationText: 'educationRequirements.credentialCategory',
  salaryMin: 'baseSalary.value.minValue',
  salaryMax: 'baseSalary.value.maxValue',
  salaryCurrency: 'baseSalary.currency',
  salaryPeriod: 'baseSalary.value.unitText',
  skills: 'skills',
  postedAt: 'datePosted',
  expiresAt: 'validThrough',
  applyUrl: 'url',
  sourceUrl: 'url',
  openings: 'totalJobOpenings',
};

/** RSS 2.0 and Atom entries. */
export const RSS_MAP: FieldMap = {
  externalId: 'guid',
  title: 'title',
  description: 'description',
  sourceUrl: 'link',
  applyUrl: 'link',
  postedAt: 'pubDate',
  category: 'category',
  location: 'location',
};

export const ATOM_MAP: FieldMap = {
  externalId: 'id',
  title: 'title',
  description: 'content',
  sourceUrl: 'link/@href',
  applyUrl: 'link/@href',
  postedAt: 'published',
  updatedAt: 'updated',
  category: 'category/@term',
};

/**
 * SAP SuccessFactors careers-site XML feeds (free-routes §5.2): Indeed-style
 * elements in current versions, the older Career Site Builder names as
 * fallbacks.
 */
export const SUCCESSFACTORS_XML_MAP: FieldMap = {
  externalId: 'referencenumber||id||ReqId||requisitionId',
  title: 'title||JobTitle',
  companyName: 'company||CompanyName',
  sourceUrl: 'url||URL||link',
  applyUrl: 'applyurl||url||URL||link',
  description: 'description||JobDescription',
  location: 'location||Location',
  city: 'city||City',
  region: 'state||State',
  country: 'country||Country',
  postedAt: 'date||PostingDate||postedDate',
  expiresAt: 'expirationdate||ExpirationDate',
  employmentType: 'jobtype||JobType',
  category: 'category||Category',
  department: 'department||Department',
};

/** Zoho Recruit's "Request New Job Board" XML (free-routes §5.2). */
export const ZOHO_XML_MAP: FieldMap = {
  ...INDEED_XML_MAP,
  externalId: 'referencenumber||jobid||id',
  industry: 'industry',
  salaryText: 'salary',
  experienceText: 'experience||workexperience',
};

export const PRESETS: Record<string, FieldMap> = {
  indeed: INDEED_XML_MAP,
  successfactors: SUCCESSFACTORS_XML_MAP,
  zoho: ZOHO_XML_MAP,
  jobposting: JOBPOSTING_JSON_MAP,
  rss: RSS_MAP,
  atom: ATOM_MAP,
};
