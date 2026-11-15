import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { hasContactTokens, resolveContactTokens } from '../utils/wa-contact-tokens';
import { readReplyContent } from '../utils/wa-reply-content';
import type { StoredFileRef, WaReplyContent } from '../utils/wa-reply-content';
import { getConversationSenderPhoneId } from './whatsapp-conversation.service';
import { uploadMediaToMeta } from './whatsapp.service';
import { readR2ObjectAsBlob } from './storage.service';
import {
  sendContacts,
  sendInteractiveMessage,
  sendLocation,
  sendMediaMessage,
  sendSessionMessage,
  sendTemplateToConversation,
  type InteractiveInput,
  type SendPolicy,
} from './whatsapp-send.service';
import { archiveSentTemplateMedia } from './whatsapp-media.service';
import { resolveTemplateVars } from './whatsapp-campaign.service';

/**
 * Send any automatic reply (utils/wa-reply-content): the welcome and away
 * messages, FAQ answers, saved replies, keyword rule replies and bot steps.
 *
 * Each kind goes through the same send path an agent's message of that kind
 * takes, so the 24-hour window, the contact's block and suppression and Meta's
 * per-type checks all apply. Our files (WaAutoMedia) are uploaded to Meta when
 * they are sent, under the number the conversation replies from, and the media
 * id is then reused for 25 days: Meta keeps media for 30.
 */

/** How long one Meta upload of a file is reused. */
export const META_MEDIA_REUSE_MS = 25 * 24 * 60 * 60 * 1000;

/**
 * A Meta media id for one of our files, under the number this conversation
 * replies from: reused for 25 days, uploaded otherwise. A Meta media id is
 * scoped to the phone-number id that uploaded it.
 */
async function metaMediaIdFor(file: StoredFileRef, conversationId: string): Promise<string> {
  const row = await prisma.waAutoMedia.findUnique({ where: { key: file.key } });
  if (!row) {
    throw new AppError(
      'A file this reply sends is no longer available. Edit the reply and attach it again.',
      409,
      'WA_AUTO_MEDIA_MISSING'
    );
  }
  const phoneId = await getConversationSenderPhoneId(conversationId);
  const slot = phoneId ?? 'default';
  const ids = (row.metaIds && typeof row.metaIds === 'object' ? row.metaIds : {}) as Record<
    string,
    { id?: string; at?: string }
  >;
  const hit = ids[slot];
  if (hit?.id && hit.at && Date.now() - Date.parse(hit.at) < META_MEDIA_REUSE_MS) return hit.id;

  const blob = await readR2ObjectAsBlob(row.key, row.mime);
  const mediaId = await uploadMediaToMeta(blob, row.mime, row.filename, phoneId);
  if (!mediaId) {
    throw new AppError(
      'Media upload failed (WhatsApp not configured)',
      502,
      'WA_MEDIA_UPLOAD_FAILED'
    );
  }
  // Merged into what is there: another worker may have written another number's
  // id in the meantime, and overwriting it would only cost a second upload
  const entry = JSON.stringify({ [slot]: { id: mediaId, at: new Date().toISOString() } });
  await prisma.$executeRaw`
    UPDATE "WaAutoMedia"
       SET "metaIds" = COALESCE("metaIds", '{}'::jsonb) || ${entry}::jsonb
     WHERE "key" = ${row.key}`.catch((err: unknown) =>
    logger.warn(
      `WhatsApp auto media: could not keep the media id of ${row.key}: ${(err as Error).message}`
    )
  );
  return mediaId;
}

export interface SendReplyOptions {
  /** The agent sending it, or null for the bot (the default) */
  actorUserId?: string | null;
  /** The message it quotes */
  contextWamid?: string | null;
  /**
   * Applied to every text the reply carries (its text, caption, body, footer,
   * header and card captions): a bot step's `{{slot}}` values. Contact tokens
   * (`{{name}}`) are filled in after it either way.
   */
  transform?: (text: string) => string;
  /**
   * Past the do-not-contact list: only the opt-out confirmation, which answers
   * the very message that put the customer on it. Never with a template.
   */
  bypassSuppression?: boolean;
}

/** Every text in a reply that a transform or a contact token can change. */
function replyTexts(content: WaReplyContent): string[] {
  switch (content.type) {
    case 'text':
      return [content.text];
    case 'media':
      return content.caption ? [content.caption] : [];
    case 'interactive':
      return [
        content.interactive.bodyText,
        content.interactive.footerText ?? '',
        content.interactive.header?.text ?? '',
        ...(content.interactive.cards ?? []).map((c) => c.body ?? ''),
      ];
    default:
      return [];
  }
}

type SentMessage = Awaited<ReturnType<typeof sendSessionMessage>>;

/**
 * Send one reply into a conversation, whatever it is. Returns the stored
 * message: a send Meta refused comes back FAILED rather than thrown (the
 * auto-reply engine's assertDelivered decides whether to retry).
 */
export async function sendReplyContent(
  conversationId: string,
  content: WaReplyContent,
  opts: SendReplyOptions = {}
): Promise<SentMessage> {
  const actor = opts.actorUserId ?? null;
  const contextWamid = opts.contextWamid ?? null;
  // Past the do-not-contact list only when asked; otherwise every send below is
  // called exactly as it always was
  const policy: [] | [SendPolicy] = opts.bypassSuppression ? [{ bypassSuppression: true }] : [];
  if (opts.bypassSuppression && content.type === 'template') {
    throw new AppError(
      'A template cannot be sent past the do-not-contact list',
      400,
      'WA_REPLY_TEMPLATE_SUPPRESSED'
    );
  }

  // The contact, once, when anything needs it: a token in a text, or a
  // template's variables
  const needsContact =
    content.type === 'template' ||
    replyTexts(content).some((t) => hasContactTokens(opts.transform ? opts.transform(t) : t));
  const contact = needsContact
    ? ((
        await prisma.waConversation.findUnique({
          where: { id: conversationId },
          select: {
            contact: { select: { name: true, profileName: true, phone: true, attributes: true } },
          },
        })
      )?.contact ?? null)
    : null;
  const text = (raw: string | null | undefined): string => {
    let out = raw ?? '';
    if (opts.transform) out = opts.transform(out);
    if (contact && hasContactTokens(out)) out = resolveContactTokens(out, contact);
    return out.trim();
  };

  switch (content.type) {
    case 'text':
      return sendSessionMessage(
        conversationId,
        actor,
        {
          type: 'text',
          text: text(content.text),
          ...(contextWamid ? { contextWamid } : {}),
        },
        ...policy
      );

    case 'media': {
      const mediaId = content.file ? await metaMediaIdFor(content.file, conversationId) : undefined;
      const caption =
        content.kind === 'audio' || content.kind === 'sticker' ? '' : text(content.caption);
      const sent = await sendMediaMessage(
        conversationId,
        actor,
        {
          kind: content.kind,
          ...(mediaId ? { mediaId } : { link: content.link }),
          ...(content.file ? { mime: content.file.mime, size: content.file.size } : {}),
          ...(caption ? { caption } : {}),
          ...(content.kind === 'document'
            ? { filename: content.filename || content.file?.filename }
            : {}),
          contextWamid,
        },
        ...policy
      );
      // The inbox shows it after Meta's copy expires, from one shared archive
      if (mediaId) void archiveSentTemplateMedia([{ mediaId, format: content.kind }]);
      return sent;
    }

    case 'interactive': {
      const src = content.interactive;
      const archive: Array<{ mediaId: string; format: string }> = [];
      let header: InteractiveInput['header'];
      if (src.header?.type === 'text') {
        header = { type: 'text', text: text(src.header.text) };
      } else if (src.header?.file) {
        const id = await metaMediaIdFor(src.header.file, conversationId);
        archive.push({ mediaId: id, format: src.header.type });
        header = {
          type: src.header.type,
          id,
          ...(src.header.type === 'document'
            ? { filename: src.header.filename || src.header.file.filename }
            : {}),
        };
      } else if (src.header) {
        header = {
          type: src.header.type,
          ...(src.header.link ? { link: src.header.link } : {}),
          ...(src.header.id ? { id: src.header.id } : {}),
          ...(src.header.filename ? { filename: src.header.filename } : {}),
        };
      }
      const cards = src.cards
        ? await Promise.all(
            src.cards.map(async (card) => {
              const { file, ...rest } = card.header;
              let cardHeader: { type: 'image' | 'video'; link?: string; id?: string } = rest;
              if (file) {
                const id = await metaMediaIdFor(file, conversationId);
                archive.push({ mediaId: id, format: rest.type });
                cardHeader = { type: rest.type, id };
              }
              return {
                header: cardHeader,
                ...(card.body ? { body: text(card.body) } : {}),
                ...(card.buttons ? { buttons: card.buttons } : {}),
                ...(card.cta ? { cta: card.cta } : {}),
              };
            })
          )
        : undefined;
      const input: InteractiveInput = {
        ...(src as Omit<InteractiveInput, 'header' | 'cards'>),
        bodyText: text(src.bodyText),
        ...(src.footerText ? { footerText: text(src.footerText) } : {}),
        ...(header ? { header } : {}),
        ...(cards ? { cards } : {}),
        contextWamid,
      };
      const sent = await sendInteractiveMessage(conversationId, actor, input, ...policy);
      if (archive.length > 0) void archiveSentTemplateMedia(archive);
      return sent;
    }

    case 'location':
      return sendLocation(
        conversationId,
        actor,
        {
          latitude: content.latitude,
          longitude: content.longitude,
          ...(content.name ? { name: content.name } : {}),
          ...(content.address ? { address: content.address } : {}),
          contextWamid,
        },
        ...policy
      );

    case 'contacts':
      return sendContacts(
        conversationId,
        actor,
        { contacts: content.contacts, contextWamid },
        ...policy
      );

    case 'template':
      return sendTemplateToConversation(conversationId, actor, {
        templateId: content.templateId,
        bodyParams: contact ? resolveTemplateVars(content.variables, contact) : [],
      });

    default:
      throw new AppError(
        'This reply has a kind of message that cannot be sent',
        400,
        'WA_REPLY_KIND'
      );
  }
}

/**
 * The opt-out confirmation when it is more than text (a photo, buttons...):
 * past the do-not-contact list the customer's own STOP has just put them on,
 * inside the window that message opened. Never a template. Null when there is
 * no whole message stored.
 */
export async function sendOptOutConfirmationContent(
  conversationId: string,
  raw: unknown
): Promise<SentMessage | null> {
  const content = readReplyContent(raw);
  if (!content) return null;
  return sendReplyContent(conversationId, content, { bypassSuppression: true });
}
