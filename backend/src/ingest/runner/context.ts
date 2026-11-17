import {
  JobSourceLegalBasis,
  type JobFieldPolicy,
  type JobIngestRun,
  type JobPublishMode,
  type JobRoute,
  type JobSource,
  type JobSourceBoard,
} from '@prisma/client';
import { prisma } from '../../config/prisma';
import { decryptField } from '../../utils/encryption';
import { connectorFor } from '../connectors/registry';
import type { SourceConnector } from '../connectors/types';
import { resolveSourcePolicy, type SourcePolicy } from '../policy/source-policy';
import { resolveFieldPolicy, type FieldPolicy } from '../policy/field-policy';
import { getGlobalSettings, type GlobalSettings } from '../policy/global-settings';
import { loadMappingEngine, type MappingEngine } from '../pipeline/mapping';
import { loadBlocklist, type Blocklist } from '../pipeline/blocklist';
import { getSkillsDictionary, type SkillsDictionary } from '../pipeline/skills';
import type { ConnectorCapabilities, ConnectorRunInfo } from '../types';

/**
 * Everything one run needs, loaded once: the source with its route and
 * board, the effective policies, the mapping rules, the blocklist, the
 * skills dictionary and the global settings.
 */

export type SourceWithRoute = JobSource & { route: JobRoute; fieldPolicy: JobFieldPolicy | null };

export interface RunContext {
  run: JobIngestRun;
  source: SourceWithRoute;
  board: JobSourceBoard | null;
  connector: SourceConnector;
  capabilities: ConnectorCapabilities;
  policy: SourcePolicy;
  fields: FieldPolicy;
  publishMode: JobPublishMode;
  settings: GlobalSettings;
  mapping: MappingEngine;
  blocklist: Blocklist;
  skills: SkillsDictionary;
  info: ConnectorRunInfo;
}

/** The publish mode in force: the source's own, else its route's (D28). */
export function effectivePublishMode(source: {
  publishMode: JobPublishMode | null;
  route: { publishMode: JobPublishMode };
}): JobPublishMode {
  return source.publishMode ?? source.route.publishMode;
}

/** Decrypt a source's credentials (a JSON object of named secrets). */
export function decryptCredentials(credentialsEnc: string | null): Record<string, string> | null {
  if (!credentialsEnc) return null;
  try {
    const parsed = JSON.parse(decryptField(credentialsEnc)) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return null;
  }
}

export async function loadSource(sourceId: string): Promise<SourceWithRoute | null> {
  return prisma.jobSource.findUnique({
    where: { id: sourceId },
    include: { route: true, fieldPolicy: true },
  });
}

/** The effective policy and field policy of a source (and board). */
export async function policiesFor(
  source: SourceWithRoute,
  board: Pick<JobSourceBoard, 'legalBasis'> | null,
  settings?: GlobalSettings
): Promise<{ policy: SourcePolicy; fields: FieldPolicy }> {
  const s = settings ?? (await getGlobalSettings());
  const policy = resolveSourcePolicy({
    defaultWeight: s.ranking.defaultExternalWeight,
    category: source.category,
    routeDefaults: source.route.defaults,
    sourcePolicy: source.policy,
    licence: {
      legalBasis: source.legalBasis,
      boardLegalBasis: board?.legalBasis ?? null,
      publicApiFullText: s.publicApiFullText,
    },
  });
  const routePolicy = await prisma.jobFieldPolicy.findUnique({
    where: { routeId: source.routeId },
  });
  const fields = resolveFieldPolicy({
    route: routePolicy?.fields,
    source: source.fieldPolicy?.fields,
    policy,
  });
  return { policy, fields };
}

/**
 * `boardId`: the board whose records a source-wide run reads again (stored
 * items processed again, items.ts processInbound), so they are read as their
 * board's own runs read them; the run itself stays the source's.
 */
export async function loadRunContext(
  run: JobIngestRun,
  opts: { boardId?: string | null } = {}
): Promise<RunContext> {
  const source = await loadSource(run.sourceId);
  if (!source) throw new Error(`Source ${run.sourceId} not found`);
  const boardId = run.boardId ?? opts.boardId ?? null;
  const board = boardId ? await prisma.jobSourceBoard.findUnique({ where: { id: boardId } }) : null;
  const connector = connectorFor(source.kind);
  const config = (source.config ?? {}) as Record<string, unknown>;
  const settings = await getGlobalSettings({ fresh: true });
  const { policy, fields } = await policiesFor(source, board, settings);
  const [mapping, blocklist, skills] = await Promise.all([
    loadMappingEngine(source.id),
    loadBlocklist(source.id),
    getSkillsDictionary(),
  ]);
  return {
    run,
    source,
    board,
    connector,
    capabilities: connector.capabilities(config),
    policy,
    fields,
    publishMode: effectivePublishMode(source),
    settings,
    mapping,
    blocklist,
    skills,
    info: {
      sourceId: source.id,
      sourceKey: source.key,
      kind: source.kind,
      medium: source.medium,
      config,
      // A board's own key (an employer who connected its ATS) over the source's.
      credentials: board?.credentialsEnc
        ? {
            ...(decryptCredentials(source.credentialsEnc) ?? {}),
            ...(decryptCredentials(board.credentialsEnc) ?? {}),
          }
        : decryptCredentials(source.credentialsEnc),
      massChangeSharePct: policy.expiry.massChangeSharePct,
      board: board
        ? {
            id: board.id,
            boardKey: board.boardKey,
            etag: board.etag,
            lastModified: board.lastModified,
            careersUrl: board.careersUrl,
            primaryDomain: board.primaryDomain,
            displayName: board.displayName,
            config: (board.config ?? null) as Record<string, unknown> | null,
            lastIndiaCount: board.lastIndiaCount,
          }
        : null,
    },
  };
}

/**
 * The registered employer whose own jobs these are, when it consented: a
 * board it connected, or a feed source it connected ("Connect your ATS",
 * free-routes §5.3). Such jobs attach to its company instead of being
 * suppressed as a sales lead.
 */
export function consentedCompanyIdFor(
  source: Pick<JobSource, 'legalBasis' | 'config'>,
  board: Pick<JobSourceBoard, 'legalBasis' | 'companyId'> | null | undefined
): string | null {
  if (board) {
    return board.legalBasis === JobSourceLegalBasis.EMPLOYER_CONSENT ? board.companyId : null;
  }
  const connected = (source.config as { connectedCompanyId?: unknown } | null)?.connectedCompanyId;
  return source.legalBasis === JobSourceLegalBasis.EMPLOYER_CONSENT && typeof connected === 'string'
    ? connected
    : null;
}
