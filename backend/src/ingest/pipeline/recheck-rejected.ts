import os from 'os';
import {
  ExternalJobAction,
  ExternalJobChangeType,
  ExternalJobState,
  IngestTrigger,
  JobBoardStatus,
  JobSourceKind,
  JobSourceStatus,
} from '@prisma/client';
import logger from '../../config/logger';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import { readJobPage } from '../connectors/jsonld';
import { legalGate } from '../connectors/registry';
import type { FetchContext } from '../connectors/types';
import { runAllowed } from '../engine';
import { ingestHttp } from '../http/client';
import { isHeld } from '../http/held';
import { ExternalCloseReason, addVersion } from '../persist/lifecycle';
import { loadSource } from '../runner/context';
import { reprocessRecords } from '../warehouse/edit';

/**
 * Rejections a changed rule may now accept, read again from their own page
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When a rule changes, `reconsider` marks the engine's rejections under it, and
 * the next run that lists one decides it again. A board that lists only its
 * newest jobs may never list it again: Workday's sitemaps often stop at 100,
 * and 38 jobs rejected for their place on 1–3 Nov 2026, some still open, sat
 * in Rejected after the fix. So a marked rejection its board hasn't listed for
 * a day and a half is read from its own page, on the sources whose job pages
 * carry the JobPosting (Workday, careers sites):
 *   - gone (404, 410, no JobPosting): closed, "No longer listed at the
 *     source", as a full run would have;
 *   - open: decided again from what it last sent, under today's rules, as the
 *     warehouse's Recheck does.
 * A page that can't be read is tried again a day later; one the engine held
 * back wasn't tried. A few a run, at each host's own pace, and only while the
 * engine may run and the board is active.
 *
 * Hidden copies whose duplicate group was dissolved are read the same way
 * (owner decision, 5 Nov 2026): a group no one confirmed is dissolved when the
 * matching rules change, and its copies are decided again at their next
 * sighting, which a Workday sitemap may never give (61 sat hidden, with no
 * live copy, after the 3 Nov change).
 *
 * So are jobs closed for going unlisted (TTL) in the last 30 days, while they
 * can still come back (17 Nov 2026: 567 Workday jobs closed so, most on sites
 * whose sitemap lists only the newest 100). Still on their page, they are
 * decided again and reopen; gone, they stay closed.
 */

/** Records read per run (every 10 minutes). */
const BATCH = 10;
/** Not listed for this long: boards run at least daily. */
const UNSEEN_FOR_MS = 36 * 3_600_000;
/** A closed job comes back only this long after closing (persist/lifecycle.ts isReopenable). */
const REOPEN_WITHIN_MS = 30 * 86_400_000;
const TRIED_TTL_S = 24 * 3_600;
const triedKey = (id: string) => `ingest:recheck-rejected:tried:${id}`;

/** Sources whose job pages carry the JobPosting that readJobPage reads. */
const READS_PAGES: JobSourceKind[] = [JobSourceKind.WORKDAY_SITEMAP, JobSourceKind.JSONLD];

export async function recheckRejected(): Promise<{
  read: number;
  closed: number;
  decidedAgain: number;
  skipped?: string;
}> {
  const out = { read: 0, closed: 0, decidedAgain: 0 };
  const allowed = await runAllowed(IngestTrigger.SCHEDULE, false);
  if (!allowed.ok) return { ...out, skipped: allowed.reason };

  const candidates = await prisma.externalJobLink.findMany({
    where: {
      OR: [
        // The engine's rejection a changed rule marked
        { state: ExternalJobState.REJECTED, rejectedBy: null, contentHash: 'reprocess' },
        // A hidden copy with no group, so no live copy of its own
        { state: ExternalJobState.DUPLICATE, clusterId: null },
        // A published job closed for going unlisted, while it can still come back
        {
          state: ExternalJobState.CLOSED,
          closedReason: ExternalCloseReason.TTL,
          closedAt: { gte: new Date(Date.now() - REOPEN_WITHIN_MS) },
          jobPostId: { not: null },
        },
      ],
      lastSeenAt: { lt: new Date(Date.now() - UNSEEN_FOR_MS) },
      source: { kind: { in: READS_PAGES }, status: JobSourceStatus.ACTIVE },
      board: { status: JobBoardStatus.ACTIVE },
    },
    orderBy: { lastSeenAt: 'asc' },
    take: BATCH * 5,
    select: {
      id: true,
      state: true,
      sourceId: true,
      sourceUrl: true,
      board: {
        select: {
          id: true,
          boardKey: true,
          careersUrl: true,
          primaryDomain: true,
          displayName: true,
          legalBasis: true,
          consentAt: true,
          status: true,
        },
      },
    },
  });

  for (const link of candidates) {
    if (out.read >= BATCH) break;
    if (!link.board || !link.sourceUrl) continue;
    if (await redis.exists(triedKey(link.id)).catch(() => 0)) continue;
    const source = await loadSource(link.sourceId);
    if (!source || legalGate(source, link.board)) continue;
    out.read++;
    await redis.set(triedKey(link.id), '1', 'EX', TRIED_TTL_S).catch(() => {});

    const ctx: FetchContext = {
      info: {
        sourceId: source.id,
        sourceKey: source.key,
        kind: source.kind,
        medium: source.medium,
        config: (source.config ?? {}) as Record<string, unknown>,
        credentials: null,
        board: { ...link.board, etag: null, lastModified: null },
      },
      http: ingestHttp,
      log: () => {},
      issue: () => {},
      observe: () => {},
      conditional: { etag: null, lastModified: null, set: () => {}, notModified: () => {} },
      workDir: os.tmpdir(),
    };
    try {
      const page = await readJobPage(ctx, link.sourceUrl);
      // Closed already, and still gone: it stays as it is
      if (page === 'gone' && link.state === ExternalJobState.CLOSED) continue;
      if (page === 'gone') {
        await prisma.$transaction(async (tx) => {
          const updated = await tx.externalJobLink.update({
            where: { id: link.id },
            data: {
              state: ExternalJobState.CLOSED,
              closedAt: new Date(),
              closedReason: ExternalCloseReason.SOURCE_CLOSED,
              changeType: ExternalJobChangeType.REMOVED,
            },
            select: { id: true, version: true },
          });
          await addVersion(tx, updated, {
            changeType: ExternalJobChangeType.REMOVED,
            action: ExternalJobAction.CLOSED,
            note: 'No longer listed at the source: gone from its page when read again',
          });
        });
        out.closed++;
        continue;
      }
      // Open: decided again from its stored item, under today's rules.
      const { runIds } = await reprocessRecords([link.id], null);
      if (runIds.length > 0) out.decidedAgain++;
    } catch (err) {
      if (isHeld(err)) {
        await redis.del(triedKey(link.id)).catch(() => 0);
        out.read--;
        return { ...out, skipped: err.message };
      }
      // Robots, a refusal or an error page: tried again a day later.
      logger.warn('Reading a rejected job again failed', {
        linkId: link.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  if (out.read > 0) {
    logger.info('Rejected, hidden and expired jobs read again from their pages', out);
  }
  return out;
}
