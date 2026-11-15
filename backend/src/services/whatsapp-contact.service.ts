import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { subscribeAppEvent } from '../config/redis';
import { env } from '../config/env';
import { Prisma } from '@prisma/client';
import type { WaContact, WaConsentEventType, WaOptInStatus, Role } from '@prisma/client';
import { AppError } from '../middleware/error';
import { normaliseAttributes, parseDateValue } from './whatsapp-contact-fields.service';
import {
  announceAttributeChanges,
  announceMany,
  announceTagChanges,
  contactEvent,
} from './whatsapp-contact-events';
import { deleteFileFromR2 } from './storage.service';
import { setUsersBlocked } from './whatsapp.service';
import { encryptJson, decryptJson, decryptField } from '../utils/encryption';
import { AuditService } from './audit.service';
import { bsuidSuppressionKey, contactSuppressionKey, type WaIdentity } from '../utils/wa-identity';

// consentEvidence (opt-in provenance incl. IP/referral) is encrypted at rest and
// transparently decrypted on every read path below, so callers see the original
// object. decryptJson() passes through legacy plaintext rows.

/**
 * Normalize any phone string to E.164 (`+<digits>`).
 *
 * A bare national number (no `+`, ten digits or fewer) gets DEFAULT_COUNTRY_CODE
 * prefixed. Without this an operator pasting `9876543210` into contact import
 * produced `+9876543210` — a number Meta cannot route, with no error until the
 * first send failed.
 *
 * Inbound webhook numbers are unaffected: Meta always sends full international
 * digits (e.g. `919876543210`, 12), which is longer than any national number, so
 * the prefix rule never fires on them.
 */
export function normalizeWaPhone(raw: string): string {
  const trimmed = String(raw ?? '').trim();
  let digits = trimmed.replace(/[^\d]/g, '');
  if (!digits) return raw;

  const ccEarly = (env.DEFAULT_COUNTRY_CODE || '').replace(/[^\d]/g, '');
  // A trunk `0` that survived AFTER the country code: `91` + `09417264466`,
  // which is how a national-format number reads once someone prefixes it by
  // hand or in a spreadsheet. The rule below only catches a `0` at the very
  // START, so this fell straight through to `+9109417264466` — 13 digits, a
  // second identity for a contact already stored correctly, and one Meta
  // silently repaired on send (the wamid decoded to 919417264466) so nothing
  // ever surfaced it. E.164 never carries a trunk prefix, so a `0` directly
  // after the country code is always spurious.
  //
  // Guarded on total length so it cannot fire on a country whose subscriber
  // numbers legitimately begin with 0 at a shorter length.
  if (ccEarly && digits.startsWith(`${ccEarly}0`) && digits.length > ccEarly.length + 10) {
    digits = ccEarly + digits.slice(ccEarly.length).replace(/^0+/, '');
  }

  // An explicit `+` means the caller already gave a country code.
  if (trimmed.startsWith('+')) return `+${digits}`;

  // `00` is the ITU international access prefix — 00<cc><number> is the same
  // number as +<cc><number>. Without this, an imported `00919876543210` became
  // `+00919876543210` and every message to it failed.
  if (digits.startsWith('00') && digits.length > 4) return `+${digits.slice(2)}`;

  const cc = (env.DEFAULT_COUNTRY_CODE || '').replace(/[^\d]/g, '');
  if (cc) {
    // A single leading 0 is a national trunk prefix, not part of the number —
    // people write their own number as 09876543210 constantly. It made the
    // digit count 11, which skipped the country-code branch below and produced
    // `+09876543210`: a different contact identity for the same person, and
    // undeliverable.
    if (digits.startsWith('0')) digits = digits.replace(/^0+/, '');
    if (digits.length <= 10) return `+${cc}${digits}`;
  }

  return `+${digits}`;
}

/**
 * Unambiguous opt-out words. These carry essentially no other meaning in an
 * inbound business message, so a match anywhere in the text is intent enough.
 */
const STRONG_OPT_OUT_KEYWORDS = ['stop', 'unsubscribe', 'optout', 'opt-out'];

/**
 * Words that mean opt-out only when the message is *just* that word.
 *
 * These used to be matched as bare tokens anywhere in the message, alongside
 * the strong ones — so "please cancel my order", "can you remove the second
 * item" or "end of the month works" silently and permanently opted the customer
 * out of every category of message. There is no UI that shows why, and the
 * contact then fails `eligible()` forever. A customer replying "CANCEL" on its
 * own is unambiguous; the same word inside a sentence is not.
 */
const WEAK_OPT_OUT_KEYWORDS = ['cancel', 'remove', 'quit', 'end'];

/**
 * Non-English opt-out words, matched WHOLE-MESSAGE only.
 *
 * The defaults were English-only while the module offers 22 template languages,
 * so a Hindi or Arabic campaign could be answered with the local word for
 * "stop" and the module heard nothing — the customer believed they had opted
 * out, kept receiving marketing, and the next step is a block or a report to
 * Meta, which is the quality signal that costs the number its rating.
 *
 * Weak by construction: every one of these is an ordinary word in its own
 * language, so the whole message has to BE it — the same discipline
 * WEAK_OPT_OUT_KEYWORDS applies to "cancel" and "end". Covers the languages
 * this deployment's own template list actually offers.
 */
const NON_ENGLISH_OPT_OUT_KEYWORDS = [
  // Hindi / Marathi
  'बंद',
  'रोको',
  'रोकें',
  'हटाओ',
  'बंद करो',
  // Urdu
  'بند',
  'بند کرو',
  // Arabic
  'توقف',
  'إلغاء',
  'الغاء',
  'ايقاف',
  'إيقاف',
  // Bengali
  'বন্ধ',
  // Tamil / Telugu / Kannada / Malayalam / Gujarati / Punjabi
  'நிறுத்து',
  'ఆపు',
  'ನಿಲ್ಲಿಸು',
  'നിർത്തുക',
  'બંધ',
  'ਬੰਦ',
  // Spanish / Portuguese
  'baja',
  'parar',
  'cancelar',
  'sair',
  // French / German / Italian / Dutch / Indonesian / Turkish / Russian
  'arret',
  'arrêt',
  'stopp',
  'abmelden',
  'ferma',
  'stoppen',
  'berhenti',
  'durdur',
  'стоп',
];

/** Both sets, for the whole-message comparison. */
const DEFAULT_OPT_OUT_KEYWORDS = [
  ...STRONG_OPT_OUT_KEYWORDS,
  ...WEAK_OPT_OUT_KEYWORDS,
  ...NON_ENGLISH_OPT_OUT_KEYWORDS,
];

const OPT_OUT_KEYWORDS = new Set(
  [...DEFAULT_OPT_OUT_KEYWORDS, ...(env.WHATSAPP_OPT_OUT_KEYWORDS || '').split(',')]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

/**
 * Operator-configured keywords from WaSettings, cached briefly.
 *
 * The settings page ships a chip editor titled "Opt-out keywords", described as
 * "Inbound messages matching any keyword auto opt-out the contact", the API
 * accepts it and the service persists it — and nothing ever read it back. An
 * operator who added their own keyword (a local-language "band karo") watched it
 * save successfully and do nothing. The env list and the defaults were the only
 * thing the detector ever consulted.
 *
 * Cached because this is consulted on every inbound text message; 60s is short
 * enough that a settings change takes effect while someone is still looking at
 * the page.
 */
const SETTINGS_KEYWORDS_TTL_MS = 60_000;
let settingsKeywords: Set<string> = new Set();
let settingsKeywordsAt = 0;

/** Redis channel every process listens on for WhatsApp cache invalidation. */
export const WA_CACHE_INVALIDATE_CHANNEL = 'wa:cache-invalidate';

/** Payload on that channel meaning "the WaSettings keyword lists changed". */
export const WA_KEYWORD_CACHE_KEY = 'opt-keywords';

let keywordSubscriptionStarted = false;

/**
 * Listen for keyword-cache invalidation published by any other process.
 *
 * `invalidateOptOutKeywordCache()` zeroes a module-level timestamp, which only
 * reaches the process that made the call. The settings page runs in the API
 * process; the opt-out detector runs in the inbound worker. Split those into
 * separate services or add a second replica — the deployment this ships with
 * does both — and an operator who adds "band karo" watches it save and then
 * watches the next customer who types it stay subscribed for up to a minute,
 * with nothing to indicate why. The publish/subscribe hop closes that window
 * for every process, not just the one that handled the save.
 *
 * Subscribed on first use rather than at import so a process that never reads
 * these keywords (and the test suite) never opens a subscriber connection.
 */
function ensureKeywordInvalidationSubscription(): void {
  if (keywordSubscriptionStarted) return;
  keywordSubscriptionStarted = true;
  try {
    subscribeAppEvent(WA_CACHE_INVALIDATE_CHANNEL, (message) => {
      if (message !== WA_KEYWORD_CACHE_KEY) return;
      settingsKeywordsAt = 0;
      settingsOptInKeywordsAt = 0;
    });
  } catch (err) {
    // Without the fan-out the TTL still bounds staleness, so this degrades to
    // the previous behaviour rather than breaking opt-out detection.
    logger.warn(`Keyword cache invalidation not subscribed: ${(err as Error)?.message}`);
  }
}

async function loadSettingsKeywords(): Promise<Set<string>> {
  ensureKeywordInvalidationSubscription();
  if (Date.now() - settingsKeywordsAt < SETTINGS_KEYWORDS_TTL_MS) return settingsKeywords;
  try {
    const row = await prisma.waSettings.findFirst({ select: { optOutKeywords: true } });
    settingsKeywords = new Set(
      (row?.optOutKeywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean)
    );
  } catch {
    // Leave the previous value in place — a settings read failure must not
    // silently disable opt-out detection.
  }
  settingsKeywordsAt = Date.now();
  return settingsKeywords;
}

/** Refresh the cache immediately — call after settings are saved. */
export function invalidateOptOutKeywordCache(): void {
  settingsKeywordsAt = 0;
  settingsOptInKeywordsAt = 0;
}

/**
 * Opt-IN keywords: the built-ins, the env list and the operator's own.
 *
 * Matched with the same whole-message / strong-token rule as STOP — and the
 * STRONG set below is what makes that rule mean anything.
 */
const OPT_IN_KEYWORDS = new Set(
  ['start', 'unstop', 'subscribe', ...(env.WHATSAPP_OPT_IN_KEYWORDS || '').split(',')]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

/**
 * Opt-in words safe to match MID-SENTENCE.
 *
 * The whole set used to be passed as its own strong set, which made every
 * opt-in keyword a mid-sentence match — so "please start my order",
 * "I want to subscribe to the newsletter" and "can we resume tomorrow" each
 * silently granted marketing consent AND deleted a recorded opt-out. That is
 * the wrong direction to be wrong in: an opt-out is a decision by the customer,
 * and an ordinary sentence must not overturn it.
 *
 * Only `unstop` is unambiguous mid-sentence — it exists for no other purpose.
 * Everything else now requires the whole message to BE the word, which is what
 * an actual re-subscribe looks like. `resume` was dropped from the built-ins
 * entirely; a bare "RESUME" still matches through the whole-message branch.
 */
const STRONG_OPT_IN_KEYWORDS = new Set(['unstop']);

let settingsOptInKeywords: Set<string> = new Set();
let settingsOptInKeywordsAt = 0;

async function loadSettingsOptInKeywords(): Promise<Set<string>> {
  ensureKeywordInvalidationSubscription();
  if (Date.now() - settingsOptInKeywordsAt < SETTINGS_KEYWORDS_TTL_MS) return settingsOptInKeywords;
  try {
    const row = await prisma.waSettings.findFirst({ select: { optInKeywords: true } });
    settingsOptInKeywords = new Set(
      (row?.optInKeywords ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean)
    );
  } catch {
    // Leave the previous value in place, as for opt-out.
  }
  settingsOptInKeywordsAt = Date.now();
  return settingsOptInKeywords;
}

/** Detect a re-subscribe reply (built-in + env + WaSettings keywords). */
export async function isOptInMessageAsync(text: string | null | undefined): Promise<boolean> {
  if (!text) return false;
  const trimmed = text.trim().toLowerCase();
  if (!trimmed) return false;
  if (matchesKeyword(trimmed, OPT_IN_KEYWORDS, STRONG_OPT_IN_KEYWORDS)) return true;
  const configured = await loadSettingsOptInKeywords();
  // An operator's own opt-in words get the whole-message rule too: they are
  // ordinary vocabulary by definition, and a customer typing one in a sentence
  // is not asking to be re-subscribed.
  return matchesKeyword(trimmed, configured, STRONG_OPT_IN_KEYWORDS);
}

/** Words safe to match mid-sentence. Everything else needs the whole message. */
const STRONG_SET = new Set(STRONG_OPT_OUT_KEYWORDS);

function matchesKeyword(
  text: string,
  keywords: Set<string>,
  strong: Set<string> = STRONG_SET
): boolean {
  // Whole-message match (covers keywords that contain a hyphen, e.g. 'opt-out',
  // and multi-word phrases an operator may have configured). Any configured
  // keyword qualifies here — if the entire message is that word, it is intent.
  if (keywords.has(text)) return true;
  // Any-token match, but only for the unambiguous words: 'Please STOP now' and
  // 'STOP.' should hit; 'please cancel my order' must not.
  for (const token of text.split(/[^\w]+/)) {
    if (token && keywords.has(token) && strong.has(token)) return true;
  }
  return false;
}

/**
 * Detect an opt-out reply against the built-in and env-configured keywords.
 * Synchronous, so callers that cannot await still work; prefer
 * {@link isOptOutMessageAsync}, which also honours WaSettings.
 */
export function isOptOutMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  const trimmed = text.trim().toLowerCase();
  if (!trimmed) return false;
  return matchesKeyword(trimmed, OPT_OUT_KEYWORDS);
}

/**
 * Detect an opt-out reply against the built-in, env-configured AND
 * operator-configured (WaSettings) keywords. This is the one the inbound worker
 * uses; compliance depends on honouring what the operator actually configured.
 */
export async function isOptOutMessageAsync(text: string | null | undefined): Promise<boolean> {
  if (!text) return false;
  const trimmed = text.trim().toLowerCase();
  if (!trimmed) return false;
  if (matchesKeyword(trimmed, OPT_OUT_KEYWORDS)) return true;
  return matchesKeyword(trimmed, await loadSettingsKeywords());
}

/**
 * Find a platform User whose WhatsApp number (falling back to mobile number)
 * matches `phone` by digits — i.e. COALESCE(whatsappNumber, mobileNumber) = phone.
 * Only returns the user id when it is safe to link: the user must not already be
 * linked to a different contact (WaContact.userId is @unique). `excludeContactId`
 * lets the caller treat its own contact as a non-conflict during relink.
 */
async function resolveLinkableUserId(
  normalizedPhone: string,
  excludeContactId?: string
): Promise<string | null> {
  const digits = normalizedPhone.replace(/[^\d]/g, '');
  if (!digits) return null;
  // Candidates whose whatsappNumber OR mobileNumber could match (E.164 stored,
  // but compare on digits to tolerate stray formatting).
  const candidates = await prisma.user
    .findMany({
      where: { OR: [{ whatsappNumber: normalizedPhone }, { mobileNumber: normalizedPhone }] },
      select: { id: true, whatsappNumber: true, mobileNumber: true },
    })
    .catch(
      () => [] as { id: string; whatsappNumber: string | null; mobileNumber: string | null }[]
    );
  // Apply COALESCE(whatsappNumber, mobileNumber) semantics on digits.
  const match = candidates.find((u) => {
    const effective = (u.whatsappNumber ?? u.mobileNumber ?? '').replace(/[^\d]/g, '');
    return effective && effective === digits;
  });
  if (!match) return null;
  // Guard the @unique userId: skip if that user already links another contact.
  const taken = await prisma.waContact
    .findUnique({ where: { userId: match.id }, select: { id: true } })
    .catch(() => null);
  if (taken && taken.id !== excludeContactId) return null;
  return match.id;
}

/**
 * Upsert a contact by phone; best-effort link to a platform User by
 * COALESCE(whatsappNumber, mobileNumber) = phone (only if that user isn't
 * already linked to another contact). Relinks on update when the existing
 * contact has no userId yet.
 */
export async function upsertContactByPhone(
  phone: string,
  data: { name?: string | null; waId?: string | null }
) {
  const normalized = normalizeWaPhone(phone);

  // A single upsert, not findUnique-then-create.
  //
  // The read-then-write version raced itself: the inbound worker runs at
  // concurrency 10, and two webhooks from a first-time contact arriving
  // together both saw "no row" and both called create. `phone` is @unique, so
  // the loser threw P2002 — and the worker's P2002 handling is scoped to the
  // message create further down, so the whole job failed and retried the entire
  // batch. Postgres resolves the conflict for us.
  // A number can be on the do-not-contact list before it has a contact row at
  // all (a supplied DNC file, a complaint). Inheriting the flag on create is
  // what stops the contacts list showing that person as reachable the moment
  // they first message in.
  const suppressedAt = (await suppressedPhonesIn([normalized])).has(normalized) ? new Date() : null;

  const result = await prisma.waContact.upsert({
    where: { phone: normalized },
    update: {
      // ONLY `profileName`. `data.name` here is the customer's WhatsApp display
      // name, read off every inbound webhook, and writing it to `name` meant an
      // operator's own label — "Acme Corp - Ravi (AP)", "DO NOT CALL - legal" —
      // was silently reverted by the customer's next message to a string the
      // customer controls. `name` is operator-owned and written only by
      // `updateContact`; the label shown is `name ?? profileName`.
      ...(data.name ? { profileName: data.name } : {}),
      ...(data.waId ? { waId: data.waId } : {}),
    },
    create: {
      phone: normalized,
      // On CREATE both, so a contact nobody has renamed still shows something.
      name: data.name ?? null,
      profileName: data.name ?? null,
      waId: data.waId ?? null,
      suppressedAt,
    },
  });
  // Hire Adda: link the contact to a platform User (an on-platform contact) by
  // COALESCE(whatsappNumber, mobileNumber) = phone, while it has none: on create
  // and on later messages until a match exists. Best-effort; never fails the
  // upsert (a concurrent link to the same user loses to the @unique and returns
  // the contact as is).
  if (result.userId == null) {
    const userId = await resolveLinkableUserId(normalized, result.id);
    if (userId) {
      return prisma.waContact
        .update({ where: { id: result.id }, data: { userId } })
        .catch(() => result);
    }
  }
  return result;
}

/**
 * The contact a webhook describes, found or created from whatever identifiers
 * Meta gave: the phone number first (as before), else Meta's business-scoped
 * user ID. The username and the user ID are stored BESIDE the phone, never
 * instead of it.
 *
 * Meta withholds the phone of some customers who adopted a WhatsApp username.
 * Their messages used to be skipped outright (the inbound loop required
 * `from`), so they never reached the inbox at all.
 */
export async function upsertContactByIdentity(identity: WaIdentity): Promise<WaContact> {
  if (identity.phone) {
    const contact = await upsertContactByPhone(identity.phone, {
      name: identity.profileName,
      waId: identity.phone,
    });
    return attachMetaIdentity(contact, identity);
  }
  if (!identity.bsuid) {
    throw new AppError(
      'A WhatsApp contact needs a phone number or a Meta user ID',
      400,
      'WA_NO_IDENTITY'
    );
  }
  const suppressionKey = bsuidSuppressionKey(identity.bsuid);
  const suppressedAt = (await suppressedPhonesIn([suppressionKey])).has(suppressionKey)
    ? new Date()
    : null;
  // One upsert on the unique user ID: two webhooks from a first-time contact
  // arriving together cannot both create a row.
  return prisma.waContact.upsert({
    where: { waUserId: identity.bsuid },
    update: {
      ...(identity.profileName ? { profileName: identity.profileName } : {}),
      ...(identity.username ? { waUsername: identity.username } : {}),
      ...(identity.parentBsuid ? { waParentUserId: identity.parentBsuid } : {}),
    },
    create: {
      phone: null,
      waUserId: identity.bsuid,
      waParentUserId: identity.parentBsuid,
      waUsername: identity.username,
      name: identity.profileName,
      profileName: identity.profileName,
      suppressedAt,
    },
  });
}

/**
 * Record a phone contact's Meta user ID and username.
 *
 * A row created earlier from the user ID alone (a message that came without the
 * number) is the same person once Meta pairs that ID with this number, so it is
 * folded into this one, history and consent included, rather than left as a
 * second contact. An ID already held by a contact WITH a different number is
 * left where it is: that is a number change, which the `user_changed_number`
 * notice reconciles.
 */
export async function attachMetaIdentity(
  contact: WaContact,
  identity: Pick<WaIdentity, 'bsuid' | 'parentBsuid' | 'username'>
): Promise<WaContact> {
  const data: Prisma.WaContactUpdateInput = {};
  if (identity.username && identity.username !== contact.waUsername) {
    data.waUsername = identity.username;
  }
  if (identity.parentBsuid && identity.parentBsuid !== contact.waParentUserId) {
    data.waParentUserId = identity.parentBsuid;
  }
  if (identity.bsuid && identity.bsuid !== contact.waUserId) {
    const twin = await prisma.waContact.findUnique({
      where: { waUserId: identity.bsuid },
      select: { id: true, phone: true },
    });
    if (!twin) {
      data.waUserId = identity.bsuid;
    } else if (twin.id !== contact.id && !twin.phone) {
      await mergeContacts(contact.id, twin.id, 'system:user_id_matched').catch((err) => {
        logger.warn(
          `WhatsApp: could not fold user-ID contact ${twin.id} into ${contact.id}: ` +
            `${(err as Error).message}`
        );
      });
      data.waUserId = identity.bsuid;
    }
  }
  if (Object.keys(data).length === 0) return contact;
  // A concurrent webhook may have just written the same user ID: keep the row
  // as it is rather than failing the message over metadata.
  return prisma.waContact.update({ where: { id: contact.id }, data }).catch(() => contact);
}

/**
 * Append an immutable consent transition.
 *
 * `optInStatus` / `optInAt` / `optOutAt` on WaContact are a MUTABLE projection of
 * the current state: re-opting a contact in nulls `optOutAt`, which retroactively
 * removed their opt-out from the daily trend chart. An operator who ran the same
 * report twice got two different answers, and a spike that later re-subscribed
 * disappeared entirely — the one signal that says "that campaign burned the
 * list". Events are append-only, so history stops moving.
 *
 * Written inside the caller's transaction wherever the projection is written, so
 * the two can never disagree. `evidence` is encrypted like every other consent
 * record — it carries the triggering message text.
 */
export interface ConsentEventInput {
  contactId: string;
  type: WaConsentEventType;
  source: string;
  campaignId?: string | null;
  evidence?: Record<string, unknown> | null;
}

function consentEventData(input: ConsentEventInput): Prisma.WaConsentEventCreateManyInput {
  return {
    contactId: input.contactId,
    type: input.type,
    source: input.source,
    campaignId: input.campaignId ?? null,
    ...(input.evidence ? { evidence: encryptJson(input.evidence) } : {}),
  };
}

/**
 * Seed WaConsentEvent from the consent columns that predate it.
 *
 * The opt-out trend now reads the event log, so without this every opt-out
 * recorded before the log existed simply vanishes from the chart — the report
 * would be correct and empty, which is worse than the mutable column it
 * replaced. Idempotent (a contact that already has an event of that type is
 * skipped) and bounded, so the daily caller drains it over a few runs and then
 * costs one indexed query.
 *
 * The synthesised events are marked `source: 'backfill'` and carry the ORIGINAL
 * timestamp, so a consent audit can tell a reconstructed row from a recorded one.
 */
export async function backfillConsentEvents(limit = 5000): Promise<number> {
  const take = Math.min(Math.max(Math.trunc(limit) || 5000, 1), 20000);
  let written = 0;

  for (const [type, column] of [
    ['OPT_OUT', 'optOutAt'],
    ['OPT_IN', 'optInAt'],
  ] as Array<[WaConsentEventType, 'optOutAt' | 'optInAt']>) {
    const candidates = await prisma.waContact.findMany({
      where: {
        [column]: { not: null },
        consentEvents: { none: { type } },
      } as Prisma.WaContactWhereInput,
      select: { id: true, optOutAt: true, optInAt: true, optOutSource: true, optInSource: true },
      take,
    });
    if (candidates.length === 0) continue;
    const res = await prisma.waConsentEvent.createMany({
      data: candidates.map((c) => ({
        contactId: c.id,
        type,
        source: 'backfill',
        createdAt: (column === 'optOutAt' ? c.optOutAt : c.optInAt) as Date,
      })),
    });
    written += res.count;
  }
  if (written > 0) {
    logger.info(`WhatsApp consent backfill: synthesised ${written} historical event(s)`);
  }
  return written;
}

/**
 * Record an opt-out.
 *
 * `source` is load-bearing for a consent dispute: "STOP reply" and "turned
 * marketing off inside WhatsApp" are legally different events, and the row used
 * to record neither. `evidence` holds the triggering message (wamid + text) so
 * the decision can be reconstructed; it is encrypted at rest like every other
 * consent record.
 */
export async function optOutContact(
  contactId: string,
  opts: {
    source?: string;
    evidence?: Record<string, unknown>;
    /** Campaign the contact was reacting to, when the caller can attribute it. */
    campaignId?: string | null;
    /**
     * How far the refusal reaches. Defaults to 'all'.
     *
     * `'marketing'` records the consent change WITHOUT the blanket
     * do-not-contact entry. Meta's own "Stop promotions" control — which arrives
     * as `user_preferences` with category `marketing_messages` — is scoped that
     * way, and writing it as an unscoped suppression made the customer
     * unanswerable: they refused promotions, and the module then refused to let
     * an agent reply to "where is my order?".
     *
     * `assertSendAllowed` already refuses MARKETING on `OPTED_OUT`, so the
     * scoped path is fully enforced without touching WaSuppression.
     */
    scope?: 'all' | 'marketing';
  } = {}
) {
  const source = opts.source ?? 'reply';
  const scope = opts.scope ?? 'all';
  // Hire Adda: the consent change is audited once (below), not on every STOP
  const before = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { optInStatus: true },
  });
  // One transaction: the projection on WaContact and the immutable event have to
  // land together, or a crash between them leaves a contact suppressed with no
  // record of why.
  const [contact] = await prisma.$transaction([
    prisma.waContact.update({
      where: { id: contactId },
      data: {
        optInStatus: 'OPTED_OUT',
        optOutAt: new Date(),
        optOutSource: source,
        ...(opts.evidence ? { consentEvidence: encryptJson({ ...opts.evidence, source }) } : {}),
      },
    }),
    prisma.waConsentEvent.create({
      data: consentEventData({
        contactId,
        type: 'OPT_OUT',
        source,
        campaignId: opts.campaignId ?? null,
        evidence: opts.evidence ?? null,
      }),
    }),
  ]);
  // The durable do-not-contact entry, written AFTER the transaction because
  // WaSuppression is keyed by phone and has no FK to the contact (mirrors the
  // delete optInContact does below).
  //
  // `optInStatus` is a projection on the contact row and the send path does not
  // read it — every outbound funnels through `isSuppressed(phone)` instead. So
  // an opt-out that only flipped the column left the one gate that actually
  // stops a send untouched: campaigns kept including the number, and a re-import
  // or a bulk edit could put the column back with nothing to say it ever moved.
  //
  // Skipped entirely for a MARKETING-scoped refusal — see `scope` above. The
  // consent columns and the event have already been written, which is what
  // `assertSendAllowed` reads.
  const optOutKey = contactSuppressionKey(contact);
  if (scope === 'all' && optOutKey) {
    await prisma.waSuppression
      .upsert({
        where: { phone: optOutKey },
        create: { phone: optOutKey, reason: `opt-out (${source})`, createdBy: 'system' },
        // Left alone on conflict: an operator's own note about why this number is
        // suppressed is worth more than an automated restatement of it.
        update: {},
      })
      .catch(() => {});
  }
  // Mirror it onto the contact row, which every OTHER suppression path already
  // does (`addSuppression` and the bulk import both call this). Without it a
  // customer who sent STOP had `suppressedAt` null, so nothing the UI can read
  // knew: the composer stayed live, the send was accepted, the draft cleared,
  // and the reply came back as a red FAILED bubble — with the panel still
  // offering "Do not contact" as though they were reachable.
  if (scope === 'all' && optOutKey) {
    await markContactsSuppressed([optOutKey], true).catch(() => {});
  }
  // Hire Adda: propagate the opt-out to the linked platform User's WhatsApp
  // consent flag (an on-platform contact).
  if (contact.userId) {
    await disableUserWhatsappConsent(contact.userId).catch(() => {});
  }
  // Hire Adda: the person's consent changed (audit trail, 7 Nov 2026). Recorded
  // for the customer's own refusals (a STOP reply, Meta's marketing preference);
  // an opt-out staff make is audited on its route. Never throws.
  if (before?.optInStatus !== 'OPTED_OUT' && source !== 'manual' && source !== 'bulk') {
    await AuditService.log({
      action: 'WA_CONTACT_OPTED_OUT',
      entity: 'WaContact',
      entityId: contact.id,
      performedBy: contact.userId ?? null,
      actorType: contact.userId ? 'USER' : 'WEBHOOK',
      source: 'webhook:whatsapp',
      reason: `Opt-out (${source}${scope === 'marketing' ? ', marketing only' : ''})`,
      changes: { optInStatus: { before: before?.optInStatus ?? null, after: 'OPTED_OUT' } },
      details: { onPlatform: Boolean(contact.userId), source, scope },
    });
  }
  if (before?.optInStatus !== 'OPTED_OUT') contactEvent('opted_out', contactId);
  return {
    ...contact,
    suppressedAt: scope === 'all' ? (contact.suppressedAt ?? new Date()) : contact.suppressedAt,
  };
}

/**
 * Best-effort: propagate a WhatsApp opt-out to the linked platform User. The
 * `User` model has no `notificationPreferences` JSON (those live on
 * CandidateProfile/CompanyProfile), so the documented WhatsApp consent marker on
 * the user is `isWhatsappVerified` — clear it so the platform stops treating the
 * number as a usable WhatsApp channel. Never throws (opt-out must not break).
 */
async function disableUserWhatsappConsent(userId: string): Promise<void> {
  await prisma.user
    .update({ where: { id: userId }, data: { isWhatsappVerified: false } })
    .catch(() => {});
}

/**
 * Record an opt-IN that came from the customer rather than from an operator.
 *
 * The module could only ever move a contact TO opted-out automatically; a
 * customer who sent START or re-enabled marketing in WhatsApp's own UI stayed
 * suppressed forever unless an operator noticed and flipped them back by hand.
 * Any suppression entry for the number goes with it — a re-subscribe that leaves
 * the phone on the do-not-contact list is not a re-subscribe.
 */
export async function optInContact(
  contactId: string,
  opts: {
    source?: string;
    evidence?: Record<string, unknown>;
    campaignId?: string | null;
  } = {}
) {
  const source = opts.source ?? 'reply';
  // Nulling optOutAt is exactly the write that used to erase history — the event
  // written alongside it is what preserves the fact that they ever left.
  const [contact] = await prisma.$transaction([
    prisma.waContact.update({
      where: { id: contactId },
      data: {
        optInStatus: 'OPTED_IN',
        optInAt: new Date(),
        optInSource: source,
        optOutAt: null,
        optOutSource: null,
        ...(opts.evidence ? { consentEvidence: encryptJson({ ...opts.evidence, source }) } : {}),
      },
    }),
    prisma.waConsentEvent.create({
      data: consentEventData({
        contactId,
        type: 'OPT_IN',
        source,
        campaignId: opts.campaignId ?? null,
        evidence: opts.evidence ?? null,
      }),
    }),
  ]);
  const optInKey = contactSuppressionKey(contact);
  if (optInKey) {
    await prisma.waSuppression.deleteMany({ where: { phone: optInKey } }).catch(() => {});
    await markContactsSuppressed([optInKey], false);
  }
  return contact;
}

export interface ContactListFilters {
  optInStatus?: WaOptInStatus;
  tag?: string;
  /** Multi-tag selection, matched with OR (`hasSome`) — see the note below. */
  tags?: string[];
  blocked?: boolean;
  onPlatform?: boolean;
  role?: Role; // on-platform user role (candidate/employer/admin) — implies on-platform
  /**
   * On / off the do-not-contact list. Resolved through `WaContact.suppressedAt`,
   * the mirror of WaSuppression that `markContactsSuppressed` maintains — the
   * suppression table itself has no relation to WaContact, so membership is not
   * expressible as a Prisma join.
   */
  suppressed?: boolean;
  q?: string;
  /**
   * A saved segment applied as a filter. Resolved through `segmentContactWhere`
   * — the predicate a campaign launch uses — rather than being flattened into
   * tags, so what the list shows is what the campaign will reach.
   */
  segmentId?: string;
}

/**
 * Read a multi-tag query parameter, accepting either `?tags=a&tags=b` or
 * `?tags=a,b`.
 *
 * Both forms exist in the wild: axios serialises an array as repeated keys, and
 * an operator sharing a filtered URL edits the comma form by hand.
 */
export function tagListQ(v: unknown): string[] | undefined {
  const raw = Array.isArray(v)
    ? v.map((t) => String(t))
    : typeof v === 'string'
      ? v.split(',')
      : [];
  const tags = raw.map((t) => t.trim()).filter(Boolean);
  return tags.length ? tags : undefined;
}

/** One day, in milliseconds — the unit every recency rule is written in. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The contact timestamps a recency rule may be written against. */
const RECENCY_FIELDS = ['lastInboundAt', 'lastOutboundAt', 'lastMarketingAt'] as const;
type RecencyField = (typeof RECENCY_FIELDS)[number];

/**
 * One condition inside a segment filter.
 *
 * `field` is either a contact column (`tags`, `optInStatus`, `optInSource`, one
 * of the three recency timestamps), an imported attribute addressed as
 * `attr.<key>`, or the literal `campaign` for an engagement rule whose value is
 * a campaign id.
 */
export interface WaSegmentRule {
  field: string;
  operator: string;
  value?: unknown;
}

/** Read a rule's value as a non-empty string, or null when it is unusable. */
function ruleString(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  return s ? s : null;
}

/** Read a rule's value as a non-empty list of strings. */
function ruleStrings(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return raw.map((v) => String(v).trim()).filter(Boolean);
}

/** Read a rule's value as a positive number of days. */
function ruleDays(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Read a rule's value as a number (commas allowed), or null. */
function ruleNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value ?? '').replace(/[,\s]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** `YYYY-MM-DD` of a moment (UTC), the form DATE fields are stored in */
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The stored forms a value can match: the text itself, and the number or
 * yes/no it spells. A contact field stores a NUMBER as a JSON number and a
 * BOOLEAN as a JSON boolean, but values written before the field existed (or
 * by an import that did not fit) are text, and both have to match "is 5".
 */
function equalForms(value: string): Array<string | number | boolean> {
  const forms: Array<string | number | boolean> = [value];
  const n = ruleNumber(value);
  if (n !== null) forms.push(n);
  const lower = value.toLowerCase();
  if (lower === 'true' || lower === 'yes') forms.push(true);
  if (lower === 'false' || lower === 'no') forms.push(false);
  return forms;
}

/**
 * A rule on a contact field (an attribute): text, number, date, yes/no and
 * choice operators. Comparisons read the stored JSON, so a NUMBER field
 * compares as numbers and a DATE (`YYYY-MM-DD`) as dates.
 */
function attributeRule(
  key: string,
  operator: string,
  value: unknown,
  now: number
): Prisma.WaContactWhereInput | null {
  const path = [key];
  const missing: Prisma.WaContactWhereInput = { attributes: { path, equals: Prisma.DbNull } };
  if (operator === 'exists') return { NOT: missing };
  if (operator === 'notExists') return missing;
  if (operator === 'isTrue' || operator === 'isFalse') {
    const yes = operator === 'isTrue';
    return {
      OR: [
        { attributes: { path, equals: yes } },
        { attributes: { path, equals: yes ? 'true' : 'false' } },
        { attributes: { path, equals: yes ? 'yes' : 'no' } },
      ],
    };
  }
  if (operator === 'withinLastDays' || operator === 'withinNextDays') {
    const days = ruleDays(value);
    if (days == null) return null;
    const today = isoDay(now);
    if (operator === 'withinNextDays') {
      const until = isoDay(now + days * DAY_MS);
      return { AND: [{ attributes: { path, gte: today } }, { attributes: { path, lte: until } }] };
    }
    const since = isoDay(now - days * DAY_MS);
    return { AND: [{ attributes: { path, gte: since } }, { attributes: { path, lte: today } }] };
  }
  if (operator === 'in' || operator === 'notIn') {
    const values = ruleStrings(value);
    if (!values.length) return null;
    const any: Prisma.WaContactWhereInput = {
      OR: values.map((v) => ({ attributes: { path, equals: v } })),
    };
    // "None of these" includes contacts with no value at all
    return operator === 'in' ? any : { OR: [{ NOT: any }, missing] };
  }
  if (['gt', 'gte', 'lt', 'lte', 'before', 'after'].includes(operator)) {
    const dated = operator === 'before' || operator === 'after';
    const raw = String(value ?? '').trim();
    const date = raw ? parseDateValue(raw) : null;
    const v: string | number | null = dated ? date : (ruleNumber(value) ?? date);
    if (v === null) return null;
    const op = operator === 'before' ? 'lt' : operator === 'after' ? 'gt' : operator;
    if (op === 'gt') return { attributes: { path, gt: v } };
    if (op === 'gte') return { attributes: { path, gte: v } };
    if (op === 'lt') return { attributes: { path, lt: v } };
    return { attributes: { path, lte: v } };
  }
  const text = ruleString(value);
  if (!text) return null;
  if (operator === 'contains') return { attributes: { path, string_contains: text } };
  const forms = equalForms(text);
  const eq: Prisma.WaContactWhereInput =
    forms.length === 1
      ? { attributes: { path, equals: forms[0] } }
      : { OR: forms.map((f) => ({ attributes: { path, equals: f } })) };
  // "Is not" includes contacts with no value at all
  return operator === 'not' ? { OR: [{ NOT: eq }, missing] } : eq;
}

/**
 * Compile ONE rule to a Prisma predicate, or null when it says nothing usable
 * (a half-filled row in the segment builder must narrow nothing rather than
 * silently match everyone).
 */
function compileRule(rule: WaSegmentRule, now: number): Prisma.WaContactWhereInput | null {
  const field = String(rule.field ?? '').trim();
  const operator = String(rule.operator ?? '').trim();

  // Tags. `all` is the whole point of this grammar existing: the only tag
  // predicate the product had was OR, so "tagged mumbai AND premium" — the most
  // ordinary audience there is — could not be expressed at all.
  if (field === 'tags') {
    const tags = ruleStrings(rule.value);
    if (!tags.length) return null;
    if (operator === 'all') return { tags: { hasEvery: tags } };
    if (operator === 'none') return { NOT: { tags: { hasSome: tags } } };
    return { tags: { hasSome: tags } };
  }

  if (field === 'optInStatus') {
    const value = ruleString(rule.value);
    if (!value) return null;
    return operator === 'not'
      ? { optInStatus: { not: value as WaOptInStatus } }
      : { optInStatus: value as WaOptInStatus };
  }

  if (field === 'optInSource') {
    const value = ruleString(rule.value);
    if (!value) return null;
    return operator === 'contains'
      ? { optInSource: { contains: value, mode: 'insensitive' } }
      : { optInSource: value };
  }

  if ((RECENCY_FIELDS as readonly string[]).includes(field)) {
    const key = field as RecencyField;
    if (operator === 'exists') return { [key]: { not: null } };
    if (operator === 'notExists') return { [key]: null };
    const days = ruleDays(rule.value);
    if (days == null) return null;
    const since = new Date(now - days * DAY_MS);
    // "not within N days" has to include contacts with NO timestamp at all —
    // someone who has never messaged us is the clearest case of "not in the last
    // 30 days", and a bare `lt` on a null column matches nothing in SQL.
    return operator === 'notWithin'
      ? { OR: [{ [key]: null }, { [key]: { lt: since } }] }
      : { [key]: { gte: since } };
  }

  if (field.startsWith('attr.')) {
    const key = field.slice(5).trim();
    if (!key) return null;
    return attributeRule(key, operator, rule.value, now);
  }

  // The lead score
  if (field === 'score') {
    const n = ruleNumber(rule.value);
    if (n === null) return null;
    switch (operator) {
      case 'gt':
        return { score: { gt: n } };
      case 'gte':
        return { score: { gte: n } };
      case 'lt':
        return { score: { lt: n } };
      case 'lte':
        return { score: { lte: n } };
      case 'not':
        return { score: { not: n } };
      default:
        return { score: n };
    }
  }

  // Campaign engagement. Every one of these was unreachable, so "everyone who
  // did not reply to the Diwali blast" had to be assembled outside the product
  // and pasted back in as a phone list.
  if (field === 'campaign') {
    const campaignId = ruleString(rule.value);
    if (!campaignId) return null;
    const replied = { campaignId, repliedAt: { not: null } };
    const clicked = { campaignId, clickedAt: { not: null } };
    switch (operator) {
      case 'notReceived':
        return { campaignRecipients: { none: { campaignId } } };
      case 'replied':
        return { campaignRecipients: { some: replied } };
      case 'notReplied':
        return { campaignRecipients: { none: replied } };
      case 'clicked':
        return { campaignRecipients: { some: clicked } };
      case 'notClicked':
        return { campaignRecipients: { none: clicked } };
      default:
        return { campaignRecipients: { some: { campaignId } } };
    }
  }

  return null;
}

/**
 * The audience predicate for a saved segment's stored filter.
 *
 * Two shapes, and both stay supported forever: the LEGACY flat keys
 * (`{ tags?, optInStatus?, attributes? }`) that every saved segment and every
 * campaign created before this was written still carries, and a `rules` list
 * combined by `op` ('and' by default). The legacy keys always narrow — they are
 * ANDed on top of the rules, never merged into an OR group, so adding a rule to
 * an existing segment cannot silently widen it.
 *
 * Lives HERE, beside the contacts-list where-builder, because the two used to
 * disagree and nothing pointed that out: a segment resolves its tags with OR
 * (`hasSome`), while the contacts page could only apply ONE tag. An operator
 * clicking a three-tag segment to sanity-check who is in it saw the count for
 * tag #1 and then launched a campaign at a strictly larger, different set — and
 * that preview was the only pre-send check available. The contacts list now
 * routes an applied segment through this same function (`contactListWhere`),
 * so the two cannot drift apart again.
 */
export function segmentContactWhere(
  filter: Record<string, unknown> | null | undefined,
  now = Date.now()
): Prisma.WaContactWhereInput {
  const f = filter ?? {};
  const tags = Array.isArray(f.tags) ? f.tags.map((t) => String(t)).filter(Boolean) : [];
  // Attribute equality, one JSON-path predicate per key, ANDed.
  //
  // WaSegment is documented as a "tag/optIn/attribute filter" and the attribute
  // half simply did not exist, so the import columns a contact carries could be
  // personalised on but never targeted — "everyone in Mumbai" was not
  // expressible. Values are compared as the strings the import writes.
  const attrs =
    f.attributes && typeof f.attributes === 'object' && !Array.isArray(f.attributes)
      ? Object.entries(f.attributes as Record<string, unknown>).filter(
          ([key, value]) => key && value != null && value !== ''
        )
      : [];

  const and: Prisma.WaContactWhereInput[] = attrs.map(([key, value]) => ({
    attributes: { path: [key], equals: String(value) },
  }));

  const rules = Array.isArray(f.rules) ? (f.rules as WaSegmentRule[]) : [];
  const compiled = rules
    .map((rule) => compileRule(rule ?? ({} as WaSegmentRule), now))
    .filter((w): w is Prisma.WaContactWhereInput => w !== null);
  // 'or' is the only mode that has to be expressed as a group; ANDed rules are
  // just more entries in the AND array the attribute filters already build.
  const or = String(f.op ?? 'and').toLowerCase() === 'or' && compiled.length > 1 ? compiled : null;
  if (!or) and.push(...compiled);

  return {
    isBlocked: false,
    ...(typeof f.optInStatus === 'string' ? { optInStatus: f.optInStatus as WaOptInStatus } : {}),
    ...(tags.length ? { tags: { hasSome: tags } } : {}),
    // Hire Adda: on/off-platform, and the linked platform User's role (a role
    // implies on-platform: it matches through the linked User).
    ...(f.onPlatform === true ? { userId: { not: null } } : {}),
    ...(f.onPlatform === false ? { userId: null } : {}),
    ...(typeof f.role === 'string' && f.role ? { user: { role: f.role as Role } } : {}),
    ...(or ? { OR: or } : {}),
    ...(and.length ? { AND: and } : {}),
  };
}

/**
 * The filter-box half of the contacts predicate (search, opt-in, tags, blocked),
 * shared by the list, the CSV export and bulk-by-filter. An applied segment is
 * ANDed on top by `contactListWhere`.
 */
function buildContactListWhere(filters: ContactListFilters): Prisma.WaContactWhereInput {
  // `tags` (OR across several) is what a saved segment carries; `tag` is the
  // single-tag box. When both arrive the multi-tag form wins, because it is the
  // one that came from a segment the campaign will resolve the same way.
  const tags = (filters.tags ?? []).filter(Boolean);
  return {
    // Erasure rewrites the phone to `erased:<uuid>` as a tombstone, but nothing

    // filtered it — so people who exercised their right to be forgotten stayed

    // visible in the contacts list, the total count and the CSV export.

    phone: { not: { startsWith: 'erased:' } },
    // The losing row of a contact merge is a tombstone pointing at the survivor,
    // not a person. Left visible it would show up as a second, empty copy of
    // somebody the operator has just finished reconciling.
    mergedIntoId: null,
    ...(filters.optInStatus ? { optInStatus: filters.optInStatus } : {}),
    ...(filters.suppressed !== undefined
      ? { suppressedAt: filters.suppressed ? { not: null } : null }
      : {}),
    ...(tags.length
      ? { tags: { hasSome: tags } }
      : filters.tag
        ? { tags: { has: filters.tag } }
        : {}),
    ...(filters.blocked !== undefined ? { isBlocked: filters.blocked } : {}),
    ...(filters.onPlatform === true ? { userId: { not: null } } : {}),
    ...(filters.onPlatform === false ? { userId: null } : {}),
    ...(filters.role ? { user: { role: filters.role } } : {}),
    ...(filters.q
      ? {
          OR: [
            { phone: { contains: filters.q } },
            { name: { contains: filters.q, mode: 'insensitive' } },
            // See the note in the conversation list: `name` is operator-owned,
            // `profileName` is the customer's own, and either may be the only
            // one set.
            { profileName: { contains: filters.q, mode: 'insensitive' } },
            // A customer may be known only by their WhatsApp username (with or
            // without the @) or Meta's user ID
            { waUsername: { contains: filters.q.replace(/^@/, ''), mode: 'insensitive' } },
            { waUserId: { contains: filters.q } },
          ],
        }
      : {}),
  };
}

/**
 * The list predicate, with an applied saved segment resolved the way a launch
 * resolves it.
 *
 * Applying a segment on the contacts page used to mean copying its `tags` and
 * `optInStatus` into the filter boxes and dropping everything else — attribute
 * rules, recency rules, campaign-engagement rules, the OR operator, and the
 * `isBlocked: false` the campaign audience always carries. The page then showed
 * a strictly LARGER set than the campaign would message, and that preview is the
 * only pre-send check an operator has. Resolving the stored filter server-side
 * with the same `segmentContactWhere` makes the two agree by construction.
 */
async function contactListWhere(filters: ContactListFilters): Promise<Prisma.WaContactWhereInput> {
  const base = buildContactListWhere(filters);
  if (!filters.segmentId) return base;
  const segment = await prisma.waSegment.findUnique({
    where: { id: filters.segmentId },
    select: { filter: true },
  });
  // Deleted mid-session: fail rather than silently drop the constraint, because
  // this predicate also drives "select all N matching" bulk actions — quietly
  // widening it there would apply an opt-out or an erase to the whole list.
  if (!segment) throw new AppError('Segment not found', 404, 'WA_SEGMENT_NOT_FOUND');
  const segmentWhere = segmentContactWhere((segment.filter ?? {}) as Record<string, unknown>);
  // ANDed as siblings, never spread: both objects can carry their own `OR`
  // (the list's search box, the segment's 'or' rule group) and merging them
  // flat would drop one of the two.
  return { AND: [base, segmentWhere] };
}

/** Rows read per page by the streaming CSV export. */
const EXPORT_PAGE_SIZE = 1000;

/**
 * Every matching contact for the CSV export, one page at a time. When `ids` is
 * given, exports exactly those (selected-rows export); otherwise mirrors the
 * list filters.
 *
 * Paged and UNCAPPED. It used to be a single `findMany` with `take: 50_000`: an
 * operator with more than that got a file with no header, no warning and no row
 * count to reveal the truncation, so any reconciliation against it — and this is
 * the artefact a consent dispute or a Meta quality review is answered with —
 * silently lost everybody past the cap. The whole file also sat in the Node heap
 * at once.
 *
 * Keyset on `id`, not the `createdAt DESC` the list uses: `createdAt` is not
 * unique, so two contacts imported in the same millisecond would sit on a page
 * boundary and one of them would be skipped or repeated. That makes the file
 * id-ordered rather than newest-first; every row is present either way.
 */
export async function* streamContactsForExport(
  filters: ContactListFilters & { ids?: string[] },
  pageSize = EXPORT_PAGE_SIZE
): AsyncGenerator<Array<Omit<WaContact, 'consentEvidence'> & { consentEvidence: unknown }>> {
  const where: Prisma.WaContactWhereInput =
    filters.ids && filters.ids.length > 0
      ? { id: { in: filters.ids } }
      : await contactListWhere(filters);
  let after: string | undefined;
  for (;;) {
    const rows = await prisma.waContact.findMany({
      where: after ? { AND: [where, { id: { gt: after } }] } : where,
      orderBy: { id: 'asc' },
      take: pageSize,
    });
    if (rows.length === 0) return;
    yield rows.map((c) => ({ ...c, consentEvidence: decryptJson(c.consentEvidence) }));
    if (rows.length < pageSize) return;
    after = rows[rows.length - 1].id;
  }
}

export async function listContacts(
  filters: ContactListFilters & { page?: number; limit?: number; sort?: 'recent' | 'score' }
) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(200, filters.limit ?? 50);
  const where = await contactListWhere(filters);
  const [items, total] = await Promise.all([
    prisma.waContact.findMany({
      where,
      orderBy:
        filters.sort === 'score'
          ? [{ score: 'desc' }, { createdAt: 'desc' }]
          : { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.waContact.count({ where }),
  ]);
  // Suppression membership for THIS page, read from WaSuppression itself rather
  // than from the `suppressedAt` mirror beside it.
  //
  // Suppressing a selection wrote only to WaSuppression, so the contacts view
  // was unchanged afterwards: those people kept a green OPTED IN badge while
  // every send to them was recorded FAILED with 131050. The badge has to come
  // from the authoritative table — the mirror exists so the FILTER above can be
  // a Prisma predicate at all, and if the two ever disagree it is repaired here
  // rather than shown.
  const keyOf = (c: (typeof items)[number]) => contactSuppressionKey(c) ?? '';
  const phones = items.map(keyOf).filter(Boolean);
  const suppressed = phones.length
    ? new Set(
        (
          await prisma.waSuppression.findMany({
            where: { phone: { in: phones } },
            select: { phone: true },
          })
        ).map((r) => r.phone)
      )
    : new Set<string>();
  const stale = items.filter((c) => suppressed.has(keyOf(c)) !== (c.suppressedAt != null));
  if (stale.length) {
    // Normally zero rows. Non-zero means something wrote WaSuppression without
    // going through markContactsSuppressed, and the filter would under-report
    // until it is put right.
    const now = new Date();
    await Promise.all([
      prisma.waContact.updateMany({
        where: { id: { in: stale.filter((c) => suppressed.has(keyOf(c))).map((c) => c.id) } },
        data: { suppressedAt: now },
      }),
      prisma.waContact.updateMany({
        where: { id: { in: stale.filter((c) => !suppressed.has(keyOf(c))).map((c) => c.id) } },
        data: { suppressedAt: null },
      }),
    ]).catch(() => {});
  }
  return {
    items: items.map((c) => ({
      ...c,
      consentEvidence: decryptJson(c.consentEvidence),
      suppressed: suppressed.has(keyOf(c)),
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/** A platform User reachable on WhatsApp (has a whatsapp/mobile number), with any linked contact/conversation. */
export interface WaPlatformUser {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  role: Role;
  mobileNumber: string | null;
  whatsappNumber: string | null;
  isWhatsappVerified: boolean;
  resolvedNumber: string;
  numberSource: 'whatsapp' | 'mobile';
  contactId: string | null;
  conversationId: string | null;
}

/**
 * List platform User accounts that have at least one number (whatsappNumber or
 * mobileNumber) — i.e. are reachable on WhatsApp. Enriches each with its linked
 * WaContact id and most-recent conversation id (when on-platform via WaContact).
 */
export async function listPlatformUsers(opts: {
  q?: string;
  role?: Role;
  page?: number;
  limit?: number;
}): Promise<{
  items: WaPlatformUser[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, opts.limit ?? 50);
  const where: Prisma.UserWhereInput = {
    AND: [{ OR: [{ whatsappNumber: { not: null } }, { mobileNumber: { not: null } }] }],
    ...(opts.role ? { role: opts.role } : {}),
    ...(opts.q
      ? {
          OR: [
            { firstName: { contains: opts.q, mode: 'insensitive' } },
            { lastName: { contains: opts.q, mode: 'insensitive' } },
            { email: { contains: opts.q, mode: 'insensitive' } },
            { mobileNumber: { contains: opts.q, mode: 'insensitive' } },
            { whatsappNumber: { contains: opts.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        mobileNumber: true,
        whatsappNumber: true,
        isWhatsappVerified: true,
      },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  // Enrich with linked WaContact + most-recent conversation (keyed by userId @unique).
  const userIds = users.map((u) => u.id);
  const contacts = userIds.length
    ? await prisma.waContact.findMany({
        where: { userId: { in: userIds } },
        select: {
          id: true,
          userId: true,
          conversations: { select: { id: true }, orderBy: { lastMessageAt: 'desc' }, take: 1 },
        },
      })
    : [];
  const linkByUserId = new Map<string, { contactId: string; conversationId: string | null }>();
  for (const c of contacts) {
    if (!c.userId) continue;
    linkByUserId.set(c.userId, {
      contactId: c.id,
      conversationId: c.conversations[0]?.id ?? null,
    });
  }

  const items: WaPlatformUser[] = users.map((u) => {
    const link = linkByUserId.get(u.id);
    return {
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      role: u.role,
      mobileNumber: u.mobileNumber,
      whatsappNumber: u.whatsappNumber,
      isWhatsappVerified: u.isWhatsappVerified,
      resolvedNumber: (u.whatsappNumber ?? u.mobileNumber) as string,
      numberSource: u.whatsappNumber ? 'whatsapp' : 'mobile',
      contactId: link?.contactId ?? null,
      conversationId: link?.conversationId ?? null,
    };
  });

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
}

/**
 * Keep `WaContact.suppressedAt` in step with WaSuppression.
 *
 * The single writer for the mirror the contacts-list suppression FILTER reads.
 * Every path that adds to or removes from the do-not-contact list calls this, so
 * the two cannot drift; `listContacts` re-checks the authoritative table per page
 * and repairs anything that slipped past.
 */
export async function markContactsSuppressed(phones: string[], suppressed: boolean): Promise<void> {
  if (phones.length === 0) return;
  // Suppression keys are numbers, or `bsuid:<id>` for a customer Meta
  // identifies by user ID alone
  const userIds = phones.filter((k) => k.startsWith('bsuid:')).map((k) => k.slice(6));
  const numbers = phones.filter((k) => !k.startsWith('bsuid:'));
  await prisma.waContact
    .updateMany({
      where: {
        OR: [
          ...(numbers.length ? [{ phone: { in: numbers } }] : []),
          ...(userIds.length ? [{ waUserId: { in: userIds } }] : []),
        ],
      },
      data: { suppressedAt: suppressed ? new Date() : null },
    })
    .catch(() => {
      /* the suppression row itself is the source of truth; the mirror self-heals */
    });
}

/** Which of these phones are already on the do-not-contact list. */
async function suppressedPhonesIn(phones: string[]): Promise<Set<string>> {
  if (phones.length === 0) return new Set();
  const rows = await prisma.waSuppression.findMany({
    where: { phone: { in: phones } },
    select: { phone: true },
  });
  return new Set(rows.map((r) => r.phone));
}

export type BulkContactAction =
  | 'tag'
  | 'untag'
  | 'optIn'
  | 'optOut'
  | 'block'
  | 'unblock'
  | 'addSuppression'
  // The inverse `addSuppression` never had. A bulk suppression over "All N
  // matching" could only be undone one contact at a time through the
  // suppression manager — for an action that reaches thousands in one click.
  | 'removeSuppression'
  | 'erase';

/** Cap for the heavy per-row erase action (each erase scrubs messages + R2). */
const BULK_ERASE_MAX = 1000;

/**
 * Rows per statement for bulk actions that inline ids.
 *
 * Postgres allows at most 65535 bind parameters in one statement, and
 * `Prisma.join` emits one per id — so an unchunked "select all matching" bulk
 * action failed hard once the contact list grew past that. 5000 leaves an order
 * of magnitude of headroom.
 */
const BULK_CHUNK = 5000;

/** Page a contact query by id and hand each chunk of ids to `fn`. */
async function forEachIdChunk(
  where: Prisma.WaContactWhereInput,
  fn: (ids: string[]) => Promise<void>
): Promise<void> {
  let cursor: string | undefined;
  for (;;) {
    // Keyset paging via an explicit id > cursor, NOT Prisma's cursor/skip:1.
    //
    // Prisma resolves `cursor` with a subselect that finds the row by id alone,
    // ignoring `where`, and then applies OFFSET 1. That is only correct while the
    // cursor row still matches the predicate. Every caller here MUTATES the rows it
    // just processed -- bulk opt-out sets optInStatus, block sets isBlocked -- so
    // after the first chunk the cursor row no longer matches, and the OFFSET 1
    // silently ate the first genuinely-unprocessed row of the next page instead.
    //
    // On "select all 12,000 matching", bulk opt-out therefore left one contact per
    // chunk still subscribed, reported a smaller count and flagged nothing: people
    // who asked to leave did not leave, which is the one outcome this action must
    // never get wrong. An explicit id > cursor is independent of the predicate.
    const page: Array<{ id: string }> = await prisma.waContact.findMany({
      where: cursor ? { AND: [where, { id: { gt: cursor } }] } : where,
      select: { id: true },
      orderBy: { id: 'asc' },
      take: BULK_CHUNK,
    });
    if (page.length === 0) return;
    cursor = page[page.length - 1].id;
    await fn(page.map((r) => r.id));
    if (page.length < BULK_CHUNK) return;
  }
}

/**
 * Apply one action to many contacts. Selection is EITHER explicit `ids` OR
 * `allMatching` (every contact matching the same list filters — "select all N").
 * Most actions are a single updateMany; untag uses array_remove; addSuppression
 * and erase resolve the set first (erase is capped + looped since it scrubs
 * messages + R2 media per contact).
 */
export async function bulkUpdateContacts(opts: {
  action: BulkContactAction;
  ids?: string[];
  allMatching?: boolean;
  filters?: ContactListFilters;
  tag?: string;
  performedBy?: string | null;
}): Promise<{
  count: number;
  skippedOptedOut?: number;
  /** Already in the target consent state, so nothing was written for them. */
  skippedNoChange?: number;
  failed?: string[];
}> {
  const where: Prisma.WaContactWhereInput = opts.allMatching
    ? await contactListWhere(opts.filters ?? {})
    : { id: { in: opts.ids ?? [] } };
  if (!opts.allMatching && (!opts.ids || opts.ids.length === 0)) return { count: 0 };
  const now = new Date();

  /**
   * Narrow the selection by ANDing, never by spreading.
   *
   * `where` can already constrain optInStatus — from the page's opt-in filter or
   * from an applied segment — and `{ ...where, optInStatus: X }` REPLACED that
   * constraint. Bulk opt-in over a selection filtered to "opted out" therefore
   * ran its update against contacts with UNKNOWN consent who were never on
   * screen, granting consent for people the operator had not selected.
   */
  const narrow = (extra: Prisma.WaContactWhereInput): Prisma.WaContactWhereInput => ({
    AND: [where, extra],
  });

  switch (opts.action) {
    case 'optIn': {
      // Bulk opt-in cannot overturn an explicit opt-out. With "select all
      // matching" this is one click over an unbounded set, so a single mis-click
      // would re-subscribe everyone who ever replied STOP. The per-contact edit
      // (`updateContact`) is the deliberate, one-at-a-time override for a
      // customer who genuinely re-consented; this bulk path is not.
      const skippedOptedOut = await prisma.waContact.count({
        where: narrow({ optInStatus: 'OPTED_OUT' }),
      });
      // Contacts already OPTED_IN are left ALONE rather than re-written.
      // Rewriting them stamped optInAt/optInSource/consentEvidence with today's
      // bulk action, destroying the real provenance of a consent collected
      // months ago on a form — and appended a second OPT_IN consent event for
      // someone who never transitioned, inflating the opt-in line of the trend
      // chart every time the same audience was bulk-processed again.
      const skippedNoChange = await prisma.waContact.count({
        where: narrow({ optInStatus: 'OPTED_IN' }),
      });
      // PROVENANCE. The single-contact path records optInSource; this one wrote
      // consent for an unbounded set of people and recorded nothing about where it
      // came from, which is exactly the record a consent dispute turns on. The
      // same evidence object is written to every affected row.
      const evidence = encryptJson({
        source: 'bulk',
        at: now.toISOString(),
        by: opts.performedBy ?? null,
        selection: opts.allMatching ? { filters: opts.filters ?? {} } : { ids: opts.ids?.length },
      });
      // Ids first, then the update, so the immutable consent events can name the
      // exact contacts affected. updateMany returns only a count, and without the
      // events a bulk re-opt-in silently rewrote every one of those contacts' past
      // opt-outs out of the trend chart.
      let count = 0;
      await forEachIdChunk(
        narrow({ optInStatus: { notIn: ['OPTED_OUT', 'OPTED_IN'] } }),
        async (ids) => {
          const res = await prisma.$transaction([
            prisma.waContact.updateMany({
              where: { id: { in: ids } },
              data: {
                optInStatus: 'OPTED_IN',
                optInAt: now,
                optInSource: 'bulk',
                optOutAt: null,
                optOutSource: null,
                consentEvidence: evidence,
              },
            }),
            prisma.waConsentEvent.createMany({
              data: ids.map((contactId) =>
                consentEventData({ contactId, type: 'OPT_IN', source: 'bulk' })
              ),
            }),
          ]);
          count += res[0].count;
        }
      );
      return { count, skippedOptedOut, skippedNoChange };
    }
    case 'optOut': {
      // Contacts who are ALREADY opted out are excluded, for the same two
      // reasons the opt-in branch excludes the already-opted-in: re-writing them
      // reset optOutAt/optOutSource to "bulk, today" over the real STOP reply
      // that took them off the list, and each pass appended another OPT_OUT
      // consent event. The opt-out metrics count events, so re-running a bulk
      // opt-out over the same audience inflated the opt-out total, the per-1000
      // rate and the worst-campaign ranking above the number of people who
      // actually left — the exact numbers an operator uses to decide whether a
      // send damaged the list.
      const skippedNoChange = await prisma.waContact.count({
        where: narrow({ optInStatus: 'OPTED_OUT' }),
      });
      let count = 0;
      await forEachIdChunk(narrow({ optInStatus: { not: 'OPTED_OUT' } }), async (ids) => {
        const res = await prisma.$transaction([
          prisma.waContact.updateMany({
            where: { id: { in: ids } },
            data: { optInStatus: 'OPTED_OUT', optOutAt: now, optOutSource: 'bulk' },
          }),
          prisma.waConsentEvent.createMany({
            data: ids.map((contactId) =>
              consentEventData({ contactId, type: 'OPT_OUT', source: 'bulk' })
            ),
          }),
        ]);
        count += res[0].count;
      });
      return { count, skippedNoChange };
    }
    case 'block':
    case 'unblock': {
      const blocked = opts.action === 'block';
      let count = 0;
      // Chunked so the Meta call is bounded, and so "select all matching" cannot
      // build one unbounded block_users request.
      await forEachIdChunk(where, async (ids) => {
        const res = await prisma.waContact.updateMany({
          where: { id: { in: ids } },
          data: { isBlocked: blocked },
        });
        count += res.count;
        await syncBlockStateToMeta(ids, blocked);
      });
      return { count };
    }
    case 'tag': {
      const tag = opts.tag;
      if (!tag) return { count: 0 };
      // Dedupe: only add to contacts that don't already carry the tag.
      const tagWhere: Prisma.WaContactWhereInput = {
        AND: [where, { NOT: { tags: { has: tag } } }],
      };
      // The ids are walked only when something acts on a new tag (scoring,
      // automations); otherwise one statement does it, as before
      const { hasContactEventListeners } = await import('./whatsapp-contact-events');
      if (!(await hasContactEventListeners('tag_added'))) {
        return prisma.waContact.updateMany({ where: tagWhere, data: { tags: { push: tag } } });
      }
      let count = 0;
      const tagged: string[] = [];
      await forEachIdChunk(tagWhere, async (ids) => {
        const res = await prisma.waContact.updateMany({
          where: { id: { in: ids }, NOT: { tags: { has: tag } } },
          data: { tags: { push: tag } },
        });
        count += res.count;
        tagged.push(...ids);
      });
      announceMany('tag_added', tagged, { tag });
      return { count };
    }
    case 'untag': {
      if (!opts.tag) return { count: 0 };
      // Chunked. `Prisma.join` emits one bind parameter per id, and Postgres
      // caps a statement at 65535 of them — so "select all" over a contact list
      // of that size failed outright with a bind-parameter error, at the point
      // where the operator had already confirmed the action.
      let count = 0;
      const untagged: string[] = [];
      await forEachIdChunk({ AND: [where, { tags: { has: opts.tag } }] }, async (ids) => {
        // Prisma has no scalar-list "pull"; array_remove is atomic + a no-op
        // on non-members.
        await prisma.$executeRaw`UPDATE "WaContact" SET tags = array_remove(tags, ${opts.tag}), "updatedAt" = NOW() WHERE id IN (${Prisma.join(ids)})`;
        count += ids.length;
        untagged.push(...ids);
      });
      announceMany('tag_removed', untagged, { tag: opts.tag });
      return { count };
    }
    case 'addSuppression': {
      // Same chunking, same reason: this read every matching phone and passed
      // the lot to a single createMany.
      let count = 0;
      let cursor: string | undefined;
      for (;;) {
        // Explicit `id > cursor`, not Prisma's cursor/skip:1 — see the note on
        // forEachIdChunk. This branch now WRITES `suppressedAt` on the rows it
        // just read, so with the list's suppression filter applied the cursor row
        // stops matching the predicate and the OFFSET 1 would eat the first
        // genuinely-unsuppressed row of every following page.
        const page: Array<{ id: string; phone: string | null; waUserId: string | null }> =
          await prisma.waContact.findMany({
            where: cursor ? { AND: [where, { id: { gt: cursor } }] } : where,
            select: { id: true, phone: true, waUserId: true },
            orderBy: { id: 'asc' },
            take: BULK_CHUNK,
          });
        if (page.length === 0) break;
        cursor = page[page.length - 1].id;
        const phones = page
          .map((r) => contactSuppressionKey(r))
          .filter((k): k is string => !!k && !/^(erased|merged):/.test(k));
        if (phones.length) {
          const res = await prisma.waSuppression.createMany({
            data: phones.map((phone) => ({
              phone,
              reason: 'bulk',
              createdBy: opts.performedBy ?? null,
            })),
            skipDuplicates: true,
          });
          count += res.count;
          await markContactsSuppressed(phones, true);
        }
        if (page.length < BULK_CHUNK) break;
      }
      return { count };
    }
    case 'removeSuppression': {
      // Chunked like its inverse above, and for the same reason. Both sides of
      // the mirror have to survive "select all matching" on a large book.
      let count = 0;
      let cursor: string | undefined;
      for (;;) {
        const page: Array<{ id: string; phone: string | null; waUserId: string | null }> =
          await prisma.waContact.findMany({
            where: cursor ? { AND: [where, { id: { gt: cursor } }] } : where,
            select: { id: true, phone: true, waUserId: true },
            orderBy: { id: 'asc' },
            take: BULK_CHUNK,
          });
        if (page.length === 0) break;
        cursor = page[page.length - 1].id;
        const phones = page
          .map((r) => contactSuppressionKey(r))
          .filter((k): k is string => !!k && !/^(erased|merged):/.test(k));
        if (phones.length) {
          // An erasure tombstone is NOT lifted here. It outlives the contact row
          // on purpose — it is the only record that survives a right-to-erasure
          // request, and a bulk un-suppress must not quietly undo one.
          const res = await prisma.waSuppression.deleteMany({
            where: { phone: { in: phones }, NOT: { createdBy: 'erasure' } },
          });
          count += res.count;
          await markContactsSuppressed(phones, false);
        }
        if (page.length < BULK_CHUNK) break;
      }
      return { count };
    }
    case 'erase': {
      // ORDERED. Without an orderBy Postgres may return any BULK_ERASE_MAX of the
      // matching rows, so "run it again to continue" could keep re-selecting the
      // same already-erased contacts while others were never touched — on the one
      // operation that has to be individually provable.
      const rows = await prisma.waContact.findMany({
        where,
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BULK_ERASE_MAX,
      });
      let count = 0;
      const failed: string[] = [];
      for (const r of rows) {
        try {
          await eraseContactData(r.id);
          count += 1;
        } catch (e) {
          // Per-contact failures used to be swallowed entirely, so a statement
          // timeout inside eraseContactData reported the run as fully successful
          // while that person's data was still there.
          failed.push(r.id);
          logger.warn(`WhatsApp bulk erase failed for contact ${r.id}: ${(e as Error).message}`);
        }
      }
      return { count, ...(failed.length ? { failed } : {}) };
    }
    default:
      return { count: 0 };
  }
}

/**
 * Push a contact's block state to Meta and record what it said.
 *
 * A block used to be a purely local boolean. It was read only on the OUTBOUND
 * side, so "blocked" meant nothing more than "we refuse to reply": the spammer
 * or harasser kept messaging in, every inbound still opened a service
 * conversation, and the auto-reply engine still answered them. Meta's Block
 * Users API is the half that stops the traffic.
 *
 * Applied to EVERY active channel, because Meta scopes a block to a phone
 * number: blocking on the default number alone would leave the customer free to
 * message any other number we have connected.
 *
 * Never throws. The local flag has already been written by the caller and is the
 * gate the send path enforces; a Graph outage must not make "block" fail
 * outright. What Meta said is persisted so the console can show whether the
 * remote half actually took.
 */
async function syncBlockStateToMeta(contactIds: string[], blocked: boolean): Promise<void> {
  if (contactIds.length === 0) return;
  const [contacts, channels] = await Promise.all([
    prisma.waContact.findMany({
      where: { id: { in: contactIds } },
      select: { id: true, phone: true, waId: true, waUserId: true },
    }),
    prisma.waChannel.findMany({ where: { isActive: true }, select: { phoneNumberId: true } }),
  ]);
  if (contacts.length === 0 || channels.length === 0) return;

  // Meta keys on the wa_id it sent us; fall back to the stored number for a
  // contact we created ourselves (an import) and have never heard from, and to
  // Meta's user ID for a customer whose number Meta withholds.
  const waIdByContact = new Map(
    contacts.map((c) => {
      const phone = c.waId ?? c.phone;
      return [c.id, phone ? phone.replace(/[^\d]/g, '') : (c.waUserId ?? '')] as const;
    })
  );
  const waIds = [...new Set([...waIdByContact.values()].filter(Boolean))];
  if (waIds.length === 0) return;

  const applied = new Set<string>();
  const failures = new Map<string, string>();
  let callError: string | undefined;

  for (const channel of channels) {
    const result = await setUsersBlocked(waIds, blocked, channel.phoneNumberId).catch(
      (e: unknown) => ({
        applied: [],
        failed: [],
        error: e instanceof Error ? e.message : 'block sync failed',
      })
    );
    if (result.error) callError = result.error;
    for (const user of result.applied) applied.add(user);
    for (const f of result.failed) failures.set(f.user, f.reason);
  }

  const syncedAt = blocked ? new Date() : null;
  await Promise.all(
    contacts.map((c) => {
      const waId = waIdByContact.get(c.id) ?? '';
      const error = failures.get(waId) ?? (applied.has(waId) ? null : (callError ?? null));
      return prisma.waContact
        .update({
          where: { id: c.id },
          data: {
            blockSyncedAt: error ? null : syncedAt,
            blockSyncError: error,
          },
        })
        .catch(() => {
          /* bookkeeping must never break the block itself */
        });
    })
  );

  if (callError || failures.size > 0) {
    logger.warn(
      `WhatsApp ${blocked ? 'block' : 'unblock'} not fully applied at Meta: ` +
        `${failures.size} refused, ${callError ?? 'no call error'}`
    );
  }
}

/**
 * One contact's consent history, newest first.
 *
 * The consent COLUMNS are a mutable projection: a re-opt-in nulls `optOutAt`,
 * so they can say what the contact's status is NOW and nothing about how it got
 * there. "Have they told us to stop before?" — the question a compliance review
 * actually asks — was answerable only by downloading the whole DSAR bundle and
 * reading it by hand.
 *
 * Evidence is decrypted here, as every other read path in this file does: the
 * column holds `iv:tag:ciphertext` and shipping it raw would show the reviewer
 * a blob where the provenance should be.
 */
export async function listConsentEvents(
  contactId: string,
  params: { page?: number; limit?: number } = {}
) {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const where = { contactId };
  const [rows, total] = await Promise.all([
    prisma.waConsentEvent.findMany({
      where,
      // `id` as the tiebreaker: several events can share a timestamp (an import
      // that opts in a batch), and without it their relative order — which is
      // the whole point of a log — is undefined between pages.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.waConsentEvent.count({ where }),
  ]);
  return {
    items: rows.map((e) => ({ ...e, evidence: decryptJson(e.evidence) })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Every tag in use, with how many contacts carry it.
 *
 * Tags are free text with no vocabulary, so "VIP", "vip" and "Vip" are three
 * different tags to Postgres — and the filter matches exactly. A segment built
 * on "VIP" silently excludes everyone an agent tagged "vip", which shows up as
 * a campaign that reached fewer people than expected and no error anywhere.
 *
 * `unnest` cannot use the GIN index on `tags`: that index answers containment
 * ("which rows have this tag?"), not enumeration ("what tags exist?"), so this
 * is a sequential scan by construction — hence the cap, and hence the 60s memo
 * in the controller. The same two tombstone predicates the contact list uses,
 * so a tag surviving only on erased or merged rows is not offered as a choice.
 */
export async function listTagVocabulary(): Promise<Array<{ tag: string; count: number }>> {
  const rows = await prisma.$queryRaw<Array<{ tag: string; count: bigint }>>(
    Prisma.sql`
      SELECT unnest("tags") AS tag, count(*)::bigint AS count
        FROM "WaContact"
       WHERE "mergedIntoId" IS NULL
         AND "phone" NOT LIKE 'erased:%'
       GROUP BY 1
       ORDER BY 2 DESC, 1 ASC
       LIMIT 500
    `
  );
  // Prisma returns bigint for count()::bigint, which does not survive JSON.
  return rows.map((r) => ({ tag: r.tag, count: Number(r.count) }));
}

/**
 * Every campaign this contact has been a recipient of, most recent first.
 *
 * The contact panel showed who they are and what the thread says, and nothing
 * about what has been SENT to them — so before writing "just following up on
 * our offer" an agent had no way to know whether three campaigns had already
 * said exactly that this month, or whether the last one bounced.
 */
export async function listContactCampaigns(contactId: string, opts: { limit?: number } = {}) {
  const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const [items, total] = await Promise.all([
    prisma.waCampaignRecipient.findMany({
      where: { contactId },
      orderBy: [{ createdAt: 'desc' }],
      take,
      select: {
        id: true,
        campaignId: true,
        status: true,
        sentAt: true,
        repliedAt: true,
        clickedAt: true,
        errorCode: true,
        campaign: { select: { id: true, name: true, status: true } },
      },
    }),
    prisma.waCampaignRecipient.count({ where: { contactId } }),
  ]);
  return { items, total };
}

/** One line of an order, as normalised at ingest. */
interface OrderProduct {
  productRetailerId: string | null;
  quantity: number;
  itemPrice: number;
  currency: string | null;
}

/**
 * Everything this contact has ordered through the catalogue.
 *
 * An ORDER message is normalised at ingest and then rendered exactly once, in
 * its own bubble, and never looked at again — so "has this customer bought from
 * us before, and what?" had no answer anywhere in the product, on the one screen
 * where an agent is deciding how much time they are worth.
 *
 * Aggregated in JS over a BOUNDED read rather than in SQL: the figures live
 * inside a jsonb payload, so a SQL sum would mean jsonb extraction across the
 * largest table in the module with no index that can serve it.
 */
export async function getContactOrders(contactId: string, opts: { limit?: number } = {}) {
  const take = Math.min(Math.max(opts.limit ?? 20, 1), 100);
  const [rows, total] = await Promise.all([
    prisma.waMessage.findMany({
      where: { contactId, type: 'ORDER', deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take,
      select: { id: true, createdAt: true, payload: true, conversationId: true },
    }),
    prisma.waMessage.count({ where: { contactId, type: 'ORDER', deletedAt: null } }),
  ]);

  const items = rows.map((r) => {
    const p = (r.payload ?? {}) as {
      products?: OrderProduct[];
      totalQuantity?: number;
      totalPrice?: number;
      currency?: string;
      note?: string | null;
    };
    return {
      id: r.id,
      conversationId: r.conversationId,
      createdAt: r.createdAt,
      totalQuantity: Number(p.totalQuantity ?? 0) || 0,
      totalPrice: Number(p.totalPrice ?? 0) || 0,
      currency: p.currency ?? '',
      note: p.note ?? null,
      productCount: Array.isArray(p.products) ? p.products.length : 0,
    };
  });

  // Summed only over what was READ, and the caller is told so — quietly
  // presenting the newest 20 orders' value as a lifetime total would be a
  // number that silently stops growing.
  const summedValue = items.reduce((n, i) => n + i.totalPrice, 0);
  return {
    items,
    total,
    summedValue,
    /** Whether `summedValue` covers every order or only the page. */
    summedAll: items.length === total,
    currency: items.find((i) => i.currency)?.currency ?? '',
  };
}

export async function getContact(id: string) {
  const c = await prisma.waContact.findUnique({ where: { id } });
  return c ? { ...c, consentEvidence: decryptJson(c.consentEvidence) } : c;
}

export async function updateContact(
  id: string,
  data: {
    name?: string | null;
    tags?: string[];
    isBlocked?: boolean;
    optInStatus?: WaOptInStatus;
    /**
     * Sparse patch: a key with `null` deletes it, keys absent are untouched.
     *
     * A whole-map replace would erase the `ctwa*` keys the inbound worker
     * writes — the click-to-WhatsApp attribution would disappear the first time
     * anyone corrected the contact's city, and nothing in the editor shows those
     * keys, so nobody could know to preserve them.
     */
    attributes?: Record<string, string | null>;
  }
) {
  const patch: Prisma.WaContactUpdateInput = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.tags !== undefined) patch.tags = { set: data.tags };
  if (data.isBlocked !== undefined) patch.isBlocked = data.isBlocked;
  // What it was, for the events this change announces (scoring, automations).
  // Read once, and only when tags or attributes are being patched.
  const cur =
    data.tags !== undefined || data.attributes !== undefined
      ? await prisma.waContact.findUnique({
          where: { id },
          select: { attributes: true, tags: true },
        })
      : null;
  // Values for contact fields take the field's type; one that does not fit is
  // refused, naming the field
  const attrPatch =
    data.attributes !== undefined
      ? (await normaliseAttributes(data.attributes, { strict: true })).patch
      : undefined;
  if (attrPatch !== undefined) {
    // Merged against the CURRENT value, so the round trip only happens when
    // attributes are actually being patched.
    const merged: Record<string, unknown> = {
      ...(((cur?.attributes as Prisma.JsonObject | null) ?? {}) as object),
    };
    for (const [k, v] of Object.entries(attrPatch)) {
      if (v === null) delete merged[k];
      else merged[k] = v;
    }
    if (Object.keys(merged).length > 30) {
      throw new AppError('At most 30 attributes per contact', 400, 'WA_ATTRIBUTES_LIMIT');
    }
    // JsonNull, not an empty object: the erase and merge paths both write
    // JsonNull for "no attributes", and an empty `{}` beside their null would
    // read as two different states for the same thing.
    patch.attributes = Object.keys(merged).length
      ? (merged as Prisma.InputJsonValue)
      : Prisma.JsonNull;
  }
  let consentEvent: WaConsentEventType | null = null;
  if (data.optInStatus !== undefined) {
    patch.optInStatus = data.optInStatus;
    if (data.optInStatus === 'OPTED_IN') {
      patch.optInAt = new Date();
      patch.optInSource = 'manual';
      // This null is the destructive write M64 is about: the row-level "Opt in"
      // button is the ONLY re-opt-in path left, and it used to delete the
      // contact's opt-out date outright, retroactively removing them from every
      // past opt-out report.
      patch.optOutAt = null;
      patch.optOutSource = null;
      consentEvent = 'OPT_IN';
    } else if (data.optInStatus === 'OPTED_OUT') {
      patch.optOutAt = new Date();
      patch.optOutSource = 'manual';
      consentEvent = 'OPT_OUT';
    }
  }
  const updated = consentEvent
    ? (
        await prisma.$transaction([
          prisma.waContact.update({ where: { id }, data: patch }),
          prisma.waConsentEvent.create({
            data: consentEventData({ contactId: id, type: consentEvent, source: 'manual' }),
          }),
        ])
      )[0]
    : await prisma.waContact.update({ where: { id }, data: patch });

  // The single-contact block toggle goes to Meta too, not just to our column.
  // Without this the drawer's "Block" switch and the bulk action meant two
  // different things: one stopped the customer messaging in, the other only
  // stopped us replying.
  if (data.isBlocked !== undefined) await syncBlockStateToMeta([id], data.isBlocked);

  // Announced after the write: scoring and automations act on what is now true
  if (cur && data.tags !== undefined) announceTagChanges(id, cur.tags, data.tags);
  if (attrPatch !== undefined) {
    announceAttributeChanges(
      id,
      (cur?.attributes as Record<string, unknown> | null) ?? null,
      attrPatch
    );
  }
  if (consentEvent === 'OPT_OUT') contactEvent('opted_out', id);
  if (consentEvent === 'OPT_IN') contactEvent('opted_in', id);
  return updated;
}

export interface ImportProgress {
  processed: number;
  created: number;
  updated: number;
  skipped: number;
  skippedOptedOut: number;
  duplicates: number;
}

export type ImportResult = ImportProgress & { total: number };

/**
 * Rows per database round trip.
 *
 * The import used to be a `for` loop doing a findUnique and then a create or an
 * update for every single row: 10,000 sequential round trips for the 5000 rows
 * the API advertises, which at any realistic Postgres latency cannot finish
 * inside a request budget (and used to be attempted inside one). A chunk is now
 * one findMany plus one transaction, so the same file costs ~50 round trips.
 *
 * 200 keeps each transaction short — a long one holds row locks that block the
 * inbound webhook worker from touching the same contacts.
 */
const IMPORT_CHUNK = 200;

/**
 * One row of an uploaded contact file.
 *
 * `attributes` is every column that is NOT phone/name/tags — city, order
 * number, appointment date, plan tier. The column existed and was documented
 * "arbitrary fields for personalization", but nothing could write it, so a
 * template variable like `{{attr.city}}` had nowhere to come from and campaigns
 * could only personalise on name and phone.
 */
export interface ImportContactRow {
  phone: string;
  name?: string;
  tags?: string[];
  /** Text as read from the file; typed by the contact fields before it is written */
  attributes?: Record<string, string | number | boolean>;
}

/**
 * Collapse repeated phone numbers within one file.
 *
 * The old row-at-a-time loop handled duplicates by accident: the second
 * occurrence simply found the row the first had created. Batched, both rows
 * would be created at once and collide on the unique phone index, so the file
 * has to be deduplicated up front. Tags union and the last non-empty name wins,
 * which is what the per-row loop effectively did.
 */
function dedupeImportRows(rows: ImportContactRow[]): {
  unique: ImportContactRow[];
  skipped: number;
  duplicates: number;
} {
  const byPhone = new Map<string, ImportContactRow>();
  let skipped = 0;
  let duplicates = 0;
  for (const row of rows) {
    const phone = normalizeWaPhone(row.phone);
    if (phone.replace(/[^\d]/g, '').length < 8) {
      skipped++;
      continue;
    }
    const existing = byPhone.get(phone);
    if (!existing) {
      byPhone.set(phone, { phone, name: row.name, tags: row.tags, attributes: row.attributes });
      continue;
    }
    duplicates++;
    byPhone.set(phone, {
      phone,
      name: row.name || existing.name,
      tags: [...new Set([...(existing.tags ?? []), ...(row.tags ?? [])])],
      // Later rows win per KEY, not per row: two lines for the same person, one
      // carrying a city and the other an order number, keep both.
      ...(existing.attributes || row.attributes
        ? { attributes: { ...existing.attributes, ...row.attributes } }
        : {}),
    });
  }
  return { unique: [...byPhone.values()], skipped, duplicates };
}

/**
 * Bulk import contacts (CSV-driven). Upserts by phone; optionally marks opted-in.
 *
 * Chunked and batched (see IMPORT_CHUNK). `onProgress` is awaited after each
 * chunk so the caller — the import worker — can publish a running count to the
 * job row the operator's modal polls.
 */
export async function importContacts(
  rows: ImportContactRow[],
  optIn: boolean,
  /**
   * Replace an existing contact's tags instead of merging into them.
   *
   * Merge is the default because the previous `{ set: row.tags }` behaviour lost
   * data silently: importing a "mumbai-leads" list wiped the "vip" and
   * "support" tags every one of those contacts already carried, with nothing in
   * the UI saying it would happen. Replacing is still occasionally what an
   * operator wants — but it has to be asked for.
   */
  replaceTags = false,
  onProgress?: (progress: ImportProgress) => void | Promise<void>
): Promise<ImportResult> {
  const { unique, skipped: invalid, duplicates } = dedupeImportRows(rows);
  const progress: ImportProgress = {
    processed: 0,
    created: 0,
    updated: 0,
    skipped: invalid,
    skippedOptedOut: 0,
    duplicates,
  };

  for (let offset = 0; offset < unique.length; offset += IMPORT_CHUNK) {
    const chunk = unique.slice(offset, offset + IMPORT_CHUNK);
    // Values for contact fields take their field's type (one that does not fit
    // is kept as written); an empty cell leaves the contact's value alone
    for (const row of chunk) {
      if (!row.attributes || Object.keys(row.attributes).length === 0) continue;
      const { patch } = await normaliseAttributes(row.attributes, { strict: false });
      row.attributes = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== null && v !== undefined)
      ) as Record<string, string | number | boolean>;
    }
    const now = new Date();
    // Consent provenance is recorded for every imported row, regardless of the
    // opt-in flag, so we can always evidence where/when the contact entered.
    const consentEvidence: Prisma.InputJsonValue = encryptJson({
      source: 'import',
      at: now.toISOString(),
      optIn,
    });
    const optInData = optIn
      ? {
          optInStatus: 'OPTED_IN' as WaOptInStatus,
          optInAt: now,
          optInSource: 'import',
          consentEvidence,
        }
      : { consentEvidence };

    const chunkPhones = chunk.map((r) => r.phone);
    const [existing, alreadySuppressed] = await Promise.all([
      prisma.waContact.findMany({
        where: { phone: { in: chunkPhones } },
        select: { id: true, phone: true, optInStatus: true, tags: true, attributes: true },
      }),
      // A supplied DNC list is routinely loaded BEFORE the contacts it covers.
      // Without this the imported rows would show as reachable until somebody
      // suppressed them a second time.
      suppressedPhonesIn(chunkPhones),
    ]);
    const byPhone = new Map(existing.map((c) => [c.phone, c]));

    const writes: Prisma.PrismaPromise<unknown>[] = [];
    /** Contacts this chunk asserts consent for, so events can name them. */
    const optInContactIds: string[] = [];
    const toCreate: Prisma.WaContactCreateManyInput[] = [];

    for (const row of chunk) {
      const match = byPhone.get(row.phone);
      if (!match) {
        toCreate.push({
          phone: row.phone,
          name: row.name ?? null,
          tags: row.tags ?? [],
          ...(alreadySuppressed.has(row.phone) ? { suppressedAt: now } : {}),
          ...(row.attributes && Object.keys(row.attributes).length
            ? { attributes: row.attributes }
            : {}),
          // A SUPPRESSED number is never created as opted in, whatever the
          // import asserts.
          //
          // The number is on the do-not-contact list — because they typed STOP,
          // or because their data was erased on request and the suppression
          // entry is the only thing that survived the row being destroyed. An
          // import is an assertion by the operator and does not outrank either.
          // Creating the row OPTED_IN with a `suppressedAt` flag beside it left
          // a record that reads as consented, and only the send-time
          // suppression check stood between that and marketing them again.
          ...(alreadySuppressed.has(row.phone) ? { optInStatus: 'UNKNOWN' as const } : optInData),
        });
        continue;
      }
      // CONSENT IS NOT UPGRADED BY RE-IMPORT.
      //
      // `optInData` used to be spread unconditionally, so re-uploading a master
      // list — a routine monthly action, with the UI checkbox defaulting to ON —
      // flipped every customer who had replied STOP back to OPTED_IN and started
      // marketing to them again. `optOutAt` was left populated, so the row read
      // "opted out at T" while being sent marketing. Opt-out writes no
      // WaSuppression row either, so nothing downstream caught it: the campaign
      // worker's consent gate reads `optInStatus` and would now pass.
      //
      // An explicit opt-out is a decision by the customer; an import is an
      // assertion by the operator, and it does not outrank one. Their consent
      // record is left completely untouched (including consentEvidence, which is
      // where the opt-out provenance lives) — only name and tags are refreshed.
      const optedOut = match.optInStatus === 'OPTED_OUT';
      if (optedOut) progress.skippedOptedOut++;
      writes.push(
        prisma.waContact.update({
          where: { id: match.id },
          data: {
            ...(row.name ? { name: row.name } : {}),
            ...(row.tags?.length
              ? {
                  tags: {
                    set: replaceTags ? row.tags : [...new Set([...match.tags, ...row.tags])],
                  },
                }
              : {}),
            // MERGED, never replaced: a "mumbai-leads" file carrying only a city
            // column must not erase the order number a previous import wrote.
            // Only the keys present in this file move.
            ...(row.attributes && Object.keys(row.attributes).length
              ? {
                  attributes: {
                    ...((match.attributes as Prisma.JsonObject | null) ?? {}),
                    ...row.attributes,
                  } as Prisma.InputJsonValue,
                }
              : {}),
            ...(optedOut ? {} : optInData),
          },
        })
      );
      if (optIn && !optedOut) optInContactIds.push(match.id);
      progress.updated++;
    }

    // createManyAndReturn, not createMany: an import that asserts consent is a
    // consent transition like any other and has to be reconstructable from the
    // event log, which needs the ids of the rows just written.
    if (toCreate.length > 0) {
      const inserted = await prisma.waContact.createManyAndReturn({
        data: toCreate,
        select: { id: true },
      });
      progress.created += inserted.length;
      if (optIn) optInContactIds.push(...inserted.map((c) => c.id));
    }
    if (optInContactIds.length > 0) {
      writes.push(
        prisma.waConsentEvent.createMany({
          data: optInContactIds.map((contactId) =>
            consentEventData({ contactId, type: 'OPT_IN', source: 'import' })
          ),
        })
      );
    }
    if (writes.length > 0) await prisma.$transaction(writes);

    progress.processed += chunk.length;
    if (onProgress) await onProgress({ ...progress });
  }

  if (progress.skippedOptedOut > 0) {
    logger.warn(
      `WhatsApp contact import: ${progress.skippedOptedOut} row(s) matched contacts who had ` +
        'explicitly opted out — their consent status was preserved, not upgraded'
    );
  }
  return { ...progress, total: rows.length };
}

/**
 * DPDP data-access (portability) bundle for a single contact — the contact row,
 * its conversations, every WaMessage, and campaign-recipient rows. Returned as a
 * downloadable JSON blob for a data-subject access request. Returns null when the
 * contact does not exist.
 */
/** Rows read per page of a streamed DSAR bundle. Deliberately smaller than the
 * CSV export's page: a DSAR page carries whole message rows, not flat columns. */
const DSAR_PAGE_SIZE = 500;
/** Media rows deleted from R2 per page during an erasure. */
const ERASE_MEDIA_PAGE_SIZE = 500;

/**
 * One section of the bundle, read in pages so no single query has to hold a
 * contact's entire history.
 *
 * Keyset by VALUE on `(createdAt, id)` rather than Prisma's `cursor` + `skip`:
 * the cursor row is not guaranteed to still satisfy the predicate on the next
 * page (the erasure path scrubs rows while an export could be running), and a
 * stale cursor silently drops a row per page.
 */
const keysetAfter = (after: { at: Date; id: string } | null) =>
  after
    ? { OR: [{ createdAt: { gt: after.at } }, { createdAt: after.at, id: { gt: after.id } }] }
    : {};

async function* pageByCreatedAt<T extends { id: string; createdAt: Date }>(
  read: (keyset: ReturnType<typeof keysetAfter>, take: number) => Promise<T[]>,
  pageSize = DSAR_PAGE_SIZE
): AsyncGenerator<T[]> {
  let after: { at: Date; id: string } | null = null;
  for (;;) {
    const page = await read(keysetAfter(after), pageSize);
    if (page.length === 0) return;
    yield page;
    if (page.length < pageSize) return;
    const last = page[page.length - 1];
    after = { at: last.createdAt, id: last.id };
  }
}

/**
 * DPDP data-access (portability) bundle for a single contact — the contact row,
 * its conversations, every WaMessage, and campaign-recipient rows. Returns null
 * when the contact does not exist.
 *
 * Returned as a header plus a list of PAGED sections rather than one object: a
 * heavy contact's message history is the largest thing this system can be asked
 * to serialise, and building it as a single array put every row (payload jsonb
 * included) in the heap at once and spent the request's whole 30s budget before
 * the subject received a byte. The caller writes each page out as it arrives.
 */
export async function exportContactData(contactId: string) {
  const contact = await prisma.waContact.findUnique({ where: { id: contactId } });
  if (!contact) return null;

  // Conversation ids are needed up front for the two sections keyed on them.
  // There is one conversation per (channel, contact), so this list is bounded by
  // the number of connected numbers — unlike everything below it.
  const conversations = await prisma.waConversation.findMany({
    where: { contactId },
    orderBy: { createdAt: 'asc' },
  });
  const convIds = conversations.map((c) => c.id);

  const sections: Array<{ key: string; pages: AsyncGenerator<unknown[]> }> = [
    {
      key: 'messages',
      pages: pageByCreatedAt((keyset, take) =>
        prisma.waMessage.findMany({
          where: { contactId, ...keyset },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take,
        })
      ),
    },
    {
      key: 'campaignRecipients',
      pages: pageByCreatedAt((keyset, take) =>
        prisma.waCampaignRecipient.findMany({
          where: { contactId, ...keyset },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take,
        })
      ),
    },
    // Both of these are scrubbed by eraseContactData, so a portability bundle
    // that omitted them promised less than the erasure deleted — the two halves
    // of the same right disagreed about what data is held.
    {
      key: 'linkClicks',
      pages: pageByCreatedAt((keyset, take) =>
        prisma.waLinkClick.findMany({
          where: { contactId, ...keyset },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take,
        })
      ),
    },
    {
      key: 'conversions',
      pages: pageByCreatedAt((keyset, take) =>
        prisma.waConversion.findMany({
          where: { contactId, ...keyset },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take,
        })
      ),
    },
    {
      key: 'consentEvents',
      pages: (async function* () {
        for await (const page of pageByCreatedAt((keyset, take) =>
          prisma.waConsentEvent.findMany({
            where: { contactId, ...keyset },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take,
          })
        )) {
          // The consent history is the subject's own record of when they joined
          // and left; decrypted like consentEvidence below so the bundle is
          // readable rather than a column of ciphertext.
          yield page.map((e) => ({ ...e, evidence: decryptJson(e.evidence) }));
        }
      })(),
    },
    {
      key: 'notes',
      pages: (async function* () {
        for await (const page of pageByCreatedAt((keyset, take) =>
          convIds.length
            ? prisma.waConversationNote.findMany({
                where: { conversationId: { in: convIds }, ...keyset },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                take,
              })
            : Promise.resolve([])
        )) {
          // Note bodies are AES-encrypted at rest, exactly like consentEvidence
          // above. Shipped raw, the portability bundle handed the data subject
          // an `iv:tag:ciphertext` blob where the operator's commentary about
          // them should have been — which satisfies neither the request nor the
          // regulation it exists to answer.
          //
          // `decryptField` passes legacy plaintext rows through unchanged, the
          // same guarantee the notes service relies on when reading them.
          yield page.map((n) => ({ ...n, body: decryptField(n.body) }));
        }
      })(),
    },
    {
      key: 'scheduledMessages',
      pages: pageByCreatedAt((keyset, take) =>
        convIds.length
          ? prisma.waScheduledMessage.findMany({
              where: { conversationId: { in: convIds }, ...keyset },
              orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
              take,
            })
          : Promise.resolve([])
      ),
    },
    {
      // What they entered in WhatsApp Flows: their own data, so theirs to have.
      // Keyed on submittedAt (the row has no createdAt), and without our flow
      // token, which is a correlation id of ours rather than anything about them.
      key: 'flowResponses',
      pages: (async function* () {
        let after: { at: Date; id: string } | null = null;
        for (;;) {
          const page = await prisma.waFlowResponse.findMany({
            where: {
              contactId,
              ...(after
                ? {
                    OR: [
                      { submittedAt: { gt: after.at } },
                      { submittedAt: after.at, id: { gt: after.id } },
                    ],
                  }
                : {}),
            },
            orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
            take: DSAR_PAGE_SIZE,
          });
          if (page.length === 0) return;
          yield page.map(({ flowToken: _token, ...row }) => row);
          if (page.length < DSAR_PAGE_SIZE) return;
          // Typed, or `after` (read by the query above) is inferred from itself
          const last: { submittedAt: Date; id: string } = page[page.length - 1];
          after = { at: last.submittedAt, id: last.id };
        }
      })(),
    },
  ];

  return {
    // Every other read path in this file decrypts consentEvidence; this one did
    // not, so the DSAR download handed the subject an `iv:tag:ciphertext` blob
    // exactly where their consent record should have been.
    contact: { ...contact, consentEvidence: decryptJson(contact.consentEvidence) },
    conversations,
    sections,
  };
}

/** A stored template payload's carousel card media ids (`values.carouselCards[].headerMediaId`) */
function templateCardMediaIds(payload: Prisma.JsonValue): string[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const values = (payload as Prisma.JsonObject).values;
  if (!values || typeof values !== 'object' || Array.isArray(values)) return [];
  const cards = (values as Prisma.JsonObject).carouselCards;
  if (!Array.isArray(cards)) return [];
  const ids: string[] = [];
  for (const card of cards) {
    if (!card || typeof card !== 'object' || Array.isArray(card)) continue;
    const id = (card as Prisma.JsonObject).headerMediaId;
    if (typeof id === 'string' && id) ids.push(id);
  }
  return ids;
}

/**
 * Erasure step (a2): delete our shared copies of template media that only this
 * contact's messages carried. Returns the number of R2 objects deleted.
 *
 * A template's header can be a file made for one person (their offer letter,
 * their invoice), and the send keeps a copy of it (archiveSentTemplateMedia) on
 * a WaMediaArchive row that no message names, so the media scrub in (a) never
 * reaches it, and with no retention window nothing else ever would. A copy that
 * other contacts' messages carry too (a campaign's banner) is the business's
 * own material and stays for them. Exported for its tests.
 */
export async function eraseContactTemplateMediaCopies(contactId: string): Promise<number> {
  const ids = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const rows: Array<{ id: string; mediaId: string | null; payload: Prisma.JsonValue }> =
      await prisma.waMessage.findMany({
        where: { contactId, type: 'TEMPLATE', ...(after ? { id: { gt: after } } : {}) },
        select: { id: true, mediaId: true, payload: true },
        orderBy: { id: 'asc' },
        take: ERASE_MEDIA_PAGE_SIZE,
      });
    if (rows.length === 0) break;
    for (const row of rows) {
      // An uploaded header is mirrored onto the row; a card's sits in the payload
      if (row.mediaId) ids.add(row.mediaId);
      for (const id of templateCardMediaIds(row.payload)) ids.add(id);
    }
    if (rows.length < ERASE_MEDIA_PAGE_SIZE) break;
    after = rows[rows.length - 1].id;
  }
  if (ids.size === 0) return 0;

  const copies = await prisma.waMediaArchive.findMany({
    where: { mediaId: { in: [...ids] } },
    select: { mediaId: true, mediaUrl: true, mediaThumbUrl: true },
  });
  let deleted = 0;
  for (const copy of copies) {
    const carriedElsewhere =
      (await prisma.waMessage.findFirst({
        where: { mediaId: copy.mediaId, contactId: { not: contactId } },
        select: { id: true },
      })) ??
      (await prisma.waMessage.findFirst({
        where: {
          contactId: { not: contactId },
          type: 'TEMPLATE',
          payload: {
            path: ['values', 'carouselCards'],
            array_contains: [{ headerMediaId: copy.mediaId }],
          },
        },
        select: { id: true },
      }));
    if (carriedElsewhere) continue;
    for (const key of [copy.mediaUrl, copy.mediaThumbUrl]) {
      if (!key) continue;
      try {
        await deleteFileFromR2(key);
        deleted++;
      } catch {
        // R2 not configured or object already gone — the row goes either way.
      }
    }
    await prisma.waMediaArchive.deleteMany({ where: { mediaId: copy.mediaId } });
  }
  return deleted;
}

/**
 * DPDP right-to-erasure for a single contact. Anonymizes + deletes PII but keeps
 * a tombstone row so audit / billing history survives:
 *  - best-effort deletes every archived media object from R2, and our copy of
 *    any template media that only this contact's messages carried,
 *  - scrubs message bodies/payloads/media references,
 *  - clears conversation last-message previews,
 *  - anonymizes the contact row and permanently blocks re-contact (the phone is
 *    rewritten to a non-dialable `erased:<id>` sentinel so the @unique still holds).
 * Returns a summary of what was scrubbed.
 */
export async function eraseContactData(
  contactId: string
): Promise<{ messagesScrubbed: number; mediaDeleted: number; eventsDeleted: number }> {
  // Capture the identifiers BEFORE (d) rewrites `phone` to the erased sentinel —
  // they are what the raw webhook payloads are matched on further down.
  const before = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { phone: true, waId: true, waUserId: true },
  });

  // (a) Best-effort delete every archived media object from R2. `mediaUrl` holds
  // the R2 object key (see archiveInboundMedia / streamMedia).
  //
  // Paged: this used to read every media row for the contact in one findMany and
  // then delete them one at a time, so a contact who had sent thousands of files
  // put the whole list in memory before the first object was removed — on the one
  // request path that must not fall over half-applied, because a partial erasure
  // leaves the customer's photos in the bucket with nothing left pointing at them
  // (the row is scrubbed below either way, which is what makes the object
  // unreachable by every other deleter).
  let mediaDeleted = 0;
  let mediaAfter: string | null = null;
  for (;;) {
    // BOTH R2 keys. A photo archived from this contact produces two objects: the
    // original under `mediaUrl` and a 320px derivative under `mediaThumbUrl`,
    // written by the media worker for every ordinary image mime. Only the first
    // was ever deleted, so an erasure left a readable copy of every photo the
    // data subject sent sitting in the bucket — and because the row went on
    // NAMING it, the nightly orphan reaper counted it as live and could never
    // reclaim it either. The retention prune has always deleted both; that
    // reasoning was simply never carried into the erasure path.
    const mediaRows: Array<{ id: string; mediaUrl: string | null; mediaThumbUrl: string | null }> =
      await prisma.waMessage.findMany({
        where: {
          contactId,
          OR: [{ mediaUrl: { not: null } }, { mediaThumbUrl: { not: null } }],
          ...(mediaAfter ? { id: { gt: mediaAfter } } : {}),
        },
        select: { id: true, mediaUrl: true, mediaThumbUrl: true },
        // Keyed on the primary key, not createdAt: the scrub below clears
        // `mediaUrl`, so a time-ordered walk would be paging a predicate its own
        // side effects are emptying underneath it.
        orderBy: { id: 'asc' },
        take: ERASE_MEDIA_PAGE_SIZE,
      });
    if (mediaRows.length === 0) break;
    for (const row of mediaRows) {
      for (const key of [row.mediaUrl, row.mediaThumbUrl]) {
        if (!key) continue;
        try {
          await deleteFileFromR2(key);
          mediaDeleted++;
        } catch {
          // R2 not configured or object already gone — keep scrubbing the DB.
        }
      }
    }
    if (mediaRows.length < ERASE_MEDIA_PAGE_SIZE) break;
    mediaAfter = mediaRows[mediaRows.length - 1].id;
  }

  // (a2) Our shared copies of template media that only this contact's messages
  // carried. Before (b): they are found through the mediaId and payload it clears.
  mediaDeleted += await eraseContactTemplateMediaCopies(contactId);

  // (b) Scrub message PII (body, payload, media references).
  const scrubbed = await prisma.waMessage.updateMany({
    where: { contactId },
    data: {
      text: null,
      payload: Prisma.JsonNull,
      mediaUrl: null,
      // Cleared with the rest, or the row goes on naming an object that has just
      // been deleted — which is also what made the orphan reaper treat the
      // thumbnail as live and refuse to reclaim it.
      mediaThumbUrl: null,
      mediaId: null,
      // An edited message keeps its earlier wording here: the customer's own
      // words as much as the current text is.
      editHistory: Prisma.JsonNull,
    },
  });

  // (c) Clear the conversation fields that copy something about this person:
  // the last-message preview, and `identityHash` — Meta's hash of their WhatsApp
  // identity key, which is an identifier for the same human under a different
  // name and has no purpose once the thread is a tombstone.
  await prisma.waConversation.updateMany({
    where: { contactId },
    data: { lastMessagePreview: null, identityHash: null },
  });

  // (d) Anonymize the contact tombstone + block any future contact. Rewriting the
  // phone to a `erased:<id>` sentinel keeps the @unique constraint satisfied and
  // guarantees the original number can never be matched/re-contacted again.
  const erased = await prisma.waContact.update({
    where: { id: contactId },
    data: {
      name: null,
      // The customer's own WhatsApp display name identifies them as much as the
      // operator's label does
      profileName: null,
      waId: null,
      waUserId: null,
      waParentUserId: null,
      waUsername: null,
      attributes: Prisma.JsonNull,
      consentEvidence: Prisma.JsonNull,
      optInStatus: 'OPTED_OUT',
      optOutAt: new Date(),
      optOutSource: 'erasure',
      ctwaSourceId: null,
      ctwaSourceType: null,
      ctwaHeadline: null,
      ctwaClid: null,
      isBlocked: true,
      phone: `erased:${contactId}`,
    },
  });

  // Propagate the opt-out to the linked platform User's WhatsApp consent flag.
  if (erased.userId) {
    await disableUserWhatsappConsent(erased.userId).catch(() => {});
  }

  // (d1) A do-not-contact record that OUTLIVES the contact row.
  //
  // Erasure destroys everything that identified this person, including the
  // consent state — so the next CSV import carrying their number recreated them
  // as a fresh contact, opted in by column default, and the erasure was undone
  // by an operator who had no way to know. Retaining a suppression entry after
  // an erasure request is the standard DPDP/GDPR exception precisely because it
  // is the only mechanism that can survive the record being destroyed.
  //
  // Written from `before.phone`, captured at the top of this function for the
  // same reason: `phone` has just become the erased sentinel.
  if (before?.phone && !before.phone.startsWith('erased:')) {
    await prisma.waSuppression
      .upsert({
        where: { phone: before.phone },
        create: {
          phone: before.phone,
          createdBy: 'erasure',
          reason: 'Right-to-erasure request — do not re-import or contact',
        },
        // An existing entry already blocks them; only the provenance is worth
        // correcting, so a STOP that predates the erasure is not overwritten
        // with a weaker reason.
        update: { createdBy: 'erasure' },
      })
      .catch(() => {
        // Never fail the erasure over the tombstone: the destruction is the
        // legal obligation, this is the belt-and-braces on top of it.
      });
  }
  // The same for a customer Meta identifies by user ID, who may never have
  // shared a number: without it their next message recreated them as a fresh,
  // opted-in contact.
  if (before?.waUserId) {
    const key = bsuidSuppressionKey(before.waUserId);
    await prisma.waSuppression
      .upsert({
        where: { phone: key },
        create: {
          phone: key,
          createdBy: 'erasure',
          reason: 'Right-to-erasure request — do not re-import or contact',
        },
        update: { createdBy: 'erasure' },
      })
      .catch(() => {});
  }

  // (d2) Consent history. The EVENTS stay — they are the audit trail that proves
  // the erasure happened and keep the aggregate opt-out trend honest — but their
  // `evidence` blobs hold the customer's own message text and must go with the
  // rest of the PII. The suppression itself is appended as a normal event.
  await prisma.waConsentEvent.updateMany({
    where: { contactId },
    data: { evidence: Prisma.JsonNull },
  });
  await prisma.waConsentEvent.create({
    data: consentEventData({ contactId, type: 'OPT_OUT', source: 'erasure' }),
  });

  // (e) The raw webhook envelopes. WaWebhookEvent.payload holds a verbatim
  // second copy of everything this person sent — their number, their message
  // text, media ids — and was only ever removed by the daily prune on a fixed
  // 14-day TTL. An erasure request that leaves the data readable for another
  // fortnight is not an erasure. REDACT, do not DELETE.
  //
  // Meta batches many senders into a single webhook POST, and the whole envelope
  // is persisted as ONE WaWebhookEvent row. Deleting every row whose payload
  // merely CONTAINS this person's digits therefore destroyed unrelated customers'
  // inbound messages as collateral — rows that may not have been processed yet,
  // since the recovery cron re-enqueues anything with a null processedAt.
  //
  // Overwriting the digits in place removes exactly this person from the envelope
  // and leaves every other sender in that batch intact. `replace()` on the JSON
  // text is deliberate: the number appears in several places inside the envelope
  // (contacts[].wa_id, messages[].from, statuses[].recipient_id) and a targeted
  // path update would miss whichever shape a given event type used.
  //
  // FOUND by the indexed `phones` column, not by `payload::text LIKE '%digits%'`.
  // That predicate cast a jsonb column to text for every row of the fastest-
  // growing table in the schema and then matched it with a leading wildcard, so
  // on a populated database it did not merely run slowly — it hit the 30s
  // statement timeout and threw, after the operator had already been told the
  // erasure succeeded. `phones` is written at ingest (utils/webhook-phone-index)
  // and carries a GIN index, so this is now a containment lookup.
  //
  // The number is stripped from `phones` in the same statement: that column is
  // itself a copy of the identifier being erased, and leaving it behind would
  // keep the person findable by exactly the key we just built.
  let eventsDeleted = 0;
  for (const needle of [before?.phone, before?.waId].filter(Boolean) as string[]) {
    // Meta sends bare digits (no +), so match on the digits.
    const digits = needle.replace(/[^\d]/g, '');
    if (!digits) continue;
    // NOT swallowed. A silent catch here reported the erasure as complete when the
    // statement had actually hit the 30s timeout, so the operator told a data
    // subject their data was gone while it was still readable.
    const res = await prisma.$executeRaw`
      UPDATE "WaWebhookEvent"
         SET "payload" = replace("payload"::text, ${digits}, '[erased]')::jsonb,
             "phones" = array_remove("phones", ${digits})
       WHERE "phones" && ARRAY[${digits}]::text[]
    `;
    eventsDeleted += Number(res) || 0;
  }

  // (f) Operator notes about this person — free text, indefinitely retained.
  await prisma.waConversationNote
    .deleteMany({ where: { conversation: { contactId } } })
    .catch(() => ({ count: 0 }));

  // (g) Click telemetry: keep the click (it is campaign analytics) but drop the
  // identifiers attached to it.
  await prisma.waLinkClick
    .updateMany({ where: { contactId }, data: { ip: null, userAgent: null } })
    .catch(() => ({ count: 0 }));

  // (g2) Campaign personalisation. `variables` holds the RESOLVED values —
  // literally the contact’s name and phone, copied per recipient at materialize
  // time (resolveVars in whatsapp-campaign.service.ts). Erasure scrubbed messages,
  // conversations and notes but walked straight past this, so the identifiers it
  // was supposed to destroy survived in every campaign the contact was ever in.
  await prisma.waCampaignRecipient
    .updateMany({ where: { contactId }, data: { variables: Prisma.JsonNull } })
    .catch(() => ({ count: 0 }));

  // (g3) Queued sends to a now-tombstoned number. Cancelling is part of the
  // erasure, not housekeeping: leaving them PENDING means a scheduled message
  // fires at a person who asked to be forgotten.
  // The conversations are resolved first because the scrub targets PENDING rows
  // only — the relation cascades on DELETE, which erasure deliberately is not.
  // They survive erasure (step (c) only clears their preview text), so this
  // lookup is reliable at this point.
  const convRows = await prisma.waConversation
    .findMany({ where: { contactId }, select: { id: true } })
    .catch(() => [] as Array<{ id: string }>);
  if (convRows.length > 0) {
    const pending = await prisma.waScheduledMessage
      .findMany({
        where: { conversationId: { in: convRows.map((c) => c.id) }, status: 'PENDING' },
        select: { id: true, mediaKey: true, fileKeys: true },
      })
      .catch(() => [] as Array<{ id: string; mediaKey: string | null; fileKeys: string[] }>);
    if (pending.length > 0) {
      await prisma.waScheduledMessage
        .updateMany({
          where: { id: { in: pending.map((r) => r.id) }, status: 'PENDING' },
          // bodyParams and templateParams hold the resolved personalisation for a
          // scheduled TEMPLATE send (the contact's own name and phone, a coupon
          // made for them), and a caption is free text written to them, so all
          // are scrubbed alongside the text. The files are deleted below; a
          // cancelled row that still named them would keep them for good.
          data: {
            text: null,
            caption: null,
            bodyParams: Prisma.JsonNull,
            templateParams: Prisma.JsonNull,
            mediaKey: null,
            fileKeys: [],
            status: 'CANCELLED',
          },
        })
        .catch(() => ({ count: 0 }));
      // A file meant for them: their invoice, their offer's image. Nothing will
      // send it now, and the nightly sweep only deletes files no row names.
      const keys = pending.flatMap((r) => [r.mediaKey, ...(r.fileKeys ?? [])]);
      for (const key of keys) {
        if (!key) continue;
        await deleteFileFromR2(key).catch((e: unknown) => {
          logger.warn(`Erasure could not delete scheduled WhatsApp file ${key}: ${String(e)}`);
        });
      }
    }
  }
  // (g4) What they typed into WhatsApp Flows: names, emails, numbers, free text,
  // shown whole on the Flows submissions page and kept with no TTL. A submission
  // stripped of its answers says nothing, so the rows go. NOT swallowed: an
  // erasure that leaves these readable must not report success.
  await prisma.waFlowResponse.deleteMany({ where: { contactId } });

  // (g5) Conversions still waiting to be reported to Meta's Conversions API. The
  // sale itself is the business's record and stays; the report goes, because it
  // would carry the person's ad click id or hashed number to Meta after they
  // asked to be forgotten (the sender also refuses an erased contact). Not
  // swallowed, like (g4).
  await prisma.waConversion.updateMany({
    where: { contactId, metaStatus: { in: ['PENDING', 'SENDING'] } },
    data: { metaStatus: 'SKIPPED', metaError: 'The contact asked to be erased' },
  });

  // (h) Webhook delivery payloads that carried this contact's phone/text out to
  // a subscriber. The retention prune drops these on a TTL; erasure cannot wait
  // for it.
  for (const needle of [before?.phone, before?.waId].filter(Boolean) as string[]) {
    // Same treatment as the inbound envelopes above: found by the indexed
    // `phones` column, redacted in place rather than deleted so a delivery
    // payload that referenced several contacts does not lose the others, and a
    // failure propagates instead of reporting an erasure that never happened.
    // Matched on digits rather than the stored '+' form, because that is what
    // `phones` holds and a subscriber payload may carry the number either way.
    const digits = needle.replace(/[^\d]/g, '');
    if (!digits) continue;
    await prisma.$executeRaw`
      UPDATE "WebhookDelivery"
         SET "payload" = replace("payload"::text, ${digits}, '[erased]')::jsonb,
             "phones" = array_remove("phones", ${digits})
       WHERE "phones" && ARRAY[${digits}]::text[]
    `;
  }

  return { messagesScrubbed: scrubbed.count, mediaDeleted, eventsDeleted };
}

/**
 * Remember that Meta deliberately refused a marketing message to this contact.
 *
 * Called from BOTH failure paths -- the synchronous send result and the async
 * status webhook -- because a 131049 can arrive either way, and a refusal that
 * only one path recorded would leave the cooldown half-enforced.
 */
/* ── Duplicate detection + merge ────────────────────────────────────────── */

/** Duplicate groups returned per report — bounded so the page stays usable. */
const DUPLICATE_GROUP_LIMIT = 200;

/** One contact inside a possible-duplicate group. */
export interface WaDuplicateContact {
  id: string;
  phone: string;
  name: string | null;
  optInStatus: WaOptInStatus;
  tags: string[];
  lastInboundAt: Date | null;
  createdAt: Date;
  /** Messages held by this row — the operator's cue for which one to keep. */
  messageCount: number;
}

/** Contacts that look like the same person, keyed on their last nine digits. */
export interface WaDuplicateGroup {
  /** The trailing nine digits every member shares. */
  key: string;
  contacts: WaDuplicateContact[];
}

/**
 * Contacts that are probably the same human, grouped on the last nine digits of
 * their number.
 *
 * `phone` is the sole identity here, and the normalisation rules themselves
 * manufacture near-duplicates: a number stored before DEFAULT_COUNTRY_CODE
 * prefixing existed, or an inbound `waId` that differs from the stored `phone`,
 * produce two rows that each hold real conversation history and each carry their
 * own consent state. Nothing surfaced that at all, so an opt-out honoured on one
 * row was ignored on the other with no report able to show it.
 *
 * Nine digits is the longest suffix every national format shares, so it matches
 * "+919876543210" with "+9876543210" without collapsing genuinely different
 * numbers that merely share a shorter tail.
 *
 * SCALE: this scans WaContact twice (once to key it, once to pick the groups)
 * and there is no functional index on the expression, so it is an operator-run
 * report rather than something to poll. The group count is capped, so the
 * RESULT is bounded even when the scan is not.
 */
export async function findDuplicateContacts(
  limit = DUPLICATE_GROUP_LIMIT
): Promise<WaDuplicateGroup[]> {
  const groupLimit = Math.min(1000, Math.max(1, limit));
  const rows = await prisma.$queryRaw<
    Array<{
      key: string;
      id: string;
      phone: string;
      name: string | null;
      optInStatus: WaOptInStatus;
      tags: string[];
      lastInboundAt: Date | null;
      createdAt: Date;
    }>
  >(Prisma.sql`
    WITH keyed AS (
      SELECT
        right(regexp_replace("phone", '[^0-9]', '', 'g'), 9) AS key,
        "id", "phone", "name", "optInStatus", "tags", "lastInboundAt", "createdAt"
      FROM "WaContact"
      -- Erasure and merge tombstones are not people; both rewrite the phone to a
      -- sentinel that would otherwise key into its own bogus group.
      WHERE "mergedIntoId" IS NULL
        AND "phone" NOT LIKE 'erased:%'
        AND "phone" NOT LIKE 'merged:%'
        AND length(regexp_replace("phone", '[^0-9]', '', 'g')) >= 9
    ),
    dupes AS (
      SELECT key FROM keyed GROUP BY key HAVING count(*) > 1 ORDER BY key LIMIT ${groupLimit}
    )
    SELECT k.* FROM keyed k JOIN dupes d ON d.key = k.key
    ORDER BY k.key ASC, k."createdAt" ASC
  `);
  if (rows.length === 0) return [];

  // One grouped count for every candidate rather than a count per row: a report
  // of 200 groups would otherwise be 400+ sequential round-trips.
  const counts = await prisma.waMessage.groupBy({
    by: ['contactId'],
    where: { contactId: { in: rows.map((r) => r.id) } },
    _count: { _all: true },
  });
  const countById = new Map(counts.map((c) => [c.contactId, c._count._all]));

  const groups = new Map<string, WaDuplicateGroup>();
  for (const row of rows) {
    const group = groups.get(row.key) ?? { key: row.key, contacts: [] };
    group.contacts.push({
      id: row.id,
      phone: row.phone,
      name: row.name,
      optInStatus: row.optInStatus,
      tags: row.tags,
      lastInboundAt: row.lastInboundAt,
      createdAt: row.createdAt,
      messageCount: countById.get(row.id) ?? 0,
    });
    groups.set(row.key, group);
  }
  return [...groups.values()];
}

/** What a merge moved, so the console can say more than "done". */
export interface WaMergeResult {
  survivorId: string;
  mergedId: string;
  conversationsMoved: number;
  conversationsFolded: number;
  messagesMoved: number;
  campaignRecipientsMoved: number;
  campaignRecipientsDropped: number;
  /** True when the survivor came out OPTED_OUT because the loser was. */
  consentTightened: boolean;
}

/** The later of two nullable timestamps. */
function laterOf(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/** The earlier of two nullable timestamps. */
function earlierOf(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() <= b.getTime() ? a : b;
}

/**
 * Fold one contact into another: the survivor ends up holding every
 * conversation, message, recipient row, click, conversion and consent event, and
 * the loser becomes a tombstone pointing at it.
 *
 * CONSENT IS TIGHTENED, NEVER RELAXED. A person split across two rows can be
 * OPTED_OUT on one and OPTED_IN on the other, which is exactly how an opt-out
 * request gets honoured for one number and ignored for the other — so an opt-out
 * on either side wins, and a do-not-contact entry on either phone is applied to
 * the survivor's phone too. The transition is written to the append-only consent
 * log when it changes anything, so the opt-out trend stays honest.
 *
 * NOT one transaction. A contact with years of history moves more rows than a 5s
 * interactive transaction can carry, so the steps run in an order that is safe to
 * interrupt: everything is REPOINTED first and the loser is tombstoned LAST,
 * which means a crash halfway leaves both rows present and the same call finishes
 * the job when it is retried.
 */
/**
 * How far a campaign recipient got. Mirrors `RECIP_RANK` in the campaign
 * service; duplicated rather than imported because that module imports this one.
 */
const RECIPIENT_PROGRESS: Record<string, number> = {
  PENDING: 0,
  SKIPPED: 1,
  FAILED: 1,
  SENT: 2,
  DELIVERED: 3,
  READ: 4,
};

export async function mergeContacts(
  survivorId: string,
  loserId: string,
  performedBy?: string | null
): Promise<WaMergeResult> {
  if (survivorId === loserId) {
    throw new AppError('A contact cannot be merged into itself', 400, 'WA_MERGE_SAME_CONTACT');
  }
  const [survivor, loser] = await Promise.all([
    prisma.waContact.findUnique({ where: { id: survivorId } }),
    prisma.waContact.findUnique({ where: { id: loserId } }),
  ]);
  if (!survivor || !loser) throw new AppError('Contact not found', 404, 'WA_CONTACT_NOT_FOUND');
  for (const c of [survivor, loser]) {
    if (c.mergedIntoId) {
      throw new AppError(
        'That contact has already been merged into another one',
        409,
        'WA_CONTACT_ALREADY_MERGED'
      );
    }
    if (c.phone?.startsWith('erased:')) {
      throw new AppError(
        'An erased contact cannot be merged — its data has already been destroyed',
        409,
        'WA_CONTACT_ERASED'
      );
    }
  }

  const now = new Date();

  // (a) Conversations. WaConversation is @@unique([channelId, contactId]), so a
  // thread can only be repointed when the survivor has none on that number;
  // where both rows talked to us on the SAME number the two threads are folded
  // into one instead, which is the whole point of the merge.
  const [survivorConvs, loserConvs] = await Promise.all([
    prisma.waConversation.findMany({
      where: { contactId: survivorId },
      select: { id: true, channelId: true },
    }),
    prisma.waConversation.findMany({
      where: { contactId: loserId },
      select: { id: true, channelId: true },
    }),
  ]);
  const survivorByChannel = new Map(survivorConvs.map((c) => [c.channelId, c.id]));
  let conversationsMoved = 0;
  let conversationsFolded = 0;
  const foldedInto = new Set<string>();
  for (const conv of loserConvs) {
    const target = survivorByChannel.get(conv.channelId);
    if (!target) {
      await prisma.waConversation.update({
        where: { id: conv.id },
        data: { contactId: survivorId },
      });
      survivorByChannel.set(conv.channelId, conv.id);
      conversationsMoved += 1;
      continue;
    }
    // Move everything hanging off the thread BEFORE deleting it: WaMessage,
    // WaConversationNote and WaScheduledMessage all cascade from WaConversation,
    // so deleting first would destroy the history this merge exists to preserve.
    await prisma.waMessage.updateMany({
      where: { conversationId: conv.id },
      data: { conversationId: target, contactId: survivorId },
    });
    await prisma.waConversationNote.updateMany({
      where: { conversationId: conv.id },
      data: { conversationId: target },
    });
    await prisma.waScheduledMessage.updateMany({
      where: { conversationId: conv.id },
      data: { conversationId: target },
    });
    // Flow submissions name their thread by a bare id (no relation, so nothing
    // cascades): left behind, their "Open chat" would lead to a deleted thread
    await prisma.waFlowResponse.updateMany({
      where: { conversationId: conv.id },
      data: { conversationId: target, contactId: survivorId },
    });
    await prisma.waConversation.delete({ where: { id: conv.id } });
    foldedInto.add(target);
    conversationsFolded += 1;
  }

  // The surviving thread's denormalised preview now describes the wrong set of
  // messages. Recomputed from the messages themselves rather than left stale:
  // the inbox sorts on lastMessageAt, so a folded thread would otherwise sit at
  // the wrong place in the queue showing a preview from before the merge.
  for (const conversationId of foldedInto) {
    const last = await prisma.waMessage.findFirst({
      where: { conversationId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, text: true },
    });
    await prisma.waConversation.update({
      where: { id: conversationId },
      data: {
        lastMessageAt: last?.createdAt ?? null,
        lastMessagePreview: last?.text ? last.text.slice(0, 200) : null,
      },
    });
  }

  // (b) Everything else keyed on the contact. The blanket message pass catches
  // the rows on threads that were merely REPOINTED above, whose contactId the
  // conversation move does not touch.
  const messagesMoved = (
    await prisma.waMessage.updateMany({
      where: { contactId: loserId },
      data: { contactId: survivorId },
    })
  ).count;

  // WaCampaignRecipient is @@unique([campaignId, contactId]), so where both
  // contacts were in the same campaign exactly one row can survive.
  //
  // Chosen by PROGRESS, not by which contact won the merge. Keeping the
  // survivor's row unconditionally deleted the one that had actually been sent
  // whenever the LOSER was the recipient Meta delivered to — taking its `wamid`
  // with it, so the delivery and read receipts still arriving for that message
  // could never be reconciled, and the campaign under-reported its own sends
  // for good. A merge during a running campaign is exactly when this happens.
  const [loserRecipients, survivorRecipients] = await Promise.all([
    prisma.waCampaignRecipient.findMany({
      where: { contactId: loserId },
      select: { id: true, campaignId: true, status: true, wamid: true },
    }),
    prisma.waCampaignRecipient.findMany({
      where: { contactId: survivorId },
      select: { id: true, campaignId: true, status: true, wamid: true },
    }),
  ]);
  /** Higher = further along. A row with a wamid always outranks one without. */
  const progress = (r: { status: string; wamid: string | null }) =>
    (r.wamid ? 10 : 0) + (RECIPIENT_PROGRESS[r.status] ?? 0);

  const survivorByCampaign = new Map(survivorRecipients.map((r) => [r.campaignId, r]));
  const movableIds: string[] = [];
  const droppableIds: string[] = [];
  for (const loser of loserRecipients) {
    const rival = survivorByCampaign.get(loser.campaignId);
    if (!rival) {
      movableIds.push(loser.id);
      continue;
    }
    if (progress(loser) > progress(rival)) {
      // The loser's row is the one that was actually sent. Drop the survivor's
      // and repoint this one, so the wamid — and every receipt keyed to it —
      // stays attached to the campaign.
      droppableIds.push(rival.id);
      movableIds.push(loser.id);
    } else {
      droppableIds.push(loser.id);
    }
  }
  // Deleted BEFORE the repoint, or the unique constraint rejects it.
  if (droppableIds.length) {
    await prisma.waCampaignRecipient.deleteMany({ where: { id: { in: droppableIds } } });
  }
  if (movableIds.length) {
    await prisma.waCampaignRecipient.updateMany({
      where: { id: { in: movableIds } },
      data: { contactId: survivorId },
    });
  }

  await prisma.waLinkClick.updateMany({
    where: { contactId: loserId },
    data: { contactId: survivorId },
  });
  await prisma.waConversion.updateMany({
    where: { contactId: loserId },
    data: { contactId: survivorId },
  });
  await prisma.waConsentEvent.updateMany({
    where: { contactId: loserId },
    data: { contactId: survivorId },
  });
  await prisma.waFlowResponse.updateMany({
    where: { contactId: loserId },
    data: { contactId: survivorId },
  });

  // (c) The survivor's own columns. Most restrictive consent, latest activity,
  // union of tags, and both evidence records kept.
  const optInStatus: WaOptInStatus =
    survivor.optInStatus === 'OPTED_OUT' || loser.optInStatus === 'OPTED_OUT'
      ? 'OPTED_OUT'
      : survivor.optInStatus === 'OPTED_IN' || loser.optInStatus === 'OPTED_IN'
        ? 'OPTED_IN'
        : 'UNKNOWN';
  const consentTightened = optInStatus === 'OPTED_OUT' && survivor.optInStatus !== 'OPTED_OUT';
  const survivorEvidence = decryptJson(survivor.consentEvidence);
  const loserEvidence = decryptJson(loser.consentEvidence);
  const evidence = encryptJson({
    ...(survivorEvidence && typeof survivorEvidence === 'object' && !Array.isArray(survivorEvidence)
      ? (survivorEvidence as Record<string, unknown>)
      : { original: survivorEvidence ?? null }),
    // The loser's number and its evidence are the only record that this person
    // was ever reachable on it, and the tombstone is scrubbed of both.
    mergedFrom: [
      {
        contactId: loserId,
        phone: loser.phone,
        name: loser.name,
        optInStatus: loser.optInStatus,
        at: now.toISOString(),
        by: performedBy ?? null,
        evidence: loserEvidence ?? null,
      },
    ],
  });

  await prisma.waContact.update({
    where: { id: survivorId },
    data: {
      name: survivor.name ?? loser.name,
      waId: survivor.waId ?? loser.waId,
      tags: { set: [...new Set([...survivor.tags, ...loser.tags])] },
      attributes: {
        // The loser only fills gaps; the survivor is the row the operator chose
        // to keep and its values must not be overwritten by the one being retired.
        ...(((loser.attributes as Prisma.JsonObject | null) ?? {}) as Prisma.JsonObject),
        ...(((survivor.attributes as Prisma.JsonObject | null) ?? {}) as Prisma.JsonObject),
      } as Prisma.InputJsonValue,
      optInStatus,
      // The EARLIEST opt-in and the EARLIEST opt-out: both answer "when did this
      // actually happen", and taking the later one would move a consent date
      // forward onto a merge that collected no consent at all.
      optInAt: earlierOf(survivor.optInAt, loser.optInAt),
      optInSource: survivor.optInSource ?? loser.optInSource,
      optOutAt: earlierOf(survivor.optOutAt, loser.optOutAt),
      optOutSource: survivor.optOutSource ?? loser.optOutSource,
      consentEvidence: evidence,
      welcomedAt: earlierOf(survivor.welcomedAt, loser.welcomedAt),
      lastInboundAt: laterOf(survivor.lastInboundAt, loser.lastInboundAt),
      lastOutboundAt: laterOf(survivor.lastOutboundAt, loser.lastOutboundAt),
      // The frequency cap and Meta's refusal both ask "how recently were they
      // messaged" — the later one is the one still in force.
      lastMarketingAt: laterOf(survivor.lastMarketingAt, loser.lastMarketingAt),
      marketingRefusedAt: laterOf(survivor.marketingRefusedAt, loser.marketingRefusedAt),
      marketingRefusedCode: survivor.marketingRefusedCode ?? loser.marketingRefusedCode,
      ctwaSourceId: survivor.ctwaSourceId ?? loser.ctwaSourceId,
      ctwaSourceType: survivor.ctwaSourceType ?? loser.ctwaSourceType,
      ctwaHeadline: survivor.ctwaHeadline ?? loser.ctwaHeadline,
      ctwaClid: survivor.ctwaClid ?? loser.ctwaClid,
      isBlocked: survivor.isBlocked || loser.isBlocked,
      suppressedAt: earlierOf(survivor.suppressedAt, loser.suppressedAt),
    },
  });

  if (consentTightened) {
    await prisma.waConsentEvent.create({
      data: consentEventData({ contactId: survivorId, type: 'OPT_OUT', source: 'merge' }),
    });
  }

  // A do-not-contact entry on either number covers the person, not the string.
  // A survivor Meta knows only by user ID is suppressed under that ID instead.
  const survivorSuppressionKey =
    survivor.phone ??
    ((survivor.waUserId ?? loser.waUserId)
      ? bsuidSuppressionKey((survivor.waUserId ?? loser.waUserId) as string)
      : null);
  if ((loser.suppressedAt || survivor.suppressedAt) && survivorSuppressionKey) {
    await prisma.waSuppression
      .createMany({
        data: [{ phone: survivorSuppressionKey, reason: 'merge', createdBy: performedBy ?? null }],
        skipDuplicates: true,
      })
      .catch(() => ({ count: 0 }));
  }

  // (d) Tombstone the loser LAST, so an interrupted merge is simply re-runnable.
  // The phone becomes a non-dialable sentinel for the same reason erasure uses
  // one: the @unique still holds, and no future inbound can re-attach to the dead
  // row and split the person all over again. `isBlocked` is what keeps the
  // tombstone out of every campaign audience (segmentContactWhere pins
  // isBlocked: false).
  await prisma.waContact.update({
    where: { id: loserId },
    data: {
      phone: `merged:${loserId}`,
      waId: null,
      // Meta's identifiers are unique too: freed here so they can move to the
      // survivor below, and so no future webhook re-attaches to the dead row.
      waUserId: null,
      waParentUserId: null,
      waUsername: null,
      name: null,
      tags: { set: [] },
      attributes: Prisma.JsonNull,
      consentEvidence: Prisma.JsonNull,
      isBlocked: true,
      suppressedAt: null,
      mergedIntoId: survivorId,
      mergedAt: now,
    },
  });

  // The survivor inherits the loser's Meta user ID and username where it has
  // none: they identify the same person, and the next message may carry only
  // the user ID.
  if ((loser.waUserId && !survivor.waUserId) || (loser.waUsername && !survivor.waUsername)) {
    await prisma.waContact
      .update({
        where: { id: survivorId },
        data: {
          ...(loser.waUserId && !survivor.waUserId
            ? { waUserId: loser.waUserId, waParentUserId: loser.waParentUserId }
            : {}),
          ...(loser.waUsername && !survivor.waUsername ? { waUsername: loser.waUsername } : {}),
        },
      })
      .catch((err) => {
        logger.warn(
          `WhatsApp merge ${loserId} -> ${survivorId}: Meta identity not carried over: ` +
            `${(err as Error).message}`
        );
      });
  }

  logger.info(
    `WhatsApp contacts merged: ${loserId} -> ${survivorId} ` +
      `(${messagesMoved} message(s), ${conversationsMoved} thread(s) moved, ` +
      `${conversationsFolded} folded)${consentTightened ? ' — consent tightened to OPTED_OUT' : ''}`
  );

  return {
    survivorId,
    mergedId: loserId,
    conversationsMoved,
    conversationsFolded,
    messagesMoved,
    campaignRecipientsMoved: movableIds.length,
    campaignRecipientsDropped: droppableIds.length,
    consentTightened,
  };
}

export async function noteMarketingRefusal(contactId: string, code: string): Promise<void> {
  await prisma.waContact
    .update({
      where: { id: contactId },
      data: { marketingRefusedAt: new Date(), marketingRefusedCode: code },
    })
    .catch(() => {
      /* never let bookkeeping break a send or a webhook ack */
    });
}
