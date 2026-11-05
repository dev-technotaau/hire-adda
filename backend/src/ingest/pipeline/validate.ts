import { JobSourceCategory } from '@prisma/client';
import type { NormalisedJob } from '../types';
import type { SourcePolicy } from '../policy/source-policy';
import { detectJobBoard } from '../discovery/ats-fingerprints';
import type { Blocklist } from './blocklist';
import { normaliseForMatch } from './text';

/**
 * The validate stage (master §6.3, §9.5, §10.5)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Required: a title, of any length (owner decision, 5 Nov 2026: "SDE" and a
 * 198-character Cisco title are real jobs; the normaliser turns away an item
 * with none), with no phone number or price in it;
 * a company that isn't a job board or blocklisted; a place in India (a city,
 * a state, remote, or the country alone); an HTTPS apply URL whose host isn't
 * deny-listed (rule L2);
 * for aggregator items, a declared original source that isn't a job board.
 * Then the source's own filters. Each failure has a code, counted on the run.
 * The age limit is checked where the record's history is known (a job
 * already live may age past it).
 */

export interface ValidationFailure {
  code: string;
  message: string;
  /** Filters are the source's choice: counted, and the record is not stored */
  filter?: boolean;
}

/**
 * Moves when the title checks change: the engine's TITLE_TOO_SHORT and
 * TITLE_TOO_LONG rejections are then decided again (pipeline/reconsider).
 * 1: no length limit (5 Nov 2026).
 */
export const TITLE_LENGTH_RULES_VERSION = 1;

function regexFrom(pattern: string | undefined): RegExp | null {
  if (!pattern) return null;
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

export function validateJob(
  job: NormalisedJob,
  ctx: {
    policy: SourcePolicy;
    category: JobSourceCategory;
    blocklist: Blocklist;
    boardKey?: string | null;
  }
): ValidationFailure | null {
  const { policy, blocklist } = ctx;

  // ── Title ──────────────────────────────────────────────────────────
  if (/(?:\+?91[\s-]?)?[6-9]\d{9}|contact details removed/i.test(job.title)) {
    return { code: 'TITLE_HAS_PHONE', message: 'The title contains a phone number' };
  }
  if (/(₹|rs\.?\s?)\s?\d|\b\d+\s?(k|lpa|lakhs?)\s*(\/|per)\s*(month|day|week)/i.test(job.title)) {
    return { code: 'TITLE_HAS_PRICE', message: 'The title advertises pay' };
  }

  // ── Company ────────────────────────────────────────────────────────
  if (!job.companyName) return { code: 'MISSING_COMPANY', message: 'No company' };
  for (const candidate of [job.companyDomain, job.companyWebsite]) {
    if (
      candidate &&
      detectJobBoard(candidate.startsWith('http') ? candidate : `https://${candidate}`)
    ) {
      return { code: 'COMPANY_IS_JOB_BOARD', message: `The company is a job board (${candidate})` };
    }
  }
  const companyBlock =
    blocklist.companyName(job.companyName) ?? blocklist.companyDomain(job.companyDomain);
  if (companyBlock) {
    return {
      code: companyBlock.type === 'EMPLOYER_OPT_OUT' ? 'EMPLOYER_OPTED_OUT' : 'COMPANY_BLOCKLISTED',
      message: companyBlock.reason,
    };
  }

  // ── Place ──────────────────────────────────────────────────────────
  // In India by now: the normaliser turns away a job it can't place there
  // (COUNTRY_NOT_IN). One with no city or state anywhere stays "India", shown
  // on India-wide lists and on no city's page (pipeline/infer-place).
  if (!job.location.trim() && !job.isRemote) {
    // Quote what the source sent, not the label made from it.
    const sent = job.unmapped.location?.trim() || job.location;
    return { code: 'LOCATION_UNRESOLVED', message: `No Indian city or state in "${sent}"` };
  }

  // ── Apply URL ──────────────────────────────────────────────────────
  if (!job.applyUrl) return { code: 'MISSING_APPLY_URL', message: 'No apply URL' };
  let apply: URL;
  try {
    apply = new URL(job.applyUrl);
  } catch {
    return { code: 'APPLY_URL_INVALID', message: 'The apply URL is not a valid URL' };
  }
  if (apply.protocol !== 'https:') {
    return { code: 'APPLY_URL_NOT_HTTPS', message: 'The apply URL is not HTTPS' };
  }
  const hostBlock = blocklist.applyHost(job.applyUrl);
  if (hostBlock) return { code: 'APPLY_HOST_DENIED', message: hostBlock.reason };
  if (detectJobBoard(job.applyUrl)) {
    return { code: 'APPLY_HOST_DENIED', message: 'The apply URL is on a job board (rule L2)' };
  }

  // ── Aggregators: the original source must be declared, and not a job board ─
  if (ctx.category === JobSourceCategory.AGGREGATOR) {
    if (!job.originalSource) {
      return {
        code: 'ORIGINAL_SOURCE_MISSING',
        message: 'The item does not name its original source',
      };
    }
    const declared = job.originalSource.includes('.') ? job.originalSource : null;
    if (
      (declared &&
        (blocklist.applyHost(declared) ||
          detectJobBoard(declared.startsWith('http') ? declared : `https://${declared}`))) ||
      /\b(naukri|linkedin|indeed|apna|foundit|monster|shine|timesjobs|glassdoor|internshala|workindia|hirist|iimjobs|jobhai|quikr)\b/i.test(
        job.originalSource
      )
    ) {
      return {
        code: 'ORIGINAL_SOURCE_DENIED',
        message: `Original source is a job board: ${job.originalSource}`,
      };
    }
  }

  // ── Blocklist: ids, boards, keywords ───────────────────────────────
  if (blocklist.externalId(job.externalId)) {
    return { code: 'EXTERNAL_ID_BLOCKLISTED', message: 'This job is blocklisted' };
  }
  if (blocklist.board(ctx.boardKey)) {
    return { code: 'BOARD_BLOCKLISTED', message: 'This board is blocklisted' };
  }
  const keyword = blocklist.keyword(job.title, job.descriptionText);
  if (keyword) return { code: 'KEYWORD_BLOCKLISTED', message: keyword.reason };

  // ── The source's filters ───────────────────────────────────────────
  const f = policy.filters;
  const filter = (code: string, message: string): ValidationFailure => ({
    code,
    message,
    filter: true,
  });
  const cityKey = normaliseForMatch(job.city ?? '');
  if (f.includeCities?.length && !f.includeCities.some((c) => normaliseForMatch(c) === cityKey)) {
    if (!(job.isRemote && f.remote !== 'exclude')) {
      return filter(
        'CITY_NOT_INCLUDED',
        `${job.city ?? job.location} is not in the source's cities`
      );
    }
  }
  if (f.excludeCities?.some((c) => normaliseForMatch(c) === cityKey)) {
    return filter('CITY_EXCLUDED', `${job.city} is excluded`);
  }
  if (f.remote === 'exclude' && job.isRemote) {
    return filter('REMOTE_EXCLUDED', 'Remote jobs are excluded');
  }
  if (f.remote === 'only' && !job.isRemote) {
    return filter('NOT_REMOTE', 'Only remote jobs are included');
  }
  if (
    f.includeCategories?.length &&
    (!job.functionalArea || !f.includeCategories.includes(job.functionalArea))
  ) {
    return filter(
      'CATEGORY_NOT_INCLUDED',
      `${job.functionalArea ?? 'Unmapped category'} is not included`
    );
  }
  if (job.functionalArea && f.excludeCategories?.includes(job.functionalArea)) {
    return filter('CATEGORY_EXCLUDED', `${job.functionalArea} is excluded`);
  }
  if (f.jobTypes?.length && job.jobTypeKnown && !f.jobTypes.includes(job.jobType)) {
    return filter('JOB_TYPE_EXCLUDED', `${job.jobType} is not included`);
  }
  const include = regexFrom(f.titleInclude);
  if (include && !include.test(job.title)) {
    return filter('TITLE_NOT_INCLUDED', 'The title does not match the include filter');
  }
  const exclude = regexFrom(f.titleExclude);
  if (exclude?.test(job.title)) {
    return filter('TITLE_EXCLUDED', 'The title matches the exclude filter');
  }
  const companyKey = normaliseForMatch(job.companyName);
  if (f.companyAllow?.length && !f.companyAllow.some((c) => normaliseForMatch(c) === companyKey)) {
    return filter('COMPANY_NOT_ALLOWED', `${job.companyName} is not on the allow list`);
  }
  if (f.companyDeny?.some((c) => normaliseForMatch(c) === companyKey)) {
    return filter('COMPANY_DENIED', `${job.companyName} is on the deny list`);
  }
  if (f.requireSalary && !job.salaryDisclosed) {
    return filter('SALARY_REQUIRED', 'The source requires a salary');
  }
  if (
    f.experienceMin !== undefined &&
    job.experienceKnown &&
    (job.experienceMax ?? job.experienceMin) < f.experienceMin
  ) {
    return filter('EXPERIENCE_BELOW_RANGE', 'Experience is below the source range');
  }
  if (f.experienceMax !== undefined && job.experienceKnown && job.experienceMin > f.experienceMax) {
    return filter('EXPERIENCE_ABOVE_RANGE', 'Experience is above the source range');
  }
  // Snippet sources are exempt from the description minimum (flagged instead).
  if (!job.snippetOnly && job.descriptionText.length < f.minDescriptionChars) {
    return {
      code: 'DESCRIPTION_TOO_SHORT',
      message: `The description is ${job.descriptionText.length} characters; the minimum is ${f.minDescriptionChars}`,
    };
  }
  return null;
}

/** Whether a new record is within the source's admission age. */
export function withinMaxAge(
  postedAt: Date | null,
  firstSeenAt: Date,
  maxAgeDays: number,
  now = new Date()
): boolean {
  const reference = postedAt ?? firstSeenAt;
  return now.getTime() - reference.getTime() <= maxAgeDays * 86_400_000;
}
