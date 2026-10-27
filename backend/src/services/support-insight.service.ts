import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { EntitlementStatus, Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { unsafeUrlReason } from '../ingest/http/safe-host';
import { companyDomainOf } from '../ingest/companies/resolve';
import { emailDomainOf, isDisposableDomain, isFreeMailDomain } from '../utils/email-domain';
import { cleanLine } from '../utils/rich-text';

/**
 * Who is asking? The requester and company cards on the ticket page
 * ═══════════════════════════════════════════════════════════════════════
 *
 *  · Requester: the account behind the ticket, or, for a guest, an account
 *    registered with the same email (people often write in signed out).
 *  · Company: from an official (non-free) email domain. A company already
 *    on Hire Adda wins: its primary domain, a domain alias, its website's
 *    domain, or the employer accounts on that domain. Otherwise the
 *    company's own website is read for its name, description and icon.
 *
 * The website read goes through the external jobs engine's SSRF guard on
 * every hop (public addresses only), with a 5 s timeout and 512 KB cap. The
 * admin CSP only allows our own image hosts, so the icon comes back resized
 * as a data: URI. Results are cached in Redis for 7 days (1 day when the
 * site gave nothing), and a slow Redis never holds the page up.
 */

const CACHE_PREFIX = 'support:domain-insight:v1:';
const CACHE_TTL = 7 * 24 * 60 * 60;
const MISS_TTL = 24 * 60 * 60;
const FETCH_TIMEOUT_MS = 5000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_ICON_BYTES = 256 * 1024;
const USER_AGENT = 'HireAddaSupportBot/1.0 (+https://hireadda.in/bot)';

export interface WebCompanyInfo {
  domain: string;
  url: string;
  name: string | null;
  description: string | null;
  iconDataUri: string | null;
  fetchedAt: string;
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** GET with every redirect hop checked; null when the site can't be read safely. */
async function safeGet(
  url: string,
  accept: string,
  maxBytes: number
): Promise<{ url: string; type: string; body: Buffer } | null> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    if (await unsafeUrlReason(current)) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      // eslint-disable-next-line n/no-unsupported-features/node-builtins
      const res = await fetch(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: accept },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return null;
        current = new URL(location, current).toString();
        continue;
      }
      if (!res.ok || !res.body) return null;
      const reader = res.body.getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(Buffer.from(value));
      }
      return {
        url: current,
        type: res.headers.get('content-type') || '',
        body: Buffer.concat(chunks),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function iconDataUri(href: string): Promise<string | null> {
  const got = await safeGet(href, 'image/*', MAX_ICON_BYTES);
  if (!got || got.body.length === 0) return null;
  if (/svg/i.test(got.type)) return null; // SVG can carry script; skip it
  try {
    const png = await sharp(got.body, { failOn: 'error', limitInputPixels: 4_000_000 })
      .resize(64, 64, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  } catch {
    return null;
  }
}

async function readCompanySite(domain: string): Promise<WebCompanyInfo | null> {
  let page = await safeGet(`https://${domain}/`, 'text/html', MAX_HTML_BYTES);
  if (!page) page = await safeGet(`https://www.${domain}/`, 'text/html', MAX_HTML_BYTES);
  if (!page || !/html/i.test(page.type)) return null;
  const $ = cheerio.load(page.body.toString('utf8'));
  const meta = (sel: string) => $(sel).attr('content')?.trim() || null;
  const name =
    meta('meta[property="og:site_name"]') ||
    meta('meta[name="application-name"]') ||
    $('title').first().text().trim() ||
    null;
  const description =
    meta('meta[name="description"]') || meta('meta[property="og:description"]') || null;

  const icons = $('link[rel]')
    .toArray()
    .map((el) => ({ rel: ($(el).attr('rel') || '').toLowerCase(), href: $(el).attr('href') || '' }))
    .filter((l) => l.href && /icon/.test(l.rel))
    .sort((a, b) => Number(b.rel.includes('apple')) - Number(a.rel.includes('apple')));
  let icon: string | null = null;
  for (const candidate of [...icons.map((i) => i.href), '/favicon.ico'].slice(0, 3)) {
    try {
      icon = await iconDataUri(new URL(candidate, page.url).toString());
    } catch {
      icon = null;
    }
    if (icon) break;
  }

  return {
    domain,
    url: page.url,
    name: name ? cleanLine(name, 120) : null,
    description: description ? cleanLine(description, 300) : null,
    iconDataUri: icon,
    fetchedAt: new Date().toISOString(),
  };
}

/** The company's own website, read once a week. */
export async function webCompanyInfo(domain: string): Promise<WebCompanyInfo | null> {
  const key = `${CACHE_PREFIX}${domain}`;
  const cached = await withTimeout(redis.get(key), 300);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as WebCompanyInfo | { miss: true };
      return 'miss' in parsed ? null : parsed;
    } catch {
      /* re-read */
    }
  }
  let info: WebCompanyInfo | null = null;
  try {
    info = await readCompanySite(domain);
  } catch (err) {
    logger.debug(`Company site read failed for ${domain}: ${(err as Error).message}`);
  }
  await withTimeout(
    redis.set(key, JSON.stringify(info ?? { miss: true }), 'EX', info ? CACHE_TTL : MISS_TTL),
    300
  );
  return info;
}

// ── Hire Adda records ───────────────────────────────────────────────────

const companyCardSelect = {
  id: true,
  userId: true,
  slug: true,
  companyName: true,
  logo: true,
  isVerified: true,
  industry: true,
  companySize: true,
  website: true,
  city: true,
  state: true,
  origin: true,
  claimStatus: true,
  primaryDomain: true,
  createdAt: true,
  _count: { select: { jobs: true, teamMembers: true } },
} as const;

/** A company on Hire Adda behind `domain`, best match first. */
export async function findCompanyByDomain(domain: string) {
  const direct = await prisma.companyProfile.findFirst({
    where: {
      mergedIntoId: null,
      OR: [{ primaryDomain: domain }, { aliases: { some: { kind: 'DOMAIN', value: domain } } }],
    },
    orderBy: [{ userId: { sort: 'desc', nulls: 'last' } }, { createdAt: 'asc' }],
    select: companyCardSelect,
  });
  if (direct) return direct;

  // Websites aren't normalised; narrow with a text match, then compare domains
  const byWebsite = await prisma.companyProfile.findMany({
    where: { mergedIntoId: null, website: { contains: domain, mode: 'insensitive' } },
    take: 10,
    select: companyCardSelect,
  });
  const site = byWebsite.find((c) => companyDomainOf(c.website) === domain);
  if (site) return site;

  // An employer (or a team member) signed up with an address on the domain
  const employer = await prisma.user.findFirst({
    where: {
      role: Role.EMPLOYER,
      email: { endsWith: `@${domain}`, mode: 'insensitive' },
      companyProfile: { isNot: null },
    },
    orderBy: { createdAt: 'asc' },
    select: { companyProfile: { select: companyCardSelect } },
  });
  return employer?.companyProfile ?? null;
}

const userCardSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  avatar: true,
  mobileNumber: true,
  isEmailVerified: true,
  isMobileVerified: true,
  isActive: true,
  isSuspended: true,
  createdAt: true,
  lastLoginAt: true,
  candidateProfile: {
    select: {
      headline: true,
      profileImage: true,
      city: true,
      state: true,
      experienceYears: true,
      currentRole: true,
    },
  },
  companyProfile: { select: companyCardSelect },
} as const;

async function activePlans(userId: string) {
  const now = new Date();
  const rows = await prisma.entitlement.findMany({
    where: { userId, status: EntitlementStatus.ACTIVE, validUntil: { gt: now } },
    orderBy: { validUntil: 'desc' },
    take: 5,
    select: { validUntil: true, plan: { select: { name: true, code: true } } },
  });
  return rows.map((r) => ({ name: r.plan.name, code: r.plan.code, validUntil: r.validUntil }));
}

async function userCard(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: userCardSelect });
  if (!user) return null;
  const [plans, ticketCount, enquiryCount] = await Promise.all([
    activePlans(user.id).catch(() => []),
    prisma.supportTicket.count({ where: { userId: user.id } }),
    prisma.hiringEnquiry.count({ where: { userId: user.id } }),
  ]);
  return { ...user, plans, ticketCount, enquiryCount };
}

/**
 * Everything the requester and company cards show for one ticket. The
 * caller has checked the agent may see the ticket.
 */
export async function ticketInsights(ticketId: string) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: {
      id: true,
      userId: true,
      guestEmail: true,
      emailDomain: true,
      user: { select: { email: true } },
    },
  });
  if (!ticket) return null;

  const email = ticket.user?.email ?? ticket.guestEmail ?? null;
  let requester = ticket.userId ? await userCard(ticket.userId) : null;
  let matchedByEmail = false;
  if (!requester && email) {
    const match = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (match) {
      requester = await userCard(match.id);
      matchedByEmail = Boolean(requester);
    }
  }

  const domain = emailDomainOf(email);
  const freeMail = isFreeMailDomain(domain);
  const disposable = isDisposableDomain(domain);
  const official = domain && !freeMail && !disposable ? domain : null;

  let company: Awaited<ReturnType<typeof findCompanyByDomain>> = requester?.companyProfile ?? null;
  if (!company && official) company = await findCompanyByDomain(official);
  const web = !company && official ? await webCompanyInfo(official) : null;

  const historyMatch = [
    ...(requester ? [{ userId: requester.id }] : []),
    ...(email ? [{ guestEmail: { equals: email, mode: 'insensitive' as const } }] : []),
  ];
  const history = historyMatch.length
    ? await prisma.supportTicket.findMany({
        where: { id: { not: ticket.id }, OR: historyMatch },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          ticketNumber: true,
          subject: true,
          status: true,
          category: true,
          createdAt: true,
          satisfaction: true,
        },
      })
    : [];

  const enquiries = email
    ? await prisma.hiringEnquiry.findMany({
        where: {
          OR: [
            { email: { equals: email, mode: 'insensitive' } },
            ...(requester ? [{ userId: requester.id }] : []),
            ...(official ? [{ emailDomain: official }] : []),
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, enquiryNumber: true, companyName: true, status: true, createdAt: true },
      })
    : [];

  return {
    email,
    emailKind: !domain ? 'unknown' : disposable ? 'disposable' : freeMail ? 'personal' : 'work',
    domain,
    requester: requester ? { ...requester, matchedByEmail } : null,
    company: company ? { source: 'HIRE_ADDA' as const, ...company } : null,
    web,
    history,
    enquiries,
  };
}

/** Company card for a hiring enquiry: the same matching from its work email. */
export async function enquiryCompanyInsight(email: string, website: string | null) {
  const domain = emailDomainOf(email);
  const official =
    domain && !isFreeMailDomain(domain) && !isDisposableDomain(domain) ? domain : null;
  const siteDomain = companyDomainOf(website);
  const lookup = official ?? siteDomain;
  const company = lookup ? await findCompanyByDomain(lookup) : null;
  const web = !company && lookup ? await webCompanyInfo(lookup) : null;
  return {
    domain,
    emailKind: !domain
      ? 'unknown'
      : isDisposableDomain(domain)
        ? 'disposable'
        : isFreeMailDomain(domain)
          ? 'personal'
          : 'work',
    company: company ? { source: 'HIRE_ADDA' as const, ...company } : null,
    web,
  };
}
