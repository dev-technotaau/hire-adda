import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { emitWa } from '../utils/whatsapp-realtime';
import { sendReadReceipt } from './whatsapp.service';
import type { Prisma, WaConversationStatus } from '@prisma/client';

const WINDOW_MS = 24 * 60 * 60 * 1000;

/** Whether the 24h customer-service window is currently open. */
export function windowOpen(windowExpiresAt: Date | null): boolean {
  return !!windowExpiresAt && windowExpiresAt.getTime() > Date.now();
}

export async function getOrCreateConversation(channelId: string, contactId: string) {
  return prisma.waConversation.upsert({
    where: { channelId_contactId: { channelId, contactId } },
    update: {},
    create: { channelId, contactId },
  });
}

export async function list(params: {
  status?: WaConversationStatus;
  assignedTo?: string;
  q?: string;
  unreadOnly?: boolean;
  onPlatform?: boolean;
  searchMessages?: boolean;
  includeArchived?: boolean;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, params.limit ?? 30);
  const contactWhere: Prisma.WaContactWhereInput = {
    ...(params.onPlatform === true ? { userId: { not: null } } : {}),
    ...(params.onPlatform === false ? { userId: null } : {}),
    ...(params.q
      ? {
          OR: [
            { phone: { contains: params.q } },
            { name: { contains: params.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  // When `searchMessages` is requested with a query, broaden the match so a
  // conversation surfaces when EITHER the contact (name/phone) OR any of its
  // messages' text matches `q` (case-insensitive). Otherwise keep the plain
  // contact-scoped filter.
  const convOr: Prisma.WaConversationWhereInput[] =
    params.q && params.searchMessages
      ? [
          ...(Object.keys(contactWhere).length ? [{ contact: contactWhere }] : []),
          { messages: { some: { text: { contains: params.q, mode: 'insensitive' } } } },
        ]
      : [];
  const where: Prisma.WaConversationWhereInput = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.assignedTo ? { assignedTo: params.assignedTo } : {}),
    ...(params.unreadOnly ? { unreadCount: { gt: 0 } } : {}),
    // Hide archived conversations unless explicitly asked for.
    ...(params.includeArchived ? {} : { archivedAt: null }),
    ...(convOr.length
      ? { OR: convOr }
      : Object.keys(contactWhere).length
        ? { contact: contactWhere }
        : {}),
  };
  const [items, total] = await Promise.all([
    prisma.waConversation.findMany({
      where,
      orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
      skip: (page - 1) * limit,
      take: limit,
      include: {
        contact: {
          select: {
            id: true,
            phone: true,
            name: true,
            userId: true,
            optInStatus: true,
            isBlocked: true,
            // On-platform contacts link to a Hire Adda account — surface its
            // avatar so the inbox can show a real photo (WhatsApp's Cloud API
            // does NOT expose customers' WhatsApp profile pictures).
            user: { select: { avatar: true } },
          },
        },
      },
    }),
    prisma.waConversation.count({ where }),
  ]);
  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    hasMore: page * limit < total,
  };
}

export async function getById(id: string) {
  return prisma.waConversation.findUnique({
    where: { id },
    include: {
      contact: { include: { user: { select: { avatar: true } } } },
      channel: { select: { id: true, displayPhone: true } },
    },
  });
}

/** Thread messages, chronological, paginated backward via `before` (ISO date). */
export async function getThread(
  conversationId: string,
  params: { before?: string; limit?: number }
) {
  const limit = Math.min(100, params.limit ?? 50);
  const messages = await prisma.waMessage.findMany({
    where: {
      conversationId,
      deletedAt: null, // hide messages soft-deleted ("delete for me") from the inbox
      ...(params.before ? { createdAt: { lt: new Date(params.before) } } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
  return messages.reverse();
}

/**
 * "Delete for me": soft-delete one or more messages from the admin inbox view.
 * The WhatsApp Cloud API has no revoke endpoint, so this never touches the
 * customer's device — it only hides the messages on our side. Scoped to the
 * conversation so callers can't delete arbitrary message ids. Returns the count
 * actually hidden (already-deleted / foreign ids are ignored).
 */
export async function deleteMessagesForMe(conversationId: string, messageIds: string[]) {
  const ids = [...new Set(messageIds)].filter((x) => typeof x === 'string' && x);
  if (ids.length === 0) return { deleted: 0 };
  const res = await prisma.waMessage.updateMany({
    where: { conversationId, id: { in: ids }, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  if (res.count > 0) {
    // Refresh any other admin sessions viewing this thread (no message payload →
    // the inbox handler just re-fetches; deleted rows won't return).
    emitWa('wa:message', { conversationId }, conversationId);
  }
  return { deleted: res.count };
}

/**
 * Clear chat history ("delete for me" the whole conversation). Soft-deletes
 * every message so the thread shows empty on our side; the customer keeps their
 * copy (the Cloud API has no revoke). Also resets the list preview + unread
 * badge so the conversation row no longer shows stale content.
 */
export async function clearConversation(conversationId: string) {
  const res = await prisma.waMessage.updateMany({
    where: { conversationId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  const conv = await prisma.waConversation
    .update({
      where: { id: conversationId },
      data: { lastMessagePreview: null, unreadCount: 0 },
    })
    .catch(() => null);
  emitWa('wa:message', { conversationId }, conversationId);
  if (conv) emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return { cleared: res.count };
}

/**
 * Count unread inbound messages = inbound messages created strictly after the
 * agent's last-read marker. Used by both markRead and touchOnMessage so a
 * message that lands during the read round-trip is never lost (unread race).
 */
async function countUnreadSince(conversationId: string, lastReadAt: Date | null): Promise<number> {
  return prisma.waMessage.count({
    where: {
      conversationId,
      direction: 'INBOUND',
      ...(lastReadAt ? { createdAt: { gt: lastReadAt } } : {}),
    },
  });
}

export async function markRead(conversationId: string) {
  // Stamp the read marker first, then recompute unread from messages that exist
  // after it. A message arriving between the stamp and recount is counted by the
  // recount (or by the next inbound touchOnMessage) — never silently dropped.
  const readAt = new Date();
  await prisma.waConversation.update({
    where: { id: conversationId },
    data: { lastReadAt: readAt },
  });
  const unreadCount = await countUnreadSince(conversationId, readAt);
  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { unreadCount },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  // Best-effort read receipt to Meta for the latest inbound message (blue ticks).
  const lastInbound = await prisma.waMessage.findFirst({
    where: { conversationId, direction: 'INBOUND', wamid: { not: null } },
    orderBy: { createdAt: 'desc' },
    select: { wamid: true },
  });
  if (lastInbound?.wamid) void sendReadReceipt(lastInbound.wamid);
  return conv;
}

/** Active staff users (SUPER_ADMIN/ADMIN) a conversation can be assigned to. */
export async function listAssignableAgents() {
  return prisma.user.findMany({
    where: { role: { in: ['SUPER_ADMIN', 'ADMIN'] }, isActive: true, isSuspended: false },
    select: { id: true, firstName: true, lastName: true, email: true },
    orderBy: [{ firstName: 'asc' }, { email: 'asc' }],
  });
}

export async function assign(conversationId: string, userId: string | null) {
  // When assigning to someone, that someone must be an active staff user
  // (SUPER_ADMIN/ADMIN). Unassigning (null) is always allowed.
  if (userId) {
    const assignee = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isActive: true, isSuspended: true },
    });
    if (
      !assignee ||
      !assignee.isActive ||
      assignee.isSuspended ||
      (assignee.role !== 'SUPER_ADMIN' && assignee.role !== 'ADMIN')
    ) {
      throw new AppError('Assignee must be an active admin user', 400, 'WA_INVALID_ASSIGNEE');
    }
  }
  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { assignedTo: userId },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return conv;
}

export async function setStatus(conversationId: string, status: WaConversationStatus) {
  // SLA: stamp resolvedAt when moving to RESOLVED; clear it when reopened to
  // any other status so the next resolution gets a fresh timestamp.
  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: {
      status,
      resolvedAt: status === 'RESOLVED' ? new Date() : null,
    },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return conv;
}

/** Replace the triage labels on a conversation. */
export async function setLabels(conversationId: string, labels: string[]) {
  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { labels: { set: labels } },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return conv;
}

/** Archive (or restore when archived=false) a conversation out of the inbox. */
export async function archive(conversationId: string, archived: boolean) {
  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { archivedAt: archived ? new Date() : null },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return conv;
}

/** Full conversation + ALL messages (chronological ascending) for export/transcript. */
export async function getTranscript(conversationId: string) {
  return prisma.waConversation.findUnique({
    where: { id: conversationId },
    include: {
      contact: { select: { id: true, phone: true, name: true, userId: true } },
      channel: { select: { id: true, displayPhone: true } },
      messages: { orderBy: { createdAt: 'asc' } },
    },
  });
}

/**
 * Best-effort CSAT request: send a compact 3-button (good/ok/bad → 5/3/1)
 * interactive prompt ONLY while the 24h window is open, then stamp
 * csatRequestedAt. The capture side (inbound worker) records the score.
 */
export async function requestCsat(conversationId: string) {
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: { id: true, windowExpiresAt: true, csatRequestedAt: true },
  });
  if (!conv) throw new AppError('Conversation not found', 404, 'WA_CONVERSATION_NOT_FOUND');
  if (!windowOpen(conv.windowExpiresAt)) {
    throw new AppError(
      'The 24-hour reply window is closed — send an approved template instead.',
      409,
      'WA_WINDOW_CLOSED'
    );
  }
  // Lazy import to avoid the send-service ↔ conversation-service import cycle.
  const { sendInteractiveMessage } = await import('./whatsapp-send.service');
  // null actor = system/automated send (same convention as the auto-reply engine);
  // avoids stamping firstResponseAt and a bogus sentByUserId.
  await sendInteractiveMessage(conversationId, null as unknown as string, {
    kind: 'button',
    bodyText: 'How would you rate your experience with us?',
    buttons: [
      { id: 'rating_5', title: '😊 Good' },
      { id: 'rating_3', title: '😐 Okay' },
      { id: 'rating_1', title: '😞 Bad' },
    ],
  }).catch(() => {});
  const updated = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { csatRequestedAt: new Date() },
  });
  emitWa('wa:conversation', { conversationId, conversation: updated }, conversationId);
  return updated;
}

/** Snooze (or un-snooze when null) a conversation out of the active queue. */
export async function setSnooze(conversationId: string, snoozedUntil: Date | null) {
  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { snoozedUntil },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return conv;
}

/**
 * Update denormalized last-message fields. For inbound messages also recomputes
 * the unread count and (re)opens the 24h customer-service window.
 */
export async function touchOnMessage(
  conversationId: string,
  opts: { preview: string; at: Date; inbound: boolean }
) {
  const base = {
    lastMessageAt: opts.at,
    lastMessagePreview: opts.preview.slice(0, 200),
  };
  if (!opts.inbound) {
    const conv = await prisma.waConversation.update({
      where: { id: conversationId },
      data: base,
    });
    emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
    return conv;
  }

  // Inbound: anchor the window on the MESSAGE timestamp (not Date.now()) so a
  // delayed/replayed webhook can't drag the window the wrong way, and only ever
  // EXTEND it — never shorten it below an existing later expiry.
  const existing = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: { windowExpiresAt: true, lastReadAt: true },
  });
  const candidateExpiry = opts.at.getTime() + WINDOW_MS;
  const windowExpiresAt = new Date(
    Math.max(existing?.windowExpiresAt?.getTime() ?? 0, candidateExpiry)
  );
  // Recompute unread from the read marker rather than blind-incrementing, so a
  // message landing during the read round-trip is reflected (unread race fix).
  const unreadCount = await countUnreadSince(conversationId, existing?.lastReadAt ?? null);

  const conv = await prisma.waConversation.update({
    where: { id: conversationId },
    data: { ...base, unreadCount, windowExpiresAt },
  });
  emitWa('wa:conversation', { conversationId, conversation: conv }, conversationId);
  return conv;
}
