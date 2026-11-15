/**
 * Who a WhatsApp customer is, as Meta describes them.
 *
 * A customer has up to three identifiers, and they are kept side by side:
 *  - the phone number (`wa_id` / `from` / `to`), as always;
 *  - the business-scoped user ID (BSUID, `user_id` / `from_user_id` /
 *    `to_user_id`), on every messages webhook since April 2026;
 *  - the WhatsApp username (`profile.username`), for customers who adopted one.
 *
 * Meta can WITHHOLD the phone number of a customer who has a username (unless
 * we messaged each other in the last 30 days or they are in our contact book).
 * Integrations keyed on the phone alone drop those messages; this one keys on
 * whichever identifier it is given, the phone first.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's webhook shapes */

export interface WaIdentity {
  /** The phone number as Meta sent it (digits, no `+`), or null when withheld */
  phone: string | null;
  /** Meta's business-scoped user ID, e.g. `US.13491208655302741918` */
  bsuid: string | null;
  /** The parent BSUID, for portfolios enrolled in parent user IDs */
  parentBsuid: string | null;
  /** The customer's WhatsApp username */
  username: string | null;
  /** The customer's WhatsApp profile (display) name */
  profileName: string | null;
}

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

interface WebhookContactEntry {
  wa_id?: unknown;
  user_id?: unknown;
  parent_user_id?: unknown;
  profile?: { name?: unknown; username?: unknown } | null;
}

/** The `contacts[]` entry describing a person, matched on either identifier */
function contactEntryFor(
  contacts: unknown,
  phone: string | null,
  bsuid: string | null
): WebhookContactEntry | null {
  const list = Array.isArray(contacts) ? (contacts as WebhookContactEntry[]) : [];
  const match = list.find(
    (c) => (bsuid && str(c?.user_id) === bsuid) || (phone && str(c?.wa_id) === phone)
  );
  // One entry and no identifier to match it on is still that person: Meta sends
  // one `contacts[]` entry per conversation party.
  return match ?? (list.length === 1 ? list[0] : null);
}

function identityFrom(
  phoneRaw: unknown,
  bsuidRaw: unknown,
  parentRaw: unknown,
  contacts: unknown
): WaIdentity {
  const phone0 = str(phoneRaw);
  const bsuid0 = str(bsuidRaw);
  const entry = contactEntryFor(contacts, phone0, bsuid0);
  return {
    phone: phone0 ?? str(entry?.wa_id),
    bsuid: bsuid0 ?? str(entry?.user_id),
    parentBsuid: str(parentRaw) ?? str(entry?.parent_user_id),
    username: str(entry?.profile?.username),
    profileName: str(entry?.profile?.name),
  };
}

/** The customer who SENT an inbound message (`messages` webhook) */
export function identityOfSender(msg: any, contacts: unknown): WaIdentity {
  return identityFrom(msg?.from, msg?.from_user_id, msg?.from_parent_user_id, contacts);
}

/**
 * The customer a business message went TO (`smb_message_echoes`: a message our
 * WhatsApp Business app sent on a coexistence number).
 */
export function identityOfRecipient(echo: any, contacts: unknown): WaIdentity {
  return identityFrom(echo?.to, echo?.to_user_id, echo?.to_parent_user_id, contacts);
}

/** The customer a chat-history thread is with (`history` webhook) */
export function identityOfThread(thread: any): WaIdentity {
  const ctx = thread?.context ?? {};
  return {
    phone: str(ctx.wa_id) ?? (/^\d{6,}$/.test(String(thread?.id ?? '')) ? str(thread.id) : null),
    bsuid: str(ctx.user_id),
    parentBsuid: str(ctx.parent_user_id),
    username: str(ctx.username),
    profileName: null,
  };
}

/** Whether there is anything to key a contact on */
export function isIdentifiable(identity: WaIdentity): boolean {
  return !!(identity.phone || identity.bsuid);
}

/**
 * Where an outbound message goes: `to` (the phone) whenever we hold one, else
 * `recipient` (the BSUID; the Cloud API accepts it from July 2026). Meta reads
 * `to` first when both are present, so only one is ever sent. Null when the
 * contact has neither.
 */
export function graphRecipient(
  phoneDigits: string | null | undefined,
  bsuid: string | null | undefined
): { to: string } | { recipient: string } | null {
  if (phoneDigits) return { to: phoneDigits };
  if (bsuid) return { recipient: bsuid };
  return null;
}

/**
 * How a contact is named where a name is not enough: the phone, else the
 * username, else the BSUID.
 */
export function contactHandle(c: {
  phone?: string | null;
  waUsername?: string | null;
  waUserId?: string | null;
}): string {
  if (c.phone && !/^(erased|merged):/.test(c.phone)) return c.phone;
  if (c.waUsername) return `@${c.waUsername.replace(/^@/, '')}`;
  return c.waUserId ?? 'unknown';
}

/** The suppression-list key for a contact Meta knows only by BSUID */
export function bsuidSuppressionKey(bsuid: string): string {
  return `bsuid:${bsuid}`;
}

/**
 * The do-not-contact key for a contact: its number, else `bsuid:<id>` for a
 * customer Meta identifies by user ID alone. Null when it has neither.
 */
export function contactSuppressionKey(c: {
  phone: string | null;
  waUserId?: string | null;
}): string | null {
  return c.phone ?? (c.waUserId ? bsuidSuppressionKey(c.waUserId) : null);
}
