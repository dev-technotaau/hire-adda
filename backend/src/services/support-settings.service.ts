import { z } from 'zod';
import { prisma } from '../config/prisma';

/**
 * Help desk settings: SystemConfig "support.settings"
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Business hours, service levels, the resolution survey, auto-close,
 * assignment, alerts, auto-replies and hiring enquiry routing. Stored as one
 * JSON document merged over the defaults below, read through a 30-second
 * per-process cache (as the external jobs engine's settings are); every
 * write clears it. An invalid stored part falls back to its default rather
 * than breaking the help desk.
 */

export const SUPPORT_SETTINGS_KEY = 'support.settings';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:mm');
const hours = z
  .number()
  .min(0.25)
  .max(24 * 60);
const byPriority = z.object({ LOW: hours, MEDIUM: hours, HIGH: hours, URGENT: hours });

export const supportSettingsSchema = z.object({
  businessHours: z.object({
    timezone: z.string().min(1).max(64),
    /** 0 = Sunday … 6 = Saturday */
    days: z.array(z.number().int().min(0).max(6)).max(7),
    start: hhmm,
    end: hhmm,
    /** YYYY-MM-DD dates the desk is closed */
    holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(100),
  }),
  sla: z.object({
    enabled: z.boolean(),
    /** Hours to the first agent reply */
    firstResponseHours: byPriority,
    /** Hours to resolution */
    resolutionHours: byPriority,
    /** Count only business hours */
    businessHoursOnly: z.boolean(),
    /** Tell the assignee (or the queue) when a target is missed */
    notifyOnBreach: z.boolean(),
  }),
  survey: z.object({
    enabled: z.boolean(),
    /** Minutes after resolution before the survey email goes out */
    delayMinutes: z
      .number()
      .int()
      .min(0)
      .max(7 * 24 * 60),
    /** Which reviews super-admins are told about */
    notifySuperAdmins: z.enum(['ALL', 'NEGATIVE', 'NONE']),
  }),
  autoClose: z.object({
    enabled: z.boolean(),
    /** A resolved ticket closes after this many days without a reply */
    resolvedAfterDays: z.number().int().min(1).max(90),
    /** Waiting on the requester: a reminder after this many days… */
    awaitingReminderDays: z.number().int().min(1).max(60),
    /** …and closed this many days after the reminder */
    awaitingCloseDays: z.number().int().min(1).max(60),
  }),
  assignment: z.object({
    mode: z.enum(['MANUAL', 'ROUND_ROBIN']),
    /** Agents in the round-robin; empty = every agent who can see the whole queue */
    agentIds: z.array(z.string().min(1)).max(100),
  }),
  alerts: z.object({
    /** QUEUE = everyone who can see the whole queue; ASSIGNEE = only the assignee once assigned */
    newTicket: z.enum(['QUEUE', 'ASSIGNEE']),
    /** Extra addresses told about every new ticket (a shared support inbox) */
    extraEmails: z.array(z.string().email()).max(20),
  }),
  autoReply: z.object({
    enabled: z.boolean(),
    /** Auto-replies one ticket can receive in total */
    maxPerTicket: z.number().int().min(1).max(20),
  }),
  enquiries: z.object({
    /** New enquiries go to this admin; null = unassigned */
    defaultAssigneeId: z.string().min(1).nullable(),
    /** Extra addresses told about every new enquiry */
    extraEmails: z.array(z.string().email()).max(20),
    /** Business hours to first contact before the owner is alerted */
    firstContactHours: z.number().min(0.5).max(240),
  }),
});

export type SupportSettings = z.infer<typeof supportSettingsSchema>;

export const DEFAULT_SUPPORT_SETTINGS: SupportSettings = {
  // The hours printed on /contact: Mon–Fri, 9:00 AM – 6:00 PM IST
  businessHours: {
    timezone: 'Asia/Kolkata',
    days: [1, 2, 3, 4, 5],
    start: '09:00',
    end: '18:00',
    holidays: [],
  },
  sla: {
    enabled: true,
    firstResponseHours: { LOW: 48, MEDIUM: 24, HIGH: 8, URGENT: 2 },
    resolutionHours: { LOW: 168, MEDIUM: 72, HIGH: 24, URGENT: 8 },
    businessHoursOnly: false,
    notifyOnBreach: true,
  },
  // Every review reaches the super-admins ("Not satisfied" also escalates)
  survey: { enabled: true, delayMinutes: 60, notifySuperAdmins: 'ALL' },
  autoClose: {
    enabled: true,
    resolvedAfterDays: 7,
    awaitingReminderDays: 3,
    awaitingCloseDays: 4,
  },
  assignment: { mode: 'MANUAL', agentIds: [] },
  alerts: { newTicket: 'QUEUE', extraEmails: [] },
  autoReply: { enabled: true, maxPerTicket: 3 },
  enquiries: { defaultAssigneeId: null, extraEmails: [], firstContactHours: 4 },
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function merge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch ?? base) as T;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || !(key in out)) continue;
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? merge(out[key], value) : value;
  }
  return out as T;
}

/** Stored settings over the defaults; any part that doesn't validate keeps its default. */
export function parseSupportSettings(stored: unknown): SupportSettings {
  const merged = merge(DEFAULT_SUPPORT_SETTINGS, stored);
  const parsed = supportSettingsSchema.safeParse(merged);
  if (parsed.success) return parsed.data;
  const out: Record<string, unknown> = { ...DEFAULT_SUPPORT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SUPPORT_SETTINGS) as Array<keyof SupportSettings>) {
    const value = (merged as Record<string, unknown>)[key];
    if (supportSettingsSchema.shape[key].safeParse(value).success) out[key] = value;
  }
  return out as SupportSettings;
}

const CACHE_TTL_MS = 30_000;
let cached: { at: number; value: SupportSettings } | null = null;

export async function getSupportSettings(opts: { fresh?: boolean } = {}): Promise<SupportSettings> {
  if (!opts.fresh && cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const row = await prisma.systemConfig.findUnique({ where: { key: SUPPORT_SETTINGS_KEY } });
  const value = parseSupportSettings(row?.value);
  cached = { at: Date.now(), value };
  return value;
}

/** Merge `patch` into the stored settings and save. Throws a ZodError on invalid input. */
export async function updateSupportSettings(
  patch: Record<string, unknown>,
  actorId: string | null
): Promise<SupportSettings> {
  const current = await getSupportSettings({ fresh: true });
  const next = supportSettingsSchema.parse(merge(current, patch));
  await prisma.systemConfig.upsert({
    where: { key: SUPPORT_SETTINGS_KEY },
    create: { key: SUPPORT_SETTINGS_KEY, value: next as unknown as object, updatedBy: actorId },
    update: { value: next as unknown as object, updatedBy: actorId },
  });
  cached = { at: Date.now(), value: next };
  return next;
}

// ── Business hours ──────────────────────────────────────────────────────

type Hours = SupportSettings['businessHours'];

interface LocalParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
  minutes: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
    } catch {
      f = formatterFor('Asia/Kolkata');
    }
    formatters.set(timezone, f);
  }
  return f;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function localParts(date: Date, timezone: string): LocalParts {
  const parts: Record<string, string> = {};
  for (const p of formatterFor(timezone).formatToParts(date)) parts[p.type] = p.value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    weekday: WEEKDAYS[parts.weekday] ?? 0,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const toMinutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const dateKey = (p: LocalParts) =>
  `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;

function isWorkingDay(p: LocalParts, hrs: Hours): boolean {
  return hrs.days.includes(p.weekday) && !hrs.holidays.includes(dateKey(p));
}

/** Is the desk open at `date`? */
export function isWithinBusinessHours(date: Date, hrs: Hours): boolean {
  const p = localParts(date, hrs.timezone);
  if (!isWorkingDay(p, hrs)) return false;
  return p.minutes >= toMinutes(hrs.start) && p.minutes < toMinutes(hrs.end);
}

/**
 * `start` plus `minutes` of open desk time. Walks in 15-minute steps, which
 * is exact enough for service levels and cheap for the targets allowed
 * (at most 60 days of steps). Falls back to calendar time when the hours
 * describe no open time at all.
 */
export function addBusinessMinutes(start: Date, minutes: number, hrs: Hours): Date {
  const open = toMinutes(hrs.start);
  const close = toMinutes(hrs.end);
  if (hrs.days.length === 0 || close <= open) return new Date(start.getTime() + minutes * 60_000);
  const STEP = 15;
  let remaining = minutes;
  let t = start.getTime();
  const limit = t + 120 * 24 * 60 * 60_000;
  while (remaining > 0 && t < limit) {
    if (isWithinBusinessHours(new Date(t), hrs)) remaining -= STEP;
    t += STEP * 60_000;
  }
  return new Date(t);
}

/**
 * The next time the desk opens, or `from` itself when it is open. Steps in
 * quarter hours on the clock (every timezone offset is a whole number of
 * them), then back to the exact minute, so it reads "9:00 AM", not "9:07 AM".
 */
export function nextOpening(from: Date, hrs: Hours): Date | null {
  if (hrs.days.length === 0) return null;
  if (isWithinBusinessHours(from, hrs)) return from;
  const QUARTER = 15 * 60_000;
  const start = from.getTime();
  const limit = start + 30 * 24 * 60 * 60_000;
  let t = Math.ceil(start / QUARTER) * QUARTER;
  while (t < limit) {
    if (isWithinBusinessHours(new Date(t), hrs)) {
      // An opening time needn't be on a quarter hour (09:10)
      while (t - 60_000 > start && isWithinBusinessHours(new Date(t - 60_000), hrs)) t -= 60_000;
      return new Date(t);
    }
    t += QUARTER;
  }
  return null;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function twelveHour(hm: string): string {
  const h = Number(hm.slice(0, 2));
  const m = hm.slice(3, 5);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

/** "Mon–Fri, 9:00 AM – 6:00 PM IST" */
export function describeBusinessHours(hrs: Hours): string {
  const days = [...new Set(hrs.days)].sort((a, b) => a - b);
  if (days.length === 0) return 'by appointment';
  const runs: string[] = [];
  let start = days[0];
  let prev = days[0];
  for (const d of [...days.slice(1), -1]) {
    if (d === prev + 1) {
      prev = d;
      continue;
    }
    runs.push(start === prev ? DAY_NAMES[start] : `${DAY_NAMES[start]}–${DAY_NAMES[prev]}`);
    start = d;
    prev = d;
  }
  const zone = hrs.timezone === 'Asia/Kolkata' ? 'IST' : hrs.timezone;
  return `${runs.join(', ')}, ${twelveHour(hrs.start)} – ${twelveHour(hrs.end)} ${zone}`;
}

/** "shortly" when open, else "on Monday, 27 Oct at 9:00 AM". */
export function describeNextOpening(hrs: Hours, now = new Date()): string {
  if (isWithinBusinessHours(now, hrs)) return 'shortly';
  const next = nextOpening(now, hrs);
  if (!next) return 'as soon as we can';
  const day = new Intl.DateTimeFormat('en-IN', {
    timeZone: hrs.timezone,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(next);
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: hrs.timezone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(next)
    .toUpperCase();
  return `on ${day} at ${time}`;
}

/** Due date for a target in hours, honouring the business-hours setting. */
export function dueAfter(start: Date, targetHours: number, settings: SupportSettings): Date {
  return settings.sla.businessHoursOnly
    ? addBusinessMinutes(start, targetHours * 60, settings.businessHours)
    : new Date(start.getTime() + targetHours * 60 * 60_000);
}
