/**
 * Needs attention (visitor analytics, 16 Nov 2026): an hourly check of the
 * visitor analytics that raises an alert for what someone should look at,
 * and clears it once it no longer holds:
 *
 *   - visits falling sharply (or rising sharply: a campaign, a mention, robots)
 *   - no page views at all for hours (the tracker broke)
 *   - a kind of page, a channel, a conversion or the sign-up, sign-in and
 *     enquiry pages losing half their visits or more
 *   - a landing page most leave at once
 *   - a page not found that people keep reaching
 *   - script errors, rage clicks, dead clicks
 *   - a slow page (Google's Web Vitals)
 *
 * Automated visits don't count (tracking/real-visits.ts): before 24 Dec 2026
 * their coming and going raised most of the alerts. Only the tracker's own
 * rule takes every page view.
 *
 * One alert per rule and thing (`<rule>:<subject>`). Staff acknowledge,
 * snooze or resolve it (/super-admin/conversions, Needs attention); a
 * snoozed alert stays quiet until its time; a resolved one opens again if it
 * comes back. New critical alerts are sent to the staff who can read the
 * reports, in the app.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { CONVERSIONS } from '../catalog';
import { realVisit } from '../real-visits';
import { DAY_MS, conversionsScopeOf } from '../scope';
import { KEY_PAGE_LABEL } from './ctas';
import { KEY_PAGE_TYPES, convertedCte, num, numOrNull, p75, viewFilters } from './sql';

const HOUR_MS = 60 * 60 * 1000;
type Raw = Record<string, unknown>;

export type Severity = 'critical' | 'warning' | 'info';
export type AlertStatus = 'open' | 'acknowledged' | 'snoozed' | 'resolved';

export interface AlertCandidate {
  rule: string;
  severity: Severity;
  subject: string | null;
  title: string;
  detail: string;
  metric: number | null;
  baseline: number | null;
}

/** Every rule the check runs, with what it watches (shown on the tab) */
export const ATTENTION_RULES: Array<{ rule: string; label: string; watches: string }> = [
  {
    rule: 'traffic_drop',
    label: 'Visits falling',
    watches: 'Visits in the last 24 hours against the daily average of the week before.',
  },
  {
    rule: 'traffic_spike',
    label: 'Visits jumping',
    watches: 'Three times the usual visits in a day: a campaign or a mention, usually.',
  },
  {
    rule: 'tracking_silent',
    label: 'Tracker silent',
    watches: 'No page views at all for three hours while there usually are.',
  },
  {
    rule: 'page_drop',
    label: 'A page losing visitors',
    watches: 'A kind of page with 100+ views last week and 40% fewer or less this week.',
  },
  {
    rule: 'channel_drop',
    label: 'A channel losing visits',
    watches: 'A traffic channel with half the visits of the week before.',
  },
  {
    rule: 'key_page_drop',
    label: 'Sign-up, sign-in or enquiry pages losing visits',
    watches:
      'The pages people sign up, sign in, enquire or get in touch on, against the week before.',
  },
  {
    rule: 'conversion_drop',
    label: 'Conversions falling',
    watches: 'A conversion at half its count of the week before or less.',
  },
  {
    rule: 'landing_bounce',
    label: 'Landing page most leave',
    watches: 'A landing page with 50+ visits this week where 75% or more leave at once.',
  },
  {
    rule: 'not_found',
    label: 'Page not found',
    watches: 'A missing page reached 10 times or more this week.',
  },
  {
    rule: 'js_errors',
    label: 'Script errors',
    watches: 'A kind of page with 20 or more script errors in the last 24 hours.',
  },
  {
    rule: 'rage_clicks',
    label: 'Rage clicks',
    watches: 'Something clicked fast and repeatedly in frustration, 15 times or more this week.',
  },
  {
    rule: 'dead_clicks',
    label: 'Dead clicks',
    watches: 'Something that looks clickable, clicked 30 times or more this week with no effect.',
  },
  {
    rule: 'slow_page',
    label: 'Slow page',
    watches: 'A kind of page whose Web Vitals (75th percentile) are poor by Google’s measure.',
  },
];

const pct = (share: number) => `${Math.round(share * 100)}%`;
const fewer = (now: number, before: number) => (before > 0 ? 1 - now / before : 0);

/** Everything that needs attention now, by every rule */
export async function evaluateAttention(now = new Date()): Promise<AlertCandidate[]> {
  const day = new Date(now.getTime() - DAY_MS);
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const twoWeeks = new Date(now.getTime() - 14 * DAY_MS);
  const eightDays = new Date(now.getTime() - 8 * DAY_MS);
  const threeHours = new Date(now.getTime() - 3 * HOUR_MS);
  const out: AlertCandidate[] = [];
  const since = (from: Date) =>
    conversionsScopeOf({ from: from.toISOString(), to: now.toISOString() });

  const [
    traffic,
    silent,
    pages,
    channels,
    keyPages,
    conversions,
    landings,
    notFound,
    errors,
    rage,
    dead,
    slow,
  ] = await Promise.all([
    prisma.$queryRaw<Raw[]>`
      SELECT COUNT(DISTINCT v."sessionId") FILTER (WHERE v."createdAt" >= ${day})::int AS today,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE v."createdAt" < ${day})::int AS week
      FROM "PageView" v WHERE ${viewFilters(since(eightDays))}`,
    prisma.$queryRaw<Raw[]>`
      SELECT COUNT(*) FILTER (WHERE v."createdAt" >= ${threeHours})::int AS recent,
             COUNT(*) FILTER (WHERE v."createdAt" < ${day})::int AS week
      FROM "PageView" v WHERE v."createdAt" >= ${eightDays} AND v."createdAt" < ${now}`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."route" AS key,
             COUNT(*) FILTER (WHERE v."createdAt" >= ${week})::int AS now,
             COUNT(*) FILTER (WHERE v."createdAt" < ${week})::int AS before
      FROM "PageView" v WHERE ${viewFilters(since(twoWeeks))}
      GROUP BY 1 HAVING COUNT(*) FILTER (WHERE v."createdAt" < ${week}) >= 100`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."channel" AS key,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE v."createdAt" >= ${week})::int AS now,
             COUNT(DISTINCT v."sessionId") FILTER (WHERE v."createdAt" < ${week})::int AS before
      FROM "PageView" v WHERE ${viewFilters(since(twoWeeks))}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."pageType" AS key,
             COUNT(*) FILTER (WHERE v."createdAt" >= ${week})::int AS now,
             COUNT(*) FILTER (WHERE v."createdAt" < ${week})::int AS before
      FROM "PageView" v
      WHERE ${viewFilters(since(twoWeeks))}
        AND v."pageType" IN (${Prisma.join([...KEY_PAGE_TYPES])})
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      SELECT e."name" AS key,
             COUNT(*) FILTER (WHERE e."createdAt" >= ${week})::int AS now,
             COUNT(*) FILTER (WHERE e."createdAt" < ${week})::int AS before
      FROM "TrackingEvent" e
      WHERE e."createdAt" >= ${twoWeeks} AND e."createdAt" < ${now}
        AND (${Prisma.join(
          CONVERSIONS.map((c) => Prisma.sql`(e."name" = ${c.name} AND e."source" = ${c.source})`),
          ' OR '
        )})
        AND COALESCE(e."props"->>'byStaff', 'false') <> 'true'
        AND ${realVisit(since(twoWeeks), Prisma.sql`e."sessionId"`)}
      GROUP BY 1`,
    prisma.$queryRaw<Raw[]>`
      WITH ${convertedCte(since(week))},
      sv AS (
        SELECT v."sessionId", COUNT(*)::int AS n, SUM(v."activeMs")::bigint AS a
        FROM "PageView" v WHERE ${viewFilters(since(week))}
        GROUP BY 1
      )
      SELECT v."route" AS key, COUNT(*)::int AS entries,
             COUNT(*) FILTER (WHERE sv.n = 1 AND sv.a < 10000 AND cs."sessionId" IS NULL)::int AS bounces
      FROM "PageView" v JOIN sv ON sv."sessionId" = v."sessionId"
      LEFT JOIN cs ON cs."sessionId" = v."sessionId"
      WHERE ${viewFilters(since(week))} AND v."entry"
      GROUP BY 1 HAVING COUNT(*) >= 50`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."path" AS key, COUNT(*)::int AS views
      FROM "PageView" v
      WHERE ${viewFilters(since(week))} AND v."status" = 404
      GROUP BY 1 HAVING COUNT(*) >= 10 ORDER BY views DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."route" AS key, SUM(v."jsErrors")::int AS errors, COUNT(*)::int AS views
      FROM "PageView" v WHERE ${viewFilters(since(day))}
      GROUP BY 1 HAVING SUM(v."jsErrors") >= 20 ORDER BY errors DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      SELECT c."path", COALESCE(c."label", c."element", 'something') AS what, COUNT(*)::int AS clicks
      FROM "PageClick" c
      WHERE c."createdAt" >= ${week} AND c."createdAt" < ${now} AND c."kind" = 'rage'
      GROUP BY 1, 2 HAVING COUNT(*) >= 15 ORDER BY clicks DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      SELECT c."path", COALESCE(c."label", c."element", 'something') AS what, COUNT(*)::int AS clicks
      FROM "PageClick" c
      WHERE c."createdAt" >= ${week} AND c."createdAt" < ${now} AND c."kind" = 'dead'
      GROUP BY 1, 2 HAVING COUNT(*) >= 30 ORDER BY clicks DESC LIMIT 15`,
    prisma.$queryRaw<Raw[]>`
      SELECT v."route" AS key, COUNT(v."lcpMs")::int AS samples,
             ${p75(Prisma.sql`v."lcpMs"`, 20)} AS lcp, ${p75(Prisma.sql`v."inpMs"`, 20)} AS inp,
             ${p75(Prisma.sql`v."cls"`, 20)} AS cls
      FROM "PageView" v WHERE ${viewFilters(since(week))}
      GROUP BY 1 HAVING COUNT(v."lcpMs") >= 20`,
  ]);

  // ── Visits, today against the week before ──
  const t = traffic[0] ?? {};
  const today = num(t.today);
  const usual = num(t.week) / 7;
  if (usual >= 50 && today <= usual * 0.7) {
    out.push({
      rule: 'traffic_drop',
      severity: today <= usual * 0.5 ? 'critical' : 'warning',
      subject: null,
      title: `Visits down ${pct(fewer(today, usual))} in the last 24 hours`,
      detail: `${today} visits in the last 24 hours, against ${Math.round(usual)} a day the week before.`,
      metric: today,
      baseline: Math.round(usual),
    });
  }
  if (usual >= 20 && today >= usual * 3) {
    out.push({
      rule: 'traffic_spike',
      severity: 'info',
      subject: null,
      title: `Visits ${Math.round(today / usual)}× the usual in the last 24 hours`,
      detail: `${today} visits against ${Math.round(usual)} a day the week before: a campaign or a mention, usually (Traffic by channel and Geography show where from).`,
      metric: today,
      baseline: Math.round(usual),
    });
  }

  // ── The tracker itself ──
  const s = silent[0] ?? {};
  const usualThreeHours = (num(s.week) / (7 * 24)) * 3;
  if (usualThreeHours >= 30 && num(s.recent) === 0) {
    out.push({
      rule: 'tracking_silent',
      severity: 'critical',
      subject: null,
      title: 'No page views recorded for three hours',
      detail: `About ${Math.round(usualThreeHours)} page views usually arrive every three hours. The page tracker, /api/track or the first-party record setting may be off.`,
      metric: 0,
      baseline: Math.round(usualThreeHours),
    });
  }

  // ── Pages, channels, key pages and conversions losing ground ──
  for (const r of pages) {
    const a = num(r.now);
    const b = num(r.before);
    if (a > b * 0.6) continue;
    out.push({
      rule: 'page_drop',
      severity: a <= b * 0.4 ? 'critical' : 'warning',
      subject: String(r.key),
      title: `${String(r.key)}: ${pct(fewer(a, b))} fewer views this week`,
      detail: `${a} views in the last 7 days, against ${b} the 7 days before.`,
      metric: a,
      baseline: b,
    });
  }
  for (const r of channels) {
    const a = num(r.now);
    const b = num(r.before);
    if (b < 100 || a > b * 0.5) continue;
    out.push({
      rule: 'channel_drop',
      severity: 'warning',
      subject: String(r.key),
      title: `${String(r.key)}: visits down ${pct(fewer(a, b))} this week`,
      detail: `${a} visits from ${String(r.key)} in the last 7 days, against ${b} the 7 days before.`,
      metric: a,
      baseline: b,
    });
  }
  for (const r of keyPages) {
    const a = num(r.now);
    const b = num(r.before);
    if (b < 50 || a > b * 0.5) continue;
    out.push({
      rule: 'key_page_drop',
      severity: 'warning',
      subject: String(r.key),
      title: `Fewer people reach the ${(KEY_PAGE_LABEL[String(r.key) as keyof typeof KEY_PAGE_LABEL] ?? String(r.key)).toLowerCase()}: down ${pct(fewer(a, b))}`,
      detail: `${a} views in the last 7 days, against ${b} the 7 days before. Check the buttons and links that lead there (Entry points & CTAs).`,
      metric: a,
      baseline: b,
    });
  }
  const conversionLabel = new Map(CONVERSIONS.map((c) => [c.name, c]));
  for (const r of conversions) {
    const a = num(r.now);
    const b = num(r.before);
    if (b < 10 || a > b * 0.5) continue;
    const def = conversionLabel.get(String(r.key));
    out.push({
      rule: 'conversion_drop',
      severity: def?.primary ? 'critical' : 'warning',
      subject: String(r.key),
      title: `${def?.label ?? String(r.key)}: down ${pct(fewer(a, b))} this week`,
      detail: `${a} in the last 7 days, against ${b} the 7 days before.`,
      metric: a,
      baseline: b,
    });
  }

  // ── Landing pages, missing pages, errors and clicks ──
  for (const r of landings) {
    const entries = num(r.entries);
    const share = num(r.bounces) / entries;
    if (share < 0.75) continue;
    out.push({
      rule: 'landing_bounce',
      severity: share >= 0.9 ? 'critical' : 'warning',
      subject: String(r.key),
      title: `${String(r.key)}: ${pct(share)} of visits leave at once`,
      detail: `${num(r.bounces)} of ${entries} visits that began here this week left within 10 seconds, without opening another page or converting.`,
      metric: share,
      baseline: 0.75,
    });
  }
  for (const r of notFound) {
    const views = num(r.views);
    out.push({
      rule: 'not_found',
      severity: views >= 50 ? 'critical' : 'warning',
      subject: String(r.key),
      title: `Page not found reached ${views} times: ${String(r.key)}`,
      detail:
        'Fix or redirect the link that leads here (Problems shows the pages and sites it comes from).',
      metric: views,
      baseline: null,
    });
  }
  for (const r of errors) {
    const n = num(r.errors);
    out.push({
      rule: 'js_errors',
      severity: n >= 100 ? 'critical' : 'warning',
      subject: String(r.key),
      title: `${n} script errors on ${String(r.key)} in 24 hours`,
      detail: `Across ${num(r.views)} page views. Problems lists the messages.`,
      metric: n,
      baseline: null,
    });
  }
  for (const r of rage) {
    out.push({
      rule: 'rage_clicks',
      severity: 'warning',
      subject: `${String(r.path)} · ${String(r.what)}`.slice(0, 200),
      title: `Rage clicks on “${String(r.what).slice(0, 60)}”, ${String(r.path)}`,
      detail: `${num(r.clicks)} rage clicks this week: something people expect to work, doesn’t (see the page’s heatmap).`,
      metric: num(r.clicks),
      baseline: null,
    });
  }
  for (const r of dead) {
    out.push({
      rule: 'dead_clicks',
      severity: 'info',
      subject: `${String(r.path)} · ${String(r.what)}`.slice(0, 200),
      title: `Dead clicks on “${String(r.what).slice(0, 60)}”, ${String(r.path)}`,
      detail: `${num(r.clicks)} clicks this week on something that looks clickable and does nothing.`,
      metric: num(r.clicks),
      baseline: null,
    });
  }
  for (const r of slow) {
    const lcp = numOrNull(r.lcp);
    const inp = numOrNull(r.inp);
    const cls = numOrNull(r.cls);
    const issues: string[] = [];
    if (lcp !== null && lcp > 4000) issues.push(`largest paint ${(lcp / 1000).toFixed(1)} s`);
    if (inp !== null && inp > 500) issues.push(`response to input ${Math.round(inp)} ms`);
    if (cls !== null && cls > 0.25) issues.push(`layout shift ${cls.toFixed(2)}`);
    if (!issues.length) continue;
    out.push({
      rule: 'slow_page',
      severity: 'warning',
      subject: String(r.key),
      title: `Slow page: ${String(r.key)}`,
      detail: `Poor by Google’s measure (75th percentile, ${num(r.samples)} page views this week): ${issues.join(', ')}.`,
      metric: lcp,
      baseline: 4000,
    });
  }
  return out;
}

export const alertKey = (c: Pick<AlertCandidate, 'rule' | 'subject'>) =>
  `${c.rule}:${c.subject ?? 'site'}`.slice(0, 250);

/**
 * Raise, update and clear the alerts: what the rules found is opened (or
 * kept as staff left it: acknowledged, or snoozed until its time), what they
 * no longer find is resolved. Returns what changed.
 */
export async function runAttentionCheck(now = new Date()): Promise<{
  raised: number;
  updated: number;
  resolved: number;
}> {
  const found = await evaluateAttention(now);
  const keys = found.map(alertKey);
  const existing = await prisma.analyticsAlert.findMany({ where: { key: { in: keys } } });
  const byKey = new Map(existing.map((a) => [a.key, a]));
  let raised = 0;
  let updated = 0;
  const fresh: AlertCandidate[] = [];

  for (const c of found) {
    const key = alertKey(c);
    const had = byKey.get(key);
    const values = {
      rule: c.rule,
      severity: c.severity,
      title: c.title.slice(0, 300),
      detail: c.detail.slice(0, 1000),
      subject: c.subject,
      metric: c.metric,
      baseline: c.baseline,
      lastSeenAt: now,
    };
    if (!had) {
      await prisma.analyticsAlert.create({
        data: { key, ...values, status: 'open', firstSeenAt: now },
      });
      raised++;
      fresh.push(c);
      continue;
    }
    // Back after being resolved, or its snooze is over: open again
    const reopen =
      had.status === 'resolved' ||
      (had.status === 'snoozed' && (!had.snoozedUntil || had.snoozedUntil <= now));
    await prisma.analyticsAlert.update({
      where: { id: had.id },
      data: {
        ...values,
        ...(reopen
          ? { status: 'open', resolvedAt: null, snoozedUntil: null, timesSeen: { increment: 1 } }
          : {}),
      },
    });
    if (reopen) {
      raised++;
      if (had.status === 'resolved') fresh.push(c);
    } else updated++;
  }

  const { count: resolved } = await prisma.analyticsAlert.updateMany({
    where: { status: { in: ['open', 'acknowledged', 'snoozed'] }, key: { notIn: keys } },
    data: { status: 'resolved', resolvedAt: now, snoozedUntil: null },
  });

  const critical = fresh.filter((c) => c.severity === 'critical');
  if (critical.length) await tellStaff(critical);
  if (raised || resolved) {
    logger.info(`Analytics attention: ${raised} raised, ${updated} updated, ${resolved} resolved`);
  }
  return { raised, updated, resolved };
}

/** New critical alerts, in the app, to the staff who read the reports */
async function tellStaff(alerts: AlertCandidate[]): Promise<void> {
  try {
    const { staffWith } = await import('../../services/assisted-hiring-notify');
    const { notificationService } = await import('../../services/notification.service');
    const staff = await staffWith('analytics.conversions');
    const title =
      alerts.length === 1 ? alerts[0].title : `${alerts.length} analytics alerts need attention`;
    const message =
      alerts.length === 1
        ? alerts[0].detail
        : alerts
            .slice(0, 5)
            .map((a) => `• ${a.title}`)
            .join('\n');
    for (const person of staff) {
      await notificationService.send({
        userId: person.id,
        title: title.slice(0, 200),
        message: message.slice(0, 1000),
        type: 'WARNING',
        category: 'analytics',
        link: '/super-admin/conversions?tab=attention',
        metadata: { kind: 'analytics_alert', rules: alerts.map((a) => a.rule) },
        channels: ['in_app'],
      });
    }
  } catch (error) {
    logger.warn(`Analytics alerts not sent to staff: ${(error as Error).message}`);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// The list and staff's actions
// ═══════════════════════════════════════════════════════════════════════

export interface AlertView {
  id: string;
  key: string;
  rule: string;
  ruleLabel: string;
  severity: Severity;
  status: AlertStatus;
  title: string;
  detail: string;
  subject: string | null;
  metric: number | null;
  baseline: number | null;
  firstSeenAt: string;
  lastSeenAt: string;
  timesSeen: number;
  snoozedUntil: string | null;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

export interface AttentionList {
  alerts: AlertView[];
  counts: Record<AlertStatus, number>;
  bySeverity: Record<Severity, number>;
  rules: typeof ATTENTION_RULES;
  lastCheckedAt: string | null;
}

const SEVERITY_ORDER: Record<string, number> = { critical: 0, warning: 1, info: 2 };
const RULE_LABEL = new Map(ATTENTION_RULES.map((r) => [r.rule, r.label]));

export async function listAlerts(status?: AlertStatus | 'active'): Promise<AttentionList> {
  const where: Prisma.AnalyticsAlertWhereInput =
    !status || status === 'active'
      ? { status: { in: ['open', 'acknowledged', 'snoozed'] } }
      : { status };
  const [rows, grouped, latest] = await Promise.all([
    prisma.analyticsAlert.findMany({ where, orderBy: { lastSeenAt: 'desc' }, take: 300 }),
    prisma.analyticsAlert.groupBy({ by: ['status', 'severity'], _count: { _all: true } }),
    prisma.analyticsAlert.findFirst({
      orderBy: { lastSeenAt: 'desc' },
      select: { lastSeenAt: true },
    }),
  ]);
  const people = await prisma.user.findMany({
    where: {
      id: { in: [...new Set(rows.map((r) => r.acknowledgedBy).filter(Boolean))] as string[] },
    },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const nameOf = new Map(
    people.map((p) => [p.id, [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.email])
  );
  const counts: Record<AlertStatus, number> = { open: 0, acknowledged: 0, snoozed: 0, resolved: 0 };
  const bySeverity: Record<Severity, number> = { critical: 0, warning: 0, info: 0 };
  for (const g of grouped) {
    counts[g.status as AlertStatus] = (counts[g.status as AlertStatus] ?? 0) + g._count._all;
    if (g.status === 'open') {
      bySeverity[g.severity as Severity] =
        (bySeverity[g.severity as Severity] ?? 0) + g._count._all;
    }
  }
  return {
    alerts: rows
      .sort(
        (a, b) =>
          (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) ||
          b.lastSeenAt.getTime() - a.lastSeenAt.getTime()
      )
      .map((a) => ({
        id: a.id,
        key: a.key,
        rule: a.rule,
        ruleLabel: RULE_LABEL.get(a.rule) ?? a.rule,
        severity: a.severity as Severity,
        status: a.status as AlertStatus,
        title: a.title,
        detail: a.detail,
        subject: a.subject,
        metric: a.metric,
        baseline: a.baseline,
        firstSeenAt: a.firstSeenAt.toISOString(),
        lastSeenAt: a.lastSeenAt.toISOString(),
        timesSeen: a.timesSeen,
        snoozedUntil: a.snoozedUntil?.toISOString() ?? null,
        acknowledgedBy: a.acknowledgedBy
          ? (nameOf.get(a.acknowledgedBy) ?? 'A staff member')
          : null,
        acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
        resolvedAt: a.resolvedAt?.toISOString() ?? null,
      })),
    counts,
    bySeverity,
    rules: ATTENTION_RULES,
    lastCheckedAt: latest?.lastSeenAt.toISOString() ?? null,
  };
}

export type AlertAction = 'acknowledge' | 'snooze' | 'resolve' | 'reopen';

/** A staff member's action on an alert; returns the alert's status before and after */
export async function actOnAlert(
  id: string,
  action: AlertAction,
  userId: string,
  snoozeDays = 7,
  now = new Date()
): Promise<{ before: string; after: string; key: string } | null> {
  const alert = await prisma.analyticsAlert.findUnique({ where: { id } });
  if (!alert) return null;
  const data: Prisma.AnalyticsAlertUpdateInput =
    action === 'acknowledge'
      ? { status: 'acknowledged', acknowledgedBy: userId, acknowledgedAt: now, snoozedUntil: null }
      : action === 'snooze'
        ? {
            status: 'snoozed',
            snoozedUntil: new Date(now.getTime() + snoozeDays * DAY_MS),
            acknowledgedBy: userId,
            acknowledgedAt: now,
          }
        : action === 'resolve'
          ? { status: 'resolved', resolvedAt: now, snoozedUntil: null }
          : { status: 'open', resolvedAt: null, snoozedUntil: null };
  const updated = await prisma.analyticsAlert.update({ where: { id }, data });
  return { before: alert.status, after: updated.status, key: alert.key };
}

/** Open alerts that need a look (the sidebar's counter): critical and warning, not snoozed */
export async function openAlertCount(): Promise<number> {
  return prisma.analyticsAlert.count({
    where: { status: 'open', severity: { in: ['critical', 'warning'] } },
  });
}
