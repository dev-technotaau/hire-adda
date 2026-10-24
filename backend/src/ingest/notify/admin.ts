import { Role } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { env } from '../../config/env';
import {
  DEFAULT_NOTIFY_PREFS,
  getAllNotifyPrefs,
  getGlobalSettings,
  type ChangeKind,
} from '../policy/global-settings';
import { ingestAdminNotifications } from '../metrics';
import { externalJobsChangeDigestEmail } from '../../templates/email/external-jobs';

/**
 * What the engine tells super-admins (free-routes §3.15)
 * ═══════════════════════════════════════════════════════════════════════
 *
 *   - at once, in-app: a run held as suspect, a source's health (circuit,
 *     blocked, licence), opt-outs and reports with SLA timers;
 *   - batched every few minutes, in-app: notable automatic changes to live
 *     jobs (title, salary, location, company, reopened), one notification
 *     per batch rather than hundreds;
 *   - a daily email digest of every automatic change, grouped by route and
 *     source.
 * Each super-admin chooses which kinds reach them (Settings).
 */

const CATEGORY = 'external_jobs';

export async function superAdmins(): Promise<
  Array<{ id: string; email: string; firstName: string | null }>
> {
  return prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true, email: true, firstName: true },
  });
}

/** Send an in-app notification to every super-admin who wants this kind. */
export async function notifyAdmins(args: {
  kind: ChangeKind;
  title: string;
  message: string;
  link?: string;
  metadata?: Record<string, unknown>;
}): Promise<number> {
  try {
    const [admins, prefs] = await Promise.all([superAdmins(), getAllNotifyPrefs()]);
    const { notificationService } = await import('../../services/notification.service');
    let sent = 0;
    for (const admin of admins) {
      const p = prefs[admin.id] ?? DEFAULT_NOTIFY_PREFS;
      if (!p.inApp.includes(args.kind)) continue;
      await notificationService.send({
        userId: admin.id,
        title: args.title,
        message: args.message,
        type: args.kind === 'SUSPECT_RUN' || args.kind === 'SOURCE_HEALTH' ? 'WARNING' : 'INFO',
        category: CATEGORY,
        link: args.link,
        metadata: { kind: args.kind, ...(args.metadata ?? {}) },
        channels: ['in_app'],
      });
      sent++;
    }
    if (sent) ingestAdminNotifications.inc({ channel: 'in_app' }, sent);
    return sent;
  } catch (err) {
    logger.warn('External jobs admin notification failed', {
      err: err instanceof Error ? err.message : err,
    });
    return 0;
  }
}

const KIND_LABELS: Record<string, string> = {
  TITLE: 'titles',
  SALARY: 'salaries',
  LOCATION: 'locations',
  DESCRIPTION: 'descriptions',
  EXPIRY: 'deadlines',
  COMPANY: 'companies',
  CLOSED: 'closures',
  REOPENED: 'reopenings',
  OTHER: 'other fields',
};

/**
 * Batch the notable changes not yet notified into one in-app notification
 * per source (every 5 minutes).
 */
export async function flushChangeNotifications(): Promise<number> {
  const pending = await prisma.ingestChangeEvent.findMany({
    where: { notable: true, notifiedAt: null },
    select: { id: true, sourceId: true, kinds: true },
    take: 5000,
  });
  if (pending.length === 0) return 0;
  const bySource = new Map<string, { ids: string[]; kinds: Record<string, number> }>();
  for (const e of pending) {
    const entry = bySource.get(e.sourceId) ?? { ids: [], kinds: {} };
    entry.ids.push(e.id);
    for (const k of e.kinds) entry.kinds[k] = (entry.kinds[k] ?? 0) + 1;
    bySource.set(e.sourceId, entry);
  }
  const sources = await prisma.jobSource.findMany({
    where: { id: { in: [...bySource.keys()] } },
    select: { id: true, displayName: true },
  });
  const names = new Map(sources.map((s) => [s.id, s.displayName]));
  let notifications = 0;
  for (const [sourceId, entry] of bySource) {
    const parts = Object.entries(entry.kinds)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${n} ${KIND_LABELS[k] ?? k.toLowerCase()}`);
    const kind =
      (['TITLE', 'SALARY', 'LOCATION', 'COMPANY', 'REOPENED'] as ChangeKind[]).find(
        (k) => entry.kinds[k]
      ) ?? 'TITLE';
    notifications += await notifyAdmins({
      kind,
      title: `${entry.ids.length} automatic change${entry.ids.length === 1 ? '' : 's'} from ${names.get(sourceId) ?? 'a source'}`,
      message: `Applied to live jobs: ${parts.join(', ')}. Revert or lock any of them from the change feed.`,
      link: `/super-admin/external-jobs/changes?sourceId=${sourceId}`,
      metadata: { sourceId, count: entry.ids.length },
    });
    await prisma.ingestChangeEvent.updateMany({
      where: { id: { in: entry.ids } },
      data: { notifiedAt: new Date() },
    });
  }
  return notifications;
}

const DIGEST_SENT_KEY = 'ingest.digest.lastSent';

/** Send the daily change digest when its hour (IST) comes; once a day. */
export async function maybeSendDailyDigest(now = new Date()): Promise<boolean> {
  const settings = await getGlobalSettings();
  const ist = new Date(now.getTime() + 330 * 60_000);
  if (ist.getUTCHours() !== settings.dailyDigestHourIst) return false;
  const today = ist.toISOString().slice(0, 10);
  const marker = await prisma.systemConfig.findUnique({ where: { key: DIGEST_SENT_KEY } });
  if ((marker?.value as { day?: string } | null)?.day === today) return false;
  await prisma.systemConfig.upsert({
    where: { key: DIGEST_SENT_KEY },
    create: { key: DIGEST_SENT_KEY, value: { day: today } },
    update: { value: { day: today } },
  });
  const changes = await prisma.ingestChangeEvent.findMany({
    where: { digestedAt: null, createdAt: { lt: now } },
    select: {
      id: true,
      kinds: true,
      sourceId: true,
      jobPost: { select: { id: true, title: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 20_000,
  });
  if (changes.length === 0) return false;
  const sources = await prisma.jobSource.findMany({
    where: { id: { in: [...new Set(changes.map((c) => c.sourceId))] } },
    select: { id: true, displayName: true, route: { select: { key: true, name: true } } },
  });
  const byId = new Map(sources.map((s) => [s.id, s]));
  const groups = new Map<
    string,
    Map<string, { count: number; kinds: Record<string, number>; examples: string[] }>
  >();
  for (const c of changes) {
    const s = byId.get(c.sourceId);
    const routeKey = s ? `${s.route.key} · ${s.route.name}` : 'Unknown route';
    const sourceName = s?.displayName ?? 'Unknown source';
    const route = groups.get(routeKey) ?? new Map();
    const entry = route.get(sourceName) ?? { count: 0, kinds: {}, examples: [] };
    entry.count++;
    for (const k of c.kinds) entry.kinds[k] = (entry.kinds[k] ?? 0) + 1;
    if (entry.examples.length < 5) entry.examples.push(c.jobPost.title);
    route.set(sourceName, entry);
    groups.set(routeKey, route);
  }
  const base = env.FRONTEND_URL ?? 'https://hireadda.in';
  const mail = externalJobsChangeDigestEmail({
    total: changes.length,
    routes: [...groups].map(([name, sourcesMap]) => ({
      name,
      sources: [...sourcesMap].map(([sourceName, entry]) => ({
        name: sourceName,
        count: entry.count,
        summary: Object.entries(entry.kinds)
          .map(([k, n]) => `${n} ${KIND_LABELS[k] ?? k.toLowerCase()}`)
          .join(', '),
        examples: entry.examples,
      })),
    })),
    link: `${base}/super-admin/external-jobs/changes`,
  });
  const [admins, prefs] = await Promise.all([superAdmins(), getAllNotifyPrefs()]);
  const { emailQueue } = await import('../../jobs/email.queue');
  let sent = 0;
  for (const admin of admins) {
    if (!(prefs[admin.id] ?? DEFAULT_NOTIFY_PREFS).dailyDigest) continue;
    await emailQueue.add('send-email', { to: admin.email, ...mail });
    sent++;
  }
  if (sent) ingestAdminNotifications.inc({ channel: 'email' }, sent);
  await prisma.ingestChangeEvent.updateMany({
    where: { id: { in: changes.map((c) => c.id) } },
    data: { digestedAt: now },
  });
  return sent > 0;
}
