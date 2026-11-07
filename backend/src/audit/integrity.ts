import logger from '../config/logger';
import prisma from '../config/prisma';
import { checkEntrySeals } from '../services/audit-seal';
import { raiseAlert } from './alerts';
import { extendChain, verifyChain } from './chain';
import { getAuditSettings } from './settings';

/**
 * The daily integrity check (6 Nov 2026), and the one staff can start from
 * the audit page:
 * - seals: every entry of the last two days, and the next 5,000 older ones
 *   (services/audit-seal.ts checkEntrySeals);
 * - the chain: every link, the gaps, and the off-site anchors (audit/chain.ts);
 * - gaps in time: an hour of the last two days with no hourly job summary
 *   means the scheduler or the trail itself was down (audit/system-activity.ts).
 * The result is kept (AuditIntegrityRun, shown on the audit page), written to
 * the trail (AUDIT_INTEGRITY_CHECKED), and anything wrong raises an alert on
 * every channel.
 */

export interface TimeGap {
  hour: string;
}

/** Hours of the last two days (ended over 2 hours ago) with no job summary. */
async function missingSummaries(): Promise<TimeGap[]> {
  const until = new Date(Date.now() - 2 * 3_600_000);
  const since = new Date(Date.now() - 48 * 3_600_000);
  const rows = await prisma.auditLog.findMany({
    where: { action: 'SYSTEM_JOBS_SUMMARY', createdAt: { gte: since } },
    select: { entityId: true },
  });
  const have = new Set(rows.map((r) => r.entityId));
  // Only once summaries exist at all: the first deploy has none before it
  const first = await prisma.auditLog.findFirst({
    where: { action: 'SYSTEM_JOBS_SUMMARY' },
    orderBy: { createdAt: 'asc' },
    select: { entityId: true },
  });
  if (!first?.entityId) return [];
  const gaps: TimeGap[] = [];
  for (let t = since.getTime(); t < until.getTime(); t += 3_600_000) {
    const hour = new Date(t).toISOString().slice(0, 13);
    if (hour <= first.entityId) continue;
    if (!have.has(hour)) gaps.push({ hour });
  }
  return gaps;
}

export async function runIntegrityCheck(trigger: 'daily' | 'manual' = 'daily') {
  const startedAt = new Date();
  await extendChain().catch((err) =>
    logger.warn('Chain not extended before the check', {
      err: err instanceof Error ? err.message : err,
    })
  );
  const seals = await checkEntrySeals({ alert: false });
  const chain = await verifyChain();
  const timeGaps = await missingSummaries();
  const { changedIds, checked, ...counts } = seals;

  const run = await prisma.auditIntegrityRun.create({
    data: {
      checked,
      counts,
      chainChecked: chain.checked,
      chainBreaks: chain.breaks.length + chain.anchorMismatches.length,
      gaps: { chain: chain.gaps, hours: timeGaps.map((g) => g.hour) },
      startedAt,
    },
  });
  const { AuditService } = await import('../services/audit.service');
  const trouble =
    counts.CHANGED + chain.breaks.length + chain.anchorMismatches.length + chain.gaps.length;
  await AuditService.log({
    action: 'AUDIT_INTEGRITY_CHECKED',
    entity: 'AuditIntegrityRun',
    entityId: run.id,
    performedBy: null,
    outcome: trouble > 0 ? 'FAILED' : 'SUCCESS',
    reason: trouble > 0 ? `${trouble} problems found` : undefined,
    details: {
      trigger,
      checked,
      counts,
      chain: {
        checked: chain.checked,
        breaks: chain.breaks.slice(0, 20),
        gaps: chain.gaps.slice(0, 20),
        anchorsChecked: chain.anchorsChecked,
        anchorMismatches: chain.anchorMismatches.slice(0, 20),
      },
      hoursWithoutSummary: timeGaps.slice(0, 48).map((g) => g.hour),
    },
  });

  const settings = await getAuditSettings();
  if (settings.alerts.rules.integrity) {
    const day = startedAt.toISOString().slice(0, 10);
    if (counts.CHANGED > 0) {
      await raiseAlert({
        rule: 'integrity',
        title: 'Audit entries changed',
        summary: `${counts.CHANGED} audit ${counts.CHANGED === 1 ? 'entry no longer matches its' : 'entries no longer match their'} seal: changed in the database since they were sealed.`,
        severity: 'CRITICAL',
        facts: changedIds.slice(0, 8).map((id, i) => ({ label: `Entry ${i + 1}`, value: id })),
        key: `changed:${day}:${counts.CHANGED}`,
        windowSeconds: 86_400,
        entryIds: changedIds.slice(0, 20),
        linkQuery: 'integrity=CHANGED',
      });
    }
    if (chain.breaks.length || chain.anchorMismatches.length) {
      await raiseAlert({
        rule: 'integrity',
        title: 'Audit chain broken',
        summary: `${chain.breaks.length} broken links and ${chain.anchorMismatches.length} anchors that no longer match: entries were changed or removed outside the app.`,
        severity: 'CRITICAL',
        facts: [
          ...chain.breaks
            .slice(0, 5)
            .map((b) => ({ label: `Link ${b.seq}`, value: `${b.id}: ${b.problem}` })),
          ...chain.anchorMismatches
            .slice(0, 3)
            .map((a) => ({ label: `Anchor ${a.day}`, value: `entry ${a.seq}` })),
        ],
        key: `chain:${day}:${chain.breaks.length}:${chain.anchorMismatches.length}`,
        windowSeconds: 86_400,
        entryIds: chain.breaks.slice(0, 20).map((b) => b.id),
        linkQuery: 'tab=integrity',
      });
    }
    if (chain.gaps.length || timeGaps.length) {
      await raiseAlert({
        rule: 'integrity',
        title: 'Gaps in the audit trail',
        summary: `${chain.gaps.length} gaps in the chain (entries removed without being archived) and ${timeGaps.length} hours with no record of the platform's jobs.`,
        severity: chain.gaps.length ? 'CRITICAL' : 'WARNING',
        facts: [
          ...chain.gaps
            .slice(0, 5)
            .map((g) => ({ label: 'Missing entries', value: `${g.from}–${g.to}` })),
          ...timeGaps
            .slice(0, 5)
            .map((g) => ({ label: 'Hour with no summary (UTC)', value: g.hour })),
        ],
        key: `gaps:${day}:${chain.gaps.length}:${timeGaps.length}`,
        windowSeconds: 86_400,
        linkQuery: 'tab=integrity',
      });
    }
  }
  return {
    runId: run.id,
    checked,
    counts,
    chain: {
      checked: chain.checked,
      breaks: chain.breaks.length,
      gaps: chain.gaps.length,
      anchorMismatches: chain.anchorMismatches.length,
    },
    hoursWithoutSummary: timeGaps.length,
  };
}
