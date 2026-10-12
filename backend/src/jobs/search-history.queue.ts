/**
 * search-history.queue — registers the recurring sweep on the shared
 * scheduler queue. Cron: every 30 minutes (`*\/30 * * * *`).
 *
 * The actual handler lives in `search-history.worker.ts` and is wired
 * into the unified scheduler worker (`scheduler.worker.ts`).
 */

import { scheduleRecurring } from './scheduler.queue';

scheduleRecurring('search-history-sweep', '*/30 * * * *');
