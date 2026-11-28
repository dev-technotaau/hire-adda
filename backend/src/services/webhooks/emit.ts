import crypto from 'crypto';
import { Role, WebhookDeliveryStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { isFeatureEnabled } from '../../config/feature-flags';
import { enqueueDelivery } from '../../jobs/webhook.queue';
import { KafkaTopics } from '../../kafka/topics';
import { envelope, eventSpec } from './catalog';
import { companyHasIntegrations } from './plan';
import {
  applicationData,
  candidateAccess,
  companyData,
  jobData,
  personRef,
  scopeOfCompany,
  serializeCandidate,
} from './payloads';

/**
 * Sending an event to the URLs that subscribe to it (11 Nov 2026).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Called where things happen: from `publishEvent` (kafka/producer.ts) for
 * the events the platform already announces, and directly by the services
 * for the rest (a job paused or reopened, a CV unlock…). It runs in the
 * process where the event happened, so a webhook doesn't depend on Kafka:
 * before v2 the Kafka consumer dispatched them, and an event Kafka didn't
 * take was never sent.
 *
 * An event goes to the subscribed URLs of its company (when the company is
 * on a plan that includes Webhooks & API and not restricted) and to staff
 * URLs that subscribe to it.
 * Each becomes a delivery row (the outbox: deliver.ts sends it and retries
 * it), then a queue job. Nobody subscribing costs nothing: a 30-second
 * index of who subscribes to what is checked before any query.
 */

interface EndpointIndex {
  at: number;
  /** Events some staff URL subscribes to */
  staff: Set<string>;
  /** Per company: the events its URLs subscribe to */
  companies: Map<string, Set<string>>;
  /** How many companies subscribe to each event */
  companyCount: Map<string, number>;
}

const INDEX_TTL_MS = 30_000;
let index: EndpointIndex | null = null;
let loading: Promise<EndpointIndex> | null = null;

/** Forget the index (an endpoint was added, changed or removed in this process). */
export function invalidateEndpointIndex(): void {
  index = null;
}

async function loadIndex(): Promise<EndpointIndex> {
  const rows = await prisma.webhookEndpoint.findMany({
    where: { isActive: true, staffDisabledAt: null, autoDisabledAt: null },
    select: { companyId: true, events: true, user: { select: { role: true } } },
  });
  const next: EndpointIndex = {
    at: Date.now(),
    staff: new Set(),
    companies: new Map(),
    companyCount: new Map(),
  };
  for (const row of rows) {
    if (row.companyId) {
      const set = next.companies.get(row.companyId) ?? new Set<string>();
      row.events.forEach((e) => set.add(e));
      next.companies.set(row.companyId, set);
    } else if (row.user?.role === Role.ADMIN || row.user?.role === Role.SUPER_ADMIN) {
      row.events.forEach((e) => next.staff.add(e));
    }
  }
  for (const events of next.companies.values()) {
    for (const e of events) next.companyCount.set(e, (next.companyCount.get(e) ?? 0) + 1);
  }
  return next;
}

async function endpointIndex(): Promise<EndpointIndex> {
  if (index && Date.now() - index.at < INDEX_TTL_MS) return index;
  if (!loading) {
    loading = loadIndex()
      .then((value) => {
        index = value;
        return value;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

/** Whether any URL might want the event (before working out its company). */
async function someoneWants(event: string): Promise<boolean> {
  if (!(await isFeatureEnabled('enableWebhooks'))) return false;
  const idx = await endpointIndex();
  return idx.staff.has(event) || (idx.companyCount.get(event) ?? 0) > 0;
}

export const newEventId = () => `evt_${crypto.randomBytes(12).toString('hex')}`;
export const newDeliveryId = () => `whd_${crypto.randomBytes(12).toString('hex')}`;

export interface EmitArgs {
  /** The company the event belongs to; null for a platform event */
  companyId: string | null;
  /** The message's data, built once, only when some URL receives the event */
  build: () => Promise<Record<string, unknown> | null>;
}

/** Send an event to every URL that subscribes to it. Never throws; returns how many deliveries. */
export async function emitWebhookEvent(event: string, args: EmitArgs): Promise<number> {
  try {
    const spec = eventSpec(event);
    if (!spec) {
      logger.warn(`Webhook event ${event} isn't in the catalogue: not sent`);
      return 0;
    }
    if (!(await isFeatureEnabled('enableWebhooks'))) return 0;
    const idx = await endpointIndex();
    const companyWants = Boolean(
      !spec.staffOnly && args.companyId && idx.companies.get(args.companyId)?.has(event)
    );
    const staffWants = idx.staff.has(event);
    if (!companyWants && !staffWants) return 0;

    let company: { id: string; name: string } | null = null;
    let companyOk = false;
    if (args.companyId) {
      const row = await prisma.companyProfile.findUnique({
        where: { id: args.companyId },
        select: { id: true, companyName: true, integrityStatus: true },
      });
      if (row) {
        company = { id: row.id, name: row.companyName };
        // A restricted company (an impostor) is sent nothing; the rest need a plan with Webhooks & API
        companyOk =
          companyWants &&
          row.integrityStatus !== 'RESTRICTED' &&
          (await companyHasIntegrations(row.id));
      }
    }
    const or = [
      ...(companyOk ? [{ companyId: args.companyId }] : []),
      ...(staffWants
        ? [{ companyId: null, user: { role: { in: [Role.ADMIN, Role.SUPER_ADMIN] } } }]
        : []),
    ];
    if (or.length === 0) return 0;
    const targets = await prisma.webhookEndpoint.findMany({
      where: {
        isActive: true,
        staffDisabledAt: null,
        autoDisabledAt: null,
        events: { has: event },
        OR: or,
      },
      select: { id: true, companyId: true },
    });
    if (targets.length === 0) return 0;

    const data = await args.build();
    if (!data) return 0;
    const eventId = newEventId();
    const createdAt = new Date();
    const payload = envelope({ eventId, event, createdAt, test: false, company, data });
    const rows = targets.map((t) => ({
      id: newDeliveryId(),
      webhookId: t.id,
      event,
      eventId,
      companyId: t.companyId ?? args.companyId ?? null,
      payload: payload as object,
      status: WebhookDeliveryStatus.PENDING,
      attempt: 0,
      success: false,
      nextAttemptAt: createdAt,
      createdAt,
    }));
    await prisma.webhookDelivery.createMany({ data: rows });
    for (const row of rows) {
      // Not queued: the minute sweep sends it
      await enqueueDelivery(row.id, 1).catch(() => undefined);
    }
    return rows.length;
  } catch (err) {
    logger.error('Webhook event not sent', {
      event,
      companyId: args.companyId,
      err: err instanceof Error ? err.message : err,
    });
    return 0;
  }
}

// ── The events, by what they're about ──────────────────────────────────

/** A job event: the job (and `extra`) as its company sees it. */
export async function emitJobEvent(
  event: string,
  jobId: string | null | undefined,
  extra: Record<string, unknown> = {}
): Promise<void> {
  if (!jobId || !(await someoneWants(event))) return;
  const job = await prisma.jobPost.findUnique({
    where: { id: jobId },
    select: { companyId: true },
  });
  if (!job) return;
  await emitWebhookEvent(event, {
    companyId: job.companyId,
    build: async () => (await jobData(jobId, extra))?.data ?? null,
  });
}

/** An application event: the application, its job and the candidate. */
export async function emitApplicationEvent(
  event: string,
  applicationId: string | null | undefined,
  extra: { previousStatus?: string | null } = {}
): Promise<void> {
  if (!applicationId || !(await someoneWants(event))) return;
  const app = await prisma.jobApplication.findUnique({
    where: { id: applicationId },
    select: { job: { select: { companyId: true } } },
  });
  if (!app) return;
  await emitWebhookEvent(event, {
    companyId: app.job.companyId,
    build: async () => (await applicationData(applicationId, extra))?.data ?? null,
  });
}

/** The company a person works in (owner or active member). */
async function companyOfUser(userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  const { findAccessibleCompany } = await import('../employer-context.service');
  const company = await findAccessibleCompany(userId, { id: true });
  return company?.id ?? null;
}

/** A company event: the company and `extra`. */
export async function emitCompanyEvent(
  event: string,
  companyId: string | null,
  extra: () => Promise<Record<string, unknown>> = async () => ({})
): Promise<void> {
  if (!companyId) return;
  await emitWebhookEvent(event, {
    companyId,
    build: async () => {
      const company = await companyData(companyId);
      return company ? { company, ...(await extra()) } : null;
    },
  });
}

/**
 * The company unlocked a candidate from the CV database. Sent once per
 * company and candidate: an unlimited plan unlocks without a record, so a
 * second look would otherwise announce it again.
 */
export async function emitCvUnlocked(args: {
  employerUserId: string;
  candidateUserId: string;
}): Promise<void> {
  try {
    if (!(await someoneWants('cv.unlocked'))) return;
    const companyId = await companyOfUser(args.employerUserId);
    if (!companyId) return;
    const first = await redis
      .set(`wh:cvu:${companyId}:${args.candidateUserId}`, '1', 'EX', 365 * 86400, 'NX')
      .catch(() => 'OK');
    if (first !== 'OK') return;
    await emitWebhookEvent('cv.unlocked', {
      companyId,
      build: async () => {
        const scope = await scopeOfCompany(companyId);
        if (!scope) return null;
        const profile = await prisma.candidateProfile.findUnique({
          where: { userId: args.candidateUserId },
          select: {
            id: true,
            userId: true,
            headline: true,
            currentRole: true,
            currentCompany: true,
            currentLocation: true,
            experienceYears: true,
            skills: true,
            phone: true,
            resume: true,
            user: { select: { firstName: true, lastName: true, email: true, mobileNumber: true } },
          },
        });
        if (!profile) return null;
        const access = await candidateAccess(scope, [profile.userId]);
        return {
          candidate: serializeCandidate(profile, access, null),
          unlockedBy: await personRef(args.employerUserId),
          unlockedAt: new Date().toISOString(),
        };
      },
    });
  } catch (err) {
    logger.warn('cv.unlocked webhook not sent', { err: err instanceof Error ? err.message : err });
  }
}

/** Hire Adda's Assisted Hiring team delivered profiles to the company. */
export async function emitAssistedHiringDelivered(args: {
  companyId: string | null;
  employerUserId: string;
  request: {
    id: string;
    reference: string | null;
    roleTitle: string | null;
    batch: number;
    /** Every role has its promised candidates now (27 Nov 2026) */
    complete?: boolean;
  };
  requestUrl: string;
  profiles: Array<{
    id: string;
    /** The role it is for (27 Nov 2026) */
    roleId?: string | null;
    role?: string | null;
    qualification?: string | null;
    currentCtc?: string | null;
    /** What Hire Adda did with them before putting them forward (27 Nov 2026) */
    screening?: string[];
    candidateName: string;
    candidateHeadline: string | null;
    candidateExperience: string | null;
    candidateLocation: string | null;
    currentCompany: string | null;
    candidateSkills: string[];
    noticePeriod: string | null;
    expectedCtc: string | null;
    candidateEmail: string | null;
    candidatePhone: string | null;
    notes: string | null;
  }>;
}): Promise<void> {
  try {
    if (!(await someoneWants('assisted_hiring.profiles_delivered'))) return;
    const companyId = args.companyId ?? (await companyOfUser(args.employerUserId));
    if (!companyId) return;
    await emitWebhookEvent('assisted_hiring.profiles_delivered', {
      companyId,
      build: async () => ({
        request: {
          id: args.request.id,
          reference: args.request.reference,
          roleTitle: args.request.roleTitle,
          batch: args.request.batch,
          // Added 27 Nov 2026: a request hires for one or more roles
          complete: args.request.complete ?? null,
          dashboardUrl: args.requestUrl,
        },
        // Delivered profiles come with their contact (the order paid for them)
        profiles: args.profiles.map((p) => ({
          id: p.id,
          role: p.roleId ? { id: p.roleId, title: p.role ?? null } : null,
          name: p.candidateName,
          headline: p.candidateHeadline,
          experience: p.candidateExperience,
          location: p.candidateLocation,
          currentCompany: p.currentCompany,
          skills: p.candidateSkills.slice(0, 30),
          noticePeriod: p.noticePeriod,
          qualification: p.qualification ?? null,
          currentCtc: p.currentCtc ?? null,
          screening: p.screening ?? [],
          expectedCtc: p.expectedCtc,
          contact:
            p.candidateEmail || p.candidatePhone
              ? { email: p.candidateEmail, phone: p.candidatePhone }
              : null,
          notes: p.notes,
        })),
        count: args.profiles.length,
      }),
    });
  } catch (err) {
    logger.warn('assisted_hiring.profiles_delivered webhook not sent', {
      err: err instanceof Error ? err.message : err,
    });
  }
}

// ── From the events the platform publishes (kafka/producer.ts) ─────────

type AnyData = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

async function emitVerification(event: string, d: AnyData): Promise<void> {
  if (!(await someoneWants(event))) return;
  const companyId = await companyOfUser(str(d.userId));
  await emitWebhookEvent(event, {
    companyId,
    build: async () => ({
      verification: {
        id: str(d.requestId),
        type: str(d.type),
        status: str(d.status) ?? (event === 'verification.approved' ? 'APPROVED' : 'REJECTED'),
        revoked: d.revoked === true,
      },
    }),
  });
}

const FROM_DOMAIN: Partial<Record<string, (d: AnyData) => Promise<void>>> = {
  [KafkaTopics.JOB_POSTED]: (d) => emitJobEvent('job.posted', str(d.jobId)),
  [KafkaTopics.JOB_UPDATED]: (d) => emitJobEvent('job.updated', str(d.jobId)),
  [KafkaTopics.JOB_CLOSED]: async (d) => {
    const reason = str(d.reason);
    await emitJobEvent('job.closed', str(d.jobId), { reason });
    if (reason === 'DEADLINE') await emitJobEvent('job.expired', str(d.jobId));
  },
  [KafkaTopics.APPLICATION_SUBMITTED]: (d) =>
    emitApplicationEvent('application.submitted', str(d.applicationId)),
  [KafkaTopics.APPLICATION_STATUS_CHANGED]: async (d) => {
    // The same stage again: nothing changed for the company
    if (str(d.previousStatus) && str(d.previousStatus) === str(d.status)) return;
    await emitApplicationEvent('application.status_changed', str(d.applicationId), {
      previousStatus: str(d.previousStatus),
    });
  },
  [KafkaTopics.PROFILE_UPDATED]: async (d) => {
    if (!(await someoneWants('candidate.profile_updated'))) return;
    await emitWebhookEvent('candidate.profile_updated', {
      companyId: null,
      build: async () => ({ candidate: { id: str(d.profileId), userId: str(d.userId) } }),
    });
  },
  [KafkaTopics.COMPANY_PROFILE_UPDATED]: async (d) => {
    if (!(await someoneWants('company.profile_updated'))) return;
    const companyId = str(d.profileId) ?? (await companyOfUser(str(d.userId)));
    await emitCompanyEvent('company.profile_updated', companyId, async () => ({
      updatedBy: await personRef(str(d.userId)),
    }));
  },
  [KafkaTopics.COMPANY_VERIFIED]: async (d) => {
    if (!(await someoneWants('company.verified'))) return;
    const companyId = str(d.companyId) ?? (await companyOfUser(str(d.userId)));
    await emitCompanyEvent('company.verified', companyId, async () => ({
      via: d.via === 'company_claim' ? 'COMPANY_CLAIM' : 'VERIFICATION',
    }));
  },
  [KafkaTopics.VERIFICATION_APPROVED]: (d) => emitVerification('verification.approved', d),
  [KafkaTopics.VERIFICATION_REJECTED]: (d) => emitVerification('verification.rejected', d),
};

/**
 * The webhook side of `publishEvent`: the events webhooks announce, sent
 * from here whether or not Kafka takes the event. Fire-and-forget.
 */
export function emitFromDomainEvent(eventType: string, data: unknown): void {
  const handler = FROM_DOMAIN[eventType];
  if (!handler || !data || typeof data !== 'object') return;
  void handler(data as AnyData).catch((err) =>
    logger.warn('Webhook event from a platform event not sent', {
      eventType,
      err: err instanceof Error ? err.message : err,
    })
  );
}
