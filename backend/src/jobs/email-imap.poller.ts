import { ImapFlow, type ImapFlowOptions } from 'imapflow';
import { simpleParser, type ParsedMail, type AddressObject } from 'mailparser';
import { env } from '../config/env';
import logger from '../config/logger';
import { prisma } from '../config/prisma';
import { readBounceReport } from '../ingest/notices/bounce-report';
import { ingestInbound, type InboundEmail } from '../services/email-inbound.service';

/**
 * Long-running IMAP poller (runs only on the worker leader). There are NO ESP
 * webhooks on the self-hosted MTA, so this is the sole ingestion path for
 * bounces (DSN), complaints (ARF), and human replies. Polls UNSEEN messages in
 * the bounce + replies mailboxes on a fixed interval, parses each with
 * mailparser, hands it to the inbound service, then marks it \Seen. Idempotent
 * end-to-end (dedup by Message-ID), so a re-poll never double-processes.
 */

let running = false;
let timer: NodeJS.Timeout | null = null;
let idleClient: ImapFlow | null = null;
let idleReconnectTimer: NodeJS.Timeout | null = null;
const MAX_PER_MAILBOX = 200;
/** How far the sending account has been read, by UID. */
const SENDING_ACCOUNT_POSITION_KEY = 'email.sendingAccount.readUpTo';
/** A report's useful part comes early; a message longer than this is someone's attachment. */
const REPORT_BYTES = 256 * 1024;

/**
 * The system mailbox. It is reached through the K8s service
 * (mailserver-external), so TLS checks the certificate against the actual
 * mail domain, as the SMTP transport does (services/email.service.ts).
 */
function mailboxConnection(
  auth: { user: string; pass: string } = {
    user: env.IMAP_USER as string,
    pass: env.IMAP_PASS as string,
  }
): ImapFlowOptions {
  return {
    host: env.IMAP_HOST as string,
    port: parseInt(env.IMAP_PORT, 10) || 993,
    secure: env.IMAP_SECURE !== 'false',
    servername: 'mail.hireadda.in',
    auth,
    logger: false,
  };
}

function imapConfigured(): boolean {
  return !!(env.IMAP_HOST && env.IMAP_USER && env.IMAP_PASS);
}

export function startEmailImapPoller(): void {
  if (running) return;
  if (!imapConfigured()) {
    logger.info('Email IMAP poller disabled (IMAP_HOST/USER/PASS not set)');
    return;
  }
  running = true;
  const interval = parseInt(env.IMAP_POLL_INTERVAL_MS, 10) || 60_000;
  logger.info(`Email IMAP poller started (every ${interval}ms)`);
  const sending = sendingAccount();
  if (sending) logger.info(`Bounce reports are read from ${sending.user}`);
  const tick = (): void => {
    void pollOnce()
      .catch((e) => logger.warn(`Email IMAP poll failed: ${(e as Error).message}`))
      .then(() => pollSendingAccount())
      .catch((e) => logger.warn(`Bounce report poll failed: ${(e as Error).message}`))
      .finally(() => {
        if (running) timer = setTimeout(tick, interval);
      });
  };
  tick();
  // Near-real-time push via IMAP IDLE on the replies mailbox; the interval poll
  // above is the fallback when IDLE is unsupported or the connection drops.
  void startIdle();
}

export async function stopEmailImapPoller(): Promise<void> {
  running = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (idleReconnectTimer) {
    clearTimeout(idleReconnectTimer);
    idleReconnectTimer = null;
  }
  if (idleClient) {
    const c = idleClient;
    idleClient = null;
    await c.logout().catch(() => {});
  }
}

/** Hold an IMAP IDLE connection on the replies mailbox; poll immediately on new mail. */
async function startIdle(): Promise<void> {
  if (!running || !imapConfigured() || idleClient) return;
  const mailbox = env.EMAIL_REPLIES_MAILBOX || 'INBOX';
  const client = new ImapFlow(mailboxConnection());
  idleClient = client;
  // imapflow auto-enters IDLE while the mailbox is open; 'exists' fires on new mail.
  client.on('exists', () => {
    void pollOnce().catch(() => {});
  });
  client.on('error', () => {
    /* handled by 'close' → reconnect */
  });
  client.on('close', () => {
    if (idleClient === client) idleClient = null;
    scheduleIdleReconnect();
  });
  try {
    await client.connect();
    await client.mailboxOpen(mailbox);
    logger.info('Email IMAP IDLE connected (replies mailbox)');
  } catch (e) {
    logger.warn(`Email IMAP IDLE failed, falling back to polling: ${(e as Error).message}`);
    if (idleClient === client) idleClient = null;
    scheduleIdleReconnect();
  }
}

function scheduleIdleReconnect(): void {
  if (!running || idleReconnectTimer || idleClient) return;
  idleReconnectTimer = setTimeout(() => {
    idleReconnectTimer = null;
    void startIdle();
  }, 30_000);
}

async function pollOnce(): Promise<void> {
  const mailboxes = Array.from(
    new Set([env.EMAIL_BOUNCE_MAILBOX || 'INBOX', env.EMAIL_REPLIES_MAILBOX || 'INBOX'])
  );

  const client = new ImapFlow(mailboxConnection());

  await client.connect();
  try {
    for (const mailbox of mailboxes) {
      const lock = await client.getMailboxLock(mailbox).catch(() => null);
      if (!lock) continue;
      try {
        const uids = (await client.search({ seen: false }, { uid: true })) || [];
        if (!uids.length) continue;
        const slice = uids.slice(0, MAX_PER_MAILBOX);
        // Fetched in full before processing: an IMAP command issued inside a
        // fetch() loop (marking \Seen below) waits for the FETCH to finish,
        // which waits for the loop, so the poll hung on its first message.
        const messages = await client.fetchAll(slice, { uid: true, source: true }, { uid: true });
        for (const msg of messages) {
          try {
            const raw = msg.source?.toString('utf8') ?? '';
            const parsed = await simpleParser(msg.source as Buffer);
            const email = toInboundEmail(parsed, raw, mailbox, msg.uid);
            if (email.messageId) await ingestInbound(email);
            await client
              .messageFlagsAdd(String(msg.uid), ['\\Seen'], { uid: true })
              .catch(() => {});
          } catch (e) {
            logger.warn(
              `Email IMAP message ${msg.uid} parse/ingest failed: ${(e as Error).message}`
            );
          }
        }
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

/** The account mail goes out from, unless the poll above reads it already. */
function sendingAccount(): { user: string; pass: string } | null {
  const { SMTP_USER: user, SMTP_PASS: pass, IMAP_USER: polled } = env;
  if (!imapConfigured() || !user || !pass) return null;
  return user.toLowerCase() === polled?.toLowerCase() ? null : { user, pass };
}

/**
 * A bounce report comes back to the address a message went out from. That is the
 * app's SMTP login (noreply@), not the mailbox polled above, so reports about employer
 * notices arrive there. Only those are acted on. Employers' auto-replies there are
 * not conversations for the inbox, and other reports (a user's mistyped address) would
 * feed the suppression list, which stops digests too.
 *
 * The mailbox opens read-only, so nothing in it is marked or moved. How far it has been
 * read is kept by UID, and reading a report again changes nothing, so the first poll
 * simply starts with the reports already there.
 */
async function pollSendingAccount(): Promise<void> {
  const account = sendingAccount();
  if (!account) return;
  const client = new ImapFlow(mailboxConnection(account));
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX', { readOnly: true });
    try {
      await readNewReports(client);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

async function readNewReports(client: ImapFlow): Promise<void> {
  if (!client.mailbox) return;
  const uidValidity = String(client.mailbox.uidValidity);
  const saved = await prisma.systemConfig.findUnique({
    where: { key: SENDING_ACCOUNT_POSITION_KEY },
  });
  const position = saved?.value as { uidValidity?: string; uid?: number } | null;
  const after = position?.uidValidity === uidValidity ? (position.uid ?? 0) : 0;
  // A range ending in * always includes the newest message, even one read already.
  const found = (await client.search({ uid: `${after + 1}:*` }, { uid: true })) || [];
  const uids = found.filter((uid) => uid > after).slice(0, MAX_PER_MAILBOX);
  if (!uids.length) return;
  const messages = await client.fetchAll(
    uids,
    { uid: true, source: { maxLength: REPORT_BYTES } },
    { uid: true }
  );
  const { recordBounceReport } = await import('../ingest/notices/notices');
  let upTo = after;
  let recorded = 0;
  try {
    for (const msg of [...messages].sort((a, b) => a.uid - b.uid)) {
      const report = readBounceReport(msg.source?.toString('utf8') ?? '');
      if (report && (await recordBounceReport(report))) recorded++;
      upTo = msg.uid;
    }
  } finally {
    // A failure stops here, and the next poll carries on from the message that failed.
    if (upTo > after) {
      const value = { uidValidity, uid: upTo };
      await prisma.systemConfig.upsert({
        where: { key: SENDING_ACCOUNT_POSITION_KEY },
        create: { key: SENDING_ACCOUNT_POSITION_KEY, value },
        update: { value },
      });
    }
  }
  if (recorded) logger.info(`Recorded ${recorded} bounced employer notice(s)`);
}

function addressList(a: AddressObject | AddressObject[] | undefined): string[] {
  if (!a) return [];
  const arr = Array.isArray(a) ? a : [a];
  const out: string[] = [];
  for (const obj of arr) {
    for (const v of obj.value ?? []) if (v.address) out.push(v.address);
  }
  return out;
}

function toInboundEmail(
  parsed: ParsedMail,
  raw: string,
  mailbox: string,
  uid: number
): InboundEmail {
  const references = Array.isArray(parsed.references)
    ? parsed.references
    : parsed.references
      ? [parsed.references]
      : [];
  const contentType = parsed.headers.get('content-type') as
    | { params?: Record<string, string> }
    | undefined;
  const autoSub = parsed.headers.get('auto-submitted');
  const attachments = (parsed.attachments ?? [])
    .filter((a) => a.content)
    .map((a) => ({
      filename: a.filename || 'attachment',
      contentType: a.contentType || 'application/octet-stream',
      size: typeof a.size === 'number' ? a.size : (a.content as Buffer).length,
      content: a.content as Buffer,
    }));
  return {
    // Deterministic fallback so a message lacking a Message-ID header (some DSNs)
    // is still stored + deduped instead of silently dropped.
    messageId:
      parsed.messageId || `<ha-inbound.${mailbox}.${uid}@${env.IMAP_HOST || 'mail.local'}>`,
    from: parsed.from?.text ?? '',
    to: addressList(parsed.to),
    cc: addressList(parsed.cc),
    subject: parsed.subject ?? null,
    inReplyTo: parsed.inReplyTo ?? null,
    references,
    text: parsed.text ?? null,
    html: typeof parsed.html === 'string' ? parsed.html : null,
    raw,
    autoSubmitted: !!autoSub && String(autoSub).toLowerCase() !== 'no',
    reportType: contentType?.params?.['report-type'] ?? null,
    mailbox,
    imapUid: uid,
    attachments,
  };
}
