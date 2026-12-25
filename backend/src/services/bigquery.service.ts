import { bigqueryClient } from '../config/bigquery';
import logger from '../config/logger';
import { isFeatureEnabled } from '../config/feature-flags';

const DATASET_ID = 'hire_adda_analytics';

function getDataset() {
  if (!bigqueryClient) return null;
  return bigqueryClient.dataset(DATASET_ID);
}

/**
 * Tables the app creates itself on first use. The older analytics tables
 * (user_events, job_events…) were created by hand; the external jobs engine's
 * run summaries (one row per ingest run, never per job) and its daily
 * per-source rollups arrive with their schemas here, partitioned by day.
 */
const OWNED_TABLES: Record<
  string,
  { fields: Array<{ name: string; type: string; mode?: string }> }
> = {
  ingest_run_events: {
    fields: [
      { name: 'event_type', type: 'STRING', mode: 'REQUIRED' },
      { name: 'timestamp', type: 'TIMESTAMP', mode: 'REQUIRED' },
      { name: 'runId', type: 'STRING', mode: 'REQUIRED' },
      { name: 'sourceId', type: 'STRING' },
      { name: 'sourceKey', type: 'STRING' },
      { name: 'routeId', type: 'STRING' },
      { name: 'medium', type: 'STRING' },
      { name: 'boardId', type: 'STRING' },
      { name: 'operation', type: 'STRING' },
      { name: 'trigger', type: 'STRING' },
      { name: 'status', type: 'STRING' },
      { name: 'complete', type: 'BOOL' },
      { name: 'durationMs', type: 'INT64' },
      { name: 'fetched', type: 'INT64' },
      { name: 'parsed', type: 'INT64' },
      { name: 'inScope', type: 'INT64' },
      { name: 'created', type: 'INT64' },
      { name: 'updated', type: 'INT64' },
      { name: 'unchanged', type: 'INT64' },
      { name: 'published', type: 'INT64' },
      { name: 'held', type: 'INT64' },
      { name: 'staged', type: 'INT64' },
      { name: 'quarantined', type: 'INT64' },
      { name: 'rejected', type: 'INT64' },
      { name: 'duplicates', type: 'INT64' },
      { name: 'closed', type: 'INT64' },
      { name: 'reopened', type: 'INT64' },
      { name: 'errors', type: 'INT64' },
      { name: 'bytes', type: 'INT64' },
    ],
  },
  // One row per source per day (IST), from the engine's nightly rollup.
  ingest_source_daily: {
    fields: [
      { name: 'event_type', type: 'STRING', mode: 'REQUIRED' },
      { name: 'timestamp', type: 'TIMESTAMP', mode: 'REQUIRED' },
      { name: 'day', type: 'DATE', mode: 'REQUIRED' },
      { name: 'sourceId', type: 'STRING', mode: 'REQUIRED' },
      { name: 'sourceKey', type: 'STRING' },
      { name: 'activeJobs', type: 'INT64' },
      { name: 'newJobs', type: 'INT64' },
      { name: 'updatedJobs', type: 'INT64' },
      { name: 'closedJobs', type: 'INT64' },
      { name: 'purgedJobs', type: 'INT64' },
      { name: 'fetched', type: 'INT64' },
      { name: 'published', type: 'INT64' },
      { name: 'held', type: 'INT64' },
      { name: 'rejected', type: 'INT64' },
      { name: 'quarantined', type: 'INT64' },
      { name: 'duplicates', type: 'INT64' },
      { name: 'runs', type: 'INT64' },
      { name: 'failedRuns', type: 'INT64' },
      { name: 'suspectRuns', type: 'INT64' },
      { name: 'detailViews', type: 'INT64' },
      { name: 'outboundClicks', type: 'INT64' },
      { name: 'uniqueClickers', type: 'INT64' },
      { name: 'saves', type: 'INT64' },
      { name: 'reports', type: 'INT64' },
      { name: 'listLagP50Sec', type: 'INT64' },
      { name: 'listLagP95Sec', type: 'INT64' },
      { name: 'removeLagP95Sec', type: 'INT64' },
    ],
  },
};
const ensuredTables = new Set<string>();

/** Create one of OWNED_TABLES if it doesn't exist yet (once per process). */
async function ensureOwnedTable(table: string): Promise<void> {
  const spec = OWNED_TABLES[table];
  if (!spec || ensuredTables.has(table)) return;
  const dataset = getDataset();
  if (!dataset) return;
  try {
    const ref = dataset.table(table);
    const [exists] = await ref.exists();
    if (!exists) {
      await ref.create({
        schema: { fields: spec.fields },
        timePartitioning: { type: 'DAY', field: 'timestamp' },
      });
      logger.info(`BigQuery table created: ${DATASET_ID}.${table}`);
    }
    ensuredTables.add(table);
  } catch (error) {
    logger.debug(`BigQuery table ${table} not ensured: ${(error as Error).message}`);
  }
}

// ── BigQuery service ──

export const bigqueryService = {
  /**
   * Insert an analytics event row (fire-and-forget).
   */
  async insertEvent(table: string, data: Record<string, unknown>): Promise<void> {
    if (!(await isFeatureEnabled('enableBigQuery'))) return;
    const dataset = getDataset();
    if (!dataset) return;
    await ensureOwnedTable(table);

    try {
      // Unknown fields are dropped rather than failing the row: an event can
      // carry more than its table's columns (external jobs' source fields).
      await dataset.table(table).insert(
        [
          {
            ...data,
            timestamp: new Date().toISOString(),
          },
        ],
        { ignoreUnknownValues: true }
      );
    } catch (error) {
      // Don't fail on insert errors — analytics is best-effort
      logger.debug(`BigQuery insert to ${table} failed: ${(error as Error).message}`);
    }
  },
};
