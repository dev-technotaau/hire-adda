import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import { AppError } from '../middleware/error';

/**
 * The send API: a system of yours (a website, a CRM, an order system) sends a
 * WhatsApp message with a key made under Settings. A template reaches anyone
 * who opted in; plain text only someone who wrote in the last 24 hours. Every
 * rule a console send keeps applies (opt-out, the do-not-contact list, a block).
 *
 * A retry with the same idempotency key is answered with the first send's
 * result, never a second message. Each key has a limit a minute.
 */

export interface ApiSendInput {
  /** The customer's number, with its country code */
  to: string;
  /** Plain text (only inside the 24-hour window) */
  text?: string;
  /** An approved template, by name and language */
  template?: {
    name: string;
    language?: string;
    /** {{1}}, {{2}}… in order */
    variables?: string[];
    /** Named variables, for a template that uses them */
    namedVariables?: Record<string, string>;
    headerText?: string;
    headerMediaUrl?: string;
    headerMediaType?: 'image' | 'video' | 'document';
    headerMediaFilename?: string;
    /** Values for the dynamic URL buttons, in order */
    buttonUrlParams?: string[];
    couponCode?: string;
    otpCode?: string;
  };
  /** Your id for this send: a retry with it returns the first send's result */
  idempotencyKey?: string;
}

export interface ApiSendResult {
  id: string;
  status: string;
  messageId: string | null;
  wamid: string | null;
  conversationId: string | null;
  contactId: string | null;
  /** True when this answers a retry (nothing new was sent) */
  duplicate?: boolean;
}

const DEFAULT_PER_MINUTE = 60;

async function underLimit(keyId: string, perMinute: number | null): Promise<boolean> {
  const minute = Math.floor(Date.now() / 60_000);
  const counter = `wa:apisend:${keyId}:${minute}`;
  try {
    const n = await redis.incr(counter);
    if (n === 1) await redis.expire(counter, 70);
    return n <= (perMinute ?? DEFAULT_PER_MINUTE);
  } catch {
    // Redis down: sending is not the place to fail closed on a counter
    return true;
  }
}

function resultOf(
  row: {
    id: string;
    status: string;
    messageId: string | null;
    conversationId: string | null;
    contactId: string | null;
  },
  wamid: string | null,
  duplicate = false
): ApiSendResult {
  return {
    id: row.id,
    status: row.status,
    messageId: row.messageId,
    wamid,
    conversationId: row.conversationId,
    contactId: row.contactId,
    ...(duplicate ? { duplicate: true } : {}),
  };
}

export async function apiSend(
  keyId: string,
  perMinute: number | null,
  input: ApiSendInput
): Promise<ApiSendResult> {
  if (!input.text?.trim() && !input.template?.name) {
    throw new AppError('Send text or a template', 400, 'WA_API_SEND_EMPTY');
  }
  const idem = input.idempotencyKey?.trim() || null;
  if (idem) {
    const earlier = await prisma.waApiSend.findUnique({
      where: { keyId_idempotencyKey: { keyId, idempotencyKey: idem } },
    });
    if (earlier) {
      const msg = earlier.messageId
        ? await prisma.waMessage.findUnique({
            where: { id: earlier.messageId },
            select: { wamid: true },
          })
        : null;
      return resultOf(earlier, msg?.wamid ?? null, true);
    }
  }
  if (!(await underLimit(keyId, perMinute))) {
    throw new AppError(
      `This key may send ${perMinute ?? DEFAULT_PER_MINUTE} messages a minute`,
      429,
      'WA_API_SEND_RATE'
    );
  }

  const { upsertContactByPhone } = await import('./whatsapp-contact.service');
  const { getConversationForOutbound } = await import('./whatsapp-conversation.service');
  const { getDefaultChannel } = await import('./whatsapp-channel.service');
  const digits = input.to.replace(/[^\d+]/g, '');
  if (digits.replace(/\D/g, '').length < 8) {
    throw new AppError('"to" must be a phone number with its country code', 400, 'WA_API_SEND_TO');
  }
  const contact = await upsertContactByPhone(digits, {});
  const channel = await getDefaultChannel();
  if (!channel) throw new AppError('No WhatsApp number is set up', 503, 'WA_NO_CHANNEL');
  const conversation = await getConversationForOutbound(contact.id, channel.id);

  let message: { id: string; wamid: string | null; status: string } | null = null;
  let error: string | null = null;
  try {
    if (input.template?.name) {
      const t = input.template;
      const template = await prisma.waTemplate.findFirst({
        where: {
          name: t.name,
          ...(t.language ? { language: t.language } : {}),
          status: 'APPROVED',
        },
        orderBy: { updatedAt: 'desc' },
        select: { id: true },
      });
      if (!template) {
        throw new AppError(
          `No approved template "${t.name}"${t.language ? ` in ${t.language}` : ''}`,
          404,
          'WA_API_SEND_TEMPLATE'
        );
      }
      const { sendTemplateToConversation } = await import('./whatsapp-send.service');
      message = (await sendTemplateToConversation(conversation.id, null, {
        templateId: template.id,
        ...(t.variables?.length ? { bodyParams: t.variables.map(String) } : {}),
        ...(t.namedVariables
          ? {
              bodyNamedParams: Object.entries(t.namedVariables).map(([name, text]) => ({
                name,
                text: String(text),
              })),
            }
          : {}),
        ...(t.headerText ? { headerText: t.headerText } : {}),
        ...(t.headerMediaUrl ? { headerMediaUrl: t.headerMediaUrl } : {}),
        ...(t.headerMediaType ? { headerMediaType: t.headerMediaType } : {}),
        ...(t.headerMediaFilename ? { headerMediaFilename: t.headerMediaFilename } : {}),
        ...(t.buttonUrlParams?.length ? { buttonUrlParams: t.buttonUrlParams.map(String) } : {}),
        ...(t.couponCode ? { couponCode: t.couponCode } : {}),
        ...(t.otpCode ? { otpCode: t.otpCode } : {}),
      })) as unknown as { id: string; wamid: string | null; status: string };
    } else {
      const { sendSessionMessage } = await import('./whatsapp-send.service');
      message = (await sendSessionMessage(conversation.id, null, {
        type: 'text',
        text: String(input.text).slice(0, 4096),
      })) as unknown as { id: string; wamid: string | null; status: string };
    }
  } catch (e) {
    error = (e as Error).message?.slice(0, 300) || 'failed';
    const row = await prisma.waApiSend
      .create({
        data: {
          keyId,
          idempotencyKey: idem,
          conversationId: conversation.id,
          contactId: contact.id,
          status: 'failed',
          error,
        },
      })
      .catch((err: unknown) =>
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
          ? null
          : Promise.reject(err)
      );
    void row;
    throw e;
  }
  const failed = message?.status === 'FAILED';
  const row = await prisma.waApiSend.create({
    data: {
      keyId,
      idempotencyKey: idem,
      messageId: message?.id ?? null,
      conversationId: conversation.id,
      contactId: contact.id,
      status: failed ? 'failed' : 'sent',
      ...(failed ? { error: 'WhatsApp refused it' } : {}),
    },
  });
  return resultOf(row, message?.wamid ?? null);
}

/** Daily: the record of sends older than 90 days goes */
export async function pruneApiSends(): Promise<number> {
  const res = await prisma.waApiSend.deleteMany({
    where: { createdAt: { lt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) } },
  });
  return res.count;
}
