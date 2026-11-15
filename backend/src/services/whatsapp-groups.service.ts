import { Prisma } from '@prisma/client';
import type { WaGroup, WaGroupMessage } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { emitWa } from '../utils/whatsapp-realtime';
import {
  channelWithToken,
  getDefaultChannel,
  getOrCreateChannel,
} from './whatsapp-channel.service';
import { graphRequest } from './whatsapp-graph';
import { archiveFlowFiles } from './whatsapp-media.service';
import { notifyGroupStaff } from './whatsapp-group-alerts';

/**
 * WhatsApp groups, through Meta's Groups API: groups the business creates on
 * its own number, that people join by invite link, and that the team talks to
 * from the console.
 *
 * Meta keeps the group and its members. A WaGroup row keeps Meta's id for it,
 * its invite link, the members as Meta last reported them and the thread's
 * state; the messages are WaGroupMessage rows. A group message arrives on the
 * `messages` webhook with a `group_id`, and goes to the group's own thread,
 * never to a 1:1 chat with whoever wrote it (no bots, routing or automations).
 *
 * Meta's rules (November 2026): only a number with an Official Business
 * Account (the blue tick) may use groups; a group holds up to 8 people besides
 * the business; it takes text, media and text or media templates (no buttons
 * or lists). Creating, deleting, settings changes and joins are confirmed on
 * the `group_lifecycle_update`, `group_participants_update`,
 * `group_settings_update` and `group_status_update` webhooks, which the app has
 * to be subscribed to; "Check with WhatsApp" (syncGroups) catches up without
 * them.
 */

export const GROUP_SUBJECT_MAX = 128;
export const GROUP_DESCRIPTION_MAX = 2048;
/** People in a group besides the business: Meta's cap for groups made through the API */
export const GROUP_PARTICIPANTS_MAX = 8;
/** People removed in one request */
export const GROUP_REMOVE_MAX = 8;
export const GROUP_TEXT_MAX = 4096;
export const GROUP_CAPTION_MAX = 1024;
/** Days a pinned message stays pinned (Meta: 1 to 30) */
export const GROUP_PIN_DAYS_MAX = 30;
export const JOIN_APPROVAL_MODES = ['auto_approve', 'approval_required'] as const;
export type JoinApprovalMode = (typeof JOIN_APPROVAL_MODES)[number];
export const GROUP_WEBHOOK_FIELDS = [
  'group_lifecycle_update',
  'group_participants_update',
  'group_settings_update',
  'group_status_update',
] as const;

/** A group Meta never confirmed is given up on after this */
const CREATE_CONFIRM_MS = 10 * 60 * 1000;
/** Marks our own group sends, echoed back on their receipts */
const OPAQUE_PREFIX = 'grp:';
const INFO_FIELDS = [
  'subject',
  'description',
  'join_approval_mode',
  'suspended',
  'creation_timestamp',
  'total_participant_count',
  'participants',
].join(',');
const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker']);
const SEND_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

/** Someone in a group, as Meta names them */
export interface GroupParticipant {
  /** Their phone number (digits), when Meta shares it */
  waId: string | null;
  /** Meta's business-scoped user id (BSUID) */
  userId: string | null;
  username: string | null;
}

export interface GroupJoinRequest extends GroupParticipant {
  id: string;
  name: string | null;
  contactId: string | null;
  requestedAt: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const modeOf = (v: unknown): JoinApprovalMode | null =>
  v === 'auto_approve' || v === 'approval_required' ? v : null;
const json = (v: GroupParticipant[]) => v as unknown as Prisma.InputJsonValue;
const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
const isPhone = (u: string) => /^\+?\d{6,15}$/.test(u);

/** Meta's error list as one line for the operator */
export function errorText(errors: unknown): string | null {
  if (!Array.isArray(errors) || !errors.length) return null;
  const parts = errors
    .map(
      (e: any) =>
        str(e?.error_data?.details) ??
        str(e?.message) ??
        str(e?.title) ??
        (e?.code != null ? `error ${e.code}` : null)
    )
    .filter((p): p is string => !!p);
  return parts.length ? [...new Set(parts)].join('; ') : 'WhatsApp refused it';
}

function readParticipant(p: any): GroupParticipant | null {
  const waId = str(p?.wa_id) ?? str(p?.waId);
  const userId = str(p?.user_id) ?? str(p?.userId);
  if (!waId && !userId) return null;
  return { waId, userId, username: str(p?.username) };
}

export function readParticipants(list: unknown): GroupParticipant[] {
  return Array.isArray(list)
    ? list.map(readParticipant).filter((p): p is GroupParticipant => !!p)
    : [];
}

const samePerson = (a: GroupParticipant, b: GroupParticipant) =>
  (!!a.userId && a.userId === b.userId) || (!!a.waId && a.waId === b.waId);

/** The list with these people in it (what Meta says now wins) */
export function withParticipants(
  list: GroupParticipant[],
  added: GroupParticipant[]
): GroupParticipant[] {
  const out = [...list];
  for (const p of added) {
    const at = out.findIndex((q) => samePerson(q, p));
    if (at === -1) out.push(p);
    else {
      out[at] = {
        waId: p.waId ?? out[at].waId,
        userId: p.userId ?? out[at].userId,
        username: p.username ?? out[at].username,
      };
    }
  }
  return out;
}

/** The list without these people */
export function withoutParticipants(
  list: GroupParticipant[],
  removed: GroupParticipant[]
): GroupParticipant[] {
  return list.filter((p) => !removed.some((r) => samePerson(p, r)));
}

/** What a group looks like to the console (the invite link only on its own route) */
export function toGroup(row: WaGroup) {
  return {
    id: row.id,
    channelId: row.channelId,
    metaGroupId: row.metaGroupId,
    subject: row.subject,
    description: row.description,
    joinApprovalMode: row.joinApprovalMode,
    hasInviteLink: !!row.inviteLink,
    participants: readParticipants(row.participants),
    participantCount: row.participantCount,
    pendingJoinRequests: row.pendingJoinRequests,
    suspended: row.suspended,
    status: row.status,
    error: row.error,
    createdBy: row.createdBy,
    lastMessageAt: row.lastMessageAt,
    unreadCount: row.unreadCount,
    refreshedAt: row.refreshedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toGroupMessage(m: WaGroupMessage) {
  return {
    id: m.id,
    groupId: m.groupId,
    direction: m.direction,
    type: m.type,
    text: m.text,
    mediaId: m.mediaId,
    mime: m.mime,
    fileName: m.fileName,
    fromPhone: m.fromPhone,
    fromUserId: m.fromUserId,
    fromName: m.fromName,
    fromUsername: m.fromUsername,
    replyToWamid: m.replyToWamid,
    status: m.status,
    error: m.error,
    sentBy: m.sentBy,
    // A pin lapses on its own at WhatsApp; past its date it is not pinned
    pinnedUntil: m.pinnedUntil && m.pinnedUntil.getTime() > Date.now() ? m.pinnedUntil : null,
    createdAt: m.createdAt,
  };
}

/** Our contacts for these people, for names beside the numbers */
async function contactsFor(people: GroupParticipant[]) {
  const phones = [...new Set(people.map((p) => p.waId).filter((w): w is string => !!w))].map(
    (w) => `+${w}`
  );
  const userIds = [...new Set(people.map((p) => p.userId).filter((u): u is string => !!u))];
  const or: Prisma.WaContactWhereInput[] = [
    ...(phones.length ? [{ phone: { in: phones } }] : []),
    ...(userIds.length ? [{ waUserId: { in: userIds } }] : []),
  ];
  const rows = or.length
    ? await prisma.waContact.findMany({
        where: { OR: or },
        select: { id: true, phone: true, waUserId: true, name: true, profileName: true },
      })
    : [];
  return (p: GroupParticipant) => {
    const c = rows.find(
      (r) => (!!p.userId && r.waUserId === p.userId) || (!!p.waId && r.phone === `+${p.waId}`)
    );
    return c ? { contactId: c.id, name: c.name ?? c.profileName ?? null } : null;
  };
}

async function groupRow(id: string): Promise<WaGroup> {
  const row = await prisma.waGroup.findUnique({ where: { id } });
  if (!row || row.status === 'deleted') {
    throw new AppError('Group not found', 404, 'WA_GROUP_NOT_FOUND');
  }
  return row;
}

/** A group Meta has confirmed, with the number it is on and a token to act with */
async function liveGroup(id: string) {
  const row = await groupRow(id);
  if (!row.metaGroupId) {
    throw new AppError(
      row.status === 'failed'
        ? `WhatsApp could not create this group${row.error ? `: ${row.error}` : ''}`
        : 'WhatsApp has not confirmed this group yet. Try again in a minute, or use “Check with WhatsApp”.',
      409,
      'WA_GROUP_NOT_READY'
    );
  }
  const { channel, token } = await channelWithToken(row.channelId);
  return { row, metaGroupId: row.metaGroupId, channel, token };
}

function cleanSubject(raw: unknown): string {
  const subject = typeof raw === 'string' ? raw.trim() : '';
  if (!subject) throw new AppError('Give the group a name', 400, 'WA_GROUP_SUBJECT_REQUIRED');
  if (subject.length > GROUP_SUBJECT_MAX) {
    throw new AppError(
      `A group name can be at most ${GROUP_SUBJECT_MAX} characters`,
      400,
      'WA_GROUP_SUBJECT_TOO_LONG'
    );
  }
  return subject;
}

function cleanDescription(raw: unknown): string | null {
  const description = typeof raw === 'string' ? raw.trim() : '';
  if (description.length > GROUP_DESCRIPTION_MAX) {
    throw new AppError(
      `A group description can be at most ${GROUP_DESCRIPTION_MAX} characters`,
      400,
      'WA_GROUP_DESCRIPTION_TOO_LONG'
    );
  }
  return description || null;
}

/** Tell the group's maker, or the managers when nobody made it here */
async function tellStaff(row: WaGroup, title: string, message: string): Promise<void> {
  let keys = row.createdBy ? [row.createdBy] : [];
  if (!keys.length) {
    const managers = await prisma.waAgent
      .findMany({ where: { isManager: true, isActive: true }, select: { key: true } })
      .catch(() => []);
    keys = managers.map((m) => m.key);
  }
  notifyGroupStaff(keys, { groupId: row.id, title, message });
}

// ── Reading ──

/** The groups (not deleted), the busiest first, and whether the number may have groups */
export async function listGroups() {
  const [rows, channel] = await Promise.all([
    prisma.waGroup.findMany({
      where: { status: { not: 'deleted' } },
      orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 500,
    }),
    getDefaultChannel().catch(() => null),
  ]);
  return {
    groups: rows.map(toGroup),
    /** The default number's Official Business Account status (APPROVED = blue tick) */
    obaStatus: channel?.obaStatus ?? null,
    limits: {
      participants: GROUP_PARTICIPANTS_MAX,
      subject: GROUP_SUBJECT_MAX,
      description: GROUP_DESCRIPTION_MAX,
      text: GROUP_TEXT_MAX,
      caption: GROUP_CAPTION_MAX,
    },
  };
}

/** One group, with names beside its members where they are our contacts */
export async function getGroup(id: string) {
  const row = await groupRow(id);
  const group = toGroup(row);
  const named = await contactsFor(group.participants);
  return {
    ...group,
    participants: group.participants.map((p) => {
      const c = named(p);
      return { ...p, name: c?.name ?? null, contactId: c?.contactId ?? null };
    }),
  };
}

/** A page of the group's messages, oldest first; `before` pages back in time */
export async function listGroupMessages(
  id: string,
  opts: { before?: string | null; limit?: number } = {}
) {
  await groupRow(id);
  const take = Math.min(Math.max(Math.floor(Number(opts.limit)) || 50, 1), 100);
  const before = opts.before ? new Date(opts.before) : null;
  const rows = await prisma.waGroupMessage.findMany({
    where: {
      groupId: id,
      ...(before && !Number.isNaN(before.getTime()) ? { createdAt: { lt: before } } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
  });
  return rows.reverse().map(toGroupMessage);
}

export async function markGroupRead(id: string) {
  const row = await groupRow(id);
  if (!row.unreadCount) return toGroup(row);
  const updated = await prisma.waGroup.update({ where: { id }, data: { unreadCount: 0 } });
  emitWa('wa:group', { groupId: id });
  return toGroup(updated);
}

// ── Managing ──

/**
 * Ask Meta for a new group. Meta answers with a request id and confirms the
 * group (its id and invite link) on `group_lifecycle_update`; until then the
 * row is `creating`.
 */
export async function createGroup(
  input: {
    channelId?: string | null;
    subject: string;
    description?: string | null;
    joinApprovalMode?: JoinApprovalMode | null;
  },
  by: string | null
) {
  const subject = cleanSubject(input.subject);
  const description = cleanDescription(input.description);
  const joinApprovalMode: JoinApprovalMode =
    input.joinApprovalMode === 'approval_required' ? 'approval_required' : 'auto_approve';
  const { channel, token } = await channelWithToken(input.channelId ?? undefined);
  const res = await graphRequest<{ request_id?: string }>({
    method: 'POST',
    path: `${channel.phoneNumberId}/groups`,
    token,
    body: {
      messaging_product: 'whatsapp',
      subject,
      ...(description ? { description } : {}),
      join_approval_mode: joinApprovalMode,
    },
    errorCode: 'WA_GROUP_CREATE_FAILED',
  });
  const requestId = str(res?.request_id);
  const data = { channelId: channel.id, subject, description, joinApprovalMode, createdBy: by };
  let row: WaGroup;
  if (requestId) {
    // The confirming webhook can land before this write: whichever comes
    // second fills in the rest, and the status the webhook set stays
    try {
      row = await prisma.waGroup.upsert({
        where: { requestId },
        create: { ...data, requestId, status: 'creating' },
        update: { createdBy: by, description },
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      row = await prisma.waGroup.update({
        where: { requestId },
        data: { createdBy: by, description },
      });
    }
  } else {
    row = await prisma.waGroup.create({ data: { ...data, status: 'creating' } });
  }
  emitWa('wa:group', { groupId: row.id });
  return toGroup(row);
}

/** Read the group from Meta: name, description, members, suspension, invite link */
export async function refreshGroup(id: string) {
  const { row, metaGroupId, token } = await liveGroup(id);
  const info = await graphRequest<Record<string, unknown>>({
    path: metaGroupId,
    token,
    query: { fields: INFO_FIELDS },
    errorCode: 'WA_GROUP_READ_FAILED',
  });
  let inviteLink = row.inviteLink;
  try {
    const link = await graphRequest<{ invite_link?: string }>({
      path: `${metaGroupId}/invite_link`,
      token,
    });
    inviteLink = str(link?.invite_link) ?? inviteLink;
  } catch (err) {
    logger.debug(`WhatsApp groups: invite link not read: ${(err as Error).message}`);
  }
  const participants = Array.isArray(info.participants)
    ? readParticipants(info.participants)
    : readParticipants(row.participants);
  const total =
    info.total_participant_count == null ? Number.NaN : Number(info.total_participant_count);
  const updated = await prisma.waGroup.update({
    where: { id: row.id },
    data: {
      subject: str(info.subject) ?? row.subject,
      description:
        typeof info.description === 'string' ? info.description.trim() || null : row.description,
      joinApprovalMode: modeOf(info.join_approval_mode) ?? row.joinApprovalMode,
      suspended: info.suspended === true || info.suspended === 'true',
      participants: json(participants),
      participantCount: Number.isFinite(total) && total >= 0 ? total : participants.length,
      inviteLink,
      error: null,
      refreshedAt: new Date(),
    },
  });
  emitWa('wa:group', { groupId: row.id });
  return toGroup(updated);
}

/**
 * Catch up with Meta's list of the number's groups: confirm groups still
 * `creating` (by name), bring in groups made elsewhere, mark groups Meta no
 * longer lists as deleted, and give up on creates Meta never confirmed.
 */
export async function syncGroups(channelId?: string | null) {
  const { channel, token } = await channelWithToken(channelId ?? undefined);
  const listed: Array<{ id: string; subject: string | null }> = [];
  let after: string | null = null;
  let complete = false;
  for (let page = 0; page < 20; page += 1) {
    const res: any = await graphRequest({
      path: `${channel.phoneNumberId}/groups`,
      token,
      query: { limit: 500, ...(after ? { after } : {}) },
      errorCode: 'WA_GROUP_SYNC_FAILED',
    });
    const groups: any[] = Array.isArray(res?.data?.groups)
      ? res.data.groups
      : Array.isArray(res?.data)
        ? res.data
        : [];
    for (const g of groups) {
      const id = str(g?.id);
      if (id) listed.push({ id, subject: str(g?.subject) });
    }
    after = str(res?.paging?.cursors?.after);
    if (!groups.length || !after || !res?.paging?.next) {
      complete = true;
      break;
    }
  }

  const known = await prisma.waGroup.findMany({ where: { channelId: channel.id } });
  const byMetaId = new Map(known.filter((r) => r.metaGroupId).map((r) => [r.metaGroupId, r]));
  const creating = known
    .filter((r) => r.status === 'creating' && !r.metaGroupId)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const counts = { listed: listed.length, added: 0, confirmed: 0, revived: 0, gone: 0, failed: 0 };
  const fresh: string[] = [];

  for (const g of listed) {
    const row = byMetaId.get(g.id);
    if (row) {
      if (row.status !== 'active') {
        await prisma.waGroup.update({
          where: { id: row.id },
          data: { status: 'active', deletedAt: null, error: null },
        });
        counts.revived += 1;
        fresh.push(row.id);
      } else if (g.subject && g.subject !== row.subject) {
        await prisma.waGroup.update({ where: { id: row.id }, data: { subject: g.subject } });
      }
      continue;
    }
    const pendingAt = creating.findIndex((r) => r.subject === g.subject);
    if (pendingAt !== -1) {
      const [pending] = creating.splice(pendingAt, 1);
      await prisma.waGroup.update({
        where: { id: pending.id },
        data: { metaGroupId: g.id, status: 'active', error: null },
      });
      counts.confirmed += 1;
      fresh.push(pending.id);
      continue;
    }
    try {
      const created = await prisma.waGroup.create({
        data: {
          channelId: channel.id,
          metaGroupId: g.id,
          subject: g.subject ?? 'WhatsApp group',
          status: 'active',
        },
      });
      counts.added += 1;
      fresh.push(created.id);
    } catch (e) {
      // Its webhook or first message brought it in meanwhile
      if (!isUniqueViolation(e)) throw e;
    }
  }

  if (complete) {
    const listedIds = new Set(listed.map((g) => g.id));
    for (const row of known) {
      if (row.status === 'active' && row.metaGroupId && !listedIds.has(row.metaGroupId)) {
        await prisma.waGroup.update({
          where: { id: row.id },
          data: { status: 'deleted', deletedAt: new Date(), error: 'WhatsApp no longer lists it' },
        });
        counts.gone += 1;
      }
    }
  }
  const now = Date.now();
  for (const row of creating) {
    if (now - row.createdAt.getTime() < CREATE_CONFIRM_MS) continue;
    await prisma.waGroup.update({
      where: { id: row.id },
      data: {
        status: 'failed',
        error:
          'WhatsApp never confirmed this group. Groups need a number with the blue tick (an Official Business Account).',
      },
    });
    counts.failed += 1;
  }
  // Members and invite links of the groups this pass found
  for (const id of fresh.slice(0, 20)) {
    await refreshGroup(id).catch((err) =>
      logger.debug(`WhatsApp groups: ${id} not read after sync: ${(err as Error).message}`)
    );
  }
  emitWa('wa:group', { groupId: null });
  return { ...counts, complete };
}

/** Change the name or description; Meta confirms on `group_settings_update` */
export async function updateGroup(
  id: string,
  patch: { subject?: string; description?: string | null }
) {
  const { row, metaGroupId, token } = await liveGroup(id);
  const body: Record<string, unknown> = { messaging_product: 'whatsapp' };
  const data: Prisma.WaGroupUpdateInput = {};
  if (patch.subject !== undefined) {
    const subject = cleanSubject(patch.subject);
    body.subject = subject;
    data.subject = subject;
  }
  if (patch.description !== undefined) {
    const description = cleanDescription(patch.description);
    body.description = description ?? '';
    data.description = description;
  }
  if (Object.keys(body).length === 1) return toGroup(row);
  await graphRequest({
    method: 'POST',
    path: metaGroupId,
    token,
    body,
    errorCode: 'WA_GROUP_UPDATE_FAILED',
  });
  const updated = await prisma.waGroup.update({ where: { id: row.id }, data });
  emitWa('wa:group', { groupId: row.id });
  return toGroup(updated);
}

/** Delete the group at Meta (everyone is removed), or forget one Meta never made */
export async function deleteGroup(id: string) {
  const row = await groupRow(id);
  if (row.metaGroupId) {
    const { token } = await channelWithToken(row.channelId);
    await graphRequest({
      method: 'DELETE',
      path: row.metaGroupId,
      token,
      errorCode: 'WA_GROUP_DELETE_FAILED',
    });
  }
  const updated = await prisma.waGroup.update({
    where: { id: row.id },
    data: { status: 'deleted', deletedAt: new Date() },
  });
  emitWa('wa:group', { groupId: row.id });
  return toGroup(updated);
}

async function fetchInviteLink(id: string, reset: boolean): Promise<{ inviteLink: string }> {
  const { row, metaGroupId, token } = await liveGroup(id);
  const res = await graphRequest<{ invite_link?: string }>({
    method: reset ? 'POST' : 'GET',
    path: `${metaGroupId}/invite_link`,
    token,
    ...(reset ? { body: { messaging_product: 'whatsapp' } } : {}),
    errorCode: 'WA_GROUP_LINK_FAILED',
  });
  const inviteLink = str(res?.invite_link);
  if (!inviteLink) {
    throw new AppError('WhatsApp did not return an invite link', 502, 'WA_GROUP_LINK_FAILED');
  }
  if (inviteLink !== row.inviteLink) {
    await prisma.waGroup.update({ where: { id: row.id }, data: { inviteLink } });
    emitWa('wa:group', { groupId: row.id });
  }
  return { inviteLink };
}

/** The invite link (the one we hold, else Meta's) */
export async function getInviteLink(id: string): Promise<{ inviteLink: string }> {
  const row = await groupRow(id);
  if (row.inviteLink) return { inviteLink: row.inviteLink };
  return fetchInviteLink(id, false);
}

/** A new invite link; every earlier one stops working */
export function resetInviteLink(id: string): Promise<{ inviteLink: string }> {
  return fetchInviteLink(id, true);
}

/**
 * Send someone the invite link in their own chat, as an ordinary message (so
 * inside their 24-hour window; outside it, a template is the way).
 * `{link}` in the text is where the link goes; without it, it goes at the end.
 */
export async function shareInviteLink(
  id: string,
  input: { contactId: string; text?: string | null },
  by: string | null
) {
  const row = await groupRow(id);
  const { inviteLink } = await getInviteLink(id);
  const contact = await prisma.waContact.findUnique({
    where: { id: input.contactId },
    select: { id: true },
  });
  if (!contact) throw new AppError('Contact not found', 404, 'WA_CONTACT_NOT_FOUND');
  const { getConversationForOutbound } = await import('./whatsapp-conversation.service');
  const { sendSessionMessage } = await import('./whatsapp-send.service');
  const conversation = await getConversationForOutbound(contact.id, row.channelId);
  const base = (input.text ?? '').trim() || `Join our WhatsApp group “${row.subject}”: {link}`;
  const text = base.includes('{link}')
    ? base.split('{link}').join(inviteLink)
    : `${base}\n${inviteLink}`;
  await sendSessionMessage(conversation.id, by, { type: 'text', text });
  return { conversationId: conversation.id };
}

/** Take people out of the group (phone numbers or BSUIDs, at most 8) */
export async function removeGroupParticipants(id: string, users: string[]) {
  const list = [...new Set(users.map((u) => String(u ?? '').trim()).filter(Boolean))];
  if (!list.length) throw new AppError('Choose who to remove', 400, 'WA_GROUP_NOBODY');
  if (list.length > GROUP_REMOVE_MAX) {
    throw new AppError(
      `Remove at most ${GROUP_REMOVE_MAX} people at a time`,
      400,
      'WA_GROUP_TOO_MANY'
    );
  }
  const { row, metaGroupId, token } = await liveGroup(id);
  await graphRequest({
    method: 'DELETE',
    path: `${metaGroupId}/participants`,
    token,
    body: {
      messaging_product: 'whatsapp',
      // A number goes in `user`, a BSUID in `user_id` (never a BSUID in `user`)
      participants: list.map((u) => (isPhone(u) ? { user: u.replace(/^\+/, '') } : { user_id: u })),
    },
    errorCode: 'WA_GROUP_REMOVE_FAILED',
  });
  // Meta confirms on group_participants_update; off the list now
  const removed = list.map((u) =>
    isPhone(u)
      ? { waId: u.replace(/^\+/, ''), userId: null, username: null }
      : { waId: null, userId: u, username: null }
  );
  const participants = withoutParticipants(readParticipants(row.participants), removed);
  const updated = await prisma.waGroup.update({
    where: { id: row.id },
    data: {
      participants: json(participants),
      participantCount: Math.max(participants.length, row.participantCount - removed.length),
    },
  });
  emitWa('wa:group', { groupId: row.id });
  return toGroup(updated);
}

/** People waiting to join (a group that needs approval) */
export async function listJoinRequests(id: string): Promise<GroupJoinRequest[]> {
  const { row, metaGroupId, token } = await liveGroup(id);
  const items: GroupJoinRequest[] = [];
  let after: string | null = null;
  for (let page = 0; page < 5; page += 1) {
    const res: any = await graphRequest({
      path: `${metaGroupId}/join_requests`,
      token,
      ...(after ? { query: { after } } : {}),
      errorCode: 'WA_GROUP_READ_FAILED',
    });
    for (const r of Array.isArray(res?.data) ? res.data : []) {
      const requestId = str(r?.join_request_id);
      if (!requestId) continue;
      const at = Number(r?.creation_timestamp);
      items.push({
        id: requestId,
        waId: str(r?.wa_id),
        userId: str(r?.user_id),
        username: str(r?.username),
        name: null,
        contactId: null,
        requestedAt: Number.isFinite(at) && at > 0 ? new Date(at * 1000).toISOString() : null,
      });
    }
    after = str(res?.paging?.cursors?.after);
    if (!after || !res?.paging?.next) break;
  }
  const named = await contactsFor(items);
  for (const item of items) {
    const c = named(item);
    item.name = c?.name ?? null;
    item.contactId = c?.contactId ?? null;
  }
  if (items.length !== row.pendingJoinRequests) {
    await prisma.waGroup.update({
      where: { id: row.id },
      data: { pendingJoinRequests: items.length },
    });
    emitWa('wa:group', { groupId: row.id });
  }
  return items;
}

/** Let people in, or turn them away */
export async function answerJoinRequests(id: string, ids: string[], approve: boolean) {
  const list = [...new Set(ids.map((i) => String(i ?? '').trim()).filter(Boolean))];
  if (!list.length) throw new AppError('Choose a request', 400, 'WA_GROUP_NOBODY');
  const { row, metaGroupId, token } = await liveGroup(id);
  const res: any = await graphRequest({
    method: approve ? 'POST' : 'DELETE',
    path: `${metaGroupId}/join_requests`,
    token,
    body: { messaging_product: 'whatsapp', join_requests: list },
    errorCode: 'WA_GROUP_JOIN_ANSWER_FAILED',
  });
  const answered = approve ? res?.approved_join_requests : res?.rejected_join_requests;
  const done: string[] = Array.isArray(answered) ? answered.map(String) : [];
  const failed = (Array.isArray(res?.failed_join_requests) ? res.failed_join_requests : []).map(
    (f: any) => ({ id: str(f?.join_request_id) ?? '', error: errorText(f?.errors) ?? 'Refused' })
  );
  const updated = await prisma.waGroup.update({
    where: { id: row.id },
    data: { pendingJoinRequests: Math.max(0, row.pendingJoinRequests - done.length) },
  });
  emitWa('wa:group', { groupId: row.id });
  return { done, failed, group: toGroup(updated) };
}

// ── Messaging ──

/** The message type Meta wants for a file of this type */
export function mediaKindOf(mime: string | null): 'image' | 'video' | 'audio' | 'document' {
  const m = (mime ?? '').toLowerCase();
  if (m === 'image/jpeg' || m === 'image/png') return 'image';
  if (m === 'video/mp4' || m === 'video/3gpp') return 'video';
  if (m.startsWith('audio/')) return 'audio';
  return 'document';
}

/**
 * Send to the group: text, or a file already uploaded to Meta under the
 * group's number (POST /media with its channelId) with an optional caption.
 */
export async function sendGroupMessage(
  id: string,
  input: {
    text?: string | null;
    media?: { id: string; mime?: string | null; filename?: string | null } | null;
  },
  by: string | null
) {
  const { row, metaGroupId, channel, token } = await liveGroup(id);
  if (row.suspended) {
    throw new AppError(
      'WhatsApp has suspended this group, so nothing can be sent to it',
      409,
      'WA_GROUP_SUSPENDED'
    );
  }
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const mediaId = str(input.media?.id);
  const media = mediaId
    ? { id: mediaId, mime: str(input.media?.mime), filename: str(input.media?.filename) }
    : null;
  if (!media && !text) {
    throw new AppError('Write a message or attach a file', 400, 'WA_EMPTY_MESSAGE');
  }
  const kind = media ? mediaKindOf(media.mime) : 'text';
  if (!media && text.length > GROUP_TEXT_MAX) {
    throw new AppError(
      `A message can be at most ${GROUP_TEXT_MAX} characters`,
      400,
      'WA_TEXT_TOO_LONG'
    );
  }
  if (media && text.length > GROUP_CAPTION_MAX) {
    throw new AppError(
      `A caption can be at most ${GROUP_CAPTION_MAX} characters`,
      400,
      'WA_TEXT_TOO_LONG'
    );
  }
  if (kind === 'audio' && text) {
    throw new AppError(
      'A voice note or audio file cannot carry a caption',
      400,
      'WA_CAPTION_NOT_ALLOWED'
    );
  }
  const msg = await prisma.waGroupMessage.create({
    data: {
      groupId: row.id,
      direction: 'out',
      type: kind,
      text: text || null,
      mediaId: media?.id ?? null,
      mime: media?.mime ?? null,
      fileName: media?.filename ?? null,
      status: 'queued',
      sentBy: by,
    },
  });
  const content =
    kind === 'text'
      ? { text: { body: text, preview_url: /https?:\/\//i.test(text) } }
      : {
          [kind]: {
            id: media?.id,
            ...(text ? { caption: text } : {}),
            ...(kind === 'document' && media?.filename ? { filename: media.filename } : {}),
          },
        };
  let res: { messages?: Array<{ id?: string }> };
  try {
    res = await graphRequest<{ messages?: Array<{ id?: string }> }>({
      method: 'POST',
      path: `${channel.phoneNumberId}/messages`,
      token,
      body: {
        messaging_product: 'whatsapp',
        recipient_type: 'group',
        to: metaGroupId,
        biz_opaque_callback_data: `${OPAQUE_PREFIX}${msg.id}`,
        type: kind,
        ...content,
      },
      errorCode: 'WA_GROUP_SEND_FAILED',
    });
  } catch (err) {
    await prisma.waGroupMessage
      .update({
        where: { id: msg.id },
        data: { status: 'failed', error: String((err as Error).message).slice(0, 500) },
      })
      .catch(() => undefined);
    emitWa('wa:group-message', { groupId: row.id, messageId: msg.id });
    throw err;
  }
  // Sent: nothing below may call it failed
  const wamid = str(res?.messages?.[0]?.id);
  // A receipt can have moved it past `sent` already
  await prisma.waGroupMessage.updateMany({
    where: { id: msg.id, status: 'queued' },
    data: { status: 'sent' },
  });
  const sent = await prisma.waGroupMessage.update({
    where: { id: msg.id },
    data: wamid ? { wamid } : {},
  });
  await prisma.waGroup.update({ where: { id: row.id }, data: { lastMessageAt: sent.createdAt } });
  if (media) {
    await archiveFlowFiles([{ id: media.id, mime: media.mime }], 'a file sent to a group');
  }
  emitWa('wa:group-message', { groupId: row.id, messageId: sent.id });
  return toGroupMessage(sent);
}

/** Pin a message for everyone for 1–30 days, or unpin it (Meta: 3 pinned at most) */
export async function pinGroupMessage(
  id: string,
  messageId: string,
  input: { pin: boolean; days?: number | null }
) {
  const { row, metaGroupId, channel, token } = await liveGroup(id);
  const msg = await prisma.waGroupMessage.findFirst({ where: { id: messageId, groupId: row.id } });
  if (!msg) throw new AppError('Message not found', 404, 'WA_MESSAGE_NOT_FOUND');
  if (!msg.wamid) {
    throw new AppError(
      'Only a message WhatsApp has accepted can be pinned',
      409,
      'WA_GROUP_PIN_NOT_SENT'
    );
  }
  const days = Math.min(Math.max(Math.round(Number(input.days) || 7), 1), GROUP_PIN_DAYS_MAX);
  await graphRequest({
    method: 'POST',
    path: `${channel.phoneNumberId}/messages`,
    token,
    body: {
      messaging_product: 'whatsapp',
      recipient_type: 'group',
      to: metaGroupId,
      type: 'pin',
      pin: {
        type: input.pin ? 'pin' : 'unpin',
        message_id: msg.wamid,
        ...(input.pin ? { expiration_days: days } : {}),
      },
    },
    errorCode: 'WA_GROUP_PIN_FAILED',
  });
  const updated = await prisma.waGroupMessage.update({
    where: { id: msg.id },
    data: { pinnedUntil: input.pin ? new Date(Date.now() + days * 86_400_000) : null },
  });
  emitWa('wa:group-message', { groupId: row.id, messageId: msg.id });
  return toGroupMessage(updated);
}

// ── Webhooks ──

const isGroupMessage = (m: any) => typeof m?.group_id === 'string' && m.group_id.length > 0;
const isGroupStatus = (s: any) =>
  s?.recipient_type === 'group' ||
  (typeof s?.biz_opaque_callback_data === 'string' &&
    s.biz_opaque_callback_data.startsWith(OPAQUE_PREFIX));

/**
 * Group traffic rides the `messages` field beside 1:1 traffic: messages that
 * carry a `group_id`, and receipts whose recipient is a group. This takes it
 * out, so the 1:1 path never sees a participant's group message as a chat (or
 * defers the event over a group receipt it cannot place).
 */
export function splitGroupTraffic(value: any): { messages: any[]; statuses: any[]; rest: any } {
  const messages: any[] = Array.isArray(value?.messages) ? value.messages : [];
  const statuses: any[] = Array.isArray(value?.statuses) ? value.statuses : [];
  const groupMessages = messages.filter(isGroupMessage);
  const groupStatuses = statuses.filter(isGroupStatus);
  if (!groupMessages.length && !groupStatuses.length) {
    return { messages: [], statuses: [], rest: value };
  }
  return {
    messages: groupMessages,
    statuses: groupStatuses,
    rest: {
      ...value,
      messages: messages.filter((m) => !isGroupMessage(m)),
      statuses: statuses.filter((s) => !isGroupStatus(s)),
    },
  };
}

/** Group messages and receipts from one webhook change */
export async function recordGroupTraffic(
  value: any,
  messages: any[],
  statuses: any[]
): Promise<void> {
  // Messages may fail the job (the event replays; inserts skip what exists)
  if (messages.length) await recordGroupMessages(value, messages);
  if (statuses.length) {
    await recordGroupStatuses(statuses).catch((err) =>
      logger.warn(`WhatsApp groups: receipts not recorded: ${(err as Error).message}`)
    );
  }
}

/** The group a message or receipt belongs to; one we never knew comes in as found */
async function groupForTraffic(
  metaGroupId: string,
  phoneNumberId: string | null
): Promise<WaGroup | null> {
  const known = await prisma.waGroup.findUnique({ where: { metaGroupId } });
  if (known) {
    if (known.status === 'active') return known;
    // Traffic proves the group is alive
    return prisma.waGroup.update({
      where: { id: known.id },
      data: { status: 'active', deletedAt: null },
    });
  }
  const channel = phoneNumberId
    ? await getOrCreateChannel(phoneNumberId)
    : await getDefaultChannel();
  if (!channel) {
    logger.warn(`WhatsApp groups: no channel for a message in group ${metaGroupId}`);
    return null;
  }
  let row: WaGroup;
  try {
    row = await prisma.waGroup.create({
      data: { channelId: channel.id, metaGroupId, subject: 'WhatsApp group', status: 'active' },
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return prisma.waGroup.findUnique({ where: { metaGroupId } });
  }
  // Its name, members and link, from Meta
  void refreshGroup(row.id).catch((err) =>
    logger.debug(`WhatsApp groups: new group ${row.id} not read: ${(err as Error).message}`)
  );
  return row;
}

function parseGroupMessage(m: any, contacts: any[]) {
  const fromUserId = str(m?.from_user_id);
  const fromPhone = str(m?.from);
  const sender = contacts.find(
    (c) =>
      (!!fromUserId && str(c?.user_id) === fromUserId) ||
      (!!fromPhone && str(c?.wa_id) === fromPhone)
  );
  const type = str(m?.type) ?? 'unknown';
  let text: string | null = null;
  let mediaId: string | null = null;
  let mime: string | null = null;
  let fileName: string | null = null;
  let replyToWamid = str(m?.context?.id);
  let error: string | null = null;
  if (type === 'text') {
    text = typeof m?.text?.body === 'string' ? m.text.body : null;
  } else if (MEDIA_TYPES.has(type)) {
    const media = m?.[type] ?? {};
    mediaId = str(media.id);
    mime = str(media.mime_type);
    text = typeof media.caption === 'string' ? media.caption : null;
    fileName = str(media.filename);
  } else if (type === 'reaction') {
    text = typeof m?.reaction?.emoji === 'string' ? m.reaction.emoji : '';
    replyToWamid = str(m?.reaction?.message_id) ?? replyToWamid;
  } else if (type === 'location') {
    const l = m?.location ?? {};
    const point =
      l.latitude != null && l.longitude != null ? `${l.latitude}, ${l.longitude}` : null;
    text = [str(l.name), str(l.address), point].filter(Boolean).join(' · ') || null;
  } else if (type === 'contacts') {
    const names = (Array.isArray(m?.contacts) ? m.contacts : [])
      .map((c: any) => str(c?.name?.formatted_name))
      .filter(Boolean);
    text = names.length ? names.join(', ') : null;
  }
  if (Array.isArray(m?.errors) && m.errors.length) error = errorText(m.errors);
  const ts = Number(m?.timestamp);
  return {
    wamid: String(m.id),
    direction: 'in',
    type,
    text,
    mediaId,
    mime,
    fileName,
    error,
    fromPhone,
    fromUserId,
    fromName: str(sender?.profile?.name),
    fromUsername: str(sender?.profile?.username),
    replyToWamid,
    status: 'received',
    createdAt: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
  };
}

async function recordGroupMessages(value: any, messages: any[]): Promise<void> {
  const contacts: any[] = Array.isArray(value?.contacts) ? value.contacts : [];
  const phoneNumberId = str(value?.metadata?.phone_number_id);
  const byGroup = new Map<string, any[]>();
  for (const m of messages) {
    if (!str(m?.id)) continue;
    const key = String(m.group_id);
    byGroup.set(key, [...(byGroup.get(key) ?? []), m]);
  }
  for (const [metaGroupId, list] of byGroup) {
    const group = await groupForTraffic(metaGroupId, phoneNumberId);
    if (!group) continue;
    const rows = list.map((m) => parseGroupMessage(m, contacts));
    const { count } = await prisma.waGroupMessage.createMany({
      data: rows.map((r) => ({ ...r, groupId: group.id })),
      skipDuplicates: true,
    });
    // A replay of messages already stored
    if (!count) continue;
    const latest = rows.reduce((a, r) => (r.createdAt > a ? r.createdAt : a), rows[0].createdAt);
    await prisma.waGroup.update({
      where: { id: group.id },
      data: {
        lastMessageAt:
          group.lastMessageAt && group.lastMessageAt > latest ? group.lastMessageAt : latest,
        unreadCount: { increment: count },
      },
    });
    const files = rows
      .filter((r) => r.mediaId)
      .map((r) => ({ id: r.mediaId as string, mime: r.mime }));
    if (files.length) await archiveFlowFiles(files, 'a file sent in a group');
    emitWa('wa:group-message', { groupId: group.id });
  }
}

async function recordGroupStatuses(statuses: any[]): Promise<void> {
  const touched = new Set<string>();
  for (const st of statuses) {
    const opaque =
      typeof st?.biz_opaque_callback_data === 'string' &&
      st.biz_opaque_callback_data.startsWith(OPAQUE_PREFIX)
        ? st.biz_opaque_callback_data.slice(OPAQUE_PREFIX.length)
        : null;
    const wamid = str(st?.id);
    const msg =
      (opaque ? await prisma.waGroupMessage.findUnique({ where: { id: opaque } }) : null) ??
      (wamid ? await prisma.waGroupMessage.findUnique({ where: { wamid } }) : null);
    // A pin, or a send from another tool
    if (!msg) continue;
    const status = String(st?.status ?? '').toLowerCase();
    const data: Prisma.WaGroupMessageUpdateInput = {};
    if (wamid && !msg.wamid) data.wamid = wamid;
    const rank = SEND_RANK[msg.status] ?? 0;
    if (status === 'failed') {
      // Receipts come per member: one member failing after another got it is
      // a note, not a failed message
      const why = errorText(st?.errors) ?? 'WhatsApp could not deliver it';
      if (rank < SEND_RANK.delivered) {
        data.status = 'failed';
        data.error = why;
      } else {
        data.error = `Not delivered to everyone: ${why}`;
      }
    } else if (status in SEND_RANK && msg.status !== 'failed' && SEND_RANK[status] > rank) {
      data.status = status;
    }
    if (!Object.keys(data).length) continue;
    await prisma.waGroupMessage.update({ where: { id: msg.id }, data });
    touched.add(msg.groupId);
  }
  for (const groupId of touched) emitWa('wa:group-message', { groupId });
}

/** The four group webhook fields (each change carries `groups: [...]`) */
export async function applyGroupWebhook(field: string, value: any): Promise<void> {
  const items: any[] = Array.isArray(value?.groups) ? value.groups : value?.group_id ? [value] : [];
  const phoneNumberId = str(value?.metadata?.phone_number_id);
  for (const item of items) {
    try {
      if (field === 'group_lifecycle_update') await applyLifecycle(item, phoneNumberId);
      else if (field === 'group_participants_update') await applyParticipants(item);
      else if (field === 'group_settings_update') await applySettings(item);
      else if (field === 'group_status_update') await applySuspension(item);
    } catch (err) {
      logger.warn(`WhatsApp groups: ${field} not applied: ${(err as Error).message}`);
    }
  }
}

/** group_create / group_delete: Meta confirming, or refusing, what we asked */
async function applyLifecycle(item: any, phoneNumberId: string | null): Promise<void> {
  const type = str(item?.type);
  const metaGroupId = str(item?.group_id);
  const requestId = str(item?.request_id);
  const problem = errorText(item?.errors);

  if (type === 'group_create') {
    const subject = str(item?.subject);
    // Ours: by the create's request id, else the oldest unconfirmed group of that name
    const pending =
      (requestId ? await prisma.waGroup.findUnique({ where: { requestId } }) : null) ??
      (subject
        ? await prisma.waGroup.findFirst({
            where: { status: 'creating', metaGroupId: null, subject },
            orderBy: { createdAt: 'asc' },
          })
        : null);
    if (problem) {
      if (!pending) return;
      const failed = await prisma.waGroup.update({
        where: { id: pending.id },
        data: { status: 'failed', error: problem },
      });
      emitWa('wa:group', { groupId: failed.id });
      await tellStaff(
        failed,
        'A WhatsApp group was not created',
        `WhatsApp could not create “${failed.subject}”: ${problem}`
      );
      return;
    }
    if (!metaGroupId) return;
    const inviteLink = str(item?.invite_link);
    const joinApprovalMode = modeOf(item?.join_approval_mode);
    const confirmed: {
      metaGroupId: string;
      status: string;
      error: null;
      deletedAt: null;
      subject?: string;
      inviteLink?: string;
      joinApprovalMode?: string;
    } = {
      metaGroupId,
      status: 'active',
      error: null,
      deletedAt: null,
      ...(subject ? { subject } : {}),
      ...(inviteLink ? { inviteLink } : {}),
      ...(joinApprovalMode ? { joinApprovalMode } : {}),
    };
    const already = await prisma.waGroup.findUnique({ where: { metaGroupId } });
    let row: WaGroup;
    if (already && pending && pending.id !== already.id) {
      // Its first message or a sync brought it in first: one group, one row
      await prisma.waGroup.update({
        where: { id: pending.id },
        data: { status: 'deleted', deletedAt: new Date(), requestId: null },
      });
      row = await prisma.waGroup.update({
        where: { id: already.id },
        data: {
          ...confirmed,
          createdBy: already.createdBy ?? pending.createdBy,
          description: already.description ?? pending.description,
          ...(requestId ? { requestId } : {}),
        },
      });
    } else if (already ?? pending) {
      const target = (already ?? pending) as WaGroup;
      row = await prisma.waGroup.update({
        where: { id: target.id },
        data: { ...confirmed, ...(requestId && !target.requestId ? { requestId } : {}) },
      });
    } else {
      const channel = phoneNumberId
        ? await getOrCreateChannel(phoneNumberId)
        : await getDefaultChannel();
      if (!channel) return;
      try {
        row = await prisma.waGroup.create({
          data: {
            channelId: channel.id,
            ...confirmed,
            subject: subject ?? 'WhatsApp group',
            ...(requestId ? { requestId } : {}),
          },
        });
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        // The create's own answer was written between the reads above and this
        const again =
          (requestId ? await prisma.waGroup.findUnique({ where: { requestId } }) : null) ??
          (await prisma.waGroup.findUnique({ where: { metaGroupId } }));
        if (!again) throw e;
        row = await prisma.waGroup.update({ where: { id: again.id }, data: confirmed });
      }
    }
    emitWa('wa:group', { groupId: row.id });
    return;
  }

  if (type === 'group_delete' && metaGroupId) {
    const row = await prisma.waGroup.findUnique({ where: { metaGroupId } });
    if (!row) return;
    const updated = problem
      ? await prisma.waGroup.update({
          where: { id: row.id },
          data: {
            status: 'active',
            deletedAt: null,
            error: `WhatsApp did not delete the group: ${problem}`,
          },
        })
      : await prisma.waGroup.update({
          where: { id: row.id },
          data: { status: 'deleted', deletedAt: row.deletedAt ?? new Date() },
        });
    emitWa('wa:group', { groupId: updated.id });
    if (problem) {
      await tellStaff(
        updated,
        'A WhatsApp group was not deleted',
        `WhatsApp could not delete “${updated.subject}”: ${problem}`
      );
    }
  }
}

/** People joining, leaving, removed, or asking to join */
async function applyParticipants(item: any): Promise<void> {
  const metaGroupId = str(item?.group_id);
  if (!metaGroupId) return;
  const row = await prisma.waGroup.findUnique({ where: { metaGroupId } });
  // A group we do not know: a sync or its first message brings it in
  if (!row) return;
  const type = str(item?.type);
  let participants = readParticipants(row.participants);
  const data: Prisma.WaGroupUpdateInput = {};
  if (type === 'group_participants_add') {
    const before = participants.length;
    participants = withParticipants(participants, readParticipants(item?.added_participants));
    data.participants = json(participants);
    data.participantCount = Math.max(
      participants.length,
      row.participantCount + (participants.length - before)
    );
  } else if (type === 'group_participants_remove') {
    const removed = readParticipants(item?.removed_participants);
    participants = withoutParticipants(participants, removed);
    data.participants = json(participants);
    data.participantCount = Math.max(participants.length, row.participantCount - removed.length);
    const failedRemovals = (
      Array.isArray(item?.failed_participants) ? item.failed_participants : []
    ).flatMap((f: any) => (Array.isArray(f?.errors) ? f.errors : []));
    const problem = errorText(item?.errors) ?? errorText(failedRemovals);
    if (problem) data.error = `Not everyone was removed: ${problem}`;
  } else if (type === 'group_join_request_created') {
    data.pendingJoinRequests = { increment: 1 };
    const who = readParticipant(item);
    const named = who ? (await contactsFor([who]))(who) : null;
    const label = named?.name ?? who?.username ?? (who?.waId ? `+${who.waId}` : null) ?? 'Someone';
    await tellStaff(
      row,
      'Someone asked to join a WhatsApp group',
      `${label} asked to join “${row.subject}”. Approve or turn them away on the Groups page.`
    );
  } else if (type === 'group_join_request_revoked') {
    data.pendingJoinRequests = Math.max(0, row.pendingJoinRequests - 1);
  } else {
    return;
  }
  const updated = await prisma.waGroup.update({ where: { id: row.id }, data });
  emitWa('wa:group', { groupId: updated.id });
}

/** Meta applying (or not) a name, description or photo change */
async function applySettings(item: any): Promise<void> {
  const metaGroupId = str(item?.group_id);
  if (!metaGroupId) return;
  const row = await prisma.waGroup.findUnique({ where: { metaGroupId } });
  if (!row) return;
  const data: Prisma.WaGroupUpdateInput = {};
  const problems: string[] = [];
  const subject = item?.group_subject;
  if (subject && typeof subject === 'object') {
    if (subject.update_successful === false) {
      problems.push(`name: ${errorText(subject.errors) ?? 'not changed'}`);
    } else if (str(subject.text)) {
      data.subject = str(subject.text) as string;
    }
  }
  const description = item?.group_description;
  if (description && typeof description === 'object') {
    if (description.update_successful === false) {
      problems.push(`description: ${errorText(description.errors) ?? 'not changed'}`);
    } else if (typeof description.text === 'string') {
      data.description = description.text.trim() || null;
    }
  }
  const picture = item?.profile_picture;
  if (picture && typeof picture === 'object' && picture.update_successful === false) {
    problems.push(`photo: ${errorText(picture.errors) ?? 'not changed'}`);
  }
  const overall = errorText(item?.errors);
  if (overall) problems.push(overall);
  data.error = problems.length
    ? `WhatsApp did not apply every change (${problems.join('; ')})`
    : null;
  const updated = await prisma.waGroup.update({ where: { id: row.id }, data });
  emitWa('wa:group', { groupId: updated.id });
  // What the console showed may not be what Meta kept
  if (problems.length) {
    void refreshGroup(updated.id).catch((err) =>
      logger.debug(`WhatsApp groups: ${updated.id} not re-read: ${(err as Error).message}`)
    );
  }
}

/** Meta suspending a group, or lifting it */
async function applySuspension(item: any): Promise<void> {
  const metaGroupId = str(item?.group_id);
  const type = str(item?.type);
  if (!metaGroupId || (type !== 'group_suspend' && type !== 'group_suspend_cleared')) return;
  const row = await prisma.waGroup.findUnique({ where: { metaGroupId } });
  if (!row) return;
  const suspended = type === 'group_suspend';
  const updated = await prisma.waGroup.update({ where: { id: row.id }, data: { suspended } });
  emitWa('wa:group', { groupId: updated.id });
  if (suspended) {
    await tellStaff(
      updated,
      'A WhatsApp group was suspended',
      `WhatsApp suspended “${updated.subject}”. Nothing can be sent to it until WhatsApp lifts it.`
    );
  }
}
