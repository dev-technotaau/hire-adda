import type { Prisma, WaAgent, WaAgentStatus, WaAssignmentRule } from '@prisma/client';
import { prisma } from '../config/prisma';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { emitWa } from '../utils/whatsapp-realtime';
import { withinBusinessHours } from '../utils/whatsapp-business-hours';
import { detectLanguage, languageAttribute } from '../utils/wa-language';
import { listAssignableAgents, notifyAssigned } from './whatsapp-conversation.service';
import { getWaSettings } from './whatsapp-settings.service';
import { readFlowState } from './whatsapp-botflow.service';
import { sendRoutingAlert } from './whatsapp-routing-alerts';

/**
 * Who answers which WhatsApp chat, and how fast.
 *
 *  - Agents: everyone a chat can be assigned to (Hire Adda's admins, or the
 *    module's operator labels), each online, away or offline, with a cap on
 *    open chats, the languages and labels they handle, and whether they manage.
 *  - Routing: a chat nobody is handling goes to an agent, by the first rule that
 *    matches it (labels, language, number) or else to everyone in turn; online
 *    agents only, and never past someone's cap.
 *  - SLAs: targets for the first reply and each later one; the assignee is warned
 *    at a share of the target, and the managers told at a breach (the chat can
 *    go back to routing then).
 *  - The wallboard's figures.
 */

export type RoutingStrategy = 'round_robin' | 'least_busy';
export const ROUTING_STRATEGIES: readonly RoutingStrategy[] = ['round_robin', 'least_busy'];

/* ── Agents ─────────────────────────────────────────────────────────────── */

const ROSTER_TTL_MS = 60_000;
let rosterCache: { at: number; agents: WaAgent[] } | null = null;

const personName = (p: {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
}): string => [p.firstName, p.lastName].filter(Boolean).join(' ').trim() || p.email || p.id;

/**
 * Everyone a chat can be assigned to, as agents (a row is made the first time
 * someone is seen, and follows their name). Someone who can no longer be
 * assigned is left out and set offline, so routing never picks them.
 */
export async function syncAgents(opts: { fresh?: boolean } = {}): Promise<WaAgent[]> {
  if (!opts.fresh && rosterCache && Date.now() - rosterCache.at < ROSTER_TTL_MS) {
    return rosterCache.agents;
  }
  const people = await listAssignableAgents();
  const existing = await prisma.waAgent.findMany();
  const byKey = new Map(existing.map((a) => [a.key, a]));
  for (const p of people) {
    const name = personName(p);
    const row = byKey.get(p.id);
    if (!row) {
      // Two pods making the same row: the unique key keeps one
      await prisma.waAgent.create({ data: { key: p.id, name } }).catch(() => undefined);
    } else if (row.name !== name) {
      await prisma.waAgent.update({ where: { id: row.id }, data: { name } });
    }
  }
  const keys = new Set(people.map((p) => p.id));
  const gone = existing.filter((a) => !keys.has(a.key) && a.status !== 'OFFLINE');
  if (gone.length > 0) {
    await prisma.waAgent.updateMany({
      where: { id: { in: gone.map((a) => a.id) } },
      data: { status: 'OFFLINE', statusAt: new Date() },
    });
  }
  const agents = await prisma.waAgent.findMany({
    where: { key: { in: [...keys] } },
    orderBy: { name: 'asc' },
  });
  rosterCache = { at: Date.now(), agents };
  return agents;
}

const forgetRoster = () => {
  rosterCache = null;
};

/** Open chats each agent holds now (open or pending, not archived). */
async function openCounts(keys: string[]): Promise<Map<string, number>> {
  if (keys.length === 0) return new Map();
  const rows = await prisma.waConversation.groupBy({
    by: ['assignedTo'],
    where: { assignedTo: { in: keys }, status: { in: ['OPEN', 'PENDING'] }, archivedAt: null },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.assignedTo as string, r._count._all]));
}

export interface AgentView extends WaAgent {
  openChats: number;
}

/** The roster with each agent's open chats: the routing settings and the wallboard. */
export async function listAgents(): Promise<AgentView[]> {
  const agents = await syncAgents({ fresh: true });
  const open = await openCounts(agents.map((a) => a.key));
  return agents.map((a) => ({ ...a, openChats: open.get(a.key) ?? 0 }));
}

/** An agent by what WaConversation.assignedTo holds for them (made if new). */
async function agentByKey(key: string): Promise<WaAgent> {
  const agents = await syncAgents();
  const found = agents.find((a) => a.key === key);
  if (found) return found;
  const fresh = (await syncAgents({ fresh: true })).find((a) => a.key === key);
  if (!fresh) {
    throw new AppError('You are not someone chats can be assigned to', 403, 'WA_NOT_AN_AGENT');
  }
  return fresh;
}

/** An agent saying whether they take chats now. */
export async function setMyStatus(key: string, status: WaAgentStatus): Promise<WaAgent> {
  const agent = await agentByKey(key);
  const saved = await prisma.waAgent.update({
    where: { id: agent.id },
    data: { status, statusAt: new Date() },
  });
  forgetRoster();
  emitWa('wa:agents', { agent: saved });
  // Someone coming online can take the chats that were waiting
  if (status === 'ONLINE') void routeWaiting().catch(() => undefined);
  return saved;
}

/** Offline, when the last console of an agent has closed (socket.ts). */
export async function markAgentOffline(key: string): Promise<void> {
  const res = await prisma.waAgent.updateMany({
    where: { key, status: { not: 'OFFLINE' } },
    data: { status: 'OFFLINE', statusAt: new Date() },
  });
  if (res.count > 0) {
    forgetRoster();
    emitWa('wa:agents', { key, status: 'OFFLINE' });
  }
}

export interface AgentPatch {
  status?: WaAgentStatus;
  maxOpenChats?: number;
  languages?: string[];
  skills?: string[];
  isManager?: boolean;
  isActive?: boolean;
}

const cleanList = (values: string[]): string[] => [
  ...new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean)),
];

/** A manager changing an agent: their cap, languages, labels, role in escalations, status. */
export async function updateAgent(id: string, patch: AgentPatch): Promise<WaAgent> {
  const existing = await prisma.waAgent.findUnique({ where: { id } });
  if (!existing) throw new AppError('Agent not found', 404, 'WA_AGENT_NOT_FOUND');
  const saved = await prisma.waAgent.update({
    where: { id },
    data: {
      ...(patch.status !== undefined ? { status: patch.status, statusAt: new Date() } : {}),
      ...(patch.maxOpenChats !== undefined ? { maxOpenChats: patch.maxOpenChats } : {}),
      ...(patch.languages !== undefined ? { languages: cleanList(patch.languages) } : {}),
      ...(patch.skills !== undefined ? { skills: cleanList(patch.skills) } : {}),
      ...(patch.isManager !== undefined ? { isManager: patch.isManager } : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    },
  });
  forgetRoster();
  emitWa('wa:agents', { agent: saved });
  return saved;
}

/* ── Rules ──────────────────────────────────────────────────────────────── */

export interface RuleInput {
  name: string;
  priority?: number;
  isActive?: boolean;
  matchLabels?: string[];
  matchLanguages?: string[];
  matchChannelIds?: string[];
  strategy?: RoutingStrategy;
  agentIds?: string[];
}

export function listRules(): Promise<WaAssignmentRule[]> {
  return prisma.waAssignmentRule.findMany({
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
  });
}

function ruleData(input: Partial<RuleInput>): Prisma.WaAssignmentRuleUpdateInput {
  return {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    ...(input.matchLabels !== undefined ? { matchLabels: cleanList(input.matchLabels) } : {}),
    ...(input.matchLanguages !== undefined
      ? { matchLanguages: cleanList(input.matchLanguages) }
      : {}),
    ...(input.matchChannelIds !== undefined
      ? { matchChannelIds: [...new Set(input.matchChannelIds)] }
      : {}),
    ...(input.strategy !== undefined ? { strategy: input.strategy } : {}),
    ...(input.agentIds !== undefined ? { agentIds: [...new Set(input.agentIds)] } : {}),
  };
}

export function createRule(input: RuleInput): Promise<WaAssignmentRule> {
  return prisma.waAssignmentRule.create({
    data: ruleData(input) as Prisma.WaAssignmentRuleCreateInput,
  });
}

export async function updateRule(id: string, input: Partial<RuleInput>): Promise<WaAssignmentRule> {
  const existing = await prisma.waAssignmentRule.findUnique({ where: { id } });
  if (!existing) throw new AppError('Rule not found', 404, 'WA_ASSIGNMENT_RULE_NOT_FOUND');
  return prisma.waAssignmentRule.update({ where: { id }, data: ruleData(input) });
}

export async function deleteRule(id: string): Promise<{ id: string }> {
  const existing = await prisma.waAssignmentRule.findUnique({ where: { id } });
  if (!existing) throw new AppError('Rule not found', 404, 'WA_ASSIGNMENT_RULE_NOT_FOUND');
  await prisma.waAssignmentRule.delete({ where: { id } });
  return { id };
}

/* ── Routing (pure parts) ───────────────────────────────────────────────── */

export interface ChatFacts {
  labels: string[];
  language: string | null;
  channelId: string;
}

/** Whether a rule takes a chat: every list it sets must match; an empty list matches anything. */
export function ruleMatches(
  rule: Pick<WaAssignmentRule, 'matchLabels' | 'matchLanguages' | 'matchChannelIds'>,
  chat: ChatFacts
): boolean {
  const labels = new Set(chat.labels.map((l) => l.trim().toLowerCase()));
  const labelsOk = rule.matchLabels.length === 0 || rule.matchLabels.some((l) => labels.has(l));
  const languageOk =
    rule.matchLanguages.length === 0 ||
    (!!chat.language && rule.matchLanguages.includes(chat.language));
  const channelOk =
    rule.matchChannelIds.length === 0 || rule.matchChannelIds.includes(chat.channelId);
  return labelsOk && languageOk && channelOk;
}

export interface Candidate {
  id: string;
  key: string;
  name: string;
  status: WaAgentStatus;
  isActive: boolean;
  maxOpenChats: number;
  lastAssignedAt: Date | null;
  languages: string[];
  openChats: number;
}

/**
 * The agent a chat goes to, or null when nobody can take it now: active, online
 * (when only online agents take chats), under their cap, not excluded; those who
 * speak the chat's language first. Round-robin: whoever was given a chat
 * longest ago; least busy: whoever holds the fewest open chats.
 */
export function pickAgent(
  candidates: Candidate[],
  strategy: RoutingStrategy,
  opts: { onlineOnly: boolean; language: string | null; exclude?: string[] }
): Candidate | null {
  const exclude = new Set(opts.exclude ?? []);
  let pool = candidates.filter(
    (c) =>
      c.isActive &&
      !exclude.has(c.key) &&
      (!opts.onlineOnly || c.status === 'ONLINE') &&
      (c.maxOpenChats <= 0 || c.openChats < c.maxOpenChats)
  );
  if (opts.language) {
    const speakers = pool.filter((c) => c.languages.includes(opts.language as string));
    if (speakers.length > 0) pool = speakers;
  }
  if (pool.length === 0) return null;
  const assignedAt = (c: Candidate) => (c.lastAssignedAt ? c.lastAssignedAt.getTime() : 0);
  const sorted = [...pool].sort((a, b) =>
    strategy === 'least_busy'
      ? a.openChats - b.openChats || assignedAt(a) - assignedAt(b) || a.name.localeCompare(b.name)
      : assignedAt(a) - assignedAt(b) || a.name.localeCompare(b.name)
  );
  return sorted[0];
}

/* ── Routing ────────────────────────────────────────────────────────────── */

export type RouteReason = 'new' | 'handoff' | 'queue' | 'breach';

/**
 * Give a chat to an agent. A chat someone already has is left alone, except at
 * an SLA breach, when it goes to somebody else. Atomic: two routings of one
 * chat (two messages at once) give it to one agent.
 */
export async function routeConversation(
  conversationId: string,
  reason: RouteReason
): Promise<Candidate | null> {
  const settings = await getWaSettings();
  if (!settings.autoAssignEnabled) return null;
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: {
      assignedTo: true,
      labels: true,
      language: true,
      channelId: true,
      status: true,
      archivedAt: true,
      contact: { select: { attributes: true, isBlocked: true } },
    },
  });
  if (!conv || conv.archivedAt || conv.status === 'RESOLVED' || conv.contact.isBlocked) {
    return null;
  }
  if (conv.assignedTo && reason !== 'breach') return null;

  const agents = await syncAgents();
  if (agents.length === 0) return null;
  const open = await openCounts(agents.map((a) => a.key));
  const language = languageAttribute(conv.contact.attributes) ?? conv.language;
  const rules = await prisma.waAssignmentRule.findMany({
    where: { isActive: true },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
  });
  const rule =
    rules.find((r) =>
      ruleMatches(r, { labels: conv.labels, language, channelId: conv.channelId })
    ) ?? null;
  const pool =
    rule && rule.agentIds.length > 0 ? agents.filter((a) => rule.agentIds.includes(a.id)) : agents;
  const strategy = (rule?.strategy as RoutingStrategy | undefined) ?? 'round_robin';
  const pick = pickAgent(
    pool.map((a) => ({ ...a, openChats: open.get(a.key) ?? 0 })),
    ROUTING_STRATEGIES.includes(strategy) ? strategy : 'round_robin',
    {
      onlineOnly: settings.autoAssignOnlineOnly,
      language,
      exclude: conv.assignedTo ? [conv.assignedTo] : [],
    }
  );
  if (!pick) return null;

  const claimed = await prisma.waConversation.updateMany({
    where: { id: conversationId, assignedTo: conv.assignedTo ?? null },
    data: { assignedTo: pick.key, assignedAt: new Date(), autoAssigned: true },
  });
  if (claimed.count === 0) return null;
  await prisma.waAgent
    .update({ where: { id: pick.id }, data: { lastAssignedAt: new Date() } })
    .catch(() => undefined);
  forgetRoster();
  await notifyAssigned(conversationId, pick.key).catch(() => undefined);
  logger.info(`WhatsApp routing: ${conversationId} -> ${pick.key} (${reason})`);
  return pick;
}

/**
 * After the automatic-reply pass for one incoming message: note the language it
 * was written in, then route the chat when it needs a person. `new_chat` routes
 * every chat at once; `needs_human` routes when a bot or a rule handed it over,
 * or when nothing automatic answered and no bot is talking to the customer.
 */
export async function routeAfterInbound(opts: {
  conversationId: string;
  text: string | null;
  wamid?: string | null;
}): Promise<void> {
  const detected = detectLanguage(opts.text);
  if (detected) {
    await prisma.waConversation
      .updateMany({
        where: { id: opts.conversationId, NOT: { language: detected } },
        data: { language: detected },
      })
      .catch(() => undefined);
  }
  const settings = await getWaSettings();
  if (!settings.autoAssignEnabled) return;
  const conv = await prisma.waConversation.findUnique({
    where: { id: opts.conversationId },
    select: { assignedTo: true, flowState: true, botPausedUntil: true },
  });
  if (!conv || conv.assignedTo) return;
  if (settings.autoAssignTrigger === 'new_chat') {
    await routeConversation(opts.conversationId, 'new');
    return;
  }
  // Handed over: a bot or rule paused itself for a person
  if (conv.botPausedUntil && conv.botPausedUntil.getTime() > Date.now()) {
    await routeConversation(opts.conversationId, 'handoff');
    return;
  }
  // A bot is talking to them: it hands over when it should
  if (readFlowState(conv.flowState)) return;
  const inbound = opts.wamid
    ? await prisma.waMessage.findUnique({
        where: { wamid: opts.wamid },
        select: { createdAt: true },
      })
    : null;
  const since = inbound?.createdAt ?? new Date(Date.now() - 60_000);
  const answered = await prisma.waMessage.count({
    where: {
      conversationId: opts.conversationId,
      direction: 'OUTBOUND',
      createdAt: { gte: since },
    },
  });
  if (answered === 0) await routeConversation(opts.conversationId, 'new');
}

/**
 * Chats waiting for a person with nobody assigned (no agent could take them
 * when they came in), oldest first: routed whenever an agent can take one.
 */
export async function routeWaiting(limit = 50): Promise<number> {
  const settings = await getWaSettings();
  if (!settings.autoAssignEnabled) return 0;
  const waiting = await prisma.waConversation.findMany({
    where: {
      assignedTo: null,
      awaitingReplySince: { not: null },
      archivedAt: null,
      status: { not: 'RESOLVED' },
      contact: { isBlocked: false },
    },
    select: { id: true, flowState: true },
    orderBy: { awaitingReplySince: 'asc' },
    take: limit,
  });
  let routed = 0;
  for (const c of waiting) {
    // A bot still talking to them is not waiting for a person
    if (settings.autoAssignTrigger === 'needs_human' && readFlowState(c.flowState)) continue;
    if (await routeConversation(c.id, 'queue')) routed += 1;
    else break; // nobody free: the rest wait too
  }
  return routed;
}

/* ── SLAs ───────────────────────────────────────────────────────────────── */

export type SlaState = 'ok' | 'warn' | 'breach';

/** Where a wait stands against its target, in seconds. */
export function slaState(
  elapsedSeconds: number,
  targetSeconds: number,
  warnPercent: number
): SlaState {
  if (targetSeconds <= 0) return 'ok';
  if (elapsedSeconds >= targetSeconds) return 'breach';
  const warnAt = (targetSeconds * Math.min(Math.max(warnPercent, 1), 99)) / 100;
  return elapsedSeconds >= warnAt ? 'warn' : 'ok';
}

/** The target in minutes for a wait: the first reply since the chat (re)opened, or a later one. */
export function slaTargetMinutes(
  conv: { firstResponseAt: Date | null; reopenedAt: Date | null },
  settings: { slaFirstResponseMinutes: number | null; slaNextResponseMinutes: number | null }
): number | null {
  const first =
    !conv.firstResponseAt || (!!conv.reopenedAt && conv.firstResponseAt < conv.reopenedAt);
  return (first ? settings.slaFirstResponseMinutes : settings.slaNextResponseMinutes) ?? null;
}

const SLA_TICK_KEY = 'wa:sla:last-tick';

/** Seconds since the last tick, for the business-hours clock (at most 5 minutes). */
async function tickGapSeconds(now: Date): Promise<number> {
  try {
    const last = Number(await redis.getset(SLA_TICK_KEY, String(now.getTime())));
    if (!last) return 60;
    return Math.max(0, Math.min(300, Math.round((now.getTime() - last) / 1000)));
  } catch {
    return 60;
  }
}

/**
 * Once a minute: the business-hours clock moves on (when it is what counts),
 * then each chat waiting for a reply is checked against its target. The
 * assignee is warned once, then the managers and the assignee are told at the
 * breach, once; a breached chat goes back to routing when that is set.
 */
export async function slaTick(now = new Date()): Promise<{ warned: number; breached: number }> {
  const s = await getWaSettings();
  if (!s.slaFirstResponseMinutes && !s.slaNextResponseMinutes) return { warned: 0, breached: 0 };
  if (s.slaBusinessHoursOnly) {
    const gap = await tickGapSeconds(now);
    if (gap > 0 && withinBusinessHours(s.businessHours, now)) {
      await prisma.waConversation.updateMany({
        where: { awaitingReplySince: { not: null }, archivedAt: null, status: { not: 'RESOLVED' } },
        data: { slaElapsedSeconds: { increment: gap } },
      });
    }
  }
  const rows = await prisma.waConversation.findMany({
    where: {
      awaitingReplySince: { not: null },
      slaBreachedAt: null,
      archivedAt: null,
      status: { not: 'RESOLVED' },
      OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }],
    },
    select: {
      id: true,
      assignedTo: true,
      awaitingReplySince: true,
      firstResponseAt: true,
      reopenedAt: true,
      slaWarnedAt: true,
      slaElapsedSeconds: true,
      contact: { select: { name: true, profileName: true, phone: true } },
    },
    orderBy: { awaitingReplySince: 'asc' },
    take: 500,
  });
  let warned = 0;
  let breached = 0;
  const agents = rows.length > 0 ? await syncAgents() : [];
  const managers = escalationKeys(agents);
  for (const c of rows) {
    const target = slaTargetMinutes(c, s);
    if (!target || !c.awaitingReplySince) continue;
    const elapsed = s.slaBusinessHoursOnly
      ? c.slaElapsedSeconds
      : Math.floor((now.getTime() - c.awaitingReplySince.getTime()) / 1000);
    const state = slaState(elapsed, target * 60, s.slaWarnPercent);
    const contactName =
      c.contact.name?.trim() || c.contact.profileName?.trim() || c.contact.phone || 'a customer';
    if (state === 'breach') {
      const res = await prisma.waConversation.updateMany({
        where: { id: c.id, slaBreachedAt: null },
        data: { slaBreachedAt: now, ...(c.slaWarnedAt ? {} : { slaWarnedAt: now }) },
      });
      if (res.count === 0) continue;
      breached += 1;
      const to = [...new Set([...managers, ...(c.assignedTo ? [c.assignedTo] : [])])];
      sendRoutingAlert('sla_breach', to, {
        conversationId: c.id,
        contactName,
        minutes: target,
      });
      emitWa('wa:conversation', { conversationId: c.id, slaBreachedAt: now }, c.id);
      if (s.slaReassignOnBreach && c.assignedTo) {
        await routeConversation(c.id, 'breach').catch(() => null);
      }
    } else if (state === 'warn' && !c.slaWarnedAt) {
      const res = await prisma.waConversation.updateMany({
        where: { id: c.id, slaWarnedAt: null },
        data: { slaWarnedAt: now },
      });
      if (res.count === 0) continue;
      warned += 1;
      // Nobody has it yet: the managers are the ones to pick it up
      sendRoutingAlert('sla_warn', c.assignedTo ? [c.assignedTo] : managers, {
        conversationId: c.id,
        contactName,
        minutes: target,
      });
      emitWa('wa:conversation', { conversationId: c.id, slaWarnedAt: now }, c.id);
    }
  }
  return { warned, breached };
}

/** The minute's work: waiting chats routed, then SLAs checked. */
export async function routingTick(now = new Date()): Promise<void> {
  try {
    await routeWaiting();
  } catch (e) {
    logger.warn(`WhatsApp routing tick: ${(e as Error).message}`);
  }
  await slaTick(now);
}

/** A low satisfaction rating: the managers and the assignee are told (csatAlertMax). */
export async function alertLowRating(conversationId: string, score: number): Promise<void> {
  const s = await getWaSettings();
  if (s.csatAlertMax == null || score > s.csatAlertMax) return;
  const conv = await prisma.waConversation.findUnique({
    where: { id: conversationId },
    select: {
      assignedTo: true,
      contact: { select: { name: true, profileName: true, phone: true } },
    },
  });
  if (!conv) return;
  const agents = await syncAgents();
  const managers = escalationKeys(agents);
  const to = [...new Set([...managers, ...(conv.assignedTo ? [conv.assignedTo] : [])])];
  sendRoutingAlert('low_rating', to, {
    conversationId,
    contactName:
      conv.contact.name?.trim() || conv.contact.profileName?.trim() || conv.contact.phone || '',
    score,
  });
}

/**
 * Whom escalations go to (an overdue reply, a low rating): the agents marked
 * managers, or, when nobody is, every active agent, so an alert is never sent
 * to no one.
 */
export function escalationKeys(
  agents: Pick<WaAgent, 'key' | 'isActive' | 'isManager'>[]
): string[] {
  const active = agents.filter((a) => a.isActive);
  const managers = active.filter((a) => a.isManager);
  return (managers.length > 0 ? managers : active).map((a) => a.key);
}

/** What the inbox needs to show each chat's reply timer */
export interface SlaClock {
  firstMinutes: number | null;
  nextMinutes: number | null;
  warnPercent: number;
  /** The clock runs only in business hours */
  businessHoursOnly: boolean;
  /** Whether business hours are open now */
  openNow: boolean;
  /** The server's time, so a browser clock that is off does not skew the timers */
  at: string;
}

/** The reply targets and whether their clock is running now (GET /routing/sla-clock) */
export async function slaClock(now = new Date()): Promise<SlaClock> {
  const s = await getWaSettings();
  return {
    firstMinutes: s.slaFirstResponseMinutes ?? null,
    nextMinutes: s.slaNextResponseMinutes ?? null,
    warnPercent: s.slaWarnPercent,
    businessHoursOnly: s.slaBusinessHoursOnly,
    openNow: withinBusinessHours(s.businessHours, now),
    at: now.toISOString(),
  };
}

/* ── The wallboard ──────────────────────────────────────────────────────── */

export interface Wallboard {
  at: string;
  waitingUnassigned: number;
  waitingAssigned: number;
  longestWaitSeconds: number;
  slaAtRisk: number;
  slaBreached: number;
  openChats: number;
  last24h: {
    resolved: number;
    inbound: number;
    replies: number;
    avgResponseSeconds: number | null;
  };
  agents: Array<{
    id: string;
    name: string;
    status: WaAgentStatus;
    statusAt: Date;
    openChats: number;
    maxOpenChats: number;
    isManager: boolean;
    isActive: boolean;
  }>;
  oldest: Array<{
    conversationId: string;
    contactName: string;
    waitingSeconds: number;
    assignee: string | null;
    sla: SlaState;
  }>;
}

/** The queue as it stands: who is waiting, for how long, and who is free to answer. */
export async function wallboard(now = new Date()): Promise<Wallboard> {
  const waitingWhere: Prisma.WaConversationWhereInput = {
    awaitingReplySince: { not: null },
    archivedAt: null,
    status: { not: 'RESOLVED' },
  };
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [agents, waitingUnassigned, waitingAssigned, atRisk, breachedCount, openChats, oldestRows] =
    await Promise.all([
      listAgents(),
      prisma.waConversation.count({ where: { ...waitingWhere, assignedTo: null } }),
      prisma.waConversation.count({ where: { ...waitingWhere, assignedTo: { not: null } } }),
      prisma.waConversation.count({
        where: { ...waitingWhere, slaWarnedAt: { not: null }, slaBreachedAt: null },
      }),
      prisma.waConversation.count({ where: { ...waitingWhere, slaBreachedAt: { not: null } } }),
      prisma.waConversation.count({
        where: { status: { in: ['OPEN', 'PENDING'] }, archivedAt: null },
      }),
      prisma.waConversation.findMany({
        where: waitingWhere,
        select: {
          id: true,
          assignedTo: true,
          awaitingReplySince: true,
          slaWarnedAt: true,
          slaBreachedAt: true,
          contact: { select: { name: true, profileName: true, phone: true } },
        },
        orderBy: { awaitingReplySince: 'asc' },
        take: 10,
      }),
    ]);
  const [resolved, inbound, replies, responseTotals] = await Promise.all([
    prisma.waConversation.count({ where: { resolvedAt: { gte: dayAgo } } }),
    prisma.waMessage.count({ where: { direction: 'INBOUND', createdAt: { gte: dayAgo } } }),
    prisma.waMessage.count({
      where: { direction: 'OUTBOUND', createdAt: { gte: dayAgo }, sentByUserId: { not: null } },
    }),
    prisma.waConversation.aggregate({
      where: { lastMessageAt: { gte: dayAgo }, responseCount: { gt: 0 } },
      _sum: { responseCount: true, responseTotalSeconds: true },
    }),
  ]);
  const nameOf = new Map(agents.map((a) => [a.key, a.name]));
  const count = responseTotals._sum.responseCount ?? 0;
  return {
    at: now.toISOString(),
    waitingUnassigned,
    waitingAssigned,
    longestWaitSeconds: oldestRows[0]?.awaitingReplySince
      ? Math.floor((now.getTime() - oldestRows[0].awaitingReplySince.getTime()) / 1000)
      : 0,
    slaAtRisk: atRisk,
    slaBreached: breachedCount,
    openChats,
    last24h: {
      resolved,
      inbound,
      replies,
      avgResponseSeconds:
        count > 0 ? Math.round((responseTotals._sum.responseTotalSeconds ?? 0) / count) : null,
    },
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      status: a.status,
      statusAt: a.statusAt,
      openChats: a.openChats,
      maxOpenChats: a.maxOpenChats,
      isManager: a.isManager,
      isActive: a.isActive,
    })),
    oldest: oldestRows.map((c) => ({
      conversationId: c.id,
      contactName:
        c.contact.name?.trim() || c.contact.profileName?.trim() || c.contact.phone || 'Customer',
      waitingSeconds: c.awaitingReplySince
        ? Math.floor((now.getTime() - c.awaitingReplySince.getTime()) / 1000)
        : 0,
      assignee: c.assignedTo ? (nameOf.get(c.assignedTo) ?? c.assignedTo) : null,
      sla: c.slaBreachedAt ? 'breach' : c.slaWarnedAt ? 'warn' : 'ok',
    })),
  };
}
