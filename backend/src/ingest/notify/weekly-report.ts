import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { externalJobsWeeklyReportEmail } from '../../templates/email/external-jobs';
import { DEFAULT_NOTIFY_PREFS, getAllNotifyPrefs } from '../policy/global-settings';
import { ingestAdminNotifications } from '../metrics';
import { analytics } from '../admin/analytics';
import { istDate } from '../admin/util';
import { superAdmins } from './admin';

/**
 * The weekly external jobs report (free-routes §3.17): the last seven days
 * against the seven before, emailed to each super-admin who wants it
 * (Settings → notifications). Mondays at 09:00 IST; once a week.
 */

const SENT_KEY = 'ingest.weeklyReport.lastSent';

function row(label: string, c: { current: number; previous: number; deltaPct: number | null }) {
  return {
    label,
    current: c.current.toLocaleString('en-IN'),
    previous: c.previous.toLocaleString('en-IN'),
    change: c.deltaPct === null ? '—' : `${c.deltaPct > 0 ? '+' : ''}${c.deltaPct}%`,
  };
}

export async function sendWeeklyReport(now = new Date()): Promise<number> {
  const yesterday = new Date(istDate(now).getTime() - 86_400_000);
  const week = yesterday.toISOString().slice(0, 10);
  const marker = await prisma.systemConfig.findUnique({ where: { key: SENT_KEY } });
  if ((marker?.value as { week?: string } | null)?.week === week) return 0;
  await prisma.systemConfig.upsert({
    where: { key: SENT_KEY },
    create: { key: SENT_KEY, value: { week } },
    update: { value: { week } },
  });
  const from = new Date(yesterday.getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  const data = await analytics({ from, to: week, compare: 'yes' });
  const base = (env.FRONTEND_URL ?? 'https://hireadda.in').replace(/\/$/, '');
  const rows = [
    row('Live external jobs (end of week)', data.engine.activeOnLastDay),
    row('Jobs added', data.engine.added),
    row('Jobs updated', data.engine.updated),
    row('Jobs closed', data.engine.closed),
    row('Job page visits', data.engagement.views),
    row('Apply clicks', data.engagement.applyClicks),
    row('Unique clickers', data.engagement.uniqueClickers),
    row('Saves', data.engagement.saves),
    row('Runs', data.runs.total),
    row('Failed runs', data.runs.failed),
    row('Suspect runs', data.runs.suspect),
  ];
  const facts = [
    `External share of live jobs: ${data.engine.externalSharePct ?? 0}%`,
    `Engine uptime: ${data.engine.uptimePct ?? 0}%`,
    `Dead-link rate: ${data.quality.deadLinkRatePct ?? 0}% (target under 3%)`,
    `Click-through: ${data.engagement.clickThroughPct ?? 0}%`,
    `Reports handled within SLA: ${data.quality.reports.withinSlaPct ?? 100}%`,
    `Notices sent: ${data.notices.sent}; opt-outs ${data.notices.optOutRatePct ?? 0}%, consents ${data.notices.consentRatePct ?? 0}%`,
    `Records waiting: ${data.warehouse.backlog.map((b) => `${b.count} ${b.state.toLowerCase()}`).join(', ') || 'none'}`,
  ];
  const mail = externalJobsWeeklyReportEmail({
    from: data.range.from,
    to: data.range.to,
    rows,
    facts,
    link: `${base}/super-admin/external-jobs/analytics?from=${data.range.from}&to=${data.range.to}`,
  });
  const [admins, prefs] = await Promise.all([superAdmins(), getAllNotifyPrefs()]);
  const { emailQueue } = await import('../../jobs/email.queue');
  let sent = 0;
  for (const admin of admins) {
    if (!(prefs[admin.id] ?? DEFAULT_NOTIFY_PREFS).weeklyReport) continue;
    await emailQueue.add('send-email', { to: admin.email, ...mail });
    sent++;
  }
  if (sent) ingestAdminNotifications.inc({ channel: 'email' }, sent);
  return sent;
}
