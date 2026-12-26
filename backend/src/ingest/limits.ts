import { getDomain } from 'tldts';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { platformOf } from './http/pacing';
import { CrawlHeldError } from './http/held';
import type { CrawlPurpose } from './http/crawl-context';
import { istDay, istMidnight } from './ist';
import { getGlobalSettings } from './policy/global-settings';

/**
 * The crawler's daily limits (docs/external-jobs-porting/PLAN.md §6; 26 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * On 19 Nov 2026 the engine asked about 10,000 unrelated websites for 129,830
 * pages that didn't exist, looked like a scanner, and got the server suspended.
 * Before 17 Nov it touched fewer than 300 websites a day and nobody complained.
 * These limits hold it there, each a Settings value, each counted by the IST
 * day, all in one place no job can go round:
 *
 *   new_websites   websites never contacted before. Counted before anything
 *                  goes out, DNS lookups included, whoever asks: a website
 *                  check, a new board, a logo, a person. The database keeps
 *                  every website contacted ("IngestWebsite"), and the day's
 *                  last place can't be taken twice.
 *   missing_pages  404 and 410 answers to discovery (website checks, name
 *                  probes, lookups). At the limit discovery waits for the next
 *                  day. A board's 404 only means a job closed: not counted.
 *   notices        emails telling an employer it is listed (notices/notices.ts).
 *   link_checks    "is this job still open?" (reconcile/liveness.ts).
 *
 * When a count can't be read, nothing goes: a limit that can't be checked is
 * treated as reached.
 */

export type LimitKey = 'new_websites' | 'missing_pages' | 'notices' | 'link_checks';

/**
 * Website checks may use this much of the day's new websites. The rest is for
 * boards, logos and people, so an ordinary day stays under the limit and
 * reaching it means something is wrong (the alerts in app-alerts.yaml).
 */
export const DISCOVERY_SHARE = 0.75;

const COUNT_TTL_S = 3 * 86_400;
const HIT_TTL_S = 10 * 86_400;
const dayKey = (limit: LimitKey, day: string) => `ingest:limit:${limit}:${day}`;
const hitKey = (limit: LimitKey, day: string) => `ingest:limit-hit:${limit}:${day}`;

/** The day's link checks (reconcile/liveness.ts takes from it). */
export const linkChecksKey = (day: string) => `ingest:liveness:budget:${day}`;

// ── New websites ────────────────────────────────────────────────────────

/**
 * What counts as one website: a registrable domain with every host on it
 * (acme.in, www.acme.in, careers.acme.in), a shared platform (all of Lever's
 * API), or one customer's address on a hosting service (acme.github.io).
 */
export function websiteOf(host: string): string {
  const name = host.toLowerCase().replace(/\.$/, '');
  return platformOf(name) ?? getDomain(name, { allowPrivateDomains: true }) ?? name;
}

/** Websites this process knows were contacted before: no need to ask the database again. */
const contacted = new Set<string>();
const CONTACTED_MAX = 50_000;

function remember(site: string): void {
  if (contacted.size >= CONTACTED_MAX) contacted.clear();
  contacted.add(site);
}

/** How many new websites a day this kind of work may reach. */
function newWebsitesFor(purpose: CrawlPurpose, perDay: number): number {
  return purpose === 'discovery' ? Math.floor(perDay * DISCOVERY_SHARE) : perDay;
}

/**
 * Let a request go to `host`, or throw. A website contacted before always
 * may; a new one takes one of the day's places, for good, whatever it answers.
 */
export async function claimWebsite(host: string, purpose: CrawlPurpose): Promise<void> {
  const site = websiteOf(host);
  if (contacted.has(site)) return;
  if (await prisma.ingestWebsite.findUnique({ where: { site }, select: { site: true } })) {
    remember(site);
    return;
  }
  const { newWebsitesPerDay } = await getGlobalSettings();
  const most = newWebsitesFor(purpose, newWebsitesPerDay);
  const day = istDay();
  const taken = await prisma.$transaction(async (tx) => {
    // One at a time across every process, so two can't both take the last place
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ingest:new-websites'))`;
    if (await tx.ingestWebsite.findUnique({ where: { site }, select: { site: true } })) return true;
    if ((await tx.ingestWebsite.count({ where: { day } })) >= most) return false;
    await tx.ingestWebsite.create({ data: { site, day, purpose } });
    return true;
  });
  if (!taken) {
    throw new CrawlHeldError(
      'new_websites',
      purpose === 'discovery'
        ? `Website checks have used their part of today's ${newWebsitesPerDay} new websites: ${site} waits until tomorrow`
        : `Today's ${newWebsitesPerDay} new websites are used up: ${site} waits until tomorrow`
    );
  }
  remember(site);
}

/** New websites contacted on an IST day. */
export function newWebsitesOn(day: string): Promise<number> {
  return prisma.ingestWebsite.count({ where: { day } });
}

/** How many more new websites discovery may reach today. */
export async function newWebsitesLeftForDiscovery(): Promise<number> {
  const { newWebsitesPerDay } = await getGlobalSettings();
  return Math.max(
    0,
    newWebsitesFor('discovery', newWebsitesPerDay) - (await newWebsitesOn(istDay()))
  );
}

// ── Missing pages ───────────────────────────────────────────────────────

async function countToday(limit: LimitKey, day: string): Promise<number> {
  return Number((await redis.get(dayKey(limit, day))) ?? 0);
}

/** Throws once discovery has met the day's missing pages. */
export async function missingPagesAllowed(): Promise<void> {
  const { missingPagesPerDay } = await getGlobalSettings();
  let used: number;
  try {
    used = await countToday('missing_pages', istDay());
  } catch {
    throw new CrawlHeldError('missing_pages', "The day's count of missing pages can't be read");
  }
  if (used >= missingPagesPerDay) {
    throw new CrawlHeldError(
      'missing_pages',
      `Discovery met ${used} missing pages today (at most ${missingPagesPerDay}): it goes on tomorrow`
    );
  }
}

/** Discovery asked for a page that isn't there. */
export async function countMissingPage(): Promise<void> {
  const key = dayKey('missing_pages', istDay());
  await redis
    .multi()
    .incr(key)
    .expire(key, COUNT_TTL_S)
    .exec()
    .catch(() => null);
}

/** Why discovery waits until tomorrow, or null. `websites`: for its website checks. */
export async function discoveryHeld(opts: { websites?: boolean } = {}): Promise<string | null> {
  try {
    await missingPagesAllowed();
  } catch (err) {
    if (err instanceof CrawlHeldError) return err.message;
    throw err;
  }
  if (opts.websites && (await newWebsitesLeftForDiscovery()) === 0) {
    return "Website checks have used their part of today's new websites: they go on tomorrow";
  }
  return null;
}

// ── Employer notices ────────────────────────────────────────────────────

/** Notices sent today: Redis's count, begun from the database's when it has none. */
async function noticesToday(now: Date): Promise<number> {
  const key = dayKey('notices', istDay(now));
  const counted = await redis.get(key);
  if (counted !== null) return Number(counted);
  const sent = await prisma.employerNotice.count({ where: { sentAt: { gte: istMidnight(now) } } });
  await redis.set(key, String(sent), 'EX', COUNT_TTL_S, 'NX');
  return Number((await redis.get(key)) ?? sent);
}

/** How many more notices may go today. */
export async function noticesLeft(now: Date = new Date()): Promise<number> {
  const { noticesPerDay } = await getGlobalSettings();
  try {
    return Math.max(0, noticesPerDay - (await noticesToday(now)));
  } catch {
    return 0;
  }
}

/** Take one of the day's notices; false when none is left (it goes another day). */
export async function takeNotice(now: Date = new Date()): Promise<boolean> {
  const { noticesPerDay } = await getGlobalSettings();
  const key = dayKey('notices', istDay(now));
  try {
    await noticesToday(now);
    if ((await redis.incr(key)) <= noticesPerDay) return true;
    await redis.decr(key);
    return false;
  } catch {
    return false;
  }
}

/** The notice taken for wasn't sent after all. */
export async function returnNotice(now: Date = new Date()): Promise<void> {
  await redis.decr(dayKey('notices', istDay(now))).catch(() => 0);
}

// ── What the Overview page and the alerts show ──────────────────────────

export interface LimitUse {
  key: LimitKey;
  used: number;
  max: number;
  /** Days running it was reached, today or yesterday the last of them */
  daysReached: number;
}

/** Days running a limit was reached, ending today (or yesterday, when not yet today). */
async function daysReached(limit: LimitKey, now: Date): Promise<number> {
  const days = Array.from({ length: 8 }, (_, i) =>
    istDay(new Date(now.getTime() - i * 86_400_000))
  );
  const hits = await redis.mget(...days.map((day) => hitKey(limit, day)));
  let running = 0;
  for (let i = hits[0] ? 0 : 1; i < hits.length && hits[i]; i++) running++;
  return running;
}

/** Today's use of every limit. A limit reached is noted for the day. */
export async function limitUse(now: Date = new Date()): Promise<LimitUse[]> {
  const day = istDay(now);
  const settings = await getGlobalSettings();
  const [sites, missing, notices, checks] = await Promise.all([
    newWebsitesOn(day),
    countToday('missing_pages', day),
    noticesToday(now),
    redis.get(linkChecksKey(day)).then((n) => Number(n ?? 0)),
  ]);
  const uses: Array<Omit<LimitUse, 'daysReached'>> = [
    { key: 'new_websites', used: sites, max: settings.newWebsitesPerDay },
    { key: 'missing_pages', used: missing, max: settings.missingPagesPerDay },
    { key: 'notices', used: notices, max: settings.noticesPerDay },
    // Checks refused past the budget are counted too: never show more than it
    {
      key: 'link_checks',
      used: Math.min(checks, settings.livenessBudgetPerDay),
      max: settings.livenessBudgetPerDay,
    },
  ];
  const out: LimitUse[] = [];
  for (const use of uses) {
    // A limit set to 0 is switched off on purpose, not reached
    if (use.max > 0 && use.used >= use.max) {
      await redis.set(hitKey(use.key, day), '1', 'EX', HIT_TTL_S).catch(() => null);
    }
    out.push({ ...use, daysReached: await daysReached(use.key, now) });
  }
  return out;
}

/** Tests: forget the websites this process knows. */
export function forgetWebsitesForTests(): void {
  contacted.clear();
}
