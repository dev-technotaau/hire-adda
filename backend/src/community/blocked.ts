import crypto from 'crypto';
import type { CommunityContactKind, Prisma } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { toE164 } from '../utils/phone';
import { findContacts, isWhatsAppLink } from './contact-text';
import type { CommunityContent } from './content';
import { contactWords, typedContacts } from './texts';

/**
 * Numbers and emails that must not be posted again (PLAN.md 8, "Removing
 * someone's details"). Someone asked for theirs to be removed, so keeping
 * them readable would defeat the point: only an HMAC made with a server key
 * is kept, with a hint that's enough to recognise the entry on the list.
 */

let key: Buffer | null = null;

function blockSecret(): Buffer {
  key ??= crypto.createHmac('sha256', env.JWT_SECRET).update('community-blocked').digest();
  return key;
}

export interface ContactValue {
  kind: CommunityContactKind;
  /** The number in international form (or its digits), or the email in lower case */
  value: string;
}

/** The number in a link that opens a chat */
const CHAT_NUMBER =
  /(?:wa\.me\/(?:c\/)?|phone=|t\.me\/|signal\.me\/#p\/)\+?(\d(?:[\s+-]?\d){7,14})(?!\d)/i;

/** A number or email as it's compared, or null when it's neither. */
export function contactValue(raw: string): ContactValue | null {
  // As links write "+" and spaces
  const text = raw.trim().replace(/%2b/gi, '+').replace(/%20/g, ' ');
  if (!text) return null;
  const email = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.exec(text.replace(/^mailto:/i, ''));
  if (email) return { kind: 'EMAIL', value: email[0].toLowerCase() };
  const chat = CHAT_NUMBER.exec(text)?.[1];
  // Other links have no number, whatever digits are in them ("wa.me/message/AB1234567")
  if (!chat && /^(?:https?:\/\/|www\.|wa\.)/i.test(text)) return null;
  const digits = chat
    ? `+${chat.replace(/\D/g, '')}`
    : text.replace(/^(?:tel|sms|whatsapp):/i, '').trim();
  const e164 = toE164(digits);
  if (e164) return { kind: 'PHONE', value: e164 };
  const bare = digits.replace(/\D/g, '');
  return bare.length >= 7 ? { kind: 'PHONE', value: bare } : null;
}

export const contactHash = (c: ContactValue): string =>
  crypto.createHmac('sha256', blockSecret()).update(`${c.kind}|${c.value}`).digest('base64url');

/** "ends 4821", "r…@gmail.com" */
export function contactHint(c: ContactValue): string {
  if (c.kind === 'PHONE') return `ends ${c.value.slice(-4)}`;
  const [name, site] = c.value.split('@');
  return `${name.slice(0, 1)}…@${site}`;
}

/** Every number and email in a post, in its contact fields, texts and links, each once. */
export function contactValuesOf(content: CommunityContent): ContactValue[] {
  const raw = [
    ...content.contacts.flatMap((c) => [c.phone, c.whatsapp, c.email]),
    ...contactWords(content).flatMap((words) => findContacts(words).map((f) => f.text)),
    ...typedContacts(content).map((f) => f.text),
  ];
  const out = new Map<string, ContactValue>();
  for (const text of raw) {
    const value = contactValue(text);
    if (value) out.set(`${value.kind}|${value.value}`, value);
  }
  return [...out.values()];
}

export interface OfferedContact {
  field: 'phone' | 'whatsapp' | 'email';
  value: string;
}

/**
 * The numbers and emails typed in a post that no contact has yet: the form
 * offers to add them (PLAN.md 6.2).
 */
export function contactsToOffer(content: CommunityContent): OfferedContact[] {
  const keyOf = (v: ContactValue) => `${v.kind}|${v.value}`;
  const added = new Set(
    content.contacts
      .flatMap((c) => [contactValue(c.phone), contactValue(c.whatsapp), contactValue(c.email)])
      .filter((v): v is ContactValue => v !== null)
      .map(keyOf)
  );
  const out = new Map<string, OfferedContact>();
  for (const { text } of typedContacts(content)) {
    const value = contactValue(text);
    if (!value || added.has(keyOf(value))) continue;
    const chat = isWhatsAppLink(text);
    // The same number can be typed and linked: its WhatsApp link says more
    if (!out.has(keyOf(value)) || chat) {
      const field = value.kind === 'EMAIL' ? 'email' : chat ? 'whatsapp' : 'phone';
      out.set(keyOf(value), { field, value: value.value });
    }
  }
  return [...out.values()].slice(0, 10);
}

/** The ones on the list, as their hints. */
export async function blockedContactsIn(content: CommunityContent): Promise<string[]> {
  const values = contactValuesOf(content);
  if (values.length === 0) return [];
  const rows = await prisma.communityBlockedContact.findMany({
    where: { hash: { in: values.map(contactHash) } },
    select: { hash: true },
  });
  const hits = new Set(rows.map((r) => r.hash));
  return values.filter((v) => hits.has(contactHash(v))).map(contactHint);
}

/** Add numbers and emails to the list (ones already on it stay as they are). */
export async function blockContacts(
  tx: Prisma.TransactionClient,
  values: ContactValue[],
  by: { actorId: string; reportId?: string | null }
): Promise<number> {
  if (values.length === 0) return 0;
  const { count } = await tx.communityBlockedContact.createMany({
    data: values.map((v) => ({
      kind: v.kind,
      hash: contactHash(v),
      hint: contactHint(v),
      reportId: by.reportId ?? null,
      createdById: by.actorId,
    })),
    skipDuplicates: true,
  });
  return count;
}
