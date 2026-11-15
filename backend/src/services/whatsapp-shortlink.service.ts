import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { env } from '../config/env';
import { redis, publishAppEvent, subscribeAppEvent } from '../config/redis';
import { AppError } from '../middleware/error';
import { encryptField, tryDecryptField } from '../utils/encryption';
import { dayMarkerBefore, reportingTz, todayInTz } from './whatsapp-reporting-tz';
import type { WaShortLink } from '@prisma/client';

/* ── Codes ─────────────────────────────────────────────────────────────── */

/** Number of base36 characters in a generated short-link code. */
const CODE_LENGTH = 8;
const CODE_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';
/** What a code can look like: generated ones are 8 characters, older ones 4 to 16. */
const CODE_SHAPE = /^[0-9a-z]{4,16}$/i;

/**
 * A short, URL-safe code: each character drawn uniformly from [0-9a-z] with
 * cryptographically strong randomness (NEVER Math.random) — 8 characters, 41
 * bits. It used to be the first 8 base36 digits of a 48-bit number, which
 * dropped the low digits and made the first character almost always 1 or 2:
 * about 38 bits, unevenly spread.
 */
function generateCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/* ── The per-recipient token ───────────────────────────────────────────── */

/**
 * Per-recipient tracking token.
 *
 * A message carries ONE short code for every recipient, so a click told us that
 * somebody clicked and nothing else: no click→conversion funnel, no retargeting
 * of clickers, no per-variant CTR. Minting a code per recipient would multiply
 * the link table by the audience size; a signed suffix costs nothing and carries
 * the same information.
 *
 * Format: `<base64url(contactId)>.<10 hex chars of HMAC-SHA256(linkId:contactId)>`.
 * The signature is what stops a visitor from editing `?r=` and attributing their
 * click to somebody else's contact record — an unsigned id would make the whole
 * attribution table user-controlled.
 */
const RECIPIENT_TOKEN_LABEL = 'wa-shortlink-recipient-v1';

/** Signing keys: the newest signs, every one of them verifies. */
export interface LinkKeys {
  current: Buffer;
  all: Buffer[];
}

/**
 * The key tokens were signed with before WaLinkKey existed: derived from the
 * CSRF secret. Still accepted, so links already sent keep crediting their
 * clickers; never used to sign again, so rotating the CSRF secret no longer
 * breaks the attribution of everything sent from then on.
 */
function legacyLinkKey(): Buffer {
  return crypto.createHmac('sha256', env.CSRF_SECRET).update(RECIPIENT_TOKEN_LABEL).digest();
}

const LINK_KEYS_TTL_MS = 5 * 60_000;
let linkKeysCache: { at: number; keys: LinkKeys } | null = null;

/**
 * The link-signing keys, made the first time they are needed. A race between
 * two servers making the first key leaves two keys, both of which verify.
 */
export async function getLinkKeys(opts: { refresh?: boolean } = {}): Promise<LinkKeys> {
  if (!opts.refresh && linkKeysCache && Date.now() - linkKeysCache.at < LINK_KEYS_TTL_MS) {
    return linkKeysCache.keys;
  }
  const read = () => prisma.waLinkKey.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
  let rows = await read();
  if (rows.length === 0) {
    await prisma.waLinkKey.create({
      data: { secretEnc: encryptField(crypto.randomBytes(32).toString('base64')) },
    });
    rows = await read();
  }
  const decoded: Buffer[] = [];
  for (const row of rows) {
    const plain = tryDecryptField(row.secretEnc);
    if (plain.ok) decoded.push(Buffer.from(plain.value, 'base64'));
    else logger.warn(`WhatsApp link key ${row.id} could not be decrypted; it is skipped`);
  }
  const legacy = legacyLinkKey();
  const keys: LinkKeys = { current: decoded[0] ?? legacy, all: [...decoded, legacy] };
  linkKeysCache = { at: Date.now(), keys };
  return keys;
}

function b64url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function signature(key: Buffer, linkId: string, contactId: string): string {
  return crypto
    .createHmac('sha256', key)
    .update(`${linkId}:${contactId}`)
    .digest('hex')
    .slice(0, 10);
}

/** Signed `?r=` value binding one recipient to one short link. */
export function recipientToken(linkId: string, contactId: string, key: Buffer): string {
  return `${b64url(contactId)}.${signature(key, linkId, contactId)}`;
}

/**
 * Recover the contact id from a `?r=` token, or null when it is absent,
 * malformed or not signed for THIS link by any of `keys`. Never throws — a bad
 * token must degrade to an anonymous click, not a broken redirect.
 */
export function resolveRecipientToken(
  linkId: string,
  token: string | null | undefined,
  keys: Buffer[]
): string | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  let contactId: string;
  try {
    contactId = Buffer.from(token.slice(0, dot), 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!contactId) return null;
  const presented = Buffer.from(token);
  for (const key of keys) {
    const expected = Buffer.from(recipientToken(linkId, contactId, key));
    // Length-equal by construction, but compare in constant time anyway.
    if (presented.length === expected.length && crypto.timingSafeEqual(presented, expected)) {
      return contactId;
    }
  }
  return null;
}

/**
 * Add `?r=<token>` to every short link in `text` that `tokenFor` knows,
 * unless it already carries one. A link that already has a query string keeps
 * it (`/l/abc?utm=x` → `/l/abc?r=…&utm=x`). Used by the campaign worker (its
 * own links, known in advance) and by the outbound dispatch (any link).
 */
function stampShortLinks(text: string, tokenFor: (code: string) => string | null): string {
  if (!text || !text.includes('/l/')) return text;
  // The whole code: never the first 16 characters of a longer run
  return text.replace(
    /\/l\/([0-9a-z]{4,16})(?![0-9a-z])(\?)?/gi,
    (match, code: string, q, offset, all) => {
      if (q && all.startsWith('r=', offset + match.length)) return match;
      const token = tokenFor(code.toLowerCase());
      if (!token) return match;
      return q ? `/l/${code}?r=${token}&` : `/l/${code}?r=${token}`;
    }
  );
}

/**
 * A link button's value: the part after the template's approved address. A
 * template approved as `https://<api>/l/{{1}}` takes the bare code — or
 * `l/<code>` for one approved as `https://<api>/{{1}}` — so the token is
 * stamped onto the value itself.
 */
function stampButtonValue(value: string, tokenFor: (code: string) => string | null): string {
  if (!value || value.includes('?r=')) return value;
  const bare = /^(l\/)?([0-9a-z]{4,16})$/i.exec(value.trim());
  if (bare) {
    const token = tokenFor(bare[2].toLowerCase());
    return token ? `${value.trim()}?r=${token}` : value;
  }
  return stampShortLinks(value, tokenFor);
}

/**
 * Rewrite every campaign short link inside `value` to carry this recipient's
 * signed token. Values with no campaign short link are returned untouched, so
 * this is safe to run over every template parameter. `button`: the value of a
 * link button, which may be the bare code (stampButtonValue).
 */
export function appendRecipientToken(
  value: string,
  contactId: string,
  codes: Map<string, string>,
  key: Buffer,
  opts: { button?: boolean } = {}
): string {
  if (!value || codes.size === 0) return value;
  const tokenFor = (code: string) => {
    const linkId = codes.get(code);
    return linkId ? recipientToken(linkId, contactId, key) : null;
  };
  return opts.button ? stampButtonValue(value, tokenFor) : stampShortLinks(value, tokenFor);
}

/* ── Every outbound message ────────────────────────────────────────────── */

/** A JSON object — not an array, a Date or a Buffer — which is what a Cloud API payload is made of. */
function isPlainObject(node: unknown): node is Record<string, unknown> {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
  const proto = Object.getPrototypeOf(node);
  return proto === Object.prototype || proto === null;
}

/**
 * Where a string sits in a Cloud API message. A template's link button is
 * `{type: 'button', sub_type: 'url', parameters: [{type: 'text', text}]}`, and
 * that `text` is the button's value: the part after the approved address,
 * which may be the bare code.
 */
interface StringPlace {
  key: string | null;
  parentKey: string | null;
  inUrlButton: boolean;
}

const isButtonValue = (at: StringPlace) => at.inUrlButton && at.key === 'text';

/**
 * The most characters Meta takes where a string sits, for the fields a link is
 * typed into: a text message's body, a caption, an interactive message's body.
 * A token adds about 60 characters per link; it is left off rather than push
 * a message Meta would otherwise take past its limit.
 */
function lengthLimit(at: StringPlace): number {
  if (at.key === 'body' && at.parentKey === 'text') return 4096;
  if (at.key === 'caption') return 1024;
  if (at.key === 'text' && at.parentKey === 'body') return 1024;
  return Infinity;
}

/** Visit every string in a message with where it sits. */
function walkStrings(
  node: unknown,
  at: StringPlace,
  onString: (s: string, at: StringPlace) => string
): unknown {
  if (typeof node === 'string') return onString(node, at);
  if (Array.isArray(node)) return node.map((n) => walkStrings(n, at, onString));
  if (isPlainObject(node)) {
    const urlButton = node.type === 'button' && node.sub_type === 'url';
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = walkStrings(
        v,
        {
          key: k,
          parentKey: at.key,
          inUrlButton: at.inUrlButton || (urlButton && k === 'parameters'),
        },
        onString
      );
    }
    return out;
  }
  return node;
}

const TOP: StringPlace = { key: null, parentKey: null, inUrlButton: false };

/** The codes of short links in a message (any string), and of link-button values. */
function linkCodesIn(message: unknown): Set<string> {
  const codes = new Set<string>();
  walkStrings(message, TOP, (s, at) => {
    if (isButtonValue(at) && !s.includes('?r=')) {
      const bare = /^(l\/)?([0-9a-z]{4,16})$/i.exec(s.trim());
      if (bare) codes.add(bare[2].toLowerCase());
    }
    // The whole code (never a shorter piece of a longer one), not already tokenised
    for (const m of s.matchAll(/\/l\/([0-9a-z]{4,16})(?![0-9a-z])(?!\?r=)/gi)) {
      codes.add(m[1].toLowerCase());
    }
    return s;
  });
  return codes;
}

/**
 * Every tracked link in an outbound message carries its recipient's token, so
 * a click is credited to the person wherever the link was sent from: a reply
 * typed in the inbox, a saved reply, an automatic reply, a bot step, a link
 * button, a carousel card, a template sent from a chat. Only the campaign
 * worker used to do this, for its own campaign's links.
 *
 * Links that already carry a token (the campaign worker's) are left alone;
 * switched-off links get none. Best-effort: a failure here sends the message
 * as it was written, never not at all.
 */
export async function tokeniseOutboundLinks<T extends Record<string, unknown>>(
  message: T,
  contactId: string | null | undefined
): Promise<T> {
  if (!contactId) return message;
  try {
    const codes = linkCodesIn(message);
    if (codes.size === 0) return message;
    const links = await prisma.waShortLink.findMany({
      where: { code: { in: [...codes] }, disabledAt: null },
      select: { id: true, code: true },
    });
    if (links.length === 0) return message;
    const keys = await getLinkKeys();
    const ids = new Map(links.map((l) => [l.code.toLowerCase(), l.id]));
    const tokenFor = (code: string) => {
      const linkId = ids.get(code);
      return linkId ? recipientToken(linkId, contactId, keys.current) : null;
    };
    return walkStrings(message, TOP, (s, at) => {
      const stamped = isButtonValue(at)
        ? stampButtonValue(s, tokenFor)
        : stampShortLinks(s, tokenFor);
      // A message that fits goes out, with an anonymous click, rather than be refused
      return stamped.length > lengthLimit(at) ? s : stamped;
    }) as T;
  } catch (err) {
    logger.warn(`WhatsApp link tokens left off a message: ${(err as Error).message}`);
    return message;
  }
}

/**
 * Links a campaign uses — in its values, link buttons, cards, drip steps or
 * A/B variants — report under it when they report under none yet: a link made
 * on the links page (or from the campaign form, before the campaign existed)
 * is attached when the campaign that uses it is saved or launched, so its
 * clicks count on the campaign's page and stamp its recipients.
 */
export async function attachCampaignLinks(campaignId: string, values: unknown): Promise<number> {
  const codes = new Set<string>();
  const visit = (node: unknown) => {
    if (typeof node === 'string') {
      const bare = /^(l\/)?([0-9a-z]{4,16})$/i.exec(node.trim());
      if (bare) codes.add(bare[2].toLowerCase());
      for (const m of node.matchAll(/\/l\/([0-9a-z]{4,16})(?![0-9a-z])/gi)) {
        codes.add(m[1].toLowerCase());
      }
    } else if (Array.isArray(node)) {
      node.forEach(visit);
    } else if (node && typeof node === 'object') {
      Object.values(node as Record<string, unknown>).forEach(visit);
    }
  };
  visit(values);
  if (codes.size === 0) return 0;
  const { count } = await prisma.waShortLink.updateMany({
    where: { code: { in: [...codes] }, campaignId: null },
    data: { campaignId },
  });
  return count;
}

/* ── Addresses ─────────────────────────────────────────────────────────── */

/**
 * Absolute URL a short code resolves to.
 *
 * Built HERE rather than in the browser. The UI previously assembled
 * `${window.location.origin}/l/${code}`, which on a split deploy is the Vercel
 * FRONTEND origin — a host with no `/l/` route, whose middleware then bounced
 * the visitor to its sign-in gate. Every campaign link was dead and every click metric
 * read zero while looking correctly wired.
 *
 * PUBLIC_SHORT_LINK_BASE pins it explicitly; otherwise the caller passes the
 * origin of the request that reached this service, which is right whenever the
 * API is reachable on the same host that serves `/l/:code`.
 */
export function shortLinkUrl(
  code: string,
  requestOrigin?: string | null,
  /** Signed `?r=` token binding the URL to one recipient (see recipientToken). */
  token?: string | null
): string {
  let base = env.PUBLIC_SHORT_LINK_BASE || requestOrigin || '';
  while (base.endsWith('/')) base = base.slice(0, -1);
  const suffix = token ? `?r=${token}` : '';
  return base ? `${base}/l/${code}${suffix}` : `/l/${code}${suffix}`;
}

/* ── Following a link ──────────────────────────────────────────────────── */

/** What the redirect needs to know about a code, cached for a minute. */
export interface ResolvedShortLink {
  id: string;
  code: string;
  targetUrl: string;
  campaignId: string | null;
  disabled: boolean;
}

const LINK_CACHE_TTL_MS = 60_000;
const LINK_CACHE_MAX = 5_000;
/** Told to every server when a link changes, so an edit or a switch-off is at once */
const LINK_CHANGED_CHANNEL = 'wa:shortlink:changed';
const linkCache = new Map<string, { at: number; link: ResolvedShortLink | null }>();
let linkCacheSubscribed = false;

function forgetLink(code: string) {
  linkCache.delete(code.toLowerCase());
  publishAppEvent(LINK_CHANGED_CHANNEL, code.toLowerCase());
}

/**
 * The link behind a code (null when there is none). Cached, so a campaign's
 * burst of clicks — and a flood of made-up codes — costs one read per code a
 * minute rather than one per request.
 */
export async function lookupShortLink(rawCode: string): Promise<ResolvedShortLink | null> {
  if (!linkCacheSubscribed) {
    linkCacheSubscribed = true;
    try {
      subscribeAppEvent(LINK_CHANGED_CHANNEL, (code) => {
        if (code) linkCache.delete(code);
        else linkCache.clear();
      });
    } catch (err) {
      // An edit still reaches this server within the cache's minute; the
      // redirect must not fail because the subscription did
      logger.warn(`WhatsApp link cache will not hear of edits: ${(err as Error).message}`);
    }
  }
  if (!CODE_SHAPE.test(rawCode)) return null;
  const code = rawCode.toLowerCase();
  const hit = linkCache.get(code);
  if (hit && Date.now() - hit.at < LINK_CACHE_TTL_MS) return hit.link;
  const row = await prisma.waShortLink.findUnique({
    where: { code },
    select: { id: true, code: true, targetUrl: true, campaignId: true, disabledAt: true },
  });
  const link: ResolvedShortLink | null = row
    ? {
        id: row.id,
        code: row.code,
        targetUrl: row.targetUrl,
        campaignId: row.campaignId,
        disabled: !!row.disabledAt,
      }
    : null;
  if (linkCache.size >= LINK_CACHE_MAX) {
    const oldest = linkCache.keys().next().value;
    if (oldest !== undefined) linkCache.delete(oldest);
  }
  linkCache.set(code, { at: Date.now(), link });
  return link;
}

/**
 * Link-preview fetchers, scanners and scripts. They open a link without a
 * person behind them: WhatsApp's own preview fetcher reads the link in a
 * message (with the recipient's token on it), so counting it credited the
 * recipient with a click they never made.
 *
 * Narrow on purpose — a person it matches is a click lost: "bot" as a word but
 * not a CUBOT phone's model name; WhatsApp only as the preview fetcher, whose
 * name starts its user agent; Telegram's bot, not Telegram's in-app browser
 * (which names the app at the end of an ordinary browser's user agent).
 */
const NOT_A_PERSON =
  /(?<!cu)bot\b|crawl|spider|slurp|preview|facebookexternalhit|facebot|meta-external|^whatsapp\/|telegrambot|skypeuripreview|embedly|iframely|headlesschrome|python-requests|python-urllib|curl\/|wget|go-http-client|okhttp|java\/|axios|node-fetch|libwww|scrapy/i;

/** Whether a request is a person following the link (not a HEAD probe, a preview or a script). */
export function isHumanClick(method: string, userAgent: string | null | undefined): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  const ua = (userAgent ?? '').trim();
  // Every browser sends one; a request with none is a script
  if (!ua) return false;
  return !NOT_A_PERSON.test(ua);
}

/**
 * The longest `?r=` a genuine token can be: a contact id (a UUID, 36
 * characters) in base64url, a dot and the signature come to about 60.
 */
const MAX_TOKEN_LENGTH = 128;

/**
 * The `?r=` value as the visitor sent it, or null when there is none or it is
 * too long to be a token. It goes into a Redis key and a signature check, so a
 * made-up value of any length must not.
 */
export function readRecipientToken(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_TOKEN_LENGTH
    ? value
    : null;
}

/** Clicks recorded a minute from one address, at most. */
const CLICKS_RECORDED_PER_IP_MIN = 120;
/** The same address opening the same link again this soon is the same click. */
const REPEAT_CLICK_SECONDS = 30;

/**
 * Whether this click is written. Never stops the redirect — a customer always
 * reaches the page; this only keeps a burst from one address (a mobile
 * carrier's shared address included) from filling the click table, and a
 * double tap from counting twice. Lets everything through when Redis is down.
 */
export async function shouldRecordClick(
  ip: string | null | undefined,
  code: string,
  token: string | null | undefined
): Promise<'record' | 'repeat' | 'throttled'> {
  if (!ip) return 'record';
  try {
    const repeat = await redis.set(
      `wa:sl:seen:${ip}:${code}:${readRecipientToken(token) ?? '-'}`,
      '1',
      'EX',
      REPEAT_CLICK_SECONDS,
      'NX'
    );
    if (repeat === null) return 'repeat';
    const key = `wa:sl:ip:${ip}:${Math.floor(Date.now() / 60_000)}`;
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 120);
    return n > CLICKS_RECORDED_PER_IP_MIN ? 'throttled' : 'record';
  } catch {
    return 'record';
  }
}

/**
 * Write one click: the click row, the link's counter and — first click only —
 * the campaign recipient. Never throws.
 */
export async function writeClick(
  link: ResolvedShortLink,
  meta: {
    contactId?: string | null;
    /** Raw `?r=` query value; resolved + signature-checked against THIS link. */
    recipientToken?: string | null;
    ip?: string | null;
    userAgent?: string | null;
  }
): Promise<void> {
  try {
    let contactId = meta.contactId ?? null;
    if (!contactId && meta.recipientToken) {
      // Resolved AFTER the lookup because the signature is bound to the link id —
      // a token minted for one campaign link cannot attribute a click on another.
      contactId = resolveRecipientToken(link.id, meta.recipientToken, (await getLinkKeys()).all);
      // A key another server made a moment ago: read the ring again, once
      if (!contactId) {
        contactId = resolveRecipientToken(
          link.id,
          meta.recipientToken,
          (await getLinkKeys({ refresh: true })).all
        );
      }
    }
    await prisma.$transaction([
      prisma.waLinkClick.create({
        data: {
          shortLinkId: link.id,
          contactId,
          ip: meta.ip ?? null,
          // Enough to tell a browser and a phone apart; never a header's worth
          userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
        },
      }),
      prisma.waShortLink.update({
        where: { id: link.id },
        data: { clickCount: { increment: 1 } },
      }),
      // Stamp the click onto the campaign recipient too, so "who clicked" is
      // answerable from the recipient list itself rather than only from an
      // aggregate over WaLinkClick — which the retention prune eventually
      // deletes, taking the per-person answer with it. `clickedAt: null` keeps
      // it FIRST-click: a recipient who opens the link five times is one clicker
      // with one timestamp, not a moving one.
      ...(contactId && link.campaignId
        ? [
            prisma.waCampaignRecipient.updateMany({
              where: { campaignId: link.campaignId, contactId, clickedAt: null },
              data: { clickedAt: new Date() },
            }),
          ]
        : []),
    ]);
    if (contactId) {
      const { contactEvent } = await import('./whatsapp-contact-events');
      contactEvent('link_clicked', contactId, {
        linkId: link.id,
        campaignId: link.campaignId ?? null,
      });
    }
  } catch (err) {
    logger.warn(
      `WhatsApp short-link click record failed for ${link.code}: ${(err as Error).message}`
    );
  }
}

/**
 * Record a click on a short link and return its target URL, or null when the
 * code is unknown or the link is switched off. The awaited form of what the
 * redirect does (it answers first and writes after).
 */
export async function recordClick(
  code: string,
  meta: {
    contactId?: string | null;
    recipientToken?: string | null;
    ip?: string | null;
    userAgent?: string | null;
  }
): Promise<string | null> {
  try {
    const link = await lookupShortLink(code);
    if (!link || link.disabled) return null;
    await writeClick(link, meta);
    return link.targetUrl;
  } catch (err) {
    logger.warn(`WhatsApp short-link lookup failed for ${code}: ${(err as Error).message}`);
    return null;
  }
}

/* ── Managing links ────────────────────────────────────────────────────── */

/**
 * Create a trackable short link. Retries on the (astronomically rare) unique
 * code collision so a caller never sees a spurious P2002.
 */
export async function createShortLink(input: {
  targetUrl: string;
  name?: string | null;
  campaignId?: string | null;
  createdBy?: string | null;
}): Promise<WaShortLink> {
  if (input.campaignId) {
    const campaign = await prisma.waCampaign.findUnique({
      where: { id: input.campaignId },
      select: { id: true },
    });
    if (!campaign) throw new AppError('Campaign not found', 404, 'WA_CAMPAIGN_NOT_FOUND');
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await prisma.waShortLink.create({
        data: {
          code: generateCode(),
          targetUrl: input.targetUrl,
          name: input.name?.trim() || null,
          campaignId: input.campaignId ?? null,
          createdBy: input.createdBy ?? null,
        },
      });
    } catch (err) {
      // P2002 = unique code collision; regenerate and retry. Anything else throws.
      if ((err as { code?: string })?.code === 'P2002') continue;
      throw err;
    }
  }
  throw new Error('Failed to allocate a unique short-link code');
}

/**
 * Change a link: where it goes (the short address in messages already sent
 * stays the same, so a wrong destination can be put right), its label, its
 * campaign, or whether it is switched on. Every server hears of it at once.
 */
export async function updateShortLink(
  id: string,
  patch: {
    targetUrl?: string;
    name?: string | null;
    campaignId?: string | null;
    disabled?: boolean;
  }
): Promise<WaShortLink> {
  const existing = await prisma.waShortLink.findUnique({ where: { id } });
  if (!existing) throw new AppError('Link not found', 404, 'WA_LINK_NOT_FOUND');
  if (patch.campaignId) {
    const campaign = await prisma.waCampaign.findUnique({
      where: { id: patch.campaignId },
      select: { id: true },
    });
    if (!campaign) throw new AppError('Campaign not found', 404, 'WA_CAMPAIGN_NOT_FOUND');
  }
  const updated = await prisma.waShortLink.update({
    where: { id },
    data: {
      ...(patch.targetUrl !== undefined ? { targetUrl: patch.targetUrl } : {}),
      ...(patch.name !== undefined ? { name: patch.name?.trim() || null } : {}),
      ...(patch.campaignId !== undefined ? { campaignId: patch.campaignId } : {}),
      ...(patch.disabled !== undefined
        ? { disabledAt: patch.disabled ? (existing.disabledAt ?? new Date()) : null }
        : {}),
    },
  });
  forgetLink(existing.code);
  return updated;
}

/**
 * Delete a link nobody has clicked. One with clicks is switched off instead:
 * deleting it would take its clicks out of every report.
 */
export async function deleteShortLink(id: string): Promise<WaShortLink> {
  const existing = await prisma.waShortLink.findUnique({ where: { id } });
  if (!existing) throw new AppError('Link not found', 404, 'WA_LINK_NOT_FOUND');
  if (existing.clickCount > 0) {
    throw new AppError(
      'This link has clicks, so deleting it would take them out of the reports. Switch it off instead.',
      409,
      'WA_LINK_HAS_CLICKS'
    );
  }
  const deleted = await prisma.waShortLink.delete({ where: { id } });
  forgetLink(existing.code);
  return deleted;
}

/** One link on the links page, with its reach. */
export interface WaShortLinkView extends WaShortLink {
  campaign: { id: string; name: string } | null;
  uniqueClickers: number;
  lastClickAt: Date | null;
}

/** How many links the links page lists at once (newest first). */
const LINKS_PAGE_MAX = 500;

/**
 * Every tracked link, newest first: the links page, and the pickers that put
 * one into a message. `q` matches the label, the code and the destination.
 */
export async function listShortLinks(
  opts: {
    q?: string;
    campaignId?: string | null;
    status?: 'active' | 'disabled' | 'all';
    limit?: number;
  } = {}
): Promise<{ items: WaShortLinkView[]; total: number }> {
  const q = opts.q?.trim();
  const where: Prisma.WaShortLinkWhereInput = {
    ...(opts.campaignId !== undefined ? { campaignId: opts.campaignId } : {}),
    ...(opts.status === 'active' ? { disabledAt: null } : {}),
    ...(opts.status === 'disabled' ? { disabledAt: { not: null } } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { code: { contains: q.toLowerCase() } },
            { targetUrl: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const take = Math.min(Math.max(opts.limit ?? LINKS_PAGE_MAX, 1), LINKS_PAGE_MAX);
  const [rows, total] = await Promise.all([
    prisma.waShortLink.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      include: { campaign: { select: { id: true, name: true } } },
    }),
    prisma.waShortLink.count({ where }),
  ]);
  const ids = rows.map((r) => r.id);
  const [uniques, last] = ids.length
    ? await Promise.all([
        prisma.waLinkClick.groupBy({
          by: ['shortLinkId', 'contactId'],
          where: { shortLinkId: { in: ids }, contactId: { not: null } },
        }),
        prisma.waLinkClick.groupBy({
          by: ['shortLinkId'],
          where: { shortLinkId: { in: ids } },
          _max: { createdAt: true },
        }),
      ])
    : [[], []];
  const uniqueBy = new Map<string, number>();
  for (const g of uniques) uniqueBy.set(g.shortLinkId, (uniqueBy.get(g.shortLinkId) ?? 0) + 1);
  const lastBy = new Map(last.map((g) => [g.shortLinkId, g._max.createdAt ?? null]));
  return {
    items: rows.map((r) => ({
      ...r,
      uniqueClickers: uniqueBy.get(r.id) ?? 0,
      lastClickAt: lastBy.get(r.id) ?? null,
    })),
    total,
  };
}

/* ── Campaign figures ──────────────────────────────────────────────────── */

/** All short links for a campaign with their click counts (CTR analytics). */
export async function getCampaignLinkStats(campaignId: string): Promise<WaShortLink[]> {
  return prisma.waShortLink.findMany({
    where: { campaignId },
    orderBy: { createdAt: 'asc' },
  });
}
/**
 * Code → link id for every switched-on short link on a campaign.
 *
 * Loaded once per send batch so the worker can rewrite `/l/<code>` into
 * `/l/<code>?r=<token>` for the recipient it is about to message.
 */
export async function getCampaignLinkCodes(campaignId: string): Promise<Map<string, string>> {
  const links = await prisma.waShortLink.findMany({
    where: { campaignId, disabledAt: null },
    select: { id: true, code: true },
  });
  return new Map(links.map((l) => [l.code.toLowerCase(), l.id]));
}

export interface WaCampaignLinkStat {
  id: string;
  code: string;
  name: string | null;
  targetUrl: string;
  clickCount: number;
  /** Clicks we could attribute to a contact (i.e. carried a valid `?r=`). */
  uniqueClickers: number;
  /** uniqueClickers / campaign deliveredCount, as a percentage (0 when unknown). */
  ctr: number;
  disabledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WaCampaignClickStats {
  totalClicks: number;
  /** Distinct contacts across every link on the campaign. */
  uniqueClickers: number;
  /** Denominator the CTRs are computed against (campaign deliveredCount). */
  delivered: number;
  ctr: number;
  links: WaCampaignLinkStat[];
}

/**
 * How long after a click a conversion can still be credited to it.
 *
 * 7 days: a click is an intent signal, and a purchase later that week is
 * plausibly the same journey, but an order next month is not. Bounded here
 * rather than left open-ended so the funnel cannot slowly credit itself with
 * everything a contact ever does.
 */
const CLICK_ATTRIBUTION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Distinct contacts who clicked one of the campaign's links (the raw clicks still kept). */
async function campaignClickers(
  linkIds: string[]
): Promise<{ uniqueByLink: Map<string, number>; contacts: Set<string> }> {
  // Unique CONTACTS per link. groupBy on (shortLinkId, contactId) then counting
  // the groups is the only way Prisma can express COUNT(DISTINCT contactId)
  // without dropping to raw SQL; anonymous clicks (contactId null) are excluded
  // by the filter so they cannot each look like a separate person.
  const groups = linkIds.length
    ? await prisma.waLinkClick.groupBy({
        by: ['shortLinkId', 'contactId'],
        where: { shortLinkId: { in: linkIds }, contactId: { not: null } },
      })
    : [];
  const uniqueByLink = new Map<string, number>();
  const contacts = new Set<string>();
  for (const g of groups) {
    uniqueByLink.set(g.shortLinkId, (uniqueByLink.get(g.shortLinkId) ?? 0) + 1);
    if (g.contactId) contacts.add(g.contactId);
  }
  return { uniqueByLink, contacts };
}

/**
 * Click-through for one campaign: totals, unique clickers and a per-link CTR
 * against what the campaign actually delivered.
 *
 * `clickCount` is a lifetime counter on the link and survives the retention
 * prune; unique clickers are counted from WaLinkClick rows, which do not — so on
 * a campaign older than the click TTL the unique figure decays toward zero while
 * the raw count stands. That is why both are returned rather than only a rate.
 *
 * What clickers went on to buy is campaign analytics, with its own permission:
 * getCampaignClickConversions.
 */
export async function getCampaignClickStats(campaignId: string): Promise<WaCampaignClickStats> {
  const [links, campaign] = await Promise.all([
    prisma.waShortLink.findMany({ where: { campaignId }, orderBy: { createdAt: 'asc' } }),
    prisma.waCampaign.findUnique({
      where: { id: campaignId },
      select: { deliveredCount: true },
    }),
  ]);
  const delivered = campaign?.deliveredCount ?? 0;
  const pct = (n: number) => (delivered > 0 ? Math.round((n / delivered) * 1000) / 10 : 0);
  const { uniqueByLink, contacts } = await campaignClickers(links.map((l) => l.id));

  return {
    totalClicks: links.reduce((s, l) => s + l.clickCount, 0),
    uniqueClickers: contacts.size,
    delivered,
    ctr: pct(contacts.size),
    links: links.map((l) => {
      const unique = uniqueByLink.get(l.id) ?? 0;
      return {
        id: l.id,
        code: l.code,
        name: l.name,
        targetUrl: l.targetUrl,
        clickCount: l.clickCount,
        uniqueClickers: unique,
        ctr: pct(unique),
        disabledAt: l.disabledAt,
        createdAt: l.createdAt,
        updatedAt: l.updatedAt,
      };
    }),
  };
}

export interface WaCampaignClickConversions {
  uniqueClickers: number;
  /** Clickers who went on to convert, inside CLICK_ATTRIBUTION_WINDOW_MS. */
  convertedClickers: number;
  /** convertedClickers / uniqueClickers, as a percentage. */
  clickToConversionRate: number;
}

/**
 * Click → conversion. This is the half of attribution the contactId column was
 * added for: knowing HOW MANY clicked is a vanity metric next to knowing how
 * many of those people then bought.
 */
export async function getCampaignClickConversions(
  campaignId: string
): Promise<WaCampaignClickConversions> {
  const links = await prisma.waShortLink.findMany({
    where: { campaignId },
    select: { id: true },
  });
  const { contacts } = await campaignClickers(links.map((l) => l.id));
  const convertedClickers = await countConvertedClickers(
    links.map((l) => l.id),
    [...contacts]
  );
  return {
    uniqueClickers: contacts.size,
    convertedClickers,
    clickToConversionRate:
      contacts.size > 0 ? Math.round((convertedClickers / contacts.size) * 1000) / 10 : 0,
  };
}

/**
 * Distinct clickers who recorded a conversion within the attribution window of
 * their FIRST click on one of these links.
 */
async function countConvertedClickers(linkIds: string[], contactIds: string[]): Promise<number> {
  if (contactIds.length === 0 || linkIds.length === 0) return 0;

  // First click per contact — groupBy with a MIN, so this stays one query
  // regardless of how many times each person clicked.
  const firstClicks = await prisma.waLinkClick.groupBy({
    by: ['contactId'],
    where: { shortLinkId: { in: linkIds }, contactId: { in: contactIds } },
    _min: { createdAt: true },
  });
  const firstClickAt = new Map<string, Date>();
  for (const c of firstClicks) {
    if (c.contactId && c._min.createdAt) firstClickAt.set(c.contactId, c._min.createdAt);
  }

  const conversions = await prisma.waConversion.findMany({
    where: { contactId: { in: contactIds } },
    select: { contactId: true, occurredAt: true, createdAt: true },
  });
  const converted = new Set<string>();
  for (const conv of conversions) {
    if (!conv.contactId) continue;
    const clickedAt = firstClickAt.get(conv.contactId);
    if (!clickedAt) continue;
    // occurredAt is when it actually happened; createdAt is when we heard about
    // it (a nightly CRM export posts yesterday's orders), so the former wins.
    const at = conv.occurredAt ?? conv.createdAt;
    const delta = at.getTime() - clickedAt.getTime();
    if (delta >= 0 && delta <= CLICK_ATTRIBUTION_WINDOW_MS) converted.add(conv.contactId);
  }
  return converted.size;
}

export interface WaVariantClickStat {
  variantId: string;
  clicks: number;
  uniqueClickers: number;
}

/**
 * Clicks per A/B variant, joined through WaCampaignRecipient.
 *
 * WaLinkClick knows the contact (via the recipient token) and the recipient row
 * knows which variant that contact was sent — without the join there is no way
 * to say which creative earned the click, which is the entire point of running
 * the test.
 */
export async function getCampaignVariantClicks(campaignId: string): Promise<WaVariantClickStat[]> {
  const links = await prisma.waShortLink.findMany({
    where: { campaignId },
    select: { id: true },
  });
  if (links.length === 0) return [];
  const clicks = await prisma.waLinkClick.findMany({
    where: { shortLinkId: { in: links.map((l) => l.id) }, contactId: { not: null } },
    select: { contactId: true },
  });
  if (clicks.length === 0) return [];

  const contactIds = [...new Set(clicks.map((c) => c.contactId as string))];
  const recipients = await prisma.waCampaignRecipient.findMany({
    where: { campaignId, contactId: { in: contactIds }, variantId: { not: null } },
    select: { contactId: true, variantId: true },
  });
  const variantByContact = new Map(recipients.map((r) => [r.contactId, r.variantId as string]));

  const totals = new Map<string, { clicks: number; uniques: Set<string> }>();
  for (const c of clicks) {
    const variantId = variantByContact.get(c.contactId as string);
    if (!variantId) continue;
    const row = totals.get(variantId) ?? { clicks: 0, uniques: new Set<string>() };
    row.clicks += 1;
    row.uniques.add(c.contactId as string);
    totals.set(variantId, row);
  }
  return [...totals.entries()].map(([variantId, v]) => ({
    variantId,
    clicks: v.clicks,
    uniqueClickers: v.uniques.size,
  }));
}

/* ── The click series and its rollup ───────────────────────────────────── */

/**
 * How long raw WaLinkClick rows (which carry IP + user agent) are kept before
 * the nightly retention prune deletes them. Lives here rather than with the
 * other TTLs in the cron worker because the click series has to know exactly how
 * far back the raw rows can still be trusted.
 */
export const LINK_CLICK_TTL_DAYS = 180;

export interface WaClickPoint {
  date: string;
  clicks: number;
  uniqueClickers: number;
}

/**
 * How many days back the raw WaLinkClick rows are treated as the authoritative
 * source for the chart.
 *
 * Two days short of the retention TTL so the oldest day in the window can never
 * be one the nightly prune has already clipped halfway through.
 */
const RAW_CLICK_AUTHORITATIVE_DAYS = LINK_CLICK_TTL_DAYS - 2;

/**
 * Daily click series over the last N days.
 *
 * Raw clicks win for every day they still fully cover; the WaLinkClickDaily
 * rollup only fills in the deep history the retention prune has already emptied.
 *
 * It used to be the other way round — rolled rows first, then raw rows for
 * anything the rollup had not reached — and that quietly lost a day's clicks.
 * The rollup deliberately re-rolls the CURRENT day, so the moment a single click
 * landed before the 03:00 run there was a row for today, the raw top-up started
 * from TOMORROW, and every click for the rest of the day vanished from the
 * chart, the CSV export and the weekly digest. Reading raw-first also fixes two
 * smaller lies: the rollup buckets by UTC day while every other series on the
 * page buckets by the reporting timezone, and summing its per-link
 * `uniqueClickers` counted one person twice when they clicked two links.
 */
export async function getClickSeries(days: number, campaignId?: string): Promise<WaClickPoint[]> {
  const n = Math.min(Math.max(Math.trunc(days) || 30, 1), 365);
  const tz = await reportingTz();
  const today = todayInTz(tz);
  const rawDays = Math.min(n, RAW_CLICK_AUTHORITATIVE_DAYS);
  // Day markers, in the reporting timezone's calendar — the same days Postgres
  // labels the raw buckets with below, so the two halves meet without a gap or
  // an overlap.
  const since = dayMarkerBefore(today, n);
  const rawStart = dayMarkerBefore(today, rawDays);

  const byDate = new Map<string, WaClickPoint>();

  // Deep history: only the days raw clicks no longer cover. These are bucketed
  // by UTC day and their unique count is a sum over links, both inherent to the
  // aggregate — but by this age they are a trend line, not a number anyone
  // reconciles.
  if (rawStart.getTime() > since.getTime()) {
    const rolled = await prisma.waLinkClickDaily.groupBy({
      by: ['date'],
      where: { date: { gte: since, lt: rawStart }, ...(campaignId ? { campaignId } : {}) },
      _sum: { clicks: true, uniqueClickers: true },
    });
    for (const r of rolled) {
      const key = r.date.toISOString().slice(0, 10);
      byDate.set(key, {
        date: key,
        clicks: r._sum.clicks ?? 0,
        uniqueClickers: r._sum.uniqueClickers ?? 0,
      });
    }
  }

  // Recent history, straight from the raw rows. Aggregated Postgres-side: a
  // findMany over months of clicks would pull the whole table into memory, and
  // COUNT(DISTINCT) is the only way to dedupe a contact across links.
  const campaignFilter = campaignId ? Prisma.sql`AND l."campaignId" = ${campaignId}` : Prisma.empty;
  const rows = await prisma.$queryRaw<{ date: Date; clicks: bigint; uniques: bigint }[]>(
    Prisma.sql`
    SELECT
      date_trunc('day', c."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${tz}) AS date,
      COUNT(*) AS clicks,
      COUNT(DISTINCT c."contactId") AS uniques
    FROM "WaLinkClick" c
    JOIN "WaShortLink" l ON l."id" = c."shortLinkId"
    WHERE c."createdAt" >= (date_trunc('day', now() AT TIME ZONE ${tz}) - make_interval(days => ${rawDays}))
            AT TIME ZONE ${tz} AT TIME ZONE 'UTC'
      ${campaignFilter}
    GROUP BY 1
    ORDER BY 1 ASC
  `
  );
  for (const r of rows) {
    const key = r.date.toISOString().slice(0, 10);
    byDate.set(key, {
      date: key,
      clicks: Number(r.clicks),
      uniqueClickers: Number(r.uniques),
    });
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Roll one day's raw clicks into WaLinkClickDaily.
 *
 * MUST run before the retention prune deletes the raw rows, or the trend for
 * that day is lost permanently. Idempotent (upsert on date+shortLinkId), so a
 * re-run after a partial failure corrects rather than doubles.
 *
 * Only ever read back for days older than RAW_CLICK_AUTHORITATIVE_DAYS —
 * getClickSeries prefers the raw rows while they last, because those can be
 * bucketed in the reporting timezone and deduped across links, and these cannot.
 */
export async function rollupLinkClicks(day: Date): Promise<number> {
  const start = new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 0, 0, 0, 0)
  );
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

  const groups = await prisma.waLinkClick.groupBy({
    by: ['shortLinkId', 'contactId'],
    where: { createdAt: { gte: start, lt: end } },
    _count: { _all: true },
  });
  if (groups.length === 0) return 0;

  const perLink = new Map<string, { clicks: number; uniques: Set<string> }>();
  for (const g of groups) {
    const row = perLink.get(g.shortLinkId) ?? { clicks: 0, uniques: new Set<string>() };
    row.clicks += g._count._all;
    if (g.contactId) row.uniques.add(g.contactId);
    perLink.set(g.shortLinkId, row);
  }

  const links = await prisma.waShortLink.findMany({
    where: { id: { in: [...perLink.keys()] } },
    select: { id: true, campaignId: true },
  });
  const campaignByLink = new Map(links.map((l) => [l.id, l.campaignId]));

  let written = 0;
  for (const [shortLinkId, row] of perLink) {
    await prisma.waLinkClickDaily.upsert({
      where: { date_shortLinkId: { date: start, shortLinkId } },
      create: {
        date: start,
        shortLinkId,
        campaignId: campaignByLink.get(shortLinkId) ?? null,
        clicks: row.clicks,
        uniqueClickers: row.uniques.size,
      },
      update: {
        campaignId: campaignByLink.get(shortLinkId) ?? null,
        clicks: row.clicks,
        uniqueClickers: row.uniques.size,
      },
    });
    written += 1;
  }
  return written;
}
