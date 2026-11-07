import crypto from 'crypto';
import { NotificationType, Role } from '@prisma/client';
import logger from '../config/logger';
import prisma from '../config/prisma';
import { CATEGORY_LABELS, auditAction, type AuditSeverity } from './registry';
import { getAuditSettings, type AuditSettings } from './settings';

/**
 * Alerts from the audit trail (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every minute the entries written since the last look are checked against
 * the rules (audit settings, `platform.audit_logs.manage`):
 * - a new staff account, or an account made staff;
 * - permissions or admin roles granted or changed;
 * - two-factor sign-in turned off for staff;
 * - a burst of failed sign-ins from one IP address or at one account;
 * - a bulk deletion, or deletions one after another by one person;
 * - a large export or download of people's data, and any export of the
 *   audit trail itself;
 * - settings changed (system, module, audit retention and holds);
 * - the trail's own integrity: changed entries, chain breaks, gaps (the
 *   daily check raises these) and failed audit writes.
 * An alert goes to the channels turned on: in-app to the super admins,
 * email to them and the listed addresses, Slack (critical ones to the
 * critical channel) and Discord. The same alert isn't repeated within its
 * window, and each one is itself an entry (AUDIT_ALERT_RAISED).
 *
 * Mondays the super admins get the week's summary (sendWeeklySummary).
 */

export interface AuditAlert {
  rule: string;
  title: string;
  summary: string;
  severity: AuditSeverity;
  facts: Array<{ label: string; value: string }>;
  /** The same key within the window raises one alert */
  key: string;
  windowSeconds?: number;
  entryIds?: string[];
  /** Where "Open the audit log" goes (a path under the site) */
  linkQuery?: string;
}

const CURSOR_KEY = 'audit:alerts:cursor';
const STAFF = new Set<string>([Role.ADMIN, Role.SUPER_ADMIN]);

// ── Channels ─────────────────────────────────────────────────────────────

async function postJson(url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Post a line to Slack and Discord (the alert webhooks in backend-secrets). Returns where it went. */
export async function postToChannels(
  text: string,
  to: { slack?: boolean; discord?: boolean; critical?: boolean }
): Promise<string[]> {
  const sent: string[] = [];
  const slack = to.critical
    ? (process.env.SLACK_CRITICAL_WEBHOOK_URL ?? process.env.SLACK_ALERTS_WEBHOOK_URL)
    : process.env.SLACK_ALERTS_WEBHOOK_URL;
  if (to.slack && slack && (await postJson(slack, { text: text.slice(0, 3_500) }))) {
    sent.push('slack');
  }
  const discord = process.env.DISCORD_ALERTS_WEBHOOK_URL;
  if (to.discord && discord && (await postJson(discord, { content: text.slice(0, 1_900) }))) {
    sent.push('discord');
  }
  return sent;
}

const siteUrl = () =>
  (process.env.FRONTEND_URL ?? process.env.SITE_URL ?? 'https://hireadda.in').replace(/\/$/, '');

/** Send an alert to every channel turned on, once per key and window. */
export async function raiseAlert(alert: AuditAlert, settings?: AuditSettings): Promise<boolean> {
  const s = settings ?? (await getAuditSettings());
  if (!s.alerts.enabled) return false;
  const { redis } = await import('../config/redis');
  const dedupe = `audit:alert:${crypto.createHash('sha1').update(`${alert.rule}|${alert.key}`).digest('hex')}`;
  const first = await redis
    .set(dedupe, '1', 'EX', alert.windowSeconds ?? 3_600, 'NX')
    .catch(() => 'OK');
  if (first !== 'OK') return false;

  const link = `${siteUrl()}/admin/audit-logs${alert.linkQuery ? `?${alert.linkQuery}` : ''}`;
  const { istTime } = await import('../utils/ist-time');
  const time = istTime();
  const channels: string[] = [];
  const admins = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true, email: true },
  });

  if (s.alerts.channels.inApp) {
    try {
      const { notificationService } = await import('../services/notification.service');
      for (const admin of admins) {
        await notificationService
          .send({
            userId: admin.id,
            title: `Audit alert: ${alert.title}`,
            message: alert.summary,
            type: alert.severity === 'CRITICAL' ? NotificationType.ERROR : NotificationType.WARNING,
            category: 'security',
            link: `/admin/audit-logs${alert.linkQuery ? `?${alert.linkQuery}` : ''}`,
            channels: ['in_app', 'fcm', 'web_push'],
            isEssential: true,
          })
          .catch(() => undefined);
      }
      channels.push('in_app');
    } catch (err) {
      logger.warn('Audit alert: in-app failed', { err: err instanceof Error ? err.message : err });
    }
  }
  if (s.alerts.channels.email) {
    try {
      const [{ auditAlertEmail }, { emailQueue }] = await Promise.all([
        import('../templates/email/audit'),
        import('../jobs/email.queue'),
      ]);
      const tmpl = auditAlertEmail({ ...alert, link, time });
      const to = [...new Set([...admins.map((a) => a.email), ...s.alerts.recipients])];
      for (const address of to) {
        await emailQueue
          .add('send-email', {
            to: address,
            subject: tmpl.subject,
            html: tmpl.html,
            text: tmpl.text,
          })
          .catch(() => undefined);
      }
      channels.push('email');
    } catch (err) {
      logger.warn('Audit alert: email failed', { err: err instanceof Error ? err.message : err });
    }
  }
  const line = `*Audit alert (${alert.severity}): ${alert.title}*\n${alert.summary}\n${alert.facts
    .map((f) => `• ${f.label}: ${f.value}`)
    .join('\n')}\n${link}`;
  channels.push(
    ...(await postToChannels(line, {
      slack: s.alerts.channels.slack,
      discord: s.alerts.channels.discord,
      critical: alert.severity === 'CRITICAL',
    }))
  );

  const { AuditService } = await import('../services/audit.service');
  await AuditService.log({
    action: 'AUDIT_ALERT_RAISED',
    entity: 'AuditLog',
    entityId: alert.entryIds?.[0] ?? null,
    performedBy: null,
    actorType: 'SYSTEM',
    source: 'job:audit-alerts',
    details: {
      rule: alert.rule,
      title: alert.title,
      severity: alert.severity,
      entryIds: (alert.entryIds ?? []).slice(0, 20),
      channels,
    },
  });
  return true;
}

// ── Rules over new entries ───────────────────────────────────────────────

interface Row {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorId: string | null;
  performedBy: string | null;
  actorRole: string | null;
  outcome: string | null;
  ipAddress: string | null;
  city: string | null;
  country: string | null;
  details: unknown;
  sealedAt: Date | null;
  createdAt: Date;
}

const PERMISSION_ACTIONS = new Set([
  'ADMIN_PERMISSION_GRANT',
  'ADMIN_PERMISSIONS_SET',
  'ADMIN_PERMISSIONS_CLONE',
  'ADMIN_ROLE_ASSIGN',
  'ADMIN_ROLES_SET',
  'ADMIN_ROLE_CREATE',
  'ADMIN_ROLE_UPDATE',
  'UPDATE_USER_ROLE',
]);
const DELETION = /(^|_)(DELETE|REMOVE|PURGE|ERASE)(_|$)|_DELETED$|_REMOVED$|FORCE_REVOKE/;
const EXPORTS = /EXPORT|BULK_DOWNLOAD|DATA_EXPORTED/;
const SETTINGS = /(SETTINGS|CONFIG|RETENTION|LEGAL_HOLD)/;

const detailsText = (d: unknown) => {
  try {
    return JSON.stringify(d ?? {});
  } catch {
    return '';
  }
};

/** A count a request named: bulk ids, rows exported, items. */
function sizeOf(d: unknown): number {
  const o = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
  for (const key of ['count', 'rows', 'items', 'total']) {
    const v = o[key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  const body = o.body && typeof o.body === 'object' ? (o.body as Record<string, unknown>) : {};
  for (const [key, v] of Object.entries(body)) {
    if (Array.isArray(v) && (key === 'ids' || /Ids$/.test(key))) return v.length;
  }
  return 1;
}

async function who(row: Row): Promise<string> {
  const id = row.actorId ?? row.performedBy;
  if (!id) return 'the system';
  const user = await prisma.user.findUnique({
    where: { id },
    select: { email: true, firstName: true, lastName: true, role: true },
  });
  if (!user) return `a deleted account (${id})`;
  const name = [user.firstName, user.lastName].filter(Boolean).join(' ');
  return `${name ? `${name} ` : ''}<${user.email}> (${row.actorRole ?? user.role})`;
}

const where = (row: Row) =>
  [row.ipAddress, [row.city, row.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ') ||
  'unknown';

async function rulesFor(row: Row, s: AuditSettings): Promise<AuditAlert[]> {
  const r = s.alerts.rules;
  const out: AuditAlert[] = [];
  const label = auditAction(row.action).label;
  const ok = row.outcome !== 'FAILED' && row.outcome !== 'INCOMPLETE';
  const base = async () => [
    { label: 'Action', value: `${label} (${row.action})` },
    { label: 'By', value: await who(row) },
    { label: 'Record', value: `${row.entity}${row.entityId ? ` ${row.entityId}` : ''}` },
    { label: 'From', value: where(row) },
  ];
  const text = detailsText(row.details);

  if (ok && r.newStaffAccount) {
    const madeStaff =
      row.action === 'CREATE_ADMIN' ||
      ((row.action === 'CREATE_USER' || row.action === 'UPDATE_USER_ROLE') &&
        /"(ADMIN|SUPER_ADMIN)"/.test(text));
    if (madeStaff) {
      out.push({
        rule: 'newStaffAccount',
        title: 'New staff account',
        summary: 'An account was created as, or made, an admin.',
        severity: 'CRITICAL',
        facts: await base(),
        key: row.id,
        entryIds: [row.id],
        linkQuery: `entry=${row.id}`,
      });
    }
  }
  if (ok && r.permissionGrant && PERMISSION_ACTIONS.has(row.action)) {
    out.push({
      rule: 'permissionGrant',
      title: 'Staff permissions changed',
      summary: `${label}: what an admin can do has changed.`,
      severity: 'WARNING',
      facts: await base(),
      key: row.id,
      entryIds: [row.id],
      linkQuery: `entry=${row.id}`,
    });
  }
  if (ok && r.staffMfaDisabled) {
    let staffMfaOff = row.action === 'ADMIN_MFA_DISABLE';
    if (!staffMfaOff && /MFA.*(DISABLE|RESET)|(DISABLE|RESET).*MFA/.test(row.action)) {
      const target =
        row.entity === 'User' && row.entityId ? row.entityId : (row.actorId ?? row.performedBy);
      const user = target
        ? await prisma.user.findUnique({ where: { id: target }, select: { role: true } })
        : null;
      staffMfaOff = Boolean(user && STAFF.has(user.role));
    }
    if (staffMfaOff) {
      out.push({
        rule: 'staffMfaDisabled',
        title: 'Staff two-factor turned off',
        summary: 'Two-factor sign-in was turned off or reset for a staff account.',
        severity: 'CRITICAL',
        facts: await base(),
        key: row.id,
        entryIds: [row.id],
        linkQuery: `entry=${row.id}`,
      });
    }
  }
  if (ok && r.bulkDeletion.enabled && DELETION.test(row.action)) {
    const size = sizeOf(row.details);
    if (size >= r.bulkDeletion.threshold) {
      out.push({
        rule: 'bulkDeletion',
        title: 'Bulk deletion',
        summary: `${size.toLocaleString('en-IN')} records deleted in one go (${label}).`,
        severity: 'WARNING',
        facts: [...(await base()), { label: 'Records', value: size.toLocaleString('en-IN') }],
        key: row.id,
        entryIds: [row.id],
        linkQuery: `entry=${row.id}`,
      });
    }
  }
  if (ok && r.bulkExport.enabled && EXPORTS.test(row.action)) {
    const size = sizeOf(row.details);
    if (row.action === 'AUDIT_LOG_EXPORTED' || size >= r.bulkExport.threshold) {
      out.push({
        rule: 'bulkExport',
        title:
          row.action === 'AUDIT_LOG_EXPORTED'
            ? 'Audit trail exported'
            : 'Large export of personal data',
        summary: `${label}: ${size.toLocaleString('en-IN')} rows.`,
        severity: row.action === 'AUDIT_LOG_EXPORTED' ? 'CRITICAL' : 'WARNING',
        facts: [...(await base()), { label: 'Rows', value: size.toLocaleString('en-IN') }],
        key: row.id,
        entryIds: [row.id],
        linkQuery: `entry=${row.id}`,
      });
    }
  }
  if (
    ok &&
    r.settingsChange &&
    SETTINGS.test(row.action) &&
    !row.action.startsWith('AUDIT_SAVED_VIEW')
  ) {
    out.push({
      rule: 'settingsChange',
      title: 'Settings changed',
      summary: `${label}.`,
      severity: row.action.startsWith('AUDIT_') ? 'CRITICAL' : 'NOTICE',
      facts: await base(),
      key: row.id,
      entryIds: [row.id],
      linkQuery: `entry=${row.id}`,
    });
  }
  return out;
}

/** Bursts of failed sign-ins in the window: by IP address and by the email tried. */
async function signInBursts(s: AuditSettings): Promise<AuditAlert[]> {
  const rule = s.alerts.rules.failedSignInBurst;
  if (!rule.enabled) return [];
  const since = new Date(Date.now() - rule.minutes * 60_000);
  const [byIp, byEmail] = await Promise.all([
    prisma.$queryRaw<Array<{ key: string; n: bigint; last: string }>>`
      SELECT "ipAddress" AS key, count(*) AS n, max(id) AS last FROM "AuditLog"
      WHERE "createdAt" >= ${since} AND outcome = 'FAILED' AND "ipAddress" IS NOT NULL
        AND action ~ '^(AUTH_SIGN_IN|AUTH_MFA_CHALLENGE|MFA_VERIFY_FAILED|MFA_RECOVERY)'
      GROUP BY 1 HAVING count(*) >= ${rule.threshold}`,
    prisma.$queryRaw<Array<{ key: string; n: bigint; last: string }>>`
      SELECT lower(details->'body'->>'email') AS key, count(*) AS n, max(id) AS last FROM "AuditLog"
      WHERE "createdAt" >= ${since} AND outcome = 'FAILED'
        AND details->'body'->>'email' IS NOT NULL
        AND action ~ '^(AUTH_SIGN_IN|AUTH_MFA_CHALLENGE|MFA_RECOVERY)'
      GROUP BY 1 HAVING count(*) >= ${rule.threshold}`,
  ]);
  const alerts: AuditAlert[] = [];
  for (const [kind, rows] of [
    ['IP address', byIp],
    ['account', byEmail],
  ] as const) {
    for (const row of rows) {
      alerts.push({
        rule: 'failedSignInBurst',
        title: `Failed sign-ins from one ${kind}`,
        summary: `${Number(row.n)} failed sign-in attempts in ${rule.minutes} minutes at ${kind === 'account' ? 'the account' : ''} ${row.key}.`,
        severity: Number(row.n) >= rule.threshold * 5 ? 'CRITICAL' : 'WARNING',
        facts: [
          { label: kind === 'account' ? 'Email tried' : 'IP address', value: row.key },
          { label: 'Failed attempts', value: String(Number(row.n)) },
          { label: 'Window', value: `${rule.minutes} minutes` },
        ],
        // Once per key per window
        key: `${kind}:${row.key}`,
        windowSeconds: rule.minutes * 60,
        entryIds: [row.last],
        linkQuery: `${kind === 'account' ? 'q' : 'ip'}=${encodeURIComponent(row.key)}&outcome=FAILED`,
      });
    }
  }
  return alerts;
}

/** Deletions one after another by one person: the threshold within 10 minutes. */
async function deletionRuns(s: AuditSettings): Promise<AuditAlert[]> {
  const rule = s.alerts.rules.bulkDeletion;
  if (!rule.enabled) return [];
  const since = new Date(Date.now() - 10 * 60_000);
  const rows = await prisma.$queryRaw<Array<{ actor: string; n: bigint; last: string }>>`
    SELECT coalesce("actorId", "performedBy") AS actor, count(*) AS n, max(id) AS last FROM "AuditLog"
    WHERE "createdAt" >= ${since} AND coalesce(outcome, 'SUCCESS') = 'SUCCESS'
      AND coalesce("actorId", "performedBy") IS NOT NULL
      AND action ~ '(^|_)(DELETE|REMOVE|PURGE|ERASE)(_|$)|_DELETED$|_REMOVED$'
    GROUP BY 1 HAVING count(*) >= ${rule.threshold}`;
  const out: AuditAlert[] = [];
  for (const row of rows) {
    const user = await prisma.user.findUnique({
      where: { id: row.actor },
      select: { email: true },
    });
    out.push({
      rule: 'bulkDeletion',
      title: 'Many deletions by one person',
      summary: `${Number(row.n)} deletions in 10 minutes by ${user?.email ?? row.actor}.`,
      severity: 'WARNING',
      facts: [
        { label: 'By', value: user?.email ?? row.actor },
        { label: 'Deletions', value: String(Number(row.n)) },
      ],
      key: `run:${row.actor}`,
      windowSeconds: 600,
      entryIds: [row.last],
      linkQuery: `actorId=${row.actor}`,
    });
  }
  return out;
}

/** Audit writes that failed today: an alert on the first, and again as they grow tenfold. */
async function failedWriteAlert(s: AuditSettings): Promise<AuditAlert[]> {
  if (!s.alerts.rules.integrity) return [];
  const { failedWrites } = await import('./metrics');
  const { total, byAction } = await failedWrites();
  if (total === 0) return [];
  const step = Math.floor(Math.log10(total));
  return [
    {
      rule: 'integrity',
      title: 'Audit entries could not be written',
      summary: `${total} audit ${total === 1 ? 'entry' : 'entries'} could not be written today: those actions are missing from the trail.`,
      severity: 'CRITICAL',
      facts: Object.entries(byAction)
        .slice(0, 8)
        .map(([action, n]) => ({ label: action, value: String(n) })),
      key: `failed-writes:${new Date().toISOString().slice(0, 10)}:${step}`,
      windowSeconds: 86_400,
    },
  ];
}

/** Check the entries written since last time against the rules (every minute). */
export async function evaluateAlertRules(): Promise<{ checked: number; raised: number }> {
  const s = await getAuditSettings();
  const { redis } = await import('../config/redis');
  const saved = await redis.get(CURSOR_KEY).catch(() => null);
  const [at, id] = saved ? saved.split('|') : [];
  const cursor =
    at && id ? { at: new Date(at), id } : { at: new Date(Date.now() - 2 * 60_000), id: '' };

  const rows: Row[] = await prisma.auditLog.findMany({
    where: {
      OR: [{ sealedAt: { gt: cursor.at } }, { sealedAt: cursor.at, id: { gt: cursor.id } }],
    },
    orderBy: [{ sealedAt: 'asc' }, { id: 'asc' }],
    take: 2_000,
    select: {
      id: true,
      action: true,
      entity: true,
      entityId: true,
      actorId: true,
      performedBy: true,
      actorRole: true,
      outcome: true,
      ipAddress: true,
      city: true,
      country: true,
      details: true,
      sealedAt: true,
      createdAt: true,
    },
  });
  let raised = 0;
  if (s.alerts.enabled) {
    const alerts: AuditAlert[] = [];
    for (const row of rows) {
      if (row.action === 'AUDIT_ALERT_RAISED') continue;
      alerts.push(...(await rulesFor(row, s)));
    }
    alerts.push(
      ...(await signInBursts(s)),
      ...(await deletionRuns(s)),
      ...(await failedWriteAlert(s))
    );
    for (const alert of alerts) {
      if (await raiseAlert(alert, s).catch(() => false)) raised++;
    }
  }
  const last = rows[rows.length - 1];
  if (last?.sealedAt) {
    await redis.set(CURSOR_KEY, `${last.sealedAt.toISOString()}|${last.id}`).catch(() => undefined);
  } else if (!saved) {
    await redis.set(CURSOR_KEY, `${cursor.at.toISOString()}|`).catch(() => undefined);
  }
  return { checked: rows.length, raised };
}

// ── The weekly summary ───────────────────────────────────────────────────

/** Last week (Monday to Sunday, IST) in the trail, to the super admins (Mondays). */
export async function sendWeeklySummary(): Promise<{ sent: number; skipped?: string }> {
  const s = await getAuditSettings();
  if (!s.weeklySummary.enabled) return { sent: 0, skipped: 'turned off' };
  const IST_MS = 330 * 60_000;
  const nowIst = new Date(Date.now() + IST_MS);
  const dow = (nowIst.getUTCDay() + 6) % 7; // Monday 0
  const thisMondayIst = Date.UTC(
    nowIst.getUTCFullYear(),
    nowIst.getUTCMonth(),
    nowIst.getUTCDate() - dow
  );
  const end = new Date(thisMondayIst - IST_MS);
  const start = new Date(end.getTime() - 7 * 86_400_000);
  const fmt = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const week = `${fmt.format(start)} – ${fmt.format(new Date(end.getTime() - 1))} ${new Date(end.getTime() - 1).getUTCFullYear()}`;

  const range = { gte: start, lt: end };
  const [total, failed, byCategory, top, alerts, exports, settingsChanges, runs] =
    await Promise.all([
      prisma.auditLog.count({ where: { createdAt: range } }),
      prisma.auditLog.count({ where: { createdAt: range, outcome: 'FAILED' } }),
      prisma.auditLog.groupBy({
        by: ['category'],
        where: { createdAt: range },
        _count: { _all: true },
      }),
      prisma.$queryRaw<Array<{ actor: string; n: bigint }>>`
      SELECT coalesce("actorId", "performedBy") AS actor, count(*) AS n FROM "AuditLog"
      WHERE "createdAt" >= ${start} AND "createdAt" < ${end} AND coalesce("actorId", "performedBy") IS NOT NULL
      GROUP BY 1 ORDER BY n DESC LIMIT 5`,
      prisma.auditLog.count({ where: { createdAt: range, action: 'AUDIT_ALERT_RAISED' } }),
      prisma.auditLog.count({
        where: {
          createdAt: range,
          OR: [{ action: { contains: 'EXPORT' } }, { action: { contains: 'BULK_DOWNLOAD' } }],
        },
      }),
      prisma.auditLog.count({
        where: {
          createdAt: range,
          OR: ['SETTINGS', 'CONFIG', 'RETENTION', 'LEGAL_HOLD'].map((w) => ({
            action: { contains: w },
          })),
        },
      }),
      prisma.auditIntegrityRun.findMany({ where: { finishedAt: range } }),
    ]);
  const people = await prisma.user.findMany({
    where: { id: { in: top.map((t) => t.actor) } },
    select: { id: true, email: true, firstName: true, lastName: true },
  });
  const name = (id: string) => {
    const p = people.find((x) => x.id === id);
    return p ? [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email : 'Deleted account';
  };
  const integrity = runs.reduce(
    (acc, r) => {
      const counts = (r.counts ?? {}) as Record<string, number>;
      const gaps = Array.isArray(r.gaps) ? r.gaps.length : 0;
      return {
        checked: acc.checked + r.checked,
        changed: acc.changed + (counts.CHANGED ?? 0),
        chainBreaks: acc.chainBreaks + r.chainBreaks,
        gaps: acc.gaps + gaps,
      };
    },
    { checked: 0, changed: 0, chainBreaks: 0, gaps: 0 }
  );

  const [{ auditWeeklySummaryEmail }, { emailQueue }] = await Promise.all([
    import('../templates/email/audit'),
    import('../jobs/email.queue'),
  ]);
  const tmpl = auditWeeklySummaryEmail({
    week,
    total,
    failed,
    byCategory: byCategory
      .map((c) => ({
        label: c.category
          ? (CATEGORY_LABELS[c.category as keyof typeof CATEGORY_LABELS] ?? c.category)
          : 'Not categorised',
        count: (c._count as { _all: number })._all,
      }))
      .sort((a, b) => b.count - a.count),
    topActors: top.map((t) => ({ name: name(t.actor), count: Number(t.n) })),
    alerts,
    exports,
    settingsChanges,
    integrity,
    link: `${siteUrl()}/admin/audit-logs?tab=dashboard`,
  });
  const admins = await prisma.user.findMany({
    where: { role: Role.SUPER_ADMIN, isActive: true, isSuspended: false },
    select: { id: true, email: true },
  });
  const to = [...new Set([...admins.map((a) => a.email), ...s.alerts.recipients])];
  for (const address of to) {
    await emailQueue
      .add('send-email', { to: address, subject: tmpl.subject, html: tmpl.html, text: tmpl.text })
      .catch(() => undefined);
  }
  const { notificationService } = await import('../services/notification.service');
  for (const admin of admins) {
    await notificationService
      .send({
        userId: admin.id,
        title: `Audit summary for ${week}`,
        message: `${total} entries, ${failed} failed attempts, ${alerts} alerts.`,
        type: NotificationType.INFO,
        category: 'security',
        link: '/admin/audit-logs?tab=dashboard',
        channels: ['in_app'],
      })
      .catch(() => undefined);
  }
  const { AuditService } = await import('../services/audit.service');
  await AuditService.log({
    action: 'AUDIT_WEEKLY_SUMMARY_SENT',
    entity: 'AuditLog',
    entityId: start.toISOString().slice(0, 10),
    performedBy: null,
    details: { week, total, failed, alerts, recipients: to.length },
  });
  return { sent: to.length };
}
