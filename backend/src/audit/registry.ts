import logger from '../config/logger';
import { AUDIT_ACTIONS } from './registry-actions';

/**
 * The audit action registry (6 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every action the platform writes to the audit trail, with its category,
 * severity and label (registry-actions.ts). The category decides how long an
 * entry is kept; the audit page's filters and the action catalogue
 * (docs/audit-action-catalogue.md) come from here; a test fails when code
 * writes an action that isn't registered.
 *
 * Retention (owner decision, 6 Nov 2026): security, admin and finance 8 years
 * (GST record-keeping), user actions 3 years, reads 1 year. The months are
 * defaults: Settings can change them, and a legal hold keeps entries longer.
 */

export type AuditCategory = 'SECURITY' | 'ADMIN' | 'FINANCE' | 'USER' | 'READ';
export type AuditSeverity = 'INFO' | 'NOTICE' | 'WARNING' | 'CRITICAL';
/** LONG 8 years, STANDARD 3, SHORT 1 (by default) */
export type RetentionClass = 'LONG' | 'STANDARD' | 'SHORT';

export const AUDIT_CATEGORIES: AuditCategory[] = ['SECURITY', 'ADMIN', 'FINANCE', 'USER', 'READ'];
export const AUDIT_SEVERITIES: AuditSeverity[] = ['INFO', 'NOTICE', 'WARNING', 'CRITICAL'];

export const RETENTION_OF: Record<AuditCategory, RetentionClass> = {
  SECURITY: 'LONG',
  ADMIN: 'LONG',
  FINANCE: 'LONG',
  USER: 'STANDARD',
  READ: 'SHORT',
};

export const DEFAULT_RETENTION_MONTHS: Record<RetentionClass, number> = {
  LONG: 96,
  STANDARD: 36,
  SHORT: 12,
};

export const CATEGORY_LABELS: Record<AuditCategory, string> = {
  SECURITY: 'Security',
  ADMIN: 'Admin',
  FINANCE: 'Finance',
  USER: 'User actions',
  READ: 'Data access',
};

/** One registered action. */
export interface AuditActionDef {
  category: AuditCategory;
  severity: AuditSeverity;
  /** Shown on the audit page; the name in words when not given */
  label?: string;
  description?: string;
}

export interface AuditActionInfo extends Required<Omit<AuditActionDef, 'description'>> {
  action: string;
  description: string | null;
  retention: RetentionClass;
  registered: boolean;
}

/** `ADMIN_EMAIL_CHANGED` → "Admin email changed". */
export function actionLabel(action: string): string {
  const words = action.toLowerCase().split('_').filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A first guess for an action no one registered, so it is still kept as long as it should be. */
function guessCategory(action: string): AuditCategory {
  if (/^(VIEW|READ)_|_VIEWED$|DOWNLOAD/.test(action)) return 'READ';
  if (/AUTH|LOGIN|SIGN_IN|PASSWORD|MFA|SESSION|PERMISSION|ROLE|CONSENT/.test(action)) {
    return 'SECURITY';
  }
  if (/BILLING|ORDER|REFUND|INVOICE|PAYMENT|SUBSCRIPTION|COUPON|ENTITLEMENT|PLAN/.test(action)) {
    return 'FINANCE';
  }
  return 'ADMIN';
}

const warned = new Set<string>();

/** What the registry says about an action (a guess, logged once, when it isn't registered). */
export function auditAction(action: string): AuditActionInfo {
  const def = AUDIT_ACTIONS[action];
  if (!def && !warned.has(action)) {
    warned.add(action);
    logger.warn(`Audit action ${action} is not in the registry (audit/registry-actions.ts)`);
  }
  const category = def?.category ?? guessCategory(action);
  return {
    action,
    category,
    severity: def?.severity ?? 'INFO',
    label: def?.label ?? actionLabel(action),
    description: def?.description ?? null,
    retention: RETENTION_OF[category],
    registered: Boolean(def),
  };
}

/** Every registered action, for the audit page's filters and the catalogue. */
export function listAuditActions(): AuditActionInfo[] {
  return Object.keys(AUDIT_ACTIONS)
    .sort()
    .map((action) => auditAction(action));
}

/** A name that can be an action: what the audit page's filter accepts. */
export const ACTION_NAME = /^[A-Z][A-Z0-9_]{1,99}$/;
/** A name that can be an entity type. */
export const ENTITY_NAME = /^[A-Za-z][A-Za-z0-9_]{0,99}$/;
