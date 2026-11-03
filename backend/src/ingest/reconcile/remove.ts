import {
  ExternalJobState,
  IngestBlocklistType,
  IngestRunStatus,
  JobBoardStatus,
  JobSourceStatus,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { loadBlocklist } from '../pipeline/blocklist';
import { ExternalCloseReason, closeRecord, purgeRecords } from '../persist/lifecycle';
import type { RunContext } from '../runner/context';

/**
 * The REMOVE operation (free-routes §3.13): jobs the source withdrew, or that
 * an opt-out, a blocklist entry or a lapsed licence now covers, are closed
 * and then purged; a daily sweep catches anything the events missed.
 *   - boards that opted out: purged at once;
 *   - companies whose domain opted out (EMPLOYER_OPT_OUT, any source): purged;
 *   - apply hosts, companies or ids on a blocklist: suppressed;
 *   - a licence that ended: the source moves to PURGING and everything is purged.
 */
export async function removeSweep(
  ctx: RunContext
): Promise<{ status: IngestRunStatus; complete: boolean }> {
  const { source } = ctx;
  let purged = 0;
  let suppressed = 0;

  if (
    source.licenceEndsAt &&
    source.licenceEndsAt < new Date() &&
    source.status !== JobSourceStatus.PURGING
  ) {
    await prisma.jobSource.update({
      where: { id: source.id },
      data: { status: JobSourceStatus.PURGING, pauseReason: 'The licence ended' },
    });
    purged += await purgeRecords({ sourceId: source.id }, ExternalCloseReason.PURGED);
  }

  const optedOut = await prisma.jobSourceBoard.findMany({
    where: { sourceId: source.id, status: JobBoardStatus.OPTED_OUT },
    select: { id: true },
  });
  if (optedOut.length) {
    purged += await purgeRecords(
      { boardId: { in: optedOut.map((b) => b.id) } },
      ExternalCloseReason.OPTED_OUT
    );
  }

  const blocklist = await loadBlocklist(source.id);
  const optOutDomains = await prisma.ingestBlocklist.findMany({
    where: { type: IngestBlocklistType.EMPLOYER_OPT_OUT, scope: { in: ['*', source.id] } },
    select: { value: true },
  });
  if (optOutDomains.length) {
    const companies = await prisma.companyProfile.findMany({
      where: { primaryDomain: { in: optOutDomains.map((d) => d.value) } },
      select: { id: true },
    });
    if (companies.length) {
      purged += await purgeRecords(
        { sourceId: source.id, companyId: { in: companies.map((c) => c.id) } },
        ExternalCloseReason.OPTED_OUT
      );
    }
  }

  // Live records now caught by a blocklist entry. Paged after the last record
  // by id: one this closes leaves the filter, so Prisma's cursor + `skip: 1`
  // would pass over the next.
  let cursor: string | undefined;
  for (;;) {
    const live = await prisma.externalJobLink.findMany({
      where: {
        sourceId: source.id,
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
        ...(cursor ? { id: { gt: cursor } } : {}),
      },
      orderBy: { id: 'asc' },
      take: 500,
    });
    if (live.length === 0) break;
    cursor = live[live.length - 1].id;
    for (const link of live) {
      const hit =
        blocklist.applyHost(link.applyUrl) ??
        blocklist.companyName(link.companyName) ??
        blocklist.externalId(link.externalId);
      if (!hit) continue;
      await closeRecord({
        link,
        reason: ExternalCloseReason.BLOCKLISTED,
        state: ExternalJobState.SUPPRESSED,
        runId: ctx.run.id,
        note: hit.reason,
      });
      suppressed++;
    }
    if (live.length < 500) break;
  }

  const finishedAt = new Date();
  await prisma.jobIngestRun.update({
    where: { id: ctx.run.id },
    data: {
      status: IngestRunStatus.SUCCEEDED,
      finishedAt,
      durationMs: finishedAt.getTime() - ctx.run.startedAt.getTime(),
      closed: purged + suppressed,
      preview: { purged, suppressed },
    },
  });
  return { status: IngestRunStatus.SUCCEEDED, complete: true };
}
