/**
 * What a bounce report says
 * ═══════════════════════════════════════════════════════════════════════
 *
 * When a message can't be delivered, the receiving side writes back to the address
 * it came from, in one of two shapes: the standard delivery report (RFC 3464), or
 * plain text, as Gmail's own servers often send. Either way it usually quotes the
 * headers of the message it is about, and an employer notice carries X-HA-Notice.
 *
 * Only a final failure counts. A "still trying" report is not one, and neither is
 * an employer's auto-reply or anything else that lands in the mailbox.
 */

export interface BounceReport {
  /** The notice the report quotes; null when it quotes no headers, as some systems do. */
  noticeId: string | null;
  /** The address that failed. */
  failedRecipient: string | null;
  /** The status code, like 5.1.1. */
  status: string | null;
  /** Why, in the receiving system's words. */
  diagnostic: string | null;
  /** When the report was written; null when its date can't be read. */
  reportedAt: Date | null;
}

const NOTICE_ID = /X-HA-Notice:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const SYSTEM_ADDRESS = /^(mailer-daemon|mail-daemon|mailerdaemon|postmaster)@/i;
const SYSTEM_NAME = /mail delivery|delivery subsystem/i;
const FAILURE_SUBJECT = /fail|undeliver|returned|not delivered|rejected/i;
const DIAGNOSTIC_MAX = 240;

/** The message's own headers, with folded lines joined. */
function headersOf(raw: string): Map<string, string> {
  const end = raw.search(/\r?\n\r?\n/);
  const block = (end === -1 ? raw : raw.slice(0, end)).replace(/\r?\n[ \t]+/g, ' ');
  const headers = new Map<string, string>();
  for (const line of block.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(colon + 1).trim());
  }
  return headers;
}

function fromMailSystem(from: string): boolean {
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from;
  return SYSTEM_ADDRESS.test(address.trim()) || SYSTEM_NAME.test(from);
}

/**
 * A delivery report's own diagnosis. A plain-text failure has Gmail's "The response
 * was:" paragraph or "** Address not found **" heading, or (Google Groups) says why
 * in the first line after its greeting.
 */
function reportedReason(raw: string, isDeliveryReport: boolean): string | null {
  if (isDeliveryReport) {
    return /^Diagnostic-Code:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/im.exec(raw)?.[1] ?? null;
  }
  const response = /The response(?: from the remote server)? was:\s*((?:.+\r?\n?)+)/i.exec(
    raw
  )?.[1];
  if (response) return response;
  const heading = /^\*\*\s*(.+?)\s*\*\*\s*$/m.exec(raw)?.[1];
  if (heading) return heading;
  const body = raw.slice(raw.search(/\r?\n\r?\n/) + 1);
  return (
    body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !/^(hello|hi|dear)\b/i.test(line)) ?? null
  );
}

/** "550-5.1.1 The account… 550-5.1.1 does not exist. For more…" reads "The account does not exist." */
function readable(text: string | null): string | null {
  if (!text) return null;
  const clean = text
    .replace(/=\r?\n/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\w-]+;\s*/, '')
    .replace(/\b[245]\d\d[- ]#?(?:\d\.\d{1,3}\.\d{1,3}\s+)?/g, '')
    .split(/\s(?:for more information|learn more|https?:\/\/)/i)[0]
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .replace(/[\s-]+$/, '')
    .trim();
  return clean ? clean.slice(0, DIAGNOSTIC_MAX) : null;
}

/** The final failure a message reports, or null for any other message. */
export function readBounceReport(raw: string): BounceReport | null {
  const headers = headersOf(raw);
  const subject = headers.get('subject') ?? '';
  const isDeliveryReport =
    /delivery-status/i.test(headers.get('content-type') ?? '') ||
    /^content-type:\s*message\/(?:global-)?delivery-status/im.test(raw);

  let status = /^Status:\s*([245]\.\d{1,3}\.\d{1,3})/im.exec(raw)?.[1] ?? null;
  if (isDeliveryReport) {
    const action = /^Action:\s*([a-z-]+)/im.exec(raw)?.[1]?.toLowerCase();
    // A message retried until it gave up says "failed" with a 4.x.x code, and is final.
    const failed = action ? action === 'failed' : Boolean(status?.startsWith('5'));
    if (!failed) return null;
  } else {
    if (!fromMailSystem(headers.get('from') ?? '')) return null;
    if (/delay/i.test(subject) || /delivery incomplete/i.test(raw)) return null;
    if (!headers.has('x-failed-recipients') && !FAILURE_SUBJECT.test(subject)) return null;
    status = null;
  }

  const reason = reportedReason(raw, isDeliveryReport);
  status ??= /\b5\.\d{1,3}\.\d{1,3}\b/.exec(reason ?? '')?.[0] ?? null;
  const recipient =
    /^Final-Recipient:\s*[^;\r\n]+;\s*<?([^\s<>;]+@[^\s<>;]+)/im.exec(raw)?.[1] ??
    /^Original-Recipient:\s*[^;\r\n]+;\s*<?([^\s<>;]+@[^\s<>;]+)/im.exec(raw)?.[1] ??
    headers.get('x-failed-recipients')?.split(',')[0];
  const date = new Date(headers.get('date') ?? '');

  return {
    noticeId: NOTICE_ID.exec(raw)?.[1]?.toLowerCase() ?? null,
    failedRecipient: recipient?.trim().toLowerCase() || null,
    status,
    diagnostic: readable(reason),
    reportedAt: Number.isNaN(date.getTime()) ? null : date,
  };
}
