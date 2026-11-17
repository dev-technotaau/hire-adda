import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { env } from '../config/env';
import { metaFlowIdFromToken } from './whatsapp-template.service';
import { describeFlowAnswers, flowFieldCatalog, rawFlowAnswers } from './whatsapp-flow-answers';
import { readFlowToken } from './whatsapp-flow-sources/token';
import type { FlowDataSourceKey } from './whatsapp-flow-sources/types';
import { flowEndpointStats } from './whatsapp-flow-endpoint-stats';

/**
 * WhatsApp Flows — Meta's native multi-screen forms.
 *
 * The module could already SEND a flow by id (whatsapp-send.service.ts, kind
 * 'flow') and parsed the `nfm_reply` that comes back. Everything around that was
 * missing: no way to see which flows exist, what state they are in, or to publish
 * one — so an operator worked inside Meta's Flow Builder and copied ids across by
 * hand, with no local record of what was actually deployed.
 *
 * This wraps the Flows Management API and keeps a local mirror (WaFlow) so the
 * console can list, publish, deprecate and preview them.
 */

const GRAPH = 'https://graph.facebook.com';

/**
 * Meta’s Graph responses are open-ended, but everything this service reads is
 * either a declared field or accessed defensively. Typed rather than `any` so the
 * lint ratchet keeps meaning something.
 */
interface GraphJson {
  [key: string]: unknown;
  id?: string | number;
  data?: Array<Record<string, unknown>>;
  paging?: { cursors?: { after?: string } };
  preview?: { preview_url?: string; expires_at?: string };
  validation_errors?: unknown;
  error?: { message?: string; error_user_msg?: string };
}
const graphVersion = () => env.META_WHATSAPP_API_VERSION || 'v22.0';

function metaConfig(): { wabaId: string; token: string } {
  const wabaId = env.META_WHATSAPP_WABA_ID;
  const token = env.META_WHATSAPP_TOKEN;
  if (!wabaId || !token) {
    throw new AppError('WhatsApp is not configured', 400, 'WA_NOT_CONFIGURED');
  }
  return { wabaId, token };
}

/** Every Flows call goes through here so error shape and auth stay consistent. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The analytics windows the Flows page offers, in days. */
export const FLOW_ANALYTICS_WINDOWS = [7, 30, 90] as const;

/**
 * Sends per Flow since `since` (messages that went out: sent, delivered or read)
 * and how many of them came back submitted: a send whose flow_token has a
 * WaFlowResponse. One Flow when `metaId` is given.
 */
async function flowSendCounts(
  since: Date,
  metaId?: string
): Promise<Map<string, { sent: number; completed: number }>> {
  const rows = await prisma.$queryRaw<
    Array<{ flowMetaId: string; sent: bigint | number; completed: bigint | number }>
  >`
    SELECT m."flowMetaId",
           count(*) AS sent,
           count(*) FILTER (
             WHERE m."flowToken" IS NOT NULL
               AND EXISTS (SELECT 1 FROM "WaFlowResponse" r WHERE r."flowToken" = m."flowToken")
           ) AS completed
      FROM "WaMessage" m
     WHERE m."flowMetaId" IS NOT NULL
       ${metaId ? Prisma.sql`AND m."flowMetaId" = ${metaId}` : Prisma.empty}
       AND m."direction" = 'OUTBOUND'
       AND m."status" IN ('SENT', 'DELIVERED', 'READ')
       AND m."createdAt" >= ${since}
     GROUP BY m."flowMetaId"`;
  return new Map(
    rows.map((r) => [r.flowMetaId, { sent: Number(r.sent), completed: Number(r.completed) }])
  );
}

async function graph(
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string> } = {}
): Promise<GraphJson> {
  const { token } = metaConfig();
  const qs = init.query ? `?${new URLSearchParams(init.query).toString()}` : '';
  // A form (a file upload) goes as it is: fetch writes its multipart boundary
  const form = init.body instanceof FormData ? init.body : null;
  const res = await fetch(`${GRAPH}/${graphVersion()}/${path}${qs}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(form ? { body: form } : init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as GraphJson;
  if (!res.ok) {
    throw new AppError(
      data?.error?.error_user_msg ?? data?.error?.message ?? 'Flows API call failed',
      400,
      'WA_FLOW_API_FAILED'
    );
  }
  return data;
}

/**
 * Local mirror, newest first, each with how many submissions it has had. The
 * stored design is left out: it can run to tens of KB a flow, and the list, the
 * composer's flow picker included, never reads it.
 */
export async function listFlows() {
  // Last 30 days, for the list's one line of figures; a flow's own analytics
  // has the other windows
  const since = new Date(Date.now() - 30 * DAY_MS);
  const [flows, sends, submissions] = await Promise.all([
    prisma.waFlow.findMany({
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        metaId: true,
        name: true,
        status: true,
        categories: true,
        endpointUri: true,
        dataSource: true,
        previewUrl: true,
        previewExpires: true,
        validationErrors: true,
        healthStatus: true,
        healthCheckedAt: true,
        lastSyncedAt: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { responses: true } },
      },
    }),
    flowSendCounts(since),
    prisma.waFlowResponse.groupBy({
      by: ['flowId'],
      where: { flowId: { not: null }, submittedAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const submitted = new Map(submissions.map((s) => [s.flowId, s._count._all]));
  return flows.map(({ _count, ...flow }) => {
    const s = sends.get(flow.metaId);
    return {
      ...flow,
      responseCount: _count.responses,
      last30Days: {
        sent: s?.sent ?? 0,
        completed: s?.completed ?? 0,
        submissions: submitted.get(flow.id) ?? 0,
      },
    };
  });
}

export async function getFlow(id: string) {
  const flow = await prisma.waFlow.findUnique({ where: { id } });
  if (!flow) throw new AppError('Flow not found', 404, 'WA_FLOW_NOT_FOUND');
  return flow;
}

/**
 * The design Meta holds for a flow (its FLOW_JSON asset), or null when it can't
 * be read. Best-effort: a sync must not fail over one flow's design.
 */
async function fetchFlowJson(metaId: string): Promise<unknown | null> {
  try {
    const assets = await graph(`${metaId}/assets`);
    const asset = (assets.data ?? []).find((a) => a.asset_type === 'FLOW_JSON');
    const url = typeof asset?.download_url === 'string' ? asset.download_url : null;
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch (err) {
    logger.warn(
      `WhatsApp Flows sync: could not read the design of flow ${metaId}: ${(err as Error).message}`
    );
    return null;
  }
}

/**
 * Pull every flow on the WABA and upsert it locally.
 *
 * Paginated deliberately: Meta pages `/flows`, and a single unpaginated page was
 * exactly the bug that made template sync silently miss templates.
 *
 * Each flow's design is fetched too: it is what turns a submission's keys and
 * option ids into the labels the customer saw (whatsapp-flow-answers.ts). A
 * published flow's design can't change on Meta, so it is read once; a draft's
 * may have changed, so it is read on every sync.
 */
export async function syncFlows(): Promise<{ synced: number }> {
  const { wabaId } = metaConfig();
  let after: string | undefined;
  let synced = 0;

  do {
    const page = await graph(`${wabaId}/flows`, {
      query: {
        limit: '50',
        fields: 'id,name,status,categories,validation_errors,endpoint_uri',
        ...(after ? { after } : {}),
      },
    });
    for (const f of page?.data ?? []) {
      const row = await prisma.waFlow.upsert({
        where: { metaId: String(f.id) },
        update: {
          name: String(f.name ?? 'Untitled'),
          status: String(f.status ?? 'DRAFT').toUpperCase(),
          categories: Array.isArray(f.categories) ? f.categories.map(String) : [],
          endpointUri: typeof f.endpoint_uri === 'string' ? f.endpoint_uri : null,
          validationErrors: (f.validation_errors as never) ?? undefined,
          lastSyncedAt: new Date(),
        },
        create: {
          metaId: String(f.id),
          name: String(f.name ?? 'Untitled'),
          status: String(f.status ?? 'DRAFT').toUpperCase(),
          categories: Array.isArray(f.categories) ? f.categories.map(String) : [],
          endpointUri: typeof f.endpoint_uri === 'string' ? f.endpoint_uri : null,
          validationErrors: (f.validation_errors as never) ?? undefined,
          lastSyncedAt: new Date(),
        },
        select: { id: true, metaId: true, status: true, flowJson: true },
      });
      if (row.flowJson === null || row.status === 'DRAFT') {
        const design = await fetchFlowJson(row.metaId);
        if (design) {
          await prisma.waFlow.update({
            where: { id: row.id },
            data: { flowJson: design as never },
          });
        }
      }
      // Whether it can be sent, per Meta: best-effort, like the design
      await refreshFlowHealth({ id: row.id, metaId: row.metaId }).catch((err) =>
        logger.warn(
          `WhatsApp Flows sync: no health status for flow ${row.metaId}: ${(err as Error).message}`
        )
      );
      synced += 1;
    }
    after = page?.paging?.cursors?.after;
  } while (after);

  logger.info(`WhatsApp Flows sync complete: ${synced} flow(s)`);
  return { synced };
}

/** Create a flow on Meta (DRAFT) and mirror it locally. */
export async function createFlow(input: {
  name: string;
  categories: string[];
  endpointUri?: string;
}) {
  const { wabaId } = metaConfig();
  const data = await graph(`${wabaId}/flows`, {
    method: 'POST',
    body: {
      name: input.name,
      categories: input.categories,
      ...(input.endpointUri ? { endpoint_uri: input.endpointUri } : {}),
    },
  });
  return prisma.waFlow.create({
    data: {
      metaId: String(data.id),
      name: input.name,
      status: 'DRAFT',
      categories: input.categories,
      endpointUri: input.endpointUri ?? null,
      lastSyncedAt: new Date(),
    },
  });
}

/**
 * Replace a flow's JSON.
 *
 * Meta validates on upload and returns `validation_errors` rather than failing
 * the request, so those are persisted and surfaced instead of being swallowed —
 * an invalid flow that looks saved is worse than a rejected one.
 */
export async function updateFlowJson(id: string, flowJson: unknown) {
  const flow = await getFlow(id);
  // Meta takes the design only as a file upload (multipart, as its docs' `curl -F`
  // does). Sent as a JSON body, every upload was answered "An unknown error has
  // occurred" (code 1) until 17 Nov 2026: the three ready-made forms were created
  // on Meta with its default design, and two were published that way, so sending
  // them failed ("data_exchange … requires having data_api_version").
  const form = new FormData();
  form.append('name', 'flow.json');
  form.append('asset_type', 'FLOW_JSON');
  form.append(
    'file',
    // Indented as the Flows page's editor shows it, so the lines Meta's report
    // points at are the editor's lines
    new Blob([JSON.stringify(flowJson, null, 2)], { type: 'application/json' }),
    'flow.json'
  );
  const data = await graph(`${flow.metaId}/assets`, { method: 'POST', body: form });
  const saved = await prisma.waFlow.update({
    where: { id },
    data: {
      flowJson: flowJson as never,
      validationErrors: data?.validation_errors ?? undefined,
      lastSyncedAt: new Date(),
    },
  });
  // A builder form reading choice lists from our endpoint: Meta must know where
  // the endpoint is, or the form can't open
  const { isBuilderEndpointDesign } = await import('./whatsapp-flow-sources/builder-endpoint');
  if (isBuilderEndpointDesign(flowJson) && !flow.dataSource) {
    const endpointUri = flowsEndpointUri();
    if (!endpointUri) {
      throw new AppError(
        'This form reads choice lists from our endpoint, which is not set up here (WEBHOOK_CALLBACK_URL).',
        409,
        'WA_FLOW_ENDPOINT_MISSING'
      );
    }
    if (flow.endpointUri !== endpointUri) return updateFlowMeta(id, { endpointUri });
  }
  return saved;
}

/**
 * Publish. Irreversible in one direction: a published flow can be deprecated but
 * never returned to draft, so the caller is expected to confirm first.
 */
export async function publishFlow(id: string) {
  const flow = await getFlow(id);
  await graph(`${flow.metaId}/publish`, { method: 'POST' });
  return prisma.waFlow.update({
    where: { id },
    data: { status: 'PUBLISHED', lastSyncedAt: new Date() },
  });
}

/**
 * The data-exchange endpoint Meta calls for ready-made forms
 * (POST /api/v1/webhooks/flows-data), from WEBHOOK_CALLBACK_URL, the public
 * webhook base. Null unless it is HTTPS: Meta refuses anything else.
 */
export function flowsEndpointUri(): string | null {
  const base = (env.WEBHOOK_CALLBACK_URL ?? '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^/\s]+/i.test(base) ? `${base}/flows-data` : null;
}

/**
 * Create one of the ready-made forms (whatsapp-flow-sources) on Meta: a DRAFT
 * flow pointing at our data endpoint, with the form's design uploaded. The admin
 * previews it, then publishes it like any other flow.
 */
export async function createFlowFromSource(input: {
  source: FlowDataSourceKey;
  name?: string | null;
}) {
  const { dataSourceFor } = await import('./whatsapp-flow-sources');
  const source = dataSourceFor(input.source);
  if (!source) throw new AppError('Unknown ready-made form', 400, 'WA_FLOW_SOURCE_UNKNOWN');
  if (!env.WA_FLOW_PRIVATE_KEY) {
    throw new AppError(
      'Ready-made forms answer through the encrypted Flows endpoint. Set WA_FLOW_PRIVATE_KEY ' +
        'and upload its public key to Meta first.',
      409,
      'WA_FLOW_KEY_MISSING'
    );
  }
  const endpointUri = flowsEndpointUri();
  if (!endpointUri) {
    throw new AppError(
      "Ready-made forms need the API's public HTTPS address for Meta to call: set WEBHOOK_CALLBACK_URL.",
      409,
      'WA_FLOW_ENDPOINT_MISSING'
    );
  }
  const name = (input.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || source.defaultName;
  const created = await createFlow({ name, categories: source.categories, endpointUri });
  // Named before the design goes up: should the upload fail, the draft is still
  // recognisably this form, and "Upload the design again" can finish the job
  await prisma.waFlow.update({ where: { id: created.id }, data: { dataSource: source.key } });
  try {
    return await updateFlowJson(created.id, source.flowJson());
  } catch (err) {
    // The draft is made: say so, or the page reads as nothing happening and the
    // draft that appears on a reload carries Meta's default design
    const reason = err instanceof Error ? err.message : String(err);
    throw new AppError(
      `The draft "${name}" was created, but its design didn't upload to Meta (${reason}). ` +
        'Use "Upload design again" on the draft before trying or publishing it.',
      502,
      'WA_FLOW_DESIGN_UPLOAD_FAILED'
    );
  }
}

/**
 * Upload a ready-made form's current design to its DRAFT flow again: after a
 * failed first upload, or when a release changed the design. A published flow's
 * JSON is fixed on Meta, so it is refused.
 */
export async function uploadSourceDesign(id: string) {
  const flow = await getFlow(id);
  const { dataSourceFor } = await import('./whatsapp-flow-sources');
  const source = dataSourceFor(flow.dataSource);
  if (!source) {
    throw new AppError('This flow is not a ready-made form', 400, 'WA_FLOW_NOT_FROM_SOURCE');
  }
  if (flow.status !== 'DRAFT') {
    throw new AppError(
      "A published flow's design can't change on Meta. Create the form again to use the new design.",
      409,
      'WA_FLOW_NOT_DRAFT'
    );
  }
  return updateFlowJson(id, source.flowJson());
}

/** Deprecate a published flow. It stops being sendable; existing sessions finish. */
export async function deprecateFlow(id: string) {
  const flow = await getFlow(id);
  await graph(`${flow.metaId}/deprecate`, { method: 'POST' });
  return prisma.waFlow.update({
    where: { id },
    data: { status: 'DEPRECATED', lastSyncedAt: new Date() },
  });
}

/** Delete a DRAFT flow. Meta refuses for anything published. */
export async function deleteFlow(id: string) {
  const flow = await getFlow(id);
  await graph(String(flow.metaId), { method: 'DELETE' });
  await prisma.waFlow.delete({ where: { id } });
  return { deleted: true };
}

/**
 * A short-lived web preview URL, so the flow can be reviewed without sending it
 * to a real customer. Meta expires these, so the expiry is stored alongside.
 */
export async function getFlowPreview(id: string) {
  const flow = await getFlow(id);
  const data = await graph(String(flow.metaId), { query: { fields: 'preview.invalidate(false)' } });
  const url: string | undefined = data?.preview?.preview_url;
  const expires = data?.preview?.expires_at ? new Date(data.preview.expires_at) : null;
  await prisma.waFlow.update({
    where: { id },
    data: { previewUrl: url ?? null, previewExpires: expires },
  });
  return { previewUrl: url ?? null, expiresAt: expires };
}

/**
 * A flow's sending health as Meta reports it (`health_status`), in our shape:
 * whether it can be sent, and for each entity that decides it (the flow, the
 * WABA, the business, the app) why not, with Meta's suggested fix.
 */
export interface FlowHealth {
  /** AVAILABLE | LIMITED | BLOCKED, or null when Meta said nothing */
  canSend: string | null;
  entities: Array<{
    type: string;
    id: string;
    canSend: string | null;
    errors: Array<{ code: number | null; description: string; solution: string | null }>;
  }>;
}

function healthFrom(raw: unknown): FlowHealth | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const upper = (v: unknown) => (typeof v === 'string' && v ? v.toUpperCase() : null);
  const objects = (v: unknown): Array<Record<string, unknown>> =>
    Array.isArray(v)
      ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      : [];
  return {
    canSend: upper(r.can_send_message),
    entities: objects(r.entities).map((e) => ({
      type: String(e.entity_type ?? ''),
      id: String(e.id ?? ''),
      canSend: upper(e.can_send_message),
      errors: objects(e.errors).map((x) => ({
        code: Number.isFinite(Number(x.error_code)) ? Number(x.error_code) : null,
        description: String(x.error_description ?? ''),
        solution:
          typeof x.possible_solution === 'string' && x.possible_solution
            ? x.possible_solution
            : null,
      })),
    })),
  };
}

/** Ask Meta whether the flow can be sent, and keep the answer on the row. */
export async function refreshFlowHealth(flow: {
  id: string;
  metaId: string;
}): Promise<FlowHealth | null> {
  const data = await graph(String(flow.metaId), { query: { fields: 'health_status' } });
  const health = healthFrom(data.health_status);
  await prisma.waFlow.update({
    where: { id: flow.id },
    data: {
      healthStatus: health ? (health as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      healthCheckedAt: new Date(),
    },
  });
  return health;
}

/**
 * Change a flow's name, categories or data endpoint on Meta. A flow's design is
 * not part of this (that is updateFlowJson). Meta refuses what it won't allow
 * for the flow's state, and that refusal reaches the operator as it is.
 */
export async function updateFlowMeta(
  id: string,
  patch: { name?: string; categories?: string[]; endpointUri?: string }
) {
  const flow = await getFlow(id);
  if (
    patch.endpointUri !== undefined &&
    flow.dataSource &&
    patch.endpointUri !== flow.endpointUri
  ) {
    throw new AppError(
      "A ready-made form is answered by Hire Adda's own endpoint, so its address can't change.",
      409,
      'WA_FLOW_ENDPOINT_FIXED'
    );
  }
  const body: Record<string, unknown> = {};
  if (patch.name !== undefined) body.name = patch.name.replace(/\s+/g, ' ').trim();
  if (patch.categories !== undefined) body.categories = patch.categories;
  if (patch.endpointUri !== undefined) body.endpoint_uri = patch.endpointUri.trim();
  if (Object.keys(body).length === 0) return flow;
  await graph(String(flow.metaId), { method: 'POST', body });
  // Read back what Meta now holds, and what it says about the design under it
  const fresh = await graph(String(flow.metaId), {
    query: { fields: 'name,status,categories,endpoint_uri,validation_errors' },
  }).catch(() => null);
  return prisma.waFlow.update({
    where: { id },
    data: {
      name:
        typeof fresh?.name === 'string'
          ? fresh.name
          : ((body.name as string | undefined) ?? flow.name),
      categories: Array.isArray(fresh?.categories)
        ? (fresh.categories as unknown[]).map(String)
        : (patch.categories ?? flow.categories),
      endpointUri:
        typeof fresh?.endpoint_uri === 'string'
          ? fresh.endpoint_uri
          : (patch.endpointUri?.trim() ?? flow.endpointUri),
      ...(fresh
        ? {
            status: String(fresh.status ?? flow.status).toUpperCase(),
            validationErrors: (fresh.validation_errors as never) ?? Prisma.JsonNull,
          }
        : {}),
      lastSyncedAt: new Date(),
    },
  });
}

/**
 * Duplicate a flow as a new DRAFT: Meta copies its design (clone_flow_id).
 *
 * A published flow can't change, so this is how one gets a next version: the
 * copy is edited and published, and the old one deprecated when the copy has
 * taken over. Meta takes no endpoint on a copy of a design below Flow JSON 3.0.
 */
export async function cloneFlow(id: string, input: { name: string }) {
  const source = await getFlow(id);
  const { wabaId } = metaConfig();
  const name = input.name.replace(/\s+/g, ' ').trim().slice(0, 200);
  const info = await graph(String(source.metaId), { query: { fields: 'json_version' } }).catch(
    () => null
  );
  const version = parseFloat(String(info?.json_version ?? ''));
  const endpointUri = source.endpointUri && !(version < 3) ? source.endpointUri : null;
  const categories = source.categories.length > 0 ? source.categories : ['OTHER'];
  const data = await graph(`${wabaId}/flows`, {
    method: 'POST',
    body: {
      name,
      categories,
      clone_flow_id: source.metaId,
      ...(endpointUri ? { endpoint_uri: endpointUri } : {}),
    },
  });
  const metaId = String(data.id);
  const created = await prisma.waFlow.create({
    data: {
      metaId,
      name,
      status: 'DRAFT',
      categories,
      endpointUri,
      // The same form, answered by the same code
      dataSource: source.dataSource,
      flowJson: (source.flowJson as never) ?? undefined,
      lastSyncedAt: new Date(),
    },
  });
  // The design Meta copied, and what it reports about it
  const [design, meta] = await Promise.all([
    fetchFlowJson(metaId),
    graph(metaId, { query: { fields: 'validation_errors' } }).catch(() => null),
  ]);
  return prisma.waFlow.update({
    where: { id: created.id },
    data: {
      ...(design ? { flowJson: design as never } : {}),
      ...(meta ? { validationErrors: (meta.validation_errors as never) ?? Prisma.JsonNull } : {}),
    },
  });
}

/**
 * A flow's design for the editor: a draft's as Meta holds it now (it may have
 * been edited in Meta's Flow Builder since the last sync), with Meta's current
 * validation report; a published one's as kept. `editable` is false for a
 * published flow (Meta fixes its design) and for a ready-made form, whose design comes
 * with the code that answers it.
 */
export async function getFlowDesign(id: string) {
  const flow = await getFlow(id);
  let flowJson = flow.flowJson as unknown;
  let validationErrors = flow.validationErrors as unknown;
  if (flow.status === 'DRAFT' || flowJson === null) {
    const [fresh, meta] = await Promise.all([
      fetchFlowJson(flow.metaId),
      graph(String(flow.metaId), { query: { fields: 'validation_errors' } }).catch(() => null),
    ]);
    if (fresh) flowJson = fresh;
    if (meta) validationErrors = meta.validation_errors ?? null;
    if (fresh || meta) {
      await prisma.waFlow.update({
        where: { id },
        data: {
          ...(fresh ? { flowJson: fresh as never } : {}),
          ...(meta
            ? { validationErrors: (meta.validation_errors as never) ?? Prisma.JsonNull }
            : {}),
        },
      });
    }
  }
  return {
    id: flow.id,
    name: flow.name,
    status: flow.status,
    endpointUri: flow.endpointUri,
    dataSource: flow.dataSource,
    flowJson: flowJson ?? null,
    validationErrors: validationErrors ?? null,
    editable: flow.status === 'DRAFT' && !flow.dataSource,
  };
}

/** Rows per UTC day since `since`: a Flow's sends, or its submissions. */
async function dailyCounts(
  kind: 'send' | 'submission',
  key: string,
  since: Date
): Promise<Map<string, number>> {
  const rows =
    kind === 'send'
      ? await prisma.$queryRaw<Array<{ day: string; n: bigint | number }>>`
          SELECT to_char(date_trunc('day', m."createdAt"), 'YYYY-MM-DD') AS day, count(*) AS n
            FROM "WaMessage" m
           WHERE m."flowMetaId" = ${key}
             AND m."direction" = 'OUTBOUND'
             AND m."status" IN ('SENT', 'DELIVERED', 'READ')
             AND m."createdAt" >= ${since}
           GROUP BY 1`
      : await prisma.$queryRaw<Array<{ day: string; n: bigint | number }>>`
          SELECT to_char(date_trunc('day', r."submittedAt"), 'YYYY-MM-DD') AS day, count(*) AS n
            FROM "WaFlowResponse" r
           WHERE r."flowId" = ${key}
             AND r."submittedAt" >= ${since}
           GROUP BY 1`;
  return new Map(rows.map((r) => [r.day, Number(r.n)]));
}

/**
 * How a flow is doing: what was sent (and delivered, read, failed), how many of
 * those sends came back submitted (exact, by token), every submission in the
 * window, a day-by-day trend, and Meta's health status, asked afresh.
 *
 * Sends are counted from when messages began recording the Flow they open
 * (`trackingSince`), so a flow sent before that shows its submissions without
 * the sends behind them. A ready-made form also shows what our endpoint did for it
 * (whatsapp-flow-endpoint-stats): Meta retired its own endpoint metrics in
 * April 2026.
 */
export async function getFlowAnalytics(id: string, days: number) {
  const flow = await getFlow(id);
  const since = new Date(Date.now() - days * DAY_MS);
  const [statuses, counts, submissions, first, sendDays, submitDays] = await Promise.all([
    prisma.waMessage.groupBy({
      by: ['status'],
      where: { flowMetaId: flow.metaId, direction: 'OUTBOUND', createdAt: { gte: since } },
      _count: { _all: true },
    }),
    flowSendCounts(since, flow.metaId),
    prisma.waFlowResponse.count({ where: { flowId: flow.id, submittedAt: { gte: since } } }),
    prisma.waMessage.findFirst({
      where: { flowMetaId: flow.metaId },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    }),
    dailyCounts('send', flow.metaId, since),
    dailyCounts('submission', flow.id, since),
  ]);
  const n = (status: string) => statuses.find((r) => r.status === status)?._count._all ?? 0;
  const sent = n('SENT') + n('DELIVERED') + n('READ');
  const completed = counts.get(flow.metaId)?.completed ?? 0;

  let health = (flow.healthStatus as unknown as FlowHealth | null) ?? null;
  let healthCheckedAt = flow.healthCheckedAt;
  try {
    health = await refreshFlowHealth(flow);
    healthCheckedAt = new Date();
  } catch (err) {
    logger.warn(
      `WhatsApp Flows: no health status for flow ${flow.metaId}: ${(err as Error).message}`
    );
  }

  const daily: Array<{ day: string; sent: number; submissions: number }> = [];
  const start = Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), since.getUTCDate());
  for (let t = start; t <= Date.now(); t += DAY_MS) {
    const day = new Date(t).toISOString().slice(0, 10);
    daily.push({ day, sent: sendDays.get(day) ?? 0, submissions: submitDays.get(day) ?? 0 });
  }

  return {
    flowId: flow.id,
    days,
    since: since.toISOString(),
    trackingSince: first?.createdAt.toISOString() ?? null,
    sent,
    delivered: n('DELIVERED') + n('READ'),
    read: n('READ'),
    failed: n('FAILED'),
    completed,
    submissions,
    completionRate: sent > 0 ? completed / sent : null,
    daily,
    health,
    healthCheckedAt: healthCheckedAt ? healthCheckedAt.toISOString() : null,
    endpoint: flow.dataSource ? await flowEndpointStats(flow.id, days) : null,
  };
}

export interface FlowResponseFilters {
  /** One flow's id, or 'none' for submissions no flow could be matched to */
  flow?: string;
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
}

/**
 * Submissions, newest first, as people read them: who sent each (with the
 * conversation to open), which flow it came from, and every answer under the
 * label the form showed (whatsapp-flow-answers.ts). The raw answers ride along,
 * minus our correlation token, for anyone who needs the exact values.
 */
export async function listFlowResponses(filters: FlowResponseFilters = {}) {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(filters.limit ?? 20)));
  const where: Prisma.WaFlowResponseWhereInput = {
    ...(filters.flow === 'none' ? { flowId: null } : filters.flow ? { flowId: filters.flow } : {}),
    ...(filters.from || filters.to
      ? {
          submittedAt: {
            ...(filters.from ? { gte: filters.from } : {}),
            ...(filters.to ? { lte: filters.to } : {}),
          },
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.waFlowResponse.findMany({
      where,
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.waFlowResponse.count({ where }),
  ]);

  // Neither the flow nor the contact is a Prisma relation on the row's side that
  // a page needs whole: one query each for the page, not one per row. A flow's
  // design is read once however many of its submissions the page holds.
  const flowIds = [...new Set(rows.map((r) => r.flowId).filter((id): id is string => !!id))];
  const contactIds = [...new Set(rows.map((r) => r.contactId))];
  const [flows, contacts] = await Promise.all([
    flowIds.length
      ? prisma.waFlow.findMany({
          where: { id: { in: flowIds } },
          select: { id: true, name: true, status: true, flowJson: true, dataSource: true },
        })
      : Promise.resolve([]),
    contactIds.length
      ? prisma.waContact.findMany({
          where: { id: { in: contactIds } },
          select: { id: true, name: true, phone: true },
        })
      : Promise.resolve([]),
  ]);
  const flowById = new Map(flows.map((f) => [f.id, f]));
  const contactById = new Map(contacts.map((c) => [c.id, c]));
  const catalogs = new Map(flows.map((f) => [f.id, flowFieldCatalog(f.flowJson)]));

  // The ready-made forms submit ids (a job, an application, a plan): named here
  const { answerOverridesForResponses } = await import('./whatsapp-flow-sources');
  const overrides = await answerOverridesForResponses(
    rows.map((r) => ({
      dataSource: r.flowId ? flowById.get(r.flowId)?.dataSource : null,
      answers: r.responseJson,
    }))
  );

  const items = rows.map((r, i) => {
    const flow = r.flowId ? flowById.get(r.flowId) : undefined;
    const contact = contactById.get(r.contactId);
    return {
      id: r.id,
      submittedAt: r.submittedAt,
      conversationId: r.conversationId,
      flow: flow ? { id: flow.id, name: flow.name, status: flow.status } : null,
      contact: contact
        ? {
            id: contact.id,
            name: contact.name,
            // An erased contact's number is a sentinel, not a number
            phone: contact.phone && !contact.phone.startsWith('erased:') ? contact.phone : null,
          }
        : null,
      fields: describeFlowAnswers(
        r.responseJson,
        flow ? catalogs.get(flow.id) : undefined,
        overrides[i]
      ),
      answers: rawFlowAnswers(r.responseJson),
    };
  });
  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
}

/**
 * Promote an inbound `nfm_reply` into a queryable submission row.
 *
 * The inbound worker already parsed the reply into WaMessage.payload, where
 * nothing read it — so what a customer actually filled in was captured and
 * invisible. Best-effort: a failure here must never break message ingestion.
 */
export async function recordFlowResponse(input: {
  conversationId: string;
  contactId: string;
  messageId: string;
  flowToken?: string | null;
  responseJson: unknown;
}): Promise<void> {
  try {
    // Meta puts the token INSIDE response_json (`{"flow_token": ..., ...answers}`),
    // not beside it on nfm_reply, so a caller passing only the sibling had
    // nothing: every submission was filed under no token and no flow.
    const answers =
      input.responseJson &&
      typeof input.responseJson === 'object' &&
      !Array.isArray(input.responseJson)
        ? (input.responseJson as Record<string, unknown>)
        : null;
    const flowToken =
      input.flowToken ?? (typeof answers?.flow_token === 'string' ? answers.flow_token : null);

    // A ready-made (dynamic) form's token is signed and names its flow outright
    const signed = readFlowToken(flowToken, { ignoreAge: true });
    let flowId: string | null = signed
      ? ((
          await prisma.waFlow
            .findUnique({ where: { id: signed.flowId }, select: { id: true } })
            .catch(() => null)
        )?.id ?? null)
      : null;

    // The reply carries the token we sent, not the flow id, so resolve the flow
    // through the token when we can and leave it null rather than guessing.
    if (!flowId && flowToken) {
      const flow = await prisma.waFlowResponse
        .findFirst({ where: { flowToken }, select: { flowId: true } })
        .catch(() => null);
      flowId = flow?.flowId ?? null;
    }

    // The lookup above can only ever find a flow on the SECOND submission under
    // one token — nothing seeds that table with a flowId — so in practice every
    // row landed with `flowId: null` and the Flows page's per-flow response list
    // was empty however many customers completed the Flow. A token minted by the
    // template send path names the Flow itself (see mintTemplateFlowToken), so
    // decode it when the lookup comes back empty.
    if (!flowId) {
      const metaId = metaFlowIdFromToken(flowToken);
      if (metaId) {
        flowId =
          (
            await prisma.waFlow
              .findUnique({ where: { metaId }, select: { id: true } })
              .catch(() => null)
          )?.id ?? null;
      }
    }

    // A token we did not mint (one an operator set when sending) still names
    // its send: the outbound message carrying it records the Flow it opened
    if (!flowId && flowToken) {
      const sentWith = await prisma.waMessage
        .findFirst({ where: { flowToken, direction: 'OUTBOUND' }, select: { flowMetaId: true } })
        .catch(() => null);
      if (sentWith?.flowMetaId) {
        flowId =
          (
            await prisma.waFlow
              .findUnique({ where: { metaId: sentWith.flowMetaId }, select: { id: true } })
              .catch(() => null)
          )?.id ?? null;
      }
    }

    // Unique per message: a re-delivered webhook fails here, before the
    // completion step below, so a form's answers are acted on once
    await prisma.waFlowResponse.create({
      data: {
        conversationId: input.conversationId,
        contactId: input.contactId,
        messageId: input.messageId,
        flowToken,
        flowId,
        responseJson: input.responseJson as never,
      },
    });

    // Photos and documents it took (photo / document pickers): kept with it
    const files = answers
      ? Object.values(answers)
          .flatMap((v) => (Array.isArray(v) ? v : []))
          .filter(
            (f): f is { id: string; mime_type?: string } =>
              !!f && typeof f === 'object' && typeof (f as { id?: unknown }).id === 'string'
          )
          .map((f) => ({ id: f.id, mime: typeof f.mime_type === 'string' ? f.mime_type : null }))
      : [];
    if (files.length > 0) {
      const { archiveFlowFiles } = await import('./whatsapp-media.service');
      void archiveFlowFiles(files).catch(() => undefined);
    }

    // For lead scoring and automations ("form submitted → tag and tell someone")
    const { contactEvent } = await import('./whatsapp-contact-events');
    contactEvent('flow_submitted', input.contactId, {
      flowId,
      conversationId: input.conversationId,
      ...(answers ? { answers } : {}),
    });

    if (signed && flowId && answers) {
      const { completeDynamicFlow } = await import('./whatsapp-flow-sources');
      await completeDynamicFlow({
        flowId,
        conversationId: input.conversationId,
        contactId: input.contactId,
        flowToken,
        answers,
      });
    }
  } catch (err) {
    logger.warn(
      `Failed to record WhatsApp Flow response for message ${input.messageId}: ` +
        `${err instanceof Error ? err.message : String(err)}`
    );
  }
}
