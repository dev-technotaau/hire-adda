import crypto from 'crypto';
import { env } from '../config/env';

/**
 * What the engine keeps about a visitor: never the raw IP (master §8.6).
 * An HMAC of the IP with a salt that rotates monthly, enough for rate limits,
 * bot filtering and unique-clicker counts, and useless after the month.
 */

function salt(): string {
  const month = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 7);
  return `${env.INGEST_IP_HASH_SECRET ?? env.COOKIE_SECRET}|${month}`;
}

export function hashIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  return crypto.createHmac('sha256', salt()).update(ip).digest('base64url').slice(0, 32);
}

/** A first-party id for a guest (the same browser in one month), from its IP and user agent. */
export function anonIdFor(
  ip: string | null | undefined,
  userAgent: string | null | undefined
): string | null {
  if (!ip) return null;
  return crypto
    .createHmac('sha256', salt())
    .update(`${ip}|${userAgent ?? ''}`)
    .digest('base64url')
    .slice(0, 32);
}

const BOT_UA =
  /(bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegrambot|skypeuripreview|slackbot|discordbot|preview|headless|phantomjs|python-requests|python-urllib|curl\/|wget\/|go-http-client|java\/|okhttp|axios\/|node-fetch|httpclient|libwww|scrapy|semrush|ahrefs|mj12|dotbot|petalbot|yandex|baiduspider)/i;

/** "bot", "prefetch", "mobile" or "desktop" for a request. */
export function uaClass(
  userAgent: string | null | undefined,
  purpose?: string | null
): 'bot' | 'prefetch' | 'mobile' | 'desktop' {
  if (purpose && /prefetch|preview|prerender/i.test(purpose)) return 'prefetch';
  if (!userAgent || BOT_UA.test(userAgent)) return 'bot';
  return /mobile|android|iphone|ipad/i.test(userAgent) ? 'mobile' : 'desktop';
}
