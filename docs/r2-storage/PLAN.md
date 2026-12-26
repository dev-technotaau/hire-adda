# R2 storage: private by default

**Status: decided 21 Dec 2026; Phase 1 live since 21 Dec (56199da6); Phase 3 done 21 Dec (7f498f93, 36 files copied and verified); Phase 4 not before 28 Dec, with the owner's yes (§9.7).** The owner took every recommendation in §8 (R-D7: yes, encrypt identity documents; R-D9: inventory run). On 21 Dec the owner turned off the public bucket's `r2.dev` address (it now answers 401) and created `hire-adda-private`. The existing R2 credentials reach every bucket, the new one included (checked: list, write, read, delete), so no new token is made (§2.2). What was built, and where it differs from the first draft below, is in §9.

**Why now.** On 18 Dec 2026 we found that the app's own nightly database backup had written full database dumps to the app's file bucket since 12 Oct 2026, and that bucket is public. The copies were deleted and the job retired (commit 4abdd6b7). The same bucket still holds résumés, identity documents, invoices, support email attachments and WhatsApp media, all reachable by anyone who has a file's name, at two public addresses. Every file name was inside those dumps, so this plan treats every existing name as known to outsiders.

**The goal.** Only public content (community posts, images inside our emails) lives in a public bucket. Everything else lives in a private bucket, is stored as a key (never as a public URL), and reaches a person only through our API, after a permission check and an audit entry. Nothing breaks on the way: every step is reversible, and the website keeps working at each one.

---

## 1. Today, checked in the code and the live bucket (21 Dec 2026)

### 1.1 Buckets

| Bucket                     | Holds                                                           | Public?                                                                                     | Credentials                                                        |
| -------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `hire-adda`                | every app file (`R2_BUCKET_NAME`)                               | **Yes**, at `assets.hireadda.in` (since 14 Apr 2026) **and** its old `pub-….r2.dev` address | `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY` (backend, ingest worker) |
| `hire-adda-audit-archive`  | audit log archives (`audit/storage.ts`)                         | No                                                                                          | the same app credentials                                           |
| `hire-adda-velero-backups` | Velero/Kopia, `db-backup`, `redis-backup`, OpenSearch snapshots | No                                                                                          | `backup-r2-credentials` (CronJobs, Velero)                         |

The old `pub-….r2.dev` address still serves the whole bucket: one community image answered 200 on both addresses on 18 Dec. A Cloudflare rule on `assets.hireadda.in` does not cover it. The separate WhatsApp Cloud Module repo uses its own bucket (default `whatsapp-media`) with no public URL at all: the design this plan brings here.

### 1.2 One storage module, one bucket

`backend/src/services/storage.service.ts` is the only door to R2 (besides `audit/storage.ts`). Every function in it is bound to `R2_BUCKET_NAME`, and both upload functions (`uploadFileToR2`, `putBufferToR2`) return a public URL (`getFileUrl`) for every file, sensitive or not. 105 call sites in 37 files use it (§1.4). That single door is what makes a clean split possible.

### 1.3 What the bucket holds (listed 21 Dec 2026)

| Folder                  | Objects |    Size | Dates               | Class   |
| ----------------------- | ------: | ------: | ------------------- | ------- |
| `community/`            |      57 |  5.4 MB | 4 Dec → 19 Dec 2026 | public  |
| `resumes/`              |      11 |  2.2 MB | 15 Apr → 12 Dec     | private |
| `generated-resumes/`    |       4 |  0.2 MB | 2 Jun → 18 Nov      | private |
| `off-platform-resumes/` |       3 |  0.3 MB | 20 Jul → 18 Nov     | private |
| `invoices/pdf/`         |       6 |  2.6 MB | 3 Jun → 19 Nov      | private |
| `invoices/json/`        |       6 | <0.1 MB | 3 Jun → 19 Nov      | private |
| `verification-docs/`    |       1 |  0.5 MB | 7 Oct               | private |
| `email-inbound/`        |       2 |  0.2 MB | 25 Nov → 8 Dec      | private |
| `whatsapp-media/`       |       3 |  0.2 MB | 29 Jun → 30 Jun     | private |

93 objects; 36 are private, about 6.3 MB. **The data is tiny: the risk is in the code and the database references, not in moving bytes.** No object is older than 15 Apr 2026, the day after the bucket moved to `assets.hireadda.in`, so nothing that still exists was ever handed out under the old `r2.dev` address.

### 1.4 Every folder the code writes (some are empty in production)

| Prefix                                                       | Written by                                                | Stored in the database as                                                                        | Reaches a person today                                                                                                                           | Class                 |
| ------------------------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- |
| `community/`                                                 | `community/uploads.ts`, `community/share-images.ts`       | keys (`CommunityMedia.files`, `CommunityPost.shareImages`)                                       | public URL on the site; browser uploads by signed PUT                                                                                            | public                |
| `email-assets/`                                              | `controllers/email.controller.ts`                         | URL inside email HTML                                                                            | mail clients fetch it: must stay public                                                                                                          | public                |
| `resumes/`                                                   | `services/candidate.service.ts` (`uploadResume`)          | **URLs**: `CandidateProfile.resume`, `additionalResumes` (JSON), `JobApplication.resumeSnapshot` | candidate: the raw URL (open, download, iframe); employers: streamed with the trace footer; staff: a 5-minute signed URL; partners: tokened link | private               |
| `generated-resumes/`                                         | `services/resume-builder.service.ts`                      | **URLs**: `CandidateProfile.generatedResumeUrl`, `ResumeDesign.generatedUrl`                     | as `resumes/`                                                                                                                                    | private               |
| `off-platform-resumes/`                                      | `services/resume-toolkit.service.ts`                      | `OffPlatformResume.url` **and** `r2Key`                                                          | staff, through admin routes                                                                                                                      | private               |
| `assisted-hiring-cvs/private/`                               | `services/assisted-hiring-files.ts`                       | key (`AssistedHiringMatchedProfile.resumeKey`)                                                   | streamed by the API                                                                                                                              | private               |
| `verification-docs/`                                         | `services/verification.service.ts`                        | key (`documentKey`, `VerificationDocument.storageKey`); legacy **URL** `documentUrl`             | streamed (`sendDocument`); a legacy URL moves to a fresh key when first opened                                                                   | private               |
| `company-claim-docs/private/`                                | `services/company-claim.service.ts`                       | key (`CompanyClaimDocument.storageKey`)                                                          | streamed                                                                                                                                         | private               |
| `support-attachments/private/`                               | `services/support-attachment.service.ts`                  | key (`TicketAttachment.storageKey`)                                                              | streamed                                                                                                                                         | private               |
| `invoices/pdf/`, `invoices/json/`                            | `services/invoice.service.ts`                             | **URLs**: `Invoice.pdfUrl`, `Invoice.jsonUrl`                                                    | `GET /invoices/:id/pdf` **redirects to the public URL**; two screens link `pdfUrl` directly                                                      | private, kept 8 years |
| `email-inbound/`                                             | `services/email-inbound.service.ts`                       | **URL** (`r2Url` in the message's attachment JSON)                                               | the staff email page links `r2Url` directly                                                                                                      | private               |
| `email-outbound/`                                            | `services/email-attachment.service.ts`, `email-mailbox.*` | keys (attachment JSON)                                                                           | read on the server and attached to mail                                                                                                          | private               |
| `whatsapp-media/` (and `thumb/`)                             | `services/whatsapp-media.service.ts`                      | keys (`WaMessage`, `WaMediaArchive` `mediaUrl`/`mediaThumbUrl`)                                  | streamed with Range                                                                                                                              | private               |
| `wa-uploads/`, `whatsapp-scheduled/`, `whatsapp-auto-media/` | WhatsApp inbox, scheduled and auto-reply code             | keys                                                                                             | browser uploads by signed PUT; sent to Meta as uploads (no public link needed)                                                                   | private               |
| `exports/`, `resume-exports/`                                | `jobs/data-export.worker.ts`                              | not stored                                                                                       | a **7-day signed URL in an email**                                                                                                               | private, short-lived  |
| `ingest/imports/`, `ingest/exports/`                         | `ingest/admin/sources.ts`, `ingest/warehouse/bulk.ts`     | keys (`fileKey`, `IngestBulkJob.resultKey`)                                                      | server-side; a 10-minute signed URL                                                                                                              | private               |
| `crawler-log/` (26 Dec 2026)                                 | `ingest/http/request-log.ts`                              | none: listed by day (`crawler-log/2026/2026-12-27.ndjson.gz`)                                    | server-side; read for the Crawler Log page. Kept out of `ingest/`, whose files the bucket deletes after 30 days                                  | private               |

Outside R2: avatars, logos, covers and office photos are on Cloudinary and are public by design. Cloudinary still has an unused `hire_adda/resumes` preset, and `resume-file-retention.ts` mentions legacy résumé links kept there: any that remain are public too and move with this plan (§4.1).

### 1.5 Where a private file reaches the browser today (what must change first)

1. **The candidate's own profile** (`frontend/src/app/candidate/profile/page.tsx` ~764–948, and `profile/preview`): `profile.resume` and `generatedResumeUrl` are opened, downloaded and shown in an `<iframe>` straight from the public bucket.
2. **Invoices**: `GET /invoices/:id/pdf` answers `302` to `Invoice.pdfUrl` (`invoice.controller.ts:108`); `components/billing/InvoiceCard.tsx:95` and the staff order page (`super-admin/billing/orders/[id]/page.tsx:531`) link `pdfUrl`; "regenerate" returns the URLs.
3. **Staff email page**: inbound attachments link `r2Url` (`super-admin/email/page.tsx:723`).
4. **Admin user page**: `profile.resume` (`admin/users/[id]/page.tsx:323`).
5. **Data exports**: the email's download button is a 7-day signed URL (`data-export.worker.ts:220`): a bearer link that works for anyone the email is forwarded to.
6. **CSP**: `frame-src` allows `https://assets.hireadda.in` only for those résumé previews (`frontend/src/proxy.ts:327–333`).
7. **A latent bug, found here**: the saved-candidates "Download resume" link is `href={candidate.resume}` (`employer/candidates/saved/page.tsx:1077`), but employer cards carry `resume: true`, so the link goes nowhere. It should use the traced download.

### 1.6 Already private-ready

These store keys and serve bytes through the API, so they only need the bucket switch: WhatsApp media, support attachments, company-claim documents, verification documents (new ones), Assisted Hiring CVs, ingest files, outbound email attachments. The employer side is also right already: employers get `resume: true`, never a URL (`candidate-visibility.ts:407`), download through `GET /candidates/:id/resume/file` with the trace footer, partners use tokened links (`/integrations/cv/:token`), webhooks send only `hasCv`, and staff reports withhold `documentUrl`.

---

## 2. Target design

### 2.1 Buckets

| Bucket                                       | Holds                                      | Access                                                                                                                                                  |
| -------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **public**: `hire-adda`, kept (R-D2)         | `community/`, `email-assets/` only         | `assets.hireadda.in` only; `r2.dev` off; an edge **allowlist** serves only those two prefixes                                                           |
| **private**: `hire-adda-private`, new (R-D1) | every other prefix in §1.4, keys unchanged | no custom domain, `r2.dev` off; CORS allows signed PUT from `https://hireadda.in` and `https://www.hireadda.in` only; lifecycle rules per prefix (§2.6) |
| `hire-adda-audit-archive`, unchanged         | audit archives                             | private                                                                                                                                                 |
| `hire-adda-velero-backups`, unchanged        | backups                                    | private                                                                                                                                                 |

Keys stay exactly as they are (`resumes/<uuid>.pdf` moves to `resumes/<uuid>.pdf` in the private bucket), so every key already in the database stays valid. Invoices may go to a third bucket with a retention lock instead (R-D3).

**The allowlist is the safety net.** The public host serves `/community/*` and `/email-assets/*` and answers 403 to everything else, so a future bug that writes a private file to the public bucket still can't serve it. A Cloudflare WAF rule on the zone does this, and WAF rules run before the cache, so cached copies of blocked files stop too.

### 2.2 Credentials: the existing token (owner, 21 Dec 2026)

The app's existing R2 token reaches every bucket, `hire-adda-private` included (checked 21 Dec: list, write, read, delete), so no new token is made and nothing new is sealed. The backend and the ingest worker keep `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`; `R2_BUCKET_NAME` stays the public bucket.

The new settings are not secrets, so they are in the `backend-config` ConfigMap (both workloads read it) and the `.env.example` files. A pod reads them when it starts: **after changing one, restart the backend and the ingest worker.**

| Setting                  | Value               | Changes                                                                                 |
| ------------------------ | ------------------- | --------------------------------------------------------------------------------------- |
| `R2_PRIVATE_BUCKET_NAME` | `hire-adda-private` | never (unset: one bucket for everything, as before, so no other setup reaches this one) |
| `R2_SEAL_IDENTITY_DOCS`  | `off`               | `on` once this release has fully rolled out (§9.6): older code can't open a sealed file |
| `R2_PRIVATE_WRITES`      | `off`               | `on` at the start of Phase 3, **before** the copy (reads already try both buckets)      |
| `R2_LEGACY_FALLBACK`     | `on`                | `off` in Phase 5, once the public copies are gone                                       |

Tokens scoped to one bucket each stay possible later; Phase 4's token rotation is then optional.

### 2.3 Code: one storage module with a kind registry

_As built (§9): the routing went into `storage.service.ts` itself, by each file's folder, so its 105 call sites did not change; `backend/src/storage/kinds.ts` holds the folder lists. The first draft follows._

A new `backend/src/storage/` replaces direct use of `storage.service.ts`:

- **`kinds.ts`, the registry.** One entry per kind: `communityMedia`, `emailAsset` (public); `candidateResume`, `generatedResume`, `offPlatformResume`, `assistedHiringCv`, `verificationDocument`, `companyClaimDocument`, `supportAttachment`, `invoicePdf`, `invoiceJson`, `emailInbound`, `emailOutbound`, `waMedia`, `waStaged`, `waScheduled`, `waAutoMedia`, `dataExport`, `ingestImport`, `ingestExport` (private). Each names its bucket, prefix, how it may be shown (inline or download only), the longest signed-URL life it allows, and its retention.
- **One API.** `put(kind, body, { mime, filename })` returns `{ key }`, never a URL. `publicUrl(kind, key)` accepts public kinds only (a TypeScript type, so a private kind doesn't compile). `stream(kind, key, range?)`, `presignGet(kind, key, ttl)` (capped by the kind), `presignPut(kind, key, mime)`, `head`, `copy`, `delete`, `list`.
- **The old functions stay as thin wrappers** until every caller has moved, then go. A test fails if any file outside `storage/` uses `R2_BUCKET_NAME`, `r2Client` or `getFileUrl` (the same kind of guard as the permission-key tests).
- **Reading during the move ("dual read").** A private kind reads the private bucket; if the object isn't there and `storage.legacyFallback` is on, it reads the old public bucket instead and counts a fallback (metric `storage_legacy_fallback_total{kind}`). Zero fallbacks for a week shows the move is complete.
- **One URL parser** for the migration and the fallback: `assets.hireadda.in/...`, `pub-….r2.dev/...`, R2 S3-endpoint URLs (signed or not), and Cloudinary links (reported for re-upload, §4.1).

### 2.4 Data model: keys, not URLs (expand, then contract)

**Expand** (one additive migration, nullable columns, safe for old pods during the canary):

| Model                                       | New field                         | Backfilled from                |
| ------------------------------------------- | --------------------------------- | ------------------------------ |
| `CandidateProfile`                          | `resumeKey`, `generatedResumeKey` | `resume`, `generatedResumeUrl` |
| `CandidateProfile.additionalResumes` (JSON) | `key` in each entry               | each entry's URL               |
| `JobApplication`                            | `resumeSnapshotKey`               | `resumeSnapshot`               |
| `ResumeDesign`                              | `generatedKey`                    | `generatedUrl`                 |
| `Invoice`                                   | `pdfKey`, `jsonKey`               | `pdfUrl`, `jsonUrl`            |
| inbound email attachment JSON               | `key` in each entry               | `r2Url`                        |
| `VerificationRequest`                       | (`documentKey` exists)            | legacy `documentUrl`           |
| `OffPlatformResume`                         | (`r2Key` exists)                  | —                              |

The backfill is a script, not SQL inside the migration: it uses the URL parser, writes a report, and runs again safely (CD applies migrations itself, so the migration only adds columns).

**Contract** (a later release, once nothing reads the URL columns): stop writing them, null them, then drop them. Code that compares URLs (for example `resume-file-retention.ts`, which keeps a file still sent with an application) compares keys instead.

### 2.5 Serving rules

1. **A private file reaches a browser only through our API**, same-origin through the website's proxy (`/api/proxy/...`), after the kind's permission check, with an audit entry. Owner routes for candidates; employer routes with the trace footer (exist); staff routes behind permissions (most exist); partner tokens (exist).
2. **One helper, `sendStoredFile`** (extending `utils/send-document.ts`), streams without buffering, supports Range, and always sends `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`. `Content-Disposition: inline` is allowed only for PDF and raster images; every other type downloads. **This matters because previews move to our own origin:** an uploaded HTML or SVG file must never run script on hireadda.in.
3. **Signed GET URLs only where the API can't stream** (none needed today besides staff and ingest downloads); at most 5 minutes; never stored, logged, cached or emailed.
4. **Emails link to a signed-in page, never to a file**: invoices to `/billing/invoices/:id`, data exports to an exports page (R-D6).
5. **Public kinds get public URLs** at `assets.hireadda.in`, and only those prefixes are served there (§2.1).

### 2.6 Retention, per prefix (proposed; R-D4)

| Kind                                       | Kept                                                                                                                      | How                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| résumés, generated résumés                 | while referenced; deleted on replacement or account deletion (existing `resume-file-retention.ts`, `deleteResumeFilesOf`) | app logic                                          |
| invoices                                   | 8 years (GST record-keeping)                                                                                              | never auto-deleted; retention lock if R-D3         |
| verification and claim documents           | as the verification policy says (existing `verification-maintenance.ts`)                                                  | app logic                                          |
| support and inbound email attachments      | 2 years (proposed)                                                                                                        | R2 lifecycle rule                                  |
| WhatsApp media                             | as `whatsapp-cron.worker.ts` already prunes                                                                               | app logic                                          |
| staged uploads (`wa-uploads/`)             | 1 day                                                                                                                     | lifecycle rule (the cron also cleans)              |
| data exports                               | 7 days                                                                                                                    | lifecycle rule                                     |
| ingest files                               | 30 days                                                                                                                   | lifecycle rule                                     |
| the crawler's request log (`crawler-log/`) | 180 days                                                                                                                  | our nightly job (`request-log`), no lifecycle rule |

Lifecycle rules also abort unfinished multipart uploads after 1 day.

### 2.7 Website changes

- **Candidate profile and preview**: preview `GET /api/proxy/candidates/me/resume/file` inline (same-origin `<iframe>`, so `frame-src 'self'` covers it), download with `?download=1`; the generated résumé the same way (new owner route, or the existing `/me/resume/designs/:id/pdf` if it streams).
- **Invoices**: `InvoiceCard.tsx` and the staff order page use `invoiceService.pdfUrl(id)` (the API route), which now streams instead of redirecting.
- **Staff email page**: a new staff route streams an inbound attachment by message and index.
- **Admin user page**: the admin stream route instead of `profile.resume`.
- **Saved candidates**: the traced download, fixing the dead link (§1.5 item 7).
- **CSP**: remove `https://assets.hireadda.in` from `frame-src` once no preview needs it; `img-src` and `media-src` keep it for community media; `connect-src` gains the private bucket's S3 host for signed PUT uploads (as `NEXT_PUBLIC_R2_UPLOAD_ORIGIN` does now).
- `next.config.ts` image hosts and the `preconnect` keep `assets.hireadda.in` (community images).

---

## 3. Phases

Each phase has a switch, a gate, a rollback and tests, and leaves the site working.

### Phase 0: containment now (owner, Cloudflare dashboard, no code)

1. **Turn off `r2.dev`** on `hire-adda` (Settings → Public access → R2.dev subdomain → Disallow). Safe: no object predates the custom domain (§1.3), and the code only ever builds `assets.hireadda.in` URLs. A read-only database count of stored `r2.dev` links can confirm it first (needs the owner's OK, as all database checks do).
2. **WAF rule on `assets.hireadda.in`, now**: block the prefixes that no feature serves from the public host today: `verification-docs/`, `company-claim-docs/`, `support-attachments/`, `assisted-hiring-cvs/`, `whatsapp-media/`, `wa-uploads/`, `whatsapp-scheduled/`, `whatsapp-auto-media/`, `email-outbound/`, `exports/`, `resume-exports/`, `ingest/`, `backups/`. Résumés, generated résumés, off-platform résumés, invoices and inbound email are blocked in Phase 4, after the website stops linking them.
3. **Purge the Cloudflare cache** for the blocked prefixes (PDFs are cached by default).

- **Gate:** a probe of one file per blocked prefix answers 403; community images still load.
- **Rollback:** disable the rule; re-allow `r2.dev`.
- **Size:** 30 minutes.

### Phase 1: the private bucket and the storage module (no data moves yet)

1. Owner: create `hire-adda-private` (no public access), its CORS and lifecycle rules, and the scoped tokens; seal them (`kubeseal --raw`), add to `infra/docker/.env`.
2. Build `backend/src/storage/` (§2.3) with the registry, the dual read (private first, public fallback, metric), the URL parser and the guard test. Old functions become wrappers.
3. Build `sendStoredFile` (§2.5) and the routes that are missing: candidate's own résumé and generated résumé, invoice PDF streaming (replacing the redirect), staff inbound-email attachment, admin résumé.
4. Switch the website (§2.7).

- **Switch:** `storage.privateWrites` stays off; reads already try the private bucket first, which is empty, so every read falls back. Behaviour is unchanged.
- **Gate:** CI green; the authorization matrix (§5) passes; after deploy, every file flow in §5's smoke list works; fallback counter rising (expected).
- **Rollback:** a revert; nothing moved.
- **Size:** 3 to 4 days.

### Phase 2: keys in the database

1. The additive migration (§2.4).
2. The backfill script: dry run, then the real run (writes a report: rows updated, URLs it couldn't parse, Cloudinary links).
3. Code reads keys first, then falls back to parsing the URL column, so rows missed by the backfill still work.

- **Gate:** report shows 0 unparsed URLs, or each one explained; new uploads write both the URL and the key.
- **Rollback:** the columns are unused extras; the code falls back to URLs.
- **Size:** 1 day.

### Phase 3: copy the files and send new uploads to the private bucket

1. The migration script copies every private-kind object to the private bucket with R2's server-side copy (the VPS sends nothing, so no outbound burst), same key, then checks each copy (size, content type, ETag where comparable) and writes a ledger (report in the audit archive bucket). It is idempotent, resumable and has a dry run.
2. Turn on `storage.privateWrites`: new uploads go to the private bucket; URL columns are no longer written for private kinds.

- **Gate:** the ledger shows 36 of 36 copied and verified (or the count on the day); fallback counter stops rising; every smoke flow works.
- **Rollback:** turn `storage.privateWrites` off; reads still fall back to the public bucket, where the originals still are.
- **Size:** half a day, mostly verification.

### Phase 4: close the public copies

1. Extend the WAF rule to the allowlist (§2.1): only `community/` and `email-assets/`.
2. Purge the cache for the newly blocked prefixes.
3. Delete the originals from the public bucket, by ledger (only objects verified in the private bucket). Do it promptly rather than waiting weeks: every key was in the leaked dumps, and only deletion makes a leaked name useless.
4. Rotate and revoke the old app token.

- **Gate:** probes of a former résumé and invoice key on the public host answer 403; fallback counter 0 for 7 days; the bucket listing shows only public prefixes.
- **Rollback:** before step 3, re-allow the prefixes; after step 3, the private copies are the only copies and are served by the API, so there is nothing public to roll back to.
- **Size:** half a day, plus the 7-day watch.

### Phase 5: contract

Turn off `storage.legacyFallback`; stop writing, null and later drop the URL columns; remove the old storage functions and the `R2_BUCKET_NAME` alias; remove `assets.hireadda.in` from `frame-src`.

- **Size:** 1 day, in a later release.

**In total about 6 to 8 working days, plus a week of watching between Phases 4 and 5.**

---

## 4. The migration in detail

### 4.1 Inventory first (read-only)

- **The bucket**: every object under each prefix (done on 21 Dec, §1.3; repeated on the day).
- **The database**: every row that names a file, per §2.4, with the URL form it uses. This is a read-only query and needs the owner's OK.
- **Done 21 Dec 2026** (owner's OK, R-D9; one read-only transaction). Every stored link uses `assets.hireadda.in`: none `r2.dev`, none Cloudinary. Rows naming a file: `CandidateProfile.resume` 9 (7 uploads, 2 generated), `generatedResumeUrl` 2, inbound email attachments 2, `Invoice.pdfUrl` 3 and `jsonUrl` 3, `JobApplication.resumeSnapshot` 2, `OffPlatformResume` 3, `WaMessage.mediaUrl` 3; every other column 0. They name 23 distinct files, all present (0 dangling). 13 objects no row names (orphans): 2 generated résumés, 3 invoice JSON, 3 invoice PDFs, 4 résumés, 1 verification document. They are copied with the rest and deleted only if the owner says so.
- **Cross-check**: objects no row names (orphans: delete after review) and rows naming a missing object (dangling: the page already shows "no longer available" for these).
- **Cloudinary**: any résumé still linked there is downloaded once and re-uploaded to the private bucket, then deleted from Cloudinary.

### 4.2 Order, so nothing breaks

`dual read (Phase 1)` → `keys backfilled (Phase 2)` → `files copied (Phase 3)` → `new writes private (Phase 3)` → `public copies blocked and deleted (Phase 4)` → `URL columns dropped (Phase 5)`. At every point a reader finds the file: in the private bucket, or through the fallback.

### 4.3 What happens to links already sent

Old public links (in past emails, browser histories, or the leaked dumps) stop working at Phase 4, which is the intent. Emails sent from Phase 1 on link to signed-in pages instead.

---

## 5. Tests

- **Registry**: every prefix belongs to exactly one kind and bucket; only `community/` and `email-assets/` are public.
- **Parser**: every URL form in §2.3 gives the right key; unknown hosts are reported, never guessed.
- **`sendStoredFile`**: the headers in §2.5; inline only for PDF and raster images; Range answers 206 and 416 correctly.
- **Authorization matrix**, per kind: the owner, another candidate, an employer with and without access, staff with and without the permission, and nobody signed in. Each gets exactly what it should (200, 403 or 404), and each 200 writes an audit entry.
- **No public URL for a private file**: route tests fail if a JSON response contains `assets.hireadda.in/` followed by a private prefix; `publicUrl` refuses private kinds at compile time.
- **Guard**: no file outside `backend/src/storage/` uses `R2_BUCKET_NAME`, `r2Client` or `getFileUrl`.
- **Migration**: the dry run on fixtures; a second run changes nothing; a failed copy is retried, not recorded as done.
- **After each deploy (smoke)**: upload a résumé, preview and download it as the candidate; download it as an employer (trace footer); open an invoice PDF; open a verification document and a support attachment as staff; open an inbound email attachment; play a WhatsApp media file; request a data export and open it.
- **Monitoring**: `storage_legacy_fallback_total`; 4xx/5xx on file routes; WAF blocks on `assets.hireadda.in` (a stale link still in use shows up here).

---

## 6. What this does not change

Cloudinary images (avatars, logos, covers, office photos), community media, the audit archive bucket, the backup bucket, and the separate WhatsApp Cloud Module.

## 7. Risks and how each is handled

| Risk                                                                | Handled by                                                                                 |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| A screen still links a public URL after Phase 4                     | dual read and the website switch ship in Phase 1; the response test (§5); WAF block counts |
| Old pods during a canary read columns the new code no longer writes | expand → contract order; Phase 3 ships only after Phase 2 is fully live                    |
| A user upload runs script once previews are same-origin             | `sendStoredFile`'s sandbox, nosniff and inline allowlist                                   |
| Signed links leak                                                   | 5-minute cap, never emailed or stored                                                      |
| A future bug writes a private file to the public bucket             | the edge allowlist; the type-level `publicUrl`; the guard test                             |
| Cached copies outlive deletion                                      | WAF runs before the cache; purge after each block                                          |
| Losing a file during the move                                       | server-side copy, verified, ledger, originals deleted only by ledger                       |

## 8. Decisions for the owner

- **R-D1, the private bucket(s).** Recommended: one bucket, `hire-adda-private`, with prefixes and lifecycle rules. The alternative is a bucket per data class (documents, communications, finance), which allows narrower tokens but triples the settings to keep right.
- **R-D2, the public bucket.** Recommended: keep `hire-adda` as the public bucket, holding only `community/` and `email-assets/` (no URL or domain changes). The alternative is a new `hire-adda-public` bucket and retiring the old one, which leaves nothing behind but means moving the custom domain.
- **R-D3, invoices.** Recommended: in the private bucket, never auto-deleted. The alternative is a separate records bucket with an R2 retention lock (tamper-proof for 8 years), if bucket locks are available on the account.
- **R-D4, retention periods** in §2.6.
- **R-D5, signed URLs.** Recommended: at most 5 minutes, staff and ingest downloads only.
- **R-D6, data exports.** Recommended: the email links to a signed-in exports page (the file streams from there) instead of a 7-day bearer link.
- **R-D7, encryption of identity documents.** Optional: application-level encryption (envelope keys) for `verification-docs/` and `company-claim-docs/` on top of R2's own encryption at rest.
- **R-D8, Phase 0 now.** Recommended: yes, today: `r2.dev` off and the first WAF rule.
- **R-D9, the database inventory (§4.1).** It needs the owner's OK to run a read-only query.

## 9. As built (21 Dec 2026)

Phase 1, plus the tools for Phases 3 and 4. Nothing moves when it is deployed: `R2_PRIVATE_WRITES` is off, so every file is still written where it was, and every read tries the (empty) private bucket first and then the public one.

### 9.1 Storage

- **Routing** (`backend/src/services/storage.service.ts`, `backend/src/storage/kinds.ts`). Every function keeps its name and signature and picks the bucket from the key's first folder. `community/` and `email-assets/` are public; every other folder, including one nobody listed, is private.
  - Writes and signed uploads go to the private bucket once `R2_PRIVATE_WRITES` is on.
  - Reads try the private bucket, then the public one, and count each find there in `storage_legacy_fallback_total{folder}`. A bucket that fails also hands over to the next (the failure is logged); when no bucket has the file, a failure is reported before "not found", so an outage never reads as a deleted file.
  - Deletes reach both buckets, and a failure in one never stops the other.
  - A listing walks both, with a combined page token, whatever the fallback switch says: its callers are cleanups (and the export lookup), which must still see a file left in the public bucket.
  - Copies go from whichever bucket has the source into the one the copy belongs in.
- **Signed links**: a private file's link lives at most 5 minutes (R-D5). An identity document never gets one, to read or to upload.
- **Identity documents are sealed** (R-D7, `backend/src/storage/encryption.ts`): AES-256-GCM, one data key per file, bound to the file's key, with everything needed to open it in the object's metadata.
  - The key that wraps the data keys is derived (HKDF) from the existing `FIELD_ENCRYPTION_KEY`, so there is no second secret.
  - Sealing waits for its switch, `R2_SEAL_IDENTITY_DOCS`, turned on once this release has fully rolled out: during a canary, or after a revert, older code would send a sealed file as unreadable bytes. Reading works either way: a sealed file always opens, an unsealed one is sent as it is.
  - A field-key rotation keeps old files readable; `--reseal` (below) moves them onto the new key before the old one is dropped.
  - A sealed file is always read whole and opened by the API. Copying one opens it and seals it again, because the seal is bound to its key.
- **One rule for sending files** (`backend/src/utils/send-document.ts`, `sendDocument` and the new streaming `sendStoredFile`):
  - only PDFs, raster images, plain text and MP4/WebM video (support tickets' screen recordings) are shown in place; HTML, SVG, Office files and anything else download;
  - `nosniff` and `private, no-store` always;
  - a sandboxing policy on everything except a PDF shown in place; the website's proxy passes it on, and sets no page policy of its own on `/api/proxy/` (one that lets nothing load on answers that are not files);
  - files are sent whole (documents are small, and a sealed one can't be read in part); WhatsApp media keeps its own range streaming.

### 9.2 Routes added

| Route                                                                       | Who                                  | Replaces                           |
| --------------------------------------------------------------------------- | ------------------------------------ | ---------------------------------- |
| `GET /candidates/me/resume/file` (`?which=generated`, `?download=1`)        | the candidate                        | the raw `profile.resume` link      |
| `GET /candidates/me/resume/designs/:id/pdf`                                 | the candidate                        | each version's raw PDF link        |
| `GET /billing/invoices/:id/pdf`, now streamed                               | the account (billing access)         | the redirect to the public address |
| `GET /super-admin/invoices/:id/pdf`                                         | staff with `billing.invoices.view`   | the staff order page's raw link    |
| `GET /super-admin/email/threads/:id/messages/:messageId/attachments/:index` | staff with `email.inbox.view`        | the raw `r2Url` link               |
| `GET /employers/exports/:id`, `GET /employers/exports/:id/file`             | the employer who asked for it (R-D6) | the 7-day signed link in the email |

Each writes an audit entry (`RESUME_DOWNLOAD_OWN`, `INVOICE_PDF_DOWNLOAD`, `EMAIL_ATTACHMENT_DOWNLOAD`, `EXPORT_FILE_DOWNLOAD`).

An invoice whose PDF was never made is made when its customer opens it, as before. A stored PDF that has gone missing is never made again by opening it: that would rebuild an issued invoice from today's data. Staff never make one by opening it either; Regenerate does that, and is audited.

### 9.3 Website

- **Files come as blobs.** The website fetches a private file through its proxy and shows it from a `blob:` address. An `<iframe>` can't show the API's answer itself, because the site refuses to be framed (`X-Frame-Options: DENY`, `frame-ancestors`), and that stays as it is.
  - This covers the candidate profile's preview, open and download, the "Your resume PDFs" list, the staff email page's attachments and the saved-candidates CV (the dead link of §1.5 item 7, now the traced download).
  - Plain same-origin links to the API routes where the file is ours and may be large: invoices, the Resume Builder's "Your resume is ready" dialog (it linked the stored address), and the export download. The browser downloads these itself, with no 30-second limit, and the proxy streams file answers instead of holding them whole.
- **`openDocumentInNewTab` shows only PDFs, raster images, text and MP4/WebM video.** A `blob:` address runs with the site's origin, so any other file is saved under its own name instead, never opened. A fetched file now keeps the name the API sent.
- **The proxy passes a file's own policy on** (the website's middleware no longer puts the page policy on `/api/proxy/`, which would have won), and after a token refresh it passes the same safe headers as any other answer (it used to drop the file name).
- **The personal data export** (the JSON emailed to a person) says where to download their résumé and PDFs instead of listing the stored addresses, which are no longer served. _(Replaced on 23 Dec 2026: "Download my data" now makes a ZIP with the data and the person's own files, kept privately at `account-exports/<userId>/<exportId>/` for 7 days and downloaded signed in, `GET /auth/me/data-export/:id/file`. The daily export clean-up deletes it, and so does deleting the account.)_
- **`connect-src`** allows every bucket host of the account. The live `NEXT_PUBLIC_R2_UPLOAD_ORIGIN` is the public bucket's host, and a signed upload to the private bucket would otherwise be blocked.
- **Exports (R-D6).** A finished export is kept at `exports/<userId>/<exportId>/<file>` or `resume-exports/…`. The email, the in-app notice and the WhatsApp button link `/employer/exports/<exportId>`, a signed-in page that downloads it for that employer only, for 7 days (deleted after 8). Exports made before the deploy keep their emailed links until those expire.

### 9.4 The move: `backend/src/scripts/storage-migrate-private.ts`

It changes nothing without `--apply`, and writes a ledger with one line per file.

- `--copy` (the default) copies every non-public file of the public bucket to the private bucket. R2 copies the bytes itself (checked on 21 Dec: a copy between the two buckets works, size and type kept). With sealing on, identity documents are read, sealed and written. A copy already there with the same size is left alone. Each copy is checked (size, type).
- `--delete-originals` (Phase 4) deletes a public copy only when its private copy is there and the same, checked at that moment; an identity document's private copy is also opened and compared byte for byte. A file without such a copy is kept and reported, and the run exits 1.
- `--reseal` seals identity documents with the current field key.
- Identity documents are written or deleted only where `NODE_ENV` is production (a backend pod): sealed with any other key, production could never open them.
- Exports and staged uploads are left to their own cleanup.

### 9.5 Where this differs from the first draft

1. **Routing inside `storage.service.ts`** instead of a new module whose API the callers would move to. The behaviour is the one §2.3 describes, with no call site changed. The guard test checks that only the storage module names a bucket or builds a public address (community media aside).
2. **Phase 2 is folded into Phase 5.** The URL columns stay as references for now: the key is read from them (`extractR2KeyFromUrl`), and the inventory found only that one URL form. So no schema change ships before the files move; the key columns come with the contract.
3. **No new secrets**: no new R2 token (§2.2), and no new encryption key.
4. **Previews are blobs**, not same-origin `<iframe>` addresses, so the site's framing protection stays as it is.
5. **Private writes go on before the copy**, not after (§9.6): then nothing new can land in the public bucket after the copy has listed it.
6. **Reviewed on 21 Dec 2026** by five independent read-only reviewers and two verifiers. They found 17 issues, all confirmed and all fixed in this change: the Resume Builder dialog's stored link, the copy order, invoices rebuilt from today's data, sealing during a canary, deletes stopping at one bucket, large downloads, the proxy's policy, the data export's addresses, and others.
7. **Two older problems the reviewers found are fixed with it** (owner, 21 Dec):
   - **Outgoing mail attaches only files staged for it.** A reply, a campaign or the staff mailbox used to load any stored key named in the request, so anyone who could send mail could attach a résumé, an invoice or an identity document by typing its key. Both request checks and both loaders now accept only `email-outbound/<uuid>/<name>` (`OUTBOUND_ATTACHMENT_KEY`, `storage/kinds.ts`).
   - **The staff mailbox sends received attachments by the same rule as every other file** (`sendDocument`). Before, it used the sender's type and showed the file in place when asked, so an HTML attachment opened at its API address ran as a page on hireadda.in.

### 9.6 The order from here

**Phase 1 (this change):** deploy as it is: every switch is at its safe value. Then:

1. **Smoke checks** (§5): a candidate previews, opens and downloads their résumé, and opens a PDF from the Resume Builder dialog; an employer downloads a CV; a customer and staff open an invoice PDF; staff open an inbound email attachment and a ticket's attachment; a WhatsApp file plays; an employer requests an export, then opens and downloads it from the email.
2. **The edge rule** (owner's step 3 below) as soon as these pass.
3. **Sealing:** once the release has fully rolled out (canary done, no revert planned), set `R2_SEAL_IDENTITY_DOCS: 'on'` and restart the backend and the ingest worker.

**Phase 3:**

1. The private bucket's CORS rule and lifecycle rules (owner's steps 1 and 2 below).
2. `R2_PRIVATE_WRITES: 'on'`, then restart the backend **and** the ingest worker. A ConfigMap change reaches neither until it restarts.
3. In a backend pod: `node dist/scripts/storage-migrate-private.js` (dry run), then the same with `--copy --apply`. It must exit 0.

**Phase 4, after a week with the fallback counter flat:**

1. `--copy --apply` once more; it is idempotent and picks up anything missed.
2. `--delete-originals` as a dry run, then, with the owner's yes, `--delete-originals --apply`. That step cannot be undone.

**Phase 5:** `R2_LEGACY_FALLBACK: 'off'`, then restart both workloads again.

The owner's steps:

1. **The private bucket's CORS rule**, the same as the public bucket's: `[{"AllowedOrigins":["https://hireadda.in","https://www.hireadda.in"],"AllowedMethods":["PUT"],"AllowedHeaders":["content-type"],"MaxAgeSeconds":3600}]`. **Done by the owner, 21 Dec 2026** (read back from a pod: identical to the public bucket's). It is all the browser needs. The only direct browser-to-bucket call for a private file is the WhatsApp console's large-attachment upload: a signed `PUT` with just `Content-Type`, no cookies, and no response headers read. Downloads come through the API, and signed download links open as page navigations, which CORS doesn't cover.
2. **Its lifecycle rules** (R-D4):
   - `exports/` and `resume-exports/`: 8 days (`account-exports/`, new on 23 Dec 2026, too: the app deletes these after 7 days, the rule is a safety net);
   - `wa-uploads/`: 1 day;
   - `ingest/`: 30 days;
   - `support-attachments/` and `email-inbound/`: 730 days;
   - unfinished multipart uploads aborted after 1 day.
3. **The edge rule on `assets.hireadda.in`: the allowlist, as soon as Phase 1 is live.** From that deploy on, nothing uses a private file's public address any more: not the website, not the server's own code (the résumé parser was the last), not an email. So Phase 4's allowlist can replace Phase 0's list straight away, before any file is copied, and leaked file names stop working weeks earlier. It is a WAF custom rule on the zone, action Block: `(http.host eq "assets.hireadda.in" and not starts_with(http.request.uri.path, "/community/") and not starts_with(http.request.uri.path, "/email-assets/"))`. Then purge the cache for the host.
   - **Check:** a community image answers 200; a former résumé or invoice address answers 403.
   - **Undo:** turn the rule off.

### 9.7 Progress

- **21 Dec 2026, Phase 1 deployed** (56199da6, CD green, both canaries promoted). Checked from outside: the new file routes answer 401 signed out, with `default-src 'none'; frame-ancestors 'none'`; `/employer/exports/<id>` sends a signed-out visitor to the employer sign-in; the site's `connect-src` allows the account's bucket hosts.
- **The read path, checked in production** (a backend pod, through `storage.service`, files opened and closed unread): one file from each private folder (résumés, generated and off-platform résumés, invoice PDF and JSON, the verification document, inbound email, WhatsApp media) is listed across both buckets and found in the public one by the fallback, with its size and type; `community/` reads from the public bucket alone.
- **The copy, as a dry run in production:** 36 files to copy (11 résumés, 4 generated, 3 off-platform, 6 invoice PDFs, 6 invoice JSON, 1 verification document, 2 inbound email, 3 WhatsApp media), exit 0.
- **Real traffic** had read no private file in the first 4.5 hours (one community upload), so the signed-in smoke checks (§9.6) are still the owner's.
- **Phase 3's switches** (`R2_PRIVATE_WRITES` and `R2_SEAL_IDENTITY_DOCS` on) go out with a `hireadda.in/rolled-at` bump on the backend and the ingest worker, which restarts both on the same image. They don't wait for the smoke checks or the edge rule: those gate only the edge rule. The copy runs once both have rolled out, so nothing new can land in the public bucket after it has listed it; with sealing on, it seals the identity document as it copies.
- **21 Dec 2026, 14:26 UTC: the switches deployed** (7f498f93, with the staff mailbox's SMTP change, so the backend rolled twice: the config, then the new image; both canaries promoted, analyses successful). The copy waited until no pod on the old config was left: an old ReplicaSet's pods linger for a minute after promotion, still writing to the public bucket. Then every backend pod and the ingest worker reported writes, sealing and the fallback on.
- **14:41 UTC: the copy** (`--copy --apply`, a backend pod): 35 copied and 1 sealed (the verification document), all 36 verified, exit 0. Then, read through `storage.service`: every private folder comes from the private bucket with no fallback; the identity document is stored sealed and opens byte for byte identical to its public original. `--delete-originals` as a dry run: would delete 36, exit 0. The bucket listing: `hire-adda-private` holds the 36; `hire-adda` still holds them too, plus `community/`. The copy's ledger stayed in that pod's `/tmp` (it goes with the pod).
- **21 Dec, the owner's steps 2 and 3 done.** The edge rule is on and the host's cache purged; checked from outside with one real file per folder: `community/` answers 200, every private folder 403 (Cloudflare's block page), and so do `/` and an unknown folder. The six lifecycle rules read back from the bucket exactly as listed in step 2; unfinished multipart uploads are still aborted after R2's default 7 days, not 1 (harmless). The website was searched first for any link to a stored private file: none (a video résumé is a link the candidate types; an Assisted Hiring CV of kind `LINK` is held elsewhere).
- **21 Dec, the staff smoke checks**, run in the owner's signed-in super admin session in Chrome (the API fetched from the page, nothing saved to disk), all 200 and all audited:
  - staff invoice PDFs (3 of 3): PDF, inline, `nosniff`, `private, no-store`; opened as a plain link, as the staff order page does, the PDF renders in Chrome's viewer;
  - inbound email attachments (2 of 2): inline, `private, no-store`;
  - off-platform résumés (3 of 3): watermarked downloads, without `Cache-Control`, unlike the rest. Fixed the same day: every Resume Watermark Toolkit download (single and bulk, on- and off-platform) now goes out through `sendDocument` (a download, nosniff, `private, no-store`, sandboxed), with a test;
  - staff résumé downloads (3 of the 9 candidates' files): download, `no-store`, uploaded ones exactly their listed size;
  - WhatsApp media (all 3: two images, one voice note), originals and thumbnails.

  The audit log has `INVOICE_PDF_DOWNLOAD` 5, `EMAIL_ATTACHMENT_DOWNLOAD` 2, `ADMIN_FILE_DOWNLOADED` 6, `WA_MEDIA_VIEW` 3; `storage_legacy_fallback_total` stayed empty (every read from the private bucket); 0 backend errors. Not reachable as staff: the verification document (no request names it: the inventory's orphan; its sealed copy was checked on the server) and support attachments (none stored). An inline PDF carries the site's page policy (the website's general headers; the file brings none of its own, since a sandbox breaks PDF viewers): harmless, and it renders.

- **Next:** the candidate and employer smoke checks (§9.6), which need those accounts signed in: a candidate's own résumé and Resume Builder PDFs, an employer's traced CV download and an export, a customer's invoice. Phase 4 not before 28 Dec, after a week with `storage_legacy_fallback_total` flat: `--copy --apply` once more, `--delete-originals` as a dry run, then, with the owner's yes, `--apply`. The public originals no longer answer at `assets.hireadda.in`, but they stay in the bucket until then.

## 10. Sources

Code at commit 4abdd6b7 (18 Dec 2026): `backend/src/services/storage.service.ts`, `backend/src/config/r2.ts`, `backend/src/audit/storage.ts`, `backend/src/utils/send-document.ts`, `backend/prisma/schema.prisma`, the files named in §1.4 and §1.5, `frontend/src/proxy.ts`, `frontend/next.config.ts`. Live checks on 18 and 21 Dec 2026: the bucket listing (§1.3), the `r2.dev` probe (§1.1), and the git history of `backup.worker.ts` and `R2_PUBLIC_URL` (`aa7c4627`, `790f9980`).
