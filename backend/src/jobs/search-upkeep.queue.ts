import { scheduleRecurring } from './scheduler.queue';

/**
 * Search upkeep on the scheduler queue. (The live sync from the database runs
 * on the worker leader: search-sync.poller.ts.)
 *
 *  - `search-integrity-check`      hourly — compare each index with the
 *    database in both directions and queue repairs (services/search-sync.ts).
 *  - `search-suggestions-rebuild`  21:30 UTC (03:00 IST) — rebuild the
 *    autocomplete terms and counts from the database with no downtime. Live
 *    sync only ever adds terms and raises counts, so this drops the terms of
 *    deleted rows and resets the counts.
 */
scheduleRecurring('search-integrity-check', '17 * * * *');
scheduleRecurring('search-suggestions-rebuild', '30 21 * * *');

/**
 * `job-landings-rebuild`  hourly at :07 — the job landing catalogue
 * (services/landing-catalogue.service.ts): the landing pages worth indexing,
 * which the sitemap lists and IndexNow hears about. A read of a catalogue
 * older than an hour also starts a build; this keeps it hourly when nothing
 * reads it.
 */
scheduleRecurring('job-landings-rebuild', '7 * * * *');
