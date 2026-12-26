# Audit trail runbook

How Hire Adda's audit trail works, and what to do with it: investigating, exporting for auditors, retention and legal holds, integrity, the database lock, alerts and streaming. The code is in `backend/src/audit/`; every action is listed in [docs/audit-action-catalogue.md](../docs/audit-action-catalogue.md).

## What is recorded

Every entry has the same shape: the action, the record it was on, who acted (a person, the platform, a provider's webhook, a partner's API key, or no one signed in), their role, the outcome (done, failed with the reason, or incomplete), what changed (before and after, credentials redacted, ID numbers such as a PAN cut to their last four characters since 26 Dec 2026), the request and session ids, IP address, user agent, location (Cloudflare's country and city), and where it came from (`web`, `admin`, `api`, `webhook:<name>`, `job:<name>`, `consumer:<event>`, `mirror:<module>`).

- **People's actions**: every route that changes data writes an entry (`audit()` in its chain), or is on the exemption list with a reason (`backend/src/audit/route-exemptions.ts`). Sign-ins (password, Google, LinkedIn, Firebase, passkey, second factor), sign-outs, registrations, password resets, email/mobile/WhatsApp changes, consents, passkeys and sessions are all entries, failed attempts included, with the email tried. A request that changes one record keeps that record's **before and after**: the middleware reads it just before the handler runs and again once the response is sent (`backend/src/audit/capture.ts`); a secret shows only that it changed, text people wrote only its length, and the record's owner is kept with the entry (`subjectId`).
- **Staff reads**: every staff view of people's data (`ADMIN_DATA_VIEWED`), file download (`ADMIN_FILE_DOWNLOADED`) and export (`DATA_EXPORTED`, including tables downloaded in the browser), and every search, entry, history and export of this trail (`AUDIT_LOG_*`). The same page again within a minute counts once, and a page whose route writes its own entry is not counted again.
- **The platform**: jobs, provider webhooks and event consumers are summed up hourly (`SYSTEM_JOBS_SUMMARY`, `WEBHOOKS_SUMMARY`, `CONSUMERS_SUMMARY`, with each job's runs, failures and the counts it reported); a job's first failure in an hour is its own entry (`SYSTEM_JOB_FAILED`); external job runs that changed jobs, failed, or were started by a person are one entry each (`EXTERNAL_JOBS_RUN`). A job that changes people's records writes **one entry per record**, as the system, with the change and whose record it is (`backend/src/audit/system-changes.ts`): plan access, unpaid orders and checkouts expiring; subscriptions halted, corrected from Razorpay, or ended after failed renewals; settlements and disputes new from Razorpay or whose status moved; jobs published at their time or closed at their date; tickets closed automatically; vendor leads and requests to join a company expiring; jobs paused and company pages hidden while a company is held; campaigns launched on schedule and their recurring runs. Housekeeping that changes no one's record (sessions ended, tokens and old searches cleared, retention prunes, counters) and reminders are only counted. Each Razorpay event processed is an entry (`BILLING_WEBHOOK_PROCESSED`, its ids and amounts, never the payer's details), and a WhatsApp STOP is `WA_CONTACT_OPTED_OUT`.
- **Module histories** (verification, team, assisted hiring, hiring enquiries, subscriptions, plan changes and versions, email templates, company claims and identity cases, employer notices, external job edits by staff, fraud signals) are copied in every 10 minutes as `<MODULE>_HISTORY`, dated when they happened. Text people wrote stays in the module.

Kinds and how long they are kept (owner decision, 6 Nov 2026): **security, admin and finance 8 years** (GST record-keeping), **user actions 3 years**, **data access 1 year**.

## Investigating

The audit page is **Admin → Audit Logs** (`/admin/audit-logs`), for staff with `platform.audit_logs.view`.

- **Search** looks in the action and its label, the record, the reason, ids (entry, request, session, person), the IP address, the person's name or email, and the text of the details (the last 180 days, or the dates chosen).
- **Filters**: person (name or email), record (type and id), IP address (or its start), outcome, integrity, kind, actor type, role, severity, where from, request and session ids, and dates (presets or a range, IST). They live in the address, so a link shares exactly what you see. **Saved views** keep a set; shared ones show for everyone.
- **An entry** opens with everything it holds, what changed, its place in the chain, and the other entries of the same request (one click on a request id shows them all).
- **History of this record** (`/admin/audit-logs/record/<id>`) and **Activity of this person** (`/admin/audit-logs/person/<userId>`, including entries about their account, changes to records that are theirs, and sign-ins tried with their email) are linked from the user, job, ticket, company, claim and integrity pages ("Audit history", "Audit activity").
- **Live** refreshes the first page every 5 seconds; the dashboard has the last 15 minutes.
- **Who looked at someone's data**: filter the kind "Data access" (needs `platform.audit_logs.view_sensitive`), or open the person's or record's history.

Common questions:

| Question                       | Filters                                    |
| ------------------------------ | ------------------------------------------ |
| Who signed in as X, from where | Person: X's email, action: Signed in (any) |
| Failed sign-ins from an IP     | IP, outcome: Failed                        |
| What changed on a record       | Record id (or its history page)            |
| What an admin did yesterday    | Person, dates                              |
| Everything one request did     | Request id                                 |
| Settings changed this month    | Search "settings", kind: Admin or Security |

## Exporting for auditors

Needs `platform.audit_logs.export`. On the Entries tab, **Export CSV** or **Export JSON** takes everything the filters match (not just the page): up to 2,000 entries download at once; more (up to 1,000,000) are written in the background and appear on the **Exports** tab. Files are kept 7 days in the private audit bucket, and only the person who asked (or a super admin) can download one. Asking and downloading are both entries, and an audit trail export raises an alert.

Each export carries its **SHA-256** (on the Exports tab, and `X-Audit-Export-SHA256` on a direct download) followed by a keyed digest. To show an auditor the file is the one exported: `sha256sum <file>` must equal the first part. The CSV has every column, the time in UTC and IST, the integrity status, the seal and the chain link; cells a spreadsheet would run as a formula start with `'`.

## Retention, archives and legal holds

Retention is set on **Retention and holds** (needs `platform.audit_logs.manage`; the change is audited and alerts). Nightly at 03:00 IST (`audit-retention`):

1. Each closed month (from the 4th of the next) is archived to the private bucket `hire-adda-audit-archive`, one file per kind: `archives/<YYYY-MM>/<LONG|STANDARD|SHORT>.jsonl.gz` and a manifest signed with the seal key. A month with entries not yet sealed waits.
2. Entries older than the months kept searchable (13 by default) and held in an archive are taken out of the database; each leaves a chain tombstone.
3. Archives whose retention has ended are deleted (from the end of their month).
4. Deleted accounts are pseudonymised (below); expired exports are removed.

An archive can be **restored** for searching: its entries come back (marked "Restored from an archive") for 30 days. Restoring checks the file still matches its manifest.

A **legal hold** keeps entries past their retention: those about a record, by a person, in a period, or any mix. Nothing it matches is deleted, and no archive of a month it reaches is deleted, until it is released. Placing and releasing need a reason and are audited.

**DPDP**: when an account is deleted, its entries stay, but the personal data in them is pseudonymised: the IP becomes `ip:<keyed hash>` (the same address, the same pseudonym), the city is dropped (the country kept), the user agent keeps only the browser and system, and names, emails, phone numbers and addresses in the details and changes become `[pseudonymised]`, in the entries they wrote, the entries about their account, and the entries that changed records of theirs (`subjectId`). The person stays as an id that leads nowhere. This runs right after an admin deletes an account, and nightly for any missed (`AUDIT_ENTRIES_PSEUDONYMISED`).

## Integrity

- **Seals**: every entry carries an HMAC-SHA256 seal over its facts with `AUDIT_SEAL_KEY` (in backend-secrets). An entry edited in the database no longer matches: **Changed**.
- **The chain**: every 5 minutes, entries sealed with the key get the next number and a keyed link to the one before. A removed entry or a changed seal breaks every link after it.
- **Off-site anchors**: each night (00:10 IST) the chain's head is kept in the anchors table, the private bucket (`anchors/<day>.json`), and posted to Slack and Discord. A chain rewritten in the database no longer meets them.
- **The nightly check** (03:45 IST, or **Check now** on the Integrity tab): the last two days' seals and the next 5,000 older ones, every chain link, the anchors, gaps in the chain, and hours with no job summary. Results are on the Integrity tab and in `AUDIT_INTEGRITY_CHECKED`.
- **Verify** on the Entries tab checks the selected entries (or all a filter matches, up to 5,000) now and records the result.

If something is wrong:

| Shown                                 | Means                                                      | Do                                                                                                                                    |
| ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Changed                               | An entry was edited in the database after it was sealed    | Open it; compare with the archive or an export; look for database access around its seal time (Postgres logs). Never "fix" the entry. |
| Chain broken                          | An entry was removed or its seal replaced, outside the app | The check lists the first broken link; the entries either side show where. Compare with the anchors in Slack/Discord.                 |
| Gap in the chain                      | Entry numbers with neither an entry nor a tombstone        | Entries were deleted without being archived.                                                                                          |
| Hours without a summary               | No job summary for an hour                                 | The scheduler (or the trail) was down: check the backend's logs for that hour.                                                        |
| Sealed without the key / Cannot check | `AUDIT_SEAL_KEY` missing on that server                    | Set it (backend-secrets); entries are sealed with it within 10 minutes.                                                               |

### Failed audit writes

An entry that could not be written is an action missing from the trail. It is counted (`audit_write_failures_total`, the `AuditWriteFailures` Prometheus alert) and alerted by the app on every channel within a minute, with the actions. Look at the backend's logs for `Failed to create audit log`.

## The database lock

A trigger on `"AuditLog"` (migration `20261106210000_audit_log_lock`) refuses, from any session, a change to an entry's facts, any delete and any truncate, except the upkeep columns (the last check's result, the chain link, a seal made for an unsealed entry or redone with the key), `performedBy` cleared by an account's deletion, and the archiver: a session that says so with `SELECT set_config('hireadda.audit_archiver', 'on', true);`, which is how the nightly job deletes entries archived past their time and pseudonymises deleted accounts.

It stops mistakes: a bug that updates or deletes audit rows, or a careless statement typed into psql. The app keeps its one database login, `postgres` (owner decision, 7 Nov 2026: no separate roles), which owns the table and so could still switch the trigger off; a deliberate change is caught instead by the seals, the chain and its off-site anchors (above).

A future migration, or a fix by hand, that really must change audit rows sets that flag first, in the same transaction.

## Alerts

On **Alerts and streaming** (needs `platform.audit_logs.manage`), checked every minute against new entries:

- new staff accounts, or accounts made staff;
- staff permissions or admin roles granted or changed;
- staff two-factor turned off or reset;
- bursts of failed sign-ins from one IP address or at one account (10 in 15 minutes by default);
- bulk deletions (25 records at once, or by one person in 10 minutes), large exports of personal data (1,000 rows), and every export of the audit trail;
- settings changed (system, modules, audit retention and holds);
- integrity: changed entries, chain breaks, gaps, failed writes.

Channels: in-app (super admins), email (super admins and the addresses listed), Slack (`SLACK_ALERTS_WEBHOOK_URL`, critical ones `SLACK_CRITICAL_WEBHOOK_URL`) and Discord (`DISCORD_ALERTS_WEBHOOK_URL`). The same alert isn't repeated within its window; each is an entry (`AUDIT_ALERT_RAISED`). **Send a test alert** checks the channels. The **weekly summary** goes to the super admins every Monday at 09:00 IST.

## Streaming

Optional, on the same tab, within a minute of each entry being written:

- **SIEM or webhook**: `AUDIT_STREAM_WEBHOOK_URL` receives `POST` batches of up to 500 entries: `{ source, sentAt, count, entries }`. With `AUDIT_STREAM_WEBHOOK_SECRET` each is signed: `X-HireAdda-Signature: sha256=<hex>` = HMAC-SHA256(secret, `<X-HireAdda-Timestamp>.<raw body>`). Reject a timestamp more than 5 minutes old.
- **BigQuery**: `AUDIT_STREAM_BIGQUERY_TABLE` (`dataset.table`), one row per entry (`insertId` = the entry's id). Columns: `id, created_at, action, label, category, severity, outcome, reason, actor_id, actor_type, actor_role, entity, entity_id, ip_address, country, city, user_agent, source, request_id, session_id, details, changes, seal, chain_seq, chain_hash` (details and changes as JSON strings).

Delivery is at least once: a target only moves on when a batch is taken, so a receiver should skip ids it has seen.

## Adding an audited action

1. Write it: `audit('ACTION', 'Entity')` before a route's handler (options in `middleware/audit.ts`: `failuresOnly`, `anonymous`, `actorFromResponse`, `redact`, `idParam`; a handler can set `res.locals.auditEntityId`, `auditOutcome`, `auditReason`, `auditChanges`, `auditDetails`), or `AuditService.log({ action, entity, ... before, after })` in a service.
2. Register it in `backend/src/audit/registry-actions.ts` with its kind and severity (a test fails until you do).
3. Run `npm run audit:catalogue` in `backend/` (a test fails while the catalogue is out of date).
4. A new data-changing route that should not be audited goes on `audit/route-exemptions.ts` with its reason (a test fails otherwise).

## Setup checklist

- [x] `AUDIT_SEAL_KEY` in backend-secrets and `infra/docker/.env`.
- [ ] R2 bucket **`hire-adda-audit-archive`**, private (no public access, no custom domain), and the R2 API token used by the backend given read and write on it. Until then nothing is archived or taken out of the database, and exports are kept in the database (up to 20 MB each).
- [ ] Optional: `AUDIT_STREAM_WEBHOOK_URL`, `AUDIT_STREAM_WEBHOOK_SECRET`, `AUDIT_STREAM_BIGQUERY_TABLE`.

## When the table grows

Past about 5 million entries or 5 GB the nightly job alerts "Audit table ready to be split by month". `infra/db/audit-partition.sql` moves it to monthly partitions (with the schema change at its top), in a maintenance window.

## Jobs

| Job                    | When (IST)       | Does                                                  |
| ---------------------- | ---------------- | ----------------------------------------------------- |
| `audit-alerts`         | every minute     | the alert rules                                       |
| `audit-stream`         | every minute     | streaming, when on                                    |
| `audit-chain`          | every 5 minutes  | chains new sealed entries                             |
| `audit-seal-pending`   | every 10 minutes | seals with the key what isn't                         |
| `audit-mirror`         | every 10 minutes | copies module histories in                            |
| `audit-system-summary` | hourly, :05 UTC  | sums up the hour's jobs, webhooks and consumers       |
| `audit-anchor`         | 00:10            | the chain's head off-site                             |
| `audit-retention`      | 03:00            | archive, prune, expire, pseudonymise, exports, volume |
| `audit-seal-check`     | 03:45            | the integrity check                                   |
| `audit-weekly-summary` | Mondays 09:00    | the week's summary                                    |
