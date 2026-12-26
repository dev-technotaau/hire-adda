import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { getDomain } from 'tldts';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import { ingestHttp } from '../http/client';
import { isHeld } from '../http/held';
import { notifyAdmins } from '../notify/admin';

/**
 * The government-notice change-watcher (free-routes §8, task 3.4)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Reads each allow-listed official page that lists recruitment notices
 * (robots-checked, paced, as the crawler identity) and flags notice links it
 * hasn't seen before, for an editor to enter within one business day. It
 * never turns a page into a job: the editor reads the notice and fills the
 * facts-only form. The first read of a page only records what's there.
 */

const NOTICE_HINT =
  /(recruit|notice|notification|advertis|vacanc|employment|career|exam|walk-?in|\.pdf$)/i;
const MAX_LINKS = 400;

export const watchCreateSchema = z.object({
  sourceId: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  url: z.string().url().max(1000),
  copyrightTerms: z
    .enum(['ACKNOWLEDGEMENT', 'PRIOR_PERMISSION', 'NONE'])
    .default('ACKNOWLEDGEMENT'),
  permissionRef: z.string().trim().max(500).optional(),
});
export const watchUpdateSchema = watchCreateSchema
  .omit({ sourceId: true })
  .partial()
  .extend({ enabled: z.boolean().optional() });

function strip(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Notice-looking links on the page, on the watch's own domain. */
export function noticeLinks(
  html: string,
  pageUrl: string,
  domain: string
): Array<{ url: string; title: string }> {
  const out = new Map<string, string>();
  const re = /<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (let m = re.exec(html); m && out.size < MAX_LINKS; m = re.exec(html)) {
    let url: URL;
    try {
      url = new URL(m[1].trim(), pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    const host = url.hostname.toLowerCase();
    if (host !== domain && !host.endsWith(`.${domain}`)) continue;
    const title = strip(m[2]).slice(0, 300);
    if (!NOTICE_HINT.test(url.pathname) && !NOTICE_HINT.test(title)) continue;
    url.hash = '';
    if (!out.has(url.toString())) out.set(url.toString(), title);
  }
  return [...out.entries()].map(([url, title]) => ({ url, title }));
}

/** The next business day (IST), same time: an editor's deadline. */
function nextBusinessDay(from = new Date()): Date {
  const d = new Date(from.getTime() + 86_400_000);
  for (;;) {
    const istDay = new Date(d.getTime() + 330 * 60_000).getUTCDay();
    if (istDay !== 0 && istDay !== 6) return d;
    d.setTime(d.getTime() + 86_400_000);
  }
}

async function allowListed(sourceId: string, url: string): Promise<string> {
  const source = await prisma.jobSource.findUnique({
    where: { id: sourceId },
    select: { category: true, config: true },
  });
  if (!source || source.category !== 'GOVERNMENT') {
    throw new AppError('Choose the government notices source', 400);
  }
  const domains = ((source.config as { officialDomains?: string[] }).officialDomains ?? []).map(
    (d) => d.toLowerCase()
  );
  const host = new URL(url).hostname.toLowerCase();
  const domain = domains.find((d) => host === d || host.endsWith(`.${d}`));
  if (!domain) {
    throw new AppError(
      "Add the site's domain to the source's official domains first",
      400,
      'OFFICIAL_DOMAIN_REQUIRED'
    );
  }
  return getDomain(host) ?? domain;
}

export async function createWatch(input: z.infer<typeof watchCreateSchema>, actorId: string) {
  const domain = await allowListed(input.sourceId, input.url);
  if (input.copyrightTerms === 'PRIOR_PERMISSION' && !input.permissionRef) {
    throw new AppError(
      "This site's terms ask for prior permission: record where it was given",
      400,
      'PERMISSION_REQUIRED'
    );
  }
  try {
    return await prisma.govNoticeWatch.create({
      data: { ...input, domain, permissionRef: input.permissionRef ?? null, createdBy: actorId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('This page is already watched', 409);
    }
    throw err;
  }
}

export async function updateWatch(id: string, input: z.infer<typeof watchUpdateSchema>) {
  const watch = await prisma.govNoticeWatch.findUnique({ where: { id } });
  if (!watch) throw new AppError('Watch not found', 404);
  const domain = input.url ? await allowListed(watch.sourceId, input.url) : watch.domain;
  const terms = input.copyrightTerms ?? watch.copyrightTerms;
  if (terms === 'PRIOR_PERMISSION' && !(input.permissionRef ?? watch.permissionRef)) {
    throw new AppError(
      "This site's terms ask for prior permission: record where it was given",
      400,
      'PERMISSION_REQUIRED'
    );
  }
  return prisma.govNoticeWatch.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.url !== undefined ? { url: input.url, domain, lastLinks: Prisma.DbNull } : {}),
      ...(input.copyrightTerms !== undefined ? { copyrightTerms: input.copyrightTerms } : {}),
      ...(input.permissionRef !== undefined ? { permissionRef: input.permissionRef } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    },
  });
}

export async function deleteWatch(id: string) {
  await prisma.govNoticeWatch.delete({ where: { id } });
  return { deleted: true };
}

export async function listWatches(sourceId?: string) {
  const watches = await prisma.govNoticeWatch.findMany({
    where: sourceId ? { sourceId } : {},
    orderBy: { name: 'asc' },
    include: { _count: { select: { flags: { where: { status: 'OPEN' } } } } },
  });
  return watches.map(({ lastLinks, ...w }) => ({
    ...w,
    linksSeen: Array.isArray(lastLinks) ? lastLinks.length : 0,
    openFlags: w._count.flags,
  }));
}

/** Read one page and flag the notice links that are new since the last read. */
export async function checkWatch(id: string): Promise<{ status: string; newLinks: number }> {
  const watch = await prisma.govNoticeWatch.findUnique({ where: { id } });
  if (!watch) throw new AppError('Watch not found', 404);
  const res = await ingestHttp.request(watch.url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: 5 * 1024 * 1024,
    timeoutMs: 45_000,
    retries: 1,
  });
  const now = new Date();
  if (res.outcome !== 'ok') {
    const status =
      res.outcome === 'robots_disallowed'
        ? 'robots'
        : res.outcome === 'http_error'
          ? 'http_error'
          : 'unreachable';
    await prisma.govNoticeWatch.update({
      where: { id },
      data: { lastCheckedAt: now, lastStatus: status },
    });
    return { status, newLinks: 0 };
  }
  const links = noticeLinks(res.body, res.url, watch.domain);
  const seen = new Set(Array.isArray(watch.lastLinks) ? (watch.lastLinks as string[]) : []);
  const fresh = watch.lastLinks === null ? [] : links.filter((l) => !seen.has(l.url));
  for (const link of fresh) {
    await prisma.govNoticeFlag
      .create({
        data: {
          watchId: id,
          url: link.url,
          title: link.title || null,
          dueAt: nextBusinessDay(now),
        },
      })
      .catch(() => undefined);
  }
  await prisma.govNoticeWatch.update({
    where: { id },
    data: {
      lastCheckedAt: now,
      lastStatus: 'ok',
      lastLinks: links.map((l) => l.url) as Prisma.InputJsonValue,
      ...(fresh.length ? { lastChangedAt: now } : {}),
    },
  });
  if (fresh.length) {
    await notifyAdmins({
      kind: 'GOV_NOTICE',
      title: `${watch.name}: ${fresh.length} new notice link${fresh.length === 1 ? '' : 's'}`,
      message:
        'Enter the notices within one business day (facts only), for a second person to publish.',
      link: '/super-admin/external-jobs/government?tab=flags',
    });
  }
  return { status: 'ok', newLinks: fresh.length };
}

/**
 * Every enabled watch, every few hours (housekeeping). `keepGoing` is asked
 * before each page (the engine switch, 23 Nov 2026): a stop ends the round, as
 * a page the engine held back does.
 */
export async function runGovWatches(
  opts: { keepGoing?: () => Promise<boolean> } = {}
): Promise<{ checked: number; newLinks: number; stopped?: true }> {
  const due = await prisma.govNoticeWatch.findMany({
    where: {
      enabled: true,
      OR: [
        { lastCheckedAt: null },
        { lastCheckedAt: { lt: new Date(Date.now() - 3 * 3_600_000) } },
      ],
    },
    select: { id: true },
    take: 200,
  });
  let newLinks = 0;
  let checked = 0;
  for (const w of due) {
    if (opts.keepGoing && !(await opts.keepGoing())) return { checked, newLinks, stopped: true };
    checked++;
    try {
      newLinks += (await checkWatch(w.id)).newLinks;
    } catch (err) {
      if (isHeld(err)) return { checked: checked - 1, newLinks, stopped: true };
      logger.warn('Government notice watch failed', {
        watchId: w.id,
        err: err instanceof Error ? err.message : err,
      });
    }
  }
  return { checked, newLinks };
}

export const flagFilterSchema = z.object({
  status: z.enum(['OPEN', 'ENTERED', 'DISMISSED']).default('OPEN'),
  watchId: z.string().uuid().optional(),
});

export async function listFlags(f: z.infer<typeof flagFilterSchema>) {
  const now = Date.now();
  const flags = await prisma.govNoticeFlag.findMany({
    where: { status: f.status, ...(f.watchId ? { watchId: f.watchId } : {}) },
    orderBy: { dueAt: 'asc' },
    take: 500,
    include: {
      watch: {
        select: { id: true, name: true, domain: true, sourceId: true, copyrightTerms: true },
      },
    },
  });
  return flags.map((fl) => ({
    ...fl,
    overdue: fl.status === 'OPEN' && fl.dueAt.getTime() < now,
    msLeft: fl.dueAt.getTime() - now,
  }));
}

export async function dismissFlag(id: string, actorId: string, note?: string) {
  return prisma.govNoticeFlag.update({
    where: { id },
    data: { status: 'DISMISSED', enteredBy: actorId, enteredAt: new Date(), note: note ?? null },
  });
}
