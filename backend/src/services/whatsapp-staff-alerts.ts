import logger from '../config/logger';

/**
 * WhatsApp alerts to one admin: a conversation assigned to them, or an
 * @mention in a conversation note.
 *
 * The WhatsApp Cloud Module tells the person over their own socket only
 * (`emitWaToOperator`), which reaches them while the inbox is open. Hire Adda
 * also writes the bell and sends FCM / web push (decision D5, 13 Nov 2026), so
 * an assignment or a mention reaches someone who isn't looking at the inbox.
 * Never email. Category `admin` like other staff alerts, so the user's
 * notification preferences apply. Personal FYIs, not shared work items, so no
 * `workItem` tag (nothing for other admins' copies to settle).
 *
 * Fire-and-forget: an alert must never fail the assignment or the note.
 */

const INBOX_PATH = '/super-admin/whatsapp';

function inboxLink(conversationId: string): string {
  return `${INBOX_PATH}?c=${encodeURIComponent(conversationId)}`;
}

async function send(params: {
  userId: string;
  title: string;
  message: string;
  /** The chat it is about; null for an alert about a contact with no chat */
  conversationId: string | null;
  event: 'assigned' | 'mention' | 'sla_warn' | 'sla_breach' | 'low_rating' | 'automation' | 'group';
  /** Where it opens, when that is not a chat */
  link?: string;
}): Promise<void> {
  try {
    const { notificationService } = await import('./notification.service');
    await notificationService.send({
      userId: params.userId,
      title: params.title,
      message: params.message,
      category: 'admin',
      link: params.link ?? (params.conversationId ? inboxLink(params.conversationId) : INBOX_PATH),
      metadata: { whatsappConversationId: params.conversationId, whatsappEvent: params.event },
      channels: ['in_app', 'fcm', 'web_push'],
    });
  } catch (err) {
    logger.warn(`WhatsApp staff alert (${params.event}) failed: ${(err as Error).message}`);
  }
}

/** The assignee of a conversation, told it is now theirs. */
export function alertConversationAssigned(
  userId: string,
  conversationId: string,
  contactName: string
): void {
  void send({
    userId,
    conversationId,
    event: 'assigned',
    title: 'WhatsApp conversation assigned to you',
    message: `${contactName} is now yours in the WhatsApp inbox.`,
  });
}

/**
 * Routing alerts (whatsapp-routing.service): a chat close to its reply target
 * (to its assignee, or the managers when nobody has it), past it (to the
 * managers and the assignee), or rated low by its customer.
 */
export function alertRoutingEvent(
  kind: 'sla_warn' | 'sla_breach' | 'low_rating',
  userId: string,
  conversationId: string,
  details: { contactName: string; minutes?: number; score?: number }
): void {
  const who = details.contactName || 'A customer';
  const copy = {
    sla_warn: {
      title: 'A WhatsApp reply is nearly due',
      message: `${who} has waited most of the ${details.minutes ?? ''} minutes allowed for a reply.`,
    },
    sla_breach: {
      title: 'A WhatsApp reply is overdue',
      message: `${who} has waited longer than the ${details.minutes ?? ''} minutes allowed for a reply.`,
    },
    low_rating: {
      title: 'A low WhatsApp rating',
      message: `${who} rated the conversation ${details.score ?? ''} out of 5.`,
    },
  }[kind];
  void send({ userId, conversationId, event: kind, ...copy });
}

/** An admin @mentioned in a conversation note. */
export function alertNoteMention(
  userId: string,
  conversationId: string,
  details: { authorName: string; contactName: string; excerpt: string }
): void {
  const excerpt =
    details.excerpt.length > 140 ? `${details.excerpt.slice(0, 139).trimEnd()}…` : details.excerpt;
  void send({
    userId,
    conversationId,
    event: 'mention',
    title: `${details.authorName} mentioned you in a WhatsApp note`,
    message: `On ${details.contactName}: “${excerpt}”`,
  });
}

/** An automation's "tell someone" step (whatsapp-automation.service). */
export function alertAutomationNotice(
  userId: string,
  conversationId: string | null,
  title: string,
  message: string
): void {
  void send({ userId, conversationId, event: 'automation', title, message });
}

/** Group news (whatsapp-groups.service): a join request, a suspension, a refusal */
export function alertGroupNotice(
  userId: string,
  groupId: string,
  title: string,
  message: string
): void {
  void send({
    userId,
    conversationId: null,
    event: 'group',
    title,
    message,
    link: `${INBOX_PATH}/groups?g=${encodeURIComponent(groupId)}`,
  });
}
