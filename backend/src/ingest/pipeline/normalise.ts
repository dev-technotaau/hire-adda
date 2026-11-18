import crypto from 'crypto';
import { getDomain } from 'tldts';
import type { WorkMode } from '@prisma/client';
import type { ConnectorCapabilities, NormalisedJob, RawJob } from '../types';
import type { SourcePolicy } from '../policy/source-policy';
import {
  isIndiaJob,
  isIndiaLocationText,
  locationText,
  locationsInIndia,
} from '../geo/india-location';
import { placeLabel, resolveIndiaPlace, stateOf, type IndiaPlace } from '../geo/india-places';
import { detectAtsReference } from '../discovery/ats-fingerprints';
import { classify } from './classify';
import { inferIndiaPlace } from './infer-place';
import { levelForYears, parseExperience } from './experience';
import { sanitiseDescription } from './html';
import type { MappingEngine } from './mapping';
import { scrubPii } from './pii';
import { parseSalary } from './salary';
import { extractSkills, type SkillsDictionary } from './skills';
import { collapseWhitespace, decodeEntities, htmlToText, normaliseForMatch, toDate } from './text';

/**
 * The normalise stage: one RawJob to one NormalisedJob (master §6.3)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Cleans the title, maps the location to an Indian city and state (or
 * remote-India) through the mapping rules and the gazetteer, else through an
 * office code, the title or the description's "Location:" line, else keeps
 * the country alone ("India"; pipeline/infer-place), sanitises the
 * description to the allow-list and scrubs PII from it, reads salary and
 * experience without guessing, maps enum values through the rules and finds
 * skills. Items outside India are filtered here and only counted (the parse
 * stage's cheap filter).
 */

export interface NormaliseContext {
  sourceKey: string;
  capabilities: ConnectorCapabilities;
  policy: SourcePolicy;
  mapping: MappingEngine;
  skills: SkillsDictionary;
  /** What the board knows about its employer, for items that don't say */
  board?: {
    displayName?: string | null;
    primaryDomain?: string | null;
    careersUrl?: string | null;
  } | null;
}

export type NormaliseResult =
  | { ok: true; job: NormalisedJob }
  | { ok: false; code: string; message: string };

/** Hosts of ATSs, aggregators and job boards: never an employer's own domain. */
function isPlatformHost(url: string): boolean {
  if (detectAtsReference(url)) return true;
  const domain = getDomain(url) ?? '';
  return /^(workable|lever|ashbyhq|greenhouse|smartrecruiters|myworkdayjobs|myworkdaysite|personio|breezy|bamboohr|teamtailor|icims|successfactors|taleo|oraclecloud|zohorecruit|darwinbox|keka|jobvite|recruitee|applytojob|freshteam|jobs2web|adzuna|jooble|talent|careerjet|whatjobs|jobg8|google|linkedin|naukri|indeed|glassdoor)\.[a-z.]+$/.test(
    domain
  );
}

/** A stable id when the source has none: sha256(source|company|title|city|date). */
export function derivedExternalId(
  sourceKey: string,
  company: string,
  title: string,
  city: string,
  postedDate: string
): string {
  return crypto
    .createHash('sha256')
    .update(
      [
        sourceKey,
        normaliseForMatch(company),
        normaliseForMatch(title),
        normaliseForMatch(city),
        postedDate,
      ].join('|')
    )
    .digest('hex')
    .slice(0, 40);
}

/** Title case for a title written in capitals; short acronyms stay. */
function cleanTitle(raw: string): string {
  let title = collapseWhitespace(decodeEntities(raw.replace(/<[^>]+>/g, ' ')));
  title = title.replace(/^[\s\-–—|:•*]+|[\s\-–—|:•*]+$/g, '');
  const letters = title.replace(/[^A-Za-z]/g, '');
  if (letters.length > 6 && letters === letters.toUpperCase()) {
    title = title
      .toLowerCase()
      .split(' ')
      .map((word) => {
        const bare = word.replace(/[^a-z]/g, '');
        if (
          bare.length > 0 &&
          bare.length <= 3 &&
          /^[a-z]+$/.test(bare) &&
          !['and', 'the', 'for', 'of', 'in', 'to', 'at', 'on', 'or', 'a', 'an', 'with'].includes(
            bare
          )
        ) {
          return word.toUpperCase();
        }
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }
  return title.slice(0, 200);
}

function cleanCompany(raw: string | null | undefined): string {
  return collapseWhitespace(decodeEntities((raw ?? '').replace(/<[^>]+>/g, ' ')))
    .replace(/\s*\((?:hiring|we'?re hiring|careers)\)\s*$/i, '')
    .slice(0, 200);
}

/** The mapping rules' answer for one location text, if a rule matches it. */
function ruledPlace(mapping: MappingEngine, text: string): IndiaPlace | null {
  const hit = mapping.match('location', text);
  if (!hit) return null;
  const city = typeof hit.target.city === 'string' ? hit.target.city : null;
  const state = typeof hit.target.state === 'string' ? hit.target.state : null;
  if (!city && !state) return null;
  const resolved = resolveIndiaPlace(city ?? state ?? '');
  return {
    city,
    state: state ?? resolved?.state ?? null,
    latitude: resolved?.latitude ?? null,
    longitude: resolved?.longitude ?? null,
  };
}

const REMOTE_WORDS = /\b(remote|work\s+from\s+home|wfh|anywhere|distributed|pan[-\s]?india)\b/i;

/**
 * A workplace's name as shown before its city: none when it only repeats the
 * city, and without the city when it starts with it ("Mumbai, Kalina" is "Kalina").
 */
export function workplaceShown(site: string | null, city: string): string | null {
  if (!site) return null;
  const c = city.trim().toLowerCase();
  let shown = site.trim();
  if (c && shown.toLowerCase().startsWith(`${c}, `)) shown = shown.slice(c.length + 2).trim();
  return shown && shown.toLowerCase() !== c ? shown : null;
}

export function normaliseJob(raw: RawJob, ctx: NormaliseContext): NormaliseResult {
  const f = raw.fields;
  const flags = new Set<string>();

  // ── Title and company ──────────────────────────────────────────────
  const title = cleanTitle(f.title ?? '');
  if (!title) return { ok: false, code: 'MISSING_TITLE', message: 'The item has no title' };
  const companyName = cleanCompany(f.companyName) || cleanCompany(ctx.board?.displayName);
  if (!companyName) {
    return { ok: false, code: 'MISSING_COMPANY', message: 'The item names no company' };
  }

  // ── India and places ───────────────────────────────────────────────
  const locations = (f.locations ?? []).filter((l) => locationText(l));
  const texts = locations.map(locationText);
  if (!locationsInIndia(locations)) {
    return {
      ok: false,
      code: 'COUNTRY_NOT_IN',
      message: texts.length
        ? `Not in India: ${texts.join('; ').slice(0, 120)}`
        : 'No location given',
    };
  }

  const places: Array<{
    text: string;
    place: IndiaPlace | null;
    remote: boolean;
    /** The workplace within the city the source names (RawLocation.site, siteKey) */
    site: string | null;
    siteKey: string | null;
  }> = [];
  for (const loc of locations) {
    const text = locationText(loc);
    const inIndia =
      isIndiaLocationText(text) || (loc.country ? isIndiaJob({ countries: [loc.country] }) : false);
    if (!inIndia) continue;
    const remote = REMOTE_WORDS.test(text);
    let place = ruledPlace(ctx.mapping, loc.city ?? text) ?? ruledPlace(ctx.mapping, text);
    if (!place) {
      place =
        resolveIndiaPlace(text) ??
        resolveIndiaPlace([loc.city, loc.region].filter(Boolean).join(', '));
    }
    if (place && !place.state && loc.region) place.state = stateOf(loc.region);
    places.push({ text, place, remote, site: loc.site ?? null, siteKey: loc.siteKey ?? null });
  }
  const primary =
    places.find((p) => p.place?.city) ?? places.find((p) => p.place?.state) ?? places[0];
  const isRemote =
    f.remote === true ||
    /remote/i.test(f.workplaceType ?? '') ||
    (places.length > 0 && places.every((p) => p.remote && !p.place?.city));
  const primaryLabel = placeLabel(primary?.place ?? null);
  if (!primaryLabel && !isRemote) {
    flags.add('LOCATION_UNMAPPED');
  }
  const location = primaryLabel ?? (isRemote ? 'Remote (India)' : 'India');
  const additionalLocations = [
    ...new Set(
      places
        .filter((p) => p !== primary)
        .map((p) => placeLabel(p.place) ?? null)
        .filter((l): l is string => Boolean(l) && l !== location)
    ),
  ].slice(0, 20);

  // ── Description ────────────────────────────────────────────────────
  const isHtml = f.descriptionIsHtml !== false;
  const sanitised = sanitiseDescription(f.description ?? '', isHtml);
  const scrubbed = scrubPii(sanitised);
  if (scrubbed.scrubbed) flags.add('PII_SCRUBBED');
  const descriptionHtml = scrubbed.text;
  const descriptionText = htmlToText(descriptionHtml);
  const requirements = f.requirements
    ? scrubPii(sanitiseDescription(f.requirements, isHtml)).text || null
    : null;
  const benefits = f.benefits
    ? scrubPii(sanitiseDescription(f.benefits, isHtml)).text || null
    : null;
  if (requirements && /contact details removed/.test(requirements)) flags.add('PII_SCRUBBED');
  const snippetOnly = !ctx.capabilities.fullDescription || f.snippetOnly === true;
  if (snippetOnly) flags.add('SNIPPET_ONLY');
  // An official notice's fee is a fact: indexable, but never with JobPosting markup (§8).
  if (f.applicationFeeCharged) flags.add('FEE_MENTIONED');

  // ── A place the location fields didn't name (pipeline/infer-place) ──
  // An office code, the title or the description's "Location:" line; else
  // the job stays "India" (LOCATION_UNMAPPED, still shown). The derived id
  // below keeps the place as the fields gave it, so a job's id never moves.
  let place: IndiaPlace | null = primary?.place ?? null;
  let shownLocation = location;
  if (!place?.city && !place?.state && !isRemote) {
    const inferred = inferIndiaPlace({
      texts: places.map((p) => p.text),
      title,
      companyName,
      descriptionText,
    });
    if (inferred) {
      place = inferred.place;
      shownLocation = placeLabel(inferred.place) ?? location;
      flags.delete('LOCATION_UNMAPPED');
      flags.add(`LOCATION_FROM_${inferred.from.toUpperCase()}`);
    }
  }

  // ── The workplace within the city (a branch, an office) ────────────
  // Where the source names one for the job's own place: shown before the city
  // ("Dadar (East), Mumbai, Maharashtra"), and what tells one branch's opening
  // from another's with the same title and text (dedupe/resolve.ts; 18 Nov 2026).
  const fromPrimary = place !== null && place === primary?.place;
  const siteKey = fromPrimary ? (primary?.siteKey ?? null) : null;
  const site =
    fromPrimary && place?.city ? workplaceShown(primary?.site ?? null, place.city) : null;
  if (site) shownLocation = `${site}, ${shownLocation}`;

  // ── Classification, experience, salary, skills ─────────────────────
  const cls = classify(ctx.mapping, {
    title,
    employmentType: f.employmentType,
    workplaceType: f.workplaceType,
    remote: f.remote,
    locationTexts: texts,
    experienceLevel: f.experienceLevel,
    educationText: f.educationText,
    category: f.category,
    department: f.department,
    team: f.team,
  });
  const experience = parseExperience({
    experienceText: f.experienceText,
    requirements: requirements ? htmlToText(requirements) : null,
    description: descriptionText,
  });
  if (!experience.known) flags.add('EXPERIENCE_UNKNOWN');
  if (!cls.jobTypeKnown) flags.add('JOBTYPE_UNKNOWN');
  const experienceLevel =
    cls.experienceLevelFromSource ?? (experience.known ? levelForYears(experience.min) : null);

  const salary = parseSalary({
    min: f.salaryMin,
    max: f.salaryMax,
    currency: f.salaryCurrency,
    period: f.salaryPeriod,
    text: f.salaryText,
    predicted: f.salaryPredicted,
  });
  salary.flags.forEach((flag) => flags.add(flag));

  const skills = extractSkills(
    ctx.skills,
    [title, requirements ? htmlToText(requirements) : null, descriptionText],
    f.skills ?? []
  );

  // ── Dates ──────────────────────────────────────────────────────────
  const postedAt = toDate(f.postedAt ?? null);
  if (!postedAt) flags.add('POSTED_DATE_MISSING');
  const updatedAt = toDate(f.updatedAt ?? null);
  const expiresAt = toDate(f.expiresAt ?? null);

  // ── Links and the employer's own domain ────────────────────────────
  const applyUrl = (f.applyUrl ?? f.sourceUrl ?? '').trim();
  const sourceUrl = (f.sourceUrl ?? f.applyUrl ?? '').trim();
  const applyHost = (applyUrl && getDomain(applyUrl)) || '';
  let companyDomain: string | null = null;
  for (const candidate of [f.companyWebsite, ctx.board?.careersUrl]) {
    if (candidate && !isPlatformHost(candidate)) {
      companyDomain = getDomain(candidate) ?? null;
      if (companyDomain) break;
    }
  }
  companyDomain ??= ctx.board?.primaryDomain ?? null;

  const externalId =
    raw.externalId?.toString().trim().slice(0, 200) ||
    derivedExternalId(
      ctx.sourceKey,
      companyName,
      title,
      primary?.place?.city ?? location,
      postedAt ? postedAt.toISOString().slice(0, 10) : ''
    );

  const coords = place;
  const job: NormalisedJob = {
    externalId,
    title,
    companyName,
    companyDomain,
    companyWebsite: f.companyWebsite && !isPlatformHost(f.companyWebsite) ? f.companyWebsite : null,
    companyLogoUrl: f.companyLogoUrl ?? null,
    companyIndustry: f.companyIndustry ?? null,
    companySize: f.companySize ?? null,
    descriptionHtml,
    descriptionText,
    snippetOnly,
    requirements,
    benefits,
    location: shownLocation,
    city: place?.city ?? null,
    region: place?.state ?? null,
    country: 'IN',
    site,
    siteKey,
    additionalLocations,
    isRemote,
    workMode: (isRemote ? 'REMOTE' : cls.workMode) as WorkMode | null,
    latitude: coords?.latitude ?? null,
    longitude: coords?.longitude ?? null,
    jobType: cls.jobType,
    jobTypeKnown: cls.jobTypeKnown,
    experienceMin: experience.min,
    experienceMax: experience.max,
    experienceLevel,
    experienceKnown: experience.known,
    salaryMin: salary.salary?.min ?? null,
    salaryMax: salary.salary?.max ?? null,
    salaryType: salary.salary?.type ?? null,
    currency: salary.salary?.currency ?? 'INR',
    salaryDisclosed: Boolean(salary.salary),
    functionalArea: cls.functionalArea,
    department: cls.department,
    roleCategory: cls.roleCategory,
    industry: f.industry?.trim() || f.companyIndustry?.trim() || null,
    skills,
    educationRequired: cls.educationRequired,
    sourcePostedAt: postedAt?.toISOString() ?? null,
    sourceUpdatedAt: updatedAt?.toISOString() ?? null,
    sourceExpiresAt: expiresAt?.toISOString() ?? null,
    applyUrl,
    applyHost,
    sourceUrl,
    originalSource: f.originalSource?.trim() || null,
    isWalkIn: f.isWalkIn === true,
    walkInVenue: f.walkInVenue ? scrubPii(f.walkInVenue).text.slice(0, 500) : null,
    walkInStartDate: toDate(f.walkInStartDate ?? null)?.toISOString() ?? null,
    walkInEndDate: toDate(f.walkInEndDate ?? null)?.toISOString() ?? null,
    walkInTime: f.walkInTime?.slice(0, 100) ?? null,
    numberOfOpenings:
      typeof f.openings === 'number' && f.openings > 0
        ? Math.min(Math.round(f.openings), 10_000)
        : null,
    referenceCode: f.referenceCode?.slice(0, 100) ?? null,
    flags: [...flags],
    unmapped: {
      ...cls.unmapped,
      ...(flags.has('LOCATION_UNMAPPED') && texts.length ? { location: texts[0] } : {}),
    },
  };
  return { ok: true, job };
}
