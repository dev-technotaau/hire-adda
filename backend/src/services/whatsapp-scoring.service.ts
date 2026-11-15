import { Prisma } from '@prisma/client';
import type { WaScoreRule } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { emitWa } from '../utils/whatsapp-realtime';
import { getWaSettings } from './whatsapp-settings.service';
import {
  contactEvent,
  type WaContactEventFacts,
  type WaContactEventName,
} from './whatsapp-contact-events';

/**
 * Lead scoring: a contact earns (or loses) points when things happen — they
 * reply to a campaign, open a link, submit a form, place an order, get a tag —
 * by rules the business sets. The score is kept on the contact (segments,
 * automations and the contacts list read it), and every change is logged with
 * its reason, so "why is this person at 85?" has an answer.
 *
 * With a scoring window set, points older than it stop counting: a daily job
 * takes them off again (scoreHousekeeping).
 */

/** The events a rule can score */
export const WA_SCORE_EVENTS: readonly WaContactEventName[] = [
  'message_received',
  'order_placed',
  'campaign_replied',
  'link_clicked',
  'flow_submitted',
  'tag_added',
  'field_changed',
  'lifecycle_changed',
  'conversion',
  'rated',
  'opted_out',
];

/** How often one rule may score one contact */
export const WA_SCORE_LIMITS = ['each', 'once', 'daily'] as const;
export type WaScoreLimit = (typeof WA_SCORE_LIMITS)[number];

/**
 * What the event must match for the rule to score; every key optional, an
 * empty match scores every event of its kind.
 */
export interface WaScoreMatch {
  /** message_received: the message contains this (any case) */
  text?: string;
  /** link_clicked */
  linkId?: string;
  /** flow_submitted */
  flowId?: string;
  /** campaign_replied */
  campaignId?: string;
  /** tag_added */
  tag?: string;
  /** field_changed: the field, and optionally its new value */
  key?: string;
  value?: string;
  /** lifecycle_changed: the stage reached */
  stage?: string;
  /** rated: the rating at or under / at or over */
  maxScore?: number;
  minScore?: number;
}

export const SCORE_MIN = -100_000;
export const SCORE_MAX = 100_000;
const RULE_POINTS_MAX = 1000;
const RULES_MAX = 100;
/** Score history kept (when no window is set) */
const HISTORY_DAYS = 365;

/* ── Rules ──────────────────────────────────────────────────────────────── */

const CACHE_MS = 30_000;
let cache: { at: number; rules: WaScoreRule[] } | null = null;

async function activeRules(): Promise<WaScoreRule[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rules;
  const rules = await prisma.waScoreRule.findMany({
    where: { isActive: true },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  });
  cache = { at: Date.now(), rules };
  return rules;
}

/** For tests and after writes */
export function forgetScoreRules(): void {
  cache = null;
}

export interface ScoreRuleInput {
  name: string;
  event: WaContactEventName;
  match?: WaScoreMatch | null;
  points: number;
  limit?: WaScoreLimit;
  isActive?: boolean;
  position?: number;
}

function cleanMatch(match: WaScoreMatch | null | undefined): Prisma.InputJsonValue | null {
  if (!match) return null;
  const out: Record<string, string | number> = {};
  for (const k of ['text', 'linkId', 'flowId', 'campaignId', 'tag', 'key', 'value', 'stage']) {
    const v = (match as Record<string, unknown>)[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 200);
  }
  for (const k of ['maxScore', 'minScore']) {
    const v = (match as Record<string, unknown>)[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

function ruleData(input: Partial<ScoreRuleInput>): Prisma.WaScoreRuleUpdateInput {
  const data: Prisma.WaScoreRuleUpdateInput = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new AppError('A rule needs a name', 400, 'WA_SCORE_RULE_NAME');
    data.name = name.slice(0, 120);
  }
  if (input.event !== undefined) {
    if (!WA_SCORE_EVENTS.includes(input.event)) {
      throw new AppError('That event cannot be scored', 400, 'WA_SCORE_RULE_EVENT');
    }
    data.event = input.event;
  }
  if (input.match !== undefined) {
    data.match = cleanMatch(input.match) ?? Prisma.JsonNull;
  }
  if (input.points !== undefined) {
    if (!Number.isInteger(input.points) || input.points === 0) {
      throw new AppError('Points must be a whole number, not 0', 400, 'WA_SCORE_RULE_POINTS');
    }
    if (Math.abs(input.points) > RULE_POINTS_MAX) {
      throw new AppError(`At most ${RULE_POINTS_MAX} points a rule`, 400, 'WA_SCORE_RULE_POINTS');
    }
    data.points = input.points;
  }
  if (input.limit !== undefined) data.limit = input.limit;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.position !== undefined) data.position = input.position;
  return data;
}

export function listScoreRules(): Promise<WaScoreRule[]> {
  return prisma.waScoreRule.findMany({ orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] });
}

export async function createScoreRule(input: ScoreRuleInput): Promise<WaScoreRule> {
  if ((await prisma.waScoreRule.count()) >= RULES_MAX) {
    throw new AppError(`At most ${RULES_MAX} scoring rules`, 400, 'WA_SCORE_RULES_LIMIT');
  }
  const rule = await prisma.waScoreRule.create({
    data: ruleData({ limit: 'each', ...input }) as Prisma.WaScoreRuleCreateInput,
  });
  forgetScoreRules();
  return rule;
}

export async function updateScoreRule(
  id: string,
  input: Partial<ScoreRuleInput>
): Promise<WaScoreRule> {
  const existing = await prisma.waScoreRule.findUnique({ where: { id } });
  if (!existing) throw new AppError('Rule not found', 404, 'WA_SCORE_RULE_NOT_FOUND');
  const rule = await prisma.waScoreRule.update({ where: { id }, data: ruleData(input) });
  forgetScoreRules();
  return rule;
}

/** Points a rule already gave stay (the history names the rule it was) */
export async function deleteScoreRule(id: string): Promise<{ id: string }> {
  const existing = await prisma.waScoreRule.findUnique({ where: { id } });
  if (!existing) throw new AppError('Rule not found', 404, 'WA_SCORE_RULE_NOT_FOUND');
  await prisma.waScoreRule.delete({ where: { id } });
  forgetScoreRules();
  return { id };
}

/* ── Scoring ────────────────────────────────────────────────────────────── */

const same = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase();

/** Whether an event satisfies a rule's match */
export function scoreRuleMatches(
  rule: Pick<WaScoreRule, 'event' | 'match'>,
  name: WaContactEventName,
  facts: WaContactEventFacts
): boolean {
  if (rule.event !== name) return false;
  const m = (rule.match ?? {}) as WaScoreMatch;
  if (
    m.text &&
    !String(facts.text ?? '')
      .toLowerCase()
      .includes(m.text.toLowerCase())
  ) {
    return false;
  }
  if (m.linkId && facts.linkId !== m.linkId) return false;
  if (m.flowId && facts.flowId !== m.flowId) return false;
  if (m.campaignId && facts.campaignId !== m.campaignId) return false;
  if (m.tag && !same(facts.tag, m.tag)) return false;
  if (m.key && facts.key !== m.key) return false;
  if (m.value !== undefined && m.value !== '' && !same(facts.value, m.value)) return false;
  if (m.stage && !same(facts.stage, m.stage)) return false;
  if (
    typeof m.maxScore === 'number' &&
    !(typeof facts.score === 'number' && facts.score <= m.maxScore)
  ) {
    return false;
  }
  if (
    typeof m.minScore === 'number' &&
    !(typeof facts.score === 'number' && facts.score >= m.minScore)
  ) {
    return false;
  }
  return true;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether a rule's limit lets it score this contact again */
async function limitAllows(rule: WaScoreRule, contactId: string): Promise<boolean> {
  if (rule.limit === 'once') {
    return !(await prisma.waScoreEvent.findFirst({
      where: { ruleId: rule.id, contactId },
      select: { id: true },
    }));
  }
  if (rule.limit === 'daily') {
    return !(await prisma.waScoreEvent.findFirst({
      where: { ruleId: rule.id, contactId, createdAt: { gte: new Date(Date.now() - DAY_MS) } },
      select: { id: true },
    }));
  }
  return true;
}

/** Add points to a contact, log why, and announce the new score. */
async function addPoints(
  contactId: string,
  entries: Array<{ ruleId: string | null; points: number; reason: string }>,
  depth: number
): Promise<number | null> {
  const total = entries.reduce((s, e) => s + e.points, 0);
  if (entries.length === 0) return null;
  const contact = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { score: true },
  });
  if (!contact) return null;
  const next = Math.max(SCORE_MIN, Math.min(SCORE_MAX, contact.score + total));
  const [, updated] = await prisma.$transaction([
    prisma.waScoreEvent.createMany({
      data: entries.map((e) => ({
        contactId,
        ruleId: e.ruleId,
        points: e.points,
        reason: e.reason.slice(0, 200),
      })),
    }),
    // An increment, not the value read above: two events at once both count
    prisma.waContact.update({
      where: { id: contactId },
      data: { score: { increment: next - contact.score }, scoreUpdatedAt: new Date() },
      select: { score: true },
    }),
  ]);
  if (updated.score !== contact.score) {
    emitWa('wa:contact', { contactId, score: updated.score });
    contactEvent('score_changed', contactId, {
      score: updated.score,
      from: contact.score,
      depth: depth + 1,
    });
  }
  return updated.score;
}

/** The scoring listener: every active rule the event matches, within its limit. */
export async function applyScoreEvent(
  name: WaContactEventName,
  contactId: string,
  facts: WaContactEventFacts
): Promise<void> {
  if (name === 'score_changed') return;
  const rules = (await activeRules()).filter((r) => scoreRuleMatches(r, name, facts));
  if (rules.length === 0) return;
  const entries: Array<{ ruleId: string; points: number; reason: string }> = [];
  for (const rule of rules) {
    if (await limitAllows(rule, contactId)) {
      entries.push({ ruleId: rule.id, points: rule.points, reason: rule.name });
    }
  }
  await addPoints(contactId, entries, facts.depth ?? 0);
}

/** An operator adding or taking points by hand, with a reason. */
export async function adjustScore(
  contactId: string,
  points: number,
  reason: string,
  by: string | null
): Promise<{ score: number }> {
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > SCORE_MAX) {
    throw new AppError('Points must be a whole number, not 0', 400, 'WA_SCORE_POINTS');
  }
  const exists = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { id: true },
  });
  if (!exists) throw new AppError('Contact not found', 404, 'WA_CONTACT_NOT_FOUND');
  const why = reason.trim() || 'Adjusted by hand';
  const score = await addPoints(
    contactId,
    [{ ruleId: null, points, reason: by ? `${why} (${by})` : why }],
    0
  );
  return { score: score ?? 0 };
}

/** A contact's score and the latest changes to it, newest first. */
export async function scoreHistory(
  contactId: string,
  limit = 50
): Promise<{
  score: number;
  events: Array<{
    id: string;
    points: number;
    reason: string;
    ruleId: string | null;
    createdAt: Date;
  }>;
}> {
  const contact = await prisma.waContact.findUnique({
    where: { id: contactId },
    select: { score: true },
  });
  if (!contact) throw new AppError('Contact not found', 404, 'WA_CONTACT_NOT_FOUND');
  const events = await prisma.waScoreEvent.findMany({
    where: { contactId },
    orderBy: { createdAt: 'desc' },
    take: Math.min(200, Math.max(1, limit)),
    select: { id: true, points: true, reason: true, ruleId: true, createdAt: true },
  });
  return { score: contact.score, events };
}

/**
 * Daily: with a window set, take back the points that have just aged out of it
 * (each such contact's score becomes the sum of their points inside the
 * window); then prune history older than the window or a year.
 */
export async function scoreHousekeeping(): Promise<{ recomputed: number; pruned: number }> {
  const settings = await getWaSettings();
  const windowDays = settings.scoreWindowDays ?? null;
  let recomputed = 0;
  if (windowDays && windowDays > 0) {
    const cutoff = new Date(Date.now() - windowDays * DAY_MS);
    // Contacts with points that crossed the cutoff in the last few days (a
    // missed run is caught up by the next)
    const since = new Date(cutoff.getTime() - 3 * DAY_MS);
    recomputed = await prisma.$executeRaw`
      UPDATE "WaContact" c
      SET score = GREATEST(${SCORE_MIN}, LEAST(${SCORE_MAX}, COALESCE((
            SELECT SUM(e.points) FROM "WaScoreEvent" e
            WHERE e."contactId" = c.id AND e."createdAt" >= ${cutoff}), 0))),
          "scoreUpdatedAt" = NOW()
      WHERE c.id IN (
        SELECT DISTINCT "contactId" FROM "WaScoreEvent"
        WHERE "createdAt" < ${cutoff} AND "createdAt" >= ${since})`;
  }
  const keepDays = Math.max(windowDays ?? 0, HISTORY_DAYS) + 7;
  const pruned = await prisma.waScoreEvent
    .deleteMany({ where: { createdAt: { lt: new Date(Date.now() - keepDays * DAY_MS) } } })
    .then((r) => r.count);
  if (recomputed || pruned) {
    logger.info(`WhatsApp scoring: ${recomputed} scores recomputed, ${pruned} old entries pruned`);
  }
  return { recomputed, pruned };
}

/** Whether any active rule listens for this event (bulk paths skip the walk when none does) */
export async function scoresEvent(name: WaContactEventName): Promise<boolean> {
  return (await activeRules()).some((r) => r.event === name);
}
