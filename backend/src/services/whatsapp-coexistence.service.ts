/**
 * WhatsApp events that CHANGE or MIRROR messages rather than adding a customer's
 * new one:
 *
 *  - edits and deletions by a message's author (`edit` / `revoke`), from the
 *    customer (`messages` webhook) or from our own WhatsApp Business app;
 *  - coexistence: a number used in the WhatsApp Business app AND through the
 *    Cloud API. The app's replies arrive as `smb_message_echoes`, its past chats
 *    as `history` (up to 180 days, once, at onboarding), and its address book as
 *    `smb_app_state_sync`;
 *  - Meta's identifiers for a person changing (`user_changed_user_id`), and the
 *    identifiers a delivery receipt carries;
 *  - this number's own WhatsApp username (`business_username_updates`).
 *
 * The app's replies were deliberately IGNORED, on the belief that they were our
 * own API sends echoed back. They are not: they are what staff type in the
 * WhatsApp Business app, so on a coexistence number half of every conversation
 * was missing from the inbox.
 */
import type { Prisma, WaContact, WaMessage, WaMessageStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { emitWa } from '../utils/whatsapp-realtime';
import { previewForMessage } from '../utils/wa-preview';
import { editedText, extractInbound, inboundContextData } from '../utils/wa-inbound-content';
import {
  identityOfRecipient,
  identityOfThread,
  isIdentifiable,
  type WaIdentity,
} from '../utils/wa-identity';
import {
  attachMetaIdentity,
  mergeContacts,
  normalizeWaPhone,
  upsertContactByIdentity,
} from './whatsapp-contact.service';
import { getOrCreateConversation, applyMessageTouch } from './whatsapp-conversation.service';
import { getOrCreateChannel, getDefaultChannel } from './whatsapp-channel.service';
import { isR2Configured } from './storage.service';
import { addWhatsappMediaJob } from '../jobs/whatsapp-media.queue';

/* eslint-disable @typescript-eslint/no-explicit-any */

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.trim();
  return t ? t : null;
}

function digits(value: unknown): string {
  return String(value ?? '').replace(/\D/g, '');
}

/** A webhook timestamp (Unix seconds, string or number) as a Date; now when absent */
export function webhookTime(ts: unknown): Date {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
}

async function channelFor(value: any) {
  const phoneNumberId = str(value?.metadata?.phone_number_id);
  return phoneNumberId ? getOrCreateChannel(phoneNumberId) : getDefaultChannel();
}

/**
 * Keep the thread's preview true to an edited or deleted message, when that
 * message is the newest one in it.
 */
async function refreshPreviewIfLatest(message: WaMessage): Promise<void> {
  const latest = await prisma.waMessage.findFirst({
    where: { conversationId: message.conversationId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (latest?.id !== message.id) return;
  const conversation = await prisma.waConversation
    .update({
      where: { id: message.conversationId },
      data: {
        lastMessagePreview: previewForMessage(message.type, message.text, message.payload, {
          revoked: !!message.revokedAt,
          inbound: message.direction === 'INBOUND',
        }).slice(0, 200),
      },
    })
    .catch(() => null);
  if (conversation) {
    emitWa(
      'wa:conversation',
      { conversationId: message.conversationId, conversation },
      message.conversationId
    );
  }
}

export type AuthorChange = 'applied' | 'duplicate' | 'missing';

/**
 * An author edited a message on WhatsApp (text, or a media caption; within 15
 * minutes). The message takes the new wording and keeps every earlier one in
 * `editHistory`, so nothing an agent may already have acted on is lost.
 */
export async function applyAuthorEdit(p: {
  originalWamid: string | null;
  newText: string | null;
  eventId: string;
  at: Date;
}): Promise<AuthorChange> {
  if (!p.originalWamid) return 'missing';
  const original = await prisma.waMessage.findUnique({ where: { wamid: p.originalWamid } });
  if (!original) return 'missing';
  const history = Array.isArray(original.editHistory)
    ? (original.editHistory as Array<Record<string, unknown>>)
    : [];
  if (history.some((h) => h?.eventId === p.eventId)) return 'duplicate';
  const updated = await prisma.waMessage.update({
    where: { id: original.id },
    data: {
      text: p.newText ?? original.text,
      editedAt: p.at,
      editHistory: [
        ...history,
        {
          text: original.text,
          at: (original.editedAt ?? original.createdAt).toISOString(),
          eventId: p.eventId,
        },
      ] as Prisma.InputJsonValue,
    },
  });
  await refreshPreviewIfLatest(updated);
  // `update: true` so the inbox patches the bubble without counting it as a new
  // message or sounding an alert
  emitWa(
    'wa:message',
    { conversationId: updated.conversationId, message: updated, update: true },
    updated.conversationId
  );
  return 'applied';
}

/**
 * An author deleted a message on WhatsApp ("delete for everyone"; a customer can
 * within two days). Staff still see what it said, marked as deleted.
 */
export async function applyAuthorRevoke(p: {
  originalWamid: string | null;
  at: Date;
}): Promise<AuthorChange> {
  if (!p.originalWamid) return 'missing';
  const original = await prisma.waMessage.findUnique({ where: { wamid: p.originalWamid } });
  if (!original) return 'missing';
  if (original.revokedAt) return 'duplicate';
  const updated = await prisma.waMessage.update({
    where: { id: original.id },
    data: { revokedAt: p.at },
  });
  await refreshPreviewIfLatest(updated);
  emitWa(
    'wa:message',
    { conversationId: updated.conversationId, message: updated, update: true },
    updated.conversationId
  );
  return 'applied';
}

/**
 * Meta changed a person's business-scoped user ID (`user_changed_user_id`, or
 * the new ID that comes with `user_changed_number`). The contact keeps its
 * history under the new ID; a row already created for the new ID alone (a
 * message that beat this notice) is folded in.
 */
export async function renameContactUserId(p: {
  previousBsuid: string | null;
  newBsuid: string | null;
  parentBsuid?: string | null;
  phone?: string | null;
}): Promise<WaContact | null> {
  if (!p.newBsuid) return null;
  let contact: WaContact | null = null;
  if (p.previousBsuid) {
    contact = await prisma.waContact.findUnique({ where: { waUserId: p.previousBsuid } });
  }
  if (!contact && p.phone) {
    contact = await prisma.waContact.findUnique({ where: { phone: normalizeWaPhone(p.phone) } });
  }
  if (!contact || contact.waUserId === p.newBsuid) return contact;

  const twin = await prisma.waContact.findUnique({ where: { waUserId: p.newBsuid } });
  if (twin && twin.id !== contact.id) {
    await mergeContacts(contact.id, twin.id, 'system:user_changed_user_id').catch((err) => {
      logger.warn(
        `WhatsApp: could not fold ${twin.id} into ${contact!.id} after a user-ID change: ` +
          `${(err as Error).message}`
      );
    });
  }
  return prisma.waContact
    .update({
      where: { id: contact.id },
      data: {
        waUserId: p.newBsuid,
        ...(p.parentBsuid ? { waParentUserId: p.parentBsuid } : {}),
      },
    })
    .catch(() => contact);
}

/** User IDs this process has already paired with a contact from a receipt */
const receiptIdentitiesSeen = new Set<string>();

/**
 * A delivery receipt names the recipient by user ID (`recipient_user_id`), and
 * for a contact we only knew by phone that is the first time we learn it. Looked
 * up once per user ID per process: receipts are the busiest webhook there is.
 */
export async function applyStatusIdentity(st: any, contacts: unknown): Promise<void> {
  const bsuid = str(st?.recipient_user_id);
  const wamid = str(st?.id);
  if (!bsuid || !wamid || receiptIdentitiesSeen.has(bsuid)) return;
  if (receiptIdentitiesSeen.size > 50_000) receiptIdentitiesSeen.clear();
  receiptIdentitiesSeen.add(bsuid);
  const row = await prisma.waMessage.findUnique({
    where: { wamid },
    select: { contact: true },
  });
  if (!row?.contact || row.contact.waUserId === bsuid) return;
  const entry = (Array.isArray(contacts) ? contacts : []).find(
    (c: any) => str(c?.user_id) === bsuid
  ) as any;
  await attachMetaIdentity(row.contact, {
    bsuid,
    parentBsuid: str(st?.recipient_parent_user_id) ?? str(entry?.parent_user_id),
    username: str(entry?.profile?.username),
  });
}

/** A message's thread, contact and channel, resolved from an identity */
async function threadFor(channelId: string, identity: WaIdentity) {
  const contact = await upsertContactByIdentity(identity);
  const conversation = await getOrCreateConversation(channelId, contact.id);
  return { contact, conversation };
}

/**
 * `smb_message_echoes`: what our WhatsApp Business app sent, on a coexistence
 * number. Filed as an outbound message from the app (no console sender), with
 * its media archived like any other; edits and deletions made in the app apply
 * to the message they change. Never triggers anything automated: this is our
 * side of the conversation.
 */
export async function processMessageEchoes(value: any): Promise<void> {
  const channel = await channelFor(value);
  if (!channel) {
    logger.warn('WhatsApp: message echoes arrived with no channel to file them under');
    return;
  }
  const contacts = Array.isArray(value?.contacts) ? value.contacts : [];

  for (const echo of value?.message_echoes ?? []) {
    if (!echo?.id) continue;
    const at = webhookTime(echo.timestamp);

    if (echo.type === 'revoke') {
      await applyAuthorRevoke({ originalWamid: str(echo.revoke?.original_message_id), at });
      continue;
    }
    if (echo.type === 'edit') {
      const result = await applyAuthorEdit({
        originalWamid: str(echo.edit?.original_message_id),
        newText: editedText(echo.edit),
        eventId: echo.id,
        at,
      });
      // An edit to a message older than our records is filed as a message in its
      // own right below, so its wording is not lost.
      if (result !== 'missing') continue;
    }

    const exists = await prisma.waMessage.findUnique({
      where: { wamid: echo.id },
      select: { id: true },
    });
    if (exists) continue;

    const identity = identityOfRecipient(echo, contacts);
    if (!isIdentifiable(identity)) {
      logger.warn(`WhatsApp: app message ${echo.id} names no recipient; not filed`);
      continue;
    }
    const { contact, conversation } = await threadFor(channel.id, identity);
    const source = echo.type === 'edit' ? (echo.edit?.message ?? {}) : echo;
    const { type, text, payload, mediaId, mediaMime } = extractInbound(source);

    let row: WaMessage;
    try {
      row = await prisma.$transaction(async (tx) => {
        const created = await tx.waMessage.create({
          data: {
            wamid: echo.id,
            channelId: channel.id,
            conversationId: conversation.id,
            contactId: contact.id,
            direction: 'OUTBOUND',
            type,
            status: 'SENT',
            text,
            payload: payload ?? undefined,
            mediaId,
            mediaMime,
            mediaArchiveStatus: mediaId ? (isR2Configured() ? 'PENDING' : 'SKIPPED') : null,
            contextWamid: str(source?.context?.id),
            contextData: inboundContextData(source?.context),
            origin: 'business_app',
            sentAt: at,
            createdAt: at,
            ...(echo.type === 'edit' ? { editedAt: at } : {}),
          },
        });
        await applyMessageTouch(tx, conversation.id, {
          preview: previewForMessage(type, text, payload),
          at,
          inbound: false,
        });
        return created;
      });
    } catch (e: any) {
      if (e?.code === 'P2002') continue; // a concurrent delivery of the same echo
      throw e;
    }

    await prisma.waContact
      .update({ where: { id: contact.id }, data: { lastOutboundAt: at } })
      .catch(() => {});
    if (mediaId) {
      await addWhatsappMediaJob({
        messageId: row.id,
        mediaId,
        mime: mediaMime ?? 'application/octet-stream',
      }).catch((err) => {
        logger.error(
          `WhatsApp: could not queue the archive for app message ${row.id}: ${(err as Error).message}`
        );
      });
    }
    emitWa('wa:message', { conversationId: conversation.id, message: row }, conversation.id);
  }
}

/** A chat-history status, in our terms */
function historyStatus(raw: unknown, inbound: boolean): WaMessageStatus {
  if (inbound) return 'DELIVERED';
  switch (String(raw ?? '').toUpperCase()) {
    case 'READ':
    case 'PLAYED':
      return 'READ';
    case 'DELIVERED':
      return 'DELIVERED';
    case 'ERROR':
      return 'FAILED';
    case 'PENDING':
      return 'QUEUED';
    default:
      return 'SENT';
  }
}

/**
 * Whether a history message was written by the customer, not by the business.
 * The thread names the customer; the business's own messages carry its number.
 */
function fromCustomer(m: any, customer: WaIdentity, businessDigits: string): boolean {
  if (businessDigits && m?.from && digits(m.from) === businessDigits) return false;
  if (customer.bsuid && str(m?.from_user_id) === customer.bsuid) return true;
  if (customer.phone && m?.from && digits(m.from) === digits(customer.phone)) return true;
  // No number and a user ID: only a WhatsApp user has one
  return !m?.from && !!str(m?.from_user_id);
}

/**
 * `history`: the WhatsApp Business app's past chats, sent once in phases when a
 * coexistence number is onboarded (day 0-1, 1-90, 90-180; group chats excluded).
 *
 * Imported as they happened, in bulk and idempotently (the WAMID is unique, so a
 * re-delivered chunk adds nothing). Nothing fires for them: no unread counts, no
 * auto-replies, no alerts, no opt-in or opt-out handling. They are the record of
 * conversations that already took place. A thread's preview and position only
 * ever move FORWARD, so history never buries a live conversation.
 */
export async function processHistorySync(value: any): Promise<void> {
  const channel = await channelFor(value);
  if (!channel) {
    logger.warn('WhatsApp: chat history arrived with no channel to file it under');
    return;
  }
  const businessDigits = digits(value?.metadata?.display_phone_number ?? channel.displayPhone);

  for (const item of value?.history ?? []) {
    if (Array.isArray(item?.errors) && item.errors.length) {
      logger.warn(
        `WhatsApp chat history was not shared: ${item.errors[0]?.title ?? 'declined'} ` +
          `(${item.errors[0]?.code ?? 'no code'})`
      );
      continue;
    }
    const meta = item?.metadata ?? {};
    let imported = 0;
    for (const thread of item?.threads ?? []) {
      const customer = identityOfThread(thread);
      if (!isIdentifiable(customer)) continue;
      const { contact, conversation } = await threadFor(channel.id, customer);

      const rows: Prisma.WaMessageCreateManyInput[] = [];
      for (const m of thread?.messages ?? []) {
        // Edits and deletions in the history describe messages it also carries,
        // already in their final form
        if (!m?.id || m.type === 'edit' || m.type === 'revoke') continue;
        const inbound = fromCustomer(m, customer, businessDigits);
        const at = webhookTime(m.timestamp);
        const { type, text, payload, mediaId, mediaMime } = extractInbound(m);
        rows.push({
          wamid: String(m.id),
          channelId: channel.id,
          conversationId: conversation.id,
          contactId: contact.id,
          direction: inbound ? 'INBOUND' : 'OUTBOUND',
          type,
          status: historyStatus(m.history_context?.status, inbound),
          text,
          payload: payload ?? undefined,
          mediaId,
          mediaMime,
          mediaArchiveStatus: mediaId ? (isR2Configured() ? 'PENDING' : 'SKIPPED') : null,
          contextWamid: str(m.context?.id),
          origin: 'history',
          sentAt: inbound ? null : at,
          createdAt: at,
        });
      }
      if (rows.length === 0) continue;

      const created = await prisma.waMessage.createMany({ data: rows, skipDuplicates: true });
      imported += created.count;

      // Media still within Meta's window carries an id: archive it like any other
      const withMedia = rows.filter((r) => r.mediaId).map((r) => r.wamid as string);
      if (withMedia.length && isR2Configured()) {
        const pending = await prisma.waMessage.findMany({
          where: { wamid: { in: withMedia }, mediaArchiveStatus: 'PENDING' },
          select: { id: true, mediaId: true, mediaMime: true },
        });
        for (const p of pending) {
          await addWhatsappMediaJob({
            messageId: p.id,
            mediaId: p.mediaId as string,
            mime: p.mediaMime ?? 'application/octet-stream',
          }).catch(() => {});
        }
      }

      // Move the thread forward only if history holds something newer than it
      const newest = rows.reduce((a, b) =>
        (a.createdAt as Date).getTime() >= (b.createdAt as Date).getTime() ? a : b
      );
      const newestAt = newest.createdAt as Date;
      if (!conversation.lastMessageAt || conversation.lastMessageAt < newestAt) {
        const touched = await prisma.waConversation
          .update({
            where: { id: conversation.id },
            data: {
              lastMessageAt: newestAt,
              lastMessagePreview: previewForMessage(
                newest.type as string,
                newest.text ?? null,
                newest.payload
              ).slice(0, 200),
            },
          })
          .catch(() => null);
        if (touched) {
          emitWa(
            'wa:conversation',
            { conversationId: conversation.id, conversation: touched },
            conversation.id
          );
        }
      }
    }
    logger.info(
      `WhatsApp chat history: phase ${meta.phase ?? '?'} chunk ${meta.chunk_order ?? '?'} ` +
        `(${meta.progress ?? '?'}% overall): ${imported} message(s) imported`
    );
  }
}

/**
 * `smb_app_state_sync`: the WhatsApp Business app's address book.
 *
 * An added or edited contact becomes (or updates) a contact here: a NEW one is
 * created with consent UNKNOWN, because being in someone's address book is not a
 * marketing opt-in. The app's name fills our name only where we have none, so an
 * operator's label is never overwritten. A contact removed from the app stays:
 * their history and consent record are ours to keep.
 */
export async function processAppStateSync(value: any): Promise<void> {
  for (const s of value?.state_sync ?? []) {
    if (s?.type !== 'contact' || !s?.contact || s.action === 'remove') continue;
    const c = s.contact;
    const identity: WaIdentity = {
      phone: str(c.phone_number),
      bsuid: str(c.user_id),
      parentBsuid: str(c.parent_user_id),
      username: str(c.username),
      profileName: null,
    };
    if (!isIdentifiable(identity)) continue;
    const name = str(c.full_name) ?? str(c.first_name);

    const existing = identity.phone
      ? await prisma.waContact.findUnique({ where: { phone: normalizeWaPhone(identity.phone) } })
      : await prisma.waContact.findUnique({ where: { waUserId: identity.bsuid as string } });
    if (existing) {
      const updated = await attachMetaIdentity(existing, identity);
      if (name && !updated.name) {
        await prisma.waContact
          .update({ where: { id: updated.id }, data: { name } })
          .catch(() => {});
      }
      continue;
    }
    await prisma.waContact
      .create({
        data: {
          phone: identity.phone ? normalizeWaPhone(identity.phone) : null,
          waId: identity.phone,
          waUserId: identity.bsuid,
          waParentUserId: identity.parentBsuid,
          waUsername: identity.username,
          name,
          optInStatus: 'UNKNOWN',
          optInSource: 'business_app',
        },
      })
      .catch((e: any) => {
        // Created by a concurrent webhook in the meantime: nothing to add
        if (e?.code !== 'P2002') throw e;
      });
  }
}

/**
 * `business_username_updates`: Meta's decision on this number's own username
 * (approved, reserved, deleted, or revoked by Meta).
 */
export async function processBusinessUsernameUpdate(value: any): Promise<void> {
  const phoneNumberId = str(value?.metadata?.phone_number_id) ?? str(value?.phone_number_id);
  const display = digits(value?.display_phone_number ?? value?.metadata?.display_phone_number);
  const channel = phoneNumberId
    ? await prisma.waChannel.findUnique({ where: { phoneNumberId } })
    : display
      ? ((await prisma.waChannel.findMany({ select: { id: true, displayPhone: true } })).find(
          (c) => digits(c.displayPhone) === display
        ) ?? null)
      : await getDefaultChannel();
  if (!channel) {
    logger.warn('WhatsApp: a username update arrived for a number we do not hold');
    return;
  }
  const status = str(value?.status)?.toLowerCase() ?? null;
  const username = status === 'deleted' ? null : str(value?.username);
  await prisma.waChannel.update({
    where: { id: channel.id },
    data: {
      username,
      usernameStatus: status,
      usernameCheckedAt: new Date(),
    },
  });
  logger.info(
    `WhatsApp number ${channel.id}: username ${username ? `@${username}` : '(none)'} is ` +
      `${status ?? 'unknown'}${value?.context === 'revoked' ? ' (revoked by Meta)' : ''}`
  );
  emitWa('wa:settings', { channelId: channel.id, username, usernameStatus: status });
}
