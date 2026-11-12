/**
 * Meta Conversions API (12 Nov 2026): the conversions the API records, sent
 * to Meta from the server as well as by the browser's pixel, with the same
 * event id so Meta counts each once. Off until staff turn it on and give a
 * pixel id and an access token (/super-admin/conversions → Tags & settings).
 *
 * Only for a visit with marketing consent. Events wait here and go in one
 * request every 15 seconds (or at 50), so a burst of sign-ups is one call
 * out, not fifty: outbound traffic from this server stays small and to one
 * well-known host (see the Hostinger note in the walkthrough).
 */
import crypto from 'crypto';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import logger from '../config/logger';
import type { TrackingContext } from './context';
import type { ServerItem } from './ingest';
import { readMetaAccessToken, readTrackingSettings } from './settings';

const GRAPH_VERSION = 'v21.0';
const FLUSH_EVERY_MS = 15_000;
const BATCH_MAX = 50;
const QUEUE_MAX = 500;

/** The conversions the API records and their Meta event (the browser's pixel uses the same) */
export const META_SERVER_EVENTS: Record<string, string> = {
  sign_up: 'CompleteRegistration',
  application_submitted: 'SubmitApplication',
  job_posted: 'JobPosted',
  generate_lead: 'Lead',
  purchase: 'Purchase',
  resume_uploaded: 'ResumeUploaded',
  profile_completed: 'ProfileCompleted',
  vendor_lead: 'VendorLead',
};

interface Pending {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: 'website';
  event_source_url?: string;
  user_data: Record<string, unknown>;
  custom_data?: Record<string, unknown>;
}

const queue: Pending[] = [];
let timer: NodeJS.Timeout | null = null;

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

/** The event id both sides use: from the conversion's dedupe key, so the pixel can make the same */
export function conversionEventId(dedupeKey: string): string {
  return sha256(dedupeKey).slice(0, 40);
}

function siteUrl(path: string | null): string | undefined {
  const base = env.FRONTEND_URL;
  if (!base || !path) return undefined;
  try {
    return new URL(path, base).toString();
  } catch {
    return undefined;
  }
}

/**
 * Queue one conversion for Meta. Does nothing unless the Conversions API is
 * on, the event has a Meta name and the visit has marketing consent. Never throws.
 */
export async function queueMetaConversion(args: {
  name: string;
  userId: string | null;
  ctx: TrackingContext | null;
  ip: string | null;
  userAgent: string | null;
  dedupeKey: string | null;
  value: number | null;
  currency: string | null;
  params?: Record<string, unknown>;
  /** What was bought: Meta's contents */
  items?: ServerItem[];
}): Promise<void> {
  try {
    const eventName = META_SERVER_EVENTS[args.name];
    if (!eventName || !args.ctx?.marketing) return;
    const settings = await readTrackingSettings();
    if (
      !settings.meta.capiEnabled ||
      !settings.meta.pixelId ||
      settings.disabledTags.includes('meta')
    ) {
      return;
    }

    const userData: Record<string, unknown> = {};
    if (args.userId) {
      userData.external_id = [sha256(args.userId)];
      const user = await prisma.user
        .findUnique({
          where: { id: args.userId },
          select: { email: true, mobileNumber: true, firstName: true, lastName: true },
        })
        .catch(() => null);
      if (user?.email) userData.em = [sha256(user.email.trim().toLowerCase())];
      const phone = user?.mobileNumber?.replace(/\D/g, '');
      if (phone && phone.length >= 10) {
        userData.ph = [sha256(phone.length === 10 ? `91${phone}` : phone)];
      }
      if (user?.firstName) userData.fn = [sha256(user.firstName.trim().toLowerCase())];
      if (user?.lastName) userData.ln = [sha256(user.lastName.trim().toLowerCase())];
    }
    if (args.ip) userData.client_ip_address = args.ip;
    if (args.userAgent) userData.client_user_agent = args.userAgent;
    if (args.ctx.fbp) userData.fbp = args.ctx.fbp;
    if (args.ctx.fbc) userData.fbc = args.ctx.fbc;
    if (Object.keys(userData).length === 0) return;

    const custom: Record<string, unknown> = {};
    if (args.value != null) {
      custom.value = args.value;
      custom.currency = args.currency ?? 'INR';
    }
    for (const [k, v] of Object.entries(args.params ?? {})) {
      if (['method', 'role', 'kind', 'plan', 'source'].includes(k) && typeof v === 'string') {
        custom[k] = v;
      }
    }
    if (args.items?.length) {
      custom.content_type = 'product';
      custom.content_ids = args.items.map((i) => i.id);
      custom.contents = args.items.map((i) => ({
        id: i.id,
        quantity: i.quantity,
        item_price: i.price,
      }));
      custom.num_items = args.items.reduce((s, i) => s + i.quantity, 0);
    }

    if (queue.length >= QUEUE_MAX) queue.shift();
    queue.push({
      event_name: eventName,
      event_time: Math.floor(Date.now() / 1000),
      event_id: args.dedupeKey ? conversionEventId(args.dedupeKey) : crypto.randomUUID(),
      action_source: 'website',
      event_source_url: siteUrl(args.ctx.path),
      user_data: userData,
      ...(Object.keys(custom).length ? { custom_data: custom } : {}),
    });
    if (queue.length >= BATCH_MAX) void flushMetaConversions();
    else if (!timer) {
      timer = setTimeout(() => void flushMetaConversions(), FLUSH_EVERY_MS);
      timer.unref();
    }
  } catch (error) {
    logger.warn(`Meta conversion not queued: ${(error as Error).message}`);
  }
}

/** Send what is waiting, in one request. */
export async function flushMetaConversions(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (queue.length === 0) return;
  const batch = queue.splice(0, BATCH_MAX);
  try {
    const [settings, token] = await Promise.all([readTrackingSettings(), readMetaAccessToken()]);
    if (!token || !settings.meta.pixelId) return;
    // The token goes in the body, so it is never part of a logged address
    const body: Record<string, unknown> = { data: batch, access_token: token };
    if (settings.meta.testEventCode) body.test_event_code = settings.meta.testEventCode;
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${settings.meta.pixelId}/events`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) {
      const text = (await res.text().catch(() => '')).slice(0, 300);
      logger.warn(`Meta Conversions API refused ${batch.length} event(s): ${res.status} ${text}`);
    }
  } catch (error) {
    logger.warn(`Meta Conversions API not reached: ${(error as Error).message}`);
  }
  if (queue.length > 0 && !timer) {
    timer = setTimeout(() => void flushMetaConversions(), FLUSH_EVERY_MS);
    timer.unref();
  }
}
