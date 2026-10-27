import type { TicketAutomationRule, TicketCategory, TicketPriority } from '@prisma/client';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { cleanLine, sanitizeRichHtml } from '../utils/rich-text';
import { isWithinBusinessHours, type SupportSettings } from './support-settings.service';

/**
 * Auto-reply rules
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A rule watches new tickets or requester replies, and when its conditions
 * hold it posts a public reply and/or sets priority, assigns, and tags.
 * Rules run in `sortOrder`; the first one that matches and hasn't already
 * fired on the ticket wins, so each rule acts at most once per ticket and a
 * ticket gets at most `support.settings.autoReply.maxPerTicket` automatic
 * replies in all. Matching lives here; ticket.service applies the result,
 * because posting and emailing a reply is its job.
 */

export const AUTOMATION_TRIGGERS = ['TICKET_CREATED', 'REQUESTER_REPLIED'] as const;
export type AutomationTrigger = (typeof AUTOMATION_TRIGGERS)[number];

const DEFAULTS_MARKER = 'support.automation.defaultsCreated';

export interface RuleInput {
  name: string;
  description?: string | null;
  trigger: AutomationTrigger;
  isActive?: boolean;
  sortOrder?: number;
  categories?: TicketCategory[];
  audiences?: string[];
  surfaces?: string[];
  priorities?: TicketPriority[];
  keywords?: string[];
  keywordScope?: 'SUBJECT' | 'BODY' | 'BOTH';
  businessHours?: 'ANY' | 'INSIDE' | 'OUTSIDE';
  replyBody?: string | null;
  setPriority?: TicketPriority | null;
  assignToId?: string | null;
  addTags?: string[];
}

const words = (list: string[] | undefined, max: number) =>
  Array.from(
    new Set((list ?? []).map((w) => cleanLine(w, 60).toLowerCase()).filter(Boolean))
  ).slice(0, max);

async function assertAssignable(adminId: string | null | undefined) {
  if (!adminId) return;
  const admin = await prisma.user.findUnique({
    where: { id: adminId },
    select: { role: true, isActive: true },
  });
  if (!admin || (admin.role !== Role.ADMIN && admin.role !== Role.SUPER_ADMIN) || !admin.isActive) {
    throw new AppError('Choose an active admin to assign to', 400, 'INVALID_ASSIGNEE');
  }
}

function ruleData(input: RuleInput) {
  const replyBody = input.replyBody ? sanitizeRichHtml(input.replyBody) : null;
  const data = {
    name: cleanLine(input.name, 120),
    description: input.description ? cleanLine(input.description, 500) || null : null,
    trigger: input.trigger,
    sortOrder: Math.max(0, Math.min(10_000, Math.round(input.sortOrder ?? 100))),
    categories: input.categories ?? [],
    audiences: (input.audiences ?? []).filter((a) =>
      ['CANDIDATE', 'EMPLOYER', 'GUEST'].includes(a)
    ),
    surfaces: words(input.surfaces, 20),
    priorities: input.priorities ?? [],
    keywords: words(input.keywords, 40),
    keywordScope: input.keywordScope ?? 'BOTH',
    businessHours: input.businessHours ?? 'ANY',
    replyBody: replyBody || null,
    setPriority: input.setPriority ?? null,
    assignToId: input.assignToId ?? null,
    addTags: words(input.addTags, 10),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  };
  if (!data.replyBody && !data.setPriority && !data.assignToId && data.addTags.length === 0) {
    throw new AppError('A rule needs a reply or at least one action', 400, 'RULE_HAS_NO_ACTION');
  }
  return data;
}

export async function listRules() {
  await ensureDefaultRules();
  return prisma.ticketAutomationRule.findMany({
    orderBy: [{ trigger: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
}

export async function createRule(input: RuleInput, actorId: string) {
  await assertAssignable(input.assignToId);
  return prisma.ticketAutomationRule.create({
    data: { ...ruleData(input), createdById: actorId, updatedById: actorId },
  });
}

export async function updateRule(id: string, input: Partial<RuleInput>, actorId: string) {
  const existing = await prisma.ticketAutomationRule.findUnique({ where: { id } });
  if (!existing) throw new AppError('Rule not found', 404, 'RULE_NOT_FOUND');
  const merged: RuleInput = {
    name: input.name ?? existing.name,
    description: input.description !== undefined ? input.description : existing.description,
    trigger: input.trigger ?? (existing.trigger as AutomationTrigger),
    isActive: input.isActive ?? existing.isActive,
    sortOrder: input.sortOrder ?? existing.sortOrder,
    categories: input.categories ?? existing.categories,
    audiences: input.audiences ?? existing.audiences,
    surfaces: input.surfaces ?? existing.surfaces,
    priorities: input.priorities ?? existing.priorities,
    keywords: input.keywords ?? existing.keywords,
    keywordScope: input.keywordScope ?? (existing.keywordScope as RuleInput['keywordScope']),
    businessHours: input.businessHours ?? (existing.businessHours as RuleInput['businessHours']),
    replyBody: input.replyBody !== undefined ? input.replyBody : existing.replyBody,
    setPriority: input.setPriority !== undefined ? input.setPriority : existing.setPriority,
    assignToId: input.assignToId !== undefined ? input.assignToId : existing.assignToId,
    addTags: input.addTags ?? existing.addTags,
  };
  if (input.assignToId !== undefined) await assertAssignable(input.assignToId);
  return prisma.ticketAutomationRule.update({
    where: { id },
    data: { ...ruleData(merged), updatedById: actorId },
  });
}

export async function deleteRule(id: string) {
  const deleted = await prisma.ticketAutomationRule.deleteMany({ where: { id } });
  if (deleted.count === 0) throw new AppError('Rule not found', 404, 'RULE_NOT_FOUND');
}

// ── Matching ────────────────────────────────────────────────────────────

export interface RuleTicket {
  id: string;
  category: TicketCategory;
  priority: TicketPriority;
  audience: string | null;
  sourceSurface: string | null;
  subject: string;
  /** The text the trigger is about: the first message, or the latest reply */
  body: string;
}

export function ruleMatches(
  rule: TicketAutomationRule,
  ticket: RuleTicket,
  settings: SupportSettings,
  now = new Date()
): boolean {
  if (rule.categories.length && !rule.categories.includes(ticket.category)) return false;
  if (rule.priorities.length && !rule.priorities.includes(ticket.priority)) return false;
  if (rule.audiences.length && !(ticket.audience && rule.audiences.includes(ticket.audience))) {
    return false;
  }
  if (
    rule.surfaces.length &&
    !(ticket.sourceSurface && rule.surfaces.includes(ticket.sourceSurface))
  ) {
    return false;
  }
  if (rule.businessHours !== 'ANY') {
    const open = isWithinBusinessHours(now, settings.businessHours);
    if (rule.businessHours === 'INSIDE' ? !open : open) return false;
  }
  if (rule.keywords.length) {
    const hay = [
      rule.keywordScope !== 'BODY' ? ticket.subject : '',
      rule.keywordScope !== 'SUBJECT' ? ticket.body : '',
    ]
      .join('\n')
      .toLowerCase();
    if (!rule.keywords.some((k) => hay.includes(k))) return false;
  }
  return true;
}

/** The first active rule for `trigger` that matches and hasn't fired on this ticket. */
export async function pickRule(
  trigger: AutomationTrigger,
  ticket: RuleTicket,
  settings: SupportSettings
): Promise<TicketAutomationRule | null> {
  await ensureDefaultRules();
  const rules = await prisma.ticketAutomationRule.findMany({
    where: { isActive: true, trigger },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  if (rules.length === 0) return null;
  const fired = await prisma.ticketMessage.findMany({
    where: { ticketId: ticket.id, automationRuleId: { not: null } },
    select: { automationRuleId: true },
  });
  const done = new Set(fired.map((f) => f.automationRuleId));
  return rules.find((r) => !done.has(r.id) && ruleMatches(r, ticket, settings)) ?? null;
}

export async function recordFiring(ruleId: string) {
  await prisma.ticketAutomationRule
    .update({
      where: { id: ruleId },
      data: { timesFired: { increment: 1 }, lastFiredAt: new Date() },
    })
    .catch(() => {});
}

// ── Starter rules ───────────────────────────────────────────────────────

const STARTERS: RuleInput[] = [
  {
    name: 'After-hours acknowledgement',
    description: 'Tells people who write outside business hours when to expect a reply.',
    trigger: 'TICKET_CREATED',
    sortOrder: 900,
    businessHours: 'OUTSIDE',
    replyBody:
      "<p>Hi {{requester.firstName}},</p><p>Thanks for writing in. Your ticket number is <strong>{{ticket.number}}</strong>. Our team works {{business.hours}}, so we'll pick this up {{business.nextOpening}}.</p><p>Hire Adda Support</p>",
  },
  {
    name: 'Payment issue: ask for the transaction details',
    description:
      'Asks for the payment ID straight away, so the payment can be traced on the first reply.',
    trigger: 'TICKET_CREATED',
    sortOrder: 100,
    categories: ['PAYMENT_ISSUE'],
    addTags: ['payment'],
    replyBody:
      "<p>Hi {{requester.firstName}},</p><p>Sorry about the payment trouble. If you haven't already, please reply with the payment or transaction ID from your bank or UPI app, plus the date, time and amount. That lets us trace it straight away.</p><p>If a payment failed but the money left your account, the bank usually returns it automatically within 5–7 working days.</p><p>Hire Adda Support</p>",
  },
  {
    name: 'Fraud report: safety advice',
    description: 'Sends safety advice at once and marks the ticket for the trust and safety team.',
    trigger: 'TICKET_CREATED',
    sortOrder: 50,
    categories: ['SAFETY_FRAUD'],
    setPriority: 'HIGH',
    addTags: ['safety'],
    replyBody:
      "<p>Hi {{requester.firstName}},</p><p>Thank you for reporting this. Our trust and safety team will look into it.</p><p>Until then: genuine employers on Hire Adda never ask for money to apply, interview or join, and we never ask for your OTP or bank details. Please don't pay or share those with anyone who asks.</p><p>Hire Adda Support</p>",
  },
];

let defaultsChecked = false;

export async function ensureDefaultRules(): Promise<void> {
  if (defaultsChecked) return;
  try {
    await prisma.$transaction(async (tx) => {
      const marker = await tx.systemConfig.findUnique({ where: { key: DEFAULTS_MARKER } });
      if (marker) return;
      for (const r of STARTERS) await tx.ticketAutomationRule.create({ data: ruleData(r) });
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
