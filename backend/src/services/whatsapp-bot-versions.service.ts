import { Prisma } from '@prisma/client';
import type { WaBotFlow, WaBotFlowVersion, WaBotStep } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { contentListFiles } from '../utils/wa-reply-content';

/**
 * Bot flow versions: draft and live.
 *
 * A flow's own rows (its settings and steps) are the draft, edited freely.
 * Publishing freezes them into a version, and customers get the live version
 * while the draft changes; making an older version live rolls back. A flow that
 * has never been published is live as edited, as before.
 *
 * Whether a flow is switched on is never versioned: turning it off is at once.
 */

type FlowWithSteps = WaBotFlow & { steps: WaBotStep[] };

/** The flow settings a version keeps (besides its steps) */
const VERSIONED_FIELDS = [
  'name',
  'description',
  'triggerType',
  'triggerKeywords',
  'triggerMatchType',
  'entryStepKey',
  'timeoutMinutes',
  'escapeKeywords',
  'menuKeywords',
  'menuStepKey',
  'cancelMessage',
  'cancelContent',
] as const;

interface Snapshot {
  flow: Partial<Record<(typeof VERSIONED_FIELDS)[number], unknown>>;
  steps: Array<Record<string, unknown>>;
}

const KEEP = 20;

function snapshotOf(flow: FlowWithSteps): Snapshot {
  const f: Snapshot['flow'] = {};
  const row = flow as unknown as Record<string, unknown>;
  for (const k of VERSIONED_FIELDS) if (k in row) f[k] = row[k];
  return {
    flow: f,
    steps: flow.steps.map((s) => {
      const { flowId: _f, createdAt, updatedAt, ...rest } = s;
      void _f;
      return {
        ...rest,
        createdAt: createdAt instanceof Date ? createdAt.toISOString() : createdAt,
        updatedAt: updatedAt instanceof Date ? updatedAt.toISOString() : updatedAt,
      };
    }),
  };
}

/** A version's steps as rows the engine reads */
function stepsOf(flowId: string, snapshot: Snapshot): WaBotStep[] {
  return (snapshot.steps ?? []).map(
    (s) =>
      ({
        ...s,
        flowId,
        createdAt: new Date(String(s.createdAt ?? 0)),
        updatedAt: new Date(String(s.updatedAt ?? 0)),
      }) as unknown as WaBotStep
  );
}

/* ── The runtime's view ── */

/** Versions never change, so they are kept once read */
const versionCache = new Map<string, Snapshot>();

async function snapshotFor(versionId: string): Promise<Snapshot | null> {
  const cached = versionCache.get(versionId);
  if (cached) return cached;
  const v = await prisma.waBotFlowVersion.findUnique({
    where: { id: versionId },
    select: { snapshot: true },
  });
  if (!v) return null;
  const snap = v.snapshot as unknown as Snapshot;
  if (versionCache.size > 200) versionCache.clear();
  versionCache.set(versionId, snap);
  return snap;
}

/** What customers get from a flow: its live version, or the flow as edited if never published */
export async function runtimeFlow(flow: FlowWithSteps): Promise<FlowWithSteps> {
  if (!flow.liveVersionId) return flow;
  const snap = await snapshotFor(flow.liveVersionId);
  if (!snap) return flow;
  return {
    ...flow,
    ...(snap.flow as Partial<WaBotFlow>),
    steps: stepsOf(flow.id, snap).sort(
      (a, b) => a.order - b.order || a.createdAt.getTime() - b.createdAt.getTime()
    ),
  };
}

const STEP_ORDER = { orderBy: [{ order: 'asc' as const }, { createdAt: 'asc' as const }] };

/** One flow as customers get it */
export async function loadRuntimeFlow(flowId: string): Promise<FlowWithSteps | null> {
  const flow = await prisma.waBotFlow.findUnique({
    where: { id: flowId },
    include: { steps: STEP_ORDER },
  });
  return flow ? runtimeFlow(flow) : null;
}

/**
 * The switched-on flows a trigger starts, as customers get them, oldest first.
 * The database is asked for the flows whose own trigger it is; a published flow
 * goes by its live version's trigger, which an unpublished draft may have
 * changed either way, so published flows with another trigger are read too.
 */
export async function loadRuntimeFlowsFor(trigger: string): Promise<FlowWithSteps[]> {
  const [own, published] = await Promise.all([
    prisma.waBotFlow.findMany({
      where: { isActive: true, triggerType: trigger },
      include: { steps: STEP_ORDER },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.waBotFlow.findMany({
      where: { isActive: true, triggerType: { not: trigger }, liveVersionId: { not: null } },
      include: { steps: STEP_ORDER },
      orderBy: { createdAt: 'asc' },
    }),
  ]);
  const flows = await Promise.all([...own, ...(published ?? [])].map(runtimeFlow));
  const at = (f: FlowWithSteps) => new Date(f.createdAt as unknown as string).getTime() || 0;
  return flows.filter((f) => f.triggerType === trigger).sort((a, b) => at(a) - at(b));
}

/** Every switched-on flow as customers get it */
export async function loadRuntimeFlows(): Promise<FlowWithSteps[]> {
  const flows = await prisma.waBotFlow.findMany({
    where: { isActive: true },
    include: { steps: STEP_ORDER },
    orderBy: { createdAt: 'asc' },
  });
  return Promise.all(flows.map(runtimeFlow));
}

/* ── Publishing ── */

export interface VersionView {
  id: string;
  number: number;
  note: string | null;
  createdBy: string | null;
  createdAt: Date;
  steps: number;
  live: boolean;
}

export async function listVersions(flowId: string): Promise<{
  versions: VersionView[];
  liveVersionId: string | null;
  publishedAt: Date | null;
  draftUpdatedAt: Date | null;
  /** The draft has changes the live version does not */
  unpublished: boolean;
}> {
  const flow = await prisma.waBotFlow.findUnique({
    where: { id: flowId },
    select: { liveVersionId: true, publishedAt: true, draftUpdatedAt: true },
  });
  if (!flow) throw new AppError('Bot flow not found', 404, 'WA_BOT_FLOW_NOT_FOUND');
  const rows = await prisma.waBotFlowVersion.findMany({
    where: { flowId },
    orderBy: { number: 'desc' },
  });
  return {
    versions: rows.map((v) => ({
      id: v.id,
      number: v.number,
      note: v.note,
      createdBy: v.createdBy,
      createdAt: v.createdAt,
      steps: Array.isArray((v.snapshot as unknown as Snapshot)?.steps)
        ? (v.snapshot as unknown as Snapshot).steps.length
        : 0,
      live: v.id === flow.liveVersionId,
    })),
    liveVersionId: flow.liveVersionId,
    publishedAt: flow.publishedAt,
    draftUpdatedAt: flow.draftUpdatedAt,
    unpublished:
      !flow.liveVersionId ||
      (!!flow.draftUpdatedAt && !!flow.publishedAt && flow.draftUpdatedAt > flow.publishedAt),
  };
}

/** Freeze the draft into a new version and make it live */
export async function publishFlow(
  flowId: string,
  note: string | null,
  by: string | null
): Promise<WaBotFlowVersion> {
  const flow = await prisma.waBotFlow.findUnique({
    where: { id: flowId },
    include: { steps: STEP_ORDER },
  });
  if (!flow) throw new AppError('Bot flow not found', 404, 'WA_BOT_FLOW_NOT_FOUND');
  if (flow.steps.length === 0) {
    throw new AppError('A flow with no steps cannot be published', 409, 'WA_BOT_FLOW_EMPTY');
  }
  const last = await prisma.waBotFlowVersion.findFirst({
    where: { flowId },
    orderBy: { number: 'desc' },
    select: { number: true },
  });
  const version = await prisma.$transaction(async (tx) => {
    const v = await tx.waBotFlowVersion.create({
      data: {
        flowId,
        number: (last?.number ?? 0) + 1,
        snapshot: snapshotOf(flow) as unknown as Prisma.InputJsonValue,
        note: note?.trim() || null,
        createdBy: by,
      },
    });
    await tx.waBotFlow.update({
      where: { id: flowId },
      data: { liveVersionId: v.id, publishedAt: new Date() },
    });
    return v;
  });
  await pruneVersions(flowId).catch((e) =>
    logger.warn(`Bot flow ${flowId}: pruning versions failed: ${(e as Error).message}`)
  );
  return version;
}

/** Make an older (or newer) version the live one: a rollback, the draft untouched */
export async function makeVersionLive(flowId: string, versionId: string): Promise<{ id: string }> {
  const v = await prisma.waBotFlowVersion.findFirst({
    where: { id: versionId, flowId },
    select: { id: true },
  });
  if (!v) throw new AppError('Version not found', 404, 'WA_BOT_FLOW_VERSION_NOT_FOUND');
  await prisma.waBotFlow.update({
    where: { id: flowId },
    data: { liveVersionId: v.id, publishedAt: new Date() },
  });
  return { id: v.id };
}

/**
 * Copy a version back into the draft: the flow's settings and steps become the
 * version's (the steps are replaced). Files the version uses stay with it.
 */
export async function restoreDraft(flowId: string, versionId: string): Promise<{ steps: number }> {
  const v = await prisma.waBotFlowVersion.findFirst({ where: { id: versionId, flowId } });
  if (!v) throw new AppError('Version not found', 404, 'WA_BOT_FLOW_VERSION_NOT_FOUND');
  const snap = v.snapshot as unknown as Snapshot;
  const steps = stepsOf(flowId, snap);
  const flowData: Record<string, unknown> = {};
  for (const k of VERSIONED_FIELDS) {
    if (!(k in snap.flow)) continue;
    const val = snap.flow[k];
    flowData[k] = k === 'cancelContent' && val === null ? Prisma.DbNull : val;
  }
  await prisma.$transaction(async (tx) => {
    await tx.waBotStep.deleteMany({ where: { flowId } });
    for (const s of steps) {
      const { id: _id, flowId: _flowId, createdAt: _c, updatedAt: _u, ...rest } = s;
      void _id;
      void _flowId;
      void _c;
      void _u;
      const data: Record<string, unknown> = { ...rest, flowId };
      for (const [key, val] of Object.entries(data)) {
        // Nullable JSON columns are cleared through DbNull
        if (
          val === null &&
          [
            'choices',
            'content',
            'menuHeader',
            'retryContent',
            'templateVariables',
            'branches',
            'apiConfig',
          ].includes(key)
        ) {
          data[key] = Prisma.DbNull;
        }
      }
      await tx.waBotStep.create({ data: data as unknown as Prisma.WaBotStepUncheckedCreateInput });
    }
    await tx.waBotFlow.update({
      where: { id: flowId },
      data: { ...(flowData as Prisma.WaBotFlowUpdateInput), draftUpdatedAt: new Date() },
    });
  });
  return { steps: steps.length };
}

/** The files a flow's versions use (kept when the draft drops them) */
export async function versionFileKeys(flowId: string): Promise<Set<string>> {
  const rows = await prisma.waBotFlowVersion.findMany({
    where: { flowId },
    select: { snapshot: true },
  });
  const keys = new Set<string>();
  for (const r of rows) {
    const snap = r.snapshot as unknown as Snapshot;
    for (const s of snap?.steps ?? []) {
      const files = contentListFiles([
        s.content as never,
        s.retryContent as never,
        s.menuHeader as never,
      ]);
      for (const f of files) keys.add(f.key);
    }
    const cancel = (snap?.flow?.cancelContent ?? null) as never;
    for (const f of contentListFiles([cancel])) keys.add(f.key);
  }
  return keys;
}

/** Keep the latest versions (and the live one); files only old ones used go */
async function pruneVersions(flowId: string): Promise<void> {
  const flow = await prisma.waBotFlow.findUnique({
    where: { id: flowId },
    select: { liveVersionId: true },
  });
  const all = await prisma.waBotFlowVersion.findMany({
    where: { flowId },
    orderBy: { number: 'desc' },
    select: { id: true },
  });
  const drop = all.slice(KEEP).filter((v) => v.id !== flow?.liveVersionId);
  if (drop.length === 0) return;
  const before = await versionFileKeys(flowId);
  await prisma.waBotFlowVersion.deleteMany({ where: { id: { in: drop.map((v) => v.id) } } });
  for (const v of drop) versionCache.delete(v.id);
  const after = await versionFileKeys(flowId);
  // A file only the dropped versions used, and no step of the draft owns
  const orphans = [...before].filter((k) => !after.has(k));
  if (orphans.length === 0) return;
  const owned = await prisma.waAutoMedia.findMany({
    where: { key: { in: orphans }, owner: { startsWith: 'botstep:' } },
    select: { key: true, owner: true },
  });
  const ownerIds = owned.map((o) => o.owner?.slice('botstep:'.length)).filter(Boolean) as string[];
  const liveSteps = new Set(
    (
      await prisma.waBotStep.findMany({ where: { id: { in: ownerIds } }, select: { id: true } })
    ).map((s) => s.id)
  );
  const { deleteAutoMedia } = await import('./whatsapp-auto-media.service');
  await deleteAutoMedia(
    orphans.filter((k) => {
      const o = owned.find((x) => x.key === k);
      return !o || !liveSteps.has(o.owner!.slice('botstep:'.length));
    })
  );
}
