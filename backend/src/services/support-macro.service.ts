import type { TicketCategory, TicketPriority } from '@prisma/client';
import { Prisma, TicketStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { AppError } from '../middleware/error';
import { categoryLabel } from '../config/support-categories';
import {
  cleanLine,
  escapeHtml,
  htmlToPlainText,
  sanitizeRichHtml,
  excerpt,
} from '../utils/rich-text';

/**
 * Canned replies and reply suggestions
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Agents start replies from canned text with {{placeholders}} filled for
 * the ticket in front of them. Suggestions are worked out here, without
 * sending the customer's words anywhere: canned replies scored by
 * category, audience, keywords and word overlap with the conversation, and
 * the reply that resolved the most similar earlier tickets.
 *
 * A starter set is created once (marker in SystemConfig); after that the
 * library is the team's to edit, and a deleted default stays deleted.
 */

const DEFAULTS_MARKER = 'support.macros.defaultsCreated';

export const SUPPORT_CONTACT = {
  email: env.HA_SUPPORT_EMAIL || 'support@hireadda.in',
  phone: env.HA_SUPPORT_PHONE || '+91 1762 469136',
};

const frontend = () => env.FRONTEND_URL.replace(/\/+$/, '');

// ── Placeholders ────────────────────────────────────────────────────────

export interface PlaceholderContext {
  requester: { firstName: string; name: string; email: string; role: string | null };
  ticket: { number: string; subject: string; category: TicketCategory; link: string };
  agent: { firstName: string; name: string };
}

export const PLACEHOLDERS: Array<{ key: string; label: string }> = [
  { key: 'requester.firstName', label: "Requester's first name" },
  { key: 'requester.name', label: "Requester's full name" },
  { key: 'requester.email', label: "Requester's email" },
  { key: 'ticket.number', label: 'Ticket number' },
  { key: 'ticket.subject', label: 'Ticket subject' },
  { key: 'ticket.category', label: 'Ticket category' },
  { key: 'ticket.link', label: "Link to the requester's ticket page" },
  { key: 'agent.firstName', label: 'Your first name' },
  { key: 'agent.name', label: 'Your full name' },
  { key: 'support.email', label: 'Support email' },
  { key: 'support.phone', label: 'Support phone' },
  { key: 'links.help', label: "Requester's help centre" },
  { key: 'links.verification', label: "Requester's verification page" },
  { key: 'links.settings', label: "Requester's settings" },
  { key: 'links.billing', label: 'Billing' },
  { key: 'links.invoices', label: 'Invoices' },
  { key: 'links.refundPolicy', label: 'Refund policy' },
  { key: 'links.resetPassword', label: 'Reset password' },
  { key: 'links.postJob', label: 'Post a job' },
  { key: 'business.hours', label: 'Business hours, e.g. "Mon–Fri, 9:00 AM – 6:00 PM IST"' },
  { key: 'business.nextOpening', label: 'When the desk next opens ("shortly" while open)' },
];

function placeholderValues(ctx: PlaceholderContext): Record<string, string> {
  const base = frontend();
  const role = ctx.requester.role;
  const area = role === 'EMPLOYER' ? 'employer' : role === 'CANDIDATE' ? 'candidate' : null;
  return {
    'requester.firstName': ctx.requester.firstName || 'there',
    'requester.name': ctx.requester.name || 'there',
    'requester.email': ctx.requester.email,
    'ticket.number': ctx.ticket.number,
    'ticket.subject': ctx.ticket.subject,
    'ticket.category': categoryLabel(ctx.ticket.category),
    'ticket.link': ctx.ticket.link,
    'agent.firstName': ctx.agent.firstName || 'Hire Adda Support',
    'agent.name': ctx.agent.name || 'Hire Adda Support',
    'support.email': SUPPORT_CONTACT.email,
    'support.phone': SUPPORT_CONTACT.phone,
    'links.help': area ? `${base}/${area}/help` : `${base}/contact`,
    'links.verification': `${base}/${area ?? 'employer'}/verification`,
    'links.settings': area ? `${base}/${area}/settings` : `${base}/auth/login`,
    'links.billing': `${base}/billing`,
    'links.invoices': `${base}/billing/invoices`,
    'links.refundPolicy': `${base}/refund-policy`,
    'links.resetPassword': `${base}/auth/forgot-password`,
    'links.postJob': `${base}/employer/jobs/new`,
  };
}

/**
 * Fill {{placeholders}} (values escaped; unknown ones are left for the agent
 * to see). `extra` adds values worked out elsewhere, such as business hours.
 */
export function renderPlaceholders(
  html: string,
  ctx: PlaceholderContext,
  extra: Record<string, string> = {}
): string {
  const values = { ...placeholderValues(ctx), ...extra };
  return html.replace(/\{\{\s*([a-zA-Z.]+)\s*\}\}/g, (whole, key: string) =>
    key in values ? escapeHtml(values[key]) : whole
  );
}

// ── Library ─────────────────────────────────────────────────────────────

export interface MacroInput {
  title: string;
  body: string;
  shortcut?: string | null;
  categories?: TicketCategory[];
  audiences?: string[];
  keywords?: string[];
  setStatus?: TicketStatus | null;
  setPriority?: TicketPriority | null;
  addTags?: string[];
  isActive?: boolean;
}

const normaliseShortcut = (s: string | null | undefined) =>
  s
    ? s
        .trim()
        .replace(/^\/+/, '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .slice(0, 40) || null
    : null;

const normaliseWords = (list: string[] | undefined, max: number) =>
  Array.from(
    new Set((list ?? []).map((w) => cleanLine(w, 40).toLowerCase()).filter(Boolean))
  ).slice(0, max);

function macroData(input: MacroInput) {
  return {
    title: cleanLine(input.title, 120),
    body: sanitizeRichHtml(input.body),
    shortcut: normaliseShortcut(input.shortcut),
    categories: input.categories ?? [],
    audiences: (input.audiences ?? []).filter((a) =>
      ['CANDIDATE', 'EMPLOYER', 'GUEST'].includes(a)
    ),
    keywords: normaliseWords(input.keywords, 30),
    setStatus: input.setStatus ?? null,
    setPriority: input.setPriority ?? null,
    addTags: normaliseWords(input.addTags, 10),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  };
}

function shortcutTaken(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

export async function listMacros(opts: { includeInactive?: boolean; search?: string } = {}) {
  await ensureDefaultMacros();
  return prisma.ticketMacro.findMany({
    where: {
      ...(opts.includeInactive ? {} : { isActive: true }),
      ...(opts.search
        ? {
            OR: [
              { title: { contains: opts.search, mode: 'insensitive' } },
              { shortcut: { contains: opts.search, mode: 'insensitive' } },
              { body: { contains: opts.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: [{ isActive: 'desc' }, { usageCount: 'desc' }, { title: 'asc' }],
  });
}

export async function createMacro(input: MacroInput, actorId: string) {
  try {
    return await prisma.ticketMacro.create({
      data: { ...macroData(input), createdById: actorId, updatedById: actorId },
    });
  } catch (err) {
    if (shortcutTaken(err)) {
      throw new AppError('That shortcut is already in use', 409, 'SHORTCUT_TAKEN');
    }
    throw err;
  }
}

export async function updateMacro(id: string, input: Partial<MacroInput>, actorId: string) {
  const existing = await prisma.ticketMacro.findUnique({ where: { id } });
  if (!existing) throw new AppError('Canned reply not found', 404, 'MACRO_NOT_FOUND');
  const merged: MacroInput = {
    title: input.title ?? existing.title,
    body: input.body ?? existing.body,
    shortcut: input.shortcut !== undefined ? input.shortcut : existing.shortcut,
    categories: input.categories ?? existing.categories,
    audiences: input.audiences ?? existing.audiences,
    keywords: input.keywords ?? existing.keywords,
    setStatus: input.setStatus !== undefined ? input.setStatus : existing.setStatus,
    setPriority: input.setPriority !== undefined ? input.setPriority : existing.setPriority,
    addTags: input.addTags ?? existing.addTags,
    isActive: input.isActive ?? existing.isActive,
  };
  try {
    return await prisma.ticketMacro.update({
      where: { id },
      data: { ...macroData(merged), updatedById: actorId },
    });
  } catch (err) {
    if (shortcutTaken(err)) {
      throw new AppError('That shortcut is already in use', 409, 'SHORTCUT_TAKEN');
    }
    throw err;
  }
}

export async function deleteMacro(id: string) {
  const deleted = await prisma.ticketMacro.deleteMany({ where: { id } });
  if (deleted.count === 0) throw new AppError('Canned reply not found', 404, 'MACRO_NOT_FOUND');
}

export async function recordMacroUse(id: string) {
  await prisma.ticketMacro
    .update({ where: { id }, data: { usageCount: { increment: 1 }, lastUsedAt: new Date() } })
    .catch(() => {});
}

// ── Suggestions ─────────────────────────────────────────────────────────

const STOPWORDS = new Set(
  'a an and are as at be been but by can could did do does for from had has have hello hi how i if in into is it its just me my no not of on or our please so some than thank thanks that the their them then there these they this to too us was we were what when where which who why will with would you your yours hire adda hireadda team support'.split(
    ' '
  )
);

/** Lower-case word stems, without filler words. */
export function wordsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) {
    if (STOPWORDS.has(raw)) continue;
    out.add(raw.replace(/(ing|ed|es|s)$/, '') || raw);
  }
  return out;
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.sqrt(a.size * b.size);
}

export interface MacroSuggestion {
  id: string;
  title: string;
  shortcut: string | null;
  score: number;
  reasons: string[];
}

/**
 * Canned replies ranked for a ticket: its category (+3), the requester's
 * audience (+1), each keyword found in the conversation (+2), and word
 * overlap with the title and text (up to +4).
 */
export function rankMacros(
  macros: Array<{
    id: string;
    title: string;
    body: string;
    shortcut: string | null;
    categories: TicketCategory[];
    audiences: string[];
    keywords: string[];
  }>,
  ticket: { category: TicketCategory; audience: string | null; text: string }
): MacroSuggestion[] {
  const ticketWords = wordsOf(ticket.text);
  const lower = ticket.text.toLowerCase();
  const ranked: MacroSuggestion[] = [];
  for (const m of macros) {
    let score = 0;
    const reasons: string[] = [];
    if (m.categories.length && !m.categories.includes(ticket.category)) {
      // Written for other categories: only a strong text match keeps it
      score -= 2;
    } else if (m.categories.includes(ticket.category)) {
      score += 3;
      reasons.push(`Written for ${categoryLabel(ticket.category)}`);
    }
    if (ticket.audience && m.audiences.includes(ticket.audience)) score += 1;
    const hits = m.keywords.filter((k) => k && lower.includes(k));
    if (hits.length) {
      score += Math.min(hits.length, 3) * 2;
      reasons.push(`Mentions ${hits.slice(0, 3).join(', ')}`);
    }
    const sim = overlap(ticketWords, wordsOf(`${m.title} ${htmlToPlainText(m.body)}`));
    if (sim > 0.08) {
      score += Math.min(4, sim * 10);
      if (!hits.length) reasons.push('Similar wording');
    }
    if (score >= 2.5) {
      ranked.push({
        id: m.id,
        title: m.title,
        shortcut: m.shortcut,
        score: Math.round(score * 10) / 10,
        reasons,
      });
    }
  }
  return ranked.sort((a, b) => b.score - a.score).slice(0, 5);
}

/** The reply that resolved the most similar earlier tickets (same category first). */
export async function similarResolvedReplies(ticket: {
  id: string;
  category: TicketCategory;
  text: string;
}) {
  const words = wordsOf(ticket.text);
  if (words.size === 0) return [];
  const candidates = await prisma.supportTicket.findMany({
    where: {
      id: { not: ticket.id },
      isSpam: false,
      status: { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] },
      satisfaction: { not: 'NOT_SATISFIED' },
      createdAt: { gte: new Date(Date.now() - 365 * 24 * 60 * 60_000) },
    },
    orderBy: [{ resolvedAt: 'desc' }],
    take: 200,
    select: {
      id: true,
      ticketNumber: true,
      subject: true,
      description: true,
      category: true,
      resolvedAt: true,
      satisfaction: true,
    },
  });
  const scored = candidates
    .map((c) => {
      let s = overlap(words, wordsOf(`${c.subject} ${c.description}`));
      if (c.category === ticket.category) s += 0.15;
      if (c.satisfaction === 'SATISFIED') s += 0.05;
      return { c, s };
    })
    .filter((x) => x.s >= 0.3)
    .sort((a, b) => b.s - a.s)
    .slice(0, 3);
  if (scored.length === 0) return [];
  const replies = await prisma.ticketMessage.findMany({
    where: {
      ticketId: { in: scored.map((x) => x.c.id) },
      senderType: 'ADMIN',
      isInternal: false,
      isAutoReply: false,
    },
    orderBy: { createdAt: 'desc' },
    select: { ticketId: true, body: true, createdAt: true },
  });
  return scored
    .map(({ c, s }) => {
      const reply = replies.find((r) => r.ticketId === c.id);
      if (!reply) return null;
      return {
        ticketId: c.id,
        ticketNumber: c.ticketNumber,
        subject: c.subject,
        category: c.category,
        resolvedAt: c.resolvedAt,
        satisfaction: c.satisfaction,
        similarity: Math.round(s * 100),
        replyHtml: reply.body,
        replyExcerpt: excerpt(reply.body, 220),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

// ── Starter set ─────────────────────────────────────────────────────────

const STARTERS: MacroInput[] = [
  {
    title: 'Acknowledge: looking into it',
    shortcut: 'ack',
    body: "<p>Hi {{requester.firstName}},</p><p>Thanks for getting in touch. I'm looking into this now and will update you on this ticket ({{ticket.number}}) as soon as I have news.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: 'Ask for screenshots and steps',
    shortcut: 'steps',
    categories: ['BUG_REPORT', 'TECHNICAL', 'PROFILE_RESUME', 'JOB_POSTING', 'CANDIDATE_SEARCH'],
    keywords: ['error', 'not working', 'blank', 'stuck', 'crash', 'bug', 'broken'],
    body: "<p>Hi {{requester.firstName}},</p><p>Sorry about the trouble. To find the cause quickly, could you reply with:</p><ul><li>a screenshot of the screen where it happens (you can attach it to this ticket),</li><li>the steps you took just before it happened,</li><li>the device and browser you're using.</li></ul><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: "OTP didn't arrive",
    shortcut: 'otp',
    categories: ['LOGIN_ACCESS', 'ACCOUNT'],
    keywords: ['otp', 'code', 'not received', 'verification code', 'sms'],
    body: "<p>Hi {{requester.firstName}},</p><p>A few things usually fix a missing code:</p><ul><li>Codes can take a minute to arrive. If you ask for another, use the newest one.</li><li>For email codes, check your spam or promotions folder.</li><li>For SMS, check the number is entered without the leading 0 and that your phone has signal.</li></ul><p>If it still doesn't arrive, reply here and I'll check the delivery on our side.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: 'Reset your password',
    shortcut: 'reset',
    categories: ['LOGIN_ACCESS', 'ACCOUNT'],
    keywords: ['password', 'forgot', 'locked', "can't log in", 'cannot login'],
    body: '<p>Hi {{requester.firstName}},</p><p>You can set a new password here: <a href="{{links.resetPassword}}">reset your password</a>. Enter the email on your account and follow the link we send. The link works once and expires after a short while, so use the newest one.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>',
  },
  {
    title: 'Payment deducted: send the details',
    shortcut: 'payment',
    categories: ['PAYMENT_ISSUE', 'BILLING', 'SUBSCRIPTION'],
    keywords: ['deducted', 'debited', 'payment failed', 'charged', 'transaction', 'upi'],
    body: "<p>Hi {{requester.firstName}},</p><p>Sorry for the worry. So I can trace the payment, please reply with:</p><ul><li>the payment or transaction ID (from your bank or UPI app),</li><li>the date, time and amount,</li><li>the plan you were buying.</li></ul><p>If a payment failed but the money left your account, the bank usually returns it automatically within 5–7 working days. I'll confirm what happened as soon as I have the details.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: 'Refund policy',
    shortcut: 'refund',
    categories: ['REFUND', 'SUBSCRIPTION', 'BILLING'],
    keywords: ['refund', 'money back', 'cancel'],
    body: '<p>Hi {{requester.firstName}},</p><p>Refunds can be requested within 2 days (48 hours) of a payment; after that the purchase counts as used. Approved refunds go back to the original payment method through Razorpay. The full terms are in our <a href="{{links.refundPolicy}}">refund policy</a>.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>',
  },
  {
    title: 'Where to find invoices',
    shortcut: 'invoice',
    categories: ['BILLING', 'SUBSCRIPTION'],
    keywords: ['invoice', 'gst', 'receipt', 'bill'],
    body: '<p>Hi {{requester.firstName}},</p><p>Every invoice is on your <a href="{{links.invoices}}">invoices page</a>, ready to download.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>',
  },
  {
    title: 'Verification: what to send',
    shortcut: 'verify',
    categories: ['VERIFICATION'],
    keywords: ['verify', 'verification', 'badge', 'gst', 'document'],
    body: '<p>Hi {{requester.firstName}},</p><p>You can follow your request, and send anything we asked for, on your <a href="{{links.verification}}">verification page</a>. Clear, complete scans or photos of the document get reviewed fastest.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>',
  },
  {
    title: 'Fraud report received',
    shortcut: 'fraud',
    categories: ['SAFETY_FRAUD'],
    keywords: ['fraud', 'scam', 'fake', 'money', 'pay'],
    addTags: ['safety'],
    body: "<p>Hi {{requester.firstName}},</p><p>Thank you for telling us. Our trust and safety team is looking into it and will act on the account or listing if it breaks our rules.</p><p>Please remember: genuine employers on Hire Adda never ask for money to apply, interview or join. Don't share OTPs, bank details or payments with anyone who asks.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: 'Privacy request received',
    shortcut: 'privacy',
    categories: ['PRIVACY_DATA'],
    keywords: ['delete my account', 'my data', 'privacy', 'remove'],
    body: '<p>Hi {{requester.firstName}},</p><p>You can download a copy of your data, or delete your account, from your <a href="{{links.settings}}">account settings</a>. If you\'d rather we do it for you, reply to confirm and we\'ll take care of it.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>',
  },
  {
    title: 'Feature request logged',
    shortcut: 'idea',
    categories: ['FEATURE_REQUEST', 'FEEDBACK'],
    addTags: ['feature-request'],
    setStatus: 'RESOLVED',
    body: "<p>Hi {{requester.firstName}},</p><p>Thank you for the suggestion. I've passed it to our product team; ideas like this shape what we build next. We'll let you know if it ships.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: 'Resolved: please confirm',
    shortcut: 'resolved',
    setStatus: 'RESOLVED',
    body: "<p>Hi {{requester.firstName}},</p><p>This should now be sorted. If anything still isn't right, just reply here and the ticket reopens.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
  {
    title: 'Closing: no reply',
    shortcut: 'close',
    setStatus: 'CLOSED',
    body: "<p>Hi {{requester.firstName}},</p><p>We haven't heard back, so I'm closing this ticket for now. If you still need help, reply here or open a new ticket and we'll pick it up.</p><p>{{agent.firstName}}<br>Hire Adda Support</p>",
  },
];

let defaultsChecked = false;

/** Create the starter set the first time the library is opened. */
export async function ensureDefaultMacros(): Promise<void> {
  if (defaultsChecked) return;
  try {
    await prisma.$transaction(async (tx) => {
      const marker = await tx.systemConfig.findUnique({ where: { key: DEFAULTS_MARKER } });
      if (marker) return;
      for (const m of STARTERS) {
        const exists = m.shortcut
          ? await tx.ticketMacro.findUnique({ where: { shortcut: m.shortcut } })
          : null;
        if (!exists) await tx.ticketMacro.create({ data: macroData(m) });
      }
      await tx.systemConfig.create({
        data: {
          key: DEFAULTS_MARKER,
          value: { at: new Date().toISOString(), count: STARTERS.length },
        },
      });
    });
    defaultsChecked = true;
  } catch {
    // Another pod created them at the same moment; the next call sees the marker
  }
}
