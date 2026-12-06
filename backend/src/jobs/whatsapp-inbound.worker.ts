import type { Job } from 'bullmq';
import { Worker } from './audited-worker';
import { redis } from '../config/redis';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { WHATSAPP_INBOUND_QUEUE_NAME } from './whatsapp-inbound.queue';
import { withExtractedContext, SpanKind } from '../utils/trace-propagation';
import {
  applyCapabilityUpdate,
  getOrCreateChannel,
  getDefaultChannel,
  recordChannelHealthSnapshot,
} from '../services/whatsapp-channel.service';
import { getTemplateByName, mapTemplateStatus } from '../services/whatsapp-template.service';
import {
  handleMarketingAccountUpdate,
  recordMarketingUserActions,
} from '../services/whatsapp-marketing-messages.service';
import { applyNameDecision } from '../services/whatsapp-number-identity.service';
import {
  upsertContactByPhone,
  upsertContactByIdentity,
  isOptOutMessageAsync,
  isOptInMessageAsync,
  optOutContact,
  optInContact,
  normalizeWaPhone,
  noteMarketingRefusal,
  mergeContacts,
} from '../services/whatsapp-contact.service';
import { isMarketingRefusedCode } from '../services/whatsapp-error-codes';
import {
  getOrCreateConversation,
  applyMessageTouch,
  touchOnMessage,
  extendWindowFromMeta,
} from '../services/whatsapp-conversation.service';
import { emitWa } from '../utils/whatsapp-realtime';
import {
  waMessagesTotal,
  waAccountAlertsTotal,
  waInboundSideEffectFailuresTotal,
  waWebhookUnhandledTotal,
  waNoticeStatusesTotal,
  captureWaException,
} from '../utils/whatsapp-metrics';
import { readNoticeTag } from '../utils/whatsapp-notice-tag';
import { addWhatsappMediaJob } from './whatsapp-media.queue';
import { isR2Configured } from '../services/storage.service';
import { reconcileRecipientStatuses } from '../services/whatsapp-campaign.service';
import { addWhatsappAutoReplyJob } from './whatsapp-autoreply.queue';

/** A shared location as the bot reads it (LOCATION messages carry it in their payload). */
function inboundLocation(
  type: string,
  payload: unknown
): { latitude: number; longitude: number; name?: string | null; address?: string | null } | null {
  if (type !== 'LOCATION' || !payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  const latitude = Number(p.latitude);
  const longitude = Number(p.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    latitude,
    longitude,
    name: typeof p.name === 'string' ? p.name : null,
    address: typeof p.address === 'string' ? p.address : null,
  };
}

/** A submitted WhatsApp Flow: its token and its answers (Meta sends them as a JSON string). */
function inboundFlowReply(
  nfm: { response_json?: unknown; flow_token?: unknown } | null | undefined
): { flowToken: string | null; answers: Record<string, unknown> } | null {
  if (!nfm?.response_json) return null;
  let answers: unknown = nfm.response_json;
  if (typeof answers === 'string') {
    try {
      answers = JSON.parse(answers);
    } catch {
      return null;
    }
  }
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const record = answers as Record<string, unknown>;
  const token =
    typeof record.flow_token === 'string'
      ? record.flow_token
      : typeof nfm.flow_token === 'string'
        ? nfm.flow_token
        : null;
  return { flowToken: token, answers: record };
}
import { sendOptOutConfirmation } from '../services/whatsapp-send.service';
import { getWaSettings } from '../services/whatsapp-settings.service';
import { emitWaEvent } from '../services/whatsapp-events.service';
import { recordFlowResponse } from '../services/whatsapp-flow.service';
import { AuditService } from '../services/audit.service';
import { Prisma } from '@prisma/client';
import { encryptJson } from '../utils/encryption';
import { previewForMessage } from '../utils/wa-preview';
import { editedText, extractInbound, inboundContextData } from '../utils/wa-inbound-content';
import { identityOfSender, isIdentifiable } from '../utils/wa-identity';
import {
  applyAuthorEdit,
  applyAuthorRevoke,
  applyStatusIdentity,
  processAppStateSync,
  processBusinessUsernameUpdate,
  processHistorySync,
  processMessageEchoes,
  renameContactUserId,
} from '../services/whatsapp-coexistence.service';
import type {
  WaMessageStatus,
  WaCampaignRecipientStatus,
  WaTemplateQuality,
  WaTemplateCategory,
} from '@prisma/client';

import { contactEvent } from '../services/whatsapp-contact-events';
import { analyseInbound } from '../services/whatsapp-assist.service';
import {
  clearFollowUp,
  handleDeliveryFailures,
  type FailedSend,
} from '../services/whatsapp-delivery-fallback.service';
import {
  applyGroupWebhook,
  recordGroupTraffic,
  splitGroupTraffic,
} from '../services/whatsapp-groups.service';

/* eslint-disable @typescript-eslint/no-explicit-any */

interface WhatsappInboundJobData {
  eventRowId: string;
}

// Forward-only status state machine. FAILED and READ are terminal-rank.
const STATUS_RANK: Record<string, number> = {
  QUEUED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
  FAILED: 3,
};
function mapStatus(s: string): WaMessageStatus | null {
  const up = (s || '').toUpperCase();
  return ['SENT', 'DELIVERED', 'READ', 'FAILED'].includes(up) ? (up as WaMessageStatus) : null;
}

/** What Meta's status `pricing` object says a message cost, once parsed. */
interface DerivedPricing {
  /** The amount exactly as quoted, in MAJOR units of `currency`. */
  amount: string | null;
  /** ISO 4217 code from the payload, uppercased; null when it carried none. */
  currency: string | null;
  /** The same amount rounded to whole minor units, for the legacy sums. */
  minor: number | null;
}

/**
 * Derive a message's billable cost from a Meta status `pricing` object.
 *
 * Meta's pricing payload usually omits a per-message amount (it only carries
 * billable/pricing_model/category), so every field here is null in the common
 * case. When an amount IS present it may be either a decimal in major currency
 * units (e.g. "0.0383") or already in minor units (`amount_in_minor_units`).
 *
 * The exact amount and its currency are BOTH kept. Rounding to whole minor units
 * was all that was stored, so 0.0383 became 4 — a per-message error of several
 * percent that compounds over hundreds of thousands of rows — and on a WABA that
 * bills in anything but INR those foreign cents were then summed into a total
 * printed with a rupee sign. `amount` is passed to Prisma as the quoted string
 * so the Decimal column takes the digits verbatim rather than via a float.
 */
function derivePricing(pricing: any): DerivedPricing {
  const empty: DerivedPricing = { amount: null, currency: null, minor: null };
  if (!pricing) return empty;
  const currency =
    typeof pricing.currency === 'string' && pricing.currency.trim()
      ? pricing.currency.trim().toUpperCase()
      : null;

  const minorRaw = pricing.amount_in_minor_units ?? pricing.amount_minor;
  if (minorRaw != null) {
    const n = Number(minorRaw);
    if (!Number.isFinite(n)) return { ...empty, currency };
    // Already exact: minor units are whole by definition, so the major-unit
    // amount is a plain divide with no precision to lose.
    return { amount: String(n / 100), currency, minor: Math.round(n) };
  }

  const majorRaw = pricing.amount ?? pricing.price;
  if (majorRaw != null) {
    const n = Number(majorRaw);
    if (!Number.isFinite(n)) return { ...empty, currency };
    return { amount: String(majorRaw), currency, minor: Math.round(n * 100) };
  }
  return { ...empty, currency };
}

/**
 * How long after a CSAT rating a plain text message is still read as the
 * comment explaining it. Long enough for a customer to type a sentence, short
 * enough that tomorrow's unrelated "hi" is not filed as feedback.
 */
const CSAT_COMMENT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Map a CSAT button reply id/title to a 1-5 score, or null if it isn't a
 * rating. Accepts `rating_N` ids, a bare number 1-5, or good/ok/bad words
 * (→ 5/3/1). Case-insensitive on the textual forms.
 */
function parseCsatScore(...candidates: Array<string | null | undefined>): number | null {
  for (const raw of candidates) {
    if (raw == null) continue;
    const v = String(raw).trim().toLowerCase();
    if (!v) continue;
    const m = v.match(/^rating[_-]?([1-5])$/);
    if (m) return Number(m[1]);
    if (/^[1-5]$/.test(v)) return Number(v);
    if (v === 'good' || v.includes('good')) return 5;
    if (v === 'ok' || v === 'okay' || v.includes('okay') || v.includes('ok')) return 3;
    if (v === 'bad' || v.includes('bad')) return 1;
  }
  return null;
}

/**
 * Reconcile the two inbound signals that say something about WHO the customer
 * is rather than what they said: a `system` notice, and the `identity` block
 * Meta attaches to an otherwise ordinary message.
 *
 * A number change used to be filed as a bubble in the old thread and nothing
 * else: the next message from the new number created a SECOND contact and a
 * SECOND conversation, and the history, tags, consent evidence and — worst —
 * the OPT-OUT stayed stranded on the old row. Marketing could then legitimately
 * go to a person who had asked us to stop, because the record of them asking
 * lived under a phone number they no longer use.
 *
 * `mergeContacts` is the existing merge used by the duplicate-contacts report;
 * it tightens consent rather than relaxing it, which is exactly the rule this
 * path needs.
 *
 * An identity change (a re-registered device / new phone on the same number) is
 * not a merge — it is the end-to-end identity guarantee resetting, so it is
 * flagged on the conversation for an agent to re-verify who they are talking to.
 */
async function reconcileIdentitySignals(
  msg: any,
  channelId: string,
  conversationId: string
): Promise<void> {
  const sys = msg?.system ?? {};
  const kind = String(sys.type ?? '');

  // Meta has used two spellings for both notices across Graph versions, and the
  // field carrying the new id moved from `new_wa_id` (v11 and earlier) to
  // `wa_id` (v12+) — accept every shape rather than silently ignoring a payload
  // because the account is pinned to a different version.
  const newWaId = sys.wa_id ?? sys.new_wa_id ?? null;
  const oldWaId = sys.customer ?? (newWaId && newWaId !== msg.from ? msg.from : null);
  if (
    (kind === 'customer_changed_number' || kind === 'user_changed_number' || newWaId) &&
    newWaId
  ) {
    const oldPhone = oldWaId ? normalizeWaPhone(String(oldWaId)) : null;
    const newPhone = normalizeWaPhone(String(newWaId));
    if (oldPhone && oldPhone !== newPhone) {
      const [survivor, loser] = await Promise.all([
        // The number they will be messaging from now is the survivor, so it must
        // exist even if we have never heard from it.
        upsertContactByPhone(String(newWaId), { waId: String(newWaId) }),
        prisma.waContact.findUnique({ where: { phone: oldPhone }, select: { id: true } }),
      ]);
      if (loser && loser.id !== survivor.id) {
        const result = await mergeContacts(survivor.id, loser.id, 'system:customer_changed_number');
        logger.info(
          `WhatsApp number change: merged ${oldPhone} into ${newPhone} ` +
            `(${result.messagesMoved} message(s), ${result.conversationsMoved} thread(s) moved` +
            `${result.consentTightened ? ', opt-out carried over' : ''})`
        );
        await AuditService.log({
          action: 'WA_CONTACT_MERGE',
          entity: 'WaContact',
          entityId: survivor.id,
          // The system, running the inbound job (Hire Adda's audit links a
          // performer to a user)
          performedBy: null,
          details: { reason: 'customer_changed_number', mergedId: loser.id, channelId },
        });
      }
    }
    // A new number comes with a new Meta user ID: the contact carries it from
    // now on, so a later message identified by that ID alone still finds them.
    if (typeof sys.user_id === 'string' && sys.user_id) {
      await renameContactUserId({
        previousBsuid: typeof sys.previous_user_id === 'string' ? sys.previous_user_id : null,
        newBsuid: sys.user_id,
        parentBsuid: typeof sys.parent_user_id === 'string' ? sys.parent_user_id : null,
        phone: String(newWaId),
      });
    }
    return;
  }

  // Meta changed only the person's user ID (no number is shared with it). The
  // rename itself ran before this message was filed (processMessages), so the
  // notice landed on the right contact; this repeats it in case that missed.
  if (kind === 'user_changed_user_id') {
    await renameContactUserId({
      previousBsuid: typeof sys.previous_user_id === 'string' ? sys.previous_user_id : null,
      newBsuid: typeof sys.user_id === 'string' ? sys.user_id : null,
      parentBsuid: typeof sys.parent_user_id === 'string' ? sys.parent_user_id : null,
      phone: typeof msg?.from === 'string' ? msg.from : null,
    });
    return;
  }

  if (kind === 'customer_identity_changed' || kind === 'user_identity_changed' || msg?.identity) {
    // `acknowledged: true` means Meta has already reconciled it for us; only an
    // unacknowledged change is something a human has to look at.
    if (msg?.identity?.acknowledged === true) return;

    // Raise the banner once per IDENTITY, not once per message carrying it.
    // Meta hangs the identity block off ordinary inbound messages for as long as
    // the change stands, so stamping unconditionally would re-raise a warning the
    // agent had just dismissed on every reply the customer sent — and the button
    // that clears it would visibly not work. `identity.hash` is the identity key
    // the change belongs to, so it survives the dismissal as the memory of what
    // was already verified; a genuinely new identity carries a new hash and does
    // raise the banner again.
    const hash = msg?.identity?.hash ? String(msg.identity.hash) : null;
    const current = await prisma.waConversation.findUnique({
      where: { id: conversationId },
      select: { identityHash: true, identityChangedAt: true },
    });
    // With no hash to compare (the `system` notice shape carries none) fall back
    // to "is a banner already up" — which errs towards showing a security warning
    // twice rather than suppressing one.
    if (hash ? current?.identityHash === hash : !!current?.identityChangedAt) return;

    const conv = await prisma.waConversation.update({
      where: { id: conversationId },
      data: { identityChangedAt: new Date(), identityHash: hash },
    });
    emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
    logger.warn(
      `WhatsApp identity change flagged on conversation ${conversationId} — the customer's ` +
        'device or security code changed and has not been verified'
    );
  }
}

/**
 * How long a reaction whose target we do not hold is treated as a RACE with the
 * message it points at, rather than as a reaction to history we never had.
 *
 * Meta delivers the reaction and the message it reacts to as separate callbacks
 * with no ordering guarantee, so the reaction routinely arrives first. Filed
 * immediately it becomes an orphan row: an emoji with nothing to hang on,
 * which shows in the inbox as its own entry and — before this — answered the
 * customer with the away message.
 *
 * Deliberately short. Past this the event MUST be allowed to complete: an event
 * that exhausts its replays is retired as an abandoned MESSAGE event and logged
 * as a lost customer message, which a late reaction is not. At a 5-minute
 * recovery cadence this costs at most two replays out of the twelve available.
 */
const REACTION_TARGET_RACE_MS = 5 * 60 * 1000;

/** Why a batch is being left unprocessed, if it is. */
interface MessagesOutcome {
  /** No channel could be resolved — the customer's message has nowhere to go. */
  unroutable: boolean;
  /** A reaction arrived ahead of the message it points at. */
  racingReaction: boolean;
}

async function processMessages(value: any): Promise<MessagesOutcome> {
  const phoneNumberId = value?.metadata?.phone_number_id;
  // `metadata.phone_number_id` is how a batch is routed to a channel, and it used
  // to be treated as mandatory: absent → a bare `return`, with no log, no message
  // row, and the caller still stamping `processedAt`. A payload shaped even
  // slightly differently (a Graph version bump, a partially-populated retry) ate
  // the customer's message permanently — nothing in the inbox, nothing in the
  // logs, and the recovery pass skipping the event because it looked complete.
  //
  // This deployment is single-number in practice, so the default channel IS the
  // right destination when Meta does not name one; only an install with no
  // channel at all is genuinely unroutable, and that defers (bounded by
  // `deferAttempts`) rather than drops.
  const channel = phoneNumberId
    ? await getOrCreateChannel(phoneNumberId)
    : await getDefaultChannel();
  if (!channel) {
    logger.warn(
      'WhatsApp inbound: messages batch carries no metadata.phone_number_id and no ' +
        'default channel is configured — left unprocessed for the recovery pass'
    );
    return { unroutable: true, racingReaction: false };
  }
  if (!phoneNumberId) {
    logger.warn(
      'WhatsApp inbound: messages batch carries no metadata.phone_number_id — routing ' +
        `${value?.messages?.length ?? 0} message(s) to the default channel ${channel.phoneNumberId}`
    );
  }
  const contacts: any[] = Array.isArray(value.contacts) ? value.contacts : [];
  /** Set when a reaction pointed at a message this batch has not seen yet. */
  let racingReaction = false;

  for (const msg of value.messages ?? []) {
    // A message needs an id and SOMEONE to have sent it: the phone number, or —
    // for a customer who adopted a WhatsApp username and whose number Meta
    // withholds — the user ID alone. Requiring `from` here silently skipped every
    // message from such a customer.
    const sender = identityOfSender(msg, contacts);
    if (!msg?.id || !isIdentifiable(sender)) continue;

    // The customer edited or deleted a message they had sent (numbers also used
    // in the WhatsApp Business app). It changes that message; it is not a new
    // one. An edit to a message older than our records falls through and is
    // filed with its new wording, so the words are not lost.
    if (msg.type === 'revoke') {
      await applyAuthorRevoke({
        originalWamid: msg.revoke?.original_message_id ?? null,
        at: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date(),
      });
      continue;
    }
    if (msg.type === 'edit') {
      const result = await applyAuthorEdit({
        originalWamid: msg.edit?.original_message_id ?? null,
        newText: editedText(msg.edit),
        eventId: msg.id,
        at: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date(),
      });
      if (result !== 'missing') continue;
    }

    // Meta gave this person a new user ID. Moved onto their contact BEFORE the
    // notice is filed, or the notice (identified by the NEW id) would create a
    // second contact for them.
    if (msg.type === 'system' && typeof msg.system?.user_id === 'string' && msg.system.user_id) {
      await renameContactUserId({
        previousBsuid:
          typeof msg.system.previous_user_id === 'string' ? msg.system.previous_user_id : null,
        newBsuid: msg.system.user_id,
        parentBsuid:
          typeof msg.system.parent_user_id === 'string' ? msg.system.parent_user_id : null,
        phone: sender.phone,
      }).catch((err) => {
        logger.warn(`WhatsApp: user-ID change not applied: ${(err as Error).message}`);
      });
    }

    // `request_welcome` is Meta telling us a customer OPENED the chat — it is not
    // something they said. Nothing filtered it, so it fell through to the
    // unsupported branch and became a "[request_welcome message]" bubble in the
    // thread, the same string in the conversation-list preview, and +1 on the
    // unread badge the whole triage workflow keys off — for a customer who had
    // not written a word. Turning ON the setting that asks Meta to send these
    // (Settings -> "Tell us when a customer opens the chat") is what produced it.
    //
    // Still no message row, no preview and no unread for it. What it IS for is
    // greeting them, and that used to be dropped here with the rest, so the
    // switch that asks Meta for these notices did nothing at all. Meta opens a
    // customer service window with this notice, which is what lets the welcome
    // reply go out before the customer types anything (greetOpenedChat).
    if (msg.type === 'request_welcome') {
      await greetOpenedChat(msg, channel.id, contacts).catch((err) => {
        // Best-effort, like the side effects below: a greeting that could not be
        // queued must not abandon the rest of the batch.
        waInboundSideEffectFailuresTotal.inc({ kind: 'chat_opened' });
        logger.error(
          `WhatsApp inbound: could not greet the chat opened as ${msg.id}: ` +
            `${(err as Error).message}`
        );
      });
      continue;
    }

    // Dedup is DB-first on purpose. The Redis key used to be written here, up
    // front, and a `null` reply (key already present) short-circuited with
    // `continue` — without ever consulting the database.
    //
    // That silently lost messages. The WaMessage row is not created until much
    // further down, and everything in between can throw (contact upsert,
    // conversation upsert, a P2024 pool timeout). The queue retries the whole
    // batch, but on the retry the WAMID was already marked seen, so the message
    // was skipped forever — no row, no error, and a 3-day TTL before the key
    // even expired. For a product that IS the inbox, that is the worst
    // available failure.
    //
    // `WaMessage.wamid` is @unique, so the DB is the authority; Redis is only a
    // cheap short-circuit for the common duplicate-webhook case and is written
    // AFTER the row exists (see below).
    const dup = await prisma.waMessage.findUnique({
      where: { wamid: msg.id },
      select: { id: true },
    });
    if (dup) continue;

    try {
      // Already handled by a concurrent worker that got as far as persisting.
      const seen = await redis.get(`wa:seen:${msg.id}`);
      if (seen) continue;
    } catch {
      /* Redis unavailable — the @unique constraint below still protects us */
    }

    // Detect a brand-new contact BEFORE the upsert so we can persist CTWA
    // attribution provenance only on first contact (task 2). By number when Meta
    // shares one, else by Meta user ID.
    const preExisting = await prisma.waContact
      .findFirst({
        where: {
          OR: [
            ...(sender.phone ? [{ phone: normalizeWaPhone(sender.phone) }] : []),
            ...(sender.bsuid ? [{ waUserId: sender.bsuid }] : []),
          ],
        },
        select: { id: true },
      })
      .catch(() => null);
    const isNewContact = !preExisting;

    const contact = await upsertContactByIdentity(sender);
    const conversation = await getOrCreateConversation(channel.id, contact.id);
    // An edit whose original we never held is filed as a message of its new
    // content (marked edited), rather than losing the words
    const editFallback = msg.type === 'edit';
    const content = editFallback ? extractInbound(msg.edit?.message ?? {}) : extractInbound(msg);
    const { type, text, mediaId, mediaMime } = content;
    const payload = editFallback
      ? { ...(content.payload ?? {}), editOf: msg.edit?.original_message_id ?? null }
      : content.payload;
    const createdAt = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();

    // Click-to-WhatsApp (CTWA) referral payload (ad/post that drove this chat).
    const referral = msg.referral ?? null;

    // ── Reactions (task 3) ──────────────────────────────────────────────────
    // A `reaction` targets a prior message by its WAMID. Attach the emoji to
    // that message's `reactions` JSON instead of leaving an orphan bubble.
    if (type === 'REACTION' && msg.reaction?.message_id) {
      const target = await prisma.waMessage.findUnique({
        where: { wamid: msg.reaction.message_id },
        select: { id: true, reactions: true, conversationId: true },
      });
      if (target) {
        const existing = Array.isArray(target.reactions) ? (target.reactions as any[]) : [];
        // Each side holds at most one reaction per message. Keep our outbound
        // (business) reaction; replace the customer's prior one. Legacy entries
        // (no `side`) predate two-sided reactions and were always the customer's,
        // so they're dropped as "theirs". `emoji === ''` = Meta's "removed" signal.
        const withoutTheirs = existing.filter((r) => r?.side === 'out');
        const reactions = msg.reaction.emoji
          ? [
              ...withoutTheirs,
              {
                from: msg.from ?? sender.bsuid,
                side: 'in',
                emoji: msg.reaction.emoji,
                at: createdAt,
              },
            ]
          : withoutTheirs;
        await prisma.waMessage
          .update({ where: { id: target.id }, data: { reactions } })
          .catch(() => {});
        // Touch the window so the reaction still counts as inbound activity.
        await touchOnMessage(conversation.id, {
          preview: msg.reaction.emoji ? `Reacted ${msg.reaction.emoji}` : 'Removed a reaction',
          at: createdAt,
          inbound: true,
        });
        await prisma.waContact
          .update({ where: { id: contact.id }, data: { lastInboundAt: createdAt } })
          .catch(() => {});
        emitWa(
          'wa:reaction',
          {
            conversationId: conversation.id,
            targetWamid: msg.reaction.message_id,
            emoji: msg.reaction.emoji,
            from: msg.from ?? sender.bsuid,
            side: 'in',
          },
          conversation.id
        );
        continue; // handled — do not create an orphan REACTION message row
      }
      // No target. That is USUALLY a race rather than history we never had:
      // Meta ships the reaction and the message it reacts to as separate
      // callbacks with no ordering guarantee, and the reaction routinely wins.
      //
      // Filed straight away it becomes an orphan — an emoji with nothing to
      // hang on, taking its own line in the inbox. Deferring lets the recovery
      // pass replay the batch once the target has landed, at which point the
      // branch above attaches it properly. The whole handler is idempotent
      // (WAMID dedup before any write), so the replay costs nothing.
      if (Date.now() - createdAt.getTime() < REACTION_TARGET_RACE_MS) {
        racingReaction = true;
        continue;
      }
      // Past the race window the target genuinely is not coming — a reaction to
      // a message older than our retention, or one sent from another client.
      // Fall through and store the orphan rather than deferring forever.
    }

    // ── Create the inbound message row + the thread fields it drives ─────────
    //    (task 1: swallow duplicate P2002)
    //
    // One transaction. The row and the conversation's lastMessageAt /
    // lastMessagePreview / unreadCount / windowExpiresAt used to be two
    // independent writes, so a crash or a pool timeout between them stored the
    // customer's message while leaving the thread stale: it kept its old preview
    // and its old position in the inbox, and a missed windowExpiresAt understated
    // the 24h window, which made the agent's next free-form reply bounce as
    // WA_WINDOW_CLOSED. The P2002 swallow stays OUTSIDE the transaction, so a
    // duplicate webhook still skips cleanly.
    let message;
    let touchedConversation;
    try {
      const written = await prisma.$transaction(async (tx) => {
        const row = await tx.waMessage.create({
          data: {
            wamid: msg.id,
            channelId: channel.id,
            conversationId: conversation.id,
            contactId: contact.id,
            direction: 'INBOUND',
            type,
            status: 'DELIVERED',
            text,
            payload: payload ?? undefined,
            mediaId,
            mediaMime,
            // Where the durable copy stands, from the first moment there is
            // something to archive. Without it the inbox could not tell "the
            // archive is still downloading" from "there is no archive and Meta's
            // own copy has expired", and rendered the same "Couldn't load image"
            // for both — one of which is temporary and one of which is the file
            // being gone for good.
            mediaArchiveStatus: mediaId ? (isR2Configured() ? 'PENDING' : 'SKIPPED') : null,
            contextWamid: msg.context?.id ?? null,
            // The rest of the context object — the forwarded flags and the
            // catalogue product a question refers to. `id` stays in its own
            // column; keeping a copy here too would give two places to disagree.
            contextData: inboundContextData(msg.context),
            referral: referral ?? undefined,
            ...(editFallback ? { editedAt: createdAt } : {}),
            createdAt,
          },
        });
        // Enlisted in the same transaction on purpose: the unread recount inside
        // has to see the row created just above, and from the global client it is
        // still uncommitted — every inbound message would count one short.
        const conv = await applyMessageTouch(tx, conversation.id, {
          // `text` holds only the CAPTION for media, so this used to render a
          // payment screenshot, a sticker and a signed PDF identically.
          preview: previewForMessage(type, text, payload),
          at: createdAt,
          inbound: true,
        });
        return { row, conv };
      });
      message = written.row;
      touchedConversation = written.conv;
    } catch (e) {
      // Belt-and-suspenders for a duplicate webhook racing past the Redis+DB
      // dedup: the wamid @unique violation (P2002) must not abort+replay the
      // whole job. Skip this already-persisted message and continue.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        logger.debug(`WhatsApp inbound: duplicate wamid ${msg.id} ignored (P2002)`);
        continue;
      }
      throw e;
    }

    // WhatsApp Flows: promote a submission to a queryable row.
    //
    // The parse above tucked the answers into WaMessage.payload, where nothing
    // ever read them — so what a customer actually filled in was captured and
    // invisible. Fire-and-forget: a Flow bookkeeping failure must never break
    // message ingestion.
    if (type === 'INTERACTIVE') {
      const nfm = (payload as any)?.nfm_reply;
      if (nfm?.response_json) {
        void recordFlowResponse({
          conversationId: conversation.id,
          contactId: contact.id,
          messageId: message.id,
          flowToken: nfm.flow_token ?? null,
          responseJson: nfm.response_json,
        });
      }
    }

    // Mark seen only now that the row is durable. Written after the create (not
    // before it) so a failure anywhere above leaves the WAMID unmarked and the
    // queue's retry can still process it. ~3d TTL; fire-and-forget because the
    // @unique constraint above is the real guarantee.
    redis.set(`wa:seen:${msg.id}`, '1', 'EX', 259200, 'NX').catch(() => {});

    // Inbound messages are delivered-to-us by definition.
    waMessagesTotal.inc({ direction: 'inbound', type, status: 'delivered' });

    // Announced only now that the transaction has committed. Emitting from inside
    // it would tell the inbox about a message a rollback then erased.
    emitWa(
      'wa:conversation',
      { conversationId: conversation.id, conversation: touchedConversation },
      conversation.id
    );

    // Stamp the contact's last inbound timestamp (task 6) — drives the 24h
    // customer-service window independently of the conversation row.
    await prisma.waContact
      .update({
        where: { id: contact.id },
        data: {
          lastInboundAt: createdAt,
          // CTWA attribution for a brand-new contact (task 2): record the
          // referral source as consent/acquisition provenance.
          //
          // The identifiers ALSO go into plain columns. They used to live only
          // inside the encrypted consentEvidence blob and the free-form
          // `attributes` JSON, so "which ad produced these conversations?" could
          // not be answered by any query — an operator paying for click-to-WhatsApp
          // ads had the join key (ctwa_clid) in the database and no way to group on
          // it or export it back to Ads Manager.
          //
          // FIRST touch: how this person entered the database. The encrypted
          // evidence blob is a consent record, so a later click must not
          // overwrite it — that would rewrite the provenance of a consent given
          // months earlier.
          ...(isNewContact && referral
            ? {
                consentEvidence: encryptJson({
                  source: 'ctwa',
                  referral,
                  at: createdAt,
                }),
                ctwaFirstClickAt: createdAt,
              }
            : {}),
          //
          // LAST touch: the denormalised columns, written on EVERY referral.
          //
          // Gating these on `isNewContact` meant an imported or returning
          // customer who clicked a paid ad carried no `ctwa_clid` at all — so
          // their eventual sale could never be uploaded to Ads Manager as an
          // offline conversion, which is the entire reason the join key is
          // stored. And a repeat clicker kept the FIRST ad's headline forever,
          // crediting a campaign that had nothing to do with the visit.
          //
          // `ctwaFirstClickAt` above is what keeps the acquisition date from
          // being destroyed by that overwrite.
          ...(referral
            ? {
                ctwaSourceId: referral.source_id ? String(referral.source_id) : null,
                ctwaSourceType: referral.source_type ? String(referral.source_type) : null,
                ctwaHeadline: referral.headline ? String(referral.headline) : null,
                ctwaClid: referral.ctwa_clid ? String(referral.ctwa_clid) : null,
                ctwaLastClickAt: createdAt,
                attributes: {
                  ...((contact.attributes as Record<string, any> | null) ?? {}),
                  ctwaSource: referral.source_type ?? referral.source_id ?? 'ctwa',
                  ctwaHeadline: referral.headline ?? null,
                  ctwaCtwaClid: referral.ctwa_clid ?? null,
                } as Prisma.InputJsonValue,
              }
            : {}),
        },
      })
      .catch(() => {});

    // ── Opt-out detection (task 8) ──────────────────────────────────────────
    // Honor opt-out from plain text AND from interactive button/list replies
    // whose title or id matches an opt-out keyword.
    const optOutCandidates: Array<string | null | undefined> = [];
    if (type === 'TEXT') optOutCandidates.push(text);
    // Capture the interactive button/list reply id so the auto-reply engine can
    // match button-driven flows (null when this isn't a button/list reply).
    // Also track the reply title for CSAT word-matching (good/ok/bad).
    let buttonId: string | null = null;
    let buttonTitle: string | null = null;
    if (msg.type === 'interactive') {
      const reply = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
      optOutCandidates.push(reply?.title, reply?.id);
      buttonId = reply?.id ?? null;
      buttonTitle = reply?.title ?? null;
    }
    if (msg.type === 'button') {
      optOutCandidates.push(msg.button?.text, msg.button?.payload);
      buttonId = msg.button?.payload ?? null;
      buttonTitle = msg.button?.text ?? null;
    }

    // Whether this message answers something we sent: a form submitted, an
    // order placed, and (below) a rating or the comment after it. A flow that
    // starts on any message must not answer those with its menu.
    let answersUs = type === 'ORDER' || Boolean(msg.interactive?.nfm_reply);

    // ── CSAT capture ────────────────────────────────────────────────────────
    // When a button/interactive reply lands on a conversation that requested a
    // CSAT rating and hasn't been scored yet, and the reply looks like a rating
    // (rating_N / 1-5 / good|ok|bad), record the score. Idempotent: the
    // updateMany guard (csatRequestedAt set, csatScore null) only fires once.
    if (buttonId || buttonTitle) {
      const score = parseCsatScore(buttonId, buttonTitle);
      if (score != null) {
        const csatUpdate = await prisma.waConversation
          .updateMany({
            where: { id: conversation.id, csatRequestedAt: { not: null }, csatScore: null },
            data: { csatScore: score, csatAt: createdAt },
          })
          .catch(() => null);
        if (csatUpdate && csatUpdate.count > 0) {
          answersUs = true;
          contactEvent('rated', contact.id, { score, conversationId: conversation.id });
          // At or under the alert threshold: the managers and the assignee are told
          void import('../services/whatsapp-routing.service')
            .then((m) => m.alertLowRating(conversation.id, score))
            .catch(() => undefined);
          emitWa(
            'wa:conversation',
            { conversationId: conversation.id, csatScore: score },
            conversation.id
          );
        }
      }
    }

    // ── CSAT free-text comment ──────────────────────────────────────────────
    // A rating is a tap; the reason is whatever the customer types next. That
    // follow-up text was stored only as an ordinary message, so `csatComment`
    // was a column nothing ever wrote and the "why" behind a 1/5 was buried in
    // the thread. Capture the first text message that lands within
    // CSAT_COMMENT_WINDOW_MS of the rating.
    //
    // The in-memory guards come first deliberately: `conversation` was loaded
    // before this message was processed, so this costs one extra write only on
    // the handful of inbounds that immediately follow an unexplained rating,
    // not on every text message. The updateMany's own `csatComment: null` guard
    // is what makes it first-comment-wins under concurrent inbounds.
    if (
      type === 'TEXT' &&
      text?.trim() &&
      conversation.csatScore != null &&
      conversation.csatComment == null &&
      conversation.csatAt != null &&
      createdAt.getTime() - conversation.csatAt.getTime() <= CSAT_COMMENT_WINDOW_MS
    ) {
      const comment = text.trim().slice(0, 1000);
      const commentUpdate = await prisma.waConversation
        .updateMany({
          where: { id: conversation.id, csatScore: { not: null }, csatComment: null },
          data: { csatComment: comment },
        })
        .catch(() => null);
      if (commentUpdate && commentUpdate.count > 0) {
        answersUs = true;
        emitWa(
          'wa:conversation',
          { conversationId: conversation.id, csatComment: comment },
          conversation.id
        );
      }
    }
    let justOptedOut = false;
    let justOptedIn = false;
    // Re-subscribe is checked FIRST and short-circuits, so ordering is
    // deterministic rather than depending on which keyword list a word lands in.
    // Opting out used to be a one-way door: a customer who replied START stayed
    // suppressed until an operator noticed by hand.
    const optInHits = await Promise.all(optOutCandidates.map((c) => isOptInMessageAsync(c)));
    if (optInHits.some(Boolean)) {
      await optInContact(contact.id, {
        source: 'reply',
        campaignId: await attributableCampaignId(contact.id),
        evidence: { wamid: msg.id ?? null, text: text ?? null, at: createdAt.toISOString() },
      }).catch(() => {});
      justOptedIn = true;
      emitWaEvent('whatsapp.contact.opted_in', {
        contactId: contact.id,
        phone: contact.phone,
        // Beside the number: a customer may be known by these alone
        waUserId: contact.waUserId ?? null,
        waUsername: contact.waUsername ?? null,
      }).catch(() => {});
    }
    // Async so the operator's own WaSettings keywords are honoured, not just the
    // built-in and env lists (the settings editor saved them and nothing read
    // them).
    const optOutHits = justOptedIn
      ? []
      : await Promise.all(optOutCandidates.map((c) => isOptOutMessageAsync(c)));
    if (optOutHits.some(Boolean)) {
      // Persist WHAT triggered it. A disputed opt-out previously left only a
      // timestamp — no message id, no text, nothing to reconstruct the decision
      // from once the message itself had aged out of retention.
      await optOutContact(contact.id, {
        source: 'reply',
        // WHICH campaign they were reacting to. Without it an opt-out spike is a
        // number with no cause, and the operator cannot tell which send burned
        // the list — the single most important negative signal for a paid sender.
        campaignId: await attributableCampaignId(contact.id),
        evidence: { wamid: msg.id ?? null, text: text ?? null, at: createdAt.toISOString() },
      }).catch(() => {});
      justOptedOut = true;
      emitWaEvent('whatsapp.contact.opted_out', {
        contactId: contact.id,
        phone: contact.phone,
        // Beside the number: a customer may be known by these alone
        waUserId: contact.waUserId ?? null,
        waUsername: contact.waUsername ?? null,
      }).catch(() => {});

      // Acknowledge it. The auto-reply engine is skipped for someone who just
      // asked to stop (correctly — nothing promotional may follow), which left
      // the customer with no signal at all that their STOP had registered. The
      // usual next move is to send STOP again and then report the business, so
      // the silence costs exactly the quality rating the opt-out was meant to
      // protect. One short line, inside the window their own message opened,
      // and past the suppression row we have just written for them.
      const optOut = await getWaSettings().catch(() => null);
      const ackText = optOut?.optOutConfirmationMessage?.trim();
      // The whole confirmation when it is more than text (a photo, buttons...),
      // loaded on demand: most are one line
      const ackContent = optOut?.optOutConfirmationContent;
      if (ackText) {
        await (
          ackContent
            ? import('../services/whatsapp-reply-content.service').then((m) =>
                m.sendOptOutConfirmationContent(conversation.id, ackContent)
              )
            : sendOptOutConfirmation(conversation.id, ackText)
        ).catch((e) => {
          // Best-effort: a failed acknowledgement must never fail the job and
          // replay the opt-out (and with it a second acknowledgement).
          logger.warn(`WhatsApp opt-out confirmation failed: ${(e as Error).message}`);
        });
      }
    }

    // ── Reply funnel (task 7) ───────────────────────────────────────────────
    // If this contact is an as-yet-unreplied recipient of a campaign that has
    // been launched (RUNNING/COMPLETED), mark the reply and bump the counter.
    const repliedTo = await recordCampaignReply(contact.id, createdAt).catch(() => null);

    // What happened, for lead scoring and automations (never blocks the message)
    if (isNewContact) {
      contactEvent('contact_created', contact.id, { conversationId: conversation.id });
    }
    contactEvent('message_received', contact.id, {
      conversationId: conversation.id,
      type,
      ...(typeof text === 'string' && text ? { text: text.slice(0, 1000) } : {}),
    });
    // What the chat is about and the customer's mood (local word lists, free);
    // never blocks the message
    if (typeof text === 'string' && text.trim()) {
      void analyseInbound({ conversationId: conversation.id, contactId: contact.id, text });
    }
    // They wrote: the chat no longer needs chasing another way
    void clearFollowUp(conversation.id).catch(() => undefined);
    if (type === 'ORDER') {
      contactEvent('order_placed', contact.id, { conversationId: conversation.id });
    }
    if (repliedTo) {
      contactEvent('campaign_replied', contact.id, {
        campaignId: repliedTo,
        conversationId: conversation.id,
      });
    }

    // `mutedUntil` rides along so the notification provider can stay quiet
    // without a round-trip. It has only the message and a conversation id, so
    // without this it would have to fetch the thread to find out whether the
    // operator asked for silence — on every inbound, on every open tab.
    emitWa(
      'wa:message',
      {
        conversationId: conversation.id,
        message,
        mutedUntil: touchedConversation?.mutedUntil ?? null,
      },
      conversation.id
    );

    // ── Identity reconciliation (system notices + identity changes) ─────────
    // Runs AFTER the row is written and announced, so the notice is visible in
    // the thread it arrived on before a merge repoints that thread. Best-effort:
    // the message is already durable, and throwing here would replay the batch
    // into the dedup guard — which skips the message and never retries the merge.
    //
    // `identity` is NOT a message type of its own: Meta hangs it off an ORDINARY
    // inbound message (a text, an image) when that customer has re-registered
    // WhatsApp on a new device. Gating this on `type === 'SYSTEM'` alone meant
    // the security signal was only ever looked for on the one message shape that
    // does not carry it, so the "verify who you are talking to" banner never
    // appeared for the case it exists for — an agent could hand account details
    // to whoever now holds that number, with the warning sitting unread in the
    // webhook payload.
    if (type === 'SYSTEM' || msg?.identity) {
      await reconcileIdentitySignals(msg, channel.id, conversation.id).catch((e) => {
        logger.error(
          `WhatsApp identity reconciliation failed for ${msg.id}: ${(e as Error).message}`
        );
      });
    }

    // ── Outbound integration events + auto-reply (wave 4b) ──────────────────
    // A brand-new contact firing its first message also created a fresh
    // conversation — surface that for downstream automations.
    if (isNewContact) {
      emitWaEvent('whatsapp.contact.created', {
        contactId: contact.id,
        phone: contact.phone,
        // Beside the number: a customer may be known by these alone
        waUserId: contact.waUserId ?? null,
        waUsername: contact.waUsername ?? null,
      }).catch(() => {});
    }
    emitWaEvent('whatsapp.message.inbound', {
      conversationId: conversation.id,
      contactId: contact.id,
      phone: contact.phone,
      // Beside the number: a customer may be known by these alone
      waUserId: contact.waUserId ?? null,
      waUsername: contact.waUsername ?? null,
      type,
      text,
    }).catch(() => {});

    // Queue the auto-reply engine only when the contact wasn't just opted out
    // (we must never auto-message someone who just asked to stop) and is not
    // blocked.
    //
    // The block gate is the local fallback for Meta's own block: Meta applies a
    // block to the numbers it could match, and a contact it refused (or one
    // blocked while Graph was unreachable) still gets their messages delivered
    // to us. Answering them automatically is the exact opposite of what "block"
    // means to the operator who pressed it.
    // `type !== 'SYSTEM'` because a number-change notice is Meta talking, not the
    // customer: answering it with a greeting or a keyword rule would message
    // somebody who has said nothing, and after a merge the contact this job
    // names may already be a tombstone.
    // REACTION joins SYSTEM for the same reason spelled out above: it is not a
    // question. Answering an emoji tap with the away message writes to a
    // customer who said nothing — and burns the once-per-window away claim, so
    // the message they actually send next gets no acknowledgement at all.
    // Only ORPHAN reactions reach here; one that resolved its target returned
    // long before, so this makes the two paths behave identically.
    if (!justOptedOut && !contact.isBlocked && type !== 'SYSTEM' && type !== 'REACTION') {
      // `isNewContact` is resolved from a pre-upsert existence check, not from
      // "this conversation has exactly one message". That count was taken AFTER
      // the inbound row was written, so two messages arriving together both read
      // 2 and neither got a welcome — and a dormant contact whose history had
      // been pruned read 1 again and was welcomed a second time.
      //
      // Enqueued, not fired and forgotten. Run inline, the engine's only
      // failure handling was a catch that threw the error away: a Meta 500 or a
      // pool timeout meant the customer's welcome or away reply simply never
      // arrived, nothing retried it and the operator saw nothing at all. As a
      // job it is retried with backoff, and the job id is the inbound WAMID so
      // a webhook Meta re-delivers cannot produce a second reply.
      await addWhatsappAutoReplyJob({
        wamid: msg.id,
        conversationId: conversation.id,
        contactId: contact.id,
        channelId: channel.id,
        text,
        buttonId,
        // Rules used to match against the button ID alone whenever one was
        // present, so a quick-reply titled "Pricing" with id `btn_1` could not be
        // matched by a rule on the word the customer actually saw.
        buttonTitle,
        isNewConversation: isNewContact,
        skipAnyMessageFlows: answersUs,
        // The answers a bot step may be waiting for: a shared location, or the
        // WhatsApp Flow it sent, submitted
        location: inboundLocation(type, payload),
        flowReply: inboundFlowReply(msg.interactive?.nfm_reply),
      })
        // Guarded because this runs AFTER the message row is committed. An
        // unguarded throw here aborts the batch, and the retry is a no-op: the
        // WAMID dedup at the top of this loop sees the stored row and skips
        // straight past it. So the failure took the auto-reply with it AND
        // abandoned every message behind it in the same callback — for a
        // Redis blip that had nothing to do with either.
        .catch((err) => {
          waInboundSideEffectFailuresTotal.inc({ kind: 'auto_reply' });
          logger.error(
            `WhatsApp inbound: could not queue the auto-reply for ${msg.id}: ` +
              `${(err as Error).message}`
          );
        });
    }

    // Durably archive inbound media to R2 for long-term access. Decoupled into
    // its own queue so a slow/large download never stalls inbox processing and
    // is retried on transient failure within Meta's ~30-day media window.
    if (mediaId) {
      await addWhatsappMediaJob({
        messageId: message.id,
        mediaId,
        mime: mediaMime ?? 'application/octet-stream',
      })
        // Same guard, and this one is genuinely recoverable: the row already
        // carries `mediaArchiveStatus: 'PENDING'`, written inside the
        // transaction, so the stale-PENDING sweep in the media reconcile cron
        // re-queues it within the day — well inside Meta's ~30-day window.
        // Letting the throw escape would instead abandon the rest of the batch
        // for a job the sweep would have recovered anyway.
        .catch((err) => {
          waInboundSideEffectFailuresTotal.inc({ kind: 'media_archive' });
          logger.error(
            `WhatsApp inbound: could not queue the media archive for ${message.id} — ` +
              `left PENDING for the reconcile sweep: ${(err as Error).message}`
          );
        });
    }
  }
  return { unroutable: false, racingReaction };
}

/** A customer service window, as Meta opens one. */
const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Meta's `request_welcome`: a customer opened a chat with this number for the
 * first time, and has typed nothing yet.
 *
 * Per Meta, the notice opens a customer service window, so the welcome reply
 * (Settings, automatic replies) can go out at once. It is queued as an ordinary
 * auto-reply job flagged `chatOpened`, so every guard the engine applies holds
 * (the master switch, a contact who opted out or is blocked, the welcome going
 * once per contact ever), and the job id is the notice's id, so a re-delivered
 * notice cannot greet twice.
 *
 * Nothing is created when there is nothing to send: no welcome configured, or a
 * contact already greeted, opted out or blocked. Otherwise the contact and the
 * thread are made as a first message would make them, and the window is opened;
 * the thread then shows the welcome as its first message.
 */
async function greetOpenedChat(msg: any, channelId: string, contacts: any[]): Promise<void> {
  const settings = await getWaSettings();
  if (!settings?.autoReplyEnabled) return;
  if (!settings.welcomeMessage?.trim() && !settings.faqMenuEnabled) return;

  // The person who opened the chat: by number, or by Meta user ID for a
  // customer whose number Meta withholds
  const opener = identityOfSender(msg, contacts);
  if (!isIdentifiable(opener)) return;
  const existing = await prisma.waContact.findFirst({
    where: {
      OR: [
        ...(opener.phone ? [{ phone: normalizeWaPhone(opener.phone) }] : []),
        ...(opener.bsuid ? [{ waUserId: opener.bsuid }] : []),
      ],
    },
    select: { id: true, welcomedAt: true, optInStatus: true, isBlocked: true },
  });
  if (
    existing &&
    (existing.welcomedAt || existing.optInStatus === 'OPTED_OUT' || existing.isBlocked)
  ) {
    return;
  }

  const contact = await upsertContactByIdentity(opener);
  const conversation = await getOrCreateConversation(channelId, contact.id);
  const openedAt = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();
  await extendWindowFromMeta(conversation.id, new Date(openedAt.getTime() + SERVICE_WINDOW_MS));
  if (!existing) {
    emitWaEvent('whatsapp.contact.created', {
      contactId: contact.id,
      phone: contact.phone,
      // Beside the number: a customer may be known by these alone
      waUserId: contact.waUserId ?? null,
      waUsername: contact.waUsername ?? null,
    }).catch(() => {});
  }
  await addWhatsappAutoReplyJob({
    wamid: msg.id,
    conversationId: conversation.id,
    contactId: contact.id,
    channelId,
    text: null,
    buttonId: null,
    buttonTitle: null,
    // Meta says this is their first chat with us; the welcome claim on the
    // contact still makes it once per contact ever
    isNewConversation: true,
    chatOpened: true,
  });
}

/**
 * Reply-funnel attribution: find the most recent un-replied campaign recipient
 * for this contact whose campaign has been launched (RUNNING or COMPLETED),
 * stamp `repliedAt` and increment that campaign's `repliedCount`. Idempotent —
 * a recipient is only counted once (we filter on `repliedAt: null`).
 */
/**
 * How long after a send an inbound message can still be credited to it.
 *
 * 72h rather than Meta's 24h service window: a customer who replies on day two is
 * plainly responding to the campaign, but one replying months later is not.
 */
const REPLY_ATTRIBUTION_WINDOW_MS = 72 * 60 * 60 * 1000;

/**
 * The campaign a contact's inbound message is plausibly reacting to — the most
 * recent one that actually reached them inside the same 72h attribution window
 * the reply funnel uses. null when nothing qualifies.
 */
async function attributableCampaignId(contactId: string): Promise<string | null> {
  const recipient = await prisma.waCampaignRecipient
    .findFirst({
      where: {
        contactId,
        sentAt: { not: null, gte: new Date(Date.now() - REPLY_ATTRIBUTION_WINDOW_MS) },
        status: { in: ['SENT', 'DELIVERED', 'READ'] },
      },
      orderBy: { sentAt: 'desc' },
      select: { campaignId: true },
    })
    .catch(() => null);
  return recipient?.campaignId ?? null;
}

async function recordCampaignReply(contactId: string, at: Date): Promise<string | null> {
  const recipient = await prisma.waCampaignRecipient.findFirst({
    where: {
      contactId,
      repliedAt: null,
      // Only recipients that were ACTUALLY SENT can be credited with a reply.
      //
      // Postgres orders NULLs FIRST on DESC, and PENDING/SKIPPED rows have a null
      // `sentAt` — so the old query preferentially picked a recipient that never
      // received anything (e.g. one SKIPPED for being opted out) and credited the
      // reply to that campaign. The status filter and `sentAt: { not: null }`
      // together make the ordering meaningful.
      // Bounded to the 72h post-send window.
      //
      // Unbounded, ANY inbound message — a support question a year later, an
      // unrelated "STOP" — was stamped onto the most recent un-replied recipient of
      // any RUNNING or COMPLETED campaign, inflating reply rates indefinitely and
      // crediting campaigns that had nothing to do with the message.
      sentAt: { not: null, gte: new Date(Date.now() - REPLY_ATTRIBUTION_WINDOW_MS) },
      status: { in: ['SENT', 'DELIVERED', 'READ'] },
      campaign: { status: { in: ['RUNNING', 'COMPLETED'] } },
    },
    orderBy: { sentAt: 'desc' },
    select: { id: true, campaignId: true },
  });
  if (!recipient) return null;
  // Guard the increment with the same `repliedAt: null` predicate so two
  // concurrent inbound messages can't double-count.
  const res = await prisma.waCampaignRecipient.updateMany({
    where: { id: recipient.id, repliedAt: null },
    data: { repliedAt: at },
  });
  if (res.count > 0) {
    await prisma.waCampaign.update({
      where: { id: recipient.campaignId },
      data: { repliedCount: { increment: 1 } },
    });
    return recipient.campaignId;
  }
  return null;
}

/** One actionable row of `value.statuses`, parsed once up front. */
interface ParsedStatus {
  wamid: string;
  /**
   * `biz_opaque_callback_data` — the WaMessage id we send with every message,
   * echoed back verbatim on each of its status callbacks. Null for messages sent
   * before the token existed, and for reactions, which persist no row.
   */
  opaqueId: string | null;
  status: WaMessageStatus;
  ts: Date;
  err: any;
  pricing: any;
  conv: any;
}

/**
 * How long after a campaign message is created its recipient row is still
 * expected to gain a wamid. Past that the send has either finished writing it or
 * never will — a recipient rolled back to PENDING has its wamid cleared for
 * good — so a status for it is not a race any more and must stop deferring the
 * event, which only burns the replay budget the recovery pass allows it.
 */
const RECIPIENT_WAMID_RACE_MS = 10 * 60 * 1000;

/**
 * @returns true when at least one status could be placed by neither its WAMID
 * nor its `biz_opaque_callback_data` token, or landed on a campaign message
 * whose recipient row has not been given its wamid yet — the caller leaves the
 * event unprocessed so it is replayed.
 */
/**
 * The most specific human sentence Meta gave us for a failed send.
 *
 * `title` is the generic headline shared by every instance of a code; the
 * operator has seen it before and it never says whether the failure is
 * retryable. `error_data.details` is the one that does. Returns null rather
 * than echoing the title back, so the UI can tell "no extra detail" from
 * "detail that repeats the headline".
 */
function errorDetailsOf(err: any): string | null {
  const candidates = [err?.error_data?.details, err?.details, err?.message];
  const title = typeof err?.title === 'string' ? err.title.trim() : '';
  for (const c of candidates) {
    if (typeof c !== 'string') continue;
    const v = c.trim();
    if (v && v !== title) return v.slice(0, 1000);
  }
  return null;
}

/**
 * A delivery callback for a code or notice the app sent itself, by its notice
 * tag (utils/whatsapp-notice-tag, 6 Dec 2026): counted per template and status,
 * and a failure logged with Meta's reason and the account, never the number.
 * Nothing is stored: there is no row for these, by design.
 */
function recordNoticeStatus(
  notice: { template: string; userId: string | null },
  parsed: ParsedStatus
): void {
  const failed = parsed.status === 'FAILED';
  const errorCode = failed && parsed.err?.code != null ? String(parsed.err.code) : '';
  waNoticeStatusesTotal.inc({
    template: notice.template,
    status: parsed.status.toLowerCase(),
    error_code: errorCode,
  });
  if (failed) {
    logger.warn('WhatsApp notice not delivered', {
      template: notice.template,
      userId: notice.userId,
      errorCode: errorCode || null,
      errorTitle: typeof parsed.err?.title === 'string' ? parsed.err.title : null,
      errorDetails: errorDetailsOf(parsed.err),
    });
  }
}

/**
 * A voice note we sent was played for the first time. Stamped once (the first
 * play), and a read is implied, so a message still marked delivered moves on to
 * read as well. The inbox patches the bubble from the status event.
 */
async function recordVoicePlayed(wamid: string, at: Date): Promise<void> {
  const message = await prisma.waMessage.findUnique({
    where: { wamid },
    select: { id: true, conversationId: true, playedAt: true, status: true, readAt: true },
  });
  if (!message || message.playedAt) return;
  const promoteToRead = message.status === 'SENT' || message.status === 'DELIVERED';
  await prisma.waMessage.update({
    where: { id: message.id },
    data: {
      playedAt: at,
      ...(promoteToRead ? { status: 'READ' as WaMessageStatus } : {}),
      ...(message.readAt ? {} : { readAt: at }),
    },
  });
  emitWa(
    'wa:status',
    {
      conversationId: message.conversationId,
      wamid,
      status: promoteToRead ? 'READ' : message.status,
      playedAt: at.toISOString(),
    },
    message.conversationId
  );
}

async function processStatuses(value: any): Promise<boolean> {
  // Meta batches every status callback it is holding for the account into one
  // POST, so this array routinely carries hundreds of rows. Settling them one
  // at a time cost four round-trips each (a findUnique that hydrated the whole
  // row including the `payload` jsonb, an update, then a recipient findFirst +
  // update) on the same small pool the campaign worker sends from. A 50k
  // campaign produces ~150k callbacks — this is why delivery ticks lagged hours
  // behind a large send. Parse the batch first, then settle it set-wise.
  const parsed: ParsedStatus[] = [];
  for (const st of value.statuses ?? []) {
    const wamid = st?.id;
    // `played`: the customer first played a voice note we sent (the blue
    // microphone). Not a delivery state of its own — it is recorded beside the
    // status, and it implies the message was read.
    if (wamid && String(st?.status ?? '').toLowerCase() === 'played') {
      await recordVoicePlayed(
        wamid,
        st.timestamp ? new Date(Number(st.timestamp) * 1000) : new Date()
      ).catch((err) =>
        logger.warn(`WhatsApp: could not record a voice-note play: ${(err as Error).message}`)
      );
      continue;
    }
    const status = mapStatus(st?.status);
    if (!wamid || !status) continue;
    parsed.push({
      wamid,
      opaqueId:
        typeof st?.biz_opaque_callback_data === 'string' ? st.biz_opaque_callback_data : null,
      status,
      ts: st.timestamp ? new Date(Number(st.timestamp) * 1000) : new Date(),
      err: Array.isArray(st.errors) ? st.errors[0] : undefined,
      pricing: st.pricing,
      conv: st.conversation,
    });
  }
  // A receipt names its recipient by Meta user ID too (`recipient_user_id`):
  // for a contact we only knew by number, that is how we learn it. Once per user
  // ID per process; best-effort, never holds up the receipts themselves.
  for (const st of value.statuses ?? []) {
    if (st?.recipient_user_id) {
      await applyStatusIdentity(st, value.contacts).catch((err) => {
        logger.debug(`WhatsApp: receipt identity not recorded: ${(err as Error).message}`);
      });
    }
  }
  // The codes and notices the app sends itself carry a notice tag instead of a
  // message row (utils/whatsapp-notice-tag, 6 Dec 2026). Their outcome is
  // counted here and taken out of the batch: no row will ever turn up for them,
  // so they must not hold the event back to be replayed.
  for (let i = parsed.length - 1; i >= 0; i--) {
    const notice = readNoticeTag(parsed[i].opaqueId);
    if (!notice) continue;
    recordNoticeStatus(notice, parsed[i]);
    parsed.splice(i, 1);
  }
  if (parsed.length === 0) return false;

  // Only the columns the state machine needs. `campaignId` and `createdAt` are
  // here for the recipient-row race below, not for the state machine: they decide
  // whether a status we could not settle against a campaign recipient is worth
  // replaying.
  const statusSelect = {
    id: true,
    wamid: true,
    status: true,
    conversationId: true,
    contactId: true,
    campaignId: true,
    createdAt: true,
  } as const;

  // One read for the whole batch.
  const rows = await prisma.waMessage.findMany({
    where: { wamid: { in: [...new Set(parsed.map((p) => p.wamid))] } },
    select: statusSelect,
  });
  const byWamid = new Map(rows.map((r) => [r.wamid as string, r]));

  /**
   * Second pass for the statuses no WAMID could place.
   *
   * The send path writes the row as QUEUED, awaits the Graph POST and only then
   * stamps the WAMID, so Meta's `sent` — and on a fast thread its `delivered`
   * and `read` — regularly arrive while the row is still WAMID-less. The only
   * recourse was to leave the whole event unprocessed and replay it minutes
   * later, so a message the customer had already opened went on displaying a
   * single tick until the recovery pass came round. Every send now carries the
   * row id as `biz_opaque_callback_data`, which identifies the row from the
   * first callback onwards — before Meta has told us what the WAMID even is.
   *
   * Run over the misses rather than in place of the WAMID read: once the id has
   * landed the WAMID query answers the whole batch, so the steady state pays for
   * no extra query at all.
   */
  const orphanIds = [
    ...new Set(
      parsed.filter((p) => p.opaqueId && !byWamid.has(p.wamid)).map((p) => p.opaqueId as string)
    ),
  ];
  const late = orphanIds.length
    ? await prisma.waMessage.findMany({ where: { id: { in: orphanIds } }, select: statusSelect })
    : [];
  const byId = new Map(late.map((r) => [r.id, r]));

  let unmatched = false;
  /**
   * message id → the merged update to apply to that message.
   *
   * Keyed on the id rather than the WAMID because a row the opaque token placed
   * has no WAMID yet — keying on it would build a `where` that matches nothing.
   */
  const patches = new Map<string, Prisma.WaMessageUpdateManyMutationInput>();
  /** message id → status as of the last row this batch accepted for it. */
  const effective = new Map<string, WaMessageStatus>();
  /** message id → the WAMID to stamp on a row the opaque token placed. */
  const wamidStamps = new Map<string, string>();
  /**
   * Statuses that actually MOVED a message forward — the socket emit, and the
   * outbound `whatsapp.message.status` webhook, are both driven off this.
   *
   * It is filled after the forward-only check below, so a redelivered callback
   * for a status the message already has produces no event: a subscriber must be
   * able to treat each one as a transition rather than de-duplicating for us.
   */
  const emits: Array<{
    wamid: string;
    status: WaMessageStatus;
    conversationId: string;
    contactId: string;
    campaignId: string | null;
    errorCode: string | null;
    errorTitle: string | null;
    errorDetails: string | null;
    pricing: {
      category: string | null;
      billable: boolean | null;
      model: string | null;
      costPaise: number | null;
      /** The exact quoted amount, in major units of `currency`. */
      costAmount: string | null;
      currency: string | null;
    } | null;
  }> = [];
  const windows = new Map<string, { expiresAt: Date; metaConversationId: string | null }>();
  /** Our messages WhatsApp could not deliver (not campaign sends): their chats get a follow-up flag */
  const failedSends: FailedSend[] = [];
  const recipientUpdates: Array<{
    wamid: string;
    status: WaCampaignRecipientStatus;
    errorCode: string | null;
  }> = [];
  /** contactId → refusal code; one write per contact however many of its rows failed. */
  const refusals = new Map<string, string>();

  for (const { wamid, opaqueId, status, ts, err, pricing, conv } of parsed) {
    // WAMID first — it places every status for a message whose id has landed —
    // then the opaque token for the ones still mid-race. A token whose row
    // already carries a DIFFERENT WAMID is refused rather than trusted: that
    // would mean settling one send's callback against another send's row, which
    // is worse than deferring the event and looking again in two minutes.
    const viaToken = opaqueId ? byId.get(opaqueId) : undefined;
    const msg =
      byWamid.get(wamid) ??
      (viaToken && (!viaToken.wamid || viaToken.wamid === wamid) ? viaToken : undefined);
    if (!msg) {
      // Neither key placed it. With `biz_opaque_callback_data` on every send
      // this is now only reachable for messages sent before the token existed —
      // still a genuine race rather than junk, so the event is deferred and
      // replayed rather than dropped: a message that was delivered and read
      // would otherwise display as "sent" forever, and for campaigns the
      // recipient's wamid lands later still, so its counters never moved.
      unmatched = true;
      continue;
    }
    // Placed by its opaque token, which means the send is still between the
    // Graph response and its own write — or crashed in between and will never
    // make it, leaving a row that reads as unsent for a message the customer
    // already has. Stamp the WAMID so the next callback matches on it directly.
    if (!msg.wamid) {
      msg.wamid = wamid;
      wamidStamps.set(msg.id, wamid);
    }
    // Keep the WAMID map in step with what this batch has placed. A row the
    // opaque token resolved is ABSENT from `byWamid` — it was WAMID-less when
    // that query ran, or the send stamped it in between the two reads — and the
    // campaign-recipient deferral below looks the message up in this same map.
    // Without the entry that lookup missed, `continue` fired, and the status was
    // dropped for the recipient exactly as it was before the deferral existed —
    // in the ONE window where the recipient row is most likely to still be
    // WAMID-less, since its WAMID is written later than the message's.
    byWamid.set(wamid, msg);
    // Campaign-recipient reconciliation (status-by-wamid → campaign counters).
    // The Meta error code rides along: without it every webhook-delivered
    // failure landed as `status: FAILED, errorCode: null`, which is
    // indistinguishable from a transient network failure — so "retry failed"
    // happily re-sent to numbers Meta had permanently rejected.
    //
    // Collected BEFORE the forward-only check below, which is about the
    // MESSAGE. The recipient row has its own forward-only check inside
    // `reconcileRecipientStatuses`, and gating this on the message advancing
    // made the replay of a deferred event a no-op for recipients: the second
    // pass finds the message already DELIVERED, skips it, and the recipient the
    // replay exists to settle is never looked at again.
    recipientUpdates.push({
      wamid,
      status: status as unknown as WaCampaignRecipientStatus,
      errorCode: err?.code != null ? String(err.code) : null,
    });

    // Forward-only: never regress the status. The comparison is against what
    // this batch has already accepted for the message, not just the persisted
    // value — a single POST regularly carries `delivered` AND `read` for the
    // same message, which the old row-at-a-time loop only handled because it
    // re-read the row between writes.
    const current = effective.get(msg.id) ?? (msg.status as WaMessageStatus);
    if (STATUS_RANK[status] <= STATUS_RANK[current]) continue;
    effective.set(msg.id, status);

    // Merge into this message's pending write instead of issuing one update per
    // status, so a delivered+read pair still lands both timestamps.
    const patch = patches.get(msg.id) ?? {};
    patch.status = status;
    if (status === 'DELIVERED') patch.deliveredAt = ts;
    if (status === 'READ') patch.readAt = ts;
    if (status === 'FAILED') {
      // Explicit null, NOT undefined. Prisma omits undefined from the update, so
      // a fresh failure that carried no `errors[]` kept the PREVIOUS attempt's
      // code and reason sitting beside it — and `errorDetails` below nulls
      // properly, which left the three columns describing two different
      // failures. The emit path a few lines down has always nulled correctly.
      patch.errorCode = err?.code != null ? String(err.code) : null;
      patch.errorTitle = err?.title ?? err?.message ?? null;
      // The sentence that distinguishes THIS failure from every other instance
      // of the same code. Meta puts it under `error_data.details`; older
      // payloads spell it `error_data.messaging_product`-style flat, and some
      // codes carry only `message`. Take the first that says something the
      // title does not already say.
      patch.errorDetails = errorDetailsOf(err);
      if (!msg.campaignId) {
        failedSends.push({
          messageId: msg.id,
          conversationId: msg.conversationId,
          contactId: msg.contactId,
          errorCode: err?.code != null ? String(err.code) : null,
          errorTitle: err?.title ?? err?.message ?? null,
        });
      }
    }

    // Actual cost (task 5): persist the full pricing breakdown from the status
    // webhook. Meta's pricing object normally carries { billable, pricing_model,
    // category }; some versions also include a per-message amount — derive
    // `costPaise` only when an amount is present, else leave null.
    const derived = derivePricing(pricing);
    if (pricing) {
      if (pricing.category != null) patch.pricingCategory = pricing.category;
      if (pricing.billable != null) patch.billable = Boolean(pricing.billable);
      if (pricing.pricing_model != null) patch.pricingModel = pricing.pricing_model;
      patch.costPaise = derived.minor;
      patch.costAmount = derived.amount;
      patch.costCurrency = derived.currency;
    }

    // Meta's conversation object carries the authoritative window expiry and the
    // conversation's origin. All of it used to be discarded, so the window was
    // computed purely as lastInboundAt + 24h — which is wrong in both directions:
    // a free-entry-point / click-to-WhatsApp conversation gets 72 hours (the
    // composer was locked while replies were still free) and Meta can close a
    // window early (the composer stayed open and every send bounced).
    if (conv?.id) patch.metaConversationId = String(conv.id);
    if (conv?.origin?.type) patch.conversationOrigin = String(conv.origin.type);
    patches.set(msg.id, patch);

    // Adopt Meta's expiry only for a CUSTOMER-initiated conversation.
    //
    // A marketing/utility/authentication conversation is one WE opened, and its
    // expiry describes how long that paid conversation is billable for — not a
    // free-form service window. Adopting it made a campaign's own delivery
    // receipt unlock the composer for every recipient who had never replied: the
    // thread showed an open window, the agent typed a free-form message, and
    // Meta refused it because no service window had ever been opened.
    //
    // `conversationOrigin` is parsed two lines above and was otherwise dead —
    // it is the field that makes this decidable.
    const originType = conv?.origin?.type ? String(conv.origin.type) : null;
    const customerInitiated =
      !originType || originType === 'service' || originType === 'referral_conversion';

    if (conv?.expiration_timestamp && customerInitiated) {
      const expiresAt = new Date(Number(conv.expiration_timestamp) * 1000);
      // `extendWindowFromMeta` widens to the max, so only the furthest expiry
      // per conversation is worth a round-trip — the rest are no-op writes.
      if (!Number.isNaN(expiresAt.getTime())) {
        const prev = windows.get(msg.conversationId);
        if (!prev || expiresAt.getTime() >= prev.expiresAt.getTime()) {
          windows.set(msg.conversationId, {
            expiresAt,
            metaConversationId: conv.id ? String(conv.id) : (prev?.metaConversationId ?? null),
          });
        }
      }
    }

    emits.push({
      wamid,
      status,
      conversationId: msg.conversationId,
      contactId: msg.contactId,
      campaignId: msg.campaignId,
      errorCode: err?.code != null ? String(err.code) : null,
      errorTitle: err?.title ?? err?.message ?? null,
      // Shipped to external subscribers too: a CRM deciding whether to re-queue
      // a failed send needs the reason, not just the headline.
      errorDetails: errorDetailsOf(err),
      // The billing facts Meta reports alongside the status. All of it was
      // persisted and shown in our own dashboard while external subscribers got
      // nothing — a CRM could not attribute spend to the record that caused it.
      pricing: pricing
        ? {
            category: pricing.category != null ? String(pricing.category) : null,
            billable: pricing.billable != null ? Boolean(pricing.billable) : null,
            model: pricing.pricing_model != null ? String(pricing.pricing_model) : null,
            costPaise: derived.minor,
            // The exact quoted amount and its currency, not just the rounded
            // minor units: a subscriber attributing spend had no way to tell
            // rupees from cents, and 0.0383 reached them as "4".
            costAmount: derived.amount,
            currency: derived.currency,
          }
        : null,
    });

    // A 131049 usually arrives HERE, not on the send result: Meta accepts the
    // request and refuses at delivery time. Recording it only on the synchronous
    // path would leave the cooldown unenforced for the common case.
    if (
      status === 'FAILED' &&
      isMarketingRefusedCode(err?.code != null ? String(err.code) : null)
    ) {
      refusals.set(msg.contactId, String(err?.code));
    }
  }

  // Flag the chats (and, where set up, email the message); never blocks the receipts
  if (failedSends.length) void handleDeliveryFailures(failedSends);

  // One updateMany per distinct patch. Statuses in a batch overwhelmingly share
  // a status + timestamp + pricing shape (the same second of the same send), so
  // this collapses to a couple of writes; a row whose patch really is unique
  // still gets its own update, so no value is ever written to a message it did
  // not come from.
  const writes = new Map<
    string,
    { data: Prisma.WaMessageUpdateManyMutationInput; ids: string[] }
  >();
  for (const [id, data] of patches) {
    const key = JSON.stringify(data, Object.keys(data).sort());
    const group = writes.get(key);
    if (group) group.ids.push(id);
    else writes.set(key, { data, ids: [id] });
  }

  // The WAMIDs the opaque token let us settle ahead of the send's own write.
  // Kept out of the grouped patches above: a WAMID is unique per row, so folding
  // it in would give every such row its own group anyway, and `@unique` makes it
  // the one value here that can collide. Guarded on `wamid: null` and swallowed
  // — losing the race to the send path's own write is the expected outcome.
  for (const [id, wamid] of wamidStamps) {
    await prisma.waMessage
      .updateMany({ where: { id, wamid: null }, data: { wamid } })
      .catch(() => {});
  }
  for (const { data, ids } of writes.values()) {
    await prisma.waMessage.updateMany({ where: { id: { in: ids } }, data });
  }

  for (const [conversationId, w] of windows) {
    await extendWindowFromMeta(conversationId, w.expiresAt, w.metaConversationId).catch(() => {});
  }
  for (const e of emits) {
    emitWa(
      'wa:status',
      {
        wamid: e.wamid,
        status: e.status,
        conversationId: e.conversationId,
        // The reason travels WITH the status.
        //
        // Both were already built for the external webhook below and withheld
        // from the socket, so a Meta-side FAILED patched the open thread's
        // bubble to FAILED with a null reason — the bubble's error line has a
        // truthiness guard, so it rendered nothing at all, and the operator
        // watching that thread saw a message go red and say nothing. Only a
        // reload (which re-reads the row) explained it.
        errorTitle: e.errorTitle,
        errorDetails: e.errorDetails,
      },
      e.conversationId
    );
    // The same transition, fanned out to external subscribers. Delivery state
    // was the one thing an integration could not learn without polling: it could
    // be told a customer had written in, but not whether the message it had just
    // triggered arrived, was read, or was permanently rejected — and it is the
    // rejection that a CRM has to act on.
    emitWaEvent('whatsapp.message.status', {
      wamid: e.wamid,
      status: e.status,
      conversationId: e.conversationId,
      contactId: e.contactId,
      campaignId: e.campaignId,
      errorCode: e.errorCode,
      errorTitle: e.errorTitle,
      pricing: e.pricing,
    }).catch(() => {});
  }
  if (recipientUpdates.length) {
    // The same race as an unknown WAMID above, one step further along the send:
    // `dispatchOutbound` stamps the wamid on the WaMessage, and the campaign
    // worker copies it onto the recipient only once the send call returns. A
    // `delivered` callback landing in between found the message but no recipient
    // and was dropped without a word, so that recipient stayed SENT for the life
    // of the campaign and its delivered count under-reported — systematically,
    // across a large fast send. Deferring the event replays it once the wamid
    // has landed.
    const missing = await reconcileRecipientStatuses(recipientUpdates).catch(() => [] as string[]);
    for (const wamid of missing) {
      const msg = byWamid.get(wamid);
      // Only a campaign/sequence send has a recipient row at all; an ordinary
      // reply has none by design and must never hold the event back.
      if (!msg?.campaignId) continue;
      if (Date.now() - msg.createdAt.getTime() > RECIPIENT_WAMID_RACE_MS) continue;
      unmatched = true;
      break;
    }
  }
  for (const [contactId, code] of refusals) {
    await noteMarketingRefusal(contactId, code).catch(() => {});
  }

  return unmatched;
}

/**
 * Handle the non-message/status Meta webhook fields (best-effort; never throws):
 *  - message_template_status_update → reconcile the matching WaTemplate's status
 *    (+ rejectionReason) by name_language.
 *  - message_template_quality_update → refresh the template's quality rating.
 *  - template_category_update → adopt Meta's re-classification (price + consent)
 *    and name the unsent campaigns it invalidates in the audit trail.
 *  - phone_number_quality_update → update the WaChannel quality/tier and write a
 *    WaChannelHealthSnapshot row.
 *  - user_preferences → marketing opt-out/resume made inside WhatsApp itself.
 *  - account_alerts / account_update / security / business_capability_update →
 *    an AuditLog row (WA_ACCOUNT_ALERT) so a policy warning or restriction is
 *    visible in the console, not only in the server log. A capability update
 *    also sets the new messaging limit on every number of the account; the
 *    Marketing Messages terms being signed (account_update MM_LITE_TERMS_SIGNED)
 *    refreshes the account's marketing status instead of raising an alert.
 *  - phone_number_name_update → Meta's verdict on a requested display name.
 *
 * Every field above must also be SUBSCRIBED in the Meta app or these are dead
 * code — see the table in README.md ("Meta setup").
 */
/**
 * Fields we receive and deliberately do nothing with.
 *
 * Separated from the genuinely unknown so the warning below stays meaningful:
 * a log line that fires for `smb_message_echoes` on every outbound message is a
 * log line everybody filters out, and then the one that matters is filtered out
 * with it.
 */
const IGNORED_CHANGE_FIELDS = new Set([
  // Handover-protocol notices for numbers shared with another app. This build is
  // the only handler on its numbers.
  //
  // `smb_message_echoes` and `smb_app_state_sync` used to be listed here as "our
  // own sends echoed back". They are not: they are what staff send from, and who
  // they keep in, the WhatsApp Business app on a coexistence number, and they are
  // now filed (whatsapp-coexistence.service).
  'messaging_handovers',
]);

/** Fields already reported this process, so a repeat is counted but not logged. */
const reportedUnhandledFields = new Set<string>();

/**
 * Record a change field this build has no branch for.
 *
 * Previously a bare `break`: Meta got its 200, the WaWebhookEvent row was the
 * only trace, and that row is pruned after 14 days. Subscribing to a new field
 * in the Meta app therefore looked exactly like subscribing to nothing — the
 * discovery path was someone noticing a feature silently not working.
 *
 * Logged ONCE per field per process (a restart re-arms it), counted every time.
 * The counter is what an alert should watch; the log line is what tells a human
 * which field to go and implement.
 */
function noteUnhandledField(field: string, value: any): void {
  if (IGNORED_CHANGE_FIELDS.has(field)) return;
  waWebhookUnhandledTotal.inc({ field });
  if (reportedUnhandledFields.has(field)) return;
  reportedUnhandledFields.add(field);
  logger.warn(
    `WhatsApp webhook: no handler for change field "${field}" — acknowledged and dropped. ` +
      `Sample: ${JSON.stringify(value ?? {}).slice(0, 500)}`
  );
}

/**
 * `wabaId` is the entry's id: the WhatsApp Business Account for every field
 * handled here (for `account_update` MM_LITE_TERMS_SIGNED it is the partner's
 * business, which is why that handler reads `waba_info` instead).
 */
async function processChangeField(field: string, value: any, wabaId?: string): Promise<void> {
  try {
    switch (field) {
      case 'message_template_status_update': {
        const name = value?.message_template_name;
        const language = value?.message_template_language;
        // Shared with the sync (whatsapp-template.service). This file used to
        // keep its OWN table with different membership, so a FLAGGED template
        // landed PAUSED here and was mapped back to PENDING by the next cron
        // sync — the badge flapped between the two and neither was trustworthy.
        const status = mapTemplateStatus(value?.event);
        if (!name || !language || !status) break;
        const tpl = await getTemplateByName(name, language).catch(() => null);
        if (!tpl) break;
        await prisma.waTemplate
          .update({
            where: { id: tpl.id },
            data: {
              status,
              rejectionReason: status === 'REJECTED' ? (value?.reason ?? null) : null,
              lastSyncedAt: new Date(),
            },
          })
          .catch(() => {});
        // Review is asynchronous and can take hours, so the console was the only
        // place that ever learned the verdict: an integration that submitted a
        // template had to poll to find out whether it could send with it yet,
        // and nothing at all told it about a later pause or rejection.
        if (status !== tpl.status) {
          emitWaEvent('whatsapp.template.status_changed', {
            templateId: tpl.id,
            name,
            language,
            status,
            previousStatus: tpl.status,
            reason: status === 'REJECTED' ? (value?.reason ?? null) : null,
          }).catch(() => {});
        }
        break;
      }
      case 'phone_number_quality_update': {
        const phoneNumberId = value?.metadata?.phone_number_id ?? value?.phone_number_id;
        if (!phoneNumberId) break;
        const channel = await getOrCreateChannel(phoneNumberId).catch(() => null);
        if (!channel) break;
        const quality = String(value?.event ?? '').toUpperCase();
        const qualityRating = ['GREEN', 'YELLOW', 'RED'].includes(quality)
          ? (quality as any)
          : channel.qualityRating;
        const messagingTier = value?.current_limit ?? channel.messagingTier;
        await prisma.waChannel
          .update({
            where: { id: channel.id },
            data: { qualityRating, messagingTier },
          })
          .catch(() => {});
        await recordChannelHealthSnapshot(channel.id, qualityRating, messagingTier ?? null).catch(
          () => {}
        );
        break;
      }
      case 'message_template_quality_update': {
        // Quality was only ever refreshed by the 6-hourly template sync, so a
        // template Meta downgraded to RED kept showing GREEN in the picker for up
        // to six hours — long enough to launch a campaign on a template that is
        // about to be paused.
        const name = value?.message_template_name;
        const language = value?.message_template_language;
        if (!name || !language) break;
        const tpl = await getTemplateByName(name, language).catch(() => null);
        if (!tpl) break;
        const raw = String(value?.new_quality_score ?? '').toUpperCase();
        const quality: WaTemplateQuality = (
          ['GREEN', 'YELLOW', 'RED'].includes(raw) ? raw : 'UNKNOWN'
        ) as WaTemplateQuality;
        await prisma.waTemplate
          .update({ where: { id: tpl.id }, data: { quality, lastSyncedAt: new Date() } })
          .catch(() => {});
        if (quality === 'YELLOW' || quality === 'RED') {
          logger.warn(
            `WhatsApp template ${name} (${language}) quality dropped to ${quality} ` +
              `(was ${value?.previous_quality_score ?? 'unknown'})`
          );
        }
        break;
      }
      case 'template_category_update':
      case 'message_template_category_update': {
        // Meta re-classifies templates on its own. Category drives BOTH the price
        // we quote and the consent rule the send path enforces, so a UTILITY
        // template silently promoted to MARKETING meant the module kept sending it
        // to contacts who never opted in — until the next 6-hourly sync noticed.
        const name = value?.message_template_name;
        const language = value?.message_template_language;
        if (!name || !language) break;
        const tpl = await getTemplateByName(name, language).catch(() => null);
        if (!tpl) break;
        const raw = String(value?.new_category ?? '').toUpperCase();
        if (!['MARKETING', 'UTILITY', 'AUTHENTICATION'].includes(raw)) break;
        const category = raw as WaTemplateCategory;
        if (category === tpl.category) break;
        await prisma.waTemplate
          .update({ where: { id: tpl.id }, data: { category, lastSyncedAt: new Date() } })
          .catch(() => {});
        if (category === 'MARKETING') {
          logger.warn(
            `WhatsApp template ${name} (${language}) re-classified ${tpl.category} -> MARKETING ` +
              `by Meta — the opt-in requirement and 24h marketing cap now apply to it`
          );
        }
        // Campaigns that have not gone out yet are the ones this actually
        // changes: the price they were estimated at and the consent rule the
        // campaign worker will enforce are both derived from the category, so a
        // DRAFT quoted as UTILITY silently becomes a MARKETING send that skips
        // every contact who never opted in. Name them in the trail so the
        // console banner can say WHICH campaigns to re-check.
        const affected = await prisma.waCampaign
          .findMany({
            where: {
              status: { in: ['DRAFT', 'SCHEDULED'] },
              OR: [{ templateId: tpl.id }, { variants: { some: { templateId: tpl.id } } }],
            },
            select: { id: true, name: true },
            take: 25,
          })
          .catch(() => []);
        await AuditService.log({
          action: 'WA_TEMPLATE_RECATEGORIZED',
          entity: 'WaTemplate',
          entityId: tpl.id,
          // Meta made the change: no person acted (Hire Adda's audit links a
          // performer to a user)
          performedBy: null,
          actorType: 'WEBHOOK',
          source: 'webhook:whatsapp',
          details: {
            template: `${name} (${language})`,
            from: tpl.category,
            to: category,
            affectedCampaigns: affected,
          },
        });
        break;
      }
      case 'user_preferences': {
        // A customer can turn marketing messages off from inside WhatsApp itself,
        // without ever sending STOP. That choice arrives only here, and it was
        // dropped on the floor — so the module kept sending marketing to someone
        // who had explicitly refused it in the client, which is exactly the
        // scenario Meta suspends numbers for.
        const prefs: any[] = Array.isArray(value?.user_preferences) ? value.user_preferences : [];
        for (const pref of prefs) {
          try {
            const waId = pref?.wa_id;
            if (!waId) continue;
            const phone = normalizeWaPhone(String(waId));
            const contact = await prisma.waContact.findFirst({ where: { phone } });
            if (!contact) continue;
            const decision = String(pref?.value ?? '').toLowerCase();
            const at = pref?.timestamp
              ? new Date(Number(pref.timestamp) * 1000).toISOString()
              : new Date().toISOString();
            if (decision === 'stop') {
              const category = String(pref?.category ?? 'marketing_messages');
              await optOutContact(contact.id, {
                source: 'meta_preference',
                evidence: { category, at },
                // Meta's control is "Stop promotions" — it is scoped to
                // marketing, and `marketing_messages` is currently its only
                // value. Recorded as an unscoped opt-out it wrote a blanket
                // do-not-contact entry, so a customer who declined promotions
                // could no longer be ANSWERED: their next "where is my order?"
                // opened the 24h window, landed in the inbox, and hit a locked
                // composer. Anything Meta adds later that is not explicitly
                // marketing falls through to the blanket path.
                scope: category === 'marketing_messages' ? 'marketing' : 'all',
              });
              emitWaEvent('whatsapp.contact.opted_out', {
                contactId: contact.id,
                phone: contact.phone,
                // Beside the number: a customer may be known by these alone
                waUserId: contact.waUserId ?? null,
                waUsername: contact.waUsername ?? null,
                reason: 'user_preferences',
              }).catch(() => {});
            } else if (decision === 'resume') {
              await optInContact(contact.id, {
                source: 'meta_preference',
                evidence: { category: pref?.category ?? 'marketing_messages', at },
              });
              emitWaEvent('whatsapp.contact.opted_in', {
                contactId: contact.id,
                phone: contact.phone,
                // Beside the number: a customer may be known by these alone
                waUserId: contact.waUserId ?? null,
                waUsername: contact.waUsername ?? null,
                reason: 'user_preferences',
              }).catch(() => {});
            }
          } catch {
            // One malformed entry must not abort the rest of the batch.
          }
        }
        break;
      }
      case 'account_alerts':
      case 'account_update':
      case 'security':
      case 'business_capability_update': {
        // The Marketing Messages terms were accepted: good news, not a notice
        // for the warning banner. Refresh the account's status so marketing
        // sends can route to the marketing endpoint.
        if (
          field === 'account_update' &&
          String(value?.event ?? '').toUpperCase() === 'MM_LITE_TERMS_SIGNED'
        ) {
          await handleMarketingAccountUpdate(value);
          await AuditService.log({
            action: 'WA_MM_TERMS_SIGNED',
            entity: 'WaChannel',
            entityId: value?.waba_info?.waba_id ?? undefined,
            performedBy: null,
            actorType: 'WEBHOOK',
            source: 'webhook:whatsapp',
            details: { wabaId: value?.waba_info?.waba_id ?? null },
          });
          break;
        }
        // A new messaging limit applies to every number on the account at once
        if (field === 'business_capability_update') {
          await applyCapabilityUpdate(wabaId, value).catch(() => null);
        }
        // These carry Meta's policy warnings, restriction notices and capability
        // changes — the messages that decide whether the number keeps working.
        // They produced one log line and nothing else, so a restriction notice
        // was only ever found by someone reading server logs, and WaWebhookEvent
        // (the only other copy) is pruned after 14 days.
        const summary = JSON.stringify(value ?? {}).slice(0, 1000);
        logger.warn(`WhatsApp account webhook (${field}): ${summary}`);
        waAccountAlertsTotal.inc({ field });
        await AuditService.log({
          action: 'WA_ACCOUNT_ALERT',
          entity: 'WaChannel',
          entityId: value?.metadata?.phone_number_id ?? value?.phone_number_id ?? undefined,
          performedBy: null,
          actorType: 'WEBHOOK',
          source: 'webhook:whatsapp',
          details: {
            field,
            event: value?.event ?? null,
            payload: summary,
          },
        });
        break;
      }
      // The WhatsApp Business app's address book (coexistence)
      case 'smb_app_state_sync':
        await processAppStateSync(value);
        break;
      // Meta's decision on this number's own username. `phone_number_username_update`
      // is the field's name before February 2026.
      case 'business_username_updates':
      case 'phone_number_username_update':
        await processBusinessUsernameUpdate(value);
        break;
      // Meta's verdict on a requested display name (the entry names the WABA)
      case 'phone_number_name_update':
        await applyNameDecision(value, wabaId);
        break;
      // Groups API: groups created or deleted, people joining, leaving or
      // asking to join, settings applied, suspensions (whatsapp-groups.service)
      case 'group_lifecycle_update':
      case 'group_participants_update':
      case 'group_settings_update':
      case 'group_status_update':
        await applyGroupWebhook(field, value);
        break;
      default:
        noteUnhandledField(field, value);
        break;
    }
  } catch (e: any) {
    logger.warn(`WhatsApp inbound: processChangeField(${field}) failed: ${e?.message ?? e}`);
  }
}

/**
 * Processes a single persisted `WaWebhookEvent` row by its id: parses inbound
 * messages → contacts / conversations / messages (+ opt-out, real-time emit),
 * and delivery statuses → the forward-only status state machine. Idempotent
 * (dedup on WAMID + the event's `processedAt` flag).
 *
 * This is the exact unit of work a BullMQ job runs, factored out as a named
 * export so it can be invoked directly (e.g. in tests) without standing up the
 * BullMQ worker / Redis connection. The worker simply forwards to it.
 */
export async function processInboundEvent(eventRowId: string): Promise<{
  processed: boolean;
  duplicate?: boolean;
  eventType?: string;
  /**
   * Left unprocessed on purpose — a status arrived before its message, or a
   * messages batch named no channel and none could be resolved.
   */
  deferred?: boolean;
}> {
  const event = await prisma.waWebhookEvent.findUnique({
    where: { id: eventRowId },
  });
  if (!event) {
    logger.warn(`WhatsApp inbound: event ${eventRowId} not found`);
    return { processed: false };
  }
  if (event.processedAt) return { processed: true, duplicate: true };

  const payload: any = event.payload;
  let sawUnmatchedStatus = false;
  let sawUnroutableMessages = false;
  let sawRacingReaction = false;
  for (const entry of payload?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const changeValue = change?.value;
      if (!changeValue) continue;
      // Group chats (the Groups API) ride the same `messages` field: messages
      // that carry a `group_id`, and receipts whose recipient is a group. They go
      // to the group's own thread (whatsapp-groups.service), never to a 1:1 chat
      // with the member; everything below sees only the 1:1 traffic.
      const group = splitGroupTraffic(changeValue);
      const hadGroupTraffic = group.messages.length > 0 || group.statuses.length > 0;
      if (hadGroupTraffic) {
        await recordGroupTraffic(changeValue, group.messages, group.statuses);
      }
      const value = group.rest;
      const hasMessages = Array.isArray(value.messages) && value.messages.length;
      const hasStatuses = Array.isArray(value.statuses) && value.statuses.length;
      if (hasMessages) {
        // An object, not a boolean: an unroutable batch and a reaction that
        // outran its target both defer, but they are different problems and
        // logging one as the other sends an operator to the wrong place.
        const outcome = await processMessages(value);
        if (outcome.unroutable) sawUnroutableMessages = true;
        if (outcome.racingReaction) sawRacingReaction = true;
      }
      if (hasStatuses) {
        if (await processStatuses(value)) sawUnmatchedStatus = true;
      }
      // Coexistence: what the WhatsApp Business app sent, and its chat history.
      // These carry MESSAGES, so unlike the notices below a failure is allowed to
      // fail the job: the event stays unprocessed and is replayed, and both are
      // idempotent on the WAMID.
      if (change?.field === 'smb_message_echoes') {
        await processMessageEchoes(value);
        continue;
      }
      if (change?.field === 'history') {
        await processHistorySync(value);
        continue;
      }
      // Link clicks and landing-page views on marketing messages arrive on the
      // `messages` field with neither messages nor statuses. Counted, never
      // fatal: a failure here must not replay the customer's messages.
      if (Array.isArray(value.user_actions) && value.user_actions.length) {
        await recordMarketingUserActions(value).catch((e) =>
          logger.warn(`WhatsApp inbound: user_actions not recorded: ${e?.message ?? e}`)
        );
        continue;
      }
      // Other webhook fields (template status, phone-number quality,
      // account alerts/updates) — best-effort, never aborts the job.
      if (!hasMessages && !hasStatuses && !hadGroupTraffic && typeof change?.field === 'string') {
        await processChangeField(
          change.field,
          value,
          typeof entry?.id === 'string' ? entry.id : undefined
        );
      }
    }
  }

  // Leave the event UNPROCESSED when a status referenced a message we have not
  // written yet: `handleWaEventRecovery` re-enqueues unprocessed events older
  // than two minutes, by which time the outbound write has certainly landed.
  // Everything in this handler is idempotent (forward-only status ranking,
  // WAMID dedup), so the replay is free — and it is bounded, because the same
  // recovery pass gives up once the event ages out of the 14-day retention.
  if (sawUnmatchedStatus) {
    logger.info(
      `WhatsApp inbound: event ${event.id} has status(es) for unknown WAMIDs — ` +
        'left unprocessed for the recovery pass to replay'
    );
    return { processed: true, eventType: event.eventType, deferred: true };
  }

  // Same contract for a messages batch that resolved to no channel at all: the
  // payload is intact on the event row, so replaying it once a channel exists is
  // strictly better than stamping it complete and losing the customer's message.
  // A reaction that arrived ahead of the message it points at. Checked before
  // the unroutable branch below so the log names the real reason — and INFO,
  // not WARN: this is the expected shape of a race Meta does not order for us,
  // and it settles on the next replay.
  if (sawRacingReaction) {
    logger.info(
      `WhatsApp inbound: event ${event.id} carries a reaction whose target message ` +
        'has not landed yet — left unprocessed for the recovery pass to replay'
    );
    return { processed: true, eventType: event.eventType, deferred: true };
  }

  if (sawUnroutableMessages) {
    logger.warn(
      `WhatsApp inbound: event ${event.id} carries messages that resolve to no channel — ` +
        'left unprocessed for the recovery pass to replay'
    );
    return { processed: true, eventType: event.eventType, deferred: true };
  }

  await prisma.waWebhookEvent.update({
    where: { id: event.id },
    data: { processedAt: new Date() },
  });
  return { processed: true, eventType: event.eventType };
}

/**
 * Processes a persisted `WaWebhookEvent`: parses inbound messages → contacts /
 * conversations / messages (+ opt-out, real-time emit), and delivery statuses →
 * the forward-only status state machine. Idempotent (dedup on WAMID + the
 * event's `processedAt` flag).
 */
export function createWhatsappInboundWorker(): Worker<WhatsappInboundJobData> {
  const worker = new Worker<WhatsappInboundJobData>(
    WHATSAPP_INBOUND_QUEUE_NAME,
    async (job: Job<WhatsappInboundJobData>) => {
      const traceCtx = (job.data as Record<string, any>)?._traceContext || {};
      return withExtractedContext(
        traceCtx,
        `bullmq.process ${job.name}`,
        SpanKind.CONSUMER,
        async () => processInboundEvent(job.data.eventRowId)
      );
    },
    {
      connection: redis,
      concurrency: parseInt(env.BULLMQ_WHATSAPP_CONCURRENCY, 10),
      lockDuration: 60000,
    }
  );

  worker.on('failed', (job, err) => {
    logger.error(`WhatsApp inbound job ${job?.id} failed: ${err.message}`);
    void captureWaException(err, { jobId: job?.id });
  });

  return worker;
}
