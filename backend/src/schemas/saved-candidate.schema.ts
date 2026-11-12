import { z } from 'zod';

// The candidates' user ids, as the saved list and search results' `userId`
// give them. A page shows up to 100 and a selection carries across pages.
const candidateUserIds = z
  .array(z.string().uuid())
  .min(1, 'Choose at least one candidate')
  .max(500, 'At most 500 candidates at a time');

/** Saving many candidates at once (Find Candidates' bulk bar). */
export const bulkSaveCandidatesSchema = z.object({
  body: z.object({ candidateIds: candidateUserIds }),
});

/** Removing many saved candidates at once (the saved list's bulk bar). */
export const bulkRemoveSavedCandidatesSchema = z.object({
  body: z.object({ candidateIds: candidateUserIds }),
});
