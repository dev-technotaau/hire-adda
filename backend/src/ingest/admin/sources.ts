import crypto from 'crypto';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import {
  ExternalJobState,
  IngestOperation,
  IngestTrigger,
  JobBoardStatus,
  JobPublishMode,
  JobRouteStatus,
  JobSourceCategory,
  JobSourceKind,
  JobSourceLegalBasis,
  JobSourceMedium,
  JobSourceStatus,
  Prisma,
  type JobSource,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { encryptField, isEncryptionEnabled } from '../../utils/encryption';
import { detectJobBoard } from '../discovery/ats-fingerprints';
import { allConnectors, connectorFor, legalGate, usesBoards } from '../connectors/registry';
import { ingestHttp } from '../http/client';
import { crawlAs } from '../http/crawl-context';
import {
  expiryAgeConflict,
  mergedExpiry,
  sourcePolicyPatchSchema,
  type SourcePolicyPatch,
} from '../policy/source-policy';
import { fieldPolicyPatchSchema } from '../policy/field-policy';
import { getGlobalSettings } from '../policy/global-settings';
import { decryptCredentials, loadSource, policiesFor } from '../runner/context';
import { FEW_RUNS } from '../queues';
import { createRun, ensureOperations } from '../scheduler/operations';
import {
  activateSource,
  logActivation,
  markForActivation,
  unmarkForActivation,
} from '../activation';
import {
  ExternalCloseReason,
  SoftHideReason,
  purgeRecords,
  restoreSoftHidden,
  softHide,
} from '../persist/lifecycle';
import { trimSourceToCap } from './settings';
import { resyncSourceJobs } from '../search-resync';
import { processInbound } from '../items';
import { inboundJobSchema, toInboundJob } from '../inbound-schema';
import { serialiseRun } from './util';

/**
 * Routes and sources in the console (free-routes §3.13; master §9.2)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A source is added under a route with a medium, its connection (endpoint,
 * credentials, field map), its legal basis and licence (required), and its
 * policies; it takes its route's publish mode (D28). Job-board hosts are
 * refused anywhere in its configuration (rule L2). Credentials are write-only
 * and encrypted, and refused when field encryption isn't configured. A source
 * goes ACTIVE only after its connection test and a dry run pass.
 */

const keySchema = z
  .string()
  .trim()
  .min(2)
  .max(60)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'lower-case letters, digits and hyphens');

export const routeCreateSchema = z.object({
  key: keySchema,
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).optional(),
  legalBasis: z.nativeEnum(JobSourceLegalBasis),
  category: z.nativeEnum(JobSourceCategory).optional(),
  publishMode: z.nativeEnum(JobPublishMode).optional(),
  defaults: sourcePolicyPatchSchema.optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export const routeUpdateSchema = routeCreateSchema
  .omit({ key: true })
  .partial()
  .extend({ category: z.nativeEnum(JobSourceCategory).nullable().optional() });

export const sourceCreateSchema = z.object({
  routeId: z.string().uuid(),
  key: keySchema,
  displayName: z.string().trim().min(2).max(120),
  kind: z.nativeEnum(JobSourceKind),
  medium: z.nativeEnum(JobSourceMedium),
  category: z.nativeEnum(JobSourceCategory),
  legalBasis: z.nativeEnum(JobSourceLegalBasis),
  licenceRef: z.string().trim().max(500).optional(),
  licenceNotes: z.string().trim().max(5000).optional(),
  licenceStartsAt: z.string().datetime().optional(),
  licenceEndsAt: z.string().datetime().optional(),
  publishMode: z.nativeEnum(JobPublishMode).nullable().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  policy: sourcePolicyPatchSchema.optional(),
});
export const sourceUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(120).optional(),
  routeId: z.string().uuid().optional(),
  category: z.nativeEnum(JobSourceCategory).optional(),
  publishMode: z.nativeEnum(JobPublishMode).nullable().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  policy: sourcePolicyPatchSchema.optional(),
});
export const licenceUpdateSchema = z.object({
  legalBasis: z.nativeEnum(JobSourceLegalBasis).optional(),
  licenceRef: z.string().trim().max(500).nullable().optional(),
  licenceNotes: z.string().trim().max(5000).nullable().optional(),
  licenceStartsAt: z.string().datetime().nullable().optional(),
  licenceEndsAt: z.string().datetime().nullable().optional(),
});
export const credentialsSchema = z.object({
  credentials: z.record(z.string().max(60), z.string().max(5000)),
});
export const fieldPolicyUpdateSchema = z.object({ fields: fieldPolicyPatchSchema });

/** Every URL-looking string in a config, for the job-board refusal. */
function urlsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value) || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(value)) out.push(value);
  } else if (Array.isArray(value)) value.forEach((v) => urlsIn(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => urlsIn(v, out));
  return out;
}

/** Rule L2: no job board anywhere in a source's configuration. */
function assertNoJobBoard(config: unknown): void {
  for (const url of urlsIn(config)) {
    const board = detectJobBoard(url.startsWith('http') ? url : `https://${url}`);
    if (board) {
      throw new AppError(
        `${board} is a job board: its listings are never a source (rule L2)`,
        400,
        'JOB_BOARD_HOST'
      );
    }
  }
}

/** Validate a kind's config against its connector's schema. */
function validateConfig(
  kind: JobSourceKind,
  medium: JobSourceMedium,
  config: Record<string, unknown>
): Record<string, unknown> {
  const connector = connectorFor(kind);
  if (!connector.mediums.includes(medium)) {
    throw new AppError(
      `${connector.label} reads ${connector.mediums.join(' or ')}, not ${medium}`,
      400,
      'MEDIUM_MISMATCH'
    );
  }
  const parsed = connector.configSchema.safeParse(config);
  if (!parsed.success) {
    throw new AppError(
      `Configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`,
      400,
      'CONFIG_INVALID'
    );
  }
  assertNoJobBoard(parsed.data);
  return parsed.data;
}

// ── Age settings ───────────────────────────────────────────────────────

/** A save that sets either age: "Admit jobs posted within" or "Close at the latest after". */
function setsAge(patch: SourcePolicyPatch | undefined): boolean {
  return patch?.expiry?.maxAgeDays !== undefined || patch?.expiry?.hardMaxAgeDays !== undefined;
}

/**
 * Refuses age settings that would publish jobs only to close them again
 * (expiryAgeConflict), for each source the saved settings reach: a route's
 * sources (or, with none yet, its category, else every category), or the
 * source being saved under its route's defaults.
 */
async function assertAgeSettings(args: {
  /** Null for a route not created yet */
  routeId: string | null;
  routeCategory: JobSourceCategory | null;
  routeDefaults: unknown;
  source?: { category: JobSourceCategory; policy: unknown };
}): Promise<void> {
  const refuse = (message: string) => {
    throw new AppError(message, 400, 'POLICY_AGE_CONFLICT');
  };
  if (args.source) {
    const conflict = expiryAgeConflict(
      mergedExpiry(args.source.category, args.routeDefaults, args.source.policy)
    );
    if (conflict) refuse(conflict);
    return;
  }
  const sources = args.routeId
    ? await prisma.jobSource.findMany({
        where: { routeId: args.routeId, status: { not: JobSourceStatus.REMOVED } },
        select: { displayName: true, category: true, policy: true },
      })
    : [];
  for (const s of sources) {
    const conflict = expiryAgeConflict(mergedExpiry(s.category, args.routeDefaults, s.policy));
    if (conflict) refuse(`${s.displayName}: ${conflict}`);
  }
  if (sources.length > 0) return;
  const categories = args.routeCategory ? [args.routeCategory] : Object.values(JobSourceCategory);
  for (const category of categories) {
    const conflict = expiryAgeConflict(mergedExpiry(category, args.routeDefaults, {}));
    if (conflict) refuse(conflict);
  }
}

// ── Routes ─────────────────────────────────────────────────────────────

export async function createRoute(input: z.infer<typeof routeCreateSchema>, actorId: string) {
  if (setsAge(input.defaults)) {
    await assertAgeSettings({
      routeId: null,
      routeCategory: input.category ?? null,
      routeDefaults: input.defaults,
    });
  }
  const settings = await getGlobalSettings();
  return prisma.jobRoute.create({
    data: {
      key:
        input.key.toUpperCase().startsWith('R') && /^R\d$/i.test(input.key)
          ? input.key.toUpperCase()
          : input.key,
      name: input.name,
      description: input.description ?? null,
      legalBasis: input.legalBasis,
      category: input.category ?? null,
      // D28: a route the super-admin adds starts REVIEW_FIRST unless set otherwise.
      publishMode: input.publishMode ?? settings.newRouteDefaults.publishMode,
      defaults: (input.defaults ?? {}) as Prisma.InputJsonValue,
      sortOrder: input.sortOrder ?? 100,
      createdBy: actorId,
      updatedBy: actorId,
    },
  });
}

export async function updateRoute(
  id: string,
  input: z.infer<typeof routeUpdateSchema>,
  actorId: string
) {
  if (setsAge(input.defaults)) {
    const current = await prisma.jobRoute.findUnique({
      where: { id },
      select: { category: true },
    });
    if (!current) throw new AppError('Route not found', 404);
    await assertAgeSettings({
      routeId: id,
      routeCategory: input.category !== undefined ? input.category : current.category,
      routeDefaults: input.defaults,
    });
  }
  const route = await prisma.jobRoute.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.legalBasis !== undefined ? { legalBasis: input.legalBasis } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.publishMode !== undefined ? { publishMode: input.publishMode } : {}),
      ...(input.defaults !== undefined
        ? { defaults: input.defaults as Prisma.InputJsonValue }
        : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      updatedBy: actorId,
    },
  });
  if (input.defaults !== undefined) {
    const sources = await prisma.jobSource.findMany({
      where: { routeId: id },
      select: { id: true },
    });
    for (const s of sources) {
      await trimSourceToCap(s.id, actorId);
      await resyncSourceJobs(s.id);
    }
  }
  return route;
}

export async function deleteRoute(id: string): Promise<void> {
  const sources = await prisma.jobSource.count({
    where: { routeId: id, status: { not: JobSourceStatus.REMOVED } },
  });
  if (sources > 0) throw new AppError('Remove or move its sources first', 409, 'ROUTE_HAS_SOURCES');
  const removed = await prisma.jobSource.count({ where: { routeId: id } });
  if (removed > 0) {
    // Removed sources keep their history under the route: archive it instead.
    await prisma.jobRoute.update({
      where: { id },
      data: { status: JobRouteStatus.PAUSED, pauseReason: 'Removed' },
    });
    return;
  }
  await prisma.jobRoute.delete({ where: { id } });
}

/** Pause a route: every source, board and operation under it stops at the next dispatch. */
export async function setRoutePaused(
  id: string,
  paused: boolean,
  actorId: string,
  reason?: string
) {
  return prisma.jobRoute.update({
    where: { id },
    data: paused
      ? {
          status: JobRouteStatus.PAUSED,
          pausedAt: new Date(),
          pausedBy: actorId,
          pauseReason: reason ?? null,
        }
      : { status: JobRouteStatus.ACTIVE, pausedAt: null, pausedBy: null, pauseReason: null },
  });
}

// ── Sources ────────────────────────────────────────────────────────────

export async function createSource(input: z.infer<typeof sourceCreateSchema>, actorId: string) {
  const route = await prisma.jobRoute.findUnique({ where: { id: input.routeId } });
  if (!route) throw new AppError('Route not found', 404);
  if (setsAge(input.policy)) {
    await assertAgeSettings({
      routeId: route.id,
      routeCategory: route.category,
      routeDefaults: route.defaults,
      source: { category: input.category, policy: input.policy },
    });
  }
  const config = validateConfig(input.kind, input.medium, input.config);
  if (
    input.legalBasis !== JobSourceLegalBasis.PUBLIC_CAREERS_API &&
    input.legalBasis !== JobSourceLegalBasis.OFFICIAL_NOTICE &&
    !input.licenceRef
  ) {
    throw new AppError(
      'Record the licence or agreement this source runs under (licence reference)',
      400,
      'LICENCE_REQUIRED'
    );
  }
  const settings = await getGlobalSettings();
  try {
    const source = await prisma.jobSource.create({
      data: {
        routeId: input.routeId,
        key: input.key,
        displayName: input.displayName,
        kind: input.kind,
        medium: input.medium,
        category: input.category,
        legalBasis: input.legalBasis,
        licenceRef: input.licenceRef ?? null,
        licenceNotes: input.licenceNotes ?? null,
        licenceStartsAt: input.licenceStartsAt ? new Date(input.licenceStartsAt) : null,
        licenceEndsAt: input.licenceEndsAt ? new Date(input.licenceEndsAt) : null,
        publishMode:
          input.publishMode === undefined
            ? settings.newSourceDefaults.publishMode
            : input.publishMode,
        config: config as Prisma.InputJsonValue,
        policy: (input.policy ?? {}) as Prisma.InputJsonValue,
        status: JobSourceStatus.DRAFT,
        createdBy: actorId,
        updatedBy: actorId,
      },
    });
    await ensureOperations(source);
    return source;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError('A source with this key already exists', 409, 'SOURCE_KEY_TAKEN');
    }
    throw err;
  }
}

export async function updateSource(
  id: string,
  input: z.infer<typeof sourceUpdateSchema>,
  actorId: string
) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (setsAge(input.policy)) {
    const route = await prisma.jobRoute.findUnique({
      where: { id: input.routeId ?? source.routeId },
      select: { id: true, category: true, defaults: true },
    });
    if (!route) throw new AppError('Route not found', 404);
    await assertAgeSettings({
      routeId: route.id,
      routeCategory: route.category,
      routeDefaults: route.defaults,
      source: { category: input.category ?? source.category, policy: input.policy },
    });
  }
  const config = input.config
    ? validateConfig(source.kind, source.medium, input.config)
    : undefined;
  const updated = await prisma.jobSource.update({
    where: { id },
    data: {
      ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      ...(input.routeId !== undefined ? { routeId: input.routeId } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.publishMode !== undefined ? { publishMode: input.publishMode } : {}),
      ...(config !== undefined ? { config: config as Prisma.InputJsonValue } : {}),
      ...(input.policy !== undefined ? { policy: input.policy as Prisma.InputJsonValue } : {}),
      updatedBy: actorId,
    },
  });
  if (config !== undefined) await ensureOperations(updated);
  // A lower live cap takes the excess off the site at once; a new weight or
  // surfaces reach the jobs' search documents.
  if (input.policy !== undefined) {
    await trimSourceToCap(id, actorId);
    await resyncSourceJobs(id);
  }
  return updated;
}

export async function updateLicence(
  id: string,
  input: z.infer<typeof licenceUpdateSchema>,
  actorId: string
) {
  const updated = await prisma.jobSource.update({
    where: { id },
    data: {
      ...(input.legalBasis !== undefined ? { legalBasis: input.legalBasis } : {}),
      ...(input.licenceRef !== undefined ? { licenceRef: input.licenceRef } : {}),
      ...(input.licenceNotes !== undefined ? { licenceNotes: input.licenceNotes } : {}),
      ...(input.licenceStartsAt !== undefined
        ? { licenceStartsAt: input.licenceStartsAt ? new Date(input.licenceStartsAt) : null }
        : {}),
      ...(input.licenceEndsAt !== undefined
        ? { licenceEndsAt: input.licenceEndsAt ? new Date(input.licenceEndsAt) : null }
        : {}),
      updatedBy: actorId,
    },
  });
  // The legal basis caps what the jobs may do (surfaces, alerts).
  if (input.legalBasis !== undefined) await resyncSourceJobs(id);
  return updated;
}

/** Store credentials (write-only, encrypted). Refused without field encryption. */
export async function setCredentials(
  id: string,
  credentials: Record<string, string>,
  actorId: string
) {
  if (!isEncryptionEnabled()) {
    throw new AppError(
      'Field encryption is not configured (FIELD_ENCRYPTION_KEY): credentials cannot be stored',
      503,
      'ENCRYPTION_UNAVAILABLE'
    );
  }
  const cleaned = Object.fromEntries(Object.entries(credentials).filter(([, v]) => v !== ''));
  await prisma.jobSource.update({
    where: { id },
    data: {
      credentialsEnc: Object.keys(cleaned).length ? encryptField(JSON.stringify(cleaned)) : null,
      credentialsUpdatedAt: new Date(),
      updatedBy: actorId,
    },
  });
  return {
    configured: Object.keys(cleaned).length > 0,
    keys: Object.keys(cleaned),
    updatedAt: new Date(),
  };
}

/** Issue (or rotate) a push partner's key: shown once, stored as a hash. */
export async function issuePushKey(
  id: string,
  actorId: string,
  opts: { ipAllowList?: string[]; rateLimitPerMin?: number | null } = {}
) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (source.medium !== JobSourceMedium.PUSH_API) {
    throw new AppError('Only a push source has a partner key', 400);
  }
  const key = `ha_push_${crypto.randomBytes(24).toString('base64url')}`;
  await prisma.jobSource.update({
    where: { id },
    data: {
      pushKeyHash: crypto.createHash('sha256').update(key).digest('hex'),
      pushKeyPrefix: key.slice(0, 14),
      pushKeyCreatedAt: new Date(),
      ...(opts.ipAllowList ? { pushIpAllowList: opts.ipAllowList } : {}),
      ...(opts.rateLimitPerMin !== undefined ? { pushRateLimitPerMin: opts.rateLimitPerMin } : {}),
      updatedBy: actorId,
    },
  });
  return { key, prefix: key.slice(0, 14) };
}

export async function setFieldPolicy(
  scope: { sourceId?: string; routeId?: string },
  fields: Record<string, unknown>,
  actorId: string
) {
  const parsed = fieldPolicyPatchSchema.parse(fields);
  const where = scope.sourceId ? { sourceId: scope.sourceId } : { routeId: scope.routeId! };
  return prisma.jobFieldPolicy.upsert({
    where: where as Prisma.JobFieldPolicyWhereUniqueInput,
    create: { ...where, fields: parsed as Prisma.InputJsonValue, updatedBy: actorId },
    update: { fields: parsed as Prisma.InputJsonValue, updatedBy: actorId },
  });
}

/** Test a source's connection (a board for multi-board kinds). */
export async function testConnection(id: string, boardKey?: string) {
  const source = await loadSource(id);
  if (!source) throw new AppError('Source not found', 404);
  const gate = legalGate(source);
  if (gate) return { ok: false, message: gate };
  const connector = connectorFor(source.kind);
  const workDir = path.join(os.tmpdir(), 'ingest', `test-${id}-${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });
  try {
    const board = boardKey
      ? {
          id: 'test',
          boardKey,
          etag: null,
          lastModified: null,
          careersUrl: null,
          primaryDomain: null,
          displayName: null,
        }
      : null;
    const credentials = decryptCredentials(source.credentialsEnc);
    const result = await crawlAs(
      {
        purpose: 'test',
        person: true,
        source: source.key,
        secrets: Object.values(credentials ?? {}).filter((v): v is string => Boolean(v)),
      },
      () =>
        connector.testConnection({
          info: {
            sourceId: source.id,
            sourceKey: source.key,
            kind: source.kind,
            medium: source.medium,
            config: (source.config ?? {}) as Record<string, unknown>,
            credentials,
            board,
          },
          http: ingestHttp,
          log: () => {},
          issue: () => {},
          observe: () => {},
          conditional: { etag: null, lastModified: null, set: () => {}, notModified: () => {} },
          workDir,
        })
    );
    if (result.ok && source.status === JobSourceStatus.DRAFT) {
      await prisma.jobSource.update({ where: { id }, data: { status: JobSourceStatus.TESTING } });
    }
    return result;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * The boards a dry run of a multi-board source reads: up to three that are
 * not opted out or dead (active ones first), so a new source can pass one
 * before any of its boards is approved: a dry run publishes nothing.
 */
async function dryRunBoards(sourceId: string) {
  return (
    await prisma.jobSourceBoard.findMany({
      where: {
        sourceId,
        status: {
          in: [
            JobBoardStatus.ACTIVE,
            JobBoardStatus.PAUSED,
            JobBoardStatus.NOTICE_PERIOD,
            JobBoardStatus.CANDIDATE,
          ],
        },
      },
      select: { id: true, status: true, lastIndiaCount: true, legalBasis: true, consentAt: true },
      take: 200,
    })
  )
    .sort(
      (a, b) =>
        Number(b.status === JobBoardStatus.ACTIVE) - Number(a.status === JobBoardStatus.ACTIVE) ||
        (b.lastIndiaCount ?? 0) - (a.lastIndiaCount ?? 0)
    )
    .slice(0, 3);
}

/** Queue a run of a source (Run now, dry run, backfill, discovery…). */
export async function runSource(
  id: string,
  args: {
    operation?: IngestOperation;
    boardId?: string | null;
    dryRun?: boolean;
    itemLimit?: number | null;
    backfill?: boolean;
    /** Part of a bulk action, so nobody is waiting for these runs. */
    background?: boolean;
  },
  actorId: string
) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  const operation = args.operation ?? IngestOperation.FETCH_NEW;
  if (
    usesBoards(source) &&
    (operation === IngestOperation.FETCH_NEW || operation === IngestOperation.REFRESH) &&
    !args.boardId
  ) {
    // Run now on a multi-board source: every active board, each its own run.
    const boards = args.dryRun
      ? await dryRunBoards(id)
      : await prisma.jobSourceBoard.findMany({
          where: { sourceId: id, status: JobBoardStatus.ACTIVE },
          select: { id: true },
        });
    if (boards.length === 0) {
      throw new AppError(
        args.dryRun ? 'Add or discover a board first, then dry-run it' : 'No active boards to run',
        400,
        'NO_BOARDS'
      );
    }
    const targets = boards.slice(0, 500);
    const background = args.background || targets.length > FEW_RUNS;
    const runIds: string[] = [];
    for (const b of targets) {
      const { runId } = await createRun({
        sourceId: id,
        boardId: b.id,
        operation,
        trigger: args.backfill ? IngestTrigger.BACKFILL : IngestTrigger.MANUAL,
        dryRun: args.dryRun,
        itemLimit: args.itemLimit ?? null,
        triggeredBy: actorId,
        background,
      });
      runIds.push(runId);
    }
    return { runIds };
  }
  const { runId, duplicate } = await createRun({
    sourceId: id,
    boardId: args.boardId ?? null,
    operation,
    trigger: args.backfill ? IngestTrigger.BACKFILL : IngestTrigger.MANUAL,
    dryRun: args.dryRun,
    itemLimit: args.itemLimit ?? null,
    triggeredBy: actorId,
    background: args.background,
  });
  return { runIds: [runId], duplicate };
}

export { activateSource };

type SourceRef = { id: string; key: string; displayName: string };

/** Why "Dry run & activate" leaves a source alone, or null when it can go. */
async function notReadyReason(source: JobSource): Promise<string | null> {
  const connector = connectorFor(source.kind);
  if (!connector.available) {
    return connector.unavailableReason ?? "This kind of source can't run yet";
  }
  if (source.kind === JobSourceKind.PUSH_API) {
    return 'A push source is activated from its page, once its partner has a key';
  }
  const gate = legalGate(source);
  if (gate) return gate;
  if (!connector.configSchema.safeParse(source.config ?? {}).success) {
    return 'Its settings are incomplete: finish them on its page';
  }
  if (
    (source.category === JobSourceCategory.AGGREGATOR ||
      source.category === JobSourceCategory.ATS_PARTNER) &&
    !source.credentialsEnc
  ) {
    return 'Add the credentials its partner or publisher issued first';
  }
  if (!usesBoards(source)) return null;
  const boards = await dryRunBoards(source.id);
  if (!boards.length) return 'Add or discover a board first';
  // A dry run meets the gate of the board it reads first
  return legalGate(source, boards[0]);
}

/**
 * "Dry run & activate" (Sources page): of the sources never activated, those
 * whose dry run passed are activated now, and the others that can run are
 * dry-run and activated when their dry run passes. Paused and hidden sources
 * are left as they are; the rest come back with what each one needs.
 */
export async function activateReadySources(actorId: string) {
  const list = await prisma.jobSource.findMany({
    where: { status: { in: [JobSourceStatus.DRAFT, JobSourceStatus.TESTING] } },
    orderBy: { displayName: 'asc' },
  });
  const activated: SourceRef[] = [];
  const dryRunsStarted: SourceRef[] = [];
  const skipped: Array<SourceRef & { reason: string }> = [];
  for (const source of list) {
    const ref = { id: source.id, key: source.key, displayName: source.displayName };
    try {
      const reason = await notReadyReason(source);
      if (reason) {
        skipped.push({ ...ref, reason });
      } else if (source.dryRunPassedAt) {
        await activateSource(source.id, actorId);
        await logActivation(source.id, actorId, 'Dry run & activate');
        activated.push(ref);
      } else {
        await markForActivation(source.id, actorId);
        await runSource(source.id, { dryRun: true, background: true }, actorId);
        dryRunsStarted.push(ref);
      }
    } catch (err) {
      await unmarkForActivation(source.id).catch(() => {});
      skipped.push({ ...ref, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return { activated, dryRunsStarted, skipped };
}

/** Pause: fetching stops; its jobs stay up, their time-to-live waiting (master §9.14). */
export async function pauseSource(
  id: string,
  actorId: string,
  opts: { until?: Date | null; reason?: string | null } = {}
) {
  return prisma.jobSource.update({
    where: { id },
    data: {
      status: JobSourceStatus.PAUSED,
      pausedAt: new Date(),
      pausedBy: actorId,
      pauseReason: opts.reason ?? null,
      pausedUntil: opts.until ?? null,
      updatedBy: actorId,
    },
  });
}

export async function resumeSource(id: string, actorId: string) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (source.status !== JobSourceStatus.PAUSED && source.status !== JobSourceStatus.HIDDEN) {
    throw new AppError('The source is not paused or hidden', 409);
  }
  const updated = await prisma.jobSource.update({
    where: { id },
    data: {
      status: JobSourceStatus.ACTIVE,
      pausedAt: null,
      pausedBy: null,
      pauseReason: null,
      pausedUntil: null,
      hiddenAt: null,
      blockedSince: null,
      updatedBy: actorId,
    },
  });
  if (source.status === JobSourceStatus.HIDDEN) {
    await restoreSoftHidden({ sourceId: id }, [SoftHideReason.SOURCE_HIDDEN]);
  }
  return updated;
}

/** Hide: fetching stops and every job from the source is soft-hidden. */
export async function hideSource(id: string, actorId: string) {
  await prisma.jobSource.update({
    where: { id },
    data: {
      status: JobSourceStatus.HIDDEN,
      hiddenAt: new Date(),
      pausedBy: actorId,
      updatedBy: actorId,
    },
  });
  return { hidden: await softHide({ sourceId: id }, SoftHideReason.SOURCE_HIDDEN, actorId) };
}

/** Purge (super-admin, typed confirmation): close everything, then drop descriptions. */
export async function purgeSource(
  id: string,
  confirmKey: string,
  actorId: string,
  opts: { wipeCredentials?: boolean } = {}
) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (confirmKey !== source.key) {
    throw new AppError(
      `Type the source key (${source.key}) to confirm`,
      400,
      'CONFIRMATION_MISMATCH'
    );
  }
  await prisma.jobSource.update({
    where: { id },
    data: {
      status: JobSourceStatus.PURGING,
      updatedBy: actorId,
      ...(opts.wipeCredentials
        ? { credentialsEnc: null, pushKeyHash: null, pushKeyPrefix: null }
        : {}),
    },
  });
  return { purged: await purgeRecords({ sourceId: id }, ExternalCloseReason.PURGED, actorId) };
}

/** Remove a paused source: purge its jobs or let them expire on their TTL. */
export async function removeSource(id: string, actorId: string, purge: boolean) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (source.status === JobSourceStatus.ACTIVE) {
    throw new AppError('Pause the source before removing it', 409);
  }
  if (purge) await purgeRecords({ sourceId: id }, ExternalCloseReason.SOURCE_REMOVED, actorId);
  await prisma.jobSourceOperation.updateMany({
    where: { sourceId: id },
    data: { enabled: false, nextRunAt: null },
  });
  return prisma.jobSource.update({
    where: { id },
    data: { status: JobSourceStatus.REMOVED, removedAt: new Date(), updatedBy: actorId },
  });
}

/** A starting configuration per kind, for the "Add source" form to prefill. */
const CONFIG_EXAMPLES: Partial<Record<JobSourceKind, Record<string, unknown>>> = {
  [JobSourceKind.WORKABLE_FEED]: { testBoardKey: '' },
  [JobSourceKind.LEVER]: {},
  [JobSourceKind.ASHBY]: {},
  [JobSourceKind.ASHBY_PARTNER_FEED]: {
    feedUrl: 'https://partner.example/ashby/jobs.json',
    itemsPath: 'jobs',
    auth: { type: 'bearer' },
  },
  [JobSourceKind.SMARTRECRUITERS]: { auth: { type: 'none' }, testBoardKey: '' },
  [JobSourceKind.GREENHOUSE]: { clearanceRef: '', testBoardKey: '' },
  [JobSourceKind.WORKDAY_SITEMAP]: { counselClearanceRef: '', testBoardKey: '' },
  [JobSourceKind.ICIMS_FEED]: {
    url: 'https://careers-acme.icims.com/feed.xml',
    itemTag: 'job',
    auth: { type: 'none' },
  },
  [JobSourceKind.PERSONIO]: { testBoardKey: '' },
  [JobSourceKind.BREEZY]: { testBoardKey: '' },
  [JobSourceKind.BAMBOOHR]: { testBoardKey: '' },
  [JobSourceKind.TEAMTAILOR]: { testBoardKey: '' },
  [JobSourceKind.RECRUITEE]: { testBoardKey: '' },
  [JobSourceKind.JAZZHR]: { testBoardKey: '' },
  [JobSourceKind.ORACLE_RECRUITING]: { testBoardKey: '' },
  [JobSourceKind.XML_FEED]: {
    url: 'https://employer.example/jobs.xml',
    preset: 'indeed',
    itemTag: 'job',
    auth: { type: 'none' },
    snippetOnly: false,
    trackingClickUrls: false,
  },
  [JobSourceKind.JSON_API]: {
    url: 'https://api.example.com/jobs?page={page}&per_page={limit}',
    itemsPath: 'jobs',
    paging: { type: 'page', pageSize: 100, firstPage: 1, maxPages: 500 },
    fieldMap: {
      externalId: 'id',
      title: 'title',
      companyName: 'company.name',
      description: 'description',
      location: 'location',
      applyUrl: 'apply_url',
      postedAt: 'created_at',
    },
    auth: { type: 'none' },
    queryOnly: false,
  },
  [JobSourceKind.JSONLD]: {
    mode: 'sitemap',
    sitemapUrls: ['https://careers.example.com/sitemap.xml'],
    urlPattern: '/jobs/',
    allowedDomains: ['careers.example.com'],
    termsReviewedAt: '',
    maxPages: 2000,
  },
  [JobSourceKind.RSS_ATOM]: {
    url: 'https://employer.example/jobs.rss',
    format: 'auto',
    auth: { type: 'none' },
  },
  [JobSourceKind.FILE_IMPORT]: {
    origin: 'upload',
    format: 'csv',
    columnMap: {
      externalId: 'Job ID',
      title: 'Title',
      companyName: 'Company',
      description: 'Description',
      location: 'Location',
      applyUrl: 'Apply URL',
    },
    complete: true,
  },
  [JobSourceKind.PUSH_API]: { multiEmployer: true, rateLimitPerMinute: 120 },
  [JobSourceKind.ADZUNA]: { queries: [{ what: '', where: 'India' }], maxDaysOld: 7, pages: 5 },
  [JobSourceKind.JOOBLE]: { queries: [{ what: '', where: 'India' }], pages: 5 },
  [JobSourceKind.EDITORIAL]: { officialDomains: [] },
};

/** A connector's configuration as JSON Schema (the form's field reference), or null. */
function configSchemaOf(schema: z.ZodType): unknown {
  try {
    return z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  } catch {
    return null;
  }
}

/** The connector catalogue for the "Add source" form. */
export function connectorCatalogue() {
  return allConnectors().map((c) => ({
    kind: c.kind,
    label: c.label,
    mediums: c.mediums,
    available: c.available,
    unavailableReason: c.unavailableReason ?? null,
    multiBoard: c.multiBoard,
    credentialFields: c.credentialFields ?? [],
    capabilities: c.capabilities({}),
    boardUrlExample: c.boardUrl?.('example') ?? null,
    configExample: CONFIG_EXAMPLES[c.kind] ?? {},
    configSchema: configSchemaOf(c.configSchema),
  }));
}

/** A source with everything its page shows. */
export async function sourceDetail(id: string) {
  const source = await loadSource(id);
  if (!source) throw new AppError('Source not found', 404);
  const [operations, boardCounts, stateCounts, lastRuns] = await Promise.all([
    ensureOperations(source),
    prisma.jobSourceBoard.groupBy({
      by: ['status'],
      where: { sourceId: id },
      _count: { _all: true },
    }),
    prisma.externalJobLink.groupBy({
      by: ['state'],
      where: { sourceId: id },
      _count: { _all: true },
    }),
    prisma.jobIngestRun.findMany({
      where: { sourceId: id },
      orderBy: { startedAt: 'desc' },
      take: 10,
      omit: { preview: true },
    }),
  ]);
  const { policy, fields } = await policiesFor(source, null);
  const connector = connectorFor(source.kind);
  const { credentialsEnc, pushKeyHash, ...safe } = source;
  return {
    source: {
      ...safe,
      credentials: {
        configured: Boolean(credentialsEnc),
        keys: credentialsEnc ? Object.keys(decryptCredentials(credentialsEnc) ?? {}) : [],
        updatedAt: source.credentialsUpdatedAt,
      },
      pushKey: {
        configured: Boolean(pushKeyHash),
        prefix: source.pushKeyPrefix,
        createdAt: source.pushKeyCreatedAt,
      },
    },
    connector: {
      label: connector.label,
      multiBoard: usesBoards(source),
      capabilities: connector.capabilities((source.config ?? {}) as Record<string, unknown>),
      credentialFields: connector.credentialFields ?? [],
      // A careers-site board is the site's domain.
      boardUrlExample:
        connector.boardUrl?.(source.kind === JobSourceKind.JSONLD ? 'acme.com' : 'example') ?? null,
    },
    legalGate: legalGate(source),
    effectivePolicy: policy,
    effectiveFields: fields,
    operations,
    boards: Object.fromEntries(boardCounts.map((b) => [b.status, b._count._all])),
    records: Object.fromEntries(stateCounts.map((s) => [s.state, s._count._all])),
    live: stateCounts.find((s) => s.state === ExternalJobState.ACTIVE)?._count._all ?? 0,
    lastRuns: lastRuns.map(serialiseRun),
  };
}

// ── Lists, history, file imports and manual entry ──────────────────────

/** Every route with its sources' counts and live jobs. */
export async function listRoutes() {
  const [routes, live] = await Promise.all([
    prisma.jobRoute.findMany({
      orderBy: [{ sortOrder: 'asc' }, { key: 'asc' }],
      include: {
        fieldPolicy: true,
        sources: { select: { id: true, status: true } },
      },
    }),
    prisma.externalJobLink.groupBy({
      by: ['sourceId'],
      where: { state: ExternalJobState.ACTIVE },
      _count: { _all: true },
    }),
  ]);
  const liveBySource = new Map(live.map((l) => [l.sourceId, l._count._all]));
  return routes.map(({ sources, ...r }) => ({
    ...r,
    sources: sources.length,
    sourcesByStatus: sources.reduce<Record<string, number>>(
      (acc, s) => ((acc[s.status] = (acc[s.status] ?? 0) + 1), acc),
      {}
    ),
    live: sources.reduce((n, s) => n + (liveBySource.get(s.id) ?? 0), 0),
  }));
}

export async function routeDetail(id: string) {
  const route = await prisma.jobRoute.findUnique({
    where: { id },
    include: {
      fieldPolicy: true,
      sources: {
        orderBy: { displayName: 'asc' },
        select: {
          id: true,
          key: true,
          displayName: true,
          kind: true,
          medium: true,
          status: true,
          publishMode: true,
          lastSuccessAt: true,
          activeJobCount: true,
        },
      },
    },
  });
  if (!route) throw new AppError('Route not found', 404);
  return route;
}

export const sourceFilterSchema = z.object({
  routeId: z.string().uuid().optional(),
  status: z.nativeEnum(JobSourceStatus).optional(),
  kind: z.nativeEnum(JobSourceKind).optional(),
  medium: z.nativeEnum(JobSourceMedium).optional(),
  q: z.string().trim().max(200).optional(),
});

export async function listSources(f: z.infer<typeof sourceFilterSchema>) {
  const sources = await prisma.jobSource.findMany({
    where: {
      ...(f.routeId ? { routeId: f.routeId } : {}),
      ...(f.status ? { status: f.status } : { status: { not: JobSourceStatus.REMOVED } }),
      ...(f.kind ? { kind: f.kind } : {}),
      ...(f.medium ? { medium: f.medium } : {}),
      ...(f.q
        ? {
            OR: [
              { key: { contains: f.q.toLowerCase() } },
              { displayName: { contains: f.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    orderBy: [{ route: { sortOrder: 'asc' } }, { displayName: 'asc' }],
    omit: { credentialsEnc: true, pushKeyHash: true },
    include: {
      route: { select: { id: true, key: true, name: true, publishMode: true, status: true } },
    },
  });
  const [live, boards] = await Promise.all([
    prisma.externalJobLink.groupBy({
      by: ['sourceId'],
      where: { state: ExternalJobState.ACTIVE },
      _count: { _all: true },
    }),
    prisma.jobSourceBoard.groupBy({ by: ['sourceId', 'status'], _count: { _all: true } }),
  ]);
  const liveBySource = new Map(live.map((l) => [l.sourceId, l._count._all]));
  return sources.map((s) => ({
    ...s,
    effectivePublishMode: s.publishMode ?? s.route.publishMode,
    legalGate: legalGate(s),
    live: liveBySource.get(s.id) ?? 0,
    boards: Object.fromEntries(
      boards.filter((b) => b.sourceId === s.id).map((b) => [b.status, b._count._all])
    ),
    connector: { label: connectorFor(s.kind).label, multiBoard: usesBoards(s) },
  }));
}

/** A source's change history: its audit trail and recent runs. */
export async function sourceHistory(id: string) {
  const [audit, runs] = await Promise.all([
    prisma.auditLog.findMany({
      where: { entity: 'JobSource', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: {
        id: true,
        action: true,
        details: true,
        performedBy: true,
        createdAt: true,
        user: { select: { email: true, firstName: true, lastName: true } },
      },
    }),
    prisma.jobIngestRun.findMany({
      where: { sourceId: id },
      orderBy: { startedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        operation: true,
        trigger: true,
        status: true,
        startedAt: true,
        finishedAt: true,
        fetched: true,
        published: true,
        closed: true,
        errorMessage: true,
      },
    }),
  ]);
  return { audit, runs };
}

const IMPORT_FORMATS: Record<string, 'csv' | 'xlsx' | 'json'> = {
  csv: 'csv',
  xlsx: 'xlsx',
  json: 'json',
};

/**
 * A file for a FILE_IMPORT source (upload origin): kept in object storage,
 * then read by the source's column map on its next run (now, by default).
 */
export async function importFile(
  id: string,
  file: { buffer: Buffer; originalname: string; mimetype: string },
  actorId: string,
  opts: { run?: boolean; dryRun?: boolean } = {}
) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (source.medium !== JobSourceMedium.FILE_IMPORT) {
    throw new AppError('Only a file import source takes files', 400);
  }
  const ext = path.extname(file.originalname).slice(1).toLowerCase();
  const format = IMPORT_FORMATS[ext];
  if (!format) throw new AppError('Upload a CSV, XLSX or JSON file', 400, 'IMPORT_FORMAT');
  const safeName = path
    .basename(file.originalname)
    .replace(/[^\w.-]+/g, '_')
    .slice(-120);
  const key = `ingest/imports/${id}/${Date.now()}-${safeName}`;
  const { putBufferToR2 } = await import('../../services/storage.service');
  await putBufferToR2(file.buffer, key, file.mimetype || 'application/octet-stream');
  const config = {
    ...((source.config ?? {}) as Record<string, unknown>),
    origin: 'upload',
    fileKey: key,
    fileName: safeName,
    uploadedAt: new Date().toISOString(),
    format,
  };
  await prisma.jobSource.update({
    where: { id },
    data: { config: config as Prisma.InputJsonValue, updatedBy: actorId },
  });
  if (opts.run === false) return { fileKey: key, runIds: [] as string[] };
  const { runIds } = await runSource(
    id,
    {
      operation: IngestOperation.FETCH_NEW,
      dryRun: opts.dryRun ?? source.status !== JobSourceStatus.ACTIVE,
    },
    actorId
  );
  return { fileKey: key, runIds };
}

export const manualJobsSchema = z.object({
  jobs: z.array(inboundJobSchema).max(200).default([]),
  close: z.array(z.string().trim().min(1).max(200)).max(1000).default([]),
});

/** Jobs a super-admin types in for a MANUAL source: the same pipeline as a push. */
export async function manualJobs(
  id: string,
  input: z.infer<typeof manualJobsSchema>,
  actorId: string
) {
  const source = await prisma.jobSource.findUnique({ where: { id } });
  if (!source) throw new AppError('Source not found', 404);
  if (source.medium !== JobSourceMedium.MANUAL) {
    throw new AppError('Only a manual source takes typed jobs', 400);
  }
  if (input.jobs.length === 0 && input.close.length === 0) {
    throw new AppError('Add a job, or close one', 400);
  }
  return processInbound({
    sourceId: id,
    mode: 'upsert',
    jobs: input.jobs.map(toInboundJob),
    closeIds: input.close,
    trigger: IngestTrigger.MANUAL,
    actorId,
  });
}
