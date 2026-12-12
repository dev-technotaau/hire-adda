/**
 * The website's AI agent events, taken in (11 Dec 2026): POST
 * /api/v1/internal/agent-events (routes/agent-events.routes.ts), from the
 * website's own server only (in the cluster, with the BFF secret and its
 * server mark), in batches of up to AGENT_EVENTS_BATCH_MAX
 * (frontend lib/agent/traffic.ts sends every 10 seconds).
 *
 * Each event is checked on its own: one that doesn't fit the catalog is left
 * out and counted, and never stops the rest. Texts are cut to their columns,
 * a question's contact details are hidden (community/contact-text.ts
 * maskText), and a time that is far off becomes the time it arrived. Never an
 * address: the website sends none.
 */
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { maskText } from '../community/contact-text';
import { AGENT_CHANNELS, AGENT_KINDS, OUTCOMES } from './catalog';

/** The most events in one batch (the website sends 100 at most) */
export const AGENT_EVENTS_BATCH_MAX = 200;

/** The batch as the route takes it: each event is read by eventSchema */
export const agentEventsBatchSchema = z.object({
  events: z.array(z.unknown()).min(1).max(AGENT_EVENTS_BATCH_MAX),
});

/** A text cut to its column; blank is none */
const text = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => {
      const s = typeof v === 'string' ? v.trim().slice(0, max) : '';
      return s === '' ? null : s;
    });

/** A whole number in range; anything else is none */
const whole = (min: number, max: number) =>
  z
    .number()
    .nullish()
    .transform((v) =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.min(max, Math.max(min, Math.round(v)))
        : null
    );

const token = (max: number) => new RegExp(`^[a-z][a-z0-9_]{0,${max - 1}}$`);

export const agentEventSchema = z
  .object({
    at: z.string().max(40).nullish(),
    channel: z.enum(AGENT_CHANNELS),
    door: text(32),
    method: text(48),
    outcome: z.string().regex(token(32)),
    reason: text(48),
    status: whole(100, 599),
    agent: z
      .string()
      .min(1)
      .transform((v) => v.trim().slice(0, 48) || 'Unknown'),
    agentKind: z.enum(AGENT_KINDS),
    userAgent: text(300),
    path: text(300),
    question: text(300),
    format: z.enum(['markdown', 'json']).nullish(),
    types: z
      .array(z.string().regex(token(16)))
      .max(10)
      .nullish()
      .transform((v) => v ?? []),
    limit: whole(1, 999),
    results: whole(0, 999),
    resultKinds: z
      .record(z.string().regex(token(16)), z.number().int().min(0).max(999))
      .nullish()
      .refine((v) => !v || Object.keys(v).length <= 20, 'Too many kinds'),
    tool: text(64),
    client: text(80),
    clientVersion: text(40),
    protocol: text(24),
    rpcCode: whole(-999_999, 999_999),
    htmlBytes: whole(0, 2_000_000_000),
    markdownBytes: whole(0, 2_000_000_000),
    tokens: whole(0, 2_000_000_000),
    cache: z
      .string()
      .regex(/^[A-Z_]{1,16}$/)
      .nullish(),
    durationMs: whole(0, 3_600_000),
  })
  .superRefine((e, ctx) => {
    if (!OUTCOMES[e.channel].includes(e.outcome)) {
      ctx.addIssue({ code: 'custom', path: ['outcome'], message: `Not a ${e.channel} outcome` });
    }
  });
export type AgentEventInput = z.input<typeof agentEventSchema>;

/** How far a sent time may be from now before it becomes the time it arrived */
const LATE_MS = 24 * 60 * 60 * 1000;
const EARLY_MS = 60 * 1000;

/** When the event happened: as sent, unless it is far off */
export function eventTime(sent: string | null | undefined, now: Date): Date {
  const ms = sent ? Date.parse(sent) : Number.NaN;
  if (!Number.isFinite(ms)) return now;
  return ms < now.getTime() - LATE_MS || ms > now.getTime() + EARLY_MS ? now : new Date(ms);
}

/** One event as its row, or null when it doesn't fit */
export function rowOf(raw: unknown, now: Date): Prisma.AgentEventCreateManyInput | null {
  const read = agentEventSchema.safeParse(raw);
  if (!read.success) return null;
  const e = read.data;
  return {
    at: eventTime(e.at, now),
    channel: e.channel,
    door: e.door,
    method: e.method,
    outcome: e.outcome,
    reason: e.reason,
    status: e.status,
    agent: e.agent,
    agentKind: e.agentKind,
    userAgent: e.userAgent,
    path: e.path ? e.path.split(/[?#]/)[0].slice(0, 300) || null : null,
    // A question can carry someone's phone number or email: never kept
    question: e.question ? maskText(e.question).slice(0, 300) : null,
    format: e.format ?? null,
    types: e.types,
    limit: e.limit,
    results: e.results,
    resultKinds: e.resultKinds ?? undefined,
    tool: e.tool,
    client: e.client,
    clientVersion: e.clientVersion,
    protocol: e.protocol,
    rpcCode: e.rpcCode,
    htmlBytes: e.htmlBytes,
    markdownBytes: e.markdownBytes,
    tokens: e.tokens,
    cache: e.cache ?? null,
    durationMs: e.durationMs,
  };
}

/** A batch kept: how many were taken and how many left out */
export async function ingestAgentEvents(
  events: unknown[],
  now = new Date()
): Promise<{ accepted: number; rejected: number }> {
  const rows: Prisma.AgentEventCreateManyInput[] = [];
  for (const raw of events) {
    const row = rowOf(raw, now);
    if (row) rows.push(row);
  }
  const rejected = events.length - rows.length;
  if (rejected > 0) {
    logger.warn(
      `agent-events: ${rejected} of ${events.length} events didn't fit and were left out`
    );
  }
  if (rows.length > 0) await prisma.agentEvent.createMany({ data: rows });
  return { accepted: rows.length, rejected };
}
