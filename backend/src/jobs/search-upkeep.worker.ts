/** Scheduler handlers for search upkeep (search-upkeep.queue.ts). */
import type { Job } from 'bullmq';

export async function handleSearchIntegrityCheck(): Promise<void> {
  const { searchService } = await import('../services/search.service');
  await searchService.checkIntegrity();
}

/**
 * The suggestion lists rebuilt from every record (nightly, or when an admin
 * asks at /super-admin/suggestions: `requestedBy` is set then).
 */
export async function handleSearchSuggestionsRebuild(job?: Job): Promise<void> {
  const { runRebuild } = await import('../services/suggestions/admin');
  const requestedBy =
    typeof job?.data?.requestedBy === 'string' ? (job.data.requestedBy as string) : null;
  await runRebuild(requestedBy);
}

/**
 * A spelling changed in the records that hold it, after an admin merged or
 * renamed a suggestion-list entry and asked for it (services/suggestions/admin.ts).
 */
export async function handleSuggestionRecordsRewrite(job: Job): Promise<void> {
  const { runRecordRewrite } = await import('../services/suggestions/admin');
  const data = job.data as {
    list?: unknown;
    sourceIds?: unknown;
    fromKeys?: unknown;
    toText?: unknown;
    requestedBy?: unknown;
  };
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  if (typeof data.list !== 'string' || typeof data.toText !== 'string') return;
  await runRecordRewrite({
    list: data.list,
    sourceIds: strings(data.sourceIds),
    fromKeys: strings(data.fromKeys),
    toText: data.toText,
    requestedBy: typeof data.requestedBy === 'string' ? data.requestedBy : null,
  });
}

export async function handleJobLandingsRebuild(): Promise<void> {
  const { rebuildJobLandingCatalogue } = await import('../services/landing-catalogue.service');
  await rebuildJobLandingCatalogue();
}
