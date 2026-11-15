import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { sendInteractiveMessage, type InteractiveInput } from './whatsapp-send.service';
import {
  assertAutoMediaUsable,
  releaseAutoMediaOwner,
  syncAutoMediaOwner,
} from './whatsapp-auto-media.service';
import {
  readReplyContent,
  splitReplyContent,
  type WaReplyContent,
} from '../utils/wa-reply-content';

/**
 * FAQ entries shown to customers as an interactive list; tapping one sends the
 * saved answer (see whatsapp-autoreply.service), which may be any WhatsApp
 * message (`answerContent`: a photo, a document, buttons...), not only text.
 * An agent can send the menu, or one answer, from a chat as well.
 */

const owner = (id: string) => `faq:${id}`;

const jsonOrNull = (v: WaReplyContent | null) =>
  v ? (v as unknown as Prisma.InputJsonValue) : Prisma.DbNull;

export function listFaqs() {
  return prisma.waFaq.findMany({ orderBy: [{ order: 'asc' }, { createdAt: 'asc' }] });
}

/** Only the active FAQs, capped at 10 (WhatsApp interactive-list row limit). */
export function listActiveFaqsForMenu() {
  return prisma.waFaq.findMany({
    where: { isActive: true },
    orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    take: 10,
  });
}

/** The text and content columns for what the editor sent. */
function columns(input: { answer?: string | null; answerContent?: WaReplyContent | null }) {
  if (input.answerContent) {
    const split = splitReplyContent(input.answerContent);
    return { answer: split.text ?? '', answerContent: split.content };
  }
  return { answer: (input.answer ?? '').trim(), answerContent: null };
}

export async function createFaq(data: {
  question: string;
  answer?: string | null;
  answerContent?: WaReplyContent | null;
  order?: number;
  isActive?: boolean;
  createdBy?: string | null;
}) {
  await assertAutoMediaUsable(data.answerContent, null);
  const cols = columns(data);
  const row = await prisma.waFaq.create({
    data: {
      question: data.question,
      answer: cols.answer,
      answerContent: jsonOrNull(cols.answerContent),
      ...(data.order !== undefined ? { order: data.order } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      createdBy: data.createdBy ?? null,
    },
  });
  await syncAutoMediaOwner(owner(row.id), cols.answerContent);
  return row;
}

export async function updateFaq(
  id: string,
  data: {
    question?: string;
    answer?: string | null;
    answerContent?: WaReplyContent | null;
    order?: number;
    isActive?: boolean;
  }
) {
  const before = await prisma.waFaq.findUnique({ where: { id } });
  if (!before) throw new AppError('FAQ not found', 404, 'WA_FAQ_NOT_FOUND');
  const touchesAnswer = data.answer !== undefined || data.answerContent !== undefined;
  if (touchesAnswer) await assertAutoMediaUsable(data.answerContent, owner(id));
  const cols = touchesAnswer ? columns(data) : null;
  const row = await prisma.waFaq.update({
    where: { id },
    data: {
      ...(data.question !== undefined ? { question: data.question } : {}),
      ...(cols ? { answer: cols.answer, answerContent: jsonOrNull(cols.answerContent) } : {}),
      ...(data.order !== undefined ? { order: data.order } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    },
  });
  if (cols) {
    await syncAutoMediaOwner(owner(id), cols.answerContent, readReplyContent(before.answerContent));
  }
  return row;
}

export async function deleteFaq(id: string) {
  const row = await prisma.waFaq.delete({ where: { id } });
  await releaseAutoMediaOwner(owner(id));
  return row;
}

/**
 * Persist a new display ordering from an array of FAQ ids.
 *
 * The id set is compared against what is stored before anything is written. A
 * drag-and-drop reorder sent from a page whose list is stale — someone deleted a
 * FAQ in another tab, or added one — used to hit `update` on a row that no
 * longer exists, and P2025 escaped the transaction as a 500: the operator saw a
 * generic failure and NO part of their reordering was applied, with nothing
 * saying why. A 400 naming the cause lets the page refetch and retry.
 */
export async function reorderFaqs(ids: string[]) {
  const stored = await prisma.waFaq.findMany({ select: { id: true } });
  const storedIds = new Set(stored.map((f) => f.id));
  const seen = new Set<string>();
  for (const id of ids) {
    if (!storedIds.has(id) || seen.has(id)) {
      throw new AppError(
        'The FAQ list has changed since this page was loaded — reload and try again',
        400,
        'WA_FAQ_REORDER_STALE'
      );
    }
    seen.add(id);
  }
  if (seen.size !== storedIds.size) {
    throw new AppError(
      'The FAQ list has changed since this page was loaded — reload and try again',
      400,
      'WA_FAQ_REORDER_STALE'
    );
  }
  await prisma.$transaction(
    ids.map((id, i) => prisma.waFaq.update({ where: { id }, data: { order: i } }))
  );
  return listFaqs();
}

/**
 * The FAQ menu as a WhatsApp list: one row per active FAQ, its id `faq_<id>` so
 * a tap is answered with that FAQ. WhatsApp caps a row title at 24 characters,
 * so a longer question also goes into the row's description.
 */
export function faqMenuInteractive(
  faqs: Array<{ id: string; question: string }>
): InteractiveInput {
  return {
    kind: 'list',
    bodyText: 'Frequently asked questions — tap a topic and we’ll reply right away.',
    listButton: 'View topics',
    sections: [
      {
        title: 'FAQs',
        rows: faqs.map((f) => ({
          id: `faq_${f.id}`,
          title: f.question.slice(0, 24),
          ...(f.question.length > 24 ? { description: f.question.slice(0, 72) } : {}),
        })),
      },
    ],
  };
}

/** An FAQ's answer as the message it sends: its content, or its text. */
export function faqAnswerContent(faq: { answer: string; answerContent: unknown }): WaReplyContent {
  return readReplyContent(faq.answerContent) ?? { type: 'text', text: faq.answer };
}

/** Send the FAQ menu into a chat by hand (an agent, from the composer). */
export async function sendFaqMenuTo(
  conversationId: string,
  actorUserId: string,
  contextWamid?: string | null
) {
  const faqs = await listActiveFaqsForMenu();
  if (faqs.length === 0) {
    throw new AppError('There are no active FAQs to show', 409, 'WA_FAQ_NONE');
  }
  return sendInteractiveMessage(conversationId, actorUserId, {
    ...faqMenuInteractive(faqs),
    contextWamid: contextWamid ?? null,
  });
}

/** Send one FAQ's answer into a chat by hand. */
export async function sendFaqAnswerTo(
  conversationId: string,
  faqId: string,
  actorUserId: string,
  contextWamid?: string | null
) {
  const faq = await prisma.waFaq.findUnique({ where: { id: faqId } });
  if (!faq) throw new AppError('FAQ not found', 404, 'WA_FAQ_NOT_FOUND');
  // Loaded here: the sender brings the Graph stack, which nothing else in this
  // file (the auto-reply engine's menu and answer helpers) needs
  const { sendReplyContent } = await import('./whatsapp-reply-content.service');
  return sendReplyContent(conversationId, faqAnswerContent(faq), { actorUserId, contextWamid });
}
