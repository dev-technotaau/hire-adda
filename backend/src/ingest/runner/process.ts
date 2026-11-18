import type { Prisma } from '@prisma/client';
import {
  CompanyClaimStatus,
  ExternalJobAction,
  JobSourceCategory,
  ExternalJobChangeType,
  ExternalJobState,
  JobPublishMode,
  type ExternalJobLink,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import type { NormalisedJob, RawJob } from '../types';
import { normaliseJob, type NormaliseContext } from '../pipeline/normalise';
import { validateJob, withinMaxAge } from '../pipeline/validate';
import {
  moderateJob,
  officialNotice,
  qualityScore,
  type ModerationOutcome,
} from '../pipeline/moderate';
import {
  atsJobIdentity,
  canonicalApplyUrl,
  companyNameKey,
  descriptionKey,
  jobFingerprint,
  simhash,
  simhashBands,
} from '../pipeline/dedupe-keys';
import { resolveCompany, type CompanyResolution } from '../companies/resolve';
import { findDuplicates, precedenceOf, upsertCluster, type DedupeVerdict } from '../dedupe/resolve';
import { CapTracker, type GateReason } from '../persist/caps';
import { contentHash, recordFlags } from '../persist/job-data';
import {
  ExternalCloseReason,
  addVersion,
  closeRecord,
  isReopenable,
  observeListLag,
  publishRecord,
  republishRecord,
  type ReopenSighting,
} from '../persist/lifecycle';
import { reopenBudget, ttlHorizon } from '../policy/source-policy';
import { companyForPublish } from '../warehouse/actions';
import { publishedOverCheck } from '../warehouse/published-over';
import { admitSeoMode } from '../seo/ramp';
import { ingestItemsTotal } from '../metrics';
import type { IssueCollector } from './issues';
import { consentedCompanyIdFor, type RunContext } from './context';

/**
 * The pipeline for one run, a batch at a time (master §6.3; free §3.4, §3.14)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Each item is normalised, then:
 *   - unchanged (same content hash): only marked seen, with coarse
 *     last-seen and TTL writes;
 *   - new or changed and not live: validated, its company resolved,
 *     de-duplicated and moderated, and stored in the warehouse in the state
 *     that decides (REJECTED, QUARANTINED, DUPLICATE, SUPPRESSED, STAGED) or
 *     published, per the publish mode and the caps;
 *   - changed and live: stored, and the change held as pending until the
 *     run ends. The run's end applies them all at once, unless the run would
 *     change or close an unusual share of live jobs, in which case it waits
 *     for a super-admin (SUSPECT; free-routes §3.15).
 * A dry run stores nothing and collects a preview instead.
 */

export interface RunCounters {
  fetched: number;
  parsed: number;
  created: number;
  updated: number;
  unchanged: number;
  published: number;
  held: number;
  staged: number;
  quarantined: number;
  rejected: number;
  duplicates: number;
  suppressed: number;
  closed: number;
  reopened: number;
  /** Changes to live jobs waiting for the run's end */
  liveChanges: number;
}

/** What a pending change to a live record does when the run is applied. */
export type PendingPatch =
  | { action: 'apply'; companyId?: string | null }
  | { action: 'suppress'; reason: string }
  | { action: 'quarantine'; reason: string }
  | { action: 'reopen'; sightings: number; apply: boolean }
  | { action: 'close'; reason: string };

export interface PreviewItem {
  externalId: string;
  title: string;
  company: string;
  location: string;
  outcome: string;
  reason?: string;
}

const LIVE: ExternalJobState[] = [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP];
/**
 * Records not live that a complete run still closes when they go missing
 * (runner/finalize.ts OPEN_STATES): one the source still lists counts as seen.
 */
const LISTED_NOT_LIVE: ExternalJobState[] = [
  ExternalJobState.STAGED,
  ExternalJobState.QUARANTINED,
  ExternalJobState.HELD,
  ExternalJobState.DUPLICATE,
  ExternalJobState.REJECTED,
];
/** Last-seen is written at most this often for an unchanged record. */
const SEEN_WRITE_EVERY_MS = 30 * 60_000;
const TTL_ROLL_WITHIN_MS = 48 * 60 * 60_000;

/** The decision for a record that isn't live. */
interface Decision {
  state: ExternalJobState | 'PUBLISH';
  reason?: string;
  company: CompanyResolution;
  verdict: DedupeVerdict | null;
  moderation: ModerationOutcome | null;
  keys: {
    atsIdentity: string | null;
    canonicalApplyUrl: string | null;
    fingerprint: string;
    simhash: bigint | null;
    simhashBands: string[];
  };
}

/** A record rejected by a check, with what it was worth all the same. */
interface Rejection {
  rejected: string;
  message: string;
  qualityScore: number;
  scamScore?: number;
}

export class ItemProcessor {
  readonly seen = new Set<string>();
  /** Items in scope: in India and passing the source's filters */
  inScope = 0;
  freshInScope = 0;
  readonly counters: RunCounters = {
    fetched: 0,
    parsed: 0,
    created: 0,
    updated: 0,
    unchanged: 0,
    published: 0,
    held: 0,
    staged: 0,
    quarantined: 0,
    rejected: 0,
    duplicates: 0,
    suppressed: 0,
    closed: 0,
    reopened: 0,
    liveChanges: 0,
  };
  readonly preview: PreviewItem[] = [];
  /**
   * Items left out without an issue row (outside India, the source's filters,
   * too old), named for a push partner's answer; `droppedParsed` counts those
   * that had parsed.
   */
  readonly dropped: Array<{ externalId: string; code: string; message: string }> = [];
  droppedParsed = 0;
  /** Ids this run has taken: a feed that lists a job twice keeps the first */
  private readonly taken = new Set<string>();
  readonly unmappedCounts: Record<string, Record<string, number>> = {};
  private caps!: CapTracker;
  /**
   * Closures by a rule (age, deadline) this run may still undo; init sets it
   * (reopenBudget). Raising the hard maximum age on 17 Nov 2026 would have
   * reopened up to twice a board's live jobs at once: the rest come back at
   * the next runs, still listed.
   */
  private ruleReopensLeft = Number.POSITIVE_INFINITY;
  private readonly nctx: NormaliseContext;
  private readonly now = new Date();

  constructor(
    private readonly ctx: RunContext,
    private readonly issues: IssueCollector,
    private readonly dryRun: boolean
  ) {
    this.nctx = {
      sourceKey: ctx.source.key,
      capabilities: ctx.capabilities,
      policy: ctx.policy,
      mapping: ctx.mapping,
      skills: ctx.skills,
      board: ctx.board
        ? {
            displayName: ctx.board.displayName,
            primaryDomain: ctx.board.primaryDomain,
            careersUrl: ctx.board.careersUrl,
          }
        : null,
    };
  }

  async init(): Promise<void> {
    this.caps = await CapTracker.load({
      settings: this.ctx.settings,
      policy: this.ctx.policy,
      sourceId: this.ctx.source.id,
    });
    const live = await prisma.externalJobLink.count({
      where: {
        sourceId: this.ctx.source.id,
        ...(this.ctx.board ? { boardId: this.ctx.board.id } : {}),
        state: { in: LIVE },
      },
    });
    this.ruleReopensLeft = reopenBudget(live, this.ctx.policy.expiry.massChangeSharePct);
  }

  /**
   * Whether a closed record comes back at this sighting (isReopenable): a
   * closure by a rule only within the run's budget (reopenBudget).
   */
  private mayReopen(link: ExternalJobLink, job: NormalisedJob): boolean {
    if (!isReopenable(link, this.sighting(job, link))) return false;
    const byRule =
      link.closedReason === ExternalCloseReason.MAX_AGE ||
      link.closedReason === ExternalCloseReason.DEADLINE;
    if (!byRule) return true;
    if (this.ruleReopensLeft <= 0) return false;
    this.ruleReopensLeft--;
    return true;
  }

  private count(outcome: string): void {
    ingestItemsTotal.inc({ source: this.ctx.source.key, outcome });
  }

  private noteDropped(externalId: string, code: string, message: string, parsed: boolean): void {
    if (parsed) this.droppedParsed++;
    if (this.dropped.length < 5_000) this.dropped.push({ externalId, code, message });
  }

  private notePreview(
    job: NormalisedJob | null,
    raw: RawJob,
    outcome: string,
    reason?: string
  ): void {
    if (!this.dryRun || this.preview.length >= 200) return;
    this.preview.push({
      externalId: job?.externalId ?? raw.externalId ?? '',
      title: job?.title ?? raw.fields.title ?? '',
      company: job?.companyName ?? raw.fields.companyName ?? '',
      location: job?.location ?? '',
      outcome,
      reason,
    });
  }

  /** Process one batch of raw items (up to 200). */
  async processBatch(raws: RawJob[]): Promise<void> {
    const listed = raws.filter((raw) => raw.listedOnly);
    if (listed.length) await this.keepListed(listed);
    const prepared: Array<{ raw: RawJob; job: NormalisedJob }> = [];
    for (const raw of raws) {
      if (raw.listedOnly) continue;
      this.counters.fetched++;
      const result = normaliseJob(raw, this.nctx);
      if (!result.ok) {
        // Out of scope (another country) is counted only; a broken item is an issue.
        if (result.code === 'COUNTRY_NOT_IN') {
          this.issues.count(result.code);
          this.noteDropped(raw.externalId ?? '', result.code, result.message, false);
        } else {
          this.issues.add({
            stage: 'PARSE',
            code: result.code,
            message: result.message,
            externalId: raw.externalId,
            excerpt: JSON.stringify(raw.fields).slice(0, 1000),
          });
        }
        this.count('filtered');
        this.notePreview(null, raw, 'FILTERED', result.code);
        continue;
      }
      // Saving the repeat would break the one-record-per-id rule, and a run
      // with save errors never closes what left the feed
      if (this.taken.has(result.job.externalId)) {
        this.issues.count('DUPLICATE_IN_FEED');
        this.noteDropped(
          result.job.externalId,
          'DUPLICATE_IN_FEED',
          'The same job is listed more than once; the first is kept',
          false
        );
        this.count('repeated');
        this.notePreview(result.job, raw, 'FILTERED', 'DUPLICATE_IN_FEED');
        continue;
      }
      this.taken.add(result.job.externalId);
      this.counters.parsed++;
      for (const [field, value] of Object.entries(result.job.unmapped)) {
        const bucket = (this.unmappedCounts[field] ??= {});
        bucket[value] = (bucket[value] ?? 0) + 1;
      }
      prepared.push({ raw, job: result.job });
    }
    if (prepared.length === 0) return;

    const byId = await this.recordsFor(
      prepared.map(({ raw, job }) => ({ externalId: job.externalId, former: raw.formerExternalId }))
    );

    for (const { raw, job } of prepared) {
      try {
        await this.handle(raw, job, byId.get(job.externalId));
      } catch (err) {
        this.issues.add({
          stage: 'PERSIST',
          code: 'PERSIST_FAILED',
          severity: 'ERROR',
          message: err instanceof Error ? err.message : String(err),
          externalId: job.externalId,
        });
        logger.warn('Ingest item failed', {
          source: this.ctx.source.key,
          externalId: job.externalId,
          err: err instanceof Error ? err.message : err,
        });
      }
    }
  }

  /**
   * The records these jobs are stored under, by the job's id. A job a record
   * of this run's board holds under its former id (RawJob.formerExternalId)
   * gets that record, moved to the new id, so the board goes on where it left
   * off: Oracle's ids took their board on 18 Nov 2026, and its records move as
   * each board's runs see their jobs (a migration would have moved them before
   * the live worker's last runs). Another board's record under the former id
   * is left for its own board.
   */
  private async recordsFor(
    items: Array<{ externalId: string; former?: string }>
  ): Promise<Map<string, ExternalJobLink>> {
    const ids = new Set<string>();
    for (const { externalId, former } of items) {
      ids.add(externalId);
      if (former) ids.add(former);
    }
    const links = ids.size
      ? await prisma.externalJobLink.findMany({
          where: { sourceId: this.ctx.source.id, externalId: { in: [...ids] } },
        })
      : [];
    const byId = new Map(links.map((l) => [l.externalId, l]));
    const found = new Map<string, ExternalJobLink>();
    for (const { externalId, former } of items) {
      const current = byId.get(externalId);
      if (current) {
        found.set(externalId, current);
        continue;
      }
      const old = former ? byId.get(former) : undefined;
      if (!old || old.boardId !== (this.ctx.board?.id ?? null)) continue;
      byId.delete(old.externalId);
      if (this.dryRun) {
        found.set(externalId, old);
        continue;
      }
      try {
        await prisma.externalJobLink.update({ where: { id: old.id }, data: { externalId } });
        found.set(externalId, { ...old, externalId });
      } catch (err) {
        this.issues.add({
          stage: 'PERSIST',
          code: 'PERSIST_FAILED',
          severity: 'ERROR',
          message: `Moving the record to its new id failed: ${err instanceof Error ? err.message : String(err)}`,
          externalId,
        });
      }
    }
    return found;
  }

  /**
   * Jobs the source still lists whose details weren't read this run
   * (RawJob.listedOnly). A live record of this run's board is kept as seen,
   * just as an unchanged read would keep it: last seen, its time-to-live
   * rolled. A record not live that a complete run would close when missing
   * (staged, held, a hidden copy, a rejection) is kept as seen and left as it
   * is. Any other id is passed over: the connector reads the details of jobs
   * it holds no such record of, and the next read applies everything else
   * (edits, filters, closing).
   */
  private async keepListed(raws: RawJob[]): Promise<void> {
    const byId = await this.recordsFor(
      raws.flatMap((raw) =>
        raw.externalId ? [{ externalId: raw.externalId, former: raw.formerExternalId }] : []
      )
    );
    for (const raw of raws) {
      this.counters.fetched++;
      const link = raw.externalId ? byId.get(raw.externalId) : undefined;
      const job = (link?.normalised ?? null) as unknown as NormalisedJob | null;
      const live = Boolean(link && LIVE.includes(link.state));
      if (
        !link ||
        !job ||
        !(live || LISTED_NOT_LIVE.includes(link.state)) ||
        link.boardId !== (this.ctx.board?.id ?? null) ||
        this.taken.has(link.externalId)
      ) {
        this.count('listed');
        continue;
      }
      // Filters or the blocklist changed since its last read: its next read decides
      const failed = validateJob(job, {
        policy: this.ctx.policy,
        category: this.ctx.source.category,
        blocklist: this.ctx.blocklist,
        boardKey: this.ctx.board?.boardKey,
      });
      if (failed) {
        this.count('listed');
        continue;
      }
      this.taken.add(link.externalId);
      this.counters.parsed++;
      this.seen.add(link.externalId);
      this.inScope++;
      if (
        job.sourcePostedAt &&
        withinMaxAge(
          new Date(job.sourcePostedAt),
          this.now,
          this.ctx.policy.expiry.maxAgeDays,
          this.now
        )
      ) {
        this.freshInScope++;
      }
      if (this.dryRun) {
        this.counters.unchanged++;
        this.notePreview(job, raw, 'UNCHANGED');
        continue;
      }
      try {
        if (live) await this.touch(link, job);
        else {
          this.counters.unchanged++;
          this.count('unchanged');
          if (link.missingRuns > 0) {
            await prisma.externalJobLink.update({
              where: { id: link.id },
              data: { missingRuns: 0 },
            });
          }
        }
      } catch (err) {
        this.issues.add({
          stage: 'PERSIST',
          code: 'PERSIST_FAILED',
          severity: 'ERROR',
          message: err instanceof Error ? err.message : String(err),
          externalId: link.externalId,
        });
      }
    }
  }

  private async handle(
    raw: RawJob,
    job: NormalisedJob,
    link: ExternalJobLink | undefined
  ): Promise<void> {
    // A source's own filters decide the scope; an item outside it isn't "seen".
    const filtered = validateJob(job, {
      policy: this.ctx.policy,
      category: this.ctx.source.category,
      blocklist: this.ctx.blocklist,
      boardKey: this.ctx.board?.boardKey,
    });
    if (filtered?.filter) {
      this.issues.count(filtered.code);
      this.noteDropped(job.externalId, filtered.code, filtered.message, true);
      this.count('filtered');
      this.notePreview(job, raw, 'FILTERED', filtered.code);
      return;
    }
    // Another board's record under this id is never written over, as
    // keepListed() never counts it. Ids unique only per employer made one
    // record of two employers' jobs that each board's run rewrote: Oracle's
    // requisition numbers until 18 Nov 2026 (connectors/partners.ts
    // oracleJobKey), and a few Workday ones.
    if (link?.boardId && this.ctx.board && link.boardId !== this.ctx.board.id) {
      this.issues.count('ID_OF_ANOTHER_BOARD');
      this.noteDropped(
        job.externalId,
        'ID_OF_ANOTHER_BOARD',
        "Another board's job has this id; it is left as it is",
        true
      );
      this.count('filtered');
      this.notePreview(job, raw, 'FILTERED', 'ID_OF_ANOTHER_BOARD');
      return;
    }
    this.seen.add(job.externalId);
    this.inScope++;
    if (
      job.sourcePostedAt &&
      withinMaxAge(
        new Date(job.sourcePostedAt),
        this.now,
        this.ctx.policy.expiry.maxAgeDays,
        this.now
      )
    ) {
      this.freshInScope++;
    }

    // An explicit close (a push close, a status column): the job leaves.
    if (raw.fields.closed) {
      this.seen.delete(job.externalId);
      if (!link) return;
      if (LIVE.includes(link.state)) {
        await this.pend(link, { action: 'close', reason: ExternalCloseReason.SOURCE_CLOSED });
      }
      return;
    }

    if (this.dryRun) {
      await this.previewDecision(raw, job, link);
      return;
    }
    if (link?.state === ExternalJobState.PURGED) {
      this.counters.unchanged++;
      return;
    }
    const hash = contentHash(job);
    if (link && link.contentHash === hash && link.normalised) {
      await this.touch(link, job);
      return;
    }
    if (link) await this.update(raw, job, hash, link);
    else await this.create(raw, job, hash);
  }

  // ── Decisions ─────────────────────────────────────────────────────

  /**
   * A government notice whose link is on the source's allow-list of official
   * domains (free-routes §8). null: not a government source.
   */
  private officialHost(job: NormalisedJob): boolean | null {
    return officialNotice(this.ctx.source, job.applyHost);
  }

  private consentedCompanyId(): string | null {
    return consentedCompanyIdFor(this.ctx.source, this.ctx.board);
  }

  /** Validate, resolve, dedupe and moderate a record that isn't live. */
  private async decide(
    job: NormalisedJob,
    link: ExternalJobLink | undefined
  ): Promise<Decision | Rejection> {
    const failure = validateJob(job, {
      policy: this.ctx.policy,
      category: this.ctx.source.category,
      blocklist: this.ctx.blocklist,
      boardKey: this.ctx.board?.boardKey,
    });
    // Scored all the same: a rejected record shows what it is worth, and keeps
    // that score should a person publish it.
    if (failure) {
      return { rejected: failure.code, message: failure.message, qualityScore: qualityScore(job) };
    }

    // A board the employer connected ("Connect your ATS", consent): its jobs
    // are that employer's own, whatever name the feed gives (§5.3).
    const consented = this.consentedCompanyId();
    const company: CompanyResolution = consented
      ? {
          kind: 'existing',
          companyId: consented,
          claimStatus: CompanyClaimStatus.OWNED,
          owned: true,
          matchedBy: 'SOURCE_REF',
        }
      : await resolveCompany({
          sourceKey: this.ctx.source.key,
          boardKey: this.ctx.board?.boardKey ?? null,
          name: job.companyName,
          domain: job.companyDomain,
        });
    const companyKey =
      company.kind === 'existing' ? company.companyId : companyNameKey(job.companyName);
    const hash = simhash(job.descriptionText);
    const keys = {
      atsIdentity: atsJobIdentity(job.applyUrl) ?? atsJobIdentity(job.sourceUrl),
      canonicalApplyUrl: canonicalApplyUrl(job.applyUrl),
      fingerprint: jobFingerprint(companyKey, job.title, job.city ?? job.region),
      simhash: hash,
      simhashBands: simhashBands(hash),
    };

    const official = this.officialHost(job);
    // Government notices: only allow-listed official domains, as source and apply destination (§8).
    if (official === false) {
      return {
        rejected: 'OFFICIAL_DOMAIN_REQUIRED',
        message: 'The notice must link to an allow-listed official domain',
        qualityScore: qualityScore(job),
      };
    }
    const moderation = moderateJob(job, this.ctx.policy, { official: official === true });
    // What moderation noticed (a fee in an official notice) stays on the record.
    for (const flag of moderation.flags) if (!job.flags.includes(flag)) job.flags.push(flag);
    if (moderation.verdict === 'reject') {
      return {
        rejected: moderation.rejectCode ?? 'SCAM',
        message: moderation.hits.map((h) => h.rule).join(', '),
        qualityScore: moderation.qualityScore,
        scamScore: moderation.scamScore,
      };
    }

    const base = { company, moderation, keys };
    // A registered employer's company: its external jobs are a sales lead.
    if (
      company.kind === 'existing' &&
      company.owned &&
      company.companyId !== this.consentedCompanyId()
    ) {
      return {
        ...base,
        state: ExternalJobState.SUPPRESSED,
        reason: ExternalCloseReason.NATIVE_EMPLOYER,
        verdict: null,
      };
    }

    const verdict = await findDuplicates({
      linkId: link?.id ?? null,
      sourceId: this.ctx.source.id,
      boardId: this.ctx.board?.id ?? null,
      externalId: job.externalId,
      descriptionKey: descriptionKey(job.descriptionText),
      precedence: precedenceOf({
        category: this.ctx.source.category,
        legalBasis: this.ctx.source.legalBasis,
        boardLegalBasis: this.ctx.board?.legalBasis,
      }),
      descriptionLength: job.descriptionText.length,
      firstSeenAt: link?.firstSeenAt ?? this.now,
      ...keys,
      companyId: company.kind === 'existing' ? company.companyId : null,
      companyName: job.companyName,
      title: job.title,
      city: job.city,
      siteKey: job.siteKey ?? null,
      postedAt: job.sourcePostedAt ? new Date(job.sourcePostedAt) : null,
    });
    if (verdict.templateSpam) {
      return { ...base, verdict, state: ExternalJobState.QUARANTINED, reason: 'TEMPLATE_SPAM' };
    }
    if (verdict.winner) {
      return {
        ...base,
        verdict,
        state: ExternalJobState.DUPLICATE,
        reason: verdict.winner.matchType,
      };
    }
    if (moderation.verdict === 'quarantine') {
      return {
        ...base,
        verdict,
        state: ExternalJobState.QUARANTINED,
        reason: moderation.hits.map((h) => h.rule).join(', '),
      };
    }
    if (company.kind === 'review') {
      return { ...base, verdict, state: ExternalJobState.STAGED, reason: 'COMPANY_REVIEW' };
    }
    if (moderation.qualityScore < this.ctx.policy.quality.minQualityScore) {
      return { ...base, verdict, state: ExternalJobState.STAGED, reason: 'LOW_QUALITY' };
    }
    // A government notice always waits for a second person (§8).
    if (this.ctx.source.category === JobSourceCategory.GOVERNMENT) {
      return { ...base, verdict, state: ExternalJobState.STAGED, reason: 'SECOND_CHECK' };
    }
    if (this.ctx.publishMode !== JobPublishMode.AUTO_PUBLISH) {
      return { ...base, verdict, state: ExternalJobState.STAGED, reason: this.ctx.publishMode };
    }
    const gate: GateReason | null = await this.caps.gate({
      sourceId: this.ctx.source.id,
      externalId: job.externalId,
      boardId: this.ctx.board?.id ?? null,
      companyId: company.kind === 'existing' ? company.companyId : null,
      city: job.city,
      functionalArea: job.functionalArea,
      pinned: link?.pinned ?? false,
    });
    if (gate) return { ...base, verdict, state: ExternalJobState.STAGED, reason: gate };
    return { ...base, verdict, state: 'PUBLISH' };
  }

  private ttlFor(job: NormalisedJob, firstSeenAt: Date): Date {
    return ttlHorizon({
      postedAt: job.sourcePostedAt ? new Date(job.sourcePostedAt) : null,
      firstSeenAt,
      deadline: job.sourceExpiresAt ? new Date(job.sourceExpiresAt) : null,
      expiry: this.ctx.policy.expiry,
      now: this.now,
    });
  }

  /** What this sighting says about a closed record's age and deadline (isReopenable). */
  private sighting(job: NormalisedJob, link: ExternalJobLink): ReopenSighting {
    return {
      ttlExpiresAt: this.ttlFor(job, link.firstSeenAt),
      sourceExpiresAt: job.sourceExpiresAt ? new Date(job.sourceExpiresAt) : null,
    };
  }

  /** The warehouse columns that mirror the normalised job. */
  private recordFields(raw: RawJob, job: NormalisedJob, hash: string) {
    return {
      title: job.title.slice(0, 300),
      companyName: job.companyName.slice(0, 300),
      locationText: job.location.slice(0, 300),
      city: job.city,
      region: job.region,
      functionalArea: job.functionalArea,
      isRemote: job.isRemote,
      sourceUrl: (job.sourceUrl || job.applyUrl).slice(0, 2000),
      applyUrl: job.applyUrl.slice(0, 2000),
      applyHost: job.applyHost,
      contentHash: hash,
      flags: recordFlags(job),
      // The item as fetched and the fields the connector read from it, so a
      // record can be processed again when the rules change.
      rawPayload: { item: raw.raw, fields: raw.fields } as unknown as Prisma.InputJsonValue,
      normalised: job as unknown as Prisma.InputJsonValue,
      rawDroppedAt: null,
      sourcePostedAt: job.sourcePostedAt ? new Date(job.sourcePostedAt) : null,
      sourceExpiresAt: job.sourceExpiresAt ? new Date(job.sourceExpiresAt) : null,
      lastSeenAt: this.now,
      lastSeenRunId: this.ctx.run.id,
      lastChangedAt: this.now,
      missingRuns: 0,
    };
  }

  private decisionColumns(d: Decision) {
    return {
      companyId: d.company.kind === 'existing' ? d.company.companyId : null,
      atsIdentity: d.keys.atsIdentity,
      canonicalApplyUrl: d.keys.canonicalApplyUrl,
      fingerprint: d.keys.fingerprint,
      simhash: d.keys.simhash,
      simhashBands: d.keys.simhashBands,
      qualityScore: d.moderation?.qualityScore ?? 0,
      scamScore: d.moderation?.scamScore ?? 0,
      duplicateOfId: d.verdict?.winner?.jobPostId ?? null,
      decisions: {
        stagedReason: d.state === ExternalJobState.STAGED ? d.reason : undefined,
        reason: d.reason,
        scamRules:
          d.moderation?.hits.map((h) => ({ rule: h.rule, score: h.score, evidence: h.evidence })) ??
          [],
        keywordTerms: d.moderation?.keywordTerms ?? [],
        dedupe: d.verdict
          ? d.verdict.matches.map((m) => ({
              kind: m.kind,
              key: m.key,
              matchType: m.matchType,
              state: m.state,
            }))
          : [],
        companyReview: d.company.kind === 'review' ? d.company.candidates : undefined,
        decidedAt: this.now.toISOString(),
      } as Prisma.InputJsonValue,
      rejectCode: null,
    };
  }

  private tally(state: ExternalJobState | 'PUBLISH'): void {
    switch (state) {
      case ExternalJobState.STAGED:
        this.counters.staged++;
        break;
      case ExternalJobState.QUARANTINED:
        this.counters.quarantined++;
        break;
      case ExternalJobState.DUPLICATE:
        this.counters.duplicates++;
        break;
      case ExternalJobState.SUPPRESSED:
        this.counters.suppressed++;
        break;
      case ExternalJobState.REJECTED:
        this.counters.rejected++;
        break;
      default:
        break;
    }
    this.count(String(state).toLowerCase());
  }

  // ── New records ───────────────────────────────────────────────────

  private async create(raw: RawJob, job: NormalisedJob, hash: string): Promise<void> {
    const postedAt = job.sourcePostedAt ? new Date(job.sourcePostedAt) : null;
    if (!withinMaxAge(postedAt, this.now, this.ctx.policy.expiry.maxAgeDays, this.now)) {
      this.issues.count('TOO_OLD');
      this.noteDropped(
        job.externalId,
        'TOO_OLD',
        `Posted more than ${this.ctx.policy.expiry.maxAgeDays} days ago`,
        true
      );
      this.seen.delete(job.externalId);
      this.count('filtered');
      return;
    }
    this.counters.created++;
    const decision = await this.decide(job, undefined);
    const fields = this.recordFields(raw, job, hash);
    const ttl = this.ttlFor(job, this.now);

    if ('rejected' in decision) {
      this.issues.add({
        stage: 'VALIDATE',
        code: decision.rejected,
        message: decision.message,
        externalId: job.externalId,
      });
      await prisma.$transaction(async (tx) => {
        const created = await tx.externalJobLink.create({
          data: {
            ...fields,
            sourceId: this.ctx.source.id,
            boardId: this.ctx.board?.id ?? null,
            externalId: job.externalId,
            state: ExternalJobState.REJECTED,
            rejectCode: decision.rejected,
            qualityScore: decision.qualityScore,
            scamScore: decision.scamScore ?? 0,
            fingerprint: jobFingerprint(companyNameKey(job.companyName), job.title, job.city),
            ttlExpiresAt: ttl,
            changeType: ExternalJobChangeType.NEW,
            version: 0,
          },
          select: { id: true, version: true },
        });
        await addVersion(tx, created, {
          changeType: ExternalJobChangeType.NEW,
          action: ExternalJobAction.REJECTED,
          runId: this.ctx.run.id,
          contentHash: hash,
          note: decision.rejected,
        });
      });
      this.tally(ExternalJobState.REJECTED);
      return;
    }

    const state = decision.state === 'PUBLISH' ? ExternalJobState.STAGED : decision.state;
    const link = await prisma.$transaction(async (tx) => {
      const created = await tx.externalJobLink.create({
        data: {
          ...fields,
          ...this.decisionColumns(decision),
          sourceId: this.ctx.source.id,
          boardId: this.ctx.board?.id ?? null,
          externalId: job.externalId,
          state,
          hiddenReason: state === ExternalJobState.SUPPRESSED ? decision.reason : null,
          ttlExpiresAt: ttl,
          changeType: ExternalJobChangeType.NEW,
          version: 0,
        },
      });
      await addVersion(tx, created, {
        changeType: ExternalJobChangeType.NEW,
        action:
          decision.state === 'PUBLISH'
            ? ExternalJobAction.STAGED
            : (state as unknown as ExternalJobAction),
        runId: this.ctx.run.id,
        contentHash: hash,
        note: decision.reason,
      });
      return created;
    });
    if (decision.verdict?.matches.length) {
      const clusterId = await upsertCluster({
        subjectLinkId: link.id,
        verdict: decision.verdict,
        canonical: decision.verdict.winner
          ? { linkId: decision.verdict.winner.linkId, jobPostId: decision.verdict.winner.jobPostId }
          : { linkId: link.id, jobPostId: null },
      });
      if (clusterId) link.clusterId = clusterId;
    }
    if (decision.state === 'PUBLISH') await this.publish(link, job, decision);
    else this.tally(state);
  }

  /** Publish a record that passed every gate, and demote the copies it beats. */
  private async publish(
    link: ExternalJobLink,
    job: NormalisedJob,
    decision: Decision
  ): Promise<void> {
    const company = await companyForPublish({
      link: {
        ...link,
        companyId: decision.company.kind === 'existing' ? decision.company.companyId : null,
      },
      job,
      sourceKey: this.ctx.source.key,
      boardKey: this.ctx.board?.boardKey ?? null,
      allowLogo: this.ctx.policy.permissions.allowLogo && this.ctx.fields.logo,
      consentedCompanyId: this.consentedCompanyId(),
    });
    if ('blocked' in company) {
      await prisma.externalJobLink.update({
        where: { id: link.id },
        data: {
          decisions: {
            ...(link.decisions as object),
            stagedReason: 'COMPANY_REVIEW',
            reason: company.blocked,
          },
        },
      });
      this.tally(ExternalJobState.STAGED);
      return;
    }
    const publish = {
      link,
      job,
      companyId: company.companyId,
      fields: this.ctx.fields,
      seoMode: await admitSeoMode({
        policy: this.ctx.policy,
        sourceId: this.ctx.source.id,
        settings: this.ctx.settings,
        job: {
          descriptionText: job.descriptionText,
          flags: job.flags,
          companyResolved: true,
          qualityScore: decision.moderation?.qualityScore ?? link.qualityScore,
          scamScore: decision.moderation?.scamScore ?? link.scamScore,
        },
        official: this.officialHost(job) === true,
      }),
      indexNow: this.ctx.policy.fanout.indexNow,
      runId: this.ctx.run.id,
    };
    // A record that had a page (hidden as a duplicate, suppressed) gets that
    // page back, at its address; a new one would be refused its stable slug.
    const jobPostId =
      (await republishRecord(publish)) ??
      (await publishRecord({ ...publish, sourceKey: this.ctx.source.key }));
    this.caps.admitted({
      boardId: link.boardId,
      companyId: company.companyId,
      city: job.city,
      functionalArea: job.functionalArea,
    });
    this.counters.published++;
    this.count('published');
    observeListLag(this.ctx.source.key, job);
    if (link.clusterId) {
      await prisma.jobDuplicateCluster
        .update({
          where: { id: link.clusterId },
          data: { canonicalLinkId: link.id, canonicalJobPostId: jobPostId },
        })
        .catch(() => {});
    }
    for (const beaten of decision.verdict?.beaten ?? []) {
      if (!beaten.linkId) continue;
      const other = await prisma.externalJobLink.findUnique({ where: { id: beaten.linkId } });
      if (!other || !LIVE.includes(other.state)) continue;
      await closeRecord({
        link: other,
        reason: ExternalCloseReason.DUPLICATE,
        state: ExternalJobState.DUPLICATE,
        runId: this.ctx.run.id,
        note: `A better copy went live (${beaten.matchType})`,
      });
      await prisma.externalJobLink.update({
        where: { id: other.id },
        data: { duplicateOfId: jobPostId },
      });
      this.caps.released();
    }
  }

  // ── Changed records ───────────────────────────────────────────────

  private isSticky(link: ExternalJobLink): boolean {
    return (
      (link.state === ExternalJobState.HELD && Boolean(link.heldBy)) ||
      (link.state === ExternalJobState.REJECTED && Boolean(link.rejectedBy)) ||
      (link.state === ExternalJobState.SUPPRESSED && Boolean(link.hiddenBy)) ||
      link.state === ExternalJobState.PURGED
    );
  }

  /** Store new content on a record, with a version, without deciding anything. */
  private async storeContent(
    link: ExternalJobLink,
    raw: RawJob,
    job: NormalisedJob,
    hash: string,
    action: ExternalJobAction,
    extra: Prisma.ExternalJobLinkUpdateInput = {},
    note?: string
  ): Promise<void> {
    const previous = link.normalised as Record<string, unknown> | null;
    const diff: Record<string, { before: unknown; after: unknown }> = {};
    if (previous) {
      for (const key of [
        'title',
        'companyName',
        'location',
        'salaryMin',
        'salaryMax',
        'jobType',
        'experienceMin',
        'sourceExpiresAt',
        'applyUrl',
        'functionalArea',
      ]) {
        const before = previous[key] ?? null;
        const after = (job as unknown as Record<string, unknown>)[key] ?? null;
        if (JSON.stringify(before) !== JSON.stringify(after)) diff[key] = { before, after };
      }
      if (previous.descriptionText !== job.descriptionText) {
        diff.description = {
          before: String(previous.descriptionText ?? '').length,
          after: job.descriptionText.length,
        };
      }
    }
    await prisma.$transaction(async (tx) => {
      const updated = await tx.externalJobLink.update({
        where: { id: link.id },
        data: {
          ...this.recordFields(raw, job, hash),
          changeType: ExternalJobChangeType.UPDATED,
          ttlExpiresAt: this.ttlFor(job, link.firstSeenAt),
          ...extra,
        },
        select: { id: true, version: true },
      });
      await addVersion(tx, updated, {
        changeType: ExternalJobChangeType.UPDATED,
        action,
        runId: this.ctx.run.id,
        diff,
        contentHash: hash,
        note,
      });
    });
  }

  private async update(
    raw: RawJob,
    job: NormalisedJob,
    hash: string,
    link: ExternalJobLink
  ): Promise<void> {
    this.counters.updated++;
    if (this.isSticky(link)) {
      await this.storeContent(
        link,
        raw,
        job,
        hash,
        ExternalJobAction.NONE,
        {},
        'Kept: a person decided this record'
      );
      this.count('updated');
      return;
    }

    if (LIVE.includes(link.state)) {
      let failure = validateJob(job, {
        policy: this.ctx.policy,
        category: this.ctx.source.category,
        blocklist: this.ctx.blocklist,
        boardKey: this.ctx.board?.boardKey,
      });
      // A person published this record over the same check (a job with no
      // description, put up by hand): it stays up, as they decided.
      const kept =
        failure && (await publishedOverCheck(link.id)) === failure.code ? failure.code : null;
      if (kept) failure = null;
      const moderation = failure
        ? null
        : moderateJob(job, this.ctx.policy, { official: this.officialHost(job) === true });
      for (const flag of moderation?.flags ?? []) {
        if (!job.flags.includes(flag)) job.flags.push(flag);
      }
      let patch: PendingPatch;
      if (failure) patch = { action: 'suppress', reason: failure.code };
      else if (moderation?.verdict === 'reject') {
        patch = { action: 'suppress', reason: moderation.rejectCode ?? 'SCAM' };
      } else if (moderation?.verdict === 'quarantine') {
        patch = { action: 'quarantine', reason: moderation.hits.map((h) => h.rule).join(', ') };
      } else {
        const company = await resolveCompany({
          sourceKey: this.ctx.source.key,
          boardKey: this.ctx.board?.boardKey ?? null,
          name: job.companyName,
          domain: job.companyDomain,
        });
        patch = {
          action: 'apply',
          companyId: company.kind === 'existing' && !company.owned ? company.companyId : null,
        };
      }
      await this.storeContent(
        link,
        raw,
        job,
        hash,
        ExternalJobAction.PENDING,
        {
          pendingPatch: patch as unknown as Prisma.InputJsonValue,
          pendingRunId: this.ctx.run.id,
          qualityScore: moderation?.qualityScore ?? qualityScore(job),
          scamScore: moderation?.scamScore ?? link.scamScore,
        },
        kept ? `Kept: published by hand over ${kept}` : undefined
      );
      this.counters.liveChanges++;
      this.count('updated');
      return;
    }

    // A closed record that was never published is simply decided again below.
    if (link.state === ExternalJobState.CLOSED && link.jobPostId) {
      if (this.mayReopen(link, job)) {
        await this.storeContent(link, raw, job, hash, ExternalJobAction.PENDING, {
          pendingPatch: this.reopenPatch(link, true) as unknown as Prisma.InputJsonValue,
          pendingRunId: this.ctx.run.id,
        });
        this.counters.liveChanges++;
      } else {
        await this.storeContent(
          link,
          raw,
          job,
          hash,
          ExternalJobAction.NONE,
          {},
          'Closed: not reopened'
        );
      }
      this.count('updated');
      return;
    }

    // Not live: decide again with the new content.
    const decision = await this.decide(job, link);
    if ('rejected' in decision) {
      this.issues.add({
        stage: 'VALIDATE',
        code: decision.rejected,
        message: decision.message,
        externalId: job.externalId,
      });
      // The code as the note, as at creation: a person who publishes it by
      // hand overrides this check (publishedOverCheck).
      await this.storeContent(
        link,
        raw,
        job,
        hash,
        ExternalJobAction.REJECTED,
        {
          state: ExternalJobState.REJECTED,
          rejectCode: decision.rejected,
          qualityScore: decision.qualityScore,
          ...(decision.scamScore !== undefined ? { scamScore: decision.scamScore } : {}),
        },
        decision.rejected
      );
      this.tally(ExternalJobState.REJECTED);
      return;
    }
    const state = decision.state === 'PUBLISH' ? ExternalJobState.STAGED : decision.state;
    await this.storeContent(
      link,
      raw,
      job,
      hash,
      decision.state === 'PUBLISH'
        ? ExternalJobAction.STAGED
        : (state as unknown as ExternalJobAction),
      {
        ...this.decisionColumns(decision),
        state,
        hiddenReason: state === ExternalJobState.SUPPRESSED ? decision.reason : null,
        company: undefined,
      } as Prisma.ExternalJobLinkUpdateInput,
      decision.reason
    );
    if (decision.verdict?.matches.length) {
      await upsertCluster({
        subjectLinkId: link.id,
        verdict: decision.verdict,
        canonical: decision.verdict.winner
          ? { linkId: decision.verdict.winner.linkId, jobPostId: decision.verdict.winner.jobPostId }
          : { linkId: link.id, jobPostId: link.jobPostId },
      });
    }
    if (decision.state === 'PUBLISH') {
      const fresh = await prisma.externalJobLink.findUnique({ where: { id: link.id } });
      if (fresh) await this.publish(fresh, job, decision);
    } else {
      this.tally(state);
    }
  }

  /** A reopen waits for a second sighting when the job keeps flapping (master §6.4). */
  private reopenPatch(link: ExternalJobLink, apply: boolean): PendingPatch {
    const previous = link.pendingPatch as { action?: string; sightings?: number } | null;
    const sightings = previous?.action === 'reopen' ? (previous.sightings ?? 1) + 1 : 1;
    return { action: 'reopen', sightings, apply };
  }

  // ── Unchanged records ─────────────────────────────────────────────

  private async touch(link: ExternalJobLink, job: NormalisedJob): Promise<void> {
    this.counters.unchanged++;
    this.count('unchanged');
    const data: Prisma.ExternalJobLinkUpdateInput = {};
    if (link.missingRuns > 0) data.missingRuns = 0;
    if (this.now.getTime() - link.lastSeenAt.getTime() > SEEN_WRITE_EVERY_MS) {
      data.lastSeenAt = this.now;
      data.lastSeenRunId = this.ctx.run.id;
    }
    if (
      link.ttlExpiresAt &&
      link.ttlExpiresAt.getTime() - this.now.getTime() < TTL_ROLL_WITHIN_MS
    ) {
      const next = this.ttlFor(job, link.firstSeenAt);
      if (next.getTime() > link.ttlExpiresAt.getTime()) data.ttlExpiresAt = next;
    }
    if (link.state === ExternalJobState.CLOSED && this.mayReopen(link, job)) {
      if (link.jobPostId) {
        // Back past the deadline it closed on: the job's page shows the date it carries now
        const apply = link.closedReason === ExternalCloseReason.DEADLINE;
        data.pendingPatch = this.reopenPatch(link, apply) as unknown as Prisma.InputJsonValue;
        data.pendingRunId = this.ctx.run.id;
        this.counters.liveChanges++;
      } else {
        // Never published (it left the staged pool): decided again next sighting.
        data.contentHash = 'reprocess';
      }
    }
    if (Object.keys(data).length) {
      await prisma.externalJobLink.update({ where: { id: link.id }, data });
    }
  }

  /** Hold a change to a live record until the run's end. */
  private async pend(link: ExternalJobLink, patch: PendingPatch): Promise<void> {
    if (this.dryRun) return;
    await prisma.externalJobLink.update({
      where: { id: link.id },
      data: {
        pendingPatch: patch as unknown as Prisma.InputJsonValue,
        pendingRunId: this.ctx.run.id,
      },
    });
    this.counters.liveChanges++;
  }

  // ── Dry runs ──────────────────────────────────────────────────────

  private async previewDecision(
    raw: RawJob,
    job: NormalisedJob,
    link: ExternalJobLink | undefined
  ): Promise<void> {
    if (link && link.contentHash === contentHash(job)) {
      this.counters.unchanged++;
      this.notePreview(job, raw, 'UNCHANGED');
      return;
    }
    if (link && LIVE.includes(link.state)) {
      this.counters.updated++;
      this.counters.liveChanges++;
      this.notePreview(job, raw, 'WOULD_UPDATE');
      return;
    }
    const postedAt = job.sourcePostedAt ? new Date(job.sourcePostedAt) : null;
    if (!link && !withinMaxAge(postedAt, this.now, this.ctx.policy.expiry.maxAgeDays, this.now)) {
      this.issues.count('TOO_OLD');
      this.notePreview(job, raw, 'FILTERED', 'TOO_OLD');
      return;
    }
    if (link) this.counters.updated++;
    else this.counters.created++;
    const decision = await this.decide(job, link);
    if ('rejected' in decision) {
      this.issues.count(decision.rejected);
      this.counters.rejected++;
      this.notePreview(job, raw, 'REJECTED', decision.rejected);
      return;
    }
    if (decision.state === 'PUBLISH') {
      this.counters.published++;
      this.notePreview(job, raw, 'WOULD_PUBLISH');
    } else {
      this.tally(decision.state);
      this.notePreview(job, raw, String(decision.state), decision.reason);
    }
  }
}
