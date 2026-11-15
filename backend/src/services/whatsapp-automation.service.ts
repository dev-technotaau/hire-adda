import { Prisma } from '@prisma/client';
import type { WaAutomation, WaAutomationRun } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { outboundRequest, checkOutboundUrl } from '../utils/wa-outbound-http';
import {
  MAX_EVENT_DEPTH,
  WA_CONTACT_EVENTS,
  announceAttributeChanges,
  announceTagChanges,
  type WaContactEventFacts,
  type WaContactEventName,
} from './whatsapp-contact-events';
import { scoreRuleMatches } from './whatsapp-scoring.service';
import { normaliseAttributes } from './whatsapp-contact-fields.service';
import { getWaSettings } from './whatsapp-settings.service';
import { notifyAutomationStaff } from './whatsapp-automation-alerts';

/**
 * Automations: when something happens to a contact, and the contact matches
 * some conditions, do things — tag them, set a field, send a message, start a
 * bot, put them on a drip, assign the chat, tell someone, call a webhook, wait
 * and carry on.
 *
 *  - Triggers are the contact events (whatsapp-contact-events.ts: a message,
 *    a form submitted, a link opened, a tag added, a field set, a score
 *    reached…) and three that are about time: `no_reply` (we wrote and they
 *    have not answered for a while), `quiet` (they have not written for days)
 *    and `field_date` (a date field is N days away, say a renewal).
 *  - Conditions are a segment's rules, checked against the contact when the
 *    trigger fires, so "if they are tagged vip and their score is at least 50"
 *    reads exactly as it does when picking a campaign's audience.
 *  - Each contact going through an automation is a run, kept with what each
 *    step did. A `wait` step parks the run; the minute tick carries it on.
 */

/** Triggers about time rather than an event */
export const TIME_TRIGGERS = ['no_reply', 'quiet', 'field_date'] as const;
export type TimeTrigger = (typeof TIME_TRIGGERS)[number];

export const AUTOMATION_TRIGGERS: readonly string[] = [...WA_CONTACT_EVENTS, ...TIME_TRIGGERS];

export const AUTOMATION_ACTIONS = [
  'send_message',
  'add_tag',
  'remove_tag',
  'set_field',
  'set_stage',
  'add_score',
  'add_label',
  'remove_label',
  'assign',
  'start_bot',
  'enroll_sequence',
  'notify',
  'webhook',
  'resolve',
  'wait',
] as const;
export type AutomationActionType = (typeof AUTOMATION_ACTIONS)[number];

/** One step of an automation, as stored */
export interface AutomationAction {
  type: AutomationActionType;
  /** send_message: any message (text, media, buttons, a template…) */
  content?: unknown;
  /** add_tag, remove_tag */
  tag?: string;
  /** set_field: the attribute key, and its value ({{tokens}} allowed) */
  key?: string;
  value?: string;
  /** set_stage */
  stage?: string;
  /** add_score (negative takes away) */
  points?: number;
  /** add_label, remove_label */
  label?: string;
  /** assign: an agent's key, or "auto" for routing */
  to?: string;
  /** start_bot */
  flowId?: string;
  /** enroll_sequence: a drip (SEQUENCE) campaign */
  campaignId?: string;
  /** notify: whom (assignee, managers, everyone, skill:<label> for a team, or an agent's key) and what */
  notify?: string;
  message?: string;
  /** webhook */
  url?: string;
  /** wait */
  minutes?: number;
}

export const MAX_ACTIONS = 20;
const AUTOMATIONS_MAX = 100;
/** How many contacts a time trigger takes in one tick, per automation */
const TIME_BATCH = 100;
/** A run still "running" after this was interrupted (a restart mid-step) */
const STALE_RUN_MS = 15 * 60_000;
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/* ── Definitions ────────────────────────────────────────────────────────── */

const CACHE_MS = 30_000;
let cache: { at: number; list: WaAutomation[] } | null = null;

async function activeAutomations(): Promise<WaAutomation[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.list;
  const list = await prisma.waAutomation.findMany({ where: { isActive: true } });
  cache = { at: Date.now(), list };
  return list;
}

/** For tests and after writes */
export function forgetAutomations(): void {
  cache = null;
}

export interface AutomationInput {
  name: string;
  description?: string | null;
  isActive?: boolean;
  trigger: string;
  triggerConfig?: Record<string, unknown> | null;
  conditions?: { op?: 'and' | 'or'; rules?: unknown[] } | null;
  actions: AutomationAction[];
  oncePerContact?: boolean;
  cooldownMinutes?: number | null;
}

function checkActions(actions: AutomationAction[]): void {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new AppError('An automation needs at least one step', 400, 'WA_AUTOMATION_ACTIONS');
  }
  if (actions.length > MAX_ACTIONS) {
    throw new AppError(`At most ${MAX_ACTIONS} steps`, 400, 'WA_AUTOMATION_ACTIONS');
  }
  for (const [i, a] of actions.entries()) {
    const at = `Step ${i + 1}`;
    if (!AUTOMATION_ACTIONS.includes(a.type)) {
      throw new AppError(`${at}: unknown step`, 400, 'WA_AUTOMATION_ACTION');
    }
    const need = (ok: unknown, what: string) => {
      if (!ok) throw new AppError(`${at}: ${what}`, 400, 'WA_AUTOMATION_ACTION');
    };
    if (a.type === 'send_message') need(a.content, 'which message to send');
    if (a.type === 'add_tag' || a.type === 'remove_tag') need(a.tag?.trim(), 'which tag');
    if (a.type === 'set_field') need(a.key?.trim(), 'which field');
    if (a.type === 'add_score') {
      need(Number.isInteger(a.points) && a.points !== 0, 'how many points');
    }
    if (a.type === 'add_label' || a.type === 'remove_label') need(a.label?.trim(), 'which label');
    if (a.type === 'assign') need(a.to?.trim(), 'to whom');
    if (a.type === 'start_bot') need(a.flowId, 'which bot');
    if (a.type === 'enroll_sequence') need(a.campaignId, 'which drip');
    if (a.type === 'notify') need(a.notify && a.message?.trim(), 'whom to tell, and what');
    if (a.type === 'wait') {
      need(
        Number.isInteger(a.minutes) && (a.minutes ?? 0) >= 1 && (a.minutes ?? 0) <= 60 * 24 * 90,
        'how long to wait (1 minute to 90 days)'
      );
    }
    if (a.type === 'webhook') {
      const check = checkOutboundUrl(a.url ?? '');
      if (!check.ok) throw new AppError(`${at}: ${check.reason}`, 400, 'WA_AUTOMATION_ACTION');
    }
  }
}

function checkTrigger(trigger: string, config: Record<string, unknown> | null | undefined): void {
  if (!AUTOMATION_TRIGGERS.includes(trigger)) {
    throw new AppError('Unknown trigger', 400, 'WA_AUTOMATION_TRIGGER');
  }
  const n = (k: string) => Number((config ?? {})[k]);
  if (trigger === 'no_reply' && !(n('minutes') >= 5 && n('minutes') <= 60 * 24 * 30)) {
    throw new AppError(
      'How long without a reply: 5 minutes to 30 days',
      400,
      'WA_AUTOMATION_TRIGGER'
    );
  }
  if (trigger === 'quiet' && !(n('days') >= 1 && n('days') <= 365)) {
    throw new AppError('How many quiet days: 1 to 365', 400, 'WA_AUTOMATION_TRIGGER');
  }
  if (trigger === 'field_date') {
    if (typeof config?.key !== 'string' || !config.key) {
      throw new AppError('Which date field', 400, 'WA_AUTOMATION_TRIGGER');
    }
    if (!(Math.abs(n('days')) <= 365)) {
      throw new AppError('Days before or after: up to 365', 400, 'WA_AUTOMATION_TRIGGER');
    }
  }
}

export function listAutomations(): Promise<WaAutomation[]> {
  return prisma.waAutomation.findMany({ orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }] });
}

export async function getAutomation(id: string): Promise<WaAutomation> {
  const a = await prisma.waAutomation.findUnique({ where: { id } });
  if (!a) throw new AppError('Automation not found', 404, 'WA_AUTOMATION_NOT_FOUND');
  return a;
}

const json = (v: unknown) =>
  v === null || v === undefined ? Prisma.JsonNull : (v as Prisma.InputJsonValue);

export async function createAutomation(
  input: AutomationInput,
  createdBy: string | null
): Promise<WaAutomation> {
  if ((await prisma.waAutomation.count()) >= AUTOMATIONS_MAX) {
    throw new AppError(`At most ${AUTOMATIONS_MAX} automations`, 400, 'WA_AUTOMATIONS_LIMIT');
  }
  checkTrigger(input.trigger, input.triggerConfig);
  checkActions(input.actions);
  const a = await prisma.waAutomation.create({
    data: {
      name: input.name.trim().slice(0, 120),
      description: input.description?.trim() || null,
      isActive: input.isActive ?? true,
      trigger: input.trigger,
      triggerConfig: json(input.triggerConfig ?? null),
      conditions: json(input.conditions?.rules?.length ? input.conditions : null),
      actions: input.actions as unknown as Prisma.InputJsonValue,
      oncePerContact: input.oncePerContact ?? false,
      cooldownMinutes: input.cooldownMinutes ?? null,
      createdBy,
    },
  });
  forgetAutomations();
  return a;
}

export async function updateAutomation(
  id: string,
  input: Partial<AutomationInput>
): Promise<WaAutomation> {
  const existing = await getAutomation(id);
  const trigger = input.trigger ?? existing.trigger;
  const config =
    input.triggerConfig !== undefined
      ? input.triggerConfig
      : (existing.triggerConfig as Record<string, unknown> | null);
  if (input.trigger !== undefined || input.triggerConfig !== undefined) {
    checkTrigger(trigger, config);
  }
  if (input.actions !== undefined) checkActions(input.actions);
  const data: Prisma.WaAutomationUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim().slice(0, 120);
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.trigger !== undefined) data.trigger = input.trigger;
  if (input.triggerConfig !== undefined) data.triggerConfig = json(input.triggerConfig);
  if (input.conditions !== undefined) {
    data.conditions = json(input.conditions?.rules?.length ? input.conditions : null);
  }
  if (input.actions !== undefined) data.actions = input.actions as unknown as Prisma.InputJsonValue;
  if (input.oncePerContact !== undefined) data.oncePerContact = input.oncePerContact;
  if (input.cooldownMinutes !== undefined) data.cooldownMinutes = input.cooldownMinutes;
  const a = await prisma.waAutomation.update({ where: { id }, data });
  forgetAutomations();
  return a;
}

/** Runs waiting in it stop (cancelled); finished runs stay for the record */
export async function deleteAutomation(id: string): Promise<{ id: string }> {
  await getAutomation(id);
  await prisma.waAutomation.delete({ where: { id } });
  forgetAutomations();
  return { id };
}

/** The latest runs of one automation, newest first */
export async function listRuns(
  automationId: string,
  opts: { status?: string; limit?: number } = {}
): Promise<
  Array<
    WaAutomationRun & {
      contact: {
        id: string;
        name: string | null;
        profileName: string | null;
        phone: string | null;
      };
    }
  >
> {
  return prisma.waAutomationRun.findMany({
    where: { automationId, ...(opts.status ? { status: opts.status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: Math.min(200, Math.max(1, opts.limit ?? 50)),
    include: { contact: { select: { id: true, name: true, profileName: true, phone: true } } },
  });
}

/** Stop a waiting or running run */
export async function cancelRun(runId: string): Promise<{ id: string }> {
  const res = await prisma.waAutomationRun.updateMany({
    where: { id: runId, status: { in: ['waiting', 'running'] } },
    data: { status: 'cancelled', resumeAt: null },
  });
  if (res.count === 0) {
    throw new AppError('That run has already finished', 409, 'WA_AUTOMATION_RUN_FINISHED');
  }
  return { id: runId };
}

/* ── Matching ───────────────────────────────────────────────────────────── */

/** Whether an event fires an automation's trigger */
export function triggerMatches(
  automation: Pick<WaAutomation, 'trigger' | 'triggerConfig'>,
  name: WaContactEventName,
  facts: WaContactEventFacts
): boolean {
  if (automation.trigger !== name) return false;
  const config = (automation.triggerConfig ?? {}) as Record<string, unknown>;
  // A score reaching a mark: from below it to at or above it
  if (name === 'score_changed' && typeof config.reaches === 'number') {
    const from = typeof facts.from === 'number' ? facts.from : 0;
    const now = typeof facts.score === 'number' ? facts.score : 0;
    if (!(from < config.reaches && now >= config.reaches)) return false;
  }
  // Everything else is matched as a scoring rule's match is
  const { reaches: _reaches, ...match } = config;
  return scoreRuleMatches(
    { event: automation.trigger, match: match as Prisma.JsonValue },
    name,
    facts
  );
}

/** Whether the contact matches an automation's conditions now */
async function conditionsHold(contactId: string, conditions: Prisma.JsonValue): Promise<boolean> {
  if (!conditions || typeof conditions !== 'object' || Array.isArray(conditions)) return true;
  const c = conditions as { op?: 'and' | 'or'; rules?: unknown[] };
  if (!c.rules?.length) return true;
  const { segmentContactWhere } = await import('./whatsapp-contact.service');
  const where = segmentContactWhere({ op: c.op ?? 'and', rules: c.rules } as never);
  const n = await prisma.waContact.count({ where: { AND: [{ id: contactId }, where] } });
  return n > 0;
}

/** Whether the automation's limits let this contact through again */
async function limitsAllow(a: WaAutomation, contactId: string): Promise<boolean> {
  if (a.oncePerContact) {
    return !(await prisma.waAutomationRun.findFirst({
      where: { automationId: a.id, contactId },
      select: { id: true },
    }));
  }
  if (a.cooldownMinutes && a.cooldownMinutes > 0) {
    return !(await prisma.waAutomationRun.findFirst({
      where: {
        automationId: a.id,
        contactId,
        createdAt: { gte: new Date(Date.now() - a.cooldownMinutes * MINUTE_MS) },
      },
      select: { id: true },
    }));
  }
  return true;
}

/* ── Running ────────────────────────────────────────────────────────────── */

/** The automations listener (whatsapp-contact-events.ts) */
export async function onContactEvent(
  name: WaContactEventName,
  contactId: string,
  facts: WaContactEventFacts
): Promise<void> {
  const list = (await activeAutomations()).filter((a) => triggerMatches(a, name, facts));
  for (const a of list) await startRun(a, contactId, facts);
}

/** Whether any active automation listens for this event */
export async function automatesEvent(name: WaContactEventName): Promise<boolean> {
  return (await activeAutomations()).some((a) => a.trigger === name);
}

/** Put a contact through an automation, if its limits and conditions let them. */
export async function startRun(
  a: WaAutomation,
  contactId: string,
  facts: WaContactEventFacts
): Promise<WaAutomationRun | null> {
  if (!(await limitsAllow(a, contactId))) return null;
  if (!(await conditionsHold(contactId, a.conditions))) return null;
  const run = await prisma.waAutomationRun.create({
    data: {
      automationId: a.id,
      contactId,
      conversationId: facts.conversationId ?? null,
      status: 'running',
      facts: json(facts),
    },
  });
  await prisma.waAutomation
    .update({ where: { id: a.id }, data: { runCount: { increment: 1 }, lastRunAt: new Date() } })
    .catch(() => undefined);
  await advanceRun(run.id);
  return run;
}

interface RunContext {
  run: WaAutomationRun;
  automation: WaAutomation;
  facts: WaContactEventFacts;
  /** One deeper than the event that started the run */
  depth: number;
}

type LogEntry = { step: number; type: string; ok: boolean; note?: string; at: string };

/** Carry a run on from its current step, until it ends, waits or fails. */
export async function advanceRun(runId: string): Promise<void> {
  const run = await prisma.waAutomationRun.findUnique({
    where: { id: runId },
    include: { automation: true },
  });
  if (!run || run.status !== 'running') return;
  const { automation, ...plain } = run;
  const actions = (Array.isArray(automation.actions)
    ? automation.actions
    : []) as unknown as AutomationAction[];
  const facts = (run.facts ?? {}) as WaContactEventFacts;
  const ctx: RunContext = {
    run: plain as WaAutomationRun,
    automation,
    facts,
    depth: (facts.depth ?? 0) + 1,
  };
  const log: LogEntry[] = Array.isArray(run.log) ? (run.log as unknown as LogEntry[]) : [];
  let step = run.step;
  while (step < actions.length) {
    const action = actions[step];
    if (action.type === 'wait') {
      const minutes = Math.max(1, Math.trunc(action.minutes ?? 1));
      log.push({
        step,
        type: 'wait',
        ok: true,
        note: `${minutes} min`,
        at: new Date().toISOString(),
      });
      await prisma.waAutomationRun.update({
        where: { id: runId },
        data: {
          status: 'waiting',
          step: step + 1,
          resumeAt: new Date(Date.now() + minutes * MINUTE_MS),
          log: log as unknown as Prisma.InputJsonValue,
        },
      });
      return;
    }
    try {
      const note = await runAction(action, ctx);
      log.push({
        step,
        type: action.type,
        ok: true,
        ...(note ? { note } : {}),
        at: new Date().toISOString(),
      });
    } catch (e) {
      const message = (e as Error).message?.slice(0, 300) || 'failed';
      log.push({ step, type: action.type, ok: false, note: message, at: new Date().toISOString() });
      await prisma.waAutomationRun.update({
        where: { id: runId },
        data: {
          status: 'failed',
          step,
          error: `Step ${step + 1} (${action.type}): ${message}`,
          log: log as unknown as Prisma.InputJsonValue,
        },
      });
      return;
    }
    step++;
  }
  await prisma.waAutomationRun.update({
    where: { id: runId },
    data: { status: 'done', step, resumeAt: null, log: log as unknown as Prisma.InputJsonValue },
  });
}

/** The contact, as the steps read it */
async function contactOf(contactId: string) {
  const c = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: {
      id: true,
      name: true,
      profileName: true,
      phone: true,
      tags: true,
      attributes: true,
      score: true,
      optInStatus: true,
      isBlocked: true,
    },
  });
  if (!c) throw new Error('The contact no longer exists');
  return c;
}

/** `{{name}}`, `{{phone}}`, `{{attr.key}}`, `{{answers.key}}`, `{{text}}`, `{{tag}}`, `{{score}}`, with `|fallback` */
export function fillTokens(
  text: string,
  contact: {
    name: string | null;
    profileName: string | null;
    phone: string | null;
    attributes: Prisma.JsonValue;
    score: number;
  },
  facts: WaContactEventFacts
): string {
  const attrs = (
    contact.attributes && typeof contact.attributes === 'object' ? contact.attributes : {}
  ) as Record<string, unknown>;
  const answers = (facts.answers ?? {}) as Record<string, unknown>;
  return text.replace(
    /\{\{\s*([a-zA-Z0-9_.]+)\s*(?:\|([^}]*))?\}\}/g,
    (_m, key: string, fb?: string) => {
      const k = key.toLowerCase();
      let v: unknown;
      if (k === 'name') v = contact.name || contact.profileName;
      else if (k === 'phone') v = contact.phone;
      else if (k === 'score') v = contact.score;
      else if (k === 'text') v = facts.text;
      else if (k === 'tag') v = facts.tag;
      else if (k.startsWith('attr.')) v = attrs[key.slice(5)];
      else if (k.startsWith('answers.')) v = answers[key.slice(8)];
      const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : String(v);
      return s.trim() ? s : (fb ?? '').trim();
    }
  );
}

/** The conversation a step acts in: the event's, else the contact's latest, else a new one */
async function conversationFor(ctx: RunContext, create: boolean): Promise<string | null> {
  if (ctx.run.conversationId) {
    const c = await prisma.waConversation.findUnique({
      where: { id: ctx.run.conversationId },
      select: { id: true, contactId: true },
    });
    if (c && c.contactId === ctx.run.contactId) return c.id;
  }
  const latest = await prisma.waConversation.findFirst({
    where: { contactId: ctx.run.contactId },
    orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    select: { id: true },
  });
  if (latest) return latest.id;
  if (!create) return null;
  const { getDefaultChannel } = await import('./whatsapp-channel.service');
  const channel = await getDefaultChannel();
  if (!channel) return null;
  const { getOrCreateConversation } = await import('./whatsapp-conversation.service');
  return (await getOrCreateConversation(channel.id, ctx.run.contactId)).id;
}

const needConversation = (id: string | null): string => {
  if (!id) throw new Error('This contact has no conversation');
  return id;
};

/** Run one step. Returns a short note for the run's log; throws to fail the run. */
async function runAction(action: AutomationAction, ctx: RunContext): Promise<string | void> {
  const contactId = ctx.run.contactId;
  switch (action.type) {
    case 'send_message': {
      const contact = await contactOf(contactId);
      if (contact.isBlocked) throw new Error('The contact is blocked');
      const conversationId = needConversation(await conversationFor(ctx, true));
      const { sendReplyContent } = await import('./whatsapp-reply-content.service');
      const { readReplyContent } = await import('../utils/wa-reply-content');
      const content = readReplyContent(action.content as Prisma.JsonValue);
      if (!content) throw new Error('The message is empty');
      const sent = await sendReplyContent(conversationId, content, {
        transform: (t) => fillTokens(t, contact, ctx.facts),
      });
      const status = (sent as { status?: string } | null)?.status;
      if (status === 'FAILED') {
        const code = (sent as { errorCode?: string | null }).errorCode;
        throw new Error(`WhatsApp refused it${code ? ` (${code})` : ''}`);
      }
      return 'sent';
    }
    case 'add_tag':
    case 'remove_tag': {
      const tag = (action.tag ?? '').trim();
      const contact = await contactOf(contactId);
      const next =
        action.type === 'add_tag'
          ? contact.tags.includes(tag)
            ? contact.tags
            : [...contact.tags, tag]
          : contact.tags.filter((t) => t !== tag);
      if (next === contact.tags || next.length === contact.tags.length) {
        if (action.type === 'add_tag' && contact.tags.includes(tag)) return 'already tagged';
        if (action.type === 'remove_tag' && !contact.tags.includes(tag)) return 'not tagged';
      }
      await prisma.waContact.update({ where: { id: contactId }, data: { tags: { set: next } } });
      announceTagChanges(contactId, contact.tags, next, ctx.depth);
      return tag;
    }
    case 'set_field':
    case 'set_stage': {
      const contact = await contactOf(contactId);
      const key = action.type === 'set_stage' ? 'lifecycle' : (action.key ?? '').trim();
      const raw =
        action.type === 'set_stage'
          ? (action.stage ?? '')
          : fillTokens(action.value ?? '', contact, ctx.facts);
      const { patch } = await normaliseAttributes(
        { [key]: raw.trim() ? raw : null },
        { strict: false }
      );
      const attrs = (
        contact.attributes && typeof contact.attributes === 'object'
          ? { ...(contact.attributes as Record<string, unknown>) }
          : {}
      ) as Record<string, unknown>;
      const before = { ...attrs };
      if (patch[key] === null || patch[key] === undefined) delete attrs[key];
      else attrs[key] = patch[key];
      await prisma.waContact.update({
        where: { id: contactId },
        data: {
          attributes: Object.keys(attrs).length
            ? (attrs as Prisma.InputJsonValue)
            : Prisma.JsonNull,
        },
      });
      announceAttributeChanges(contactId, before, { [key]: patch[key] ?? null }, ctx.depth);
      return `${key} = ${patch[key] ?? '(cleared)'}`;
    }
    case 'add_score': {
      const { adjustScore } = await import('./whatsapp-scoring.service');
      const { score } = await adjustScore(
        contactId,
        Math.trunc(action.points ?? 0),
        `Automation: ${ctx.automation.name}`,
        null
      );
      return `score ${score}`;
    }
    case 'add_label':
    case 'remove_label': {
      const conversationId = needConversation(await conversationFor(ctx, false));
      const conv = await prisma.waConversation.findUnique({
        where: { id: conversationId },
        select: { labels: true },
      });
      const label = (action.label ?? '').trim().toLowerCase();
      const labels = conv?.labels ?? [];
      const { setLabels } = await import('./whatsapp-conversation.service');
      if (action.type === 'remove_label') {
        if (!labels.includes(label)) return 'not labelled';
        await setLabels(
          conversationId,
          labels.filter((l) => l !== label)
        );
        return `removed ${label}`;
      }
      if (labels.includes(label)) return 'already labelled';
      await setLabels(conversationId, [...labels, label]);
      return label;
    }
    case 'assign': {
      const conversationId = needConversation(await conversationFor(ctx, false));
      if (action.to === 'auto') {
        const { routeConversation } = await import('./whatsapp-routing.service');
        const who = await routeConversation(conversationId, 'queue');
        return who ? `routed to ${who.name}` : 'nobody free';
      }
      const { assign } = await import('./whatsapp-conversation.service');
      await assign(conversationId, action.to ?? null);
      return `assigned`;
    }
    case 'start_bot': {
      const conversationId = needConversation(await conversationFor(ctx, false));
      const { startBotFlowOnConversation } = await import('./whatsapp-autoreply.service');
      const started = await startBotFlowOnConversation(conversationId, action.flowId ?? '');
      return started.name;
    }
    case 'enroll_sequence': {
      const { enrollInSequence } = await import('./whatsapp-sequence.service');
      const result = await enrollInSequence(action.campaignId ?? '', contactId);
      return result;
    }
    case 'notify': {
      const contact = await contactOf(contactId);
      const conversationId = await conversationFor(ctx, false);
      const keys = await notifyTargets(action.notify ?? 'managers', conversationId);
      if (keys.length === 0) return 'nobody to tell';
      notifyAutomationStaff(keys, {
        conversationId,
        contactId,
        title: ctx.automation.name,
        message: fillTokens(action.message ?? '', contact, ctx.facts).slice(0, 500),
      });
      return `told ${keys.length}`;
    }
    case 'webhook': {
      const contact = await contactOf(contactId);
      const result = await outboundRequest({
        url: action.url ?? '',
        method: 'POST',
        body: {
          automation: { id: ctx.automation.id, name: ctx.automation.name },
          trigger: ctx.automation.trigger,
          contact: {
            id: contact.id,
            name: contact.name || contact.profileName,
            phone: contact.phone,
            tags: contact.tags,
            attributes: contact.attributes,
            score: contact.score,
          },
          facts: ctx.facts,
          at: new Date().toISOString(),
        },
      });
      if (!result.ok) throw new Error(result.error ?? 'The webhook failed');
      return `HTTP ${result.status}`;
    }
    case 'resolve': {
      const conversationId = needConversation(await conversationFor(ctx, false));
      const { setStatus } = await import('./whatsapp-conversation.service');
      await setStatus(conversationId, 'RESOLVED');
      return 'resolved';
    }
    default:
      throw new Error('Unknown step');
  }
}

/**
 * Whom a notify step tells: the assignee, the managers, every agent, a team (the
 * agents with a skill: skill:<label>), or one agent
 */
export async function notifyTargets(who: string, conversationId: string | null): Promise<string[]> {
  if (who === 'assignee') {
    if (!conversationId) return [];
    const c = await prisma.waConversation.findUnique({
      where: { id: conversationId },
      select: { assignedTo: true },
    });
    return c?.assignedTo ? [c.assignedTo] : [];
  }
  if (who === 'managers') {
    const managers = await prisma.waAgent.findMany({
      where: { isManager: true, isActive: true },
      select: { key: true },
    });
    return managers.map((m) => m.key);
  }
  if (who === 'everyone' || who.startsWith('skill:')) {
    const skill = who.startsWith('skill:') ? who.slice(6).trim().toLowerCase() : null;
    const agents = await prisma.waAgent.findMany({
      where: { isActive: true },
      select: { key: true, skills: true },
    });
    return agents
      .filter((a) => !skill || a.skills.some((s) => s.toLowerCase() === skill))
      .map((a) => a.key);
  }
  return [who];
}

/* ── The minute tick: waits that are over, and time triggers ─────────── */

/** Carry on runs whose wait is over */
async function resumeWaiting(): Promise<number> {
  const due = await prisma.waAutomationRun.findMany({
    where: { status: 'waiting', resumeAt: { lte: new Date() } },
    orderBy: { resumeAt: 'asc' },
    take: 100,
    select: { id: true },
  });
  let n = 0;
  for (const { id } of due) {
    // Claimed atomically: two servers never both carry one run on
    const claimed = await prisma.waAutomationRun.updateMany({
      where: { id, status: 'waiting' },
      data: { status: 'running', resumeAt: null },
    });
    if (claimed.count === 0) continue;
    await advanceRun(id).catch((e) =>
      logger.warn(`WhatsApp automation run ${id} failed to carry on: ${(e as Error).message}`)
    );
    n++;
  }
  return n;
}

/** A run left "running" by a restart mid-step is marked, not re-run (it may have half-sent) */
async function markInterrupted(): Promise<number> {
  const res = await prisma.waAutomationRun.updateMany({
    where: { status: 'running', updatedAt: { lt: new Date(Date.now() - STALE_RUN_MS) } },
    data: { status: 'failed', error: 'Interrupted (the server restarted during a step)' },
  });
  return res.count;
}

/** "Today" in the business's time zone, as YYYY-MM-DD, plus N days */
function dayInZone(timeZone: string, plusDays: number): string {
  const d = new Date(Date.now() + plusDays * DAY_MS);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** The hour now in the business's time zone */
function hourInZone(timeZone: string): number {
  try {
    return Number(
      new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(
        new Date()
      )
    );
  } catch {
    return new Date().getUTCHours();
  }
}

/** The contacts a time trigger has caught now, not already through it for this occasion */
async function timeCandidates(a: WaAutomation, timeZone: string): Promise<string[]> {
  const config = (a.triggerConfig ?? {}) as Record<string, unknown>;
  const now = Date.now();
  if (a.trigger === 'no_reply') {
    const minutes = Number(config.minutes) || 60;
    const due = new Date(now - minutes * MINUTE_MS);
    // A missed tick is caught up for three days, never further back
    const since = new Date(due.getTime() - 3 * DAY_MS);
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT c.id FROM "WaContact" c
      WHERE c."lastOutboundAt" <= ${due} AND c."lastOutboundAt" >= ${since}
        AND (c."lastInboundAt" IS NULL OR c."lastInboundAt" < c."lastOutboundAt")
        AND c."isBlocked" = false AND c."mergedIntoId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "WaAutomationRun" r
          WHERE r."automationId" = ${a.id} AND r."contactId" = c.id
            AND r."createdAt" > COALESCE(c."lastInboundAt", 'epoch'::timestamp))
      ORDER BY c."lastOutboundAt" ASC
      LIMIT ${TIME_BATCH}`;
    return rows.map((r) => r.id);
  }
  if (a.trigger === 'quiet') {
    const days = Number(config.days) || 30;
    const due = new Date(now - days * DAY_MS);
    const since = new Date(due.getTime() - 3 * DAY_MS);
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT c.id FROM "WaContact" c
      WHERE c."lastInboundAt" <= ${due} AND c."lastInboundAt" >= ${since}
        AND c."isBlocked" = false AND c."mergedIntoId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "WaAutomationRun" r
          WHERE r."automationId" = ${a.id} AND r."contactId" = c.id
            AND r."createdAt" > c."lastInboundAt")
      ORDER BY c."lastInboundAt" ASC
      LIMIT ${TIME_BATCH}`;
    return rows.map((r) => r.id);
  }
  if (a.trigger === 'field_date') {
    const key = String(config.key ?? '');
    const hour = Number.isInteger(config.hour) ? Number(config.hour) : 9;
    if (!key || hourInZone(timeZone) < hour) return [];
    // A date `days` from today: 7 = a week before it, -1 = the day after
    const target = dayInZone(timeZone, Number(config.days) || 0);
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT c.id FROM "WaContact" c
      WHERE c.attributes IS NOT NULL AND jsonb_typeof(c.attributes) = 'object'
        AND c.attributes->>${key} = ${target}
        AND c."isBlocked" = false AND c."mergedIntoId" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "WaAutomationRun" r
          WHERE r."automationId" = ${a.id} AND r."contactId" = c.id
            AND r."createdAt" > ${new Date(now - 20 * 60 * MINUTE_MS)})
      LIMIT ${TIME_BATCH}`;
    return rows.map((r) => r.id);
  }
  return [];
}

/** Fire the time triggers */
async function runTimeTriggers(): Promise<number> {
  const timed = (await activeAutomations()).filter((a) =>
    (TIME_TRIGGERS as readonly string[]).includes(a.trigger)
  );
  if (timed.length === 0) return 0;
  const settings = await getWaSettings();
  // The business-hours time zone, which is where "today" and "9 o'clock" are
  const timeZone = (settings.businessHours as { tz?: string } | null)?.tz || 'Asia/Kolkata';
  let n = 0;
  for (const a of timed) {
    const ids = await timeCandidates(a, timeZone).catch((e) => {
      logger.warn(
        `WhatsApp automation ${a.id} (${a.trigger}) scan failed: ${(e as Error).message}`
      );
      return [] as string[];
    });
    for (const contactId of ids) {
      const run = await startRun(a, contactId, { depth: 0 }).catch((e) => {
        logger.warn(`WhatsApp automation ${a.id} failed for ${contactId}: ${(e as Error).message}`);
        return null;
      });
      if (!run) {
        // Conditions (or limits) did not let them through: recorded as skipped,
        // so the same occasion is not looked at again every minute
        await prisma.waAutomationRun
          .create({
            data: { automationId: a.id, contactId, status: 'skipped', facts: json({ depth: 0 }) },
          })
          .catch(() => undefined);
      }
      n++;
    }
  }
  return n;
}

/** The minute tick (wa-automation-tick) */
export async function automationTick(): Promise<void> {
  await markInterrupted().catch(() => 0);
  // Bot flows whose wait step is over carry on too
  const { resumeWaitingBotFlows } = await import('./whatsapp-autoreply.service');
  await resumeWaitingBotFlows().catch((e) =>
    logger.warn(`WhatsApp bot flow waits: ${(e as Error).message}`)
  );
  const resumed = await resumeWaiting();
  const fired = await runTimeTriggers();
  if (resumed || fired) logger.debug(`WhatsApp automations: ${resumed} resumed, ${fired} timed`);
}

/** Daily: runs older than 90 days go (an automation's counters stay) */
export async function pruneAutomationRuns(): Promise<number> {
  const res = await prisma.waAutomationRun.deleteMany({
    where: {
      createdAt: { lt: new Date(Date.now() - 90 * DAY_MS) },
      status: { notIn: ['waiting', 'running'] },
    },
  });
  return res.count;
}

/** The events depth a chain may reach (re-exported for the controller's help text) */
export const AUTOMATION_MAX_DEPTH = MAX_EVENT_DEPTH;
