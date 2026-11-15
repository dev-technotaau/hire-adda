import type { Prisma, WaScheduledMessageStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import logger from '../config/logger';
import { withLock } from '../utils/distributed-lock';
import {
  assertHeaderMediaUrlUsable,
  sendSessionMessage,
  sendTemplateToConversation,
  sendMediaMessage,
} from './whatsapp-send.service';
import { getConversationSenderPhoneId } from './whatsapp-conversation.service';
import { getChannelCatalogId } from './whatsapp-channel.service';
import { uploadMediaToMeta } from './whatsapp.service';
import { readR2ObjectAsBlob, deleteFileFromR2 } from './storage.service';
import {
  HEADER_FORMAT_MIMES,
  headerFormatHint,
  headerNoun,
  mediaKindForMime,
  type WaHeaderMediaFormat,
} from '../utils/wa-media-limits';
import {
  analyzeTemplateSpec,
  carouselCardSpecAt,
  getTemplate,
  isProductCarousel,
  missingTemplateSendParams,
  type TemplateProductSection,
  type TemplateTapTarget,
} from './whatsapp-template.service';
import { acquireChannelSendSlot } from '../jobs/whatsapp-campaign.worker';
import { env } from '../config/env';

/**
 * A file the controller has already checked and copied into our bucket under
 * SCHEDULED_MEDIA_PREFIX, for a scheduled row to own until it is sent.
 */
export interface HeldFile {
  key: string;
  mime: string;
  filename: string;
}

/** One carousel card of a scheduled template, its file (if any) already held. */
export interface ScheduledCarouselCard {
  headerMediaUrl?: string;
  headerMediaType?: 'image' | 'video';
  /** The card's image or video, uploaded to Meta only when the message goes out. */
  file?: HeldFile;
  bodyParams?: string[];
  buttonUrlParam?: string;
  buttonUrlParams?: string[];
  productRetailerId?: string;
}

/**
 * Everything a scheduled TEMPLATE carries beyond its body values: the same
 * values an immediate send takes, stored on the row as `templateParams`.
 *
 * Two things are deliberately absent. A Meta media id: one expires after 30
 * days, so a header or card FILE is held in our bucket instead (the header in
 * the row's `mediaKey`, each card's in its own `file`) and uploaded to Meta in
 * the dispatch tick. And a one-time code: an authentication template is refused
 * for send-later outright.
 */
export interface ScheduledTemplateParamsInput {
  bodyNamedParams?: Array<{ name: string; text: string }>;
  headerText?: string;
  headerMediaUrl?: string;
  headerMediaType?: 'image' | 'video' | 'document';
  headerMediaFilename?: string;
  headerLocation?: { latitude: number; longitude: number; name?: string; address?: string };
  buttonUrlParam?: string;
  buttonUrlParams?: string[];
  couponCode?: string;
  ltoExpirationMs?: number;
  tapTarget?: TemplateTapTarget;
  flowActionData?: Record<string, unknown>;
  catalogThumbnailProductId?: string;
  productSections?: TemplateProductSection[];
  productRetailerId?: string;
  carouselCards?: ScheduledCarouselCard[];
}

interface ScheduleMessageInput {
  conversationId: string;
  kind: 'text' | 'template' | 'media';
  text?: string;
  templateId?: string;
  bodyParams?: string[];
  /** R2 key of the bytes, already archived by the controller under SCHEDULED_MEDIA_PREFIX. */
  mediaKey?: string;
  mediaMime?: string;
  mediaFilename?: string;
  caption?: string;
  /** A template's other values, every card's file already held. */
  templateParams?: ScheduledTemplateParamsInput;
  /** A template's header file, already held. */
  headerFile?: HeldFile;
  sendAt: Date;
  createdBy?: string | null;
}

/**
 * Stands in for a media id while a file waits in our bucket. Only the
 * schedule-time completeness check ever sees it: at dispatch the file is
 * uploaded and the real id takes its place.
 */
const HELD_UNTIL_SEND = 'held-until-send';

/** Every stored file a scheduled row owns: its attachment or header, and its cards' files. */
export function scheduledRowFileKeys(row: {
  mediaKey?: string | null;
  fileKeys?: string[] | null;
}): string[] {
  return [row.mediaKey, ...(row.fileKeys ?? [])].filter((k): k is string => Boolean(k));
}

/**
 * Refuse, while the operator is still looking at the form, a scheduled template
 * that would be refused when it goes out.
 *
 * The send runs the same checks again at dispatch (the template may have been
 * edited, paused or deleted in between), but by then nobody is watching, and a
 * FAILED row in a list is all that is left of the message. A send-later row used
 * to carry body values only, so every template needing anything more was refused
 * here outright; now the row carries every value, and this is where they are
 * checked against the approved template.
 */
async function assertScheduledTemplateSendable(
  input: ScheduleMessageInput & { templateId: string },
  channelId: string
): Promise<void> {
  const tpl = await getTemplate(input.templateId);
  if (!tpl) throw new AppError('Template not found', 404, 'WA_TEMPLATE_NOT_FOUND');
  if (tpl.status !== 'APPROVED') {
    throw new AppError(
      `Template "${tpl.name}" is not approved (status: ${tpl.status})`,
      409,
      'WA_TEMPLATE_NOT_APPROVED'
    );
  }
  const spec = analyzeTemplateSpec(tpl.components);

  // A one-time code is good for minutes. Queued for later it arrives dead, and
  // the customer's sign-in fails with nothing to tell them why.
  if (tpl.category === 'AUTHENTICATION' || spec.needsOtpCode) {
    throw new AppError(
      'A one-time code template cannot be sent later: the code would expire before the ' +
        'message arrived. Send it the moment the code is made.',
      400,
      'WA_TEMPLATE_OTP_NOT_SCHEDULABLE'
    );
  }

  const p = input.templateParams ?? {};
  const header = input.headerFile;

  // The approved template decides what the header is. A file of the wrong kind
  // is refused by Meta on the DELIVERY webhook as (#131053), long after the send
  // was accepted and naming no reason; here it can still be said plainly.
  if (header) {
    if (!spec.headerNeedsMedia) {
      throw new AppError(
        `Template "${tpl.name}" has no image, video or document header, so it takes no header file.`,
        400,
        'WA_TEMPLATE_HEADER_FILE_UNEXPECTED'
      );
    }
    const format = spec.headerFormat as WaHeaderMediaFormat;
    if (!HEADER_FORMAT_MIMES[format].includes(header.mime)) {
      throw new AppError(
        `This template has ${headerNoun(format)} header, and ${header.filename} is ${header.mime}. ` +
          `Meta accepts ${headerFormatHint(format)}.`,
        400,
        'WA_TEMPLATE_HEADER_FILE_WRONG_TYPE'
      );
    }
    if (p.headerMediaUrl) {
      throw new AppError(
        'The header has both a file and a link. Keep one of them.',
        400,
        'WA_TEMPLATE_HEADER_AMBIGUOUS'
      );
    }
  }
  const cards = p.carouselCards ?? [];
  cards.forEach((card, i) => {
    if (!card.file) return;
    const format = carouselCardSpecAt(spec.carouselCards, i)?.headerFormat;
    if (format !== 'IMAGE' && format !== 'VIDEO') {
      throw new AppError(
        `Card ${i + 1} of "${tpl.name}" has no image or video header, so it takes no file.`,
        400,
        'WA_TEMPLATE_CARD_FILE_UNEXPECTED'
      );
    }
    if (!HEADER_FORMAT_MIMES[format].includes(card.file.mime)) {
      throw new AppError(
        `Card ${i + 1} takes ${headerNoun(format)}, and ${card.file.filename} is ${card.file.mime}. ` +
          `Meta accepts ${headerFormatHint(format)}.`,
        400,
        'WA_TEMPLATE_CARD_FILE_WRONG_TYPE'
      );
    }
    if (card.headerMediaUrl) {
      throw new AppError(
        `Card ${i + 1} has both a file and a link. Keep one of them.`,
        400,
        'WA_TEMPLATE_HEADER_AMBIGUOUS'
      );
    }
  });

  // The same completeness check the send runs, with a held file counted as the
  // media it will become.
  const missing = missingTemplateSendParams(spec, {
    ...p,
    bodyParams: input.bodyParams,
    headerImageId: header ? HELD_UNTIL_SEND : undefined,
    carouselCards: cards.map(({ file, ...card }) =>
      file ? { ...card, headerMediaId: HELD_UNTIL_SEND } : card
    ),
  });
  if (missing.length > 0) {
    throw new AppError(
      `Template "${tpl.name}" needs ${missing.join(', ')}. WhatsApp refuses a message whose ` +
        'parameters do not match the approved template.',
      400,
      'WA_TEMPLATE_PARAMS_MISSING'
    );
  }

  // An offer whose countdown has already run out by the time the message goes
  // out reaches the customer as an expired offer.
  if (
    spec.needsLtoExpiration &&
    p.ltoExpirationMs !== undefined &&
    p.ltoExpirationMs <= input.sendAt.getTime()
  ) {
    throw new AppError(
      'The offer would have expired before this message goes out. Move the offer expiry ' +
        'after the send time, or send it sooner.',
      400,
      'WA_TEMPLATE_OFFER_EXPIRED_AT_SEND_TIME'
    );
  }

  // The number this thread replies from must have a catalogue for a product
  // template; the send refuses the same way, but only when it is too late.
  if (spec.needsProduct || isProductCarousel(spec.carouselCards)) {
    if (!(await getChannelCatalogId(channelId))) {
      throw new AppError(
        'No catalog is bound to this number, so a product template cannot be sent. ' +
          'Connect one under Settings → Commerce first.',
        409,
        'WA_NO_CATALOG'
      );
    }
  }

  // A header link: probed now as well as at send time, so a dead or wrong-type
  // link is caught while it can still be replaced. Not fail-closed (see the
  // function): an inconclusive probe lets it through.
  if (spec.headerNeedsMedia && !header && p.headerMediaUrl) {
    await assertHeaderMediaUrlUsable(p.headerMediaUrl, spec.headerFormat as WaHeaderMediaFormat);
  }
}

/** Queue a message (free-form text, media file or approved template) to send later. */
export async function scheduleMessage(input: ScheduleMessageInput) {
  if (input.kind === 'text' && !input.text?.trim()) {
    throw new AppError('Message text is required', 400, 'WA_EMPTY_MESSAGE');
  }
  if (input.kind === 'template' && !input.templateId) {
    throw new AppError('A template is required', 400, 'WA_TEMPLATE_REQUIRED');
  }
  if (input.kind === 'media' && !input.mediaKey) {
    throw new AppError('A file is required', 400, 'WA_MEDIA_REQUIRED');
  }
  if (!(input.sendAt instanceof Date) || Number.isNaN(input.sendAt.getTime())) {
    throw new AppError('A valid sendAt time is required', 400, 'WA_INVALID_SEND_AT');
  }

  const conv = await prisma.waConversation.findUnique({
    where: { id: input.conversationId },
    select: { channelId: true, windowExpiresAt: true },
  });
  if (!conv) throw new AppError('Conversation not found', 404, 'WA_CONVERSATION_NOT_FOUND');

  if (input.kind === 'template' && input.templateId) {
    await assertScheduledTemplateSendable(
      { ...input, templateId: input.templateId },
      conv.channelId
    );
  }

  // A free-text send is only legal inside the 24-hour customer service window.
  // Scheduling one for after the window expires guaranteed a failure at dispatch
  // time, and the failure was invisible: the panel lists PENDING rows only, so the
  // FAILED row simply disappeared and the operator believed it had gone out.
  // Refusing at schedule time is the only point where the operator can still act.
  //
  // Media is a session message too, so it lives under exactly the same rule.
  if (input.kind === 'text' || input.kind === 'media') {
    const expires = conv.windowExpiresAt;
    if (expires && input.sendAt.getTime() > expires.getTime()) {
      throw new AppError(
        'That time is outside the 24-hour reply window, so a free-text message ' +
          'cannot be delivered then. Schedule an approved template instead.',
        409,
        'WA_WINDOW_CLOSED_AT_SEND_TIME'
      );
    }
  }

  // A template's header file rides in the same columns as a media row's
  // attachment; its cards' files are listed in `fileKeys` so sending,
  // cancelling, failing or erasing the row deletes them all.
  const templateParams = input.kind === 'template' ? input.templateParams : undefined;
  const headerFile = input.kind === 'template' ? input.headerFile : undefined;
  const cardKeys = (templateParams?.carouselCards ?? []).flatMap((c) =>
    c.file ? [c.file.key] : []
  );

  return prisma.waScheduledMessage.create({
    data: {
      conversationId: input.conversationId,
      kind: input.kind,
      text: input.kind === 'text' ? (input.text?.trim() ?? null) : null,
      templateId: input.kind === 'template' ? (input.templateId ?? null) : null,
      bodyParams:
        input.kind === 'template' && input.bodyParams
          ? (input.bodyParams as Prisma.InputJsonValue)
          : undefined,
      ...(templateParams
        ? { templateParams: templateParams as unknown as Prisma.InputJsonValue }
        : {}),
      ...(cardKeys.length ? { fileKeys: cardKeys } : {}),
      ...(input.kind === 'media'
        ? {
            mediaKey: input.mediaKey ?? null,
            mediaMime: input.mediaMime ?? null,
            mediaFilename: input.mediaFilename ?? null,
            caption: input.caption?.trim() || null,
          }
        : {}),
      ...(headerFile
        ? {
            mediaKey: headerFile.key,
            mediaMime: headerFile.mime,
            mediaFilename: headerFile.filename,
          }
        : {}),
      sendAt: input.sendAt,
      status: 'PENDING',
      createdBy: input.createdBy ?? null,
    },
    include: { template: { select: { name: true, language: true } } },
  });
}

/**
 * Where a scheduled attachment's bytes live until they are sent.
 *
 * Deliberately NOT a Meta media id taken at schedule time: those expire after 30
 * days, so "send this price list on the 1st of next quarter" would have failed
 * at the one moment nobody is watching. We hold the file ourselves and upload it
 * to Meta in the dispatch tick, seconds before the send.
 *
 * A prefix of its own, outside `whatsapp-media/`, because the nightly reconcile
 * sweep deletes everything under that prefix which no WaMessage row names — and
 * a file scheduled for next week is named by no message at all until it is sent.
 */
export const SCHEDULED_MEDIA_PREFIX = 'whatsapp-scheduled/';

/**
 * Drop a scheduled row's staged bytes.
 *
 * Called when the row is sent, cancelled, failed or replaced. Best-effort: an
 * object left behind costs storage, while failing the operation it rides on
 * would cost the send.
 */
export async function discardScheduledMedia(key: string | null | undefined): Promise<void> {
  if (!key) return;
  await deleteFileFromR2(key).catch((e) => {
    logger.warn(`Could not delete scheduled WhatsApp media ${key}: ${(e as Error).message}`);
  });
}

/** The template a row sends, by name, so a list can say which one */
const TEMPLATE_LABEL = { template: { select: { name: true, language: true } } } as const;

/** List scheduled messages for a conversation (PENDING first, then by sendAt). */
export async function listScheduled(conversationId: string) {
  return prisma.waScheduledMessage.findMany({
    where: { conversationId },
    orderBy: [{ status: 'asc' }, { sendAt: 'asc' }],
    include: TEMPLATE_LABEL,
  });
}

export interface ScheduledListFilters {
  status?: WaScheduledMessageStatus;
  /** Lower/upper bound on `sendAt`. */
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
}

/**
 * Every scheduled message, across all conversations.
 *
 * The only view of send-later messages was inside the conversation that created
 * one, so an operator who scheduled twelve follow-ups on Friday had no screen
 * that showed those twelve pending sends: no way to audit what is about to go
 * out, no way to cancel a batch before a holiday, and a FAILED one was invisible
 * unless they happened to reopen that thread. Ordered by sendAt so the next
 * thing to go out is at the top.
 */
export async function listAllScheduled(filters: ScheduledListFilters) {
  const page = Math.max(1, filters.page ?? 1);
  const limit = Math.min(100, Math.max(1, filters.limit ?? 50));
  const where: Prisma.WaScheduledMessageWhereInput = {
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.from || filters.to
      ? {
          sendAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.waScheduledMessage.findMany({
      where,
      orderBy: [{ sendAt: 'asc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit,
      include: TEMPLATE_LABEL,
    }),
    prisma.waScheduledMessage.count({ where }),
  ]);

  // Who each one is going to. `conversationId` is a bare column (no Prisma
  // relation), so this is a manual join — one extra query for the whole page
  // rather than one per row. A list of send times with no recipient on it is not
  // something an operator can act on.
  const conversations = rows.length
    ? await prisma.waConversation.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.conversationId))] } },
        select: { id: true, contact: { select: { id: true, phone: true, name: true } } },
      })
    : [];
  const byConversation = new Map(conversations.map((c) => [c.id, c.contact]));
  const items = rows.map((row) => ({
    ...row,
    contact: byConversation.get(row.conversationId) ?? null,
  }));

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
}

/**
 * Cancel a still-PENDING scheduled message.
 *
 * `conversationId` is optional only because a future global cancel would not
 * have one; every current caller is the conversation-scoped route and passes it.
 * Without it the row was addressed by primary key alone, so a msgId belonging to
 * another thread cancelled fine through this conversation's URL and the audit
 * row recorded the wrong conversation — an operator reading the log later could
 * not tell which customer's follow-up had been pulled.
 */
export async function cancelScheduled(id: string, conversationId?: string) {
  const msg = await prisma.waScheduledMessage.findUnique({ where: { id } });
  if (!msg || (conversationId && msg.conversationId !== conversationId)) {
    throw new AppError('Scheduled message not found', 404, 'WA_SCHEDULED_NOT_FOUND');
  }
  if (msg.status !== 'PENDING') {
    throw new AppError(
      `Scheduled message is already ${msg.status.toLowerCase()}`,
      404,
      'WA_SCHEDULED_NOT_PENDING'
    );
  }
  // Compare-and-set on both ids (and the status): the dispatcher tick may claim
  // this row between the read above and here, and count === 0 says so.
  const { count } = await prisma.waScheduledMessage.updateMany({
    where: { id, status: 'PENDING', ...(conversationId ? { conversationId } : {}) },
    data: { status: 'CANCELLED' },
  });
  if (count === 0) {
    throw new AppError(
      'Scheduled message is already sent or cancelled',
      404,
      'WA_SCHEDULED_NOT_PENDING'
    );
  }
  // Nothing will ever send these bytes now, and no sweep looks at this prefix —
  // a cancelled attachment left behind is a customer's file sitting in the
  // bucket indefinitely with nothing referencing it. A template's header and
  // its cards' files go the same way.
  await Promise.all(scheduledRowFileKeys(msg).map((key) => discardScheduledMedia(key)));
  return {
    ...msg,
    status: 'CANCELLED' as WaScheduledMessageStatus,
    mediaKey: null,
    fileKeys: [] as string[],
  };
}

/**
 * Upload one held file to Meta, under the number this thread replies from.
 *
 * Here and not at schedule time: a media id is only good for 30 days, so taking
 * one when the operator pressed Schedule would have broken exactly the
 * long-dated sends this feature exists for. And a media id is scoped to the
 * phone-number id that uploaded it, so it must be the thread's own number.
 */
async function uploadHeldFile(
  file: HeldFile,
  senderPhoneId: string | null
): Promise<{ mediaId: string; size: number }> {
  // Read once into a Blob that goes to Meta as it is (see readR2ObjectAsBlob)
  const blob = await readR2ObjectAsBlob(file.key, file.mime);
  const mediaId = await uploadMediaToMeta(blob, file.mime, file.filename, senderPhoneId);
  if (!mediaId) {
    throw new AppError('Media upload failed', 502, 'WA_MEDIA_UPLOAD_FAILED');
  }
  return { mediaId, size: blob.size };
}

/**
 * Dispatch every PENDING scheduled message whose sendAt has arrived. Each row is
 * sent best-effort and stamped SENT (+ sentAt) or FAILED (+ error) independently,
 * so one bad row never blocks the rest. Capped per run.
 *
 * Every row is CLAIMED before it is sent. The scheduler cron fires every minute
 * and its worker runs at concurrency 2, while a single tick can spend minutes
 * making sequential Graph calls — so ticks overlap routinely. Selecting PENDING
 * rows and only marking them SENT *after* the send meant an overlapping tick
 * selected the same rows and delivered the same message to the customer twice.
 * The claim (PENDING -> SENT, compare-and-set) is the same idiom the campaign
 * worker uses, and needs no new enum value: a failure downgrades to FAILED.
 */
export async function dispatchDueScheduledMessages(): Promise<void> {
  // Belt to the per-row claim's braces: hold a cluster-wide lock so ticks
  // serialize instead of racing. TTL comfortably exceeds a full 200-row run.
  await withLock('wa:tick:scheduled', 600, dispatchDueScheduledMessagesInner);
}

/** Send one claimed scheduled row. Throws when the send fails. */
async function sendScheduledRow(m: {
  id: string;
  conversationId: string;
  kind: string;
  text: string | null;
  templateId: string | null;
  bodyParams: Prisma.JsonValue;
  templateParams: Prisma.JsonValue;
  mediaKey: string | null;
  mediaMime: string | null;
  mediaFilename: string | null;
  caption: string | null;
  createdBy: string | null;
}): Promise<void> {
  if (m.kind === 'template') {
    if (!m.templateId) {
      throw new AppError(
        'Scheduled template message has no templateId',
        400,
        'WA_TEMPLATE_REQUIRED'
      );
    }
    const bodyParams = Array.isArray(m.bodyParams)
      ? (m.bodyParams as unknown[]).map((p) => String(p))
      : undefined;
    const stored = (
      m.templateParams && typeof m.templateParams === 'object' && !Array.isArray(m.templateParams)
        ? m.templateParams
        : {}
    ) as ScheduledTemplateParamsInput;
    const { carouselCards: storedCards, ...values } = stored;

    // The header file and every card's file go up to Meta now, one at a time:
    // a ten-card carousel is ten uploads, and the number's upload limits are
    // shared with everything else it is sending.
    const hasFiles = Boolean(m.mediaKey) || Boolean(storedCards?.some((c) => c.file));
    const senderPhoneId = hasFiles ? await getConversationSenderPhoneId(m.conversationId) : null;
    const headerImageId = m.mediaKey
      ? (
          await uploadHeldFile(
            {
              key: m.mediaKey,
              mime: m.mediaMime || 'application/octet-stream',
              filename: m.mediaFilename || 'file',
            },
            senderPhoneId
          )
        ).mediaId
      : undefined;
    const carouselCards: Array<Omit<ScheduledCarouselCard, 'file'> & { headerMediaId?: string }> =
      [];
    for (const { file, ...card } of storedCards ?? []) {
      carouselCards.push(
        file
          ? { ...card, headerMediaId: (await uploadHeldFile(file, senderPhoneId)).mediaId }
          : card
      );
    }

    await sendTemplateToConversation(m.conversationId, m.createdBy ?? null, {
      ...values,
      templateId: m.templateId,
      bodyParams,
      ...(headerImageId
        ? {
            headerImageId,
            // A document header shows this name on the handset
            headerMediaFilename: values.headerMediaFilename || m.mediaFilename || undefined,
          }
        : {}),
      ...(storedCards ? { carouselCards } : {}),
    });
    return;
  }

  if (m.kind === 'media') {
    if (!m.mediaKey) {
      throw new AppError('Scheduled media message has no file', 400, 'WA_MEDIA_REQUIRED');
    }
    const mime = m.mediaMime || 'application/octet-stream';
    const filename = m.mediaFilename || 'file';
    const senderPhoneId = await getConversationSenderPhoneId(m.conversationId);
    const { mediaId, size } = await uploadHeldFile(
      { key: m.mediaKey, mime, filename },
      senderPhoneId
    );
    const kind = mediaKindForMime(mime, size);
    await sendMediaMessage(m.conversationId, m.createdBy ?? null, {
      kind,
      mediaId,
      mime,
      caption: m.caption ?? undefined,
      filename: kind === 'document' ? filename : undefined,
      size,
    });
    return;
  }

  await sendSessionMessage(m.conversationId, m.createdBy ?? null, {
    type: 'text',
    text: m.text ?? '',
  });
}

async function dispatchDueScheduledMessagesInner(): Promise<void> {
  const due = await prisma.waScheduledMessage.findMany({
    where: { status: 'PENDING', sendAt: { lte: new Date() } },
    orderBy: { sendAt: 'asc' },
    take: 200,
  });
  if (due.length === 0) return;

  // Every conversation these messages belong to, so each send can take a slot on
  // the right number's throttle.
  const conversations = await prisma.waConversation.findMany({
    where: { id: { in: due.map((m) => m.conversationId) } },
    select: { id: true, channelId: true },
  });
  const channelByConversation = new Map(conversations.map((c) => [c.id, c.channelId]));
  const defaultThrottle = parseInt(env.WHATSAPP_DEFAULT_THROTTLE_PER_SEC, 10) || 15;

  let sent = 0;
  for (const m of due) {
    // Claim it. count === 0 means a concurrent tick got there first.
    const claim = await prisma.waScheduledMessage.updateMany({
      where: { id: m.id, status: 'PENDING' },
      data: { status: 'SENT', sentAt: new Date() },
    });
    if (claim.count === 0) continue;

    const ownedFiles = scheduledRowFileKeys(m);
    try {
      // Share the campaign worker's per-number governor. Send-later dispatch
      // used to bypass it entirely, so a tick that found 200 due messages fired
      // 200 back-to-back Graph calls at a number whose operator-configured
      // ceiling was 15/s — the limit was enforced everywhere except here.
      // A 130429 throw is caught below and simply defers the message.
      const channelId = channelByConversation.get(m.conversationId);
      if (channelId) await acquireChannelSendSlot(channelId, defaultThrottle);

      await sendScheduledRow(m);
    } catch (e) {
      // Downgrade the optimistic claim. A throttle rejection is not a failure —
      // roll it back to PENDING so the next tick picks it up, rather than
      // burning the message because the number was momentarily saturated.
      const code = (e as { code?: string }).code;
      const deferrable = code === '130429';
      await prisma.waScheduledMessage
        .update({
          where: { id: m.id },
          data: deferrable
            ? { status: 'PENDING', sentAt: null }
            : {
                status: 'FAILED',
                sentAt: null,
                error: (e as Error).message.slice(0, 500),
                // Nothing retries a FAILED row (scheduling again uploads afresh),
                // so its files would sit in the bucket for good, named by a row
                // the nightly sweep must treat as their owner.
                mediaKey: null,
                fileKeys: [],
              },
        })
        .catch(() => {});
      if (!deferrable) {
        await Promise.all(ownedFiles.map((key) => discardScheduledMedia(key)));
        logger.warn(`Scheduled WhatsApp message ${m.id} send failed: ${(e as Error).message}`);
      }
      continue;
    }

    // Sent. Bookkeeping from here on is logged, never thrown: a failure to tidy
    // up must not mark a message FAILED that the customer has already received.
    sent++;
    // The staged copies are dead weight now, and they are copies of
    // customer-bound files, so they do not linger.
    await Promise.all(ownedFiles.map((key) => discardScheduledMedia(key)));
    await prisma.waScheduledMessage
      .update({
        where: { id: m.id },
        // Already claimed as SENT above; just clear any error from a prior attempt.
        data: { error: null, ...(ownedFiles.length ? { mediaKey: null, fileKeys: [] } : {}) },
      })
      .catch((e: unknown) => {
        logger.warn(
          `Scheduled WhatsApp message ${m.id} was sent but its row could not be tidied: ${
            (e as Error).message
          }`
        );
      });
  }
  logger.info(`WhatsApp scheduled-message dispatch: ${sent}/${due.length} sent`);
}
