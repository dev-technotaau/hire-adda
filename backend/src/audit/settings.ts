import { z } from 'zod';
import prisma from '../config/prisma';
import { DEFAULT_RETENTION_MONTHS } from './registry';

/**
 * The audit trail's settings (6 Nov 2026), in SystemConfig `audit.settings`:
 * how long each kind of entry is kept, what raises an alert and where it
 * goes, the weekly summary, and streaming. Changing them needs
 * `platform.audit_logs.manage` and is itself audited (AUDIT_RETENTION_UPDATE,
 * AUDIT_SETTINGS_UPDATE).
 *
 * Retention (owner decision): security, admin and finance 8 years, user
 * actions 3, data access 1. Entries stay searchable in the database for
 * `hotMonths`, then live in the monthly archives (audit/archive.ts) until
 * their retention ends; a legal hold keeps them past it.
 */

export const SETTINGS_KEY = 'audit.settings';

const months = z.number().int().min(1).max(240);
const threshold = z.number().int().min(1).max(100_000);

export const auditSettingsSchema = z.object({
  retentionMonths: z.object({ LONG: months, STANDARD: months, SHORT: months }),
  /** Months kept in the database (searchable) before only in the archive */
  hotMonths: z.number().int().min(3).max(240),
  alerts: z.object({
    enabled: z.boolean(),
    channels: z.object({
      inApp: z.boolean(),
      email: z.boolean(),
      slack: z.boolean(),
      discord: z.boolean(),
    }),
    /** More addresses for the email alerts, besides the super admins */
    recipients: z.array(z.string().trim().toLowerCase().email().max(200)).max(20),
    rules: z.object({
      newStaffAccount: z.boolean(),
      permissionGrant: z.boolean(),
      staffMfaDisabled: z.boolean(),
      failedSignInBurst: z.object({
        enabled: z.boolean(),
        threshold,
        minutes: z.number().int().min(1).max(1440),
      }),
      bulkDeletion: z.object({ enabled: z.boolean(), threshold }),
      bulkExport: z.object({ enabled: z.boolean(), threshold }),
      settingsChange: z.boolean(),
      /** Chain breaks, changed entries, failed writes and gaps */
      integrity: z.boolean(),
    }),
  }),
  weeklySummary: z.object({ enabled: z.boolean() }),
  stream: z.object({
    enabled: z.boolean(),
    webhook: z.boolean(),
    bigquery: z.boolean(),
  }),
});

export type AuditSettings = z.infer<typeof auditSettingsSchema>;

export const DEFAULT_SETTINGS: AuditSettings = {
  retentionMonths: { ...DEFAULT_RETENTION_MONTHS },
  hotMonths: 13,
  alerts: {
    enabled: true,
    channels: { inApp: true, email: true, slack: true, discord: true },
    recipients: [],
    rules: {
      newStaffAccount: true,
      permissionGrant: true,
      staffMfaDisabled: true,
      failedSignInBurst: { enabled: true, threshold: 10, minutes: 15 },
      bulkDeletion: { enabled: true, threshold: 25 },
      bulkExport: { enabled: true, threshold: 1000 },
      settingsChange: true,
      integrity: true,
    },
  },
  weeklySummary: { enabled: true },
  stream: { enabled: false, webhook: true, bigquery: true },
};

/** Settings as saved, over the defaults (a key added later takes its default). */
function merge(saved: unknown): AuditSettings {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<AuditSettings>;
  const d = DEFAULT_SETTINGS;
  const merged = {
    retentionMonths: { ...d.retentionMonths, ...(s.retentionMonths ?? {}) },
    hotMonths: s.hotMonths ?? d.hotMonths,
    alerts: {
      ...d.alerts,
      ...(s.alerts ?? {}),
      channels: { ...d.alerts.channels, ...(s.alerts?.channels ?? {}) },
      rules: {
        ...d.alerts.rules,
        ...(s.alerts?.rules ?? {}),
        failedSignInBurst: {
          ...d.alerts.rules.failedSignInBurst,
          ...(s.alerts?.rules?.failedSignInBurst ?? {}),
        },
        bulkDeletion: { ...d.alerts.rules.bulkDeletion, ...(s.alerts?.rules?.bulkDeletion ?? {}) },
        bulkExport: { ...d.alerts.rules.bulkExport, ...(s.alerts?.rules?.bulkExport ?? {}) },
      },
    },
    weeklySummary: { ...d.weeklySummary, ...(s.weeklySummary ?? {}) },
    stream: { ...d.stream, ...(s.stream ?? {}) },
  };
  const parsed = auditSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

let cached: { at: number; value: AuditSettings } | null = null;

export async function getAuditSettings(fresh = false): Promise<AuditSettings> {
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached.value;
  const row = await prisma.systemConfig.findUnique({ where: { key: SETTINGS_KEY } });
  const value = merge(row?.value);
  cached = { at: Date.now(), value };
  return value;
}

/** Save settings; returns what changed (for the audit entry). */
export async function saveAuditSettings(
  next: AuditSettings,
  by: string
): Promise<{ before: AuditSettings; after: AuditSettings }> {
  const before = await getAuditSettings(true);
  const after = auditSettingsSchema.parse(next);
  await prisma.systemConfig.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, value: after, updatedBy: by },
    update: { value: after, updatedBy: by },
  });
  cached = { at: Date.now(), value: after };
  return { before, after };
}
