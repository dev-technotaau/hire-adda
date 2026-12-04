import { AlertFrequency, type JobAlert, type Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../exceptions';
import { STAGE_FEATURES } from '../config/stage-features';
import { stageSearchContext, stageSearchFilters } from './stage-insights.service';
import { stageFeatureOn } from './stage-settings.service';
import { benefitPicks } from './job-benefit-filter';

/**
 * Candidate Premium's stage alerts
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md H1–H3 (Premium) and §9.1
 * ("Stage alerts"): an alert when a walk-in drive opens near them, when a job
 * that takes their notice period is posted, and when a new job is open to
 * their degree, field of study or batch.
 *
 * Each is a job alert of their own (JobAlert, frequency INSTANT), so it reads
 * imported jobs as well as employers' own (per-job matching never runs for
 * imported jobs) and goes through the alerts' channels, quiet hours and
 * limits: no new message type, so no new WhatsApp template. Its filters keep
 * "mine" markers (nearMine, noticeMine, openToMe, roleMine) that are read
 * from their profile each time it runs, so a new city, notice period or
 * degree applies at once. `stageAlert` names the kind. Without the plan the
 * alerts stay but don't run (job-alert.service), and come back with it.
 */

export const STAGE_ALERTS_FEATURE = STAGE_FEATURES.stageAlerts;

export const STAGE_ALERT_KINDS = ['WALK_IN', 'NOTICE', 'ELIGIBLE'] as const;
export type StageAlertKind = (typeof STAGE_ALERT_KINDS)[number];

const NAMES: Record<StageAlertKind, string> = {
  WALK_IN: 'Walk-in drives near you',
  NOTICE: 'Jobs that take your notice period',
  ELIGIBLE: 'Jobs open to your degree and batch',
};

/** The filters a stage alert keeps: markers read from the profile at each run. */
const FILTERS: Record<StageAlertKind, Record<string, string>> = {
  WALK_IN: { stageAlert: 'WALK_IN', walkInUpcoming: 'true', nearMine: 'true', sortBy: 'distance' },
  NOTICE: { stageAlert: 'NOTICE', noticeMine: 'true', roleMine: 'true' },
  ELIGIBLE: { stageAlert: 'ELIGIBLE', openToMe: 'true', roleMine: 'true' },
};

export function stageAlertKindOf(filters: unknown): StageAlertKind | null {
  const kind =
    filters && typeof filters === 'object' ? (filters as Record<string, unknown>).stageAlert : null;
  return typeof kind === 'string' && (STAGE_ALERT_KINDS as readonly string[]).includes(kind)
    ? (kind as StageAlertKind)
    : null;
}

/**
 * Alert filters that make an alert a stage alert, whoever saved it: an alert
 * of walk-ins not yet over, of jobs that take their notice period, or of jobs
 * open to their degree or batch is Candidate Premium's, also when saved from
 * a search with those filters (the search itself is free).
 */
const PREMIUM_ALERT_MARKERS = ['stageAlert', 'walkInUpcoming', 'noticeMine', 'openToMe'];

export function usesStageAlertFilters(filters: unknown): boolean {
  if (!filters || typeof filters !== 'object') return false;
  const f = filters as Record<string, unknown>;
  return PREMIUM_ALERT_MARKERS.some(
    (k) => f[k] !== undefined && f[k] !== null && f[k] !== '' && f[k] !== 'false' && f[k] !== false
  );
}

/** A free account can't save an alert with the stage alerts' filters. */
export async function assertAlertFiltersAllowed(userId: string, filters: unknown): Promise<void> {
  if (usesStageAlertFilters(filters) && !(await entitled(userId))) {
    throw new AppError(
      'Alerts for walk-ins near you, jobs that take your notice period and jobs open to your degree or batch come with Candidate Premium',
      403,
      'PLAN_REQUIRED'
    );
  }
}

async function entitled(userId: string): Promise<boolean> {
  const { getUsersWithFeature } = await import('./entitlement.service');
  const holders = await getUsersWithFeature([userId], STAGE_ALERTS_FEATURE).catch(
    () => new Set<string>()
  );
  return holders.has(userId);
}

export interface StageAlertsState {
  /** Stage alerts switched on (Settings); off, they wait and can't be turned on */
  enabled: boolean;
  /** They hold Candidate Premium's stage alerts */
  entitled: boolean;
  kinds: Array<{
    kind: StageAlertKind;
    name: string;
    on: boolean;
    /** What the profile needs before it can run, when it can't */
    needs: string | null;
    alertId: string | null;
  }>;
}

/** What each stage alert needs from the profile */
async function needsOf(userId: string): Promise<Record<StageAlertKind, string | null>> {
  const ctx = await stageSearchContext(userId);
  return {
    WALK_IN: ctx?.near || ctx?.city ? null : 'Add your city',
    NOTICE: ctx?.notice ? null : 'Add your notice period',
    ELIGIBLE:
      ctx?.eligibility.batch || ctx?.eligibility.degrees?.length
        ? null
        : 'Add your degree and year of passing',
  };
}

async function stageAlerts(userId: string): Promise<Map<StageAlertKind, JobAlert>> {
  const rows = await prisma.jobAlert.findMany({ where: { userId } });
  const out = new Map<StageAlertKind, JobAlert>();
  for (const row of rows) {
    const kind = stageAlertKindOf(row.filters);
    if (kind && !out.has(kind)) out.set(kind, row);
  }
  return out;
}

export async function stageAlertsState(userId: string): Promise<StageAlertsState> {
  const [isEntitled, existing, needs, enabled] = await Promise.all([
    entitled(userId),
    stageAlerts(userId),
    needsOf(userId),
    stageFeatureOn('stageAlerts'),
  ]);
  return {
    enabled,
    entitled: isEntitled,
    kinds: STAGE_ALERT_KINDS.map((kind) => {
      const row = existing.get(kind);
      return {
        kind,
        name: NAMES[kind],
        on: Boolean(row?.isActive && row.frequency !== AlertFrequency.OFF),
        needs: needs[kind],
        alertId: row?.id ?? null,
      };
    }),
  };
}

/**
 * Turn the stage alerts on and off: `on` are kept or made (INSTANT), the
 * others paused (never deleted here: the candidate deletes an alert on the
 * Job Alerts page). Needs the plan to turn one on; turning off always works.
 */
export async function setStageAlerts(
  userId: string,
  on: StageAlertKind[]
): Promise<StageAlertsState> {
  const wanted = new Set(on);
  if (wanted.size > 0 && !(await stageFeatureOn('stageAlerts'))) {
    throw new AppError('Stage alerts are switched off for now', 409, 'FEATURE_OFF');
  }
  if (wanted.size > 0 && !(await entitled(userId))) {
    throw new AppError('Stage alerts come with Candidate Premium', 403, 'PLAN_REQUIRED');
  }
  const existing = await stageAlerts(userId);
  for (const kind of STAGE_ALERT_KINDS) {
    const row = existing.get(kind);
    if (wanted.has(kind)) {
      if (row) {
        await prisma.jobAlert.update({
          where: { id: row.id },
          data: {
            isActive: true,
            frequency: AlertFrequency.INSTANT,
            filters: FILTERS[kind] as Prisma.InputJsonValue,
          },
        });
      } else {
        // Their own alerts' limit doesn't count these: they come with the plan
        await prisma.jobAlert.create({
          data: {
            userId,
            name: NAMES[kind],
            filters: FILTERS[kind] as Prisma.InputJsonValue,
            frequency: AlertFrequency.INSTANT,
          },
        });
      }
    } else if (row?.isActive) {
      await prisma.jobAlert.update({ where: { id: row.id }, data: { isActive: false } });
    }
  }
  return stageAlertsState(userId);
}

/**
 * An alert's filters as the job search reads them: the career-stage filters
 * and "mine" markers resolved from its owner's profile. Null: a stage alert
 * whose owner no longer holds the plan (it waits, and runs again with it).
 */
export async function alertSearchFilters(alert: {
  userId: string;
  filters: unknown;
}): Promise<Record<string, unknown> | null> {
  const filters = (alert.filters ?? {}) as Record<string, unknown>;
  const kind = stageAlertKindOf(filters);
  if (usesStageAlertFilters(filters)) {
    // Switched off, or off the plan: it waits
    if (!(await stageFeatureOn('stageAlerts')) || !(await entitled(alert.userId))) return null;
  }
  const stage = await stageSearchFilters(filters, alert.userId);
  // A stage alert runs only with what makes it one: without their notice
  // period, degree or place it would send every job in their role
  if (kind === 'NOTICE' && !stage.noticeWithin) return null;
  if (
    kind === 'ELIGIBLE' &&
    !(stage.openTo?.batch || stage.openTo?.degrees?.length || stage.openTo?.branches?.length)
  ) {
    return null;
  }
  if (kind === 'WALK_IN' && !(stage.latitude !== undefined || stage.location)) return null;
  // "My benefits" (28 Nov 2026, D12): the owner's list as it is when the alert runs
  const benefits =
    filters.benefitsMine === 'true' || filters.benefitsMine === true
      ? await benefitPicks(filters.benefits, alert.userId)
      : undefined;
  return { ...filters, ...stage, ...(benefits ? { benefits } : {}) };
}
