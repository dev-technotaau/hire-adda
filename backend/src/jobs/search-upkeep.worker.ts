/** Scheduler handlers for search upkeep (search-upkeep.queue.ts). */

export async function handleSearchIntegrityCheck(): Promise<void> {
  const { searchService } = await import('../services/search.service');
  await searchService.checkIntegrity();
}

export async function handleSearchSuggestionsRebuild(): Promise<void> {
  const { searchService } = await import('../services/search.service');
  await searchService.backfillSuggestions();
}

export async function handleJobLandingsRebuild(): Promise<void> {
  const { rebuildJobLandingCatalogue } = await import('../services/landing-catalogue.service');
  await rebuildJobLandingCatalogue();
}
