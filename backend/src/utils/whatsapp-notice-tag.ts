/**
 * The tag on the WhatsApp codes and notices the app sends itself (6 Dec 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Verification codes, security notices and the other notifications go out from
 * jobs/whatsapp.worker straight to Meta, with no WaMessage row: those rows are
 * the inbox's, and one would show a person's code to staff. So Meta's delivery
 * callbacks for them named no message the app knew, and they were replayed
 * until they aged out. A code that never arrived went unnoticed.
 *
 * Each such send now carries this tag as `biz_opaque_callback_data`, which Meta
 * echoes on every callback: the template, and the account when the sender
 * names it. jobs/whatsapp-inbound.worker counts each outcome per template
 * (`wa_notice_statuses_total`) and logs a failure with Meta's reason and the
 * account, never the number. Nothing is stored.
 */

const PREFIX = 'notice:v1:';

/** Meta's template names: lower-case letters, digits and underscores */
const TEMPLATE = /^[a-z0-9_]{1,200}$/;
/** An account id (a UUID) */
const ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAG = /^notice:v1:([a-z0-9_]{1,200})(?::([0-9a-f-]{36}))?$/i;

/**
 * The tag for a code or notice the app sends: null when the template's name
 * isn't one Meta would accept (then it goes untagged, as before)
 */
export function noticeTag(templateName: string, userId?: string | null): string | null {
  if (!TEMPLATE.test(templateName)) return null;
  const account = userId && ACCOUNT.test(userId) ? `:${userId.toLowerCase()}` : '';
  return `${PREFIX}${templateName}${account}`;
}

/** What a callback's tag says, when it's one of these; null for anything else */
export function readNoticeTag(
  value: unknown
): { template: string; userId: string | null } | null {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null;
  const match = TAG.exec(value);
  if (!match) return null;
  const userId = match[2] && ACCOUNT.test(match[2]) ? match[2] : null;
  if (match[2] && !userId) return null;
  return { template: match[1].toLowerCase(), userId };
}

/** Whether a callback's `biz_opaque_callback_data` is a code's or a notice's tag */
export const isNoticeTag = (value: unknown): boolean => readNoticeTag(value) !== null;
