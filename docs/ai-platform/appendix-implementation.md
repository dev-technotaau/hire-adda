# Implementation appendix: data, contracts, streams, migrations and settings

16 Dec 2026 · Part of the [intelligence programme](README.md) · **Planned, not built.**

Checked against the code at commit 349f9444 on 16 Dec 2026. The stage files say what each phase does and why. This file sets out what they add, in the code's own conventions: tables, routes, messages, migrations, switches and settings, so a phase can be built without guessing. Where a stage file and this appendix disagree on a name, a field or a route, this appendix is the contract and the stage file is corrected. Decision numbers are the README's (AI-D1 to AI-D44). Section 6 lists the facts in today's code that shaped these drafts. Outside sources are listed at the end.

How to read it: §1 holds every table and column (§1.14 is Stage 8's language data, §1.15 the staff flags of Stage 7); §2 every route and message shape; §3 the two streams; §4 the migrations and switch-ons in release order; §5 the settings, switches, Redis keys, topics and scheduled jobs. Each feature's other layers (screens, states, tests, monitoring, cost) are in the stage file named beside it.

## 0. Conventions taken from the code

- **Schema** (`backend/prisma/schema.prisma`: 281 models and 216 enums; Prisma 7 on Postgres 16): ids are `String @id @default(uuid())` (255 of the 281 models). `createdAt DateTime @default(now())`. `updatedAt DateTime @updatedAt` has no database default, so a migration that updates rows sets it itself. Short text is `@db.VarChar(n)`. Each model has a `///` note saying what a row is, when it was added and which file owns it. A person's own data uses `onDelete: Cascade`; the person who acted uses `SetNull`. Kinds that grow with the code are `VarChar`, with their values listed in the note (as `AgentEvent.channel`). Closed state machines are enums.
- **Migrations** are written by hand, named `YYYYMMDDHHMMSS_snake_name`, start with a prose header saying what happens to existing rows, and are safe to run twice (`IF NOT EXISTS`, `ON CONFLICT DO NOTHING`). The CD `migrate` job applies them before the new image goes live, so the old code must keep working on the new schema. The newest today is `20261211120000_agent_events`. In this plan, migrations are called M1 to M27, plus M15a: the numbers are names, not an order (M23 to M27 were added after M1 to M22 were set, and M15a is the part of M15 that AI-D44 may bring forward); §4 lists them in release order, and a column a later revision needs is folded into the planned migration of the same stage wherever that one hasn't been built.
- **Encryption:** `utils/encryption.ts` (`encryptField`, `encryptJson`; AES-256-GCM; each value is stored as `keyId:iv:tag:data`; keys `FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEY_ID` and `FIELD_ENCRYPTION_KEYS`; rotation by `npm run reencrypt`). Every column below whose name ends in `Enc` uses it and is added to `scripts/reencrypt-fields.ts` in the same change.
- **Answers:** errors are `{ success: false, error: { message, code, details?, requestId } }` (`middleware/error.ts`). Successes are `{ status: 'success', data }` in most controllers (about 650 places) and `{ success: true, data }` in newer ones (about 345); new AI routes use `{ success: true, data }`, matching the error envelope. `validate()` answers 400 `VALIDATION_ERROR` with `details: [{ field, message, code }]`, and replaces `req.body` with the parsed body, so undeclared body keys are dropped. Plan gates answer 402 `PAYMENT_REQUIRED`, `FEATURE_NOT_INCLUDED` or `QUOTA_EXHAUSTED`; team checks answer 403 `TEAM_PERMISSION_DENIED` or 402 `TEAM_SEAT_NOT_COVERED`. A used-up allowance answers 403, never 429, because the website's API client retries every 429 (`services/resume-parse-quota.service.ts`).
- **Middleware chains:** staff routes use `protect, restrictTo(ADMIN, SUPER_ADMIN), requireMfaEnabled, trackAdminActivity, requirePermission(key)`, mostly set with `router.use`. Employer routes use `protect, restrictTo(EMPLOYER), requireTeamPermission(...)`, then `planGate(...)`; from Stage 0 Phase 0.2, every employer route that takes a job or application id also runs `requireJobAccess(...)` (§1.2). Every write adds `audit(ACTION, Entity)`. `protect` is mounted per router (57 route files), never globally. Routes that only the cluster calls use `clusterOnly()` and the website's server mark (`isServerRender`), and are mounted before `doubleCsrfProtection` (as `routes/agent-events.routes.ts`); the edge answers any public `/api/v1/internal/*` with a 404.
- **Bodies:** the global JSON parser takes 10 KB. Bigger bodies need an entry in `config/body-limits.ts` (`LARGER_JSON_BODIES`, with `sessionOnly` where every route needs a signed-in user), then `npm run audit:body-limits`. A route may also have its own parser, as `/api/v1/internal/agent-events` does (256 KB, cluster callers only). Hindi in UTF-8 is 3 bytes a character, so a 2,000-character Devanagari message is about 6 KB. The global `xssSanitize()` turns `<` and `>` into entities in every body string outside `CONTENT_PATH_PATTERNS`.
- **Redis:** the existing Redis (`config/redis.ts`) is the queue Redis (`noeviction`, AOF on). Money and security state lives there with expiries: spend counters, caps, per-seat limits, act-as token ids, voice tickets, confirmation markers, kill switches and AI pauses; Postgres keeps a ledger of the spend (`AiSpendDaily`, §1.3). If the queue Redis can't be reached, work that spends credits or outside money stops (fails closed), and free no-model features continue. The new cache Redis (Stage 0 Phase 0.9) holds only things that can be rebuilt. No AI route uses the `cache()` middleware, because it writes to the queue Redis.
- **Kafka:** the backend's consumer runs and subscribes to every topic in `ConsolidatedTopics` (`kafka/consumer.ts`). `publishEvent()` also writes each event to the replay store (`KafkaEvent`) unless its type is in `NOT_KEPT` (`services/kafka-replay.service.ts`; searches were taken out on 23 Nov 2026 at about 320,000 a day, 43% of the database). Topics are created by the broker on first use and kept 7 days (`KAFKA_LOG_RETENTION_HOURS=168`).
- **Switches and settings** live in `SystemConfig` (keys like `assisted_hiring.settings` and `audit.settings`), written only through audited console routes. Firebase Remote Config is not used for AI switches (§5.4).

## 1. Data model drafts

### 1.1 Enums

Values added to existing enums, each in a migration of its own (§4):

```prisma
enum ResourceUnit {
  // JOB_POST … CUSTOM as today, then:
  AI_CREDIT
}

enum PlanCategory {
  // CANDIDATE_PREMIUM … EMPLOYER_CV_ENTERPRISE_CUSTOM as today, then:
  CANDIDATE_AI_PACK
  EMPLOYER_AI_PACK
}

enum TicketCategory {
  // GENERAL … PARTNERSHIP as today, then:
  AI_ANSWER     // "AI answer or action": Report a problem (02-security §17)
  ACCESSIBILITY // accessibility complaints, answered within 30 days (02-security §19)
}
```

Two pack categories, because billing reads a plan's audience from its category (the pricing sections, `PLAN_AUDIENCES` in the agent search, the plan editor's category list, `plan-theme.ts`, `plan-visuals.tsx`); one category for both audiences would show candidate packs to employers. `TeamRole` gets no new value. The team additions are fields on `EmployerTeamMember` (§1.2) and three permission keys in `config/team-permissions.ts` (`jobs.publish`, `candidates.contacts` and `ai.use`). Skill-check banks reuse `CareerContentStatus` (DRAFT, APPROVED, ARCHIVED). `SearchEventSurface` gains APPLICANTS, VENDORS, JOB_BOARD and MARKETPLACE when those screens move to the gateway (M12), and STAFF with Stage 7's staff search (M18). `TicketCategory`'s two values come in M4 with the credit values, before any AI feature reaches people (Stage 0 Phase 0.7): "Report a problem" on every AI surface opens a ticket with AI_ANSWER and the trace id (§2.2).

New enums (one value per line in the schema):

| Enum                      | Values                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TeamJobScope`            | ALL, ASSIGNED                                                                                                                                     |
| `JobPublishRequestStatus` | PENDING, APPROVED, RETURNED, WITHDRAWN, SUPERSEDED                                                                                                |
| `AiCreditSource`          | PLAN, FREE_ALLOWANCE, UNLIMITED                                                                                                                   |
| `AiCreditStatus`          | RESERVED, SETTLED, RETURNED                                                                                                                       |
| `AiSubjectKind`           | GUEST, AGENT, CANDIDATE, EMPLOYER, STAFF, DELEGATED                                                                                               |
| `AiInteractionKind`       | GUIDE_TURN, GUEST_HELP, VOICE_SEARCH, VOICE_TURN, UNDERSTAND, DRAFT, SUMMARY, PRACTICE, EXPLAIN, TRANSLATE, VOICE_REPLY, BACKGROUND, AGENT_ANSWER |
| `AiOutcome`               | OK, DEGRADED, NO_MODEL, REFUSED, CAP_REACHED, CANCELLED, ERROR                                                                                    |
| `AiToolEffect`            | READ, METERED_READ, NAVIGATE, SCREEN, BENIGN_WRITE, WRITE, SPEND, DESTRUCTIVE                                                                     |
| `AiToolOutcome`           | OK, REFUSED, FAILED, AWAITING_CONFIRMATION, CANCELLED, UNDONE                                                                                     |
| `AiConfirmationStatus`    | PENDING, CONFIRMED, EXECUTED, CANCELLED, EXPIRED, FAILED, SUPERSEDED, AWAITING_APPROVAL                                                           |
| `AiApprovalStatus`        | PENDING, APPROVED, REJECTED, EXPIRED, CANCELLED                                                                                                   |
| `AiMessageRole`           | USER, ASSISTANT, TOOL, NOTE                                                                                                                       |
| `AiPlanStatus`            | PROPOSED, RUNNING, WAITING, DONE, FAILED, CANCELLED                                                                                               |
| `AiPromptStatus`          | CANDIDATE, RELEASED, RETIRED, ROLLED_BACK                                                                                                         |
| `AiEvalStatus`            | RUNNING, PASSED, FAILED, ERROR                                                                                                                    |
| `LexiconConceptKind`      | ROLE, SKILL, PLACE, INDUSTRY, QUALIFICATION, BENEFIT, WORK_WORD                                                                                   |
| `LexiconTermKind`         | NAME, SYNONYM, TRANSLITERATION, TRANSLATION, MISSPELLING, CONNECTOR                                                                               |
| `LexiconTermStatus`       | PROPOSED, APPROVED, REJECTED                                                                                                                      |
| `OAuthClientKind`         | METADATA_DOCUMENT, PRE_REGISTERED                                                                                                                 |
| `OAuthTokenKind`          | ACCESS, REFRESH                                                                                                                                   |
| `QueryMemoryKind`         | CURRENT, RECENT, SAVED, HABIT                                                                                                                     |
| `HabitCardState`          | NEW, SHOWN, USED, DISMISSED, PINNED                                                                                                               |
| `ActionItemState`         | OPEN, DONE, SNOOZED, DISMISSED                                                                                                                    |
| `TranslationStatus`       | MACHINE, IN_REVIEW, APPROVED, REJECTED, STALE                                                                                                     |
| `IntegrityFlagStatus`     | OPEN, CONFIRMED, DISMISSED                                                                                                                        |

- `METERED_READ` is a read that spends a resource (SEARCH_RESULT or AI credits) or leaves a mark other people see (a profile view). Drafts and model-written answers are `METERED_READ` with the unit AI_CREDIT; there is no separate "draft" effect, and the Stage 0 Phase 0.8 rule (a route that spends credits is `METERED_READ` or `SPEND`) holds for them.
- `AiConfirmationStatus`: a card that needs a second staff member goes PENDING to AWAITING_APPROVAL; an approval puts it back to PENDING with `approvedAt` set, for the requester to run (§2.4); a rejection or a lapse makes it CANCELLED or EXPIRED. So one state machine serves every card.
- `CONNECTOR` terms are the words that keep a spoken query open ("in", "mein", "aur"), which the voice end-of-speech rule reads (§3.2). There is no `DYNAMIC` client kind: dynamic client registration is deprecated in MCP 2026-07-28 and not offered (§2.8).
- `TranslationStatus` (§1.14): MACHINE is a machine draft nobody has checked, STALE an approved string whose English source has since changed. `IntegrityFlagStatus` (§1.15): only CONFIRMED flags are ever shown outside staff screens.

### 1.2 Team access, departments, job approval and company AI controls (Stage 0 Phase 0.2)

```prisma
model EmployerTeamMember {
  // … existing fields …
  /// Which jobs the seat's applicants, pipelines, job analytics and job-matched
  /// candidates cover (Stage 0 Phase 0.2). ALL for every seat until the company changes it
  jobScope              TeamJobScope @default(ALL)
  /// With ASSIGNED: departments whose jobs the seat also covers (CompanyDepartment ids,
  /// removed in the same transaction when a department is deleted)
  departmentIds         String[]     @default([])
  /// AI credits the seat may spend in an IST day (03-monetization §3). Null: the role's
  /// default, a fifth of the company's AI credits for the current period for Recruiter
  /// and Hiring Manager seats, and no limit for Admin seats and the owner.
  /// Counted in the queue Redis (ai:seat:<userId>:<IST date>)
  aiDailyCreditLimit    Int?
  /// True: no daily limit for this seat, whatever its role (set by the owner; M5)
  aiDailyCreditLimitOff Boolean      @default(false)

  jobAccess JobAccess[]
}

/// A job a seat with jobScope ASSIGNED works on (Stage 0 Phase 0.2). The service checks
/// that the job and the seat belong to the same company.
model JobAccess {
  id          String   @id @default(uuid())
  memberId    String
  jobPostId   String
  grantedById String?
  createdAt   DateTime @default(now())

  member    EmployerTeamMember @relation(fields: [memberId], references: [id], onDelete: Cascade)
  jobPost   JobPost            @relation(fields: [jobPostId], references: [id], onDelete: Cascade)
  grantedBy User?              @relation("JobAccessGrantedBy", fields: [grantedById], references: [id], onDelete: SetNull)

  @@unique([memberId, jobPostId])
  @@index([jobPostId])
}

/// A company's department (Stage 0 Phase 0.2): jobs pick one, and seats can be limited
/// to some. Seeded once from the free-text JobPost.department of NATIVE jobs of
/// companies with an owner (userId set, not merged). External and unclaimed companies
/// get none.
model CompanyDepartment {
  id          String    @id @default(uuid())
  companyId   String
  name        String    @db.VarChar(80)
  /// The name in lower case with hyphens; one per company
  slug        String    @db.VarChar(90)
  /// person | seeded
  source      String    @default("person") @db.VarChar(8)
  createdById String?
  archivedAt  DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  company   CompanyProfile @relation(fields: [companyId], references: [id], onDelete: Cascade)
  createdBy User?          @relation("CompanyDepartmentCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  jobs      JobPost[]

  @@unique([companyId, slug])
  @@index([companyId, archivedAt])
}

model JobPost {
  // … existing fields; the free-text `department` stays …
  /// The company's department (Stage 0 Phase 0.2); null when the job isn't filed under one
  departmentId      String?
  companyDepartment CompanyDepartment?  @relation(fields: [departmentId], references: [id], onDelete: SetNull)
  jobAccess         JobAccess[]
  publishRequests   JobPublishRequest[]

  @@index([departmentId])
}

/// A team member's request to put a job live (Stage 0 Phase 0.2, AI-D13), built like the
/// staff review of jobs (job-review.service.ts). The job stays DRAFT, so it is out of
/// search and public pages while it waits. Approval publishes it through the usual path
/// as the approver: the job credit comes from the company pool at that moment, and an
/// unverified company's job goes on to staff review (PENDING_REVIEW, JobReview) as
/// today. A returned request takes nothing. Editing the draft after submitting makes
/// the request SUPERSEDED.
model JobPublishRequest {
  id            String                  @id @default(uuid())
  jobPostId     String
  companyId     String
  requestedById String?
  /// SHA-256 of the job's editable fields when submitted
  payloadHash   String                  @db.VarChar(64)
  /// What the requester chose: { liveDays?, deadlineDays?, scheduledPublishAt? }
  options       Json?
  note          String?                 @db.VarChar(1000)
  status        JobPublishRequestStatus @default(PENDING)
  decidedById   String?
  decidedAt     DateTime?
  /// Shown to the requester when returned
  decisionNote  String?                 @db.VarChar(1000)
  /// The staff review the approval led to, if there was one
  jobReviewId   String?
  createdAt     DateTime                @default(now())
  updatedAt     DateTime                @updatedAt

  jobPost     JobPost        @relation(fields: [jobPostId], references: [id], onDelete: Cascade)
  company     CompanyProfile @relation(fields: [companyId], references: [id], onDelete: Cascade)
  requestedBy User?          @relation("JobPublishRequester", fields: [requestedById], references: [id], onDelete: SetNull)
  decidedBy   User?          @relation("JobPublishDecider", fields: [decidedById], references: [id], onDelete: SetNull)

  @@index([companyId, status, createdAt])
  @@index([jobPostId, createdAt])
}

/// What AI may do for one company (Stage 0 Phase 0.2; AI-D39; 02-security §5.5). One row
/// per company, made on the first save; with no row every feature is on, so nothing
/// changes for today's users. Members with team.manage switch features off for the
/// company, a department or a job; each level can only switch off, never back on, so a
/// feature works for a job only when the company, the job's department and the job all
/// allow it. Read by the capability manifest, the assistant guard, the credit meter, the
/// voice ticket (§2.12) and the `screening-answer-en` job, cached with the seat's context
/// for one request only.
model CompanyAiPolicy {
  companyId          String   @id
  /// The Guide for this company's seats (answers, search, navigation)
  guide              Boolean  @default(true)
  /// The Guide's and connected agents' writes (every card-backed tool)
  guideWrites        Boolean  @default(true)
  /// AI summaries, comparisons, English lines and match explanations of candidates and
  /// applicants
  candidateSummaries Boolean  @default(true)
  /// Voice search, commands and spoken answers for seats (audio goes to the speech vendors)
  voice              Boolean  @default(true)
  /// The writers: job descriptions, interview kits, company profile, lead replies
  writers            Boolean  @default(true)
  /// Connected agents for this company's seats; off refuses every call under the seats'
  /// grants with 403 AI_OFF_FOR_COMPANY, and the grants are kept (§1.8)
  connectedAgents    Boolean  @default(true)
  /// Only if AI-D39 adds the seventh switch (folded into M1): off means the company's
  /// search screens read typed sentences by rules only, with no fast lane (stage-1 Phase 1.6)
  understanding      Boolean  @default(true)
  /// { [departmentId]: { guide?: false, voice?: false, … } }: only false values are stored
  byDepartment       Json     @default("{}")
  /// { [jobPostId]: { … } }: at most 500 entries; an entry is dropped when its job is deleted
  byJob              Json     @default("{}")
  updatedById        String?
  updatedAt          DateTime @updatedAt

  company   CompanyProfile @relation(fields: [companyId], references: [id], onDelete: Cascade)
  updatedBy User?          @relation("CompanyAiPolicyUpdatedBy", fields: [updatedById], references: [id], onDelete: SetNull)
}
```

An index Prisma can't declare (one open request per job), kept in the migration's SQL:

```sql
CREATE UNIQUE INDEX IF NOT EXISTS "JobPublishRequest_one_open"
  ON "JobPublishRequest" ("jobPostId") WHERE "status" = 'PENDING';
```

Holders of `jobs.publish` see a `jobsToApprove` counter in the sidebar, next to the staff side's `jobsToReview` (`services/nav-counters.service.ts`).

**Permission keys without a backfill.** `jobs.publish`, `candidates.contacts` and `ai.use` (spend the company's AI credits) join `TEAM_PERMISSIONS`, but no role preset. `ROLE_PRESETS.ADMIN` becomes `ALL_TEAM_PERMISSIONS` minus these three; today it is every key, which would hand them over directly. `effectivePermissions()` adds them by default unless the seat's `permissionRevokes` names them:

```ts
const revoked = new Set(cleanPermissions(seat.permissionRevokes));
// after today's "seeing comes with doing" lines:
if (out.has('jobs.manage') && !revoked.has('jobs.publish')) out.add('jobs.publish');
if (
  (out.has('applications.view') || out.has('candidates.search')) &&
  !revoked.has('candidates.contacts')
)
  out.add('candidates.contacts');
if (
  (out.has('jobs.manage') ||
    out.has('applications.manage') ||
    out.has('candidates.search') ||
    out.has('vendors.manage')) &&
  !revoked.has('ai.use')
)
  out.add('ai.use'); // Admin, Recruiter and Hiring Manager by default; not Billing Manager or Viewer
if (out.has('jobs.publish')) out.add('jobs.view'); // publishing never brings jobs.manage
```

So every seat's effective permissions stay exactly as they are today, nobody gains `jobs.manage` (implications run after revokes, so "publish implies manage" would undo an owner's revoke), and no row changes. `overridesFor()` must store a revoke when the owner unticks a default it would otherwise add. Test: for every role and every set of keys, `effectivePermissions(overridesFor(role, wanted))` equals `wanted` plus the view keys it implies. Gate: every seat's effective permissions are identical before and after, checked read-only. Publish paths (`POST /api/v1/jobs` when publishing, reopen, a live job's key fields, scheduled publish) need both `jobs.manage` and `jobs.publish`. Approving a request needs only `jobs.publish`. The website's copy (`constants/team-permissions.ts`) follows the same rule. The contacts check goes inside `getContactVisibilitySet` (an empty set for a seat without `candidates.contacts`), so all its callers, webhooks and API keys included, hide contacts.

**Per-job access on every route (`requireJobAccess`).** A new middleware, `requireJobAccess({ from: 'param' | 'query' | 'body', key?: string })` in `middleware/team-permission.ts`, resolves the job a request touches (through the application when it gets an `applicationId`; through each id for a list of them) and checks it against the seat's `jobScope`, `JobAccess` rows and `departmentIds`. A seat with ALL, and the company's owner, pass. A job outside the seat's access answers 404 `JOB_NOT_FOUND`, never 403, so a seat can't learn which jobs exist. It goes on every employer route that takes a `jobId` or `applicationId`, writes and breakdowns included: `PATCH /jobs/applications/:id`, the bulk status route, and under `/recommendations` the routes `/employer/applications/:applicationId/breakdown`, `/employer/candidates/:candidateId/breakdown?jobId=` and `/employer/jobs/:jobId/{coach,close-fits,benchmark}` (`recommendation.routes.ts` lines 174 to 267), the CV search's shortlist and select (which name a job), and every new route in §2.2 that takes one (compare, summaries, explanations, interview kits, `/assist/context`). The Stage 0 Phase 0.8 code scan fails on any employer route with such a parameter that doesn't run it. API keys and webhooks follow the job access of the person who made them.

**Company AI controls** (`CompanyAiPolicy` above; `GET` and `PUT /employer/team/ai-policy`, §2.9). A feature switched off answers 403 `AI_OFF_FOR_COMPANY` (never 402 or 429) from the four places that start AI work: the manifest (the capability is listed as locked with code `COMPANY_AI_POLICY`), the assistant guard, the credit meter and the voice ticket. A fifth place runs in the background: the `screening-answer-en` job resolves the job's company, department and job policy, and with `candidateSummaries` off it makes no model call and writes no `answerEn`; the applicant views then also hide existing English lines and the profile's "Read in English" for that company. Saving the policy changes the manifest fingerprint (§5.5), so the next turn sees it. While `connectedAgents` is off, every call under a grant bound to the company's seats is refused with 403 `AI_OFF_FOR_COMPANY`; the grants are kept, not revoked, and work again when it is turned back on (§1.8). The policy is free on every plan and is behind the switch `team.aiPolicy`.

**AI-assisted actions on Team → Activity.** Every write made through the Guide or a connected-agent grant for a company seat adds a `TeamActivity` row with `action: 'AI_ASSISTED_ACTION'` and `data: { tool, via: 'guide' | 'agent', recordKind, recordIds, confirmationId, clientName? }`, never conversation text, written by the executor after the route answers. The Team → Activity page gains a filter for these rows. `TeamActivity.action` is a string, so no migration is needed.

### 1.3 AI credits and spend (Stage 0 Phases 0.3 and 0.4)

```prisma
/// One AI credit charge (Stage 0 Phase 0.3; intelligence/credits/meter.ts). Reserved
/// before a model call at the most the action can cost, settled after at what it used,
/// returned when it failed. Plan credits go through the entitlement engine
/// (ResourceLedger CONSUME rows, refType AI_CREDIT, refId = the interaction id). The
/// free monthly allowance (when no active plan grants AI credits) is counted from these
/// rows, as ResumeParseUsage counts parses. Credits from a ₹0 plan (EMP_FREE) are
/// consumed from that plan's entitlement but metered as FREE_ALLOWANCE (fromFreePlan),
/// so they count inside the quarter of the paid pool. Shadow rows (beta) charge nothing.
model AiCreditUsage {
  id            String         @id @default(uuid())
  /// One charge per interaction. An interaction is one person's message plus its
  /// screen_result and continue follow-ups; a chain's steps are separate interactions
  interactionId String         @unique
  /// Who acted; a team member draws on the owner's pool (billingUserId)
  userId        String
  billingUserId String
  companyId     String?
  /// jd_improver, cover_note, match_explainer, applicant_summary… (credits/costs.ts)
  feature       String         @db.VarChar(48)
  /// quick | draft | practice | spoken_practice | reasoning | bulk | chain | voice_reply
  costClass     String         @db.VarChar(16)
  source        AiCreditSource
  /// FREE_ALLOWANCE credits taken from a ₹0 plan's AI_CREDIT resource (EMP_FREE's 40);
  /// the monthly-allowance count skips these rows
  fromFreePlan  Boolean        @default(false)
  status        AiCreditStatus @default(RESERVED)
  reserved      Int
  /// What it used (at most reserved); null while RESERVED
  settled       Int?
  /// Counted, not charged (beta's shadow metering)
  shadow        Boolean        @default(false)
  /// guide | voice | agent | form
  via           String         @db.VarChar(8)
  /// What it cost us in paise (from the price table), for the console
  costPaise     Int?
  createdAt     DateTime       @default(now())
  settledAt     DateTime?

  user User @relation("AiCreditUsageUser", fields: [userId], references: [id], onDelete: Cascade)

  @@index([billingUserId, createdAt])
  @@index([userId, createdAt])
  @@index([status, createdAt])
}

/// What AI work cost us per IST day and spend pool (Stage 0 Phase 0.4; AI-D23). The
/// queue Redis counters are the live figure; ai-spend-reconcile writes them here every
/// hour, so a cap survives a Redis restart and the console can show history.
model AiSpendDaily {
  day           DateTime @db.Date
  /// paid | free | guest | voice | staff
  pool          String   @db.VarChar(8)
  costPaise     Int      @default(0)
  calls         Int      @default(0)
  /// The provider's own figure for the day, where its usage report gives one
  providerPaise Int?
  reconciledAt  DateTime
  updatedAt     DateTime @updatedAt

  @@id([day, pool])
}

/// One free AI grant claimed by a mobile number (Stage 0 Phase 0.3; AI-D9; 03-monetization
/// §9). Free credits (the monthly allowances and a ₹0 plan's credits) are spent only by an
/// account with a verified mobile number, and each number claims EMP_FREE's AI grant
/// once and each free monthly allowance once a month, whichever account it is on.
/// mobileHmac is HMAC-SHA256 of the E.164 number under a key derived from JWT_SECRET with
/// the label ai-free-mobile:v1 (no new secret; a JWT_SECRET rotation only resets the
/// claims). Written at the first free spend, inside the meter's lock. The number itself
/// is never stored here. On account deletion userId is cleared and the row (keyed hash,
/// kind and period) is kept for 13 months if counsel agrees (AI-D38), so the number
/// can't claim again; otherwise the purge deletes the account's rows (§1.13).
model AiFreeCreditClaim {
  id         String   @id @default(uuid())
  /// emp_free | allowance
  kind       String   @db.VarChar(12)
  mobileHmac String   @db.VarChar(64)
  /// once (emp_free) or the IST month, YYYY-MM (allowance)
  period     String   @db.VarChar(7)
  /// Null once the account is deleted; the claim still counts as taken
  userId     String?
  createdAt  DateTime @default(now())

  user User? @relation("AiFreeCreditClaimUser", fields: [userId], references: [id], onDelete: SetNull)

  @@unique([kind, mobileHmac, period])
  @@index([userId])
}

model CustomPlanOffer {
  // … existing fields …
  /// AI credits the offer sells (an AI_CREDIT pool). 0 on every older offer; the offer
  /// editor proposes 10,000 for CV Enterprise and 100 for Assisted Hiring. Null never
  /// means unlimited here, unlike searchResults
  aiCredits          Int     @default(0)
  /// Unlimited with fair use: grants feature.ai_credits_unlimited and no pool; a daily
  /// cap per company still applies (aiFairUseDailyCap)
  aiCreditsUnlimited Boolean @default(false)
  /// The fair-use cap of an unlimited offer, in credits a day per company, set in the
  /// offer editor (M5). Null: the ai.budgets default (1,000)
  aiFairUseDailyCap  Int?
}
```

How the meter uses the engine (`entitlement.service.ts` has no reservations today):

1. **Reserve,** inside `withLock('lock:ai-credit:<billingUserId>', 10, …)` (`utils/distributed-lock.ts`, the pattern `reserveResumeParse` uses), so one company's parallel turns queue:
   - refuse if the queue Redis can't be reached (fails closed) or the spend pool for this work is at its cap (§5.3);
   - refuse with 403 `AI_OFF_FOR_COMPANY` when the company's `CompanyAiPolicy` has the feature off for this job, department or company (§1.2);
   - check the seat's `aiDailyCreditLimit` (queue Redis `ai:seat:<userId>:<IST date>`; when the column is null, the role's default: a fifth of the company's credits for the current period for Recruiter and Hiring Manager seats, none for Admin seats and the owner; none at all when `aiDailyCreditLimitOff` is set), the per-person daily caps and, for unlimited offers, the company's fair-use cap (the offer's `aiFairUseDailyCap`, or `ai.budgets`' 1,000 when it is null);
   - an active plan with `feature.ai_credits_unlimited`: a row with source UNLIMITED, nothing consumed;
   - an active paid plan with AI credits: `consumeResource({ unit: 'AI_CREDIT', amount: reserved, refType: 'AI_CREDIT', refId: interactionId, fromPlans: 'paid' })`, which may split across paid entitlements (soonest expiry first); a 409 `QUOTA_RACE` is retried up to 3 times; source PLAN. The new optional `fromPlans: 'zero' | 'paid'` filter (by plan price; today's callers pass nothing and behave as now) keeps free and paid credits out of one reservation (Stage 0 Phase 0.3);
   - an active ₹0 plan with AI credits (EMP_FREE), for a kind on the free list: the same call with `fromPlans: 'zero'`, only when those credits cover the action's whole maximum; the row has source FREE_ALLOWANCE and `fromFreePlan: true`, and the free-credit rules below apply;
   - otherwise the free monthly allowance, which pays only for the classes 03-monetization §4.1 lists for the audience (candidates: Quick, Draft and Practice; employers: job-description drafts, interview kits, company profile drafts and Quick answers): this IST month's FREE_ALLOWANCE rows with `fromFreePlan: false` for the `billingUserId` (counting `settled`, or `reserved` while not settled; rows RESERVED for more than 15 minutes stop counting) must leave room, or the answer is 402 `AI_CREDITS_EXHAUSTED`. Free-allowance work never goes through `planGate`, which answers 402 to anyone without an active plan. An account with a listed `VendorProfile` and no active Vendor Connect gets no monthly allowance (its free features stay free).
   - **Free-credit rules** (any FREE_ALLOWANCE row): the account must have a verified mobile number (403 `MOBILE_VERIFICATION_REQUIRED` otherwise); the number's `AiFreeCreditClaim` for this kind and period must be this account's or not yet taken (403 `FREE_AI_ALREADY_CLAIMED`); free credit-backed work counts into `ai:spend:paid_free:<IST date>`, which may reach at most a quarter of the paid pool (02-security §13.2), so free accounts can never pause paying customers' work; and accounts created on the same IST day from the same /24 (IPv4) or /56 (IPv6) share one free budget through `ai:free:net:<prefix>:<IST date of sign-up>` (the prefix hashed with `hashIp`; 02-security §13.4), refused past one account's free credits with 403 `FREE_AI_NETWORK_LIMIT`. Test: free-credit spending never takes the paid pool past 25%.
2. **When a card comes first** (stage-5 Phase 5.5; 03-monetization §6): each conversation has a credit allowance the person sees and can change (`AiConversation.creditAllowance`, default 10 from `UserAiSettings.creditAllowance`; `creditUsed`). Quick and Draft work inside it runs at once, with its cost in the status line. Reasoning, Bulk, Chain, and anything that would take `creditUsed` past the allowance, show a confirmation card with the most it can use first. One interaction (a person's message plus its `screen_result` and `continue` follow-ups) makes one reservation, at the highest class the status line has shown; a follow-up that needs a higher class shows a card. A credit-spending route (drafts, summaries, practice, written comparisons, explanations, the metrics answer) called by act-as finds the turn's interaction through the token's `tcid` (`AiToolCall.interactionId`) and raises that one reservation instead of opening its own; called straight from a screen, it keeps its own interaction. Test: a Guide turn that writes a cover note and answers is charged once. A chain is the exception: its card shows the total first, each step settles as its own interaction and adds to `AiPlan.creditsSpent`, and a step that would take `creditsSpent` past `creditsEstimate` is refused and shows a new card (§2.4). Work outside a conversation (the writers' buttons, summaries, practice) shows its cost on the button and needs no card.
3. **Practice:** free candidates' typed practice rounds are counted per IST month from their AiCreditUsage rows with feature `practice_round`; past the limit in 03-monetization §4.1 the answer is 403 `PRACTICE_MONTHLY_LIMIT`. Spoken answers (`spokenSeconds > 0`) and `practice_negotiation` need `feature.ai_interview_practice` (Candidate Premium); `POST /assist/practice` checks `careerStage()` first (§2.11).
4. **Settle:** when `settled` is less than `reserved`, the difference goes back through a new `returnConsumedPart({ refType: 'AI_CREDIT', refId: interactionId, amount })`. It locks that reference's CONSUME rows `FOR UPDATE`, returns to the newest rows first, and writes ROLLBACK rows with refType `AI_CREDIT_SETTLE` and the same refId. If those rows already exist it does nothing, so a retried settle never returns credits twice. Fixed-price classes (Quick, Draft, Practice, a premium voice reply) are settled at their price in the same transaction as the reservation (a failure then returns them in full), because `consumeResource` fans out on every call (the entitlement cache, a `billing:entitlement:changed` socket event to every seat, Firestore and a Kafka billing event); other classes send one change event per turn, after settling.
5. **Return** on failure: settle at 0, status RETURNED.
6. A row still RESERVED after 15 minutes is settled at 0 by the `ai-credit-sweep` job.
7. **Plan changes during a turn:** an upgrade's apply (`upgrade.service.ts`), the supersede step of `grantEntitlementForOrder` and `clawbackResourcesForRefund` take the same `lock:ai-credit:<billingUserId>` and first settle that billing user's RESERVED rows (waiting at most 10 seconds for a running turn), so an open reservation's maximum is never counted as "used" on the new plan. `returnConsumedPart` returns into the successor entitlement when the original is SUPERSEDED, and never into a cancelled one. Test: an upgrade during a reserved turn leaves the credits exact.

Not used: `releaseResource` (it returns "whatever was consumed last for a reference", with no lock and no idempotency) and `planGate`'s `consume:` mode (no route uses it, and its rollback's refId `pending-rollback` never matches the consume's `pending`).

`plan-gate.ts` `UNLIMITED_FEATURE` gains `AI_CREDIT: 'feature.ai_credits_unlimited'`. New `ResourceLedger.refType` values: `AI_CREDIT`, `AI_CREDIT_SETTLE`, `AI_CREDIT_LAUNCH` and `AI_CREDIT_ADJUST`. Every `AI_CREDIT` `PlanResource` has `carryForwardCap: 0`, so credits never roll into an upgrade or a new Vendor Connect cycle. Top-up packs stack: `CANDIDATE_AI_PACK` and `EMPLOYER_AI_PACK` join `EMPLOYER_ASSISTED_HIRING` in the `stacks` rule of `grantEntitlementForOrder`, and the exclusions in `plan-expiry-notices.ts` (packs get their own "credits running out" wording). Refunds need no new code: the staff-approved flow inside the 2-day window cancels a fully refunded pack, and `clawbackResourcesForRefund` removes the same share of unspent credits for a partial one. Today no refund is reduced for credits already used; changing that is an option for the owner (`getRefundEligibility`).

**Existing buyers at launch** (M19, after AI-D9): the launch migration covers every ACTIVE entitlement of a seeded plan and also those whose plan category is `EMPLOYER_CV_ENTERPRISE_CUSTOM` or `EMPLOYER_ASSISTED_HIRING` (the hidden per-offer plans that `enterpriseOfferFeatures` and `assistedHiringOfferFeatures` copy from their templates, each row with its own `included` flag): on those hidden plans it sets `included = true` on the confirmed `feature.ai_*` rows already there (an offer accepted after M6 copied them from the template as `included = false`) and inserts the missing ones, and it adds an `AI_CREDIT` `EntitlementResource` at the offer's default (CV Enterprise 10,000; Assisted Hiring 100 per quote), full or pro-rated by remaining validity as the owner decides, with `carryForwardCap: 0` and an `AI_CREDIT_LAUNCH` GRANT row, when `ai.credits.visible` turns on. A test runs the migration on a copy with one entitlement of each category and one CV Enterprise offer accepted between R2 and R8, which ends with its `feature.ai_*` rows included.

**Staff adjustments:** `POST /super-admin/entitlements/users/:userId/ai-credits/adjust` (§2.2) writes a ResourceLedger row with reason `ADMIN_ADJUST` (in the schema today, never written) and refType `AI_CREDIT_ADJUST`, idempotent by its `Idempotency-Key`, audited `AI_CREDITS_ADJUSTED`. Every ledger row needs an `EntitlementResource`, and the free allowance stores none, so: a positive amount raises the quantity of the billing account's newest active AI_CREDIT resource and writes the row there; a negative amount takes from the soonest-expiring resource first and answers 409 rather than going below zero; an account with no active AI_CREDIT resource gets 409 `NO_AI_CREDIT_ENTITLEMENT`, and staff grant a pack through the existing entitlement grant instead. A test covers each case. For the second-approval threshold a credit is valued at the smallest pack's price per credit for the account's audience: employers ₹199 / 330 (about ₹0.60), candidates ₹49 / 80 (about ₹0.61).

### 1.4 AI records, traces, record access and the admin AI log (Stage 0 Phases 0.4–0.5, Stage 7 Phase 7.5)

```prisma
/// One AI request (Stage 0 Phase 0.5): a Guide turn, a guest help answer, a voice search
/// or voice turn, a typed sentence the fast lane read, a draft, a summary, a practice
/// round, an explanation, a translation, a premium voice reply or a long-lane job. A
/// public agent answer gets a row only when a language model wrote it; searches that
/// only used the embedder stay in AgentEvent. Metadata only: no prompt, answer or
/// transcript. Kept 1 year; userId is cleared when the account is deleted (the legal
/// hold keeps a sealed copy, §1.13).
model AiInteraction {
  id               String            @id @default(uuid())
  /// The OpenTelemetry trace id (32 hex)
  traceId          String            @db.VarChar(32)
  kind             AiInteractionKind
  /// guide.help, guide.find, jd_improver, voice.search…
  feature          String            @db.VarChar(48)
  subjectKind      AiSubjectKind
  userId           String?
  companyId        String?
  /// A guest: hashIp of the address and the guest session (ingest/privacy, an HMAC)
  guestKey         String?           @db.VarChar(32)
  connectedAgentId String?
  conversationId   String?
  /// The screen's capability id (employer.jobs.applicants)
  surface          String?           @db.VarChar(96)
  locale           String?           @db.VarChar(8)
  specialist       String?           @db.VarChar(32)
  intent           String?           @db.VarChar(64)
  /// Lanes used, in order: route, fast, reason, long; empty for "no model"
  lanes            String[]          @default([])
  /// provider:model for each call
  models           String[]          @default([])
  /// promptId@version for each call
  promptVersions   String[]          @default([])
  tokensIn         Int               @default(0)
  tokensCached     Int               @default(0)
  tokensOut        Int               @default(0)
  audioMs          Int?
  ttsChars         Int?
  /// Voice sessions only (M7; §2.5): { closeCode, path, lastWordMs, decisionMs, net,
  /// bytesOut, billedMs, providerRequestId, transcriptHash }. Never words or audio; the
  /// provider and model are in models (sarvam:saaras:v4), the language in locale
  voice            Json?
  costPaise        Int               @default(0)
  /// The spend pool it counted against: paid | free | guest | voice | staff
  pool             String?           @db.VarChar(8)
  creditsCharged   Int               @default(0)
  /// The first streamed event (the router's status line or a no-model answer)
  firstEventMs     Int?
  /// The first model token, when a model was called
  firstTokenMs     Int?
  durationMs       Int?
  outcome          AiOutcome
  /// The error code, the cap that was hit, or the refused tool
  reason           String?           @db.VarChar(64)
  /// Hashes of the compiled policy filters (02-security §3.4)
  policyHashes     String[]          @default([])
  /// injection_suspected, output_scrubbed, links_removed, numbers_removed, set_by_hand
  flags            String[]          @default([])
  createdAt        DateTime          @default(now())

  user         User?           @relation("AiInteractionUser", fields: [userId], references: [id], onDelete: SetNull)
  conversation AiConversation? @relation(fields: [conversationId], references: [id], onDelete: SetNull)
  toolCalls    AiToolCall[]
  feedback     AiFeedback[]

  @@index([createdAt])
  @@index([userId, createdAt])
  @@index([traceId])
  @@index([feature, createdAt])
  @@index([outcome, createdAt])
  @@index([conversationId])
}

/// One tool called by the Guide, a connected agent or WebMCP (Stage 0 Phases 0.5 and
/// 0.8), allowed or refused. Arguments are kept as a hash. The API call it made is found
/// in the audit trail by apiRequestId (AuditLog.requestId), because the audit entry is
/// written after the response is sent. Kept 1 year.
model AiToolCall {
  id              String        @id @default(uuid())
  interactionId   String
  seq             Int           @db.SmallInt
  tool            String        @db.VarChar(64)
  effect          AiToolEffect
  /// guide | agent | webmcp
  via             String        @db.VarChar(8)
  argsHash        String        @db.VarChar(64)
  /// The declared operation, POST /api/v1/jobs/:id/apply, or screen:set_filters
  operation       String        @db.VarChar(160)
  outcome         AiToolOutcome
  /// protected_field, metered_allowance, no_confirmation, binding_mismatch…
  refusedCode     String?       @db.VarChar(64)
  httpStatus      Int?          @db.SmallInt
  /// The act-as call's X-Request-ID
  apiRequestId    String?       @db.VarChar(36)
  /// The local router's match of the person's own words this turn (the token's rtm
  /// claim, §2.12); a benign write or a metered read runs without a card only with one
  routerMatchId   String?       @db.VarChar(36)
  creditsReserved Int?
  /// A metered read or a spend: { unit: SEARCH_RESULT, CV_UNLOCK, VENDOR_LEAD or AI_CREDIT, amount }
  spent           Json?
  /// A benign write that ran without a card (§2.12): until when it can be undone and how
  /// many times that window was extended (at most 10), as AiConfirmation has them
  undoUntil       DateTime?
  undoRenewals    Int           @default(0) @db.SmallInt
  /// encryptJson({ method, path, body }): the inverse operation, its body built from the
  /// recorded "before" values; cleared when the undo window ends
  undoInverseEnc  String?
  durationMs      Int?
  createdAt       DateTime      @default(now())

  interaction  AiInteraction   @relation(fields: [interactionId], references: [id], onDelete: Cascade)
  confirmation AiConfirmation?

  @@index([interactionId, seq])
  @@index([tool, createdAt])
  @@index([outcome, createdAt])
  @@index([apiRequestId])
}

/// A confirmation card (Stage 0 Phase 0.8, Stage 5 Phase 5.6), or a connected agent's
/// write waiting for its person. Bound to bindingHash (§2.4) and single use: PENDING to
/// CONFIRMED, then CONFIRMED to EXECUTED, each a conditional update that must change one
/// row. Its summary comes from the tool's template, never from model text. A changed
/// record or cost at confirm time makes it SUPERSEDED and shows a new card; a renewal
/// (§2.4) does the same with the same values. It expires after 10 minutes, or 24 hours
/// for a connected agent's request. A staff card over the limits goes to
/// AWAITING_APPROVAL, and its expiresAt becomes its approval request's own (24 hours):
/// ai-credit-sweep expires an AWAITING_APPROVAL card only past that time, and
/// ai-approval-expiry expires the card and its request together. An approval sets
/// approvedAt and puts it back to PENDING, and it then expires 30 minutes after the
/// approval. Notices to other people are never held back:
/// a stage move tells the candidate at once, and an undo can't unsend it (the card says
/// so). The preview is encrypted and cleared 30 days after the decision; the row is kept
/// 1 year.
model AiConfirmation {
  id               String               @id @default(uuid())
  toolCallId       String               @unique
  userId           String
  connectedAgentId String?
  planId           String?
  planStep         Int?                 @db.SmallInt
  tool             String               @db.VarChar(64)
  effect           AiToolEffect
  operation        String               @db.VarChar(160)
  /// SHA-256 over the RFC 8785 canonical JSON of the binding (§2.4)
  bindingHash      String               @db.VarChar(64)
  /// What the card showed and what must still hold: { records: [{ kind, id, version }], costShown }
  preconditions    Json
  /// encryptJson({ summary, rows: [{ recordKind, recordId, field, before, after }], affected, undoable })
  previewEnc       String?
  /// The most it can use: { unit: AI_CREDIT, CV_UNLOCK, VENDOR_LEAD or SEARCH_RESULT, amount, leftAfter }
  cost             Json?
  status           AiConfirmationStatus @default(PENDING)
  supersededById   String?
  expiresAt        DateTime
  decidedAt        DateTime?
  /// Required for staff writes; typed by the staff member, never filled by the copilot
  reason           String?              @db.VarChar(500)
  reauthAt         DateTime?
  /// Set when a second staff member approved it (AiApprovalRequest)
  approvedAt       DateTime?
  executedAt       DateTime?
  apiRequestId     String?              @db.VarChar(36)
  undoUntil        DateTime?
  /// How many times the undo window was extended (at most 10)
  undoRenewals     Int                  @default(0) @db.SmallInt
  undoneAt         DateTime?
  createdAt        DateTime             @default(now())

  toolCall AiToolCall @relation(fields: [toolCallId], references: [id], onDelete: Cascade)
  user     User       @relation("AiConfirmationUser", fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, status, expiresAt])
  @@index([connectedAgentId, status])
  @@index([status, expiresAt])
}

/// "Did this help?" on an AI answer (Stage 0 Phase 0.5): the Guide, the guest help
/// assistant and drafts. The comment is masked (maskText) and encrypted. Kept 1 year.
model AiFeedback {
  id            String   @id @default(uuid())
  interactionId String
  messageId     String?
  userId        String?
  guestKey      String?  @db.VarChar(32)
  helpful       Boolean
  /// wrong | not_relevant | too_long | wrong_language | unsafe | other
  reason        String?  @db.VarChar(16)
  commentEnc    String?
  createdAt     DateTime @default(now())

  interaction AiInteraction @relation(fields: [interactionId], references: [id], onDelete: Cascade)
  user        User?         @relation("AiFeedbackUser", fields: [userId], references: [id], onDelete: SetNull)

  @@index([interactionId])
  @@index([helpful, createdAt])
}

/// One record an AI tool handed to a reader (Stage 0 Phase 0.5): a candidate, an
/// application or a vendor lead returned by the Guide, a connected agent, a summary or a
/// comparison. Written by the executor, one row per record, in the transaction that
/// records the tool call. It answers "which employer's assistant read my profile" in
/// the candidate's data export (aiRecipients, DPDP s.11(1)(b)), drives the deletion of
/// AI summaries held for other people (§1.13), and lets a leak replay list what a
/// subject received (02-security §15). No relation to conversations: deleting the
/// reader's conversation doesn't delete it. Kept 1 year, with AiToolCall's legal hold.
model AiRecordAccess {
  id            String   @id @default(uuid())
  toolCallId    String
  interactionId String
  readerUserId  String?
  /// The reader's company (employer seats), or null
  companyId     String?
  /// guide | agent | form
  via           String   @db.VarChar(8)
  /// candidate | application | vendor_lead
  recordKind    String   @db.VarChar(16)
  recordId      String
  /// read | summary | compare | search_result | translation
  purpose       String   @db.VarChar(16)
  createdAt     DateTime @default(now())

  @@index([recordKind, recordId, createdAt])
  @@index([readerUserId, createdAt])
  @@index([createdAt])
}

/// A prompt as deployed (Stage 0 Phase 0.4). Written at start-up when the registry
/// (intelligence/prompts/registry.ts) holds an id@version the table doesn't have yet. The
/// text stays in the repository; this row keeps its hash, its release and the
/// evaluation run that allowed it.
model AiPromptVersion {
  id           String         @id @default(uuid())
  promptId     String         @db.VarChar(64)
  version      Int
  hash         String         @db.VarChar(64)
  gitSha       String         @db.VarChar(40)
  /// route | fast | reason | long
  lane         String         @db.VarChar(8)
  status       AiPromptStatus @default(CANDIDATE)
  evalRunId    String?
  releasedAt   DateTime?
  releasedById String?
  retiredAt    DateTime?
  createdAt    DateTime       @default(now())

  @@unique([promptId, version])
  @@index([promptId, status])
}

/// One evaluation run (Stage 0 Phase 0.4; 09-quality §1): a set run against a target,
/// with its scores and its gate. The sets live in intelligence/eval/sets/. Kept 2 years.
model AiEvalRun {
  id          String       @id @default(uuid())
  /// search.jobs, extraction.typed, help, guide.employer, staff, injection, leaks, paywall, voice, cost
  suite       String       @db.VarChar(48)
  setVersion  String       @db.VarChar(64)
  /// prompt | model | threshold | recipe | embedding | release
  targetKind  String       @db.VarChar(16)
  target      String       @db.VarChar(160)
  /// ci | staging
  environment String       @db.VarChar(8)
  gitSha      String       @db.VarChar(40)
  status      AiEvalStatus @default(RUNNING)
  metrics     Json?
  /// The gate for each measure, and its verdict
  gate        Json?
  cases       Int?
  failures    Int?
  costPaise   Int?
  startedById String?
  startedAt   DateTime     @default(now())
  finishedAt  DateTime?

  @@index([suite, startedAt])
  @@index([target, startedAt])
}

/// The admin AI log, as the console reads it (Stage 7 Phase 7.5; 02-security §11.2): one
/// row per staff write, spend or destructive action taken through the copilot, done or
/// failed. The sealed AuditLog entry (AI_ADMIN_ACTION) is the record; the staff
/// executor writes both in one transaction right after the act-as call (below). A
/// trigger refuses every change and deletion except by the audit archiver
/// (audit/db-lock.ts asArchiver), which pseudonymises a deleted staff account and
/// removes rows past retention (8 years).
model AiAdminAction {
  id               String    @id @default(uuid())
  auditLogId       String    @unique
  /// The staff member who asked for and ran the action (the requester). No foreign key:
  /// a relation's SetNull would be an update the trigger refuses
  adminId          String
  targetModule     String    @db.VarChar(48)
  targetIds        String[]
  /// One line, the staff member's own words, masked
  promptIntent     String    @db.VarChar(300)
  executedTool     String    @db.VarChar(64)
  operation        String    @db.VarChar(160)
  /// snapshot() of each target at confirm time, the fields the action touches; null for a create
  beforeState      Json?
  /// The same fields re-read after the call (a create: the new record, by the id in the
  /// route's answer); changed fields only
  afterState       Json?
  /// OK | FAILED (a failed call is logged too, with afterState null)
  outcome          String    @default("OK") @db.VarChar(8)
  reason           String    @db.VarChar(500)
  confirmationId   String
  /// The staff member who approved it, when a second approval was needed
  secondApproverId String?
  conversationId   String?
  traceId          String    @db.VarChar(32)
  model            String?   @db.VarChar(96)
  promptVersion    String?   @db.VarChar(96)
  pseudonymisedAt  DateTime?
  at               DateTime  @default(now())

  @@index([adminId, at])
  @@index([targetModule, at])
  @@index([at])
}

/// A staff action over the limits, waiting for a second staff member (Stage 7 Phase 7.5,
/// AI-D15): refunds above ₹2,000 or outside the 2-day window, plan grants and credit
/// adjustments worth more than ₹2,000 at list price, any change to a paid order, account
/// bans (the existing suspend routes), and writes touching more than 5 records (a card
/// holds at most 10). The amounts are cumulative: per target account (per order for
/// refunds), whichever staff member acts, over a rolling 24 hours and across one chain,
/// counted in the queue Redis (ai:staffsum:<target>), so the action that takes the sum past
/// ₹2,000 or 5 records needs the approval (trigger cumulative_over_limit). Each staff
/// member's grants, credit adjustments and refunds also add up over a rolling 24 hours
/// (ai:staffval:<adminId>); past the member budget (ai.budgets, ₹20,000), each further one
/// needs the approval (trigger member_value_over_limit). The confirm
/// route makes the row when the card goes to AWAITING_APPROVAL, audited
/// AI_APPROVAL_REQUESTED. The approver must hold the same permission and
/// ai.copilot.approve, and can't be the requester; approving re-checks the card's
/// preconditions and returns the card to the requester, who runs it within 30 minutes in
/// their own live session (§2.4), and only while the approver still holds both keys
/// (§2.12 rule 6). Single use; the request expires after 24 hours. No relation to the confirmation, which is swept at 1 year: this row keeps
/// what it needs and is kept 8 years with the admin AI log.
model AiApprovalRequest {
  id             String           @id @default(uuid())
  /// The card it approves (no foreign key, so the 1-year sweep of cards never removes it)
  confirmationId String           @unique
  requestedById  String?
  permission     String           @db.VarChar(96)
  bindingHash    String           @db.VarChar(64)
  tool           String           @db.VarChar(64)
  operation      String           @db.VarChar(160)
  /// The account or order the amounts are summed for
  targetKey      String?          @db.VarChar(96)
  /// What the action is worth at list price, in paise, and the 24-hour sum it makes (the
  /// target's, or the staff member's for member_value_over_limit)
  valuePaise     Int?
  sumPaise       Int?
  /// refund_over_limit | refund_outside_window | grant_over_limit | paid_order_change | ban | bulk_over_limit | cumulative_over_limit | member_value_over_limit
  trigger        String           @db.VarChar(24)
  status         AiApprovalStatus @default(PENDING)
  decidedById    String?
  decidedAt      DateTime?
  decisionNote   String?          @db.VarChar(500)
  expiresAt      DateTime
  createdAt      DateTime         @default(now())

  requestedBy User? @relation("AiApprovalRequester", fields: [requestedById], references: [id], onDelete: SetNull)
  decidedBy   User? @relation("AiApprovalDecider", fields: [decidedById], references: [id], onDelete: SetNull)

  @@index([status, expiresAt])
  @@index([permission, status])
}
```

**Who writes the admin AI log, and how a gap is caught.** The staff executor (`intelligence/staff/executor.ts`) runs each staff write, spend or destructive tool through the act-as listener and then, in one transaction, writes the `AI_ADMIN_ACTION` audit entry (sealed by `sealAuditEntry`) and its `AiAdminAction` row. Today's `audit()` middleware can't be the source: `audit/capture.ts` captures one record by id and never a create or a bulk change, and 110 routes write their success entry in the service (`failuresOnly`). So `beforeState` is the executor's own `snapshot()` of each target at confirm time (the fields the tool's template names; null for a create) and `afterState` the same fields re-read after the call (for a create, the new id from the route's answer), changed fields only. A failed call is logged with outcome `FAILED`. The hourly `ai-admin-log-reconcile` job checks that every staff `AiToolCall` with effect write, spend or destructive since the last run has exactly one `AiAdminAction`; a gap raises the alert `AiAdminLogGap`. These actions' audit retention is floored at 96 months (the console's audit settings can't set them lower), and `audit/retention.ts` `pseudonymiseAccount` covers `AiAdminAction.adminId` and `secondApproverId`. Staff read the log in the console's AI actions tab (`GET /super-admin/ai/admin-actions`, §2.10).

The append-only trigger, copied from `20261106210000_audit_log_lock` (`audit_log_is_archiver()` exists already):

```sql
CREATE OR REPLACE FUNCTION ai_admin_action_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF audit_log_is_archiver() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'AI admin actions cannot be changed or deleted (row %)', OLD."id"
    USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE OR REPLACE FUNCTION ai_admin_action_guard_truncate() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF audit_log_is_archiver() THEN RETURN NULL; END IF;
  RAISE EXCEPTION 'The AI admin log cannot be truncated'
    USING ERRCODE = 'insufficient_privilege';
END
$$;

DROP TRIGGER IF EXISTS ai_admin_action_guard_update ON "AiAdminAction";
CREATE TRIGGER ai_admin_action_guard_update BEFORE UPDATE ON "AiAdminAction"
  FOR EACH ROW EXECUTE FUNCTION ai_admin_action_guard();
DROP TRIGGER IF EXISTS ai_admin_action_guard_delete ON "AiAdminAction";
CREATE TRIGGER ai_admin_action_guard_delete BEFORE DELETE ON "AiAdminAction"
  FOR EACH ROW EXECUTE FUNCTION ai_admin_action_guard();
DROP TRIGGER IF EXISTS ai_admin_action_guard_truncate ON "AiAdminAction";
CREATE TRIGGER ai_admin_action_guard_truncate BEFORE TRUNCATE ON "AiAdminAction"
  FOR EACH STATEMENT EXECUTE FUNCTION ai_admin_action_guard_truncate();
```

### 1.5 Consent and the age confirmation (Stage 0 Phase 0.7)

No new table. `UserConsent` already holds the purpose (`type`), `version`, `givenAt`, `revokedAt` and `ipAddress`. `ConsentService.giveConsent` revokes the type's previous row, so the history is kept. The account export already includes it, and `/auth/me/consents` already audits `CONSENT_GIVE` and `CONSENT_REVOKE`. Four columns make each row provable (DPDP s.6(10)):

```prisma
model UserConsent {
  // … existing fields (id cuid, userId, type, version, givenAt, revokedAt, ipAddress) …
  /// Where and how it was asked (Stage 0 Phase 0.7): guide_panel, mic, settings, dashboard_card, sign_up
  source     String? @db.VarChar(16)
  /// The notice's language when shown: English or one of the 22 Eighth Schedule languages
  locale     String? @db.VarChar(8)
  /// SHA-256 of the exact notice text shown; each language is its own notice version
  noticeHash String? @db.VarChar(64)
  /// The session it was given in
  sessionId  String?

  @@index([userId, type, revokedAt])
}
```

New consent types, hyphenated like `data-processing`:

| Type                    | Who        | What it allows                                                                   |
| ----------------------- | ---------- | -------------------------------------------------------------------------------- |
| `ai-guide`              | signed in  | the Guide uses the person's data (without it: general help only)                 |
| `ai-voice`              | signed in  | speech is sent to the speech providers named in the notice                       |
| `ai-personalisation`    | signed in  | behaviour capture, remembered searches, habit cards and memory facts             |
| `ai-employer-summaries` | candidates | AI summaries and comparisons of the candidate's profile for employers (AI-D26)   |
| `age-18-plus`           | everyone   | the sign-up's confirmation that the person is 18 or over, with the Terms version |

There is no under-18 mode. Sign-up asks for the 18+ confirmation and refuses a date of birth under 18. If an account holder turns out to be under 18, `account.under18` fails closed: every AI route answers 403 `AI_NOT_AVAILABLE`, behaviour capture, habit mining and memory stop at once, and the account goes to the existing deletion path.

**Every way an account is made.** The rule is the row, not the form: any account without a live `age-18-plus` row confirms on its first AI consent screen, whatever its creation date or path. Until the row exists, the account gets only what guests get without confirming (search by meaning in the gateway, quoted help answers, the safety check), answered as for a guest, so today's signed-in searches don't start failing; every other AI route answers 403 `AGE_CONFIRMATION_REQUIRED`, which opens the confirmation. The check is in one place: `Subject.account` gains `ageConfirmed`, and `requireAiSwitch`, which every AI route runs, checks it before the switch (§2.2). Accounts are made in five places today, and each gets the checkbox: the email sign-up forms, Firebase social sign-in (`firebase-auth.controller.ts`, in the role picker), passport sign-in (`config/passport.ts`), company-claim completion (`company-claim.service.ts`) and a staff-created employer's first sign-in (`super-admin.service.ts`). A test per path checks that no AI route beyond the guest's answers before the row exists.

A guest's voice notice and help notice are kept in the signed guest cookie with their versions (§2.5, §2.2), not in a row.

### 1.6 Conversations, chains, deep links and memory (Stage 0 Phase 0.5 for conversations; Stage 5 for the rest)

```prisma
/// A conversation with the Guide or the guest help assistant: one per person per surface
/// group, or one per guest session. Created in Stage 0 because the guest help assistant
/// (Stage 2 Phase 2.7) keeps a guest's questions for 30 days, only masked (at most 300
/// characters, no address), for answering, abuse limits and the help-gaps list; they are
/// never written to logs. Kept 90 days for people, 30 for
/// guests and 1 year for staff (expiresAt), or until the person deletes it. A
/// conversation made while working in a company carries companyId: it shows only while
/// the person works there, is hidden at once when the seat ends, and is deleted 30 days
/// later. Company admins never read it; staff open one only in the AI console
/// (AI_TRACE_VIEWED).
model AiConversation {
  id               String        @id @default(uuid())
  subjectKind      AiSubjectKind
  userId           String?
  guestKey         String?       @db.VarChar(32)
  companyId        String?
  /// candidate | employer | vendor | staff | help
  surfaceGroup     String        @db.VarChar(16)
  titleEnc         String?
  locale           String?       @db.VarChar(8)
  /// The last state payload, for diffs (at most 2 KB before encryption)
  lastStateEnc     String?
  /// A summary of turns past the 20th, so prompts stay short
  summaryEnc       String?
  /// Interactions (a person's message with its follow-ups), counted once toward turn limits
  turnCount        Int           @default(0)
  /// New CV-database results the Guide may spend without a card (default 20; set in the panel)
  meteredAllowance Int           @default(20) @db.SmallInt
  meteredUsed      Int           @default(0) @db.SmallInt
  /// AI credits Quick and Draft work may use without a card (default 10, from
  /// UserAiSettings.creditAllowance; changed in the panel); past it, a card first (§1.3)
  creditAllowance  Int           @default(10) @db.SmallInt
  creditUsed       Int           @default(0) @db.SmallInt
  /// Staff only: the expanded staff permission keys when it began. Opening it hides it when
  /// any of them is no longer held (super admins always pass)
  staffGrants      String[]      @default([])
  /// self_harm | threat | abuse | injection
  flagReason       String?       @db.VarChar(16)
  flaggedAt        DateTime?
  /// Set when the seat in companyId ends
  hiddenAt         DateTime?
  lastTurnAt       DateTime      @default(now())
  expiresAt        DateTime
  createdAt        DateTime      @default(now())
  updatedAt        DateTime      @updatedAt

  user         User?           @relation("AiConversationUser", fields: [userId], references: [id], onDelete: Cascade)
  messages     AiMessage[]
  interactions AiInteraction[]
  plans        AiPlan[]

  @@index([userId, lastTurnAt])
  @@index([guestKey, lastTurnAt])
  @@index([expiresAt])
  @@index([flaggedAt])
  @@index([hiddenAt])
}

/// One message (Stage 0 Phase 0.5). Its text and parts (citations, record ids, chips,
/// card ids) are encrypted. A screen_result or continue message carries the interactionId
/// of the person's message it follows, so the follow-ups are one interaction. Deleted with
/// the conversation; an AI summary of a candidate in it is replaced when that candidate
/// withdraws ai-employer-summaries or deletes the account (§1.13).
model AiMessage {
  id             String        @id @default(uuid())
  conversationId String
  seq            Int
  role           AiMessageRole
  /// text | voice | chip | screen_result | continue
  input          String?       @db.VarChar(16)
  contentEnc     String
  partsEnc       String?
  /// The short spoken version of an answer (at most about 200 characters), for spoken replies
  spokenEnc      String?
  interactionId  String?
  /// en, hi, ta… or mixed
  language       String?       @db.VarChar(8)
  createdAt      DateTime      @default(now())

  conversation AiConversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)

  @@unique([conversationId, seq])
}

/// A plan with several steps across modules (Stage 5 Phase 5.6): its steps, tools,
/// idempotency keys and what has been done. It survives a reload; a failed step stops it.
/// Its total cost is shown before the first step runs, on the chain's card (an
/// AiConfirmation with planId set and planStep null, §2.4); confirming that card moves it
/// from PROPOSED to RUNNING. Each step settles as its own interaction and adds to
/// creditsSpent; the meter refuses a step that would take creditsSpent past
/// creditsEstimate and shows a new card.
model AiPlan {
  id              String       @id @default(uuid())
  conversationId  String
  userId          String
  /// encryptJson([{ idx, title, tool, effect, argsHash, idempotencyKey, status, confirmationId?, apiRequestId?, error? }])
  stepsEnc        String
  status          AiPlanStatus @default(PROPOSED)
  currentStep     Int          @default(0) @db.SmallInt
  creditsEstimate Int?
  creditsSpent    Int          @default(0)
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt
  finishedAt      DateTime?

  conversation AiConversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)

  @@index([userId, status])
  @@index([conversationId])
}

/// A deep link's state kept on the server (Stage 5 Phase 5.2), for links the address bar
/// can't carry: a selection of more than 25 ids or a long filter set. Never localStorage:
/// Guide links never use the auth gate's stashFilterOverflow. Only its owner, working in
/// the same company, can open it (anyone else gets 404), and opening it runs the policy
/// for the person who opens it: ids and filters only select among rows the opener's own
/// policy-checked fetch returns. Never put in an email or a notification.
model AiDeepLink {
  id           String   @id @default(uuid())
  ownerId      String
  companyId    String?
  /// The page's route pattern (never a URL with its query)
  path         String   @db.VarChar(200)
  capabilityId String   @db.VarChar(96)
  /// { filters?, sort?, tab?, dialog?, selectedIds? (at most 200) }; no policy nodes or protected fields
  state        Json
  /// 24 hours after it was made
  expiresAt    DateTime
  createdAt    DateTime @default(now())

  owner User @relation("AiDeepLinkOwner", fields: [ownerId], references: [id], onDelete: Cascade)

  @@index([ownerId, createdAt])
  @@index([expiresAt])
}

/// Something a person told the Guide about themselves or what they want (Stage 5 Phase
/// 5.9). Kept only with the personalisation consent. Never contacts, health, religion,
/// caste, money, protected fields or other people. Shown, edited and deleted in the AI
/// tab of Settings; deleted at once when the consent is withdrawn. Company-bound facts
/// follow the conversation rule (hidden when the seat ends, deleted 30 days later).
model AiMemoryFact {
  id         String    @id @default(uuid())
  userId     String
  companyId  String?
  /// preference | plan | language | constraint
  kind       String    @db.VarChar(16)
  /// A newer fact with the same key replaces the older: work_mode, relocation_city, answer_language
  key        String?   @db.VarChar(48)
  textEnc    String
  valueEnc   String?
  /// stated | edited
  source     String    @default("stated") @db.VarChar(8)
  messageId  String?
  hiddenAt   DateTime?
  lastUsedAt DateTime?
  createdAt  DateTime  @default(now())
  updatedAt  DateTime  @updatedAt

  user User @relation("AiMemoryFactUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, companyId, key])
  @@index([userId, createdAt])
}
```

The unique keys that include a nullable `companyId` (here, and on `QueryMemory` and `HabitCard` in §1.9) are created in the migration with `NULLS NOT DISTINCT` (Postgres 15 and later), so personal rows, whose `companyId` is null, are unique too. A person's facts, remembered searches and cards in one company never collide with those in another.

### 1.7 Vectors, the lexicon, index fields, search history and search events (Stage 1)

```prisma
/// A text's vector (meaning plan Part 2; Stage 1 Phase 1.2), kept so a rebuilt index never
/// runs the model again. One row per record, chunk and model. The vector is the model's
/// float32 numbers stored as bytes: 384 × 4 = 1,536 bytes for e5-small, 768 × 4 = 3,072
/// for EmbeddingGemma, 1,024 × 4 = 4,096 for BGE-M3 (the Phase 1.0 bake-off picks one,
/// AI-D5). No API ever returns it. There is no foreign key (entityId points at many
/// tables), so rows are deleted explicitly (below); candidate_self rows are never written
/// to any index.
model SearchVector {
  /// job | job_chunk | company | candidate_chunk | candidate_self | vendor | vendor_lead |
  /// help_answer | page_passage | community_post | lexicon_term | alert_seed | ticket |
  /// review | assisted_role | capability (the recipes are below)
  kind      String   @db.VarChar(20)
  /// The record's id; for help_answer <faqId>:<locale>; for page_passage <path>#<anchor>;
  /// for capability <capabilityId>:<locale>
  entityId  String
  /// 0 for a whole record; for chunks, the section's number (from 1) × 10 + the window (0 to 2)
  chunk     Int      @default(0) @db.SmallInt
  /// whole | headline | experience | education | project | certification | skills | languages | responsibilities | requirements | benefits | pivot
  chunkType String   @default("whole") @db.VarChar(16)
  /// e5-small-q8@<commit>
  model     String   @db.VarChar(48)
  /// SHA-256 of the model, the recipe version and the text
  textHash  String   @db.VarChar(64)
  recipe    Int      @db.SmallInt
  language  String?  @db.VarChar(8)
  vector    Bytes
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@id([kind, entityId, chunk, model])
  @@index([model, kind])
  @@index([kind, entityId])
}
```

- **Chunking** (Stage 1 Phase 1.2): one chunk per experience entry or section. A section longer than 256 tokens (counted by the embedder's own tokenizer, so Indian scripts get less text per window) splits into 256-token windows with 32 tokens of overlap, at most 3 per section. At most 24 chunks per candidate (the current role and the newest experience first; the English pivot counts as one) and 12 per job. The anonymous rule below applies to each window. The capacity formula of stage-1 Phase 1.3 uses these caps. Tests: a 900-token Hindi description gives 3 windows; a 40-entry profile gives 24 chunks.
- When a record is embedded again, its rows at or past the new number of chunks are deleted, so a removed experience entry leaves no vector behind. A card's "matched on" label is read from the live profile by `chunkType` and position, and is shown only when that section's hash still matches.
- **Anonymous profiles:** employer-facing chunks come only from parts `isIdentityField` (`services/anonymous-search.ts`) doesn't flag: skills, languages, education, certifications, and the current role only if it doesn't identify the person. No headline, summary or experience chunks, and `inner_hits` never names an experience entry. `IDENTITY_FIELD` becomes `/^(fullName|headline|bio|currentCompany|experienceText)(?:_en)?(?:[.^]|$)/`, so the English pivots of identity fields are caught too (a test checks that an anonymous document never matches through a pivot field). Turning anonymity on, or a job becoming confidential, deletes the record's employer-facing vectors at once; the record is found by words only until safe vectors exist.
- **Deletion.** No row outlives its record or the person's request. The search-sync worker's delete path deletes a candidate's rows (`candidate_chunk`, `candidate_self` and pivots), and any record's chunk rows, when its document leaves the index. A job's whole-job `job` row stays 30 days after the job closes, so a quickly reopened job keeps its vector and staff find recently closed jobs by meaning (stage-7 Phase 7.1); older closed jobs, drafts and jobs in review (never embedded) are found by words. A deletion request (`requestAccountDeletion`) and `adminService.deleteUser` delete the person's `candidate_chunk` and `candidate_self` rows at once; `meaning-sweep` never embeds an account that isn't live or has asked for deletion, and deletes orphan rows nightly: rows whose record is gone, rows of accounts that aren't live or asked for deletion, and `job` rows of jobs closed or removed more than 30 days ago. The compiler's candidate purposes (`discover`, `prompt`, `vector`, `agent`) all exclude `deletionRequestedAt` (Stage 0 Phase 0.0 adds `deletionRequestedAt: null` to `LIVE_CANDIDATE` and `INDEXED_CANDIDATE`, kept equal, and M24 makes the User sync trigger watch it).
- **Vendors** have no search index (`ELASTIC_INDICES` holds jobs, candidates, employers, suggestions and places). Meaning search for the vendor directory and auto-match compares the question's vector in memory with the `SearchVector` rows of kind `vendor` (a few hundred), and the word side is an in-memory BM25 over the same masked text (name, services, industries, places, about), computed in the same pass, until 5,000 vendors are listed; then a `vendors` index and a search-sync kind are added.

What each newer kind embeds (always masked text, never contacts, protected fields or an anonymous profile's identity parts):

| Kind            | Text (recipe)                                                                                                                                                                                                                                                                                                                                            | Used by                                                                                                                | Deleted                                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `vendor_lead`   | the lead's `requirementText` through `maskText` (contacts removed), or, when `jobPostId` is set, the job's own vector instead                                                                                                                                                                                                                            | vendor "Best fit" over a seat's own leads (stage-3 Phase 3.4; never across seats) and staff search (stage-7 Phase 7.1) | with the lead, or when it expires                   |
| `alert_seed`    | the seed job's title and must-haves, frozen when the alert is made (`JobAlert.seedJobId`, §1.10)                                                                                                                                                                                                                                                         | "jobs like this" alerts (stage-3 Phase 3.5)                                                                            | with the alert                                      |
| `ticket`        | a help-desk ticket's subject and first customer message through `maskText`                                                                                                                                                                                                                                                                               | staff search and similar resolved tickets (stage-7 Phases 7.1, 7.6); staff-only                                        | with the ticket, and at most 1 year after it closes |
| `review`        | a company review's likes and dislikes through `maskText`, never `CompanyReview.gender`                                                                                                                                                                                                                                                                   | staff search (stage-7 Phase 7.1); staff-only                                                                           | with the review                                     |
| `assisted_role` | an Assisted Hiring role's brief (title, skills, experience, places, work mode, job type, pay band), masked                                                                                                                                                                                                                                               | staff sourcing suggestions (stage-7 Phase 7.2)                                                                         | with the role                                       |
| `capability`    | a capability's name, description and example phrasings in one language, embedded by a backend start-up job keyed by text hash and model. The capability generator writes `backend/src/intelligence/capabilities/capabilities.generated.json` and `frontend/src/lib/capabilities/registry.generated.ts`; both are committed, and CI fails when they drift | the palette and the Guide's tool and page retrieval (stage-5 Phase 5.2)                                                | when the capability leaves the tree                 |

`ticket`, `review` and `vendor_lead` are compared in memory over the ids Postgres allows for the staff member (as vendors are) until a kind passes 5,000 rows, then a `staff_text` index takes them. Users, orders and refunds are found by words and exact ids, emails or phone numbers through the existing staff list services, never by vectors of person records. Each staff kind's source, mask, permission, read logging, switch (`meaningSearch.staff_<kind>`) and capacity are in stage-7 Phase 7.1's table.

**How applicants are found (Postgres-list surfaces).** Applicants use the candidates index plus an application map, not an index of their own. The reasons: the candidates index already holds every live applicant (`INDEXED_CANDIDATE` covers all live accounts; discoverability is only a flag on the document), so no second copy of chunk vectors is needed (a per-application copy would multiply vector memory by applications per candidate on a two-node cluster where each node holds a full copy); application rows change status often, and `rescoreApplications` rewrites them, which an index would have to follow; and the Postgres-resolved id set is the pre-filter the policy needs (`assigned_job_ids`, `department_id`). The steps:

1. Postgres resolves the seat's allowed jobs (job access and departments, §1.2) and today's list filters to `(applicationId, candidateId)` pairs. One cap: 10,000 candidate ids. Above it meaning is skipped with `meta.degraded: [{ part: 'meaning', reason: 'scope' }]` (§2.3), never truncated.
2. With meaning off, today's Postgres query runs unchanged. With meaning on and words in the box, the word list is BM25 on the candidates index and the meaning list the nested k-NN, both under an `ids` filter of those candidates (still a pre-filter); emails, phone numbers and single name tokens typed in the box are never embedded (they stay a Postgres match, as today).
3. Hits map back to their applications, one row each (a candidate who applied to two allowed jobs shows twice). Rows are ordered by relevance only when there are words; the total is the number of application rows whose candidate is in the merged list.

The vendor job board and the marketplace work the same way on the jobs and employers indexes, under the Postgres-resolved id filter of `BOARD_JOB_WHERE` and `marketplaceEmployerWhere`. Revisit (a dedicated `applications` index) if the id resolution's p95 passes 50 ms or a company regularly passes the cap (the alert `ScopeStepSlow` says the revisit is due); that index's fields, sync kind, triggers and capacity are specified before it is built, and until then meaning stays skipped above the cap. Because these surfaces now search the indexes, their words get the language subfields (`.icu`, `.latin`, `.hi`, `.bn`) and their meaning the multilingual vectors, as the OpenSearch surfaces do; with meaning off they behave exactly as today.

The Phase 1.3 trigger ships only once the backfill has reached 99%, as the meaning plan says:

```sql
CREATE OR REPLACE FUNCTION search_vector_note() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_kind TEXT;
  v_id   TEXT;
  v_note TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_kind := OLD."kind"; v_id := OLD."entityId";
  ELSE
    v_kind := NEW."kind"; v_id := NEW."entityId";
  END IF;
  v_note := CASE v_kind
    WHEN 'job' THEN 'job'
    WHEN 'job_chunk' THEN 'job'
    WHEN 'company' THEN 'employer'
    WHEN 'candidate_chunk' THEN 'candidate'
    ELSE NULL
  END;
  IF v_note IS NOT NULL THEN
    PERFORM search_sync_note(v_note, ARRAY[v_id]);
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS search_vector_note ON "SearchVector";
CREATE TRIGGER search_vector_note
  AFTER INSERT OR UPDATE OR DELETE ON "SearchVector"
  FOR EACH ROW EXECUTE FUNCTION search_vector_note();
```

`search_sync_note` (migration `20261012180000_search_sync_queue`) keeps one note per record (`SearchSyncQueue` is keyed by kind and entity), so a candidate's twelve chunks lead to a single rewrite.

**Privacy notes** (M9; Stage 1 Phase 1.2, R2, before the first candidate layout change rebuilds an index). Today's sync holds a kind's notes while its index rebuilds (`pausedAliases` in `search-sync.ts`); notes that narrow who may see a record skip that pause:

```prisma
model SearchSyncQueue {
  // … existing fields (kind, entityId, seq, changedAt) …
  /// The change narrows who may see the record (Stage 1 Phase 1.2). The poller writes
  /// such a note at once to the live index and to the one being built, and keeps it
  /// queued, so it applies again after the alias switch
  privacy Boolean @default(false)
}
```

M9 replaces `search_sync_note(p_kind, p_ids)` with `search_sync_note(p_kind, p_ids, p_privacy BOOLEAN DEFAULT false)`, dropping the two-argument version in the same transaction (with both, every two-argument call would be ambiguous). A note already queued keeps `"privacy" = "SearchSyncQueue"."privacy" OR EXCLUDED."privacy"` on conflict, so a later ordinary note never clears it. On an update, the triggers pass true when the change touches `anonymousToEmployers`, `profileVisibility` or `resumeSearchable` on a `CandidateProfile` (`search_sync_row`), `isActive`, `isSuspended` or `deletionRequestedAt` on a `User` (`search_sync_user`), or `isConfidential`, `postingVisibility` or `status` on a `JobPost` (`search_sync_row`); the profile editor's service passes it when a save removes or changes a section. Test: start a rebuild, turn anonymity on, then search for the old employer by words and by meaning; nothing is found.

```prisma
/// One thing people name in many ways (Stage 1 Phase 1.5): a role, skill, place,
/// industry, qualification, benefit or work word, with its English name and the ids it
/// stands for elsewhere. The lexicon index is built from these and their approved terms.
model LexiconConcept {
  id         String             @id @default(uuid())
  kind       LexiconConceptKind
  canonical  String             @db.VarChar(120)
  /// role:accountant, skill:tally, place:in.mh.pune, industry:it-software
  key        String             @unique @db.VarChar(140)
  /// { placeId?, skillKey?, functionalArea?, roleFamily? }
  links      Json?
  /// Searches a month (from SearchEvent totals), to order suggestions and the warm-up
  popularity Int                @default(0)
  archivedAt DateTime?
  createdAt  DateTime           @default(now())
  updatedAt  DateTime           @updatedAt

  terms LexiconTerm[]

  @@index([kind, popularity])
}

/// One way of saying a concept (Stage 1 Phase 1.5). Search uses APPROVED terms only;
/// PROPOSED terms are used only in evaluation runs. Nothing here writes to SuggestionEntry.
model LexiconTerm {
  id           String            @id @default(uuid())
  conceptId    String
  text         String            @db.VarChar(160)
  /// Lower case, marks removed, written in Latin letters: what matching compares
  normalized   String            @db.VarChar(160)
  /// en, hi, bn, mr, ta, te, kn, gu, ml, pa, or, ur, or mixed (Hinglish, Tanglish)
  language     String            @db.VarChar(8)
  /// ISO 15924: Latn, Deva, Beng, Taml, Telu, Knda, Gujr, Mlym, Guru, Orya, Arab
  script       String            @db.VarChar(4)
  kind         LexiconTermKind
  status       LexiconTermStatus @default(PROPOSED)
  /// synonyms | skill_aliases | role_vocabulary | functional_areas | places | wikidata | icu | lane_draft | staff
  source       String            @db.VarChar(16)
  /// The Wikidata item, for a place label (CC0)
  sourceRef    String?           @db.VarChar(32)
  reviewedById String?
  reviewedAt   DateTime?
  reviewNote   String?           @db.VarChar(300)
  createdAt    DateTime          @default(now())
  updatedAt    DateTime          @updatedAt

  concept    LexiconConcept @relation(fields: [conceptId], references: [id], onDelete: Cascade)
  reviewedBy User?          @relation("LexiconTermReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)

  @@unique([conceptId, language, normalized])
  @@index([status, language])
  @@index([normalized])
}
```

- **The lexicon's seed and re-tagging.** Multilingual place labels (Wikidata, CC0) are fetched once on a developer machine with the owner's OK (AI-D20), reviewed and committed as a data file; the deploy-time seed job reads only that file, so nothing is fetched from the server. When terms are approved, the re-tag step of the nightly `lexicon-rebuild` job (after the lexicon index is rebuilt) finds the records whose text holds any form of a changed term and notes them in batches of 500 through `search_sync_note`, at most 20,000 records a night; the rest wait for the next night. Each document carries `conceptsVersion`; index bodies get no `_meta.lexicon`, because the layout fingerprint covers `_meta` (`search-index-lifecycle.ts`) and a change there would rebuild whole indexes and pause their privacy sync.

Index fields added (one content index per kind, with language subfields; no per-language indexes on this two-node cluster):

| Index                    | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Stage |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `jobs`, `employers`      | `meaning_v1` (`knn_vector`, the model's dimensions, HNSW with m = 16, optionally `encoder: sq`); job `chunks` (nested) for long descriptions, holding the vector, `chunkType` and position but no text (a passage's text is re-cut from the database at answer time, see `passages`); text subfields `.icu`, `.latin`, `.hi`, `.bn`; `conceptsVersion`; for the vendor scope, `company.openToVendors`, `company.integrityStatus`, `company.merged` (a `mergedIntoId` is set), `company.ownerUserId` and `company.ownerActive` (the owner is an active, unsuspended EMPLOYER with no deletion request), under `company.` on both indexes so one compiled filter serves both, kept fresh by M25's triggers (below)                                                                        | 1     |
| `candidates`             | nested `chunks` with `meaning_v1`, `chunkType` and position (employer-visible text only); flat copies of the nested filter fields (`certificationNames`, `educationDegrees`, `educationLevels`, `itSkillKeys`), because on OpenSearch 2.18 a `nested` filter inside a nested vector query returns wrong hits (k-NN #2511); `conceptsVersion`                                                                                                                                                                                                                                                                                                                                                                                                                                            | 1     |
| profiles, posts, reviews | `<field>_en` (for example `bio_en`, `experienceText_en`; the English copy the stage files call `pivot_en`): an English pivot only for text people write in Indian languages, made at index time by the fast lane inside the free pool or by lexicon concept tagging, cached by text hash. Employers see it behind "Read in English" only where the compiler's `fields.source` allows it (AI-D26); an anonymous profile's identity fields never get one                                                                                                                                                                                                                                                                                                                                  | 1     |
| `lexicon` (new)          | every approved term, its normalised and transliterated forms, its concept key and popularity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 1     |
| `passages` (new)         | first-party page, help, developer and plan passages (`authoredBy: platform`) with `meaning_v1`, language and audience; small (about 2,000 passages per language). Plan passages are built in the backend from the live catalogue and re-indexed on every `touchCatalog`, so a price change reaches agents and the guest bot at once (`/pricing/*` is left out of the deploy-time build). Query-aware job and company passages are not stored here: they come from the matched `job_chunk`'s `inner_hits` position, their text re-cut from the database by the recipe version at answer time (masked, the confidential rule applied), because the page's jobs are read by id for their facts anyway and an indexed copy would add about 120 MB per node at 40,000 jobs × 3 chunks × 1 KB | 2     |

**Keeping the vendor scope fresh** (M25, Stage 1 Phase 1.7, before the job board and the marketplace go through the gateway). Today `search_sync_company` notes a company's OPEN jobs only when `companyName`, `logo`, `industry`, `companyType`, `companySize`, `isVerified`, `claimStatus`, `benefitItems`, `benefits` or `structuredPerks` change (its latest definition is in `20261128130000_benefits_and_job_fields`), and the User trigger notes only candidate profiles. So a company that leaves the marketplace, or whose owner is suspended, would stay visible to vendors until an unrelated change. M25 starts from that latest function and adds `openToVendors`, `integrityStatus`, `mergedIntoId` and `userId` to the columns whose change notes the OPEN jobs, so its `CREATE OR REPLACE` drops none of today's ten. It also adds a second User trigger, `User_search_sync_company_owner` (today's `search_sync_user()` stays as it is), that notes the owned company's employer document and its OPEN jobs when the owner's `role`, `isActive`, `isSuspended` or `deletionRequestedAt` change:

```sql
CREATE OR REPLACE FUNCTION search_sync_company_owner() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_company TEXT;
BEGIN
  SELECT c."id" INTO v_company FROM "CompanyProfile" c WHERE c."userId" = NEW."id";
  IF v_company IS NOT NULL THEN
    PERFORM search_sync_note('employer', ARRAY[v_company]);
    PERFORM search_sync_note('job', ARRAY(
      SELECT j."id" FROM "JobPost" j WHERE j."companyId" = v_company AND j."status" = 'OPEN'
    ));
  END IF;
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS "User_search_sync_company_owner" ON "User";
CREATE TRIGGER "User_search_sync_company_owner"
AFTER UPDATE ON "User"
FOR EACH ROW
WHEN ((OLD."role", OLD."isActive", OLD."isSuspended", OLD."deletionRequestedAt")
      IS DISTINCT FROM (NEW."role", NEW."isActive", NEW."isSuspended", NEW."deletionRequestedAt"))
EXECUTE FUNCTION search_sync_company_owner();
```

The compiled vendor scope then filters `company.ownerUserId` with `must_not` on the vendor's own user id ("never the vendor's own"). A parity test compares the board and the marketplace with `listJobBoard` and `listEmployerDirectory` after each toggle.

Columns added to existing tables (all nullable):

| Table         | Columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SearchEvent` | M12 (Stage 1 Phase 1.8): `meaning VarChar(12)` (used, off, timeout, error, breaker, busy, budget, scope, index; the outcomes of `meta.meaning`, §2.3), `language VarChar(8)`, `script VarChar(4)`, `input VarChar(10)` (typed, voice, assistant, memory), `meaningOnly SmallInt` (results only meaning found on the page). On the APPLICANTS surface (M12) and the STAFF surface (M18, the staff kind in `filters`), `query` is stored only after `maskText`, with single name tokens dropped, and those rows never feed a shared list. M20 (Stage 3 Phase 3.8, written from R9 with `ranking.ltr` at shadow): `rankFeatures Json?` on SEARCH rows, the first page only (at most 20 results, each with its id, position, word score, meaning similarity, engine score, freshness and paid tier; ids and numbers only, never words); above 5,000 searches a day, a stable 1-in-4 sample by search id (`ai.limits`); cleared after 90 days by `ai-retention-sweep` (§1.13) |
| `AgentEvent`  | M12: the same meaning columns, `meaning VarChar(12)` and `meaningOnly SmallInt`, plus `language VarChar(8)`, `meaningMode VarChar(8)` (the switch's state: shadow, staff, beta or on), `meaningMs SmallInt` (the time to vectorise the question) and `meaningRescued Boolean` (an answer that would otherwise have been empty). These names replace the meaning plan's Part 5 list (its `meaningOutcome` is `meaning`, its `meaningAdded` is `meaningOnly`), so only one set is added. M27 (Stage 2 Phases 2.3 and 2.8): `shape VarChar(8)` (legacy or agent), `lang VarChar(8)` (the answer language asked for), `budget SmallInt`, `tokens SmallInt`, `truncated Boolean` and `passages SmallInt`; `channel` gains the values `feed` (a parameterised feed fetch) and `safety` (one safety check, with its signs count and whether a model ran; never text)                                                                                                            |
| `JobPost`     | M27 (Stage 2 Phase 2.3): `lastEmployerActionAt DateTime?`, the employer's last action on a direct job (an edit, a status change or a stage move), set by those writes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

M12 ships in release R3, with Phase 1.8's metrics, before any surface leaves shadow. M27 ships in R4 with Phase 2.3: it adds `lastEmployerActionAt`, fills it from each direct job's latest employer audit entry (else `publishedAt`), and recreates `JobPost_search_sync_update` with `ARRAY['views', 'updatedAt', 'lastEmployerActionAt']`, so a stage move never re-indexes the job (M15's `statusChangedAt` arrives only in R6, so the backfill can't use it). The AI agents dashboard (stage-2 Phase 2.8) reads the agent-shape figures, feed fetches and safety checks from `AgentEvent`, the guest assistant's from `AiInteraction` (kind GUEST_HELP; no text) and connected agents' from `AiToolCall` and `ConnectedAgent`.

**`SearchHistory`** keeps its periods (90 days, at most 50 rows per person and search type) and gains one column (M15):

```prisma
model SearchHistory {
  // … existing fields …
  /// The company a CANDIDATE (CV search) row was made in, from getEmployerContext; null
  /// for job and company searches and for rows made before M15
  companyId String?

  @@index([userId, companyId, lastSeenAt])
}
```

- `recordSearch` and `addToSearchHistory` set it for CV searches (`CANDIDATE`, the only company-bound type; applicant lists are remembered in `QueryMemory`, which carries its own `companyId`), and the canonical blob behind `filtersHash` includes it for those searches (as it has included `q` and `location` since 4 Dec 2026), so the same search in two companies is two rows and the unique key stays as it is. Adding the company changes the hash, so M15 recomputes `filtersHash` for the rows it fills (on a collision it sums the hits into one row and keeps the latest `lastSeenAt`), and `recordSearch` adopts a still company-less row of the same search that counts for the current seat, as `adoptEarlierRow` did for the 4 Dec change. Test: repeating a CV search after M15 updates one row and adds none.
- Every reader (the CV search's "Recent searches", `GET /me/searches`, both miners, `GET /workspace` and the Guide's habits) keeps only rows of the current company. An older row with no company counts only if its `lastSeenAt` is on or after the current seat's `joinedAt` (for an owner without a seat row, the company's creation). M15 fills `companyId` on older CV-search rows whose `lastSeenAt` falls inside exactly one of the person's windows: a seat's `joinedAt` to `revokedAt`, or, for an owner without a seat row, from the company's creation; the rest stay null and fall under that rule. When a seat ends, its rows are hidden at once and deleted 30 days later (§1.13). Test: a seat that moves from company A to B sees none of A's searches, cards or memory.
- Searches made by voice, the Guide or a connected agent are written with `pagePath ''` and `pageHash = keyHash('')` (`utils/sitemap-buckets.ts`). The hash isn't null, so `fillSearchPages` skips the row, and `''` is already in `NOT_POPULAR_PAGES`, so they never reach the popular-searches sitemap; a later typed search of the same row sets its real page. Test: a voice row stays page-less through two sweep runs and never appears in `listPopularPagesInBucket`, `countPopularPages` or `topPopularPages`.
- Popular searches, question warm-up, related searches and evaluation sets read only job and company searches typed on a page, and only texts at least 5 different people searched in the last 30 days.

### 1.8 Connected agents (Stage 2 Phase 2.5)

`ConnectedAgent` is the grant; the other three are the OAuth tables. The resource is the backend's MCP server, `https://api.hireadda.in/mcp`; the issuer is `https://hireadda.in` (§2.8).

```prisma
/// A person's grant to their own AI assistant (Stage 2 Phase 2.5, AI-D16): which client,
/// which scopes, and which scopes it may use without a confirmation in Hire Adda: only
/// alerts:manage and jobs:write may be auto-approved (never applications, spending or
/// destructive tools). An employer seat's grant is bound to the company and the seat, and
/// the company's owners see and can revoke it (§2.9). Revoking it stops its tokens at
/// once. Staff accounts can't hold one.
model ConnectedAgent {
  id                String    @id @default(uuid())
  userId            String
  clientId          String    @db.VarChar(512)
  /// The company and seat the grant works in (employer seats only)
  companyId         String?
  memberId          String?
  scopes            String[]
  autoApproveScopes String[]  @default([])
  /// The daily caps the person set on the consent screen or in Connected apps, each at or
  /// below its default in ai.limits: { stageMoves?: ≤ 25, cvResults?: ≤ 100 }; null: the
  /// defaults. Counted per grant in the queue Redis (ai:grant:<grantId>:<kind>:<IST date>);
  /// past one, 403 AI_DAILY_LIMIT
  dailyCaps         Json?
  /// The client's name when granted, as the person saw it
  clientName        String    @db.VarChar(120)
  lastUsedAt        DateTime?
  revokedAt         DateTime?
  /// person | seat_ended | permissions_reduced | company_changed | account_suspended | deletion_requested | signed_out_everywhere | password_change | password_reset | account_recovery | email_change | mfa_reset | refresh_reuse | client_blocked | company_owner | staff
  revokedReason     String?   @db.VarChar(24)
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt

  user    User                     @relation("ConnectedAgentUser", fields: [userId], references: [id], onDelete: Cascade)
  client  OAuthClient              @relation(fields: [clientId], references: [id], onDelete: Cascade)
  company CompanyProfile?          @relation(fields: [companyId], references: [id], onDelete: Cascade)
  member  EmployerTeamMember?      @relation(fields: [memberId], references: [id], onDelete: SetNull)
  codes   OAuthAuthorizationCode[]
  tokens  OAuthToken[]

  @@index([userId, revokedAt])
  @@index([clientId])
  @@index([memberId, revokedAt])
}

/// A connected agent's client: a Client ID Metadata Document (its HTTPS address is the
/// client_id; fetched only when a signed-in person with a verified phone presses Connect,
/// then checked and cached; §2.8), or one Hire Adda registered. Public clients only: no
/// secret, PKCE S256. There is no dynamic registration.
model OAuthClient {
  /// The client_id: the metadata document's address, or ha_client_<random> for one we registered
  id                String          @id @db.VarChar(512)
  kind              OAuthClientKind
  name              String          @db.VarChar(120)
  clientUri         String?         @db.VarChar(512)
  logoUri           String?         @db.VarChar(512)
  redirectUris      String[]
  grantTypes        String[]
  metadataHash      String?         @db.VarChar(64)
  metadataFetchedAt DateTime?
  /// From its Cache-Control, at most 24 hours
  metadataExpiresAt DateTime?
  blockedAt         DateTime?
  blockedReason     String?         @db.VarChar(300)
  blockedById       String?
  lastSeenAt        DateTime?
  createdAt         DateTime        @default(now())
  updatedAt         DateTime        @updatedAt

  grants ConnectedAgent[]

  @@index([kind, createdAt])
  @@index([blockedAt])
}

/// An authorization code: single use, valid 60 seconds, bound to the client, the redirect
/// address, the PKCE challenge, the scopes and the resource. Only its hash is kept. Using
/// it a second time revokes every token issued from it.
model OAuthAuthorizationCode {
  id               String    @id @default(uuid())
  codeHash         String    @unique @db.VarChar(64)
  connectedAgentId String
  userId           String
  redirectUri      String    @db.VarChar(512)
  scopes           String[]
  /// The MCP server's canonical address (RFC 8707): https://api.hireadda.in/mcp
  resource         String    @db.VarChar(200)
  codeChallenge    String    @db.VarChar(128)
  expiresAt        DateTime
  usedAt           DateTime?
  createdAt        DateTime  @default(now())

  connectedAgent ConnectedAgent @relation(fields: [connectedAgentId], references: [id], onDelete: Cascade)

  @@index([expiresAt])
}

/// An access token (15 minutes) or a refresh token (30 days, replaced on every use). Both
/// are random strings, and only their SHA-256 is kept. Their audience is exactly the
/// resource. A refresh token used twice revokes its whole family.
model OAuthToken {
  id               String         @id @default(uuid())
  tokenHash        String         @unique @db.VarChar(64)
  kind             OAuthTokenKind
  connectedAgentId String
  userId           String
  scopes           String[]
  resource         String         @db.VarChar(200)
  /// Shared by every token from one authorization
  familyId         String
  parentId         String?
  expiresAt        DateTime
  /// A refresh token: when it was replaced
  usedAt           DateTime?
  revokedAt        DateTime?
  /// person | rotation_reuse | grant_revoked | account_suspended | client_blocked
  revokedReason    String?        @db.VarChar(20)
  lastUsedAt       DateTime?
  createdAt        DateTime       @default(now())

  connectedAgent ConnectedAgent @relation(fields: [connectedAgentId], references: [id], onDelete: Cascade)

  @@index([familyId])
  @@index([connectedAgentId, kind, revokedAt])
  @@index([expiresAt])
}
```

An index kept in SQL only: one live grant per person, client and company.

```sql
CREATE UNIQUE INDEX IF NOT EXISTS "ConnectedAgent_one_live"
  ON "ConnectedAgent" ("userId", "clientId", COALESCE("companyId", ''))
  WHERE "revokedAt" IS NULL;
```

A grant is revoked automatically, with its tokens, on every event in stage-2 Phase 2.5's list, which is the one list: a password change or reset, account recovery, an email change, an MFA reset, signing out everywhere, suspension, a deletion request, the seat ending, the seat's permissions shrinking below its scopes, a call from an account now working in another company (`company_changed`), a refresh token presented again after rotation (`refresh_reuse`), and staff blocking the client; account deletion removes it with the account. A company owner can also revoke one seat's grant (`company_owner`). The person is told which apps were disconnected. A test covers each reason. Switching the company's `connectedAgents` off in its `CompanyAiPolicy` revokes nothing: while it is off, every call under a grant bound to the company is refused with 403 `AI_OFF_FOR_COMPANY`, and the grants work again when it is turned back on (there is no separate company column for it). Applications made through any grant count in the one daily cap on AI-made applications (AI-D40; §2.12), with no per-grant cap on applications; stage moves and new CV results have per-grant caps (`dailyCaps`).

### 1.9 Behaviour, habits, plans and skill checks (Stage 4)

Prisma sees `BehaviorEvent` as a plain table; its migration creates it partitioned by month. A partitioned table's primary key must include the partition column, hence `(id, at)`. `at` is the event's own time, so a retried event hits the same key and is ignored (`ON CONFLICT DO NOTHING`).

**Capture rules** (Stage 4 Phase 4.1):

- One check, `canCapture(subject)` (`intelligence/behavior/can-capture.ts`), decides every write: the `behavior.capture` switch for the person, the personalisation consent, and not `account.under18`. The browser route, every server-side producer and the stream worker (for each event it reads) call it; without it nothing is written to `BehaviorEvent`, `BehaviorDaily` or the Redis features, and the event counts only in a total without ids.
- **Company binding:** an event made while working in a company carries that `companyId` (null for personal work); every reader keeps only the current company, as for `SearchHistory` (§1.7).
- **No words, no protected values:** a filter tree enters an event only through `filters/event-tree.ts`, which drops text, semantic and policy nodes (keeping `props.hasWords`), keeps each sensitive node as `{ field, sensitive: true }` without its value, and marks the event `sensitive`, so the miner skips it. A test checks that no event row holds a query string or a protected value.
- `screen_viewed` isn't sampled at random: one per capability per session per 10 minutes. `profile_viewed` for jobs comes from job.service's job-page read, for signed-in viewers with consent (`trackJobView` stays anonymous). `pipeline_moved` comes from `APPLICATION_STATUS_CHANGED`, whose payloads gain `actorUserId` and `companyId` (§5.6); events without an actor are dropped, so one seat's moves are never filed under another person.
- Daily plan progress, streaks and habit-card use are service data, not behaviour events: they are recorded without the consent (below), and events only mirror them for people who gave it.

```prisma
/// A behaviour event (Stage 4 Phases 4.1–4.2): what a signed-in person with the
/// personalisation consent did, as ids and codes, never typed text and never a protected
/// field's value. Partitioned by month on `at` (raw SQL in its migration). Rows go 90 days
/// after `at`. Erasing an account deletes by userId.
model BehaviorEvent {
  /// The event's own id, from the browser or the domain event
  id           String   @db.Uuid
  /// When it happened, held to within 5 minutes of the server clock; the partition key
  at           DateTime
  userId       String
  /// The company the person was working in; null for personal work
  companyId    String?  @db.VarChar(36)
  sessionId    String?  @db.VarChar(64)
  /// search_executed, filter_toggled… (intelligence/behavior/catalog.ts)
  name         String   @db.VarChar(48)
  version      Int      @default(1) @db.SmallInt
  /// client | server | derived
  source       String   @db.VarChar(8)
  surface      String?  @db.VarChar(48)
  capabilityId String?  @db.VarChar(96)
  recordKind   String?  @db.VarChar(24)
  recordId     String?  @db.VarChar(64)
  /// The event tree's signature (filters/event-tree.ts)
  signature    String?  @db.VarChar(64)
  /// The tree had a protected field (no value kept); the miner skips the event
  sensitive    Boolean  @default(false)
  props        Json?
  receivedAt   DateTime @default(now())

  @@id([id, at])
  @@index([userId, at])
  @@index([surface, at])
  @@index([receivedAt])
}
```

```sql
-- BehaviorEvent: one partition per UTC month. There is no default partition, so old
-- months can be detached concurrently. If a month is missing, the stream worker creates
-- it on the error "no partition of relation ... found for row" and retries once.
CREATE TABLE IF NOT EXISTS "BehaviorEvent" (
    "id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,
    "companyId" VARCHAR(36),
    "sessionId" VARCHAR(64),
    "name" VARCHAR(48) NOT NULL,
    "version" SMALLINT NOT NULL DEFAULT 1,
    "source" VARCHAR(8) NOT NULL,
    "surface" VARCHAR(48),
    "capabilityId" VARCHAR(96),
    "recordKind" VARCHAR(24),
    "recordId" VARCHAR(64),
    "signature" VARCHAR(64),
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "props" JSONB,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BehaviorEvent_pkey" PRIMARY KEY ("id", "at")
) PARTITION BY RANGE ("at");

CREATE INDEX IF NOT EXISTS "BehaviorEvent_userId_at_idx" ON "BehaviorEvent" ("userId", "at");
CREATE INDEX IF NOT EXISTS "BehaviorEvent_surface_at_idx" ON "BehaviorEvent" ("surface", "at");
CREATE INDEX IF NOT EXISTS "BehaviorEvent_receivedAt_idx" ON "BehaviorEvent" ("receivedAt");

CREATE OR REPLACE FUNCTION behavior_event_partition(p_day DATE) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
  v_from DATE := date_trunc('month', p_day)::date;
  v_to   DATE := (date_trunc('month', p_day) + interval '1 month')::date;
  v_name TEXT := 'BehaviorEvent_' || to_char(v_from, 'YYYY_MM');
BEGIN
  EXECUTE format(
    'CREATE TABLE IF NOT EXISTS %I PARTITION OF "BehaviorEvent" FOR VALUES FROM (%L) TO (%L)',
    v_name, v_from, v_to);
  RETURN v_name;
END
$$;

SELECT behavior_event_partition(CURRENT_DATE);
SELECT behavior_event_partition((CURRENT_DATE + interval '1 month')::date);
SELECT behavior_event_partition((CURRENT_DATE + interval '2 months')::date);
```

An index made on the parent table is made on every partition, including later ones. The `behavior-partitions` job runs the retention each night on the direct database connection, never through PgBouncer (`DETACH … CONCURRENTLY` can't run inside a transaction block):

```sql
SELECT behavior_event_partition((CURRENT_DATE + interval '2 months')::date);
DELETE FROM "BehaviorEvent" WHERE "at" < (timezone('UTC', now()) - interval '90 days');
-- then, for each partition (from pg_inherits) whose upper bound is more than 90 days ago:
ALTER TABLE "BehaviorEvent" DETACH PARTITION "BehaviorEvent_2027_01" CONCURRENTLY;
DROP TABLE "BehaviorEvent_2027_01";
```

The `DELETE` touches only the oldest live month, so raw events never live past 90 days, as 02-security §9 promises.

```prisma
/// A person's behaviour by IST day, company, surface, capability and event (Stage 4 Phase
/// 4.2). The nightly behavior-daily job only upserts the IST days touched by events
/// received since its last run (its marker is the queue Redis key beh:daily:last) and
/// never truncates, so the 13 months it keeps survive the 90-day life of raw events. Read
/// by the habit miner, the Frequent group, habit weighting of widgets (each widget counts
/// through the capability it links to) and the role-cluster priors (only consenting
/// people, in clusters of 20 or more). Rows older than 13 months go in
/// ai-retention-sweep; a company's rows go 30 days after the seat's revokedAt; withdrawal
/// and erasure delete by userId.
model BehaviorDaily {
  userId       String
  day          DateTime @db.Date
  /// The company the events were made in; '' for personal rows
  companyId    String   @default("") @db.VarChar(36)
  /// Empty when the event has no surface
  surface      String   @db.VarChar(48)
  /// From BehaviorEvent.capabilityId (screen_viewed carries one and no surface); '' when none
  capabilityId String   @default("") @db.VarChar(96)
  name         String   @db.VarChar(48)
  count        Int
  lastAt       DateTime

  @@id([userId, day, companyId, surface, capabilityId, name])
  @@index([day])
}

/// Remembered searches per person and surface (Stage 4 Phase 4.3): the last state
/// (CURRENT), the last 10 different ones (RECENT, needs consent), the pinned ones (SAVED)
/// and the mined ones (HABIT, needs consent). CURRENT needs the consent too on surfaces
/// that SearchHistory doesn't already cover (applicants, the vendor marketplace and job
/// board, staff tables): PUT /me/searches refuses it there without consent, and a
/// withdrawal deletes those CURRENT rows with RECENT and HABIT. Saved searches and job
/// alerts are linked, not copied. Policy nodes and protected fields are never stored.
/// Company-bound rows follow the conversation rule.
model QueryMemory {
  id            String          @id @default(uuid())
  userId        String
  companyId     String?
  surface       String          @db.VarChar(48)
  kind          QueryMemoryKind
  filters       Json
  signature     String          @db.VarChar(64)
  /// The words, kept as SearchHistory keeps them (contacts masked)
  words         String?         @db.VarChar(200)
  /// SHA-256 of the normalised words ('' for none), so two searches that differ only in
  /// their words don't collide
  wordsHash     String          @default("") @db.VarChar(64)
  sort          String?         @db.VarChar(32)
  label         String?         @db.VarChar(120)
  savedSearchId String?
  jobAlertId    String?
  uses          Int             @default(1)
  hiddenAt      DateTime?
  lastUsedAt    DateTime        @default(now())
  createdAt     DateTime        @default(now())
  updatedAt     DateTime        @updatedAt

  user User @relation("QueryMemoryUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, companyId, surface, kind, signature, wordsHash])
  @@index([userId, surface, lastUsedAt])
}
```

An index kept in SQL only: `CREATE UNIQUE INDEX IF NOT EXISTS "QueryMemory_one_current" ON "QueryMemory" ("userId", "companyId", "surface") NULLS NOT DISTINCT WHERE "kind" = 'CURRENT';`. The unique keys of `QueryMemory`, `HabitCard` and `ActionQueueItem` that include a nullable `companyId` are made `NULLS NOT DISTINCT` too (§1.6).

```prisma
/// A one-click card for something a person does again and again (Stage 4 Phase 4.5),
/// mined each night with the personalisation consent. A signature holding a protected
/// field is never mined. The first miner counts a repeat only when the search was made
/// within 28 days and last run within 14 (SearchHistory.hits is a lifetime count);
/// confidence = min(1, repeats / 6), and a card shows only at 0.5 or above. A sequence
/// (A then B) makes an open_next card shown only on A's screen; the time of day only
/// orders cards. A card expires 21 days after its last repeat. Its title, why line and
/// action are rendered under the current person each time it is shown (requires), and
/// opening it checks access again. At most 3 are shown; one dismissed twice is hidden
/// for 30 days. Kept 13 months, and deleted when the consent is withdrawn. Company-bound
/// cards follow the conversation rule.
model HabitCard {
  id             String         @id @default(uuid())
  userId         String
  companyId      String?
  /// recruiter_pipeline (shown first, as "Resume today's pipeline") | new_applicants | weekly_search | check_applications | vendor_leads | staff_queue | open_next
  kind           String         @db.VarChar(24)
  capabilityId   String         @db.VarChar(96)
  /// open_next only: the screen it is shown on
  showOn         String?        @db.VarChar(96)
  /// { filters, sort?, tab?, dialog? }, never policy nodes or protected fields
  action         Json
  /// Always set, so a person can hold several cards of one kind in a company: the filter
  /// tree's signature; for open_next, SHA-256 of screen A and screen B; for a kind with no
  /// filter tree, SHA-256 of its rule and the record ids it names
  signature      String         @db.VarChar(64)
  /// A message id and its values, translated when shown
  title          Json
  /// { rule: repeat, weekday, sequence or time; count; days; weekdays? }
  why            Json
  /// What showing it needs, checked each time: { teamPermission?, jobIds?, planFeature?, careerStage? }
  requires       Json?
  confidence     Float
  lastRepeatAt   DateTime?
  state          HabitCardState @default(NEW)
  timesDismissed Int            @default(0) @db.SmallInt
  hiddenUntil    DateTime?
  hiddenAt       DateTime?
  lastShownAt    DateTime?
  lastUsedAt     DateTime?
  createdAt      DateTime       @default(now())
  updatedAt      DateTime       @updatedAt

  user User @relation("HabitCardUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, companyId, kind, signature])
  @@index([userId, state])
}

/// An action-queue item and what the person did with it (Stage 4 Phase 4.6). The rules
/// of Phase 4.6's rule catalogue (one file per rule in intelligence/nba/rules/) make the
/// items from real records in the nightly action-queue-refresh; this keeps the
/// precomputed text and link, what showing it needs, and its state. GET /workspace and the digest drop any
/// item whose requires fail for the person at that moment (team permission, job access
/// and departments, plan feature, seat status, career stage, consent), so a seat moved
/// to ASSIGNED at noon never sees, or is mailed, another job's item. profile-reminder
/// sets notifiedAt when it sends the same profile step, so the digest skips that item
/// for 7 days. Kept 90 days after the last change (updatedAt), then deleted by
/// ai-retention-sweep; a company's items go 30 days after the seat's revokedAt.
model ActionQueueItem {
  id           String          @id @default(uuid())
  userId       String
  /// The company the item belongs to; null for a candidate's own items
  companyId    String?
  /// <rule>:<record ids>, for example shortlisted_idle:job:<jobId>
  itemKey      String          @db.VarChar(160)
  rule         String          @db.VarChar(48)
  /// { messageId, values, href }: rendered in the person's language when shown
  payload      Json
  /// { teamPermission?, jobIds?, planFeature?, careerStage? }
  requires     Json
  /// When the nightly refresh computed it
  computedAt   DateTime
  state        ActionItemState @default(OPEN)
  snoozedUntil DateTime?
  /// When it was last sent in a digest or a notification (no double nagging)
  notifiedAt   DateTime?
  doneAt       DateTime?
  createdAt    DateTime        @default(now())
  updatedAt    DateTime        @updatedAt

  user User @relation("ActionQueueItemUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, companyId, itemKey])
  @@index([userId, state])
  @@index([updatedAt])
}

model JobApplication {
  // … existing fields …
  /// The last stage move (Stage 4 Phase 4.6): set in every status write (job.service.ts
  /// near 2554, 2877, 3691 and 3777, and the bulk status route), never by rescoring
  statusChangedAt DateTime?
  /// An employer's first move out of APPLIED (time to first stage move, Phase 4.10);
  /// a withdrawal, the candidate's own, never sets it
  firstMovedAt    DateTime?
  /// The seat that made that first move, set together with firstMovedAt; it credits each
  /// member in the owners' team-times view (Phase 4.10)
  firstMovedById  String?

  @@index([jobId, status, statusChangedAt])
}

model CandidateProfile {
  // … existing fields …
  /// When the person last read their applications list (Stage 4 Phase 4.6): service data,
  /// set by that list's read; the action queue's application_update item shows only moves
  /// whose statusChangedAt is newer
  applicationsSeenAt DateTime?
}

/// A dashboard's layout per person and surface (Stage 4 Phase 4.8): the widget order, the
/// pins and whether it adapts. A weekly reorder keeps the layout it replaced in previous,
/// so one tap undoes it. With workspace.adaptiveLayout off, dashboards look as today;
/// with it on and no row, the person's role default (Stage 4 Phase 4.8's table) shows.
model WorkspaceLayout {
  id        String    @id @default(uuid())
  userId    String
  /// candidate_dashboard | employer_dashboard | vendor_hub | staff_home
  surface   String    @db.VarChar(32)
  /// [{ id, position, size: S | M | L, pinned, locked }]
  widgets   Json
  adaptive  Boolean   @default(false)
  changedAt DateTime?
  previous  Json?
  updatedAt DateTime  @updatedAt

  user User @relation("WorkspaceLayoutUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, surface])
}

/// A fresher's plan for the week (Stage 4 Phase 4.7): written by the candidate on Monday
/// in about 3 minutes, and the source of that week's daily tasks. Private.
model WeeklyPlan {
  id               String   @id @default(uuid())
  userId           String
  /// The IST Monday
  weekStart        DateTime @db.Date
  /// Two target roles (lexicon concept keys), one of them a broader related role
  targetRoles      String[]
  placeIds         String[]
  /// Where to look: hire_adda | referrals | walk_ins | campus | other
  sources          String[]
  applicationsGoal Int      @db.SmallInt
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  user User @relation("WeeklyPlanUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, weekStart])
}

/// A candidate's daily-plan streak (Stage 4 Phase 4.7): the number of days with a task
/// done. A day counts when the person does any one task; applying is never needed. One
/// rest day a week doesn't break it, and a missed day only starts a new count: no loss
/// wording, no penalty. Kept in Postgres as service data, so it works without the
/// personalisation consent. Private. The cache Redis holds a copy. The plan-reminders job
/// (§5.6) sends a reminder (digest category plan_reminders, label "Daily plan reminders")
/// at reminderAt unless the plan was opened that IST day; a reminder counts as ignored when
/// the plan isn't opened before the next one, and after two in a row reminders pause
/// until the person opens the plan again.
model Streak {
  userId            String    @id
  current           Int       @default(0)
  longest           Int       @default(0)
  /// The last IST day with a task done
  lastDay           DateTime? @db.Date
  /// The IST Monday of the week whose rest day has been used
  restWeek          DateTime? @db.Date
  /// The daily reminder time, HH:MM in IST; null for none (off by default)
  reminderAt        String?   @db.VarChar(5)
  /// When the dashboard last read the plan
  planOpenedAt      DateTime?
  /// Reminders ignored in a row; reset when the plan is opened
  remindersIgnored  Int       @default(0) @db.SmallInt
  /// Set after two ignored reminders; cleared when the plan is opened
  remindersPausedAt DateTime?
  createdAt         DateTime  @default(now())
  updatedAt         DateTime  @updatedAt

  user User @relation("StreakUser", fields: [userId], references: [id], onDelete: Cascade)
}

/// One task of a candidate's daily plan (freshers) or weekly plan (experienced) (Stage 4
/// Phase 4.7). Made each morning by daily-plan-build from the week's plan and features
/// that exist, in the week plan's order, within about 6 minutes a day (review matches 2,
/// apply 1 each, practice 2, a profile step 2, a skill check 3); a kind with nothing to
/// offer is skipped, and a skill is checked at most once in 30 days. The owner's examples
/// are default kinds: skill_check ("Complete 1 skill check") and apply_strong_matches
/// ("Apply to up to 3 strong matches posted today": 70+ matches from verified direct
/// employers posted in the last 24 hours IST, else 72). Done is detected on the server as
/// service data, with no consent needed: applying, saving or "not for me" on a listed
/// job, sending practice answers (the free, no-model POST /candidates/me/interview-prep/
/// answers, which keeps no answer text) or submitting a practice round, finishing a
/// profile step, adding a project or a
/// certification, or finishing a skill check updates progress and the Streak; behaviour
/// events only mirror it for people with the consent.
model DailyPlanTask {
  id        String    @id @default(uuid())
  userId    String
  /// The IST day, or the IST Monday for a weekly plan
  day       DateTime  @db.Date
  /// daily | weekly
  cadence   String    @db.VarChar(8)
  /// make_week_plan | review_strong_matches | apply_strong_matches | practice_questions | add_project | add_certification | profile_step | skill_check | target_roles | update_achievements | review_connect_requests
  kind      String    @db.VarChar(32)
  /// { jobIds?, questionIds?, briefId?, skillKey?, step? }
  target    Json?
  /// About how long it takes, shown on the task
  minutes   Int       @default(2) @db.SmallInt
  goal      Int       @default(1) @db.SmallInt
  progress  Int       @default(0) @db.SmallInt
  doneAt    DateTime?
  skippedAt DateTime?
  createdAt DateTime  @default(now())

  user User @relation("DailyPlanTaskUser", fields: [userId], references: [id], onDelete: Cascade)

  @@unique([userId, day, kind])
  @@index([userId, day])
}

/// Short multiple-choice questions for one skill (Stage 4 Phase 4.7, AI-D21). Drafted,
/// then approved in Super Admin → Career Stage (career_stage.content.approve) before any
/// candidate sees them. An approved version never changes; an edit makes the next version.
model SkillCheckBank {
  id           String              @id @default(uuid())
  /// The skill's matching/vocabulary skillKey
  skillKey     String              @db.VarChar(80)
  title        String              @db.VarChar(120)
  version      Int                 @default(1)
  language     String              @default("en") @db.VarChar(8)
  /// [{ id, prompt, options (4), answer (0 to 3), explanation }]: 10 to 30 questions
  questions    Json
  perCheck     Int                 @default(10) @db.SmallInt
  passMark     Int                 @default(7) @db.SmallInt
  status       CareerContentStatus @default(DRAFT)
  /// staff | lane_draft
  source       String              @default("staff") @db.VarChar(12)
  approvedAt   DateTime?
  approvedById String?
  createdById  String?
  createdAt    DateTime            @default(now())
  updatedAt    DateTime            @updatedAt

  attempts SkillCheckAttempt[]

  @@unique([skillKey, language, version])
  @@index([status, skillKey])
}

/// A candidate's skill check. Private: results are never shown to employers, and there
/// is no badge, not even a self-assessment one.
model SkillCheckAttempt {
  id          String    @id @default(uuid())
  userId      String
  bankId      String
  questionIds String[]
  answers     Int[]
  score       Int?      @db.SmallInt
  passed      Boolean?
  startedAt   DateTime  @default(now())
  finishedAt  DateTime?

  user User           @relation("SkillCheckAttemptUser", fields: [userId], references: [id], onDelete: Cascade)
  bank SkillCheckBank @relation(fields: [bankId], references: [id], onDelete: Restrict)

  @@index([userId, startedAt])
  @@index([bankId])
}
```

- **The owner's 48-hour example** ("3 shortlisted candidates haven't been messaged in 48h") reads `statusChangedAt` and the CV_UNLOCK ledger rows: shortlisted with no stage move or unlock in 48 hours. Calls leave the rule, and AI-D22's wording, until a call is recorded somewhere. M15 fills them from the audit trail: `APPLICATION_STATUS_UPDATE` entries match by `entityId` = the application id; `APPLICATION_SHORTLIST` and `APPLICATION_SELECT` entries record the candidate as `entityId` and the job only in `details.body.jobId`, so they match by (candidate, `jobId`); a SELECTED row may use `selectedAt`. `statusChangedAt` takes the latest such entry, else `appliedAt`; `firstMovedAt` takes the earliest and `firstMovedById` its `performedBy`, and both stay null for rows still APPLIED (never `appliedAt`). "Time to first stage move" leaves out applications an employer created already SHORTLISTED or SELECTED from the CV search. Each rule's source and where clause, threshold, team permission (`applications.view`; `billing.view` for credits; `jobs.publish` for approvals), plan feature, career stage, item key and most items are in stage-4 Phase 4.6's rule catalogue.
- **The smart digest** is two categories, because each `DIGEST_CATEGORIES` entry has one audience and one default: `next_steps_candidate` (CANDIDATE, WEEKLY; on its days it replaces `saved_jobs_closing`) and `next_steps_employer` (EMPLOYER, DAILY; on its days it replaces `applications_awaiting`). Both join `digestPrefsShape`, `DigestPreferences.tsx`, the notifications page, the notification-optout labels and the email preview registry, with a handler in `recurring-digests.worker.ts`, inside the shared cap of 2 a day per audience. The candidate queue's profile item comes from profile completeness's `nextSteps[0]` and replaces `NextStepsCard` while `workspace.actionQueue` is on.
- **The Frequent group** in the sidebar is opt-in: `updateUiPreferencesSchema.sidebar` and `SidebarPreferences` gain `frequent: z.boolean().optional()` (today's schema strips unknown keys, so without it the choice would be lost), switched from the sidebar's own menu. Its items are the top 4 capabilities by `screen_viewed` in `BehaviorDaily` over 28 days (counted by `capabilityId`; with the consent; hidden without it), recomputed at most weekly, leaving out pinned items and filtered by `buildNavFilter`. The four and the date they were computed live in the person's `beh:f:<userId>:<companyId|p>` features (`frequent`, `frequentAt`), rebuilt from `BehaviorDaily` when the key is missing. Test: existing pins, expanded and collapsed groups survive a save with the new key.

### 1.10 Recommendations, alerts and market additions (Stages 3 and 5)

```prisma
model JobApplication {
  // … existing fields …
  /// The candidate's top choice (Stage 3): one application a month, set only by the
  /// person (never by the Guide or auto-apply), never moved once given. The employer
  /// sees a "Top choice" chip; it orders equal fits only and never changes the score
  topChoiceAt DateTime?
}

model ResumeDesign {
  // … existing fields (one of Candidate Premium's five versions) …
  /// The job this version was tailored for by the résumé writer (Stage 5's writers); its
  /// rewritten wording lives in settings.overrides, and every fact comes from the profile
  jobPostId String?
}

model JobAlert {
  // … existing fields …
  /// filters | like_this (Stage 3 Phase 3.5). A sentence alert is a filters alert whose
  /// filters hold the understood tree and a semantic node
  kind            String    @default("filters") @db.VarChar(12)
  /// like_this: the job it was made from, and its title as it was then (shown as "Like: <title>")
  seedJobId       String?
  seedTitle       String?   @db.VarChar(160)
  /// like_this: the lowest meaning similarity a job must reach (from ai.meaning, frozen)
  similarityFloor Float?
  /// The weekly cap: jobs sent this week, and the IST Monday it counts from
  weeklyCount     Int       @default(0) @db.SmallInt
  weekStart       DateTime? @db.Date
  /// "Fewer like this" taps; each raises the floor a step, and 3 pause the alert
  fewerLikeThis   Int       @default(0) @db.SmallInt
}

/// A step people take from one role to the next (Stage 3 Phase 3.11): rebuilt each night
/// by career-paths-build from the role families in matching/vocabulary.ts and approved
/// lexicon relations (LADDER), plus moves seen in profiles from one title to the next,
/// kept only where at least 20 different people made them (OBSERVED). No personal data
/// and no protected field is read or stored.
model CareerPathEdge {
  fromConceptId String
  toConceptId   String
  /// LADDER | OBSERVED
  source        String   @db.VarChar(8)
  /// OBSERVED: how many different people made the move (at least 20)
  people        Int      @default(0)
  updatedAt     DateTime @updatedAt

  @@id([fromConceptId, toConceptId, source])
  @@index([fromConceptId])
}

/// An interview kit for one job (Stage 5 Phase 5.7b): 6 to 10 questions from the job's
/// must-haves, what a good answer covers and a 1-to-4 rating guide, drafted by the writer
/// (kind interview_kit) and saved only by the employer. A new save makes a new version.
/// No question about a protected trait (a word-list test in each language).
model InterviewKit {
  id          String   @id @default(uuid())
  jobId       String
  companyId   String
  version     Int      @default(1)
  /// [{ id, text, covers, ratingGuide: [4 lines], source: draft | edited | own }]
  questions   Json
  createdById String?
  createdAt   DateTime @default(now())

  job       JobPost        @relation(fields: [jobId], references: [id], onDelete: Cascade)
  company   CompanyProfile @relation(fields: [companyId], references: [id], onDelete: Cascade)
  createdBy User?          @relation("InterviewKitCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)

  @@unique([jobId, version])
  @@index([companyId, createdAt])
}

model ScreeningAnswer {
  // … existing fields …
  /// A labelled machine translation into English, made once at submit by the fast lane
  /// inside the free pool when the AI's own language detector says the answer isn't in
  /// English (never the shared detectLanguage, which WhatsApp routing keeps). Shown under
  /// the original as "Machine translation". Needs AI-D26's answer; null otherwise
  answerEn       String?
  /// The answer's language as detected: hi, ta… or mixed
  answerLanguage String?  @db.VarChar(8)
}
```

`SavedSearch.searchType` is a plain string today (`CANDIDATE_SEARCH` or `JOB_SEARCH`); it also takes `VENDOR_BOARD` and `VENDOR_MARKETPLACE` (vendor alerts, Stage 3 Phase 3.5), whose `/saved-searches` routes check `vendors.manage` and an active Vendor Connect. No migration is needed for those values. Its `filters` may hold a semantic node.

One top choice per candidate per IST month, held by an index (date arithmetic on a `timestamp` is immutable, so it can be indexed):

```sql
CREATE UNIQUE INDEX IF NOT EXISTS "JobApplication_one_top_choice_a_month"
  ON "JobApplication" ("candidateId", date_trunc('month', "topChoiceAt" + interval '330 minutes'))
  WHERE "topChoiceAt" IS NOT NULL;
```

Spoken answers to screening questions need no column of their own: the transcript, reviewed by the candidate, is the `ScreeningAnswer.answer` text they send. The audio is never stored. When the answer isn't in English, `answerEn` is made at submit as above; on profiles, "Read in English" shows Stage 1's English copy (`pivot_en`, stored as `<field>_en`) instead (§1.7), with no new model call. Both are gated by the compiler's `fields.source` for the reader, never given for an anonymous profile's identity fields, and never cached across companies.

A profile opened through the Guide or a connected agent is recorded with a new `ProfileView.viewType` value, `CANDIDATE_PROFILE_AI` (the column is a string holding `CANDIDATE_PROFILE` or `COMPANY_PROFILE` today, so no migration is needed), and is never shown to the candidate as a person's visit (02-security §5.2). The candidate's data export still names the company whose assistant read the profile.

### 1.11 Back-relations on existing models

- `User`: `aiCreditUsages`, `aiFreeCreditClaims`, `aiInteractions`, `aiConfirmations`, `aiFeedback`, `aiConversations`, `aiDeepLinks`, `aiMemoryFacts`, `aiSettings` (`UserAiSettings?`), `connectedAgents`, `queryMemories`, `habitCards`, `actionQueueItems`, `workspaceLayouts`, `weeklyPlans`, `streak`, `dailyPlanTasks` and `skillCheckAttempts`, plus the named relations `JobAccessGrantedBy`, `CompanyDepartmentCreatedBy`, `JobPublishRequester`, `JobPublishDecider`, `CompanyAiPolicyUpdatedBy`, `LexiconTermReviewer`, `AiApprovalRequester`, `AiApprovalDecider`, `InterviewKitCreatedBy`, `TranslationReviewer`, `GlossaryTermEditor`, `NoticeTextApprover` and `IntegrityFlagChecker`.
- `CompanyProfile`: `departments CompanyDepartment[]`, `publishRequests JobPublishRequest[]`, `aiPolicy CompanyAiPolicy?`, `connectedAgents ConnectedAgent[]` and `interviewKits InterviewKit[]`.
- `EmployerTeamMember`: `jobAccess JobAccess[]` and `connectedAgents ConnectedAgent[]`. `JobPost`: as in §1.2, plus `interviewKits InterviewKit[]`.
- `AgentEvent`, `SearchEvent`, `SearchVector`, `BehaviorEvent`, `BehaviorDaily`, `AiSpendDaily`, `AiRecordAccess`, `AiAdminAction`, `CareerPathEdge` and `LegalHold` have no relations, and nor do `IntegrityFlag`'s subject (it points at many tables) or `AiApprovalRequest`'s card id, as `AgentEvent` has none today; the deletion flows delete their rows by id.

### 1.12 Audit actions to register

Each goes in `audit/registry-actions.ts`, then `npm run audit:catalogue`. The registry is the one list in code (1,029 actions at 349f9444): the audit page reads it through `auditMeta` (`listAuditActions`), and a test fails if code writes an action that isn't registered. `VALID_AUDIT_ACTIONS` was removed on 7 Nov 2026. This table is the plan's one list of new actions; 02-security §11.1 and the stage files point here.

| Action                                                                                                                                                                                                            | Category, severity |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `JOB_PUBLISH_REQUESTED`, `JOB_PUBLISH_RETURNED`, `JOB_PUBLISH_REQUEST_WITHDRAWN`                                                                                                                                  | USER, INFO         |
| `JOB_PUBLISH_APPROVED`                                                                                                                                                                                            | USER, NOTICE       |
| `TEAM_JOB_ACCESS_CHANGED`                                                                                                                                                                                         | SECURITY, NOTICE   |
| `TEAM_DEPARTMENT_CREATED`, `TEAM_DEPARTMENT_UPDATED`, `TEAM_DEPARTMENT_DELETED`                                                                                                                                   | USER, INFO         |
| `COMPANY_AI_POLICY_UPDATED` (the company's AI controls, §1.2)                                                                                                                                                     | SECURITY, NOTICE   |
| `CONSENT_GIVE`, `CONSENT_REVOKE` (existing), with `details.type` one of the `ai-*` types or `age-18-plus`                                                                                                         | as today           |
| `APPLICATION_TOP_CHOICE_SET`                                                                                                                                                                                      | USER, INFO         |
| `INTERVIEW_KIT_SAVED`                                                                                                                                                                                             | USER, INFO         |
| `AI_PREFERENCES_UPDATED` (`PUT /me/ai`: languages, voice replies, allowances)                                                                                                                                     | USER, INFO         |
| `AI_SETTINGS_UPDATED` (switches, kill switches, models, prices, budgets, vendors)                                                                                                                                 | ADMIN, WARNING     |
| `AI_PROMPT_RELEASED`, `AI_PROMPT_ROLLED_BACK`                                                                                                                                                                     | ADMIN, NOTICE      |
| `AI_CREDITS_ADJUSTED` (`POST /super-admin/entitlements/users/:userId/ai-credits/adjust`)                                                                                                                          | FINANCE, NOTICE    |
| `AI_CONVERSATION_UPDATED` (a conversation's credit or metered allowance, `PATCH /assist/conversations/:id`), `AI_CONVERSATION_DELETED`, `AI_MEMORY_FACT_ADDED`, `AI_MEMORY_FACT_EDITED`, `AI_MEMORY_FACT_REMOVED` | USER, INFO         |
| `AI_CONFIRMATION_APPROVED`, `AI_CONFIRMATION_CANCELLED`                                                                                                                                                           | USER, INFO         |
| `AI_ACTION_UNDONE` (the quiet move back, §2.4; its status entry carries `details.undoOf`)                                                                                                                         | USER, INFO         |
| `QUERY_MEMORY_SAVED`, `QUERY_MEMORY_DELETED`, `HABIT_CARD_PINNED`, `HABIT_CARD_DISMISSED`                                                                                                                         | USER, INFO         |
| `AI_TOOL_REFUSED`                                                                                                                                                                                                 | SECURITY, NOTICE   |
| `AI_ACCOUNT_PAUSED`, `AI_ACCOUNT_UNPAUSED`                                                                                                                                                                        | SECURITY, WARNING  |
| `AI_INCIDENT_OPENED`, `AI_INCIDENT_CLOSED`                                                                                                                                                                        | SECURITY, WARNING  |
| `AI_ADMIN_ACTION` (retention floored at 96 months)                                                                                                                                                                | ADMIN, WARNING     |
| `AI_APPROVAL_REQUESTED`, `AI_APPROVAL_APPROVED`, `AI_APPROVAL_REJECTED` (retention floored at 96 months)                                                                                                          | ADMIN, WARNING     |
| `AI_TRACE_VIEWED` (rules in `audit/reads.ts` for `/super-admin/ai/traces`, `/conversations`, `/safety/flagged` and `/admin-actions`)                                                                              | READ, NOTICE       |
| `ADMIN_DATA_VIEWED` (existing), also written by `logStaffRead` for staff searches by meaning, diagnoses, metric questions and X-ray summaries (§2.10)                                                             | as today           |
| `CONNECTED_AGENT_GRANTED`, `CONNECTED_AGENT_REVOKED` (a person's own revoke, or a company owner's)                                                                                                                | SECURITY, NOTICE   |
| `CONNECTED_AGENT_SCOPE_CHANGED` (auto-approved scopes changed)                                                                                                                                                    | SECURITY, NOTICE   |
| `CONNECTED_AGENT_CLIENT_BLOCKED`, `CONNECTED_AGENT_CLIENT_UNBLOCKED`                                                                                                                                              | SECURITY, WARNING  |
| `LEXICON_TERM_PROPOSED` (`POST /super-admin/ai/lexicon/terms`), `LEXICON_TERM_APPROVED`, `LEXICON_TERM_REJECTED`                                                                                                  | ADMIN, INFO        |
| `SKILL_CHECK_BANK_CREATED`, `SKILL_CHECK_BANK_UPDATED` (the staff POST and PATCH), `SKILL_CHECK_BANK_APPROVED`, `SKILL_CHECK_BANK_ARCHIVED`                                                                       | ADMIN, INFO        |
| `TRANSLATION_APPROVED` (one entry per string, approved alone or in a batch of up to 200, in the Translations screen, §1.14)                                                                                       | ADMIN, NOTICE      |
| `TRANSLATION_UPDATED` (`PUT /translations/:id`), `TRANSLATIONS_DRAFTED` (`POST /translations/draft`: an area's missing keys in one language)                                                                      | ADMIN, INFO        |
| `GLOSSARY_TERM_UPDATED`                                                                                                                                                                                           | ADMIN, INFO        |
| `AI_NOTICE_TEXT_CREATED` (`POST /notices`: a new notice version, not yet approved)                                                                                                                                | ADMIN, INFO        |
| `AI_NOTICE_TEXT_APPROVED` (a notice's text in one language; the version consents record)                                                                                                                          | ADMIN, NOTICE      |
| `INTEGRITY_FLAG_CONFIRMED`, `INTEGRITY_FLAG_DISMISSED` (§1.15)                                                                                                                                                    | ADMIN, NOTICE      |
| `VERIFICATION_PRECHECK_RUN` (each pre-check of a company's papers, §1.15)                                                                                                                                         | ADMIN, INFO        |
| `ASSISTED_HIRING_SUGGESTED` (each suggested list for an Assisted Hiring role, stage-7 Phase 7.2)                                                                                                                  | ADMIN, INFO        |

Existing actions reused: `JOB_ALERT_CREATE` and `JOB_ALERT_UPDATE` ("jobs like this" alerts and "fewer like this"), `SAVED_SEARCH_*` (vendor saved searches), `JOB_SAVE_TOGGLE` (explicit save and unsave), `APPLICATION_STATUS_UPDATE` (one entry per application in a bulk move), `GRANT_ENTITLEMENT`. `AI_ASSISTED_ACTION` is a `TeamActivity` action for the company's own history (§1.2), not an audit action.

**Exempt routes.** This is the one list of new writes listed in `audit/route-exemptions.ts` instead of audited, each with its reason; 02-security §11.1 points here. A route is exempt only when it changes no record, or when its record is kept elsewhere and the reason says where:

- **Reads made with a POST:** `POST /search` (staff kinds log through `logStaffRead`); `POST /safety/check` (nothing stored); `POST /employer/ai/metrics/query` (aggregates only; nothing personal); `POST /public/agent-tools/match-preview` (nothing stored); the new preview routes (02-security §5.3), `POST /employer/team/members/:id/job-access/preview` among them; and the staff reads that are POSTs (`/super-admin/ai/diagnose`, `/metrics/query`, `/evals`, `/meaning-check`, `/xray/:kind/:id/summary`), which log through `logStaffRead`.
- **AI work whose record is kept elsewhere** (`AiInteraction`, `AiCreditUsage` with the credit ledger, and `AiRecordAccess`; nothing is saved until the person saves it through an audited route): `POST /assist/turn` (audited through the API calls it makes), `POST /assist/turns/:turnId/cancel`, `POST /assist/drafts`, `POST /assist/practice`, `POST /assist/summaries`, both compare routes, `POST /assist/speech/:messageId`, `POST /assist/feedback` (an `AiFeedback` row), `POST /assist/confirm/:id/renew` and `POST /assist/undo/:id/renew` (the card's own rows), `POST /assist/plans/:id/cancel` (the `AiPlan` row), `POST /candidates/me/career-paths/plan`, `POST /tickets/:id/draft-reply` (a draft changes nothing until the agent sends it), and `POST https://api.hireadda.in/mcp` (each tool call reaches its route through act-as, and that route audits it).
- **Voice:** `POST /voice/ticket` (a ticket changes no record), `POST /internal/understand` and `POST /internal/voice-summary` (cluster-only, recorded as `AiInteraction`).
- **A person's own private state:** `POST /behavior/events` (consented telemetry, counted in totals), `PUT /me/searches` with kind CURRENT (written on every search), `POST /workspace/queue/:itemKey/:action`, the habit-card `use` and `unpin` actions, the daily-plan routes, `POST /candidates/me/interview-prep/answers`, `PUT /workspace/layout` and `POST /workspace/layout/undo` (a person's own dashboard and plan state), the skill-check `start` and `answers` POSTs (private results), and `POST /assist/link-state` (short-lived, owner-only).
- **Cluster-only upkeep:** `POST /internal/passages` (first-party pages), `POST /internal/oauth/client` (a cached copy of a client's public metadata), `POST /internal/oauth/token` and `/internal/oauth/revoke` (each token is an `OAuthToken` row with its token-use log; the grant itself is audited when it is made and when it is revoked).

Everything else new is audited, including the routes that change a record a person or a company would want to trace: `POST /assist/confirm/:id` (`AI_CONFIRMATION_APPROVED`), `POST /assist/cancel/:id` (`AI_CONFIRMATION_CANCELLED`), `PATCH /assist/conversations/:id` (`AI_CONVERSATION_UPDATED`), the translation, glossary and notice routes (§2.10) and the OAuth grant (`CONNECTED_AGENT_GRANTED`, `CONNECTED_AGENT_REVOKED`). A test fails on any new write route with neither.

**Act-as facts in every entry.** The audit entry of every act-as call gets `details.assist = { via, conversationId, interactionId, toolCallId, confirmationId, traceId, clientId?, approverId? }`, `source = 'assist:<act>'`, the token's `ip` claim as its address (never `127.0.0.1`), and the user agent and location captured when the turn started (the `ua` and `cc` claims). They are set in one place, `audit/context.ts` `currentAuditFacts()`, which reads `req.assist`, and `services/audit-seal.ts` `sealAuditEntry` merges `details.assist` into every entry written inside an act-as request. That matters because 110 routes in 17 files use `audit(…, { failuresOnly: true })` and their services write the success entry (`SUSPEND_USER`, `VENDOR_EMPLOYER_CONNECT`); `middleware/audit.ts` uses the same helper. Tests on those two failuresOnly routes check the address, the source and `details.assist`.

### 1.13 Retention, legal hold, erasure and export

From 13 May 2027, DPDP Rules r.8(3) and r.6(1)(e) require keeping logs of processing for at least one year, even after a person deletes their account. The "kept" periods below are how long the product uses the data. What the law requires beyond that sits in a sealed, encrypted hold the product can't read, for the minimum period only, then is erased. A written legal opinion decides exactly what goes in it (AI-D25); until then, the column shows the recommended default. Audio is never recorded (counsel confirms).

This table is the single list of AI data's periods; 02-security §9.1 points here. Until AI-D25 is answered, the hold keeps processing logs (ids, times, purposes, hashes) and transcripts, never audio, never a memory fact's text and never raw behaviour content (ids and codes only), so a consent withdrawal leaves nothing of those in it.

| Table                                                           | Kept (in use)                                                                                                                                                                | Removed by                                                                                                                                   | Legal hold (from 13 May 2027, per AI-D25)                                                                                                                                                                                  | On account deletion                                                                                                                                 | In the account export                                                               |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| SearchVector                                                    | while its record exists; a job's whole-job `job` row until 30 days after the job closes (its chunk rows leave with the index document); tickets at most 1 year after closing | the sync worker's delete path, the deletion request, `deleteUser`, `meaning-sweep` (orphans and `job` rows of jobs closed more than 30 days) | none (derived)                                                                                                                                                                                                             | candidate rows deleted at the request                                                                                                               | no                                                                                  |
| AiCreditUsage                                                   | while the account exists, as ResourceLedger                                                                                                                                  | —                                                                                                                                            | none beyond the billing records kept today                                                                                                                                                                                 | deleted                                                                                                                                             | yes                                                                                 |
| AiFreeCreditClaim                                               | while the account exists                                                                                                                                                     | ai-retention-sweep (rows with no account, 13 months after the claim)                                                                         | none                                                                                                                                                                                                                       | `userId` cleared; the keyed hash, kind and period kept for 13 months if counsel agrees (AI-D38), so the number can't claim again; otherwise deleted | no                                                                                  |
| AiInteraction, AiToolCall                                       | 1 year                                                                                                                                                                       | ai-retention-sweep                                                                                                                           | 1 year from processing (a processing log)                                                                                                                                                                                  | userId cleared; sealed copy                                                                                                                         | counts only                                                                         |
| AiRecordAccess                                                  | 1 year                                                                                                                                                                       | ai-retention-sweep                                                                                                                           | 1 year from processing                                                                                                                                                                                                     | the reader's id cleared                                                                                                                             | yes: for a candidate, which companies' assistants read the profile (`aiRecipients`) |
| AiConfirmation                                                  | 1 year; preview cleared 30 days after the decision, or at once when a candidate it names withdraws `ai-employer-summaries` or asks for deletion                              | ai-retention-sweep, ai-maintenance                                                                                                           | 1 year from processing (metadata)                                                                                                                                                                                          | deleted; sealed copy                                                                                                                                | yes (actions taken)                                                                 |
| AiFeedback                                                      | 1 year                                                                                                                                                                       | ai-retention-sweep                                                                                                                           | none                                                                                                                                                                                                                       | userId cleared                                                                                                                                      | yes                                                                                 |
| AiConversation, AiMessage, AiPlan                               | 90 days (person), 30 (guest), 365 (staff), or until deleted; company-bound rows 30 days after the seat ends                                                                  | ai-retention-sweep by expiresAt and hiddenAt                                                                                                 | per AI-D25 (recommended: a person's conversations 1 year from the message, as a transcript; guest conversations only their processing log; staff copilot conversations nothing beyond their in-use year; 02-security §9.1) | deleted; sealed copy if held                                                                                                                        | yes                                                                                 |
| AiDeepLink                                                      | 24 hours                                                                                                                                                                     | ai-retention-sweep                                                                                                                           | none                                                                                                                                                                                                                       | deleted                                                                                                                                             | no                                                                                  |
| AiMemoryFact                                                    | until deleted or the consent is withdrawn                                                                                                                                    | the person; consent withdrawal                                                                                                               | none, ever                                                                                                                                                                                                                 | deleted                                                                                                                                             | yes                                                                                 |
| AiPromptVersion, AiEvalRun                                      | 2 years                                                                                                                                                                      | ai-retention-sweep                                                                                                                           | —                                                                                                                                                                                                                          | —                                                                                                                                                   | no                                                                                  |
| AiSpendDaily                                                    | 3 years                                                                                                                                                                      | ai-retention-sweep                                                                                                                           | —                                                                                                                                                                                                                          | — (no personal data)                                                                                                                                | no                                                                                  |
| AiAdminAction, AiApprovalRequest                                | 8 years, as admin audit (floored at 96 months)                                                                                                                               | the archiver only                                                                                                                            | — (already longer)                                                                                                                                                                                                         | pseudonymised by the archiver                                                                                                                       | no                                                                                  |
| ConnectedAgent, OAuth tables                                    | grants until revoked; tokens 7 days after expiry; codes 1 day                                                                                                                | oauth-sweep                                                                                                                                  | grant and token-use logs 1 year                                                                                                                                                                                            | deleted; sealed copy                                                                                                                                | yes (grants and last use)                                                           |
| UserConsent                                                     | while the account exists                                                                                                                                                     | —                                                                                                                                            | the processing it covers, plus the period counsel advises; the `ai-personalisation` rows are behaviour's processing log                                                                                                    | a sealed copy (kind `user_consent`), then deleted                                                                                                   | yes (as today)                                                                      |
| Registration data (the `User` row's registration fields)        | while the account exists                                                                                                                                                     | `deleteUser` (and so the AI-D38 purge)                                                                                                       | 180 days after the account closes (IT Rules r.3(1)(h)) or 1 year (r.8(3)), whichever is longer                                                                                                                             | a sealed copy (kind `registration`), then deleted; `pseudonymiseAccount` strips the audit copies                                                    | as today                                                                            |
| UserAiSettings, WorkspaceLayout                                 | while the account exists                                                                                                                                                     | —                                                                                                                                            | none                                                                                                                                                                                                                       | deleted                                                                                                                                             | yes (settings)                                                                      |
| CompanyAiPolicy                                                 | while the company exists                                                                                                                                                     | —                                                                                                                                            | none                                                                                                                                                                                                                       | the updater's id cleared                                                                                                                            | no (the company's own)                                                              |
| BehaviorEvent                                                   | 90 days; company-bound rows filtered out at once when the seat ends and deleted 30 days after the seat's `revokedAt`                                                         | behavior-partitions; the seat-end job                                                                                                        | none: behaviour's processing log is the person's `ai-personalisation` `UserConsent` rows (kind `user_consent`)                                                                                                             | deleted by userId                                                                                                                                   | no                                                                                  |
| BehaviorDaily, HabitCard                                        | 13 months; company-bound rows 30 days after the seat's `revokedAt` (BehaviorDaily has no `hiddenAt`, so the company rule filters it at once)                                 | ai-retention-sweep, habit-miner, the seat-end job                                                                                            | none (derived)                                                                                                                                                                                                             | deleted                                                                                                                                             | yes                                                                                 |
| QueryMemory                                                     | RECENT and HABIT 13 months after `lastUsedAt`; CURRENT and SAVED while the account exists; company-bound rows 30 days after the seat ends                                    | ai-retention-sweep, the seat-end job                                                                                                         | none                                                                                                                                                                                                                       | deleted                                                                                                                                             | yes (`rememberedSearches`; company rows only while the person works there)          |
| ActionQueueItem                                                 | 90 days after the last change (`updatedAt`); company-bound rows 30 days after the seat's `revokedAt` (it has no `hiddenAt`)                                                  | ai-retention-sweep, the seat-end job                                                                                                         | none                                                                                                                                                                                                                       | deleted                                                                                                                                             | no                                                                                  |
| WeeklyPlan, Streak, DailyPlanTask                               | 13 months for plans and tasks; the streak while the account exists                                                                                                           | ai-retention-sweep                                                                                                                           | none                                                                                                                                                                                                                       | deleted                                                                                                                                             | yes (`plans`)                                                                       |
| SkillCheckAttempt                                               | while the account exists                                                                                                                                                     | —                                                                                                                                            | none                                                                                                                                                                                                                       | deleted                                                                                                                                             | yes                                                                                 |
| SearchHistory (voice, Guide and agent rows; company-bound rows) | as typed searches: 90 days, at most 50 per person and type, contacts masked; company-bound rows 30 days after the seat's `revokedAt` (it has no `hiddenAt`)                  | search-history-sweep, ai-maintenance, the seat-end job                                                                                       | voice search words 1 year from the search, with the processing logs, until AI-D25's written opinion says otherwise                                                                                                         | deleted; sealed copy if held                                                                                                                        | yes (as today)                                                                      |
| SearchEvent.rankFeatures                                        | 90 days, then cleared (the row stays as today)                                                                                                                               | ai-retention-sweep                                                                                                                           | none                                                                                                                                                                                                                       | as the `SearchEvent` row today                                                                                                                      | no                                                                                  |
| ScreeningAnswer.answerEn                                        | with its answer                                                                                                                                                              | the application's deletion                                                                                                                   | none                                                                                                                                                                                                                       | as the application                                                                                                                                  | yes, with the application                                                           |
| InterviewKit, JobPublishRequest                                 | with their job                                                                                                                                                               | job deletion                                                                                                                                 | —                                                                                                                                                                                                                          | creator or requester cleared                                                                                                                        | no                                                                                  |
| CareerPathEdge, TranslationEntry, GlossaryTerm                  | rebuilt or kept as content                                                                                                                                                   | —                                                                                                                                            | —                                                                                                                                                                                                                          | — (no personal data)                                                                                                                                | no                                                                                  |
| NoticeText                                                      | while any consent row names its hash                                                                                                                                         | never deleted while referenced                                                                                                               | — (it is the consent evidence)                                                                                                                                                                                             | —                                                                                                                                                   | the notices the person accepted (as today)                                          |
| IntegrityFlag                                                   | 2 years after its decision                                                                                                                                                   | ai-retention-sweep                                                                                                                           | none                                                                                                                                                                                                                       | flags about the person deleted                                                                                                                      | yes (confirmed flags only)                                                          |

The account export (`collectUserData` in `services/data-export.service.ts`, behind `GET /auth/me/data-export`) carries what the last column marks, under the keys 02-security §9.2 names: among them `aiMemoryFacts`, `habitCards`, `behaviorSummaries` (`BehaviorDaily`), `rememberedSearches` (`QueryMemory`; company rows only while the person works there), `plans` (the weekly plan, its tasks and the streak), `skillChecks`, `workspaceLayout` and `aiRecipients`. Stage 4 adds its keys to `collectUserData`, with an export test.

The hold, drafted for when AI-D25 is answered:

```prisma
/// A sealed copy of a record the law requires us to keep after the product stops using
/// it (DPDP Rules r.8(3), r.6(1)(e); AI-D25). Sealed with a public key: an AES-256-GCM
/// data key wrapped with RSA-OAEP-SHA256 under LEGAL_HOLD_PUBLIC_KEY. The private key is
/// kept offline by the owner, so the product can write a hold but never read it. Opened
/// only for a lawful request, outside the product. Erased by legal-hold-erase at heldUntil.
/// There is no kind for memory facts or behaviour events: they are never held (behaviour's
/// processing log is the user_consent copy of the ai-personalisation rows).
model LegalHold {
  id         String   @id @default(uuid())
  /// ai_interaction | ai_tool_call | ai_record_access | ai_confirmation | ai_conversation |
  /// oauth_grant | voice_search | registration (the User's registration fields) |
  /// user_consent (the account's UserConsent rows); the last two are written by deleteUser
  /// before the delete
  kind       String   @db.VarChar(24)
  /// HMAC-SHA256 of the account id under LEGAL_HOLD_SUBJECT_KEY, a key of its own that is
  /// never rotated without re-keying these rows (never ingest/privacy's monthly salt), so a
  /// lawful request in any later month can find a person's holds
  subjectKey String   @db.VarChar(64)
  /// The wrapped data key and the encrypted record
  sealed     Bytes
  /// The rule it is held under: dpdp_r8_3 | dpdp_r6_1_e
  basis      String   @db.VarChar(16)
  heldUntil  DateTime
  createdAt  DateTime @default(now())

  @@index([heldUntil])
  @@index([subjectKey])
}
```

- **Withdrawing the personalisation consent** deletes the person's `BehaviorEvent`, `BehaviorDaily`, `HabitCard`, RECENT and HABIT `QueryMemory`, the CURRENT rows that needed the consent (§1.9), and `AiMemoryFact` rows in one job (queue `ai-maintenance`), and their `beh:f:<userId>:*` keys in the cache Redis. A test checks that afterwards `LegalHold` holds no memory-fact text or behaviour content for them.
- **A candidate's AI copies held by others.** When a candidate withdraws `ai-employer-summaries`, turns anonymity on, asks for deletion or is deleted, the `ai-maintenance` job reads their `AiRecordAccess` rows, replaces the summary or comparison text about them in other people's `AiMessage` rows (found by `interactionId`) with "Removed at the candidate's request", clears the `AiConfirmation` previews that name them, and deletes their `sum:*` cache entries (§5.5). An anonymous profile's identity fields never get an English copy in the first place.
- **When a seat ends,** the seat-end job takes its company's rows out of use at once: conversations, memory facts, query memory and habit cards get `hiddenAt`; `SearchHistory`, `ActionQueueItem`, `BehaviorEvent` and `BehaviorDaily` rows with that `companyId`, which have no `hiddenAt`, are filtered out by the company rule. All of them are deleted 30 days after the seat's `revokedAt`. The `beh:f:<userId>:<companyId>` and `ws:<userId>:<companyId>` keys and the CV search's "Recent searches" list (`search:history:<userId>:<companyId>`) are deleted at once; their metadata (interaction rows) stays for audit. A staff conversation is hidden when its `staffGrants` are no longer all held.
- **A deletion request** (`requestAccountDeletion`) stops discovery at once (Stage 0 Phase 0.0: `LIVE_CANDIDATE`, `INDEXED_CANDIDATE`, the sync trigger, the compiler's purposes), deletes the person's `SearchVector` rows, and queues an `ai-maintenance` job that deletes their `AiMemoryFact` and `HabitCard` rows and replaces their summaries held by others (above). Until the 30-day purge of AI-D38 ships, staff work a "Deletion requests" queue in Needs Attention. The purge runs the existing `deleteUser` path, after the migration that keeps billing records (M26, Stage 0 Phase 0.0 item 6, R1): today `deleteUser` calls `prisma.user.delete`, and `Invoice`, `Order`, `Payment` and `GstInvoiceRequest` cascade on `userId`, so M26 makes `userId` nullable with `onDelete: SetNull` on those four (their child rows follow their parents), relying on the buyer details each record already copies. The path follows the "On account deletion" column above and keeps only what the law requires (GST invoices, audit entries, the sealed hold). Before the delete it writes the sealed `registration` and `user_consent` copies, so `LegalHold` (M22) ships no later than the purge. Tests: invoices, orders and payments survive `deleteUser` with `userId` empty; after a purge the hold has the consent rows and registration fields and the product has neither.
- The console counts events dropped for missing consent only as totals, without ids.

### 1.14 Languages (Stage 8, and the data Stage 0 Phase 0.7 needs first)

Today `User` has only `uiPreferences`, and `updateUiPreferencesSchema` takes only the sidebar, so neither the notification service nor the AI knows a person's language, and the employer's per-job "Read in" choice has no field. M23 adds the language data in release R2, because Phase 0.7's settings and notices and Phase 8.2a's strings need it before any feature reads it.

```prisma
model User {
  // … existing fields …
  /// The interface and notification language (Stage 8 Phase 8.1): en or a language
  /// Stage 8 has shipped; null means English. The notification service reads it to pick a
  /// template variant (Phase 8.5). Written by PUT /me/ai (language.interface)
  locale String? @db.VarChar(8)
}

/// A person's AI settings (Stage 0 Phase 0.7; Stage 8 Phase 8.1), written only by
/// PUT /me/ai. No row means the defaults. Consents are not here: they stay in UserConsent.
model UserAiSettings {
  userId           String   @id
  /// The language of written answers; null: the interface language
  answerLocale     String?  @db.VarChar(8)
  /// The speech language; null: detect it (auto)
  voiceLocale      String?  @db.VarChar(8)
  /// off | device | premium
  voiceReplies     String   @default("off") @db.VarChar(8)
  /// Voice-first mode (Stage 6 Phase 6.8)
  voiceFirst       Boolean  @default(false)
  /// The proactive help chip (Stage 5 Phase 5.8): opt-in, off until the person turns it on
  proactiveHelp    Boolean  @default(false)
  /// Simple words in answers (Stage 8 Phase 8.10)
  simpleWords      Boolean  @default(false)
  /// New CV-database results a new conversation may spend without a card
  meteredAllowance Int      @default(20) @db.SmallInt
  /// AI credits a new conversation's Quick and Draft work may use without a card (§1.3)
  creditAllowance  Int      @default(10) @db.SmallInt
  updatedAt        DateTime @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model JobPost {
  // … existing fields …
  /// Machine translation of this job for readers in other languages (Stage 8 Phase 8.7);
  /// the employer turns it off per job with a toggle on the job form. Off answers 403
  /// TRANSLATION_OFF on GET /translate/job/:id
  machineTranslation Boolean @default(true)
}

/// One fixed string of the interface in one language (Stage 8 Phases 8.1 and 8.2a):
/// drafted by machine, checked by a native reviewer in the Translations screen, then
/// exported to frontend/src/messages. The AI surfaces' strings (the Guide's panel, cards,
/// status lines, lock reasons, the mic's messages) come first (Phase 8.2a): no
/// guide.<persona> or voice.search.<surface> beta opens in a language until its strings are
/// APPROVED.
model TranslationEntry {
  id         String            @id @default(uuid())
  /// The message id: guide.card.confirm, voice.mic.denied…
  key        String            @db.VarChar(160)
  /// The catalogue area, the same name as its switch i18n.<area> (Phases 8.2a and 8.2):
  /// voice | assist | capabilities | field-help | shells | public | candidate_onboarding …
  /// staff, or notifications | help
  area       String            @db.VarChar(24)
  locale     String            @db.VarChar(8)
  text       String
  /// SHA-256 of the English source it was made from; a changed source makes it STALE
  sourceHash String            @db.VarChar(64)
  status     TranslationStatus @default(MACHINE)
  /// machine | reviewer
  origin     String            @default("machine") @db.VarChar(8)
  reviewerId String?
  reviewedAt DateTime?
  createdAt  DateTime          @default(now())
  updatedAt  DateTime          @updatedAt

  reviewer User? @relation("TranslationReviewer", fields: [reviewerId], references: [id], onDelete: SetNull)

  @@unique([key, locale])
  @@index([area, locale, status])
}

/// A term that must always be rendered the same way (Stage 8): plan names, "Guide", "AI
/// credits", job words. Machine drafts are checked against it before review.
model GlossaryTerm {
  id         String   @id @default(uuid())
  /// The English term
  term       String   @db.VarChar(80)
  locale     String   @db.VarChar(8)
  /// The required rendering; "keep" leaves the English term (brand and plan names)
  rendering  String   @db.VarChar(120)
  note       String?  @db.VarChar(300)
  editedById String?
  updatedAt  DateTime @updatedAt

  editedBy User? @relation("GlossaryTermEditor", fields: [editedById], references: [id], onDelete: SetNull)

  @@unique([term, locale])
}

/// The exact text of one AI notice in one language and version (Stage 0 Phase 0.7; DPDP
/// Rule 3). ai.notices names the live version per purpose and language, and a consent
/// row records its textHash. An approved text never changes: an edit is the next version.
model NoticeText {
  id           String    @id @default(uuid())
  /// ai-guide | ai-voice | ai-personalisation | ai-employer-summaries | ai-guest-help | voice-guest
  purpose      String    @db.VarChar(32)
  locale       String    @db.VarChar(8)
  version      Int
  text         String
  textHash     String    @db.VarChar(64)
  approvedById String?
  approvedAt   DateTime?
  createdAt    DateTime  @default(now())

  approvedBy User? @relation("NoticeTextApprover", fields: [approvedById], references: [id], onDelete: SetNull)

  @@unique([purpose, locale, version])
  @@index([textHash])
}
```

- **Routes** (`ai.translations.review`, §2.10): the Translations screen drafts an area's missing keys (`TRANSLATIONS_DRAFTED`), lists, edits (`TRANSLATION_UPDATED`) and approves strings, one at a time or in a batch of up to 200, each audited `TRANSLATION_APPROVED`; the glossary (`GLOSSARY_TERM_UPDATED`); and notice texts (`AI_NOTICE_TEXT_CREATED`, `AI_NOTICE_TEXT_APPROVED`). A machine draft that breaks the glossary or drops a placeholder can't be approved.
- **Export:** `npm run i18n:export` downloads each area's APPROVED strings from `GET /super-admin/ai/translations/export?area=&locale=` (a staff token with `ai.translations.review`) and writes one file per language and area, `frontend/src/messages/<locale>/<area>.json`, committed with the code; CI fails when a released area misses a key in a released language, or an approved string's placeholders differ. The i18n library is chosen by the spike in stage-8 Phase 8.2a, before any area is converted. A missing string falls back to English, never to a machine draft or a key name.
- **Language detection:** the AI uses a detector of its own (`intelligence/language/detect.ts`); the shared `detectLanguage` is never changed in place, because WhatsApp routing uses it.
- **Where each setting lives:** the interface language is `User.locale`; answers, voice and the allowances are `UserAiSettings`; consents stay in `UserConsent`. `GET /me/ai` reads all three (§2.7).
- **Notices:** each purpose's text exists in English and the 22 Eighth Schedule languages before 13 May 2027 (the six help languages first; the rest machine-drafted and checked by a native reviewer), each language its own version; that is the dated Stage 8 row of §4.

### 1.15 Staff: integrity flags and verification pre-checks (Stage 7 Phase 7.7)

Today the schema has only `JobReport`, `CompanyReviewReport` and `CommunityReport` (reports people file), and `VerificationDocument.forensics` reads only a file's metadata (`utils/document-forensics.ts`).

```prisma
/// A flag for staff (Stage 7 Phase 7.7): a scam or low-quality job, a duplicate company or
/// job, an application or profile integrity signal, or review and post abuse. Raised by
/// rules and, where the switch allows, by nearness in meaning to labelled examples; never
/// a rejection, block or merge by itself. Staff confirm or dismiss it, then act through
/// the existing moderation and account actions. Employers see a labelled flag only when
/// staff CONFIRMED a profile or application integrity flag about a candidate who applied
/// to them, never its signals (DPDP s.8(3) accuracy).
model IntegrityFlag {
  id          String              @id @default(uuid())
  /// scam_job | low_quality_job | duplicate_company | duplicate_job | profile_copy | shared_device | repeated_answers | apply_burst | review_abuse | post_abuse
  kind        String              @db.VarChar(24)
  /// job | company | candidate | application | review | post
  subjectKind String              @db.VarChar(12)
  subjectId   String
  /// [{ rule, detail, score? }]: codes and numbers, never pasted text or contacts
  signals     Json
  status      IntegrityFlagStatus @default(OPEN)
  checkedById String?
  checkedAt   DateTime?
  /// The staff member's note, shown only to staff
  note        String?             @db.VarChar(500)
  createdAt   DateTime            @default(now())

  checkedBy User? @relation("IntegrityFlagChecker", fields: [checkedById], references: [id], onDelete: SetNull)

  @@index([status, kind, createdAt])
  @@index([subjectKind, subjectId])
}

model VerificationDocument {
  // … existing fields …
  /// The pre-check (Stage 7 Phase 7.7; switch staff.verificationPrecheck, with the owner's
  /// OK): { docType, holderName, numberLast4, compared: { pan, legalName, cin } each
  /// matches | differs | unreadable, model, promptVersion }. Read by Bedrock India within
  /// the staff budget, only if the Phase 0.4 bake-off shows it reads Indian ID papers
  /// reliably, and never by Document AI's us location. It shows a result; it never
  /// approves, rejects or asks for changes
  precheck   Json?
  precheckAt DateTime?
}
```

- The flags' staff routes and the employer's projection are in §2.10. The pre-check runs when a verification request opens (a job on `ai-long`) and again on demand from the review screen; each run is audited `VERIFICATION_PRECHECK_RUN`, and each view is logged as today's verification reads are. Test fixtures include forged and mismatched papers.

## 2. API contracts

### 2.1 Shared types

```ts
type LocaleCode = 'en' | 'hi' | 'bn' | 'mr' | 'ta' | 'te' | 'kn' | 'gu' | 'ml' | 'pa' | 'or' | 'ur';
type Origin = 'user' | 'voice' | 'assistant' | 'memory' | 'policy' | 'system';
type SwitchState = 'off' | 'shadow' | 'staff' | 'beta' | 'on';
// FilterNode and FieldId: 01-architecture §3.3, unchanged. How the gateway compiles them:
// - a `text` node is never a filter: it feeds the word query (BM25 over the kind's
//   fields.searchable) and, unless meaning is off, the question's vector;
// - a `semantic` node (words the understanding kept as meaning; at most one, at the root)
//   feeds only the meaning query, and its weight (0 to 1, default 1) scales the meaning
//   list's share in the merge;
// - policy nodes and every field node compile into the pre-filter of both lists.

// What the fast lane, voice and the Guide send: a flat list, never a tree, because
// structured outputs can't take recursive schemas. Zod checks each against the surface's
// field registry; the server turns them into nodes (filters/patch.ts).
interface FilterPatch {
  op: 'add' | 'replace' | 'remove';
  // The understanding call's own schema (one per surface) makes this an enum of the
  // surface's field ids. The Guide's set_filters tool keeps a fixed schema (field: string)
  // so the conversation's tool set stays byte-identical for the prompt cache; the page's
  // allowed ids and labels go in the dynamic part, and Zod checks them against the field
  // registry for the page's capabilityId.
  field: FieldId;
  operator: 'eq' | 'in' | 'not_in' | 'range' | 'near' | 'exists';
  values: string[]; // a range is [min, max]; near is [placeId, radiusKm]
  confidence: number; // 0 to 1
  origin: Origin; // never 'policy'; a protected field needs 'user'
}

interface Chip {
  id: string; // the node's signature
  field: string; // a FieldId from the field registry
  label: string; // in the person's language
  valueLabel: string;
  origin: Origin; // policy chips are never sent to a browser
  removable: boolean;
  suggested?: { confidence: number }; // shown, not applied, until tapped
  refined?: boolean; // set by the fast lane's refinement (a refine answer, or voice's patch)
  locked?: { code: LockCode; reason: string; upgrade?: { feature: string; planCodes: string[] } };
}
type LockCode =
  | 'PLAN_FEATURE'
  | 'TEAM_PERMISSION'
  | 'STAFF_PERMISSION'
  | 'CAREER_STAGE'
  | 'ACCOUNT_STATE'
  | 'COMPANY_AI_POLICY' // the company switched this AI feature off (§1.2)
  | 'SIGN_IN';

// Every search box with a voice decision is in stage-6 Phase 6.6's table; these are the
// surfaces that run a search. The home hero and the dashboard header are "navigating
// voice targets": their patches become the search page's URL state, then that page opens.
type SearchSurface =
  | 'public.jobs'
  | 'public.landing'
  | 'public.companies'
  | 'candidate.jobs'
  | 'candidate.recommendations'
  | 'employer.cv_search'
  | 'employer.applicants'
  | 'employer.recommended' // metered
  | 'employer.similar' // metered
  | 'employer.job_matches'
  | 'vendor.directory'
  | 'vendor.job_board'
  | 'vendor.marketplace'
  | 'vendor.leads'
  | 'help'
  | 'community'
  | 'agent'
  | `staff.${string}`;

// What agent mode can return (stage-2 Phase 2.3): today's agent search kinds, with
// 'community' for today's 'post' and popular pages answered as 'landing'.
type AgentKind =
  | 'job'
  | 'company'
  | 'vendor'
  | 'landing'
  | 'directory'
  | 'reviews'
  | 'plan'
  | 'community'
  | 'help'
  | 'page';

interface CreditUsage {
  used: number;
  left: number | 'unlimited';
  shadow: boolean;
  resetsAt?: string;
  // the conversation's allowances (§1.3), as the stream's usage event carries them (§3.1)
  conversation?: {
    creditUsed: number;
    creditAllowance: number;
    meteredUsed: number;
    meteredAllowance: number;
  };
}
```

**Request surfaces and switch names.** `context.surface` takes the ids above. The search switches (`meaningSearch.<surface>`, `understanding.<surface>` and `searchGateway.<surface>`) use stage-1 Phase 1.4 item 8's names:

| `context.surface`               | Switch name        |
| ------------------------------- | ------------------ |
| `public.jobs`, `public.landing` | `public_jobs`      |
| `public.companies`              | `companies`        |
| `candidate.jobs`                | `candidate_jobs`   |
| `employer.cv_search`            | `cv_search`        |
| `employer.applicants`           | `applicants`       |
| `vendor.directory`              | `vendor_directory` |
| `vendor.job_board`              | `job_board`        |
| `vendor.marketplace`            | `marketplace`      |
| `agent`                         | `agent_search`     |
| `staff.<kind>`                  | `staff_<kind>`     |

The other surfaces have no search switch of their own in Stage 1. `voice.search.<surface>` takes the request's surface id as it is (`voice.search.candidate.jobs`, `voice.search.employer.cv_search`), one switch per search box in stage-6 Phase 6.6's table.

A patch on a protected field (01-architecture §3.3 and 02-security §7: candidate gender, pronouns, age and date of birth, reservation category, disability type and percentage, `isPhysicallyChallenged`, career-break type and reason and whether there was one (`hasCareerBreak`), veteran and marital status, religion, health, nationality, hometown, photo, video résumé; a job's gender preference other than ANY and its age range) from any origin but `user` is dropped and logged (`AI_TOOL_REFUSED`, reason `protected_field`). It never becomes a chip; the person sees "This filter can only be set by hand". "No career gap wale" said to voice or the Guide is therefore never applied; career-gap phrases in every wave-1 language are in the protected-phrase tests. Whether the CV search's work-permit filter (`workPermit`: citizenship or visa status) joins the list is asked of counsel under AI-D34; until it is answered, the field registry (Stage 0 Phase 0.1) marks it `aiSettable: false`, so the AI never sets it and a patch on it is refused and logged the same way (`protected_field`).

### 2.2 Every new endpoint

Paths are backend paths under `/api/v1`, unless they start with `https://`. "Body" is the most the route's schema needs (10 KB is the global parser; the parsers that take more are listed below the table). Stages and phases are the stage files'. Every employer route here that takes a job or application id also runs `requireJobAccess` (§1.2), even where the row doesn't repeat it.

| Method and path                                                                                                                                                  | Middleware chain                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Body                                                              | Stage                  |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------- |
| **Search**                                                                                                                                                       |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `GET /search?kind=&q=&page=&size=&sort=&cursor=&refine=` and the filters in the field registry's `toUrl` form (screens)                                          | its own router, mounted before `searchRoutes` (whose `router.use(searchLimiter)` would share one budget with autocomplete); `searchUiLimiter` (60 a minute per account or address; skips `isServerRender(req)`, as `apiLimiter` does); `optionalAuth`; `validate`; the kind's checks (§2.3); ETag and the answer cache (§5.5). `cursor` is a signed gateway cursor (§2.3). `refine=<id>` (from `meta.refining`) waits at most for what is left of the 2.5-second budget and answers the refined result, or 204 when nothing changed; it counts in the same limiter and never starts a second model call.                                                                                                                                                                                                                                     | —                                                                 | 1.7                    |
| `POST /search` (and `QUERY`)                                                                                                                                     | the same router; `optionalAuth`; for the agent shape `agentSearchLimiter` (120 a minute per address), for every other caller (the Guide, voice, long filter trees and staff kinds, all in the UI shape) `searchUiLimiter` without the render skip; `validate`; joins `CONTENT_PATH_PATTERNS`; never cached for a signed-in subject. A connected employer agent's `kinds: ['candidate']` (act-as, `candidates:search`) also runs the CV search's checks (`candidates.search`, `planGate`), and `SEARCH_RESULT` is metered after packing, only for the results in the answer (§2.3); staff kinds (each staff list's search box and the palette's "Search everything") log each answer through `logStaffRead` with the ids it returned, because `auditStaffReads` logs only staff GETs whose path names personal data, and `/search` names none | 16 KB                                                             | 1.7                    |
| `GET /public/ai-config`                                                                                                                                          | no sign-in (the guest view for everyone), `publicLimiter`; cached 60 seconds; answers `{ switches: Record<string, boolean> }`, on or off only, for the switches guests can meet: `searchGateway.<surface>` and `understanding.<surface>` of public surfaces, `guide.guest`, `voice.guestHelp`, the public `voice.search.<surface>` and `safety.check`; no targeting data                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | —                                                                 | 1.7 (stage-1 §5.2)     |
| `GET /search/suggest/places`, `GET /search/suggest/locations` (existing)                                                                                         | as today; each suggestion gains an optional `native` field (the term as typed, beside the canonical English name: "पुणे · Pune")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —                                                                 | 1.6                    |
| `GET /search/suggest/concepts`                                                                                                                                   | `searchLimiter`, `optionalAuth`, `validate`; the existing `GET /search/suggest` stays as it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                 | 3.6                    |
| `GET /capabilities/search?q=&lang=`                                                                                                                              | `protect`, `requireAiSwitch('palette.meaning')`, `searchLimiter`, `validate`; answers capability ids the manifest allows the person, compared with the `capability` vectors (§1.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —                                                                 | 4.9 (vectors from 5.2) |
| `GET https://hireadda.in/feed.json`, `/feed.atom`, `/feed.xml` with search parameters (agents' `watch_search`)                                                   | website routes that call `/public/jobs` as the agent search does: `x-bff-secret` and the forwarded `x-real-ip`, never `x-bff-caller: server` (which lifts the guest cap and skips the limiters); surface `alerts`, sorted by `publishedAt`, 30 jobs; parameters in the `toUrl` grammar, a protected field refused (400); `feedWatchLimiter` (queue Redis: 1 fetch per address and parameter hash per 10 minutes); cached 10 minutes by parameter hash in the cache Redis; `X-Robots-Tag: noindex`; an `AgentEvent` per fetch; `new_since` a signed opaque cursor (`publishedAt` and id); a test for each rule                                                                                                                                                                                                                                | —                                                                 | 2.4                    |
| **The Guide and guest help**                                                                                                                                     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `POST /assist/turn`                                                                                                                                              | its own JSON parser (32 KB), `optionalAuth`, `requireAiSwitch` (`guide`, or `guide.guest` for guests), `assistLimiter` (6 interactions a minute; `screen_result` and `continue` don't count), `guestHelpGate` for guests, `staffCopilotGate` for staff, `validate`; joins `CONTENT_PATH_PATTERNS`; a repeated `turnId` attaches to that turn. `Accept: text/event-stream` streams (§3.1, Phase 5.1); `Accept: application/json` answers whole, which the guest help assistant uses until Phase 5.1                                                                                                                                                                                                                                                                                                                                           | 32 KB                                                             | 2.7, 5.1               |
| `GET /assist/turns/:turnId/stream` (resume)                                                                                                                      | `optionalAuth`, `assistLimiter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                 | 5.1                    |
| `POST /assist/turns/:turnId/cancel` (Stop)                                                                                                                       | `optionalAuth`, `assistLimiter`; the turn's own subject and session only, 404 otherwise; cancels the model call, settles credits at what was used (0 before the model's first token) and marks the interaction CANCELLED. A closed connection never cancels a turn (§3.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                 | 5.1                    |
| `POST /assist/confirm/:id`                                                                                                                                       | `protect`, `assistLimiter`, `validate`, `idempotent({ scope: 'assist-confirm', required: true })`, `audit('AI_CONFIRMATION_APPROVED', 'AiConfirmation')`; staff: `staffCopilotGate` and `requirePermission('ai.copilot.actions')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 10 KB                                                             | 5.6                    |
| `POST /assist/confirm/:id/renew`                                                                                                                                 | `protect`, `assistLimiter`; previews again and makes a new card (the old one SUPERSEDED)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | —                                                                 | 5.6                    |
| `POST /assist/cancel/:id`, `POST /assist/undo/:id`                                                                                                               | `protect`, `validate`; a cancel is audited `AI_CONFIRMATION_CANCELLED` and an undo `AI_ACTION_UNDONE`. `undo` takes a confirmation id or, for a benign write that ran without a card, its tool call id; it runs the stored inverse through the guard's undo rule (§2.12)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 10 KB                                                             | 5.6                    |
| `POST /assist/undo/:id/renew`                                                                                                                                    | `protect`; extends `undoUntil` by 10 minutes, at most 10 times                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                 | 5.6                    |
| `GET /assist/plans/:id`, `POST /assist/plans/:id/cancel`                                                                                                         | `protect`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                 | 5.6                    |
| `GET /assist/confirmations?status=PENDING`                                                                                                                       | `protect` (a connected agent's waiting writes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                 | 2.5                    |
| `GET /assist/confirmations/:id` (the agent tool `get_action_status`)                                                                                             | `protect`; the person's own confirmation only, 404 otherwise; answers its status and, once run, the route's outcome (no preview text)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | —                                                                 | 2.5                    |
| `GET /assist/manifest`                                                                                                                                           | `protect`, `requireAiSwitch('guide')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | —                                                                 | 5.2                    |
| `POST /assist/link-state`, `GET /assist/link-state/:id`                                                                                                          | `protect`, `requireAiSwitch('deepLinks.<area>')`, `assistLimiter`, `validate`; the GET answers 404 to anyone but the owner working in the same company (§1.6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 10 KB                                                             | 5.2                    |
| `GET /assist/conversations`, `GET`, `PATCH` (the credit and metered allowances) and `DELETE /assist/conversations/:id`, `DELETE /assist/conversations`           | `protect`; the PATCH adds `audit('AI_CONVERSATION_UPDATED', 'AiConversation')` and deletes `audit('AI_CONVERSATION_DELETED', 'AiConversation')`; a staff conversation whose `staffGrants` aren't all held any more answers 404                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 10 KB                                                             | 5 (tables in 0.5)      |
| `GET /assist/memory`, `PATCH /assist/memory/:id`, `DELETE /assist/memory/:id`, `DELETE /assist/memory`                                                           | `protect`; writes audited                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 10 KB                                                             | 5.9                    |
| `POST /assist/feedback`                                                                                                                                          | `optionalAuth`, `assistLimiter`, `validate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 10 KB                                                             | 2.7, 5.10              |
| `GET /assist/context/:kind/:id` (`get_record_context`)                                                                                                           | `protect`, `requireJobAccess` for the kinds job and application, then one policy decision per section (the compiler); a section the subject may not see is listed as locked, with a reason about the subject. Phase 0.8's scan can't see a job id behind `:kind/:id`, so a named test checks that an ASSIGNED seat gets 404 for another job                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | —                                                                 | 5.5                    |
| `GET /assist/diagnose/:kind?id=` (`diagnose`)                                                                                                                    | `protect`, `requireAiSwitch('guide')`, `assistLimiter`, `validate`, `requireJobAccess({ from: 'query' })` for job and application kinds; the deterministic diagnosers with the audience `self` (only the person's own records)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                 | 5.8                    |
| `POST /assist/drafts`                                                                                                                                            | `protect`, `requireAiSwitch('writers')`, `assistLimiter`, the kind's role, team permission and plan feature (§2.11; the kinds free employer credits buy need no plan), `validate`; credits through the meter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 32 KB                                                             | 5 (the writers)        |
| `POST /assist/practice`                                                                                                                                          | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('writers')`, `assistLimiter`, `validate`; `careerStage()` first; spoken answers and negotiation practice need `feature.ai_interview_practice`; free typed rounds are counted (403 `PRACTICE_MONTHLY_LIMIT`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 32 KB                                                             | 5 (the writers)        |
| `POST /assist/summaries`                                                                                                                                         | `protect`, `restrictTo(EMPLOYER)`, `requireAiSwitch('writers')`, then the kind's team permission, job access and `planGate` (§2.11), `assistLimiter`, `validate`; so summaries follow `writers` through staff, beta (counted, not charged) and on, and roll back with it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 10 KB                                                             | 5.7b                   |
| `POST /assist/speech/:messageId`                                                                                                                                 | `protect`, `requireAiSwitch('voice.replies')`, `assistLimiter`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                 | 6.8                    |
| `POST /safety/check`                                                                                                                                             | its own 16 KB parser, `optionalAuth`, `requireAiSwitch('safety.check')`, the community guard's `safety` act (Turnstile after 3 checks; then 10 checks a day per guest address, keyed by `ipNetKeyOf()`, and 20 a day per signed-in person, counted by the guard in the queue Redis; the one mechanism for these caps), `validate`; joins `CONTENT_PATH_PATTERNS`; nothing is stored and no link is opened                                                                                                                                                                                                                                                                                                                                                                                                                                    | 16 KB                                                             | 2.10                   |
| `POST /public/agent-tools/match-preview`                                                                                                                         | called only by the website's `/mcp` server, which sends `x-bff-secret` and the forwarded `x-real-ip` as the agent search does, never the render mark; `requireAiSwitch('agentTools.match_preview')`; `mcpToolLimiter` keyed by the forwarded address (10 a minute); `validate` (`{ skills, years, placeIds, pay, workMode, jobType }`, no free text); answers cached 10 minutes by the criteria's hash (`mcp:mp:<hash>`); nothing stored                                                                                                                                                                                                                                                                                                                                                                                                     | 10 KB                                                             | 2.4                    |
| `GET /public/agent-tools/similar-jobs/:jobId`, `GET /public/agent-tools/similar-companies/:companyId`                                                            | the same chain, with `agentTools.similar_jobs` or `agentTools.similar_companies` and 30 a minute; at most 10 results under the public job rules or listed profiles                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —                                                                 | 2.4 (R5, with 3.4)     |
| `GET /public/agent-tools/how-to?task=&lang=`                                                                                                                     | the same chain, with `agentTools.how_to`; a lookup of the capability tree's public nodes only (until Phase 5.2's tree exists, help answers through `POST /search`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | —                                                                 | 2.4                    |
| **Voice**                                                                                                                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `POST /voice/ticket` (called by the website's `/api/assist/voice-ticket`)                                                                                        | `optionalAuth`, `voiceTicketLimiter`, `requireAiSwitch` (the mode's switch, §2.5), the company's policy for seats, `validate`; guests also a fresh Turnstile token; practice mode needs `feature.ai_interview_practice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 10 KB                                                             | 6.1                    |
| `wss://api.hireadda.in/voice`                                                                                                                                    | the voice gateway (§3.2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | frames                                                            | 6.1                    |
| `OPTIONS` and `POST https://api.hireadda.in/voice/once` (record, then send)                                                                                      | the voice gateway, through its own Envoy route (`api-voice`); CORS from `VOICE_ALLOWED_ORIGINS` (POST; headers `Content-Type`, `X-Voice-Ticket` and `X-Voice-Once`; max-age 600); a voice ticket in `X-Voice-Ticket`, used once, or, after a switch in the middle of an utterance, the live session's once token in `X-Voice-Once` (the upload ends that session, and its billed seconds count once); raw PCM16 as `application/octet-stream`, 413 above the cap                                                                                                                                                                                                                                                                                                                                                                             | 512 KB (15 s of PCM16); 1.5 MB of μ-law with "More time to speak" | 6.9a                   |
| `POST /internal/understand`                                                                                                                                      | mounted before `app.use('/api', apiLimiter)` (as the integrations API is) and before CSRF; `clusterOnly()`; `ddosProtection` skips it when `fromCluster(req.ip)`; `voiceInternalAuth` (an HMAC signature made with `VOICE_TICKET_SECRET`, never the BFF secret or the act-as key); `voiceInternalLimiter` keyed by `X-Voice-Session` (10 a second per session, 400 a second in all); `validate`                                                                                                                                                                                                                                                                                                                                                                                                                                              | 10 KB                                                             | 6.4                    |
| `POST /internal/voice-summary`                                                                                                                                   | the same chain                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 10 KB                                                             | 6.9a                   |
| **Behaviour, memory and the workspace**                                                                                                                          |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `POST /behavior/events`                                                                                                                                          | `protect`, `requireAiSwitch('behavior.capture')`, `behaviorLimiter` (30 batches a minute per account), `validate`; `canCapture` for each event; answers 202                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 64 KB                                                             | 4.1                    |
| `GET /workspace?surface=` (one of `WorkspaceLayout`'s surfaces: `candidate_dashboard`, `employer_dashboard`, `vendor_hub` or `staff_home`)                       | `protect`, `requireAiSwitch('workspace')` (staff accounts also need `workspace.staff`); each item and card rendered and checked for the current person (§2.6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                                                 | 4.6                    |
| `POST /workspace/habit-cards/:id/:action` (use, dismiss, pin, unpin)                                                                                             | `protect`, `requireAiSwitch('workspace')`, `requireAiSwitch('workspace.habits')`, `validate`; found by `userId` and the current `companyId`; pin and dismiss audited `HABIT_CARD_PINNED`, `HABIT_CARD_DISMISSED`; use and unpin are exempt (§1.12)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 10 KB                                                             | 4.5                    |
| `POST /workspace/queue/:itemKey/:action` (done, snooze, dismiss)                                                                                                 | `protect`, `requireAiSwitch('workspace')`, `requireAiSwitch('workspace.actionQueue')`, `validate`; found by `userId` and the current `companyId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 10 KB                                                             | 4.6                    |
| `PUT /workspace/plan/week`, `POST /workspace/plan/tasks/:id/skip`, `PUT /workspace/plan/reminder`                                                                | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('workspace.dailyPlan')`, `validate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 10 KB                                                             | 4.7                    |
| `POST /candidates/me/interview-prep/answers`                                                                                                                     | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('workspace.dailyPlan')`, `validate`; free and with no model, so `practice_questions` can be done every day; keeps no answer text, only the task's progress (`plan/progress.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 10 KB                                                             | 4.7                    |
| `GET /employers/analytics/team-times`                                                                                                                            | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('team.manage')` (never `analytics.view`, which every team preset holds), `requireAiSwitch('workspace.teamTimes')`; each member's time to first stage move from `JobApplication.firstMovedById`, and the applicants waiting on the company's jobs; a Viewer gets 403 (test)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | —                                                                 | 4.10                   |
| `PUT /workspace/layout`, `POST /workspace/layout/undo`                                                                                                           | `protect`, `requireAiSwitch('workspace.adaptiveLayout')`, `validate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 10 KB                                                             | 4.8                    |
| `GET /me/searches`, `PUT /me/searches`, `DELETE /me/searches/:id`                                                                                                | `protect`, `requireAiSwitch('workspace.queryMemory')`, `validate`; found by `userId` and the current `companyId`; SAVED audited `QUERY_MEMORY_SAVED`, deletes `QUERY_MEMORY_DELETED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 64 KB                                                             | 4.3                    |
| `PUT /auth/me/ui-preferences` (existing)                                                                                                                         | as today; the schema gains `sidebar.frequent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | as today                                                          | 4.9                    |
| **Settings and consents**                                                                                                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `GET /me/ai`, `PUT /me/ai`                                                                                                                                       | `protect`, `validate`; the PUT writes `UserAiSettings` and `User.locale`, audited `AI_PREFERENCES_UPDATED` (§2.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 10 KB                                                             | 0.7                    |
| `POST /auth/me/consents`, `DELETE /auth/me/consents/:type` (existing)                                                                                            | as today, with `audit('CONSENT_GIVE' or 'CONSENT_REVOKE', 'User')`; the schema learns the new types (§2.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 10 KB                                                             | 0.7                    |
| `POST /tickets`, `POST /tickets/guest` (existing)                                                                                                                | as today; the submission context (`submissionContextSchema`) gains `traceId?`, an AI answer's trace id, and the categories AI_ANSWER and ACCESSIBILITY are accepted (§1.1, M4). "Report a problem" on an AI surface opens the form with AI_ANSWER and the trace id, and no content unless the person adds it (02-security §17); an agent answer's `meta.reportUrl` opens `/contact?category=AI_ANSWER&trace=<traceId>`, and the page accepts only AI_ANSWER or ACCESSIBILITY and a well-formed trace id from its address; audited `TICKET_CREATE` as today                                                                                                                                                                                                                                                                                   | as today                                                          | 0.7                    |
| **Connected agents**                                                                                                                                             |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `GET /me/connected-apps`, `PATCH /me/connected-apps/:id`, `DELETE /me/connected-apps/:id`                                                                        | `protect`; revoking audited `CONNECTED_AGENT_REVOKED`, a scope change `CONNECTED_AGENT_SCOPE_CHANGED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 10 KB                                                             | 2.5                    |
| `POST https://api.hireadda.in/mcp` (Streamable HTTP)                                                                                                             | backend, mounted outside `/api/v1`, before the CSRF check; a bearer token whose audience is exactly this address (§2.8); `mcpLimiter` per grant; the public tools without a token (AI-D35) under `mcpToolLimiter` per address                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 64 KB                                                             | 2.5                    |
| `GET https://api.hireadda.in/.well-known/oauth-protected-resource/mcp`                                                                                           | backend, public                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                 | 2.5                    |
| `GET https://hireadda.in/.well-known/oauth-authorization-server`                                                                                                 | website (`lib/well-known.ts` and the `proxy.ts` matcher literals)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                 | 2.5                    |
| `GET https://hireadda.in/oauth/authorize` (consent page), `POST https://hireadda.in/oauth/token`, `POST https://hireadda.in/oauth/revoke`                        | website routes; they call the cluster-only routes below; per-address limits at the edge                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 8 KB (form)                                                       | 2.5                    |
| `POST /internal/oauth/client`, `/internal/oauth/authorize`, `/internal/oauth/token`, `/internal/oauth/revoke`                                                    | `clusterOnly()`, the website's server mark, `oauthLimiter` (by client id), `validate`, mounted before CSRF; `client` is called only from the Connect POST (§2.8); authorize also needs the person's session (`protect`), `restrictTo(CANDIDATE, EMPLOYER)` and `audit('CONNECTED_AGENT_GRANTED', 'ConnectedAgent')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 10 KB                                                             | 2.5                    |
| `POST /internal/passages`                                                                                                                                        | `clusterOnly()`, the website's server mark, `validate`; before CSRF, with its own 2 MB parser for cluster callers only (as the agent-events route has its own)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 2 MB                                                              | 2.2                    |
| **Team**                                                                                                                                                         |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `POST /jobs/:id/publish-request`                                                                                                                                 | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('jobs.manage')`, `validate`, `audit('JOB_PUBLISH_REQUESTED', 'JobPost')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 10 KB                                                             | 0.2                    |
| `GET /jobs/publish-requests` (registered before `/:id`)                                                                                                          | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('jobs.view')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | —                                                                 | 0.2                    |
| `POST /jobs/publish-requests/:requestId/approve`                                                                                                                 | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('jobs.publish')`, the `planGate` of `POST /jobs`, `validate`, `audit('JOB_PUBLISH_APPROVED', 'JobPublishRequest')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 10 KB                                                             | 0.2                    |
| `POST /jobs/publish-requests/:requestId/return`                                                                                                                  | as approve, without `planGate`; `audit('JOB_PUBLISH_RETURNED', 'JobPublishRequest')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 10 KB                                                             | 0.2                    |
| `DELETE /jobs/publish-requests/:requestId`                                                                                                                       | the requester; `audit('JOB_PUBLISH_REQUEST_WITHDRAWN', 'JobPublishRequest')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                                                 | 0.2                    |
| `GET`, `POST /employer/team/departments`, `PATCH`, `DELETE /employer/team/departments/:id`                                                                       | reads need `jobs.view`; writes need `team.manage`, `teamActionLimiter`, audited                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 10 KB                                                             | 0.2                    |
| `GET`, `PUT /employer/team/members/:id/job-access`, `POST /employer/team/members/:id/job-access/preview`                                                         | `team.manage`; the PUT adds `audit('TEAM_JOB_ACCESS_CHANGED', 'EmployerTeamMember')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 64 KB                                                             | 0.2                    |
| `GET`, `PUT /employer/team/ai-policy`                                                                                                                            | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('team.manage')`, `validate`; the PUT adds `teamActionLimiter` and `audit('COMPANY_AI_POLICY_UPDATED', 'CompanyProfile')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 10 KB                                                             | 0.2                    |
| `GET /employer/team/connected-apps`, `DELETE /employer/team/connected-apps/:grantId`                                                                             | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('team.manage')`; every seat's grants for the company; the DELETE revokes with reason `company_owner`, audited `CONNECTED_AGENT_REVOKED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | —                                                                 | 2.5                    |
| **Jobs, applications and matching**                                                                                                                              |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `PUT /jobs/:id/save`, `DELETE /jobs/:id/save`                                                                                                                    | `protect`, `restrictTo(CANDIDATE)`, `audit('JOB_SAVE_TOGGLE', 'JobPost')`; explicit save and unsave, because `POST /jobs/:id/save` is a toggle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | —                                                                 | 5.5                    |
| `PATCH /jobs/applications/:id` (existing)                                                                                                                        | as today, plus `requireJobAccess`; the status write sets `statusChangedAt` (and, on an employer's first move, `firstMovedAt` and `firstMovedById`) and its event carries `actorUserId` and `companyId`; `quiet: true` is accepted only for an undo on the assist listener (§2.4), and anywhere else is 400                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 10 KB                                                             | 0.2, 5.6               |
| `PATCH /jobs/:id/applications/status` (up to 25 applications)                                                                                                    | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('applications.manage')`, `requireJobAccess`, `validate`; one `audit('APPLICATION_STATUS_UPDATE', 'JobApplication')` entry per application                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 10 KB                                                             | 5.5                    |
| `POST /jobs/:id/apply` (existing) gains an optional `resumeDesignId`                                                                                             | as today; the version must belong to the candidate, and the application keeps that version's PDF; audited as today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | as today                                                          | 5.7a                   |
| `GET`, `PUT /jobs/:id/interview-kit`                                                                                                                             | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('jobs.view')` to read and `jobs.manage` to save, `requireJobAccess`, `validate`; the PUT adds `audit('INTERVIEW_KIT_SAVED', 'JobPost')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 32 KB                                                             | 5.7b                   |
| `POST /recommendations/employer/jobs/:jobId/compare`                                                                                                             | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('applications.view')`, `requireJobAccess`, `validate`; rows built by the breakdown service, so `employerMay` applies to each; the rows stay free and unswitched; the written part also needs `requireAiSwitch('writers')`, `feature.ai_compare` and credits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 10 KB                                                             | 5.7b                   |
| `POST /employers/candidates/compare`                                                                                                                             | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('candidates.search')`, `planGate({ require: ['feature.cv_db_access'] })`, `validate`; 2 to 5 candidates, capped by `feature.ai_compare`; rows through `employerMay`, free and unswitched; unseen candidates metered (`meterCandidateResults`); the written part also needs `requireAiSwitch('writers')` and credits                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 10 KB                                                             | 5.7b                   |
| `GET /recommendations/jobs/:jobId/explanation?lang=`                                                                                                             | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('matching.explainer')` (which also refuses an account flagged under 18), `explainLimiter`, `planGate({ require: ['feature.ai_match_explainer'] })` (Candidate Premium), `validate`; credits                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | —                                                                 | 3.7                    |
| `GET /recommendations/employer/applications/:applicationId/explanation?lang=`                                                                                    | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('applications.view')`, `requireJobAccess`, `requireAiSwitch('matching.explainer')`, `explainLimiter`, `planGate({ require: ['feature.ai_applicant_summaries'] })` (Standard and up, and the CV plans; no strong-match limit), the AI-D26 consent check, `validate`; a Quick credit through the meter, which also refuses with 403 `AI_OFF_FOR_COMPANY` when the company's `candidateSummaries` is off; cached per company (stage-3 Phase 3.7); with the consent off it answers the breakdown only and charges nothing                                                                                                                                                                                                                                                              | —                                                                 | 3.7                    |
| `PUT /jobs/applications/:applicationId/top-choice`                                                                                                               | `protect`, `restrictTo(CANDIDATE)`, the `topChoice` switch (`flagFor(subject, 'topChoice')`, 403 when off), a refusal (403) of any request carrying act-as facts (the Guide or a connected agent), `validate`, `audit('APPLICATION_TOP_CHOICE_SET', 'JobApplication')`; a test for each refusal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | —                                                                 | 3 (top choice)         |
| `POST /candidates/me/job-alerts` (existing) gains `{ seedJobId }`; `POST /candidates/me/job-alerts/:id/fewer`                                                    | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('alerts.likeThis')` for a seed, `validate`; `audit('JOB_ALERT_CREATE' or 'JOB_ALERT_UPDATE', 'JobAlert')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 10 KB                                                             | 3.5                    |
| `GET /candidates/me/job-alerts/:id/matches` (existing)                                                                                                           | as today; connected agents call it as `get_alert_matches`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | —                                                                 | 2.5                    |
| `/saved-searches` (existing) with `searchType` `VENDOR_BOARD` or `VENDOR_MARKETPLACE`                                                                            | as today, plus `requireTeamPermission('vendors.manage')` and an active Vendor Connect for those types; `requireAiSwitch('alerts.vendor')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 10 KB                                                             | 3.5                    |
| `GET /vendor/jobs?sort=fit`, `GET /vendor/me/leads?sort=fit` (existing routes)                                                                                   | as today; `sort=fit` needs `requireAiSwitch('matching.vendorFit')`; newest stays the default; each item gains `fit: { score, reasons }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | —                                                                 | 3.4                    |
| `GET /candidates/me/career-paths`                                                                                                                                | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('careerPaths')`, `validate`; `careerStage()` first; free: the personal `gaps` list is in the answer only for a subject holding `feature.candidate_skill_gaps` (§2.11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | —                                                                 | 3.11                   |
| `POST /candidates/me/career-paths/plan`                                                                                                                          | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('careerPaths.plan')`, `planGate({ require: ['feature.candidate_skill_gaps'] })` (Candidate Premium), `validate` (`{ conceptId, lang }`), `idempotent({ scope: 'career-plan', required: true })` (a retried click is charged once), a Quick credit through the meter; cached 7 days per person, role, engine version and language; exempt from audit (it changes no record, §1.12)                                                                                                                                                                                                                                                                                                                                                                                                       | 10 KB                                                             | 3.11 (R8)              |
| `POST /employer/ai/metrics/query` (a new `routes/employer-ai.routes.ts`, mounted at `/employer/ai` as `/employer/team` is; `app.ts` mounts no such router today) | `protect`, `restrictTo(EMPLOYER)`, `requireTeamPermission('analytics.view')`, `planGate({ require: ['feature.ai_company_analytics'] })`, `requireAiSwitch('metrics.ask')`, `assistLimiter`, `validate`; only catalogue metrics marked `employerSafe`, filtered by `companyAccessWhere` plus the seat's job access and departments; aggregates only, groups under 5 suppressed; the table is free, the written answer Quick                                                                                                                                                                                                                                                                                                                                                                                                                   | 10 KB                                                             | 7.10                   |
| `GET /candidates/me/skill-checks`, `POST /candidates/me/skill-checks/:bankId/start`, `POST /candidates/me/skill-checks/attempts/:id/answers`                     | `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('workspace.skillChecks')`, `validate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 10 KB                                                             | 4.7                    |
| `GET`, `POST`, `PATCH /super-admin/career-stage/skill-checks…`, `POST /super-admin/career-stage/skill-checks/:id/approve`                                        | the staff chain with `career_stage.content.view`, `.edit` and `.approve`; the POST audited `SKILL_CHECK_BANK_CREATED`, the PATCH `SKILL_CHECK_BANK_UPDATED` (or `SKILL_CHECK_BANK_ARCHIVED` when it archives), the approval `SKILL_CHECK_BANK_APPROVED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 64 KB                                                             | 4.7                    |
| `GET /translate/:kind/:id?to=`                                                                                                                                   | `optionalAuth`, `translateLimiter`, `requireAiSwitch('translate.content')`, `validate`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | —                                                                 | 8.7                    |
| **Staff**                                                                                                                                                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |                                                                   |                        |
| `/super-admin/ai/*`                                                                                                                                              | the staff chain plus a permission per route (§2.10)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 64 KB, signed-in only                                             | 0.6, 0.6b, 7           |
| `POST /super-admin/entitlements/users/:userId/ai-credits/adjust`                                                                                                 | the staff entitlement router (`protect`, `restrictTo(ADMIN, SUPER_ADMIN)`, `trackAdminActivity`), `requirePermission('billing.entitlements.grant')`, `validate`, `idempotent({ scope: 'ai-credit-adjust', required: true })`, `audit('AI_CREDITS_ADJUSTED', 'Entitlement')`; used from the admin user page's credits panel; Stage 7's copilot maps `adjust_ai_credits` to it                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 10 KB                                                             | 0.3 (R2; used from R8) |
| `GET /super-admin/assisted-hiring/:id/candidates` (existing) gains `?suggest=meaning&roleId=`                                                                    | as today (`assisted_hiring.profiles.add`), keeping `searchCandidates`' filters (discoverable, `blocksCompany`); `suggest` needs `requireAiSwitch('matching.assistedHiring')`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —                                                                 | 7.2                    |

**Bigger bodies:** `/api/v1/search` gets a 16 KB entry of its own in `LARGER_JSON_BODIES` (a question of up to 300 characters in any script plus a filter tree; 01-architecture §5 and stage-1 Phase 1.7); `/api/v1/behavior` and `/api/v1/me/searches` join the 64 KB tier, and `/api/v1/assist` and `/api/v1/super-admin/ai` join it with `sessionOnly`. `POST /assist/turn` has its own 32 KB parser, which also serves guests, and `POST /safety/check` its own 16 KB one. Only those parsers are mounted early, before the global one, as the agent-events route's is; the routers themselves stay after `doubleCsrfProtection`, which the website's routes pass with the BFF secret they forward (§3.1). Then `npm run audit:body-limits`.

**Gates:**

- `requireAiSwitch(name)` first checks the age row: a signed-in subject without a live `age-18-plus` row (`Subject.account.ageConfirmed` false) gets 403 `AGE_CONFIRMATION_REQUIRED`, which opens the confirmation (§1.5), except on what guests get without confirming, which answers such an account as a guest. It then reads the switch for the subject from `ai.switches` (§5.4) and answers 403 `AI_NOT_AVAILABLE` when it is off for them, or when the account is flagged under 18. It doesn't read the company's AI policy; the places in §1.2 do.
- `guestHelpGate`: the `guide.guest` switch; the community guard's `assist` act (a fresh single-use Turnstile token after the third question, sent in the `cf-turnstile-response` header, which the stream and ask routes forward; then 10 questions a session and 30 a day per address, keyed by `ipNetKeyOf()`); the guest pool's check (at its cap, answers come from help answers without a model); staff and signed-in callers skip it. It maps the guard's 403 `COMMUNITY_CHECK_NEEDED` to 403 `TURNSTILE_REQUIRED`, and its 429 `COMMUNITY_TOO_MANY` to 403 `GUEST_HELP_LIMIT`, never a 429, which the website retries. The help notice (`ai-guest-help`, in the guest's language) is shown before the first question and its version kept in the signed guest cookie, as the voice notice is. The guest assistant never asks for phone numbers, emails, ID numbers or résumé text. What a guest types is masked and scrubbed before any model; the question is kept only masked (at most 300 characters, no address) for 30 days, in the conversation tables (§1.6), for answering, abuse limits and the help-gaps list, and is never written to logs. It isn't shown on sign-in, sign-up, password-reset or token-link pages (`isTokenLinkPath()`).
- **The guest address key:** `ipNetKeyOf()`, new beside `ipKeyOf` in `community/visitor.ts`, gives the monthly HMAC of an IPv4 address or of an IPv6 /64. Today's `ipKeyOf` hashes the whole address, so a client rotating IPv6 addresses would get fresh counts. The guard's `assist` and `safety` acts count guests with it; the community feed's own counts keep `ipKeyOf`.
- `staffCopilotGate`: `requireMfaForAdmins`, `requireAiSwitch('guide.staff')`, `requirePermission('ai.copilot.use')` and `trackAdminActivity`; a staff member without the key gets 403 `AI_NOT_AVAILABLE`.
- **Before Phase 5.1,** the guest help assistant's website route is `app/api/assist/ask/route.ts`: its own fetch, a 10-second wait for headers, no retry, calling `POST /api/v1/assist/turn` with `Accept: application/json`; the answer is `{ answerId, text, citations: [], language, handoff? }`. Phase 5.1 serves the same handler as a stream. `assist.routes.ts`, the non-streaming turn, `assistLimiter` and `guestHelpGate` are therefore built in stage-2 Phase 2.7, not Stage 5.

**Limiters** (in `middleware/rate-limit.ts`): `searchUiLimiter`, `assistLimiter` (6 interactions a minute on the turn route; 30 requests a minute on the other `/assist` routes), `assistToolLimiter` (60 act-as tool calls a minute, §2.12), `explainLimiter` (30 explanations an hour per account, on both explanation routes), `voiceTicketLimiter`, `behaviorLimiter`, `translateLimiter`, `oauthLimiter` and `mcpLimiter` key by `accountOrIp`, which learns the act-as `sub` (§2.12). `feedWatchLimiter` keys by the address and the parameter hash, `mcpToolLimiter` by the address (`match_preview` 10 a minute, `similar_*` 30 a minute; load-shedding step 1 turns `match_preview` off), on the API host's `/mcp` and on the public agent-tool routes alike, and `voiceInternalLimiter` by `X-Voice-Session`. The guest help and safety-check caps are the community guard's counts, keyed by `ipNetKeyOf()` (above), not limiters. A spent daily allowance answers 403, never 429 (§0). The website's server mark is used only by the cluster-only routes above, never by act-as calls (§2.12) or the feeds.

### 2.3 The search gateway (Stage 1 Phase 1.7)

```ts
type SearchKind =
  | 'jobs'
  | 'companies'
  | 'candidates'
  | 'applications'
  | 'vendors'
  | 'vendor_board'
  | 'vendor_employers' // the employer marketplace, for vendor seats
  | 'places'
  | 'help'
  | 'pages'
  | 'community'
  | `staff.${string}`;

interface SearchRequest {
  kind?: SearchKind; // one kind; required unless kinds is given
  // agent shape only: 1 to 10 kinds, never with kind; /.well-known/search maps today's
  // types here. 'candidate' only for a connected employer subject whose grant holds
  // candidates:search (else 403 SEARCH_KIND_FORBIDDEN); AgentKind keeps its ten public kinds
  kinds?: Array<AgentKind | 'candidate'>;
  q?: string; // at most 300 characters, any language or script
  filters?: FilterNode; // checked against the kind's field registry
  shape?: 'ui' | 'agent'; // the only mode field; default 'ui'; /.well-known/search?shape=agent maps here (format= already means markdown or json)
  // number is 1-based; number or cursor, never both; size 1 to 50 for every subject,
  // renders included (feeds and sitemaps, which fetch up to 100 a call, stay on
  // /public/jobs), default 20
  page?: { number?: number; cursor?: string | null; size: number };
  sort?: string; // the surface's sort keys, as today
  facets?: string[]; // ui only
  budget?: { tokens?: number }; // agent only: 200 to 6,000, default 1,500
  context: {
    surface: SearchSurface;
    locale?: LocaleCode;
    input?: 'typed' | 'voice' | 'assistant' | 'memory';
    speculative?: boolean; // a voice search run before the end of speech (spec=1 on GET); never recorded as a search
    rankForJob?: string | null;
  };
  meaning?: 'auto' | 'off' | 'only'; // 'only' needs ai.evals.run (the meaning check panel)
  understand?: boolean; // default: the surface's understanding switch
  explain?: boolean; // staff only: word and meaning scores per result
}

interface SearchUiResponse {
  shape: 'ui';
  results: Array<
    SurfaceItem & {
      _match?: {
        via: 'words' | 'meaning' | 'both';
        matchedOn?: { section: string; label: string };
      };
      // every result moved by payment says so: Featured (isFeatured), the owner's word
      // for isPremium (recommended "Promoted", AI-D32), Boosted (profile boosts)
      paid?: { label: 'Featured' | 'Promoted' | 'Boosted' };
    }
  >;
  total: number; // the word total under the policy filter, within policy caps (the guest cap of 30 stays)
  totalApprox: boolean; // meaning added results inside the window: the screen says "about N", N = total + meaningAdded
  meaningAdded: number; // results inside the window only meaning found (all under the same filter)
  totalCapped: boolean;
  page: number | null; // the 1-based page shown, when the request used page.number
  totalPages: number | null;
  cursor: string | null; // bound to the subject and the filter's hash
  facets: Record<string, Array<{ value: string; label: string; count: number }>>;
  facetsApprox: boolean; // the word query returned fewer than a page: counted over the window's meaning hits under the compiled filter
  chips: Chip[];
  understood?: {
    applied: FilterPatch[];
    suggested: Chip[];
    words: string;
    language: string;
    script: string;
  };
  correction?: { original: string; showingFor: string };
  related?: string[];
  meta: {
    traceId: string;
    tookMs: number;
    signature: string;
    meaning: MeaningOutcome;
    degraded: Degraded[]; // never cached when not empty
    refining?: { id: string }; // the fast lane is still reading the sentence: ask again with &refine=<id>
    notes?: Array<'set_by_hand'>; // a protected filter was asked for by voice or words
    charged?: { unit: 'SEARCH_RESULT'; amount: number; left: number | 'unlimited' };
  };
}

interface SearchAgentResponse {
  shape: 'agent';
  as_of: string;
  query: {
    q: string;
    language: string;
    filters: Array<{ field: string; label: string; value: string }>;
  };
  results: Array<{
    id: string;
    kind: AgentKind | 'candidate'; // 'candidate' only for a connected employer agent with candidates:search
    title: string;
    url: string;
    language: string;
    passage: string | null;
    sponsored: boolean; // moved by payment (Featured, the isPremium label, Boosted)
    facts: AgentFacts; // every kind has facts; an unknown value is null, never left out
    score: { relevance: number; match?: number };
    via: 'words' | 'meaning' | 'both'; // which list found the result
    why: string[] | null;
  }>;
  truncated: boolean;
  cursor: string | null;
  meta: {
    traceId: string;
    tokens: number; // the estimate, never above budget.tokens
    estimator: string; // formats/budget.ts version, e.g. "scripts-2027-01"
    ordering: string; // one line: relevance by words and meaning, freshness, paid placement (marked), matched first
    degraded: Degraded[];
    reportUrl: string; // https://hireadda.in/contact?category=AI_ANSWER&trace=<traceId> ("Report a problem", 02-security §17)
  };
}

// used, or why words alone answered: off (the switch), timeout, error, breaker or busy
// (the question's vector: the embedder's lane), budget (the meaning budget spent), scope
// (over the applicants cap), index (the k-NN query failed: an error, its own timeout, a
// missing or wrong field, or _shards.failed > 0). SearchEvent.meaning stores the same (§1.7)
type MeaningOutcome =
  | 'used'
  | 'off'
  | 'timeout'
  | 'error'
  | 'breaker'
  | 'busy'
  | 'budget'
  | 'scope'
  | 'index';
interface Degraded {
  part: 'meaning' | 'understanding' | 'lexicon';
  reason: Exclude<MeaningOutcome, 'used' | 'off'>;
}

type AgentFacts =
  | {
      kind: 'job';
      company: string | null; // null for a confidential posting
      skills: string[] | null;
      place: { id: string; name: string } | null;
      experience: { min: number | null; max: number | null } | null;
      pay:
        | {
            shown: true;
            min: number | null;
            max: number | null;
            period: 'hour' | 'day' | 'month' | 'year';
            currency: 'INR';
          }
        | { shown: false }
        | null;
      workMode: string | null;
      type: string | null;
      walkIn: { from: string | null; to: string | null } | null;
      posted: string | null;
      source: string | null; // the external source a job was listed from; null for a direct job
      lastConfirmed: string | null; // see below
      companyVerified: boolean | null;
      applyUrl: string | null;
    }
  | {
      kind: 'company';
      industry: string | null;
      location: string | null;
      size: string | null;
      openJobs: number;
      rating: number | null;
      verified: boolean;
    }
  | {
      kind: 'vendor';
      services: string[];
      industries: string[];
      places: string[];
      verified: boolean;
      years: number | null;
      team: string | null;
      rating: number | null;
    }
  | {
      kind: 'landing' | 'directory';
      role: string | null;
      place: string | null;
      count: number | null;
    }
  | { kind: 'reviews'; company: string; rating: number | null; reviews: number } // aggregates only, never review text
  | {
      kind: 'plan';
      price: number | null; // tax-inclusive INR, from the live catalogue; null for a plan priced on request
      cycle: string | null;
      days: number | null;
      trialDays: number | null;
      audience: 'candidate' | 'employer' | 'vendor';
    }
  | {
      kind: 'community';
      company: string | null;
      place: string | null;
      role: string | null;
      walkIn: { from: string | null; to: string | null } | null;
      posted: string | null;
    }
  | { kind: 'help'; audience: 'all' | 'candidate' | 'employer' | 'vendor'; language: string }
  | { kind: 'page'; section: { heading: string; anchor: string } | null }
  | {
      kind: 'candidate';
      role: string | null;
      experience: number | null;
      skills: string[];
      place: string | null;
      label: string; // "Candidate A"; never a name, contact or protected field
    };
```

`SurfaceItem` is the item shape each surface's current endpoint returns (`GET /jobs`, `GET /public/companies`, `GET /employers/candidates/search`, the applicant lists). With meaning off, the golden tests compare the gateway with them byte for byte. Both lists are fetched ids-only (`_source: false`); then the page's documents are fetched with `_source.includes` from the compiler's `fields.source`, so a masked field never leaves OpenSearch. The meaning query runs inside the same `function_score` wrapper as the word query, so paid placement and freshness keep their effect, and the merge stays in our code (`fuse.ts`, 01-architecture §3.4). The per-surface floor applies to the raw k-NN similarity before `function_score` multiplies it, so a paid boost never lifts a weak meaning match over the floor. Agent-mode answers charge only for results packed into the answer. The website's server-render subject (`render`, a `Subject.kind`) is refused for the agent shape, the Guide and voice, so none of them inherits a render's bigger pages.

**Paging.** Every search uses one fixed merge window, `ai.meaning.window` (default 200): both lists are fetched to that depth once, merged, and every page, numbered or by cursor, reads the same merged list, so results never repeat or go missing between pages. Pages past the window continue words-only from the word depth already used. Screens send `page.number` and get `page` and `totalPages` back, so jump-to-page and the SEO pages' prev and next links keep working; agents and infinite lists use `cursor`. Golden tests replay recorded `page=N` requests.

**Totals and facets** follow one rule, written in stage-1 Phase 1.7: `total` and the facets come from the word query under the policy filter, as today. When meaning adds documents inside the window, `totalApprox` is true and `meaningAdded` counts them (all passed the same filter); the screen says "about N", where N is `total` plus `meaningAdded`, within the policy caps. `total` itself never includes `meaningAdded`, so nothing is counted twice. When the word query returns fewer than a page and meaning rescued the search (a Tamil question over English jobs), one aggregation-only query runs with the same compiled filter AND the ids of the meaning hits inside the window, and those facets come back with `facetsApprox: true`. Test: a Tamil query with no word matches returns facets equal to the counts over the served hits.

**When meaning fails.** The question's vector keeps the embedder's lane timeout (300 ms); a timeout, an error, an open embedder breaker, a full question lane or a spent meaning budget answers with the words-only results and `meta.meaning` `timeout`, `error`, `breaker`, `busy` or `budget`. The k-NN query has its own timeout, `ai.meaning.queryTimeoutMs` (150 ms), and never delays the word answer; an error, its timeout, a missing or wrongly sized field (a serving field that isn't filled or isn't in `MEANING_FIELDS`, §5.1) or `_shards.failed > 0` serves words only with reason `index`. The breaker is per index: 5 failures within 30 seconds open it for the time `ai.meaning` sets (§5.3). Each case adds a `meta.degraded` entry naming the part and the reason, so an answer marked degraded is never cached. Search never fails because of meaning.

**Agent mode** (stage-2 Phase 2.3):

- **Kinds and facts:** `kinds` takes any of the ten `AgentKind`s, each with its own facts above (stage-2 Phase 2.3's table); `post` is `community`, and today's `type` parameter maps onto them as `rankResults` does now: `jobs` → job; `companies` → company, landing, reviews and vendor; `community` → community; `pages` → landing, directory, plan and page; `help` → help. A `legacy` formatter in `formats/agent.ts` reproduces today's answer from the same results: `/.well-known/search` without `shape=agent` uses it, so today's answer stays the default and its golden tests keep passing.
- **Token budget:** `formats/budget.ts` estimates tokens per script, with a tokens-per-character factor for Latin, Devanagari, Bengali, Tamil, Telugu, Kannada, Gujarati, Gurmukhi, Odia and Malayalam, each set offline as the 95th percentile of the current Claude and OpenAI tokenizers over the first-wave evaluation sets (Stage 0 Phase 0.4's measurements), rounded up, and kept in `formats/budget.ts` as a versioned table, not a setting, because the website's build can't read SystemConfig. The packer adds a 10% margin and never exceeds `budget.tokens`; `meta.tokens` is the estimate and `meta.estimator` names the factors' version. The website's `x-markdown-tokens` uses the same factors, its copy kept equal by the contract test. Golden tests pack an all-Hindi and an all-English answer at a budget of 200; on the multilingual set, real counts never exceed the budget by more than 5%.
- **Candidates:** `kinds` also takes `'candidate'`, only for a connected employer subject (act-as) whose grant holds `candidates:search`; anyone else gets 403 `SEARCH_KIND_FORBIDDEN`. The MCP tool `search_candidates` makes exactly this call, an act-as `POST /search` with `shape: 'agent'` and `kinds: ['candidate']`, so there is one path. It is compiled through the `candidates` row of the table below, so the CV search's checks still run (`candidates.search`, `planGate`), with the compiler's purpose `agent` (no contacts, only `contactVisible: true` with a link to the screen; no protected fields; profile text only where `ai-employer-summaries` allows it). `SEARCH_RESULT` is metered after packing, only for the results in the answer, so an agent never pays for candidates the packer dropped. The screen's `GET /employers/candidates/search` stays for screens.
- **`lastConfirmed`:** for an external job, `ExternalJobLink.lastLivenessAt ?? lastSeenAt`; for a direct job, the employer's last action on it (an edit, a status change or a stage move), kept in `JobPost.lastEmployerActionAt` (§1.7, M27), until product proposal R2's "still hiring?" answer exists; otherwise null. It is never derived from a source going quiet and never used to hide, close or demote a job (the owner's rule). A golden test per job kind.
- **Ordering:** `meta.ordering` explains, in one line, how results are ordered, and each result moved by payment has `sponsored: true` (AI-D32, before 1 Jan 2027 on today's agent search too).

The compiler applies these rules per kind, each with a parity test against today's middleware chain:

| Kind                                            | Who            | Same checks as                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| jobs, companies, places, help, pages, community | everyone       | the public endpoints; `postingVisibility` is a policy node (PUBLIC or BOTH) for every subject except the company's own seats and staff                                                                                                                                                                                                                                                                                                          |
| vendors                                         | everyone       | `GET /vendors`: `LISTED` and an active vendor-listing entitlement (`getUsersWithActiveVendorListing`, Vendor Connect's `feature.vendor_listing`), so a vendor whose plan lapsed is never shown; compared in memory with the `vendor` vectors, the word side an in-memory BM25 (§1.7); a parity case covers a lapsed subscriber                                                                                                                  |
| vendor_board                                    | vendor seats   | `GET /vendor/jobs`: `vendors.manage` and `planGate(vendor_leads)`; `BOARD_JOB_WHERE` and the company in `marketplaceEmployerWhere(vendorUserId)` (the compiled `vendorScope`, kept fresh by M25); employer contacts only after a `VendorEmployerConnect`                                                                                                                                                                                        |
| vendor_employers                                | vendor seats   | `GET /vendor/employers`: `vendors.manage` and `planGate(vendor_leads)`; `marketplaceEmployerWhere(vendorUserId)` as the compiled `vendorScope`, kept fresh by M25; never the vendor's own company; employer contacts only after a `VendorEmployerConnect`                                                                                                                                                                                       |
| candidates                                      | employer seats | `GET /employers/candidates/search`: `requireTeamPermission('candidates.search')` and `planGate({ require: ['feature.cv_db_access'], minResource: SEARCH_RESULT 1 })`; for job plans, the job-matches mode the Find Candidates page uses today; k-NN filters on top-level fields only; accounts with a deletion request are out (`LIVE_CANDIDATE`); a connected employer agent's `kinds: ['candidate']` compiles here too, metered after packing |
| applications                                    | employer seats | `applications.view` plus job access: the candidates index under a Postgres-resolved id filter, mapped back to applications (§1.7); one cap of 10,000 candidate ids, above which meaning is skipped (`meta.degraded` reason `scope`), never truncated                                                                                                                                                                                            |
| `staff.<kind>`                                  | staff          | the exact staff permission stage-7 Phase 7.1's table names for the kind, compiled into the filter, with `fields.source` per permission; every answer logged through `logStaffRead`; the switch `meaningSearch.staff_<kind>`                                                                                                                                                                                                                     |

Errors: 400 `VALIDATION_ERROR`, `FILTER_FIELD_UNKNOWN`, `FILTER_OPERATOR_INVALID`, `FILTER_VALUE_INVALID`, `CURSOR_INVALID` or `PAGE_PAST_END`; 401 for kinds that need sign-in; 403 `SEARCH_KIND_FORBIDDEN` or `TEAM_PERMISSION_DENIED`; 402 `TEAM_SEAT_NOT_COVERED`, `FEATURE_NOT_INCLUDED` or `QUOTA_EXHAUSTED`; 429 from `searchUiLimiter` or `agentSearchLimiter`; 503 `SEARCH_UNAVAILABLE` with `Retry-After` when OpenSearch is down and the surface has no database fallback. A filter the person may not use is never an error: it comes back as a locked chip and isn't applied. A field's `requires` check and the compiler's meter fail closed: when the plan or entitlement can't be read, the filter is a locked chip saying the plan can't be checked right now, never applied (today's `hasAdvancedFilters` lets CV Pro filters through on an error; Stage 0 Phase 0.0 fixes that).

`GET /search/suggest/concepts?q=&kinds=role,skill,place,company&locale=&limit=10` answers `{ items: Array<{ conceptId: string; kind: string; text: string; canonical: string; language: string; script: string; placeId?: string }> }`. Suggestions taken from candidates' profiles go only to seats with `feature.cv_db_access`, `candidates.search` and an ACTIVE seat, and to staff by permission (Stage 0 Phase 0.0 item 3; today any EMPLOYER account gets them, the leak that item fixes). A test: a free employer gets no profile-based concepts. A free candidate's suggestions never include a target-role gap list (Candidate Premium's).

### 2.4 The Guide

```ts
interface AssistTurnRequest {
  conversationId?: string; // omit to start a new conversation
  turnId: string; // a uuid the browser makes; a repeat attaches to that turn (no double charge)
  input: 'text' | 'voice' | 'chip' | 'screen_result' | 'continue'; // the last two continue the interaction
  message?: string; // 1 to 2,000 characters; for text and voice
  chipId?: string; // for input 'chip'
  locale?: LocaleCode; // the panel's language switch; otherwise the person's setting
  state?: AssistState; // the whole state, on a conversation's first turn
  stateDiff?: { base: string; set?: Partial<AssistState>; unset?: Array<keyof AssistState> };
  screenResults?: Array<{
    toolCallId: string;
    ok: boolean;
    code?: string; // NOT_ON_PAGE, PAGE_NOT_READY, VALIDATION…
    fields?: Array<{ id: string; valid: boolean; error?: string }>;
  }>;
  // Guests send the single-use Turnstile token (from the fourth question of a session) in
  // the cf-turnstile-response header, which the website's routes forward (§2.2), not here.
}

interface AssistState {
  // at most 2 KB serialised; ids and codes only, never the raw address or input values.
  // Fields are listed in stage-5 Phase 5.3's cut order: over 2 KB, the browser drops from
  // the bottom up and names what it dropped in `truncated`; the server re-reads rows by id
  // when it needs them. The first group is never cut.
  capabilityId: string;
  route: string; // the capability's route pattern, never a URL with its query
  tab?: string;
  dialog?: string;
  sort?: string;
  sections?: string[];
  device: 'mobile' | 'tablet' | 'desktop';
  slowConnection?: boolean;
  // the screen tools this page registered (at most 12), sent in diffs
  tools?: Array<{ name: string; fieldsHash: string }>;
  // cut from here, the last first
  form?: {
    id: string;
    fields: Array<{ id: string; flag: 'invalid' | 'empty'; error?: string }>; // only flagged fields, at most 30
  };
  filters?: FilterNode | { signature: string; chips: number }; // the tree if it fits 600 bytes; never a protected node
  protectedSetByHand?: number; // protected filters set by hand on this screen: a count, no field or value
  // visible text only from capabilities flagged digest: true (our own help, settings,
  // account and billing pages); never a page with another person's record or
  // member-written text (candidate, applicant, CV search, lead, ticket, review, company
  // and job pages)
  digest?: Array<{ sectionId: string; text: string }>; // at most 1 KB
  selectedIds?: string[]; // at most 10; a bigger selection is an AiDeepLink id in selectionLinkId
  selectionLinkId?: string;
  visibleIds?: string[]; // at most 10
  records?: Array<{ kind: string; id: string }>; // at most 5
  events?: Array<{
    at: number;
    kind: 'toast' | 'validation' | 'request_failed' | 'slow_load' | 'dead_click';
    code: string;
    status?: number;
  }>; // the last 5
  truncated?: string[];
}
```

**What the server does with the state.** Before storing it (`lastStateEnc`, `guide:state`) or building a prompt, it drops any filter node on a `sensitive: true` field that arrives anyway and keeps only the count `protectedSetByHand` ("a protected filter is set"); `set_filters` patches never touch those nodes, and the Guide never names them. A `digest` from a capability not flagged `digest: true` is dropped. An allowed `digest` gets the PROTECTED terms stripped, runs through the injection scanner, is wrapped as a data block and counts as retrieved record text, so a benign write or a metered read after it needs a card (§2.12). A unit test builds each first page's worst case (stage-5 Phase 5.3 lists the 13 pages that get state providers first) and checks it fits 2 KB.

**Screen tools.** A page registers each tool with `useAssistTool(name, { fields?: FieldId[], handler(args): Promise<ScreenResult> })`, on mount, and removes it on unmount; the panel sends the list in `AssistState.tools`. Tool schemas stay fixed for the conversation (`set_filters` takes `field: string`); the page's allowed field ids and labels go in the prompt's dynamic part, and Zod checks every value against the field registry for `capabilityId`. `navigate` always awaits a result: the panel waits up to 3 seconds for the new page's providers and then sends `screen_result` with the full new state, or `PAGE_NOT_READY`. A tool the current page didn't register answers `{ ok: false, code: 'NOT_ON_PAGE' }`. The person's own navigation never stops a running turn: `GuideRoot` is mounted once in `app/layout.tsx` (stage-5 Phase 5.10).

The answer is `200 text/event-stream` (§3.1), or JSON for `Accept: application/json` (§2.2). Errors before the stream starts are ordinary JSON:

- 400 `VALIDATION_ERROR`.
- 401 on a surface that needs sign-in.
- 403 `AI_NOT_AVAILABLE` (the switch is off for this person, or the account is flagged under 18), `AI_OFF_FOR_COMPANY`, `AGE_CONFIRMATION_REQUIRED`, `AI_PAUSED`, `AI_DAILY_LIMIT`, `TURNSTILE_REQUIRED` or `GUEST_HELP_LIMIT`.
- 409 `TURN_IN_PROGRESS` (one turn at a time per conversation) or `STATE_BASE_MISMATCH` (the server has no state to apply the diff to: send the whole state).
- 429 with `Retry-After` above 6 interactions a minute (`screen_result` and `continue` don't count).

Someone who hasn't given the Guide's data-use consent gets general help only, not an error. The Guide never generates `?action=save` or `?action=follow` links: they write when the page loads, and the job save is a toggle.

**Credits in a turn** (§1.3): one interaction makes one reservation at the highest class the status line has shown, and counts once toward the turn limits; a credit-spending route the turn calls through act-as raises that same reservation (found through the token's `tcid`), and a chain's steps are the one exception (below). Quick and Draft work runs inside the conversation's credit allowance; Reasoning, Bulk, Chain and anything past the allowance get a confirmation card with `cost` first. Tests: an escalation to the reasoning lane shows a card; three follow-ups charge once.

**The confirmation binding.** `bindingHash` is SHA-256 over the RFC 8785 canonical JSON of:

```ts
interface ConfirmationBinding {
  toolId: string;
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string; // concrete, with its ids: /api/v1/jobs/applications/6c1…/status
  query: Record<string, string | string[]>; // keys sorted
  body: unknown;
  subjectId: string;
  sessionOrGrantId: string; // the live session, or a connected agent's grant
  companyId: string | null;
  conversationId: string | null;
  preconditions: {
    records: Array<{ kind: string; id: string; version: string }>; // each target record's updatedAt
    costShown: { unit: string; amount: number } | null;
  };
}
```

**A chain's card** (stage-5 Phase 5.6) is an `AiConfirmation` with `planId` set and `planStep` null, its `cost` `{ unit: AI_CREDIT, amount: <the chain's total> }`, and its binding `{ planId, stepsHash, subjectId, sessionOrGrantId, conversationId, costShown }` instead of the one above, where `stepsHash` covers each step's tool, operation and `argsHash`. Confirming it moves the `AiPlan` from PROPOSED to RUNNING. Each step then settles as its own interaction and adds to `AiPlan.creditsSpent`; the meter refuses a step that would take `creditsSpent` past `creditsEstimate` and shows a new card. A step that uses an earlier write's result gets its own card.

The card's summary comes from the tool's template, never from model text. Single use is atomic: the confirm route's update from PENDING to CONFIRMED must change exactly one row, and the assistant guard's update from CONFIRMED to EXECUTED must too (states PENDING → CONFIRMED → EXECUTED everywhere). A marker in the queue Redis (`assist:confirm:<id>`, set with NX) turns a double click away before the database round trip.

```ts
// POST /assist/confirm/:id
interface AssistConfirmRequest {
  bindingHash: string;
  reason?: string; // staff writes: typed by the staff member, never filled by the copilot
  reauth?: { password?: string; mfaCode?: string; emailCode?: string };
}
interface AssistConfirmResponse {
  status: 'EXECUTED' | 'AWAITING_APPROVAL';
  result?: unknown; // the route's own data
  undo?: { until: string; renewalsLeft: number };
  approvalId?: string;
  next: 'continue' | null; // a chain has more steps: send input 'continue'
  usage?: CreditUsage;
}
// POST /assist/confirm/:id/renew answers { confirmationId } (a new card with the same
// values; the old one SUPERSEDED), or 409 CONFIRMATION_CHANGED with the new card when a
// record or the cost changed
```

Errors from the confirm route:

- 404 `CONFIRMATION_NOT_FOUND`.
- 409 `CONFIRMATION_USED`, or `CONFIRMATION_CHANGED` (a target record or the cost changed since the card was shown; `details.newConfirmationId` is the new card).
- 410 `CONFIRMATION_EXPIRED`.
- 400 `REASON_REQUIRED`.
- 400, or 429 `REAUTH_LOCKED`, from `verifyReauth`. `ReauthPurpose` in `services/reauth.service.ts` (`'sessions' | 'mobile-number'` today) gains `ai-action`.
- 403 `VOICE_CONFIRM_NOT_ALLOWED` (this card needs a tap), `SELF_APPROVAL_FORBIDDEN`, `APPROVAL_SESSION_ENDED` or `AI_OFF_FOR_COMPANY`.
- The route's own errors (`TEAM_PERMISSION_DENIED`, the 402 plan errors) are passed through in `error.details.route`.

**Second approvals** (staff, Stage 7 Phase 7.5): a card over the limits (the cumulative triggers of §1.4) answers `AWAITING_APPROVAL` and makes an `AiApprovalRequest`. Another staff member who holds the needed permission and `ai.copilot.approve` approves it in the console; the card goes back to the requester as "Approved by <name>: run now", in its waiting and approved states. The requester runs it within 30 minutes in their own live session (the session the card is bound to; if it has ended, the approval is void: `APPROVAL_SESSION_ENDED`), re-authenticating there for a destructive action (`ReauthPurpose` `ai-action`, within 5 minutes). It executes as the requester; the audit actor is the requester with `details.assist.approverId`, and `AiAdminAction` stores both. "Ban" means the existing suspend routes (`PATCH /admin/users/:id/suspend`, `POST /super-admin/users/bulk/suspend`, the integrity suspend-owner action). The staff card has a reason field, a re-auth step, and waiting and approved states. Tests: an approval by the requester is refused; an approved card is refused after 30 minutes, in another session, or after the requester's permission was revoked; split refunds that add up past ₹2,000 in 24 hours need an approval.

**Undo.** Notices go out at once (a stage move tells the candidate when it happens), so a card that moves a stage says "<Name> will be told now" and an undo can't unsend it. `POST /assist/undo/:id` answers `{ status: 'UNDONE', result }`, with errors 410 `UNDO_EXPIRED` and 409 `UNDO_NOT_POSSIBLE`; it works within `undoUntil` (10 minutes), for the same subject and company. `:id` is a confirmation id, or the tool call id of a benign write that ran without a card (its inverse is kept on `AiToolCall`, §1.4). It calls the same route back to the recorded "before" value, through the guard's undo rule (§2.12). For a stage move that is the quiet move: `PATCH /jobs/applications/:id` accepts `quiet: true` only on the assist listener, only when the token's `cfm` names an UNDO of an EXECUTED confirmation by the same subject within `undoUntil`, and only back to the card's "before" status; anything else is 400. The quiet move sends no new notice, is audited with `details.undoOf` beside `AI_ACTION_UNDONE`, and removes the queued similar-jobs nudge only if that job's data names this job and the reason "rejected" (the apply path queues a job with the same id). `POST /assist/undo/:id/renew` extends `undoUntil` by 10 minutes, at most 10 times. Tests: the public route answers 400 to `quiet`; an undo after 10 minutes, by another seat, or to another status is refused; another application's nudge survives.

**Other contracts:**

- `GET /assist/manifest?surface=` answers `{ hash, signature, expiresAt, persona: 'guest' | 'candidate_fresher' | 'candidate_experienced' | 'employer' | 'vendor' | 'staff', capabilities: Array<{ id, kind: 'page' | 'tab' | 'dialog' | 'action', href? }>, locked: Array<{ id, code: LockCode, reason, upgrade? }>, tools: Array<{ id, effect }>, switches: Record<string, SwitchState>, credits: { left: number | 'unlimited', periodEnds: string | null, freeAllowance?: { limit, used, resetsAt } }, conversation: { creditAllowance, creditUsed, meteredAllowance, meteredUsed } }`. It is cached as `guide:manifest:<sessionId>:<fingerprint>` for 10 minutes (§5.5): the fingerprint covers the seat's role, grants, revokes, status, `jobScope`, `departmentIds` and `updatedAt`, the job-access version, the billing owner's entitlement hash, the company's AI policy, the staff role version, the career stage, the consent version and the switch-config version, recomputed each turn, so a revoke changes the next turn's manifest without any invalidation hook. `credits` is read live each turn, never cached; lock reasons and the paywall's output check read the current request's subject, never the cached manifest. The tool set is fixed for the conversation and specialist, sorted by name, so the provider's prompt cache holds. Test: revoking `jobs.publish` changes the next turn's manifest and its locked list.
- `GET /assist/conversations?cursor=&limit=20` answers `{ items: Array<{ id, title, surfaceGroup, lastTurnAt, turnCount }>, cursor }`. `GET /assist/conversations/:id` answers `{ id, messages: Array<{ seq, role, text, parts, createdAt }> }`. `PATCH /assist/conversations/:id` takes `{ creditAllowance? (0 to 200), meteredAllowance? (0 to 200) }`.
- `POST /assist/link-state` takes `{ capabilityId, path, state }` and answers `{ id, expiresAt }`; `GET /assist/link-state/:id` answers `{ path, state }` to its owner in the same company and 404 to anyone else. The page then re-fetches under the opener's own policy: ids and parameters only select among rows that fetch returns, and `deepLink()` refuses a capability the manifest locks. Tests: hostile links (another company's ids, policy fields, extra keys) load nothing beyond the plain page.
- `GET /assist/memory` answers `{ items: Array<{ id, kind, key, text, createdAt, lastUsedAt }> }`. `PATCH /assist/memory/:id` takes `{ text }`.
- `POST /assist/feedback` takes `{ interactionId, messageId?, helpful, reason?, comment? }` and answers `{ ok: true }`.
- **Paid results in free text:** a derived-signal registry (`intelligence/policy/derived-signals.ts`) lists every paid output (skill gaps for a target role, applicant ranking or verdicts, match explanations in words, benchmark positions and others) with the feature that sells it. The router maps intents to those features, and a deterministic output check (patterns, plus engine facts the subject may not have) removes them from a free subject's answer. Each entry has a paywall-parity test.

**Tools added in this revision** (stage-5 Appendix A holds the full tool map; effects as §1.1):

| Tool                                                   | Route                                                                                         | Effect and cost                                                                    |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `safety_check`                                         | `POST /safety/check`                                                                          | read; free (guest or free pool)                                                    |
| `compare_offer`                                        | the application's `offerDetails` and `pay-insights.service.ts` (no model)                     | read; free                                                                         |
| `practice_negotiation`                                 | `POST /assist/practice`: a free start call (the script's five lines), then the submit (§2.11) | metered-read; Practice (3) at the submit, +2 a minute spoken; Candidate Premium    |
| `interview_kit`, `interview_probes`, `company_profile` | `POST /assist/drafts` (§2.11)                                                                 | metered-read; Draft (3), Quick (1), Draft (3)                                      |
| `explain_applicant`                                    | `GET /recommendations/employer/applications/:applicationId/explanation`                       | metered-read; Quick (1)                                                            |
| `ask_company_metrics`                                  | `POST /employer/ai/metrics/query`                                                             | metered-read; the table free, the written answer Quick (1)                         |
| `get_alert_matches` (connected agents)                 | `GET /candidates/me/job-alerts/:id/matches`                                                   | read                                                                               |
| `list_remembered_searches`                             | `GET /me/searches?surface=` (the current company's only)                                      | read; free; replays filters as `memory` chips, never protected fields              |
| apply-queue sends (when product proposal C1 ships)     | `POST /jobs/:id/apply`, one card per application                                              | write; the résumé version and cover note Draft (3) each; inside AI-D40's daily cap |

### 2.5 Voice tickets and speech tokens

```ts
// POST /voice/ticket. The website's /api/assist/voice-ticket builds its headers with
// app/api/_lib/forward-headers.ts: Authorization from the access cookie, x-bff-secret,
// x-forwarded-for and x-real-ip, and cf-turnstile-response (guests: a fresh single-use
// token for every ticket, read there by the turnstile middleware); never
// x-bff-caller: server. So accountOrIp, the guest's address binding and the per-address
// and /64 limits count the visitor, not the website pod. It also adds the guest cookie.
interface VoiceTicketRequest {
  surface: SearchSurface | 'guide' | 'dashboard' | 'candidate.profile';
  mode: 'search' | 'command' | 'practice' | 'answer' | 'help' | 'speak' | 'profile';
  lang?: LocaleCode | 'auto';
  onDevice?: boolean; // the browser has on-device recognition for this language
  navigate?: { to: SearchSurface }; // the home hero and the dashboard header: patches become that page's URL state
  practice?: { roundId: string }; // spoken interview or negotiation practice
  answer?: { jobId: string; questionId: string }; // a spoken answer to a screening question
}
type VoiceTicketResponse =
  | {
      path: 'server';
      ticket: string;
      url: string;
      expiresAt: string;
      providers: Array<'sarvam' | 'deepgram'>; // in order; only providers the accepted notice names
      limits: { maxSeconds: number; secondsLeftToday: number; guestSearchesLeft?: number };
    }
  | {
      path: 'device'; // only when the request said onDevice: true
      reason: 'device_first' | 'daily_limit' | 'voice_pool_spent' | 'providers_down';
    };
```

One list of modes, each with its switch (`ai.switches`) and its other gates:

| Mode       | Switch                                                                                | Also needs                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search`   | `voice.search.<surface>` (one per surface, so a weak surface can be turned off alone) | guests: Turnstile and the voice notice; metered surfaces search once, at the end of speech                                                                                                                     |
| `command`  | `voice.commands`                                                                      | the Guide (`guide.<persona>`), the `ai-voice` consent                                                                                                                                                          |
| `practice` | `voice.practice`                                                                      | `feature.ai_interview_practice` (Candidate Premium)                                                                                                                                                            |
| `answer`   | `voice.screening`                                                                     | the job is OPEN and accepts applications, `questionId` is one of its TEXT screening questions, and the candidate hasn't applied to it yet (answers are dictated before the apply button sends the application) |
| `help`     | `voice.guestHelp`                                                                     | guests only; `guide.guest`                                                                                                                                                                                     |
| `speak`    | `voice.replies`                                                                       | a premium reply prepared by `POST /assist/speech/:messageId`                                                                                                                                                   |
| `profile`  | `voice.profile`                                                                       | candidates; surface `candidate.profile`; one session a day (`voice:profile:<userId>:<IST date>`, §5.5)                                                                                                         |

- **Ticket:** HS256, signed with `VOICE_TICKET_SECRET`, `typ: 'voice'`, audience `hireadda:voice`, 60 seconds, with a `jti`. Its binding is stored in the queue Redis (`voice:ticket:<jti>`): the subject (user and session, or guest), the browser session, the surface, the mode, the language, the fields the person may set on that surface and the locked ones (from the compiler, so the gateway builds chips without importing it), the provider order, seconds left today and any credits reserved. The gateway takes it with `GETDEL` at the socket's upgrade, so it works once.
- **Company seats:** a seat's ticket is refused with 403 `AI_OFF_FOR_COMPANY` when the company's AI policy has voice off (recruiters' audio goes to the speech vendors).
- **Guests:** each ticket needs a fresh Turnstile token and is bound to a signed first-party guest-id cookie (`ha_vgid`: random, 30 days, no personal data), the hashed address and, for IPv6, its /64. Limits: 5 voice searches a day per guest id and per address, 20 a day per /64. The voice notice is recorded in the same cookie with its version; a ticket without it answers 403 `VOICE_NOTICE_REQUIRED`. Public search pages load Turnstile on the first mic tap, together with the notice and the browser's permission prompt, and fetch a fresh token after each use.
- **Signed in:** the `ai-voice` consent is needed. Audio a day: 5 minutes on free plans, 30 minutes on paid plans, 30 minutes for staff inside the staff monthly budget. Anyone whose browser has on-device recognition that Phase 6.0 rated good enough for the language gets `path: 'device'` first (reason `device_first`), which costs nothing.
- **`path: 'device'`** means the browser's on-device recognition: desktop Chrome 139 or later, Hindi and US English only, with `processLocally: true`, and the language pack installed only by the person's choice. Where the browser has none, a spent day, a spent voice pool or both providers down answer with the errors below, and the mic offers "type instead".
- **When the mic shows:** only when `isSecureContext`, `mediaDevices.getUserMedia`, `AudioWorkletNode` and `WebSocket` all exist; in an in-app browser it shows "Open in your browser to speak". The device matrix is iOS Safari 16 to 18, Chrome on a 2 to 3 GB Android phone, Samsung Internet and Firefox on Android (stage-6 Phase 6.2).
- **A dropped session:** a ticket from the same browser session takes over its own stale live session (the old socket is closed with 4029); a live session on another device answers 409 `VOICE_SESSION_ACTIVE`.
- **Spoken practice** reserves its credits when the ticket is made (+2 credits per minute of answers, up to the round's limit) and settles from the billed seconds the gateway reports.
- `url` is `wss://api.hireadda.in/voice`, built from `NEXT_PUBLIC_SOCKET_URL`; the CSP's `connect-src` already allows it.
- **Sockets and the outbound budget:** at most 40 open sockets on the platform and 15 for guests, 3 per address, counted in the queue Redis (§5.5) so two gateway copies never double the caps. The binding limit is the outbound budget, 100 MB of audio sent to providers in any 5 minutes (a rolling sum of per-minute counters, §3.2; about 8 continuous streams at Sarvam's 341 kbit/s), until the owner raises it; at the budget, new tickets get `path: 'device'` or 503 `VOICE_UNAVAILABLE`. It and its alerts are part of Phase 6.9a and live before any beta or guest ticket.
- Errors: 403 `AI_CONSENT_REQUIRED` (signed in, no voice consent), `VOICE_NOTICE_REQUIRED`, `TURNSTILE_REQUIRED`, `VOICE_DAILY_LIMIT`, `VOICE_GUEST_LIMIT`, `FEATURE_NOT_INCLUDED` (practice without Candidate Premium) or `AI_OFF_FOR_COMPANY`; 409 `VOICE_SESSION_ACTIVE`; 503 `VOICE_UNAVAILABLE` (the voice pool or the outbound budget is spent, or both providers are down).

**Premium spoken replies.** `POST /assist/speech/:messageId` answers `{ sayId, chars, credits, expiresAt }`: 1 credit per started 100 characters of the message's spoken version (at most about 200 characters), reserved (reserve, then settle, §1.3). The backend stores the text in the queue Redis (`voice:say:<sayId>`, 120 seconds, single use, bound to the user), and the browser sends `{ type: 'speak', sayId }` on its open voice socket. The gateway speaks only text the server wrote; text sent from the browser is never passed to the voice provider. The reservation is settled from `voice:usage:<sessionId>` when the speech ends; the `ai-credit-sweep` settles it after 15 minutes; a failed synthesis returns the credits with `returnConsumedPart`. Device voices are free and need no call.

**The gateway's routes into the backend** (mounted before the API limiter, §2.2):

```ts
// POST /api/v1/internal/understand: the words of one partial or final reading
interface UnderstandRequest {
  sessionId: string; // also in X-Voice-Session, for the limiter
  text: string; // at most 300 characters; at most 1,500 for candidate.profile (a 60 to 90 s answer)
  surface: SearchSurface | 'candidate.profile';
  question?: number; // candidate.profile only: which of the eight spoken questions (1 to 8)
  lang: LocaleCode | 'mixed';
  mode: 'partial' | 'final';
}
interface UnderstandResponse {
  patches: FilterPatch[]; // flat; the rules first, the fast lane only on final words the rules left unexplained
  profile?: ProfilePatch[]; // candidate.profile only, in place of patches
  notes?: Array<'set_by_hand'>;
  words: string; // what is left for the search box
  confidence: number;
}
// A profile edit FilterPatch's operators can't carry (an experience entry, say). field is
// one of updateCandidateProfileSchema's fields minus protected and contact fields
interface ProfilePatch {
  field: ProfileVoiceField;
  value: string | number | boolean | string[] | { company: string; role: string; current: boolean };
}
// cached in the cache Redis by text, surface, lang and mode (und:…, §5.5); never for
// candidate.profile, whose answers are personal

// POST /api/v1/internal/voice-summary: once per session, when it closes; never words or audio
interface VoiceSessionSummary {
  sessionId: string;
  subject: { kind: 'guest' | 'user' | 'staff'; userId?: string; guestKey?: string };
  mode: string;
  surfaceGroup: string;
  provider: 'sarvam' | 'deepgram' | 'device';
  lang: string;
  timings: { firstPartialMs?: number; endOfSpeechMs?: number }; // the gateway's own
  // the browser's timing report (§3.2)
  timing?: {
    lastSpeechMs: number;
    decisionMs: number;
    paintedMs: number;
    path: 'hit' | 'miss' | 'metered' | 'once';
    net?: string;
  };
  closeCode: number;
  billedMs: number;
  bytesOut: number; // audio sent to providers, for the outbound budget's record
  charsSpoken?: number; // premium spoken replies
  providerRequestId?: string;
  transcriptHash?: string; // a hash of the final words, never the words
}
// writes one AiInteraction: kind VOICE_SEARCH for searches, VOICE_REPLY for premium replies
// and VOICE_TURN for the other modes; feature names the mode (voice.search, voice.profile…);
// models names the provider's model (sarvam:saaras:v4) and locale the language; audioMs,
// ttsChars (from charsSpoken), costPaise and pool; the rest in its voice field (§1.4)
```

The gateway applies the patches to the session's `start.filters` (a patch on a single-valued field becomes `replace`, so "the same but in Pune" or "not Pune, Nagpur" corrects a remembered filter), computes the signature, and builds the chips, with their labels and locked reasons, from the ticket's field scope. It never imports the rule extractor or Prisma; it calls the route.

**Speed and speculative searches** (stage-6 §4): at the end-of-speech decision, if no finished search matches the latest settled filter tree, the browser runs the search at once; the final words re-run it only if the tree changes. The gate is p95 ≤ 1.2 s from the last spoken word to painted results. Metered surfaces (the CV database search, recommended and similar candidates) search once, at the decision; a different final reading then shows "Did you mean…" instead of a second charged search. A speculative search is marked `spec=1` on the page's own query; each search controller maps it to `track: false`, so it is never counted as a search or saved to history.

**After a voice search,** candidates see "Alert me for this" and employers "Save as talent alert": the existing alert dialog opens pre-filled from the voice filter tree and saves on a tap (no protected field is ever carried over).

**Speak your profile** (Stage 6 Phase 6.5b; mode `profile`): the profile editor registers a voice target scoped to `updateCandidateProfileSchema` minus protected and contact fields. Eight owner-approved spoken questions per language (from Stage 8's catalogue) lead the person through it; the fast lane, inside the free pool, turns each answer into flat patches shown as unsaved edits, and Save stays today's `PUT /candidates/me`. It is free, inside the daily voice minutes, the voice pool and one session a day; typing always works. The ticket and the understanding route use the one surface name `candidate.profile`, each answer carries its question's number, and answers are never cached. Gates: at least 90% field accuracy on the 30 held-out spoken profiles per wave-1 language and per mixed language that stage-6 Phase 6.0 keeps aside, and zero protected or contact values.

**Staff tables** (Stage 6 Phase 6.6b): a registry generated from the DataTable column definitions says which columns voice may set; columns holding names, emails, phone numbers, IP addresses or ids are `voiceSettable: false`.

### 2.6 Behaviour and the workspace

```ts
// POST /behavior/events, answered 202 { accepted: number; dropped: number }, or 400 for a malformed batch
interface BehaviorBatch {
  events: Array<{
    // at most 20
    id: string; // uuid
    name: string;
    v: number;
    at: number; // milliseconds since 1970, from the browser's clock
    surface?: string;
    capabilityId?: string;
    recordKind?: string;
    recordId?: string;
    signature?: string; // of the event tree (filters/event-tree.ts), never of the raw filters
    props?: Record<string, string | number | boolean | null>; // checked against the catalogue
  }>;
}

// GET /workspace?surface=candidate_dashboard | employer_dashboard | vendor_hub | staff_home
// (WorkspaceLayout's surfaces)
interface WorkspaceResponse {
  // at most 3; a recruiter_pipeline card ("Resume today's pipeline") comes first, as
  // habitCards[0], and counts in the 3
  habitCards: Array<{ id: string; title: string; why: string; href: string; pinned: boolean }>;
  queue: Array<{
    itemKey: string;
    rule: string;
    title: string;
    detail: string;
    href: string;
    urgency: number;
    actions: Array<'done' | 'snooze' | 'dismiss'>;
  }>; // at most 10
  plan?: {
    day: string;
    cadence: 'daily' | 'weekly';
    week?: { targetRoles: string[]; placeIds: string[]; applicationsGoal: number } | null;
    tasks: Array<{
      id: string;
      kind: string;
      title: string;
      href: string;
      minutes: number;
      goal: number;
      progress: number;
      done: boolean;
    }>;
    streak: { current: number; longest: number; restDayLeft: boolean };
  };
  layout: {
    widgets: Array<{
      id: string;
      position: number;
      size: 'S' | 'M' | 'L';
      pinned: boolean;
      locked: boolean;
    }>;
    adaptive: boolean;
    changedAt?: string;
    canUndo: boolean;
  };
  consent: { personalisation: boolean };
}
```

- **Shown fresh, every time.** Habit cards and queue items are rendered from their stored keys at the moment they are read, and the digest renders them again at the moment it is sent, under the current person: the compiled job and application policy (job access, departments), the plan features they declare, seat status, career stage and consent. Anything that fails is dropped. The answer is cached 60 seconds per person and company in the cache Redis (`ws:<userId>:<companyId|p>`), and `ws:<userId>:*` is deleted when the person's team permissions, job access, plan or seat status change (in the `team.service.ts` paths that already notify the member) and when their consent changes. Tests: a seat whose job access is revoked at noon doesn't see, and isn't mailed, that job's items; a seat that moves from company A to B sees nothing from A.
- Without the personalisation consent, nothing is written to `BehaviorEvent`, `BehaviorDaily` or the Redis features for that person (`canCapture`, §1.9); events are dropped and counted only as totals. Daily-plan progress and the streak still work, as service data.
- The server-side `search_executed` event is sent only for signed-in people with that consent, never for server renders or guests, and carries the event tree, never the words.
- `PUT /workspace/plan/week` takes `{ targetRoles (2), placeIds, sources, applicationsGoal }`. "Apply to up to 3 strong matches posted today" appears only when strong matches (70% or more) from verified direct employers were posted in the last 24 hours (IST), else 72; it is never more than 3, and applying is never needed for the streak.
- `PUT /workspace/layout` takes `{ surface, widgets }`; `POST /workspace/layout/undo` puts back `previous`. With `adaptive` on, the layout reorders at most once a week and says so, with Undo; with the switch off, dashboards look as today, and with it on and no row the person's role default shows (a test for each).
- `GET /me/searches?surface=` answers `{ current, recent, saved, habits }` for the current company only (§1.7). `PUT /me/searches` takes `{ surface, kind: 'CURRENT' | 'SAVED', filters, words?, sort?, label? }`; on surfaces that `SearchHistory` doesn't cover, CURRENT needs the personalisation consent (403 `AI_CONSENT_REQUIRED` without it). Protected fields and policy nodes are never stored or replayed; remembered filters come back as chips with origin `memory`, which the person can remove (a test).
- **The smart digest** is two categories inside the shared cap of 2 a day per audience (§1.9): `next_steps_candidate` for candidates (weekly) and `next_steps_employer` for employer seats (daily). Test: choosing "Off" for `next_steps_candidate` in Settings persists and stops its sends. Fresher plan reminders are a third category, `plan_reminders` (CANDIDATE, default off; push and in-app), sent by the `plan-reminders` job through `canSend`, so quiet hours and the same cap of 2 (`DIGEST_DAILY_CAP`) count them (§1.9 `Streak`).
- **Holdouts** (Stage 4 Phase 4.10, shipped with the features in R6): a switch may carry `holdout: { percent, salt, from, to }` (§5.3); a person's arm is `hash(userId + salt)`, worked out at analysis time. Exposure is logged as a daily count per arm with no ids, and the measures come from domain tables (applications, `statusChangedAt`, session rows), never from `BehaviorEvent`, so people without the consent are measured too.

### 2.7 Settings and consents

```ts
// GET /me/ai, and PUT /me/ai with any subset of language, voice and guide
interface MeAi {
  // read from UserConsent; changed only through /auth/me/consents
  consents: {
    guide: boolean;
    voice: boolean;
    personalisation: boolean;
    employerSummaries?: boolean;
  };
  notices: Record<
    'ai-guide' | 'ai-voice' | 'ai-personalisation' | 'ai-employer-summaries',
    { version: string; locale: string }
  >;
  ageConfirmed: boolean; // a live age-18-plus row exists (§1.5)
  // interface is User.locale; answers and voice are UserAiSettings (§1.14)
  language: { interface: LocaleCode; answers: LocaleCode | null; voice: LocaleCode | 'auto' };
  voice: { replies: 'off' | 'device' | 'premium'; voiceFirst: boolean };
  // the defaults for new conversations
  guide: {
    proactiveHelp: boolean;
    simpleWords: boolean;
    meteredAllowance: number;
    creditAllowance: number;
  };
  counts: { memoryFacts: number; connectedApps: number; conversations: number };
  switches: Record<string, SwitchState>; // worked out for this person
}
```

- **Consents** are given with the existing `POST /auth/me/consents` and withdrawn with `DELETE /auth/me/consents/:type`. The body becomes `{ type, granted: true, locale, source }`. For an `ai-*` type the server writes the current notice version and text hash for that language from `ai.notices` and `NoticeText` (§1.14), never from the body, plus the session id. The type list is checked: the five existing types (`terms`, `privacy`, `marketing`, `cookies`, `data-processing`) plus the four `ai-*` types and `age-18-plus`. Today the schema accepts any type string and drops `version` (the controller reads it after `validate()` has removed it; no page calls the route yet), so the version must come from the server.
- `ai-employer-summaries` is asked only of candidates; its default follows counsel (AI-D26). It also covers the English lines employers read under a candidate's answers and profile (§1.10), subject to the same answer.
- Withdrawing `ai-personalisation` starts the deletion job (§1.13). Withdrawing is offered where consent was given (the Guide's menu and the mic's menu), not only in Settings.
- `PUT /me/ai` writes `UserAiSettings` and, for `language.interface`, `User.locale`; it is audited `AI_PREFERENCES_UPDATED`. The allowances take 0 to 200.
- The AI tab is `/candidate/settings?tab=ai` and `/employer/settings?tab=ai` (vendors use the employer page; there it is personal and shown to every seat); the role-less `/settings/ai` joins `lib/account-links.ts`. The company's own AI controls are on Team → AI (`team.manage`), not here: its own route, `/employer/team/ai`, with a `ROUTES.EMPLOYER.TEAM_AI` constant, a `TeamRouteGuard` rule and a sidebar entry, as Team → Activity, Roles and Usage have today.
- `GET /me/connected-apps` answers `{ items: Array<{ id, clientName, clientUri, scopes, autoApproveScopes, dailyCaps, company?, createdAt, lastUsedAt, callsThisMonth }> }`. `PATCH /me/connected-apps/:id` takes `{ autoApproveScopes?, dailyCaps? }`: auto-approved scopes only from `alerts:manage` and `jobs:write` (never applications, spending or destructive scopes), and caps only at or below their defaults (`{ stageMoves ≤ 25, cvResults ≤ 100 }`, §1.8); audited `CONNECTED_AGENT_SCOPE_CHANGED`. `DELETE /me/connected-apps/:id` revokes the grant and its tokens.

### 2.8 Connected agents (OAuth and MCP)

The protected resource is the backend's MCP server, `https://api.hireadda.in/mcp`. The issuer is the website, `https://hireadda.in`, because the person's session cookies live there. The website's own `/mcp` (`MCP_PATH` in `frontend/src/lib/agent/mcp/protocol.ts`) stays public and tokenless, and never reads an Authorization header.

- `GET https://api.hireadda.in/.well-known/oauth-protected-resource/mcp` (RFC 9728) answers `{ resource: 'https://api.hireadda.in/mcp', authorization_servers: ['https://hireadda.in'], scopes_supported: ['profile:read', 'profile:write', 'jobs:read', 'jobs:write', 'applications:read', 'applications:write', 'candidates:search', 'alerts:manage', 'vendor:read', 'vendor:write'], bearer_methods_supported: ['header'], resource_name: 'Hire Adda' }`.
- `GET https://hireadda.in/.well-known/oauth-authorization-server` (RFC 8414) answers `{ issuer: 'https://hireadda.in', authorization_endpoint, token_endpoint, revocation_endpoint, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'], scopes_supported: [the scopes above and 'offline_access'], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true }`. There is no `registration_endpoint`.
- `GET https://hireadda.in/oauth/authorize?response_type=code&client_id&redirect_uri&scope&state&code_challenge&code_challenge_method=S256&resource` shows the consent page. It signs the person in first and refuses staff accounts, and a seat of a company whose AI policy has `connectedAgents` off. An employer seat chooses the company the grant works in, and scopes the seat's permissions don't cover can't be ticked. Its Connect button calls `POST /api/v1/internal/oauth/client` to fetch and check the client's metadata document, then `POST /api/v1/internal/oauth/authorize` with `{ clientId, redirectUri, scopes, autoApproveScopes, dailyCaps?, resource, codeChallenge, state, companyId?, decision: 'allow' | 'deny' }`; the consent page shows the daily caps and lets the person set them lower (§1.8). The answer is `{ redirectTo }`, carrying `code`, `state` and `iss=https://hireadda.in` (RFC 9207), or `error=access_denied`.
- `POST https://hireadda.in/oauth/token` (form-encoded) takes either `grant_type=authorization_code&code&redirect_uri&client_id&code_verifier&resource`, or `grant_type=refresh_token&refresh_token&client_id&resource` (optionally `scope`). `resource` must equal `https://api.hireadda.in/mcp` (RFC 8707). It answers `{ access_token, token_type: 'Bearer', expires_in: 900, refresh_token, scope }` with `Cache-Control: no-store`. Errors are RFC 6749 JSON: 400 `invalid_request`, `invalid_grant`, `unsupported_grant_type`, `invalid_scope` or `invalid_target`; 401 `invalid_client`.
- `POST https://hireadda.in/oauth/revoke` (RFC 7009) always answers 200.
- **MCP:** a call to a person's tool on `https://api.hireadda.in/mcp` needs a token; agents without an account always have the website's `/mcp`. Whether the API host also answers the read-only public tools without a token, under the guest subject and today's per-address limits, is AI-D35 (recommended: yes; stage-2 Phase 2.5); if the owner declines, every call there needs a token. Without a token, a person's tool gets HTTP 401 with `WWW-Authenticate: Bearer resource_metadata="https://api.hireadda.in/.well-known/oauth-protected-resource/mcp", scope="<the scopes needed>"`. A token without the scope gets 403 with `error="insufficient_scope"` and the scopes needed. The handler checks the token's hash, audience, expiry, grant and scopes, then calls each tool through the act-as listener with a token of its own (`act: 'agent'`, `sid` = the grant; §2.12). The agent's token is never passed on to any route. Tools declare an `outputSchema`; search tools use the gateway's agent shape.
- **What a tool may return:** the compiler has a purpose `agent`. It drops PROTECTED fields and never sends contacts, only `contactVisible: true` with a link to the screen; profile text goes out only where the candidate's `ai-employer-summaries` choice allows it. The handler applies `applyMask(kind, subject, records, 'agent')` to every tool result, and the tools' output schemas leave those fields out, so a field that slips through fails the schema check. Every candidate, application or lead a tool returns gets an `AiRecordAccess` row (§1.4).
- **Tool lists:** `tools/list` answers carry a short time to live (60 seconds; the website's public server keeps `MCP_TTL_MS`, 1 hour, because its tools never change per person), and a locked tool answers with its reason (the manifest's lock code). The server is stateless and POST-only, so `notifications/tools/list_changed` isn't sent; it would need a GET event stream, which isn't planned.
- **Alerts:** besides `create_alert` (`alerts:manage`), connected agents read an alert's new jobs with `get_alert_matches`, which calls the existing `GET /candidates/me/job-alerts/:id/matches`.
- **Applications made by agents** count, with the Guide's and the apply queue's, in one daily cap per person (AI-D40: 10 an IST day by default, `ai:apply:<userId>:<IST date>`; 403 `AI_DAILY_LIMIT`). A person's own apply button never counts.
- A connected agent's write tool answers `{ status: 'waiting_for_person', confirmationId, expiresAt }`. The person confirms in Hire Adda, and the agent reads the result with the read tool `get_action_status(confirmationId)` (`GET /assist/confirmations/:id`, the person's own only, 404 otherwise; §2.2), available with any scope that can write. Only scopes in the grant's `autoApproveScopes` (a subset of `alerts:manage` and `jobs:write`) run without that card.
- **Client metadata documents** are fetched only when a signed-in person with a verified phone presses Connect (a POST with the CSRF token); before that, the consent page shows only the `client_id` host. The fetch goes through the ingest safe-host check (no private addresses), with a 3-second timeout, a 5 KB cap and no redirects. Limits: one fetch per client per hour, one per host per minute, 5 per person per day, and 30 a day in all. Results are cached by their `Cache-Control` for at most 24 hours and never refreshed in the background, so these fetches can never grow into the kind of outbound traffic behind the two Hostinger suspensions, and a site that sends visitors to `/oauth/authorize` with a fresh host each time triggers no fetch at all.

### 2.9 Team: job approval, departments, job access and the company's AI controls

```ts
// POST /jobs/:id/publish-request
interface PublishRequestBody {
  note?: string;
  liveDays?: number;
  deadlineDays?: number;
  scheduledPublishAt?: string;
}
// answers { request: { id, status, createdAt } }
// errors: 409 PUBLISH_REQUEST_OPEN or JOB_NOT_DRAFT; 400 JOB_INCOMPLETE (the publish checks' own codes in details)

// POST /jobs/publish-requests/:requestId/approve
// answers { job: { id, status: 'OPEN' | 'PENDING_REVIEW' | 'SCHEDULED' }, review?: { id } }
// errors: 404 PUBLISH_REQUEST_NOT_FOUND; 409 PUBLISH_REQUEST_DECIDED or PUBLISH_REQUEST_SUPERSEDED; 402 as POST /jobs
// POST /jobs/publish-requests/:requestId/return takes { note: string } and answers { request }

// PUT /employer/team/members/:id/job-access
interface JobAccessBody {
  jobScope: 'ALL' | 'ASSIGNED';
  jobIds: string[]; // at most 500
  departmentIds: string[];
}
// POST …/job-access/preview takes the same body and answers { stopsSeeing: { jobs: number; applicants: number }, keeps: { jobs: number } }
// errors: 400 JOB_NOT_IN_COMPANY, DEPARTMENT_NOT_IN_COMPANY or SEAT_IS_OWNER
```

- Notification `job_publish_request`: in-app and email, plus push for "approval needed". WhatsApp: none (decision recorded, as the WhatsApp rule asks).
- For ASSIGNED seats, `requireJobAccess` (§1.2) checks every route that takes a job or application id, reads and writes alike, breakdowns, compare, summaries and explanations included; the consent rules stay company-wide, because the candidate applied to the company. API keys and webhooks follow the job access of the person who made them. The leak generator (02-security §14) adds writes: an ASSIGNED seat can't move, compare, summarise or break down another job's applicant.

```ts
// GET /employer/team/ai-policy, and PUT with any subset
interface CompanyAiPolicyBody {
  guide: boolean;
  guideWrites: boolean;
  candidateSummaries: boolean;
  voice: boolean;
  writers: boolean;
  connectedAgents: boolean; // false refuses every seat's grant with 403 AI_OFF_FOR_COMPANY; grants are kept
  understanding?: boolean; // only if AI-D39 adds the seventh switch (§1.2)
  byDepartment: Record<string, Partial<Omit<CompanyAiPolicyBody, 'byDepartment' | 'byJob'>>>; // only false values kept
  byJob: Record<string, Partial<Omit<CompanyAiPolicyBody, 'byDepartment' | 'byJob'>>>; // at most 500 jobs
}
// errors: 400 DEPARTMENT_NOT_IN_COMPANY or JOB_NOT_IN_COMPANY; 403 TEAM_PERMISSION_DENIED

// GET /employer/team/connected-apps answers { items: Array<{ grantId, memberName, clientName, scopes, createdAt, lastUsedAt }> }
// DELETE /employer/team/connected-apps/:grantId revokes it (reason company_owner) and tells the member
```

- Team → AI (`/employer/team/ai`, §2.7) holds the six switches for the company (seven if AI-D39 adds `understanding`), then per department and per job, each saying what stops (for voice: "recruiters' audio is no longer sent to the speech providers"); every seat's connected apps with a Disconnect button; and a link to `/legal/ai-vendors`, the public list of AI processors built from `ai.vendors` (a new public page, so it joins both robots lists and `/legal`). Team → Activity gains an "AI-assisted actions" filter over the `AI_ASSISTED_ACTION` rows (§1.2).
- Tests: a toggle × tool matrix in the leak and paywall suites (each switched-off feature answers 403 `AI_OFF_FOR_COMPANY` from the manifest, the guard, the meter and the voice ticket, never 429; with `candidateSummaries` off the `screening-answer-en` job makes no model call and writes no `answerEn`, and the applicant views hide English lines); with `connectedAgents` off every call under a seat's grant is refused with 403 `AI_OFF_FOR_COMPANY`, no grant is deleted, and the grants work again when it is switched back on.

### 2.10 Staff: the AI console, the copilot and approvals

Everything is under `/super-admin/ai`, with the chain `protect, restrictTo(ADMIN, SUPER_ADMIN), requireMfaEnabled, trackAdminActivity`. Stage 7's routes also run `requireAiSwitch` with their phase's switch: `guide.staff` for the X-ray, its summary and diagnose; `metrics.ask` for metric questions; `moderation.flags` for flags; `staff.verificationPrecheck` for the pre-check. Approvals and the console's own tabs are gated by permissions alone, so a pending request can always be decided. Then:

| Routes                                                                                                                                                                                                                                                                                                                                                                                                        | Permission                                                                                                                                                                                                                                                                                                   | Audit                                                                                                                                                                                                    | Phase (release)                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `GET /overview`, `/providers`, `/budgets`, `/vendors`, `/switches`                                                                                                                                                                                                                                                                                                                                            | `ai.view`                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                        | 0.6 (R1)                                                                                                    |
| `GET /quality`                                                                                                                                                                                                                                                                                                                                                                                                | `ai.view`                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                        | 0.6b (R2)                                                                                                   |
| `GET /help-gaps`                                                                                                                                                                                                                                                                                                                                                                                              | `ai.view`                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                        | stage-2 2.7 (R4)                                                                                            |
| `GET /speed`                                                                                                                                                                                                                                                                                                                                                                                                  | `ai.view`                                                                                                                                                                                                                                                                                                    | —                                                                                                                                                                                                        | stage-5 5.11 (R7)                                                                                           |
| `PUT /providers/:lane`, `/budgets`, `/switches/:key`, `/kill/:key`, `/prices`, `/vendors/:id`                                                                                                                                                                                                                                                                                                                 | `ai.manage`                                                                                                                                                                                                                                                                                                  | `AI_SETTINGS_UPDATED`                                                                                                                                                                                    | 0.6 (R1)                                                                                                    |
| `GET /prompts`, `/prompts/:id`; `POST /prompts/:id/release`, `/prompts/:id/rollback`                                                                                                                                                                                                                                                                                                                          | `ai.view`; releasing needs `ai.manage`                                                                                                                                                                                                                                                                       | `AI_PROMPT_RELEASED`, `AI_PROMPT_ROLLED_BACK`                                                                                                                                                            | 0.6b (R2)                                                                                                   |
| `GET /traces?traceId=&userId=`, `/traces/:traceId`, `/conversations/:id`, `/safety/flagged`                                                                                                                                                                                                                                                                                                                   | `ai.traces.view`                                                                                                                                                                                                                                                                                             | `AI_TRACE_VIEWED` (`audit/reads.ts`)                                                                                                                                                                     | 0.6b (R2)                                                                                                   |
| `GET /safety`; `POST /safety/pauses/:userId`, `DELETE /safety/pauses/:userId`                                                                                                                                                                                                                                                                                                                                 | `ai.view`; pauses need `ai.manage`                                                                                                                                                                                                                                                                           | `AI_ACCOUNT_PAUSED`, `AI_ACCOUNT_UNPAUSED`                                                                                                                                                               | 0.6b (R2)                                                                                                   |
| `GET /incidents`; `POST /incidents`, `POST /incidents/:id/close`                                                                                                                                                                                                                                                                                                                                              | `ai.view`; opening and closing need `ai.manage`                                                                                                                                                                                                                                                              | `AI_INCIDENT_OPENED`, `AI_INCIDENT_CLOSED`                                                                                                                                                               | 0.6b (R2)                                                                                                   |
| `GET /evals`; `POST /evals`                                                                                                                                                                                                                                                                                                                                                                                   | `ai.view`; runs need `ai.evals.run`                                                                                                                                                                                                                                                                          | route exemption                                                                                                                                                                                          | 0.6b (R2)                                                                                                   |
| `POST /meaning-check` (the meaning check tab)                                                                                                                                                                                                                                                                                                                                                                 | `ai.view`; runs need `ai.evals.run`                                                                                                                                                                                                                                                                          | route exemption; `logStaffRead`                                                                                                                                                                          | 1.8 (R3)                                                                                                    |
| `GET /translations?area=&locale=&status=`, `PUT /translations/:id`, `POST /translations/:id/approve`, `POST /translations/approve` (a batch of at most 200 ids), `POST /translations/draft` (drafts an area's missing keys in a language, on the staff budget), `GET /translations/export?area=&locale=`; `GET`, `PUT /glossary…`; `GET`, `POST /notices` (a new notice version), `POST /notices/:id/approve` | `ai.translations.review`; approving a notice text needs `ai.manage`                                                                                                                                                                                                                                          | `TRANSLATION_UPDATED`, `TRANSLATION_APPROVED` (each id, alone or in a batch), `TRANSLATIONS_DRAFTED`, `GLOSSARY_TERM_UPDATED`, `AI_NOTICE_TEXT_CREATED`, `AI_NOTICE_TEXT_APPROVED`; the export is a read | 8.3 (data in R2 with M23; the screen in R5 for 8.2a's strings, or with the notices row if that comes first) |
| `GET /lexicon/terms`; `POST /lexicon/terms`, `/lexicon/terms/:id/approve`, `/lexicon/terms/:id/reject` (the Lexicon tab)                                                                                                                                                                                                                                                                                      | `ai.lexicon.review`                                                                                                                                                                                                                                                                                          | `LEXICON_TERM_PROPOSED`, `LEXICON_TERM_APPROVED`, `LEXICON_TERM_REJECTED`                                                                                                                                | 1.5 (R3)                                                                                                    |
| `GET /connected-agents`; `POST /connected-agents/clients/:clientId/block`, `/unblock`                                                                                                                                                                                                                                                                                                                         | `ai.view`; blocking needs `ai.manage`                                                                                                                                                                                                                                                                        | `CONNECTED_AGENT_CLIENT_BLOCKED`, `_UNBLOCKED`                                                                                                                                                           | 2.5 (R9, with M13)                                                                                          |
| `GET /admin-actions?adminId=&targetModule=&from=&to=` (read by Phase 7.8's AI actions tab)                                                                                                                                                                                                                                                                                                                    | `ai.traces.view`                                                                                                                                                                                                                                                                                             | `AI_TRACE_VIEWED`                                                                                                                                                                                        | 7.5 (R10)                                                                                                   |
| `GET /approvals`; `POST /approvals/:id/approve`, `/approvals/:id/reject`                                                                                                                                                                                                                                                                                                                                      | `ai.copilot.approve` plus the action's own permission; never the requester                                                                                                                                                                                                                                   | `AI_APPROVAL_APPROVED`, `AI_APPROVAL_REJECTED`                                                                                                                                                           | 7.8 (R10)                                                                                                   |
| `GET /xray/:entityKind/:id`                                                                                                                                                                                                                                                                                                                                                                                   | `ai.copilot.use`; each section needs its own key (stage-7 Phase 7.3's table), resolved by the target's role as `requireSubjectPermission` does; an ADMIN viewer gets no X-ray of a staff target                                                                                                              | `ADMIN_DATA_VIEWED` (a PERSONAL rule for `/super-admin/ai/xray/*`, always, path only)                                                                                                                    | 7.3 (R10)                                                                                                   |
| `POST /xray/:entityKind/:id/summary`                                                                                                                                                                                                                                                                                                                                                                          | as the X-ray, over the sections the member may open                                                                                                                                                                                                                                                          | `logStaffRead` per target; route exemption                                                                                                                                                               | 7.3 (R10)                                                                                                   |
| `POST /diagnose` with `{ question, ids }`                                                                                                                                                                                                                                                                                                                                                                     | `ai.copilot.use`; each check declares its own key, as stage-7 Phase 7.4's table names it (Sentry checks need the new, sensitive `ai.diagnose.errors`); a check the member can't run is listed as "you'd need <key>" and never reaches the model                                                              | `logStaffRead` per target; route exemption                                                                                                                                                               | 7.4 (R10)                                                                                                   |
| `POST /metrics/query` with `{ metric, dims, filters, period }`                                                                                                                                                                                                                                                                                                                                                | `ai.copilot.use` plus the metric's permission                                                                                                                                                                                                                                                                | `logStaffRead`; route exemption                                                                                                                                                                          | 7.10 (R10)                                                                                                  |
| `GET /flags?kind=&status=`; `POST /flags/:id/confirm`, `/flags/:id/dismiss`                                                                                                                                                                                                                                                                                                                                   | the moderation permission of the flag's area (stage-7 Phase 7.7)                                                                                                                                                                                                                                             | `INTEGRITY_FLAG_CONFIRMED`, `INTEGRITY_FLAG_DISMISSED`                                                                                                                                                   | 7.7 (R10)                                                                                                   |
| `POST /verification/:requestId/precheck` (run again)                                                                                                                                                                                                                                                                                                                                                          | `verifications.employer.approve`; reading the result needs `verifications.documents.view` (the pre-check holds what the papers say, `holderName` and `numberLast4`, §1.15); a test checks that a role with `verifications.employer.view` but without `verifications.documents.view` sees no pre-check fields | `VERIFICATION_PRECHECK_RUN`                                                                                                                                                                              | 7.7 (R10, with the owner's OK)                                                                              |
| `GET /api/v1/tickets/:id/similar`; `GET /api/v1/tickets/:id/triage-suggestion`; only if AI-D14 allows drafts, `POST /api/v1/tickets/:id/draft-reply` (the ticket router, not `/super-admin/ai`, each behind `requireAiSwitch('helpdesk.assist')`)                                                                                                                                                             | `support.tickets.view` or `support.tickets.view_all` (at most 5 resolved tickets the member may open, logged through `logStaffRead`); `support.tickets.triage` (rules and the local router only); `support.tickets.reply` (masked context, inside the staff monthly budget)                                  | the draft route is exempt (a draft changes no record until the agent sends it); a sent reply that began as a draft sets `TicketMessage.aiDrafted` (M18)                                                  | 7.6 (R10)                                                                                                   |

- **Permissions:** new staff permission nodes in `config/permissions.ts` (a new `ai` root, so no existing branch grant widens to it; the tree has 581 keys and 15 built-in roles today): `ai.view`, `ai.traces.view` (sensitive), `ai.manage` (super admin only), `ai.evals.run`, `ai.lexicon.review`, `ai.translations.review`, `ai.copilot.use`, `ai.copilot.actions` and `ai.copilot.approve`, plus `users.<kind>.activity.searches` (sensitive), the X-ray's section for a person's search history, which has no key or screen today, and `ai.diagnose.errors` (sensitive; a person's recent errors in Sentry and request logs for the diagnosers). The Reports & Analytics and Read Only Auditor roles get `ai.view`; no role gets anything else by default. The AI agents dashboard stays under `analytics.agents`.
- **Which tabs ship when:** Phase 0.6 builds the console's skeleton, switches and budgets (R1); Phase 0.6b builds Traces, Prompts, Evaluations (Quality) and Safety (R2), so the nightly evaluations, the injection and leak runbooks, prompt rollback and AI pauses have their screens from the first AI traffic; the Connected agents tab ships with stage-2 Phase 2.5; the meaning check tab with Stage 1 Phase 1.8 (R3); the Help gaps tab with stage-2 Phase 2.7 (R4); the Translations tab with Phase 8.3 (R5, or the notices row if that comes first); the Speed tab with stage-5 Phase 5.11 (R7); the admin AI log's reading route with Phase 7.5; and Phase 7.8 adds Approvals, the AI actions tab and the staff-only views. The Speed, Quality and Safety tabs are live before `guide` leaves staff.
- **The staff copilot** uses `POST /assist/turn` with the staff subject through `staffCopilotGate` (§2.2); its write tools also need `ai.copilot.actions`, checked again at execution. Staff type the reason for a write themselves; the copilot never fills it, and write tools aren't proposed in a turn whose context holds ticket, review or profile text unless the staff member's own words name the action. Its screen tools fill filters and searches only, never a staff write dialog. The staff persona renders in the one `GuideRoot` (`app/layout.tsx`) once `AdminMfaGate` has passed; the admin and super-admin layouts only toggle it (Ctrl or ⌘+J, and "Ask copilot" on the X-ray panel) and never mount a second panel, which would unmount on navigation and cut its stream. Each staff tool's route, key, effect, second-approval trigger and preview source are in stage-7 Phase 7.5's table; the Stage 0 Phase 0.8 registry test refuses any staff tool on a route under `superAdminOnly`, `admin_control.*`, `platform.*` or `billing.plans.*`, or whose key has a `settings` segment anywhere (`*.settings` or `*.settings.*`, so leaf keys such as `company_integrity.settings` are caught too).
- **Staff reads that are POSTs:** `audit/reads.ts` exports `logStaffRead(req, { action, entity, entityId, rows, pathOnly })`, because `auditStaffReads` skips everything but GET. The gateway calls it for every `staff.*` search answer, and the diagnose, metrics and X-ray summary handlers call it per target.
- **Staff search by meaning:** each staff list's search box and the palette's "Search everything" call `POST /search` in the UI shape with a `staff.<kind>` kind and the staff subject (§2.3; the palette makes one call per kind), and the gateway logs each answer through `logStaffRead`. Each kind's source, mask, exact permission, `fields.source`, read logging, vector deletion, switch and capacity are in stage-7 Phase 7.1's table; a leak matrix covers the 15 built-in roles × the kinds × words, meaning and facets. Assisted Hiring sourcing uses CV search through the staff subject with `assisted_hiring.profiles.add`.
- **Assisted Hiring suggestions** (Stage 7 Phase 7.2): `GET /super-admin/assisted-hiring/:id/candidates?suggest=meaning&roleId=` keeps `searchCandidates`' filters and adds a ranking: a `roleFeatures(role)` adapter (title, skills, experience, places, work mode, job type, pay band) feeds `rankCandidatesForJob`, and the role's `assisted_role` vector adds meaning. Off-platform library CVs are never embedded until counsel approves. A "why (not) recommended" view is built on `explainMatch()`. Switch `matching.assistedHiring`, shadow first, with an evaluation on 50 past briefs.
- **Integrity flags for employers:** the applicant and candidate views gain `checkedIntegrity: { label, checkedAt } | null`, filled only from CONFIRMED profile or application flags about that candidate (§1.15); the signals and staff notes never leave staff screens.
- **Staff voice:** 30 voice minutes a day per staff member inside the staff monthly budget, on the tables the voice registry allows (§2.5; Stage 6 Phase 6.6b).

### 2.11 Writers, summaries, practice, offers and safety, career paths, skill checks and translation

`POST /assist/drafts` takes `{ kind, jobId?, applicationId?, leadId?, brief?, sections?, locale? }` and answers `{ draftId, kind, text?, fields?, questions?, factCheck: { checked: number; removed: number }, label: 'AI-written draft', usage: CreditUsage }`. Nothing is saved or sent by itself: the person saves through the existing route or the form's own setter. Every kind is under the `writers` switch and the company's `writers` policy for seats. Called by act-as from a Guide turn, it raises that turn's one reservation instead of opening its own (§1.3).

| Kind                          | Who                                    | Gate                                                                                                                                                                                                                                                                                                                                                           | Class (03-monetization §3) | Saved through                                                                                                                                                                               |
| ----------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cover_note`                  | candidate                              | `feature.ai_cover_notes`                                                                                                                                                                                                                                                                                                                                       | Draft                      | `coverLetter` in `POST /jobs/:id/apply`                                                                                                                                                     |
| `profile_summary`, `headline` | candidate                              | none beyond credits: free candidates use their free allowance ("Write with Guide" on their own summary and headline)                                                                                                                                                                                                                                           | Draft                      | `PUT /candidates/me` (or the profile editor's setter)                                                                                                                                       |
| `experience_bullets`          | candidate                              | `feature.ai_profile_rewrite`                                                                                                                                                                                                                                                                                                                                   | Draft                      | `PUT /candidates/me` (or the profile editor's setter), through a confirmation card, because every résumé version shares the bullets                                                         |
| `resume_version`              | Candidate Premium                      | `feature.ai_profile_rewrite`; one of the builder's 5 versions                                                                                                                                                                                                                                                                                                  | Draft                      | a new `ResumeDesign` with `jobPostId` (§1.10)                                                                                                                                               |
| `job_description`             | employer seat with `jobs.manage`       | none beyond credits: the open employer list (03-monetization §3.3), so free employer credits (EMP_FREE's 40, the no-plan 20 a month) buy it and paid plans pay from theirs; `feature.ai_jd_improver` is only a plan line, never a `planGate`. Test: a no-plan employer and a CV-plan seat can each draft one, through the Guide and through "Write with Guide" | Draft                      | the job form's setter, accepted field by field; up to 5 suggested screening questions, each accepted into `ScreeningQuestion` by the employer (never marked as a deal-breaker by the Guide) |
| `interview_kit`               | employer seat with `jobs.manage`       | none beyond credits: the open employer list, so free and paid credits alike buy it (03-monetization §3.3; plan line `feature.ai_interview_kit`)                                                                                                                                                                                                                | Draft                      | `PUT /jobs/:id/interview-kit` (`InterviewKit`, §1.10); offered on the move-to-interview card and as a Guide tool                                                                            |
| `interview_probes`            | employer seat with `applications.view` | `feature.applicant_breakdown`; the candidate's `ai-employer-summaries` choice (AI-D26); job access                                                                                                                                                                                                                                                             | Quick                      | shown on the applicant's page; not saved                                                                                                                                                    |
| `company_profile`             | employer seat with `company.edit`      | none beyond credits (any employer)                                                                                                                                                                                                                                                                                                                             | Draft                      | the company profile form's setter (it registers `fill_fields` with explicit field ids), then `PUT /employers/me` by the person                                                              |
| `vendor_lead_reply`           | vendor seat with `vendors.manage`      | `feature.ai_vendor_drafts` (Vendor Connect; vendors without it get no credits)                                                                                                                                                                                                                                                                                 | Draft                      | `PATCH /vendor/me/leads/:id` by the person                                                                                                                                                  |

- **Facts check:** every candidate-facing draft and every summary an employer sees goes through it: each named employer, date, title, number and skill must match the profile or the engine's breakdown, or the sentence is removed (DPDP s.8(3) for summaries employers use). `company_profile` is written only from the company's own fields and the person's brief, and is labelled AI-written. Interview kits and probes never ask about a protected trait (a word-list test in each language), and probes come from the engine's gaps for that applicant.
- **Forms:** the job form, job edit form, profile editor and company profile form keep values in React state, so `fill_fields` uses a setter each form registers and validates with the API's Zod schemas (`createJobSchema`, `updateJobSchema`, `updateCandidateProfileSchema`, `updateCompanyProfileSchema`); it never submits.

**Practice.** `POST /assist/practice` takes a submit, `{ roundId, kind?: 'interview' | 'negotiation', answers: Array<{ questionId: string; text: string; spokenSeconds?: number }> }`, and answers `{ feedback: Array<{ questionId, strengths, improve, exampleAnswer? }>, usage }`. It checks `careerStage()` first. Interview questions come only from the approved banks (`GET /candidates/me/interview-prep`). A negotiation round (`practice_negotiation`, Candidate Premium only) is a five-turn role-play from an owner-approved script: a start call, `{ kind: 'negotiation', scriptId, applicationId? }`, uses no model and costs nothing, and answers `{ roundId, prompts: string[] }`, the counterpart's five lines from the script (never from a model); the person's five answers then go in the submit, and the fast lane writes the feedback at the end, inside the round's one reservation. Feedback is on content and structure only, never on accent or voice, and never advises accepting or declining an offer or gives legal advice. Class: Practice round (3), plus spoken practice (+2 per minute of spoken answers). Answers with `spokenSeconds > 0` and every negotiation round need `feature.ai_interview_practice`; a free candidate's typed interview rounds are counted per IST month against 03-monetization §4.1's limit (403 `PRACTICE_MONTHLY_LIMIT`). Both cases are in the paywall-parity set (09-quality §1.1).

**Summaries** (`POST /assist/summaries`, under the `writers` switch; prompts name candidates "Candidate A", "Candidate B", the browser shows real names; each candidate's `ai-employer-summaries` choice is respected; every candidate read gets an `AiRecordAccess` row):

| Kind                  | Body                         | Who and gate                                                                                                                                                                                    | Class                   |
| --------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `applicant`           | `{ applicationId }`          | `applications.view`, job access, `feature.ai_applicant_summaries` (Standard and up)                                                                                                             | Quick                   |
| `shortlist`           | `{ jobId, applicationIds? }` | `applications.view`, job access, `feature.ai_shortlist_assistant` (Premium and up; Standard gets 402 `FEATURE_NOT_INCLUDED`)                                                                    | Bulk (15 per 5 records) |
| `candidate`           | `{ candidateId }`            | `candidates.search`, `feature.cv_db_access`, `feature.ai_applicant_summaries` (CV Lite and CV Pro carry it too, 03-monetization §5.1); an unseen candidate is metered (`meterCandidateResults`) | Quick                   |
| `saved_search_review` | `{ savedSearchId }`          | `candidates.search`, `feature.cv_db_access`, `feature.ai_saved_search_review` (CV Pro); unseen candidates metered                                                                               | Bulk                    |
| `delivered`           | `{ requestId, profileIds }`  | `services.manage` (the employer's Assisted Hiring routes), `feature.ai_delivered_summaries` (set by `assistedHiringOfferFeatures`)                                                              | Bulk                    |

Spoken screening answers are summarised as `shortlist` (Bulk, `feature.ai_shortlist_assistant`).

**Comparing.** Applicants: `POST /recommendations/employer/jobs/:jobId/compare` takes `{ applicationIds }` (2 to 5) and answers `{ rows, text?, usage? }`. Candidates from the CV database: `POST /employers/candidates/compare` takes `{ candidateIds }` (2 to 5) with the same answer. `rows` is built by the service behind `GET /recommendations/employer/applications/:id/breakdown`, so the engine's `employerMay` rule applies to each row, and spends nothing: a no-plan employer's rows equal the breakdown preview it would see today. `text`, the written comparison, needs the `writers` switch and `feature.ai_compare`, covers at most the plan's count (3 or 5), is charged as Bulk, and follows the summaries' rules; the rows stay free and unswitched.

**An offer and its safety** (candidates):

- `compare_offer` (free, no model) compares the application's `offerDetails` (salary, joining date, designation, location), or numbers the person types, with `pay-insights.service.ts` (only where at least 20 jobs back a figure, `MIN_PAY_JOBS`), their notice period and the joining date. Every number shows its basis. If the offer asks for money, it opens the safety check.
- `POST /safety/check` takes `{ text (at most 4,000 characters), companyName?, offeredPay?: { amount: number; period: 'month' | 'year' }, lang? }` and answers `{ signals: Array<{ code, text }>, company?: { name, verified, liveJobs, url }, explanation?, report: { jobReportUrl?, portal: 'https://cybercrime.gov.in', helpline: '1930' } }`. The rules (`intelligence/safety/scam-signals.ts`, shared with staff moderation in Phase 7.7) look for fee, deposit or UPI requests; contact only on WhatsApp or Telegram; personal mail domains; offered pay far above what similar live jobs show for the role and place (the middle half of their pay from `similarJobsPay` in `matching/benchmark.ts`, used only when at least 20 of them show pay); and "Hire Adda" claims not from an `@hireadda.in` address. It shows the named company's verified status and live jobs on Hire Adda. The fast lane explains the signals in the person's language (guest or free pool); in no-model mode it lists the rules. It never opens a link, never stores the text (typed contacts and ids are masked before the model) and never calls a company a scam. Tests: zero outbound requests, nothing stored, the wave-1 languages. The page's states: checking; the results; the rules' own list when no model is used; a Turnstile check after the third check; the daily limit (403 `AI_DAILY_LIMIT`, saying when checks open again); an error with retry, which keeps the text. The page is `/security/check` beside today's `/security` (both robots lists and `/legal`), and the Guide's tool is `safety_check`.

**Career paths** (Stage 3 Phase 3.11): `GET /candidates/me/career-paths` answers `{ items: Array<{ role: { conceptId, label }, topSkills: Array<{ skill: string; share: number }>, payBand: { min, max, jobs } | null, openJobs: number, basis: 'ladder' | 'observed', people?: number, gaps?: string[] }> }` with 2 or 3 next roles: the role's most-asked skills as shares of its open jobs ("SQL in 78%"), with no mark for what the person lists or lacks; a pay band only where 20 jobs back it; and open-job counts. Observed moves count only where at least 20 different people made them; no protected field is read. The card is free. The personal `gaps` list is in the answer only for a subject holding `feature.candidate_skill_gaps` (Candidate Premium) and is left out of the JSON otherwise, never masked; a paywall-parity test checks that a free candidate's raw answer, and the Guide's `get_career_paths` result, has no `gaps`. The "how to get there" plan is its own route, `POST /candidates/me/career-paths/plan` with `{ conceptId, lang }` (§2.2: Candidate Premium, `careerPaths.plan`, a Quick credit, cached 7 days per person, role, engine version and language, fact-checked like the writers), answering `{ steps: string[], usage }`; it isn't a `/assist/drafts` kind. Candidate Premium also gets a next-role alert (Phase 3.5).

**Questions about a company's own hiring data** (CV Enterprise, Stage 7 Phase 7.10): `POST /employer/ai/metrics/query` takes `{ metric, dims, filters, period }` (the Guide's `ask_company_metrics` tool, or the page's question box through it, turns a question into that request, validated against the metric catalogue) and answers `{ metric, rows: Array<Record<string, string | number>>, text?, usage? }`. It answers only from catalogue metrics marked `employerSafe`, filtered by `companyAccessWhere` plus the seat's job access and departments, as aggregates only, with groups under 5 suppressed. The table is free; the written answer is Quick. The page is a panel on `/employer/analytics`, and the Guide's tool is `ask_company_metrics`. Test: an ASSIGNED seat counts only its own jobs.

**The apply queue's AI** (when product proposal C1 ships; stage-5 Phase 5.7a): each queued application may get a résumé version and a cover note (Draft, 3 credits each, Candidate Premium), and is sent only by the person's tap on its own card (no "send all" for AI-written text), only to strong matches (70+) from verified direct employers; required text screening answers are always the person's own. Applications made by the Guide, any connected agent or the queue count in one daily cap per person (AI-D40: 10 an IST day by default; §2.12).

**Skill checks.** `GET /candidates/me/skill-checks` answers `{ items: Array<{ bankId, skillKey, title, questions, lastAttempt?: { score, passed, finishedAt } }> }`, freshers first (`careerStage()` is checked before the plan). `POST /candidates/me/skill-checks/:bankId/start` answers `{ attemptId, questions: Array<{ id, prompt, options }> }`; the answers are never sent. `POST /candidates/me/skill-checks/attempts/:id/answers` takes `{ answers: number[] }` and answers `{ score, passed, explanations }`. Errors: 409 `ATTEMPT_FINISHED`; 403 `CAREER_STAGE` (not offered at this stage) or `SKILL_CHECK_TOO_SOON` (the same skill within 30 days); 429 for more than one start a minute. Results stay private.

**Translation.** `GET /translate/:kind/:id?to=hi` (kinds `job`, `company`, `vendor` and `help`) answers `{ text, from, to, machine: true, cachedAt }`, cached per record version and language, in the free pool. Errors: 403 `TRANSLATION_OFF` (the employer turned `machineTranslation` off for the job, §1.14) or `TRANSLATION_DAILY_LIMIT` (10 a day per person, 03-monetization §8). Candidate text an employer may already read gets its English line another way: `ScreeningAnswer.answerEn` at submit, and the profile's `<field>_en` pivots (§1.10).

**Passages.** `POST /internal/passages` takes `{ deployId, passages: Array<{ kind: 'page' | 'help' | 'developer', sourceId, url, anchor, language, title, text, audience: 'all' | 'candidate' | 'employer' | 'vendor', hash }> }` and answers `{ accepted, embedded, unchanged, removed }`. Every passage is first-party (`authoredBy: platform`); member-written text (jobs, companies, vendors, reviews, posts) is never a help source. Plan passages aren't posted at deploy: the backend builds them from the live catalogue on every `touchCatalog` (§1.7).

### 2.12 How a tool call reaches an existing route (act-as)

**The listener.** Each API pod opens a second HTTP listener on `127.0.0.1:5001` (`ASSIST_PORT`), serving the same Express app. No Service, Envoy route, nginx rule or website call can reach it. Only the Guide's executor and the backend's MCP handler, in the same pod, call it, at `http://127.0.0.1:5001/api/v1`. On the public port (5000), any request carrying an act-as header is refused with 400 and logged. The voice gateway never calls the API as the person and never holds the act-as key: it turns audio into words and filter patches, and the browser runs searches through the website with its own cookies.

Act-as calls send:

```
X-Assist-Act: <jwt>
X-Assist-Tool: <tool id>
Idempotency-Key: <plan step key>      (writes in a chain)
```

They never send cookies, the BFF secret, the `x-bff-caller: server` mark (it lifts the guest cap and skips the limiters) or `X-Forwarded-For`.

**The token.** One per tool call, made like `utils/socket-ticket.ts`: HS256, with a key derived from `JWT_SECRET` by HMAC under its own label (`assist-act:v1`), so no new secret is needed and `verifyAccessToken` (which uses `JWT_SECRET` itself, with another audience) never accepts one. `typ: 'assist'`, audience `hireadda:assist`, 60-second expiry, and a `jti` marked used in the queue Redis (`SET assist:jti:<jti> 1 NX EX 120`). Claims:

| Claim      | Meaning                                                                                                                                                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sub`      | the person's user id                                                                                                                                                                                                                                                           |
| `sid`      | the live session, or the OAuth grant (`ConnectedAgent.id`) for a connected agent                                                                                                                                                                                               |
| `act`      | `guide` or `agent`                                                                                                                                                                                                                                                             |
| `cid`      | the conversation (the Guide), or the MCP request's interaction (a connected agent)                                                                                                                                                                                             |
| `tcid`     | the tool call (`AiToolCall.id`)                                                                                                                                                                                                                                                |
| `op`       | the method and concrete path it is bound to: `POST /api/v1/jobs/8f2…/apply`                                                                                                                                                                                                    |
| `cfm`      | the confirmation id, for anything that needs a card (rules 2 to 5 below)                                                                                                                                                                                                       |
| `mh`       | the manifest hash                                                                                                                                                                                                                                                              |
| `scp`      | a connected agent's scopes                                                                                                                                                                                                                                                     |
| `cmp`      | the company id, for employer seats                                                                                                                                                                                                                                             |
| `ip`       | the person's address when the turn started, for the audit trail                                                                                                                                                                                                                |
| `ua`, `cc` | the person's user agent and country/city when the turn started, for the audit trail                                                                                                                                                                                            |
| `rtm`      | the local router's match id for this turn, only when the router matched the person's own words to the tool and no record text or page digest has entered the context; a benign write or a metered read may then run without a card (a metered read never from a voice command) |
| `und`      | an undo's target: the EXECUTED confirmation, or the tool call of a benign write `rtm` admitted (`POST /assist/undo/:id`, §2.4)                                                                                                                                                 |
| `apv`      | the approval id, when the card needed a second staff member                                                                                                                                                                                                                    |

**What existing middleware learns.** Everything relies on one memoised check, `assistClaimsOf(req)`, which verifies the token once per request and only on the assist listener (`req.socket.localPort === ASSIST_PORT`): the signature, the audience, the expiry, an unused `jti`, and `op` matching the request's method and path.

| File                                                                                                                                                 | Change                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server.ts`                                                                                                                                          | the second listener, bound to `127.0.0.1` only; a request with `X-Assist-Act` on port 5000 is refused (400) and logged                                                                                                                                                                                   |
| `middleware/ddos-protection.ts`                                                                                                                      | key a verified act-as request by its `sub`, so people never share a bucket and the person's own budget applies                                                                                                                                                                                           |
| `middleware/rate-limit.ts` `accountOrIp`                                                                                                             | return the act-as `sub`; add `assistToolLimiter` (60 tool calls a minute per person; the Guide's turns have `assistLimiter`, §2.2)                                                                                                                                                                       |
| `config/csrf.ts` `doubleCsrfProtection`                                                                                                              | let a verified act-as request through: the signed, single-use token is the proof (today only `x-bff-secret` passes)                                                                                                                                                                                      |
| `middleware/auth.ts` `protect`, `optionalAuth`                                                                                                       | an act-as branch: the session in `sid` must be active (for a connected agent, the grant must be live and the account not suspended); load the user as today; set `req.user` and `req.assist`; then run the assistant guard there (`protect` is mounted per router, so there is no global place after it) |
| new `middleware/assistant-guard.ts`                                                                                                                  | the rules below, in order; every refusal writes an `AiToolCall` and `AI_TOOL_REFUSED`                                                                                                                                                                                                                    |
| `audit/context.ts` `currentAuditFacts()`, `services/audit-seal.ts` `sealAuditEntry`, `middleware/audit.ts`, `trackAdminActivity`, staff-read logging | `details.assist`, `source = 'assist:<act>'`, the token's `ip` claim as the address (never `127.0.0.1`), and `ua` and `cc` as the user agent and location, in every entry written inside an act-as request, the success entries services write for `failuresOnly` routes included (§1.12)                 |
| `src/types/express/index.d.ts`                                                                                                                       | `req.assist`, `req.assistClaims`                                                                                                                                                                                                                                                                         |
| the executors (`intelligence/assist/executor.ts`, `intelligence/staff/executor.ts`, the MCP handler)                                                 | after the route answers: an `AiRecordAccess` row per candidate, application or lead returned (§1.4); a `TeamActivity` `AI_ASSISTED_ACTION` row for a company seat's write (§1.2); for staff, the `AI_ADMIN_ACTION` entry and its `AiAdminAction` row (§1.4)                                              |

**The assistant guard's rules:**

1. The tool is in the registry with this operation, and the subject's company allows the feature (`CompanyAiPolicy`; 403 `AI_OFF_FOR_COMPANY`).
2. A `metered-read` runs without a card only with a valid `rtm` for this turn, with no record text or page digest in the context, never from a voice command, and inside the conversation's allowances (new CV-database results, and AI credits for Quick and Draft work); otherwise it needs a card. This is the control against text a tool read (a vendor's lead, a résumé) asking the Guide to spend.
3. A `benign-write` runs without a card only with a valid `rtm` claim: the local router matched the person's own message this turn and no record text (a résumé, a job ad, a page digest, a tool result) has entered the context. Never for staff subjects.
4. A connected agent's write runs without a card only for a scope in its grant's `autoApproveScopes`, which must be within `alerts:manage` and `jobs:write`.
5. Anything else beyond a read needs `cfm` to point at a CONFIRMED, unexpired confirmation whose `bindingHash` equals the hash of this request; it is moved to EXECUTED by a conditional update (single use). An undo carries `und` instead of `cfm`: it passes only when that row is EXECUTED (or is a benign write `rtm` admitted), belongs to the same subject and company, is within `undoUntil`, and the request equals the stored inverse (method, path and a body built from the recorded "before" values).
6. Staff write, spend and destructive tools also need, at execution: `ai.copilot.actions`; for a card that needed a second approval, an APPROVED `AiApprovalRequest` (`apv`) decided by another staff member who still holds the needed permission and `ai.copilot.approve` at execution, run within 30 minutes of the approval in the session the card is bound to; the requester's current permission for the route; the preconditions still true (`assertUnmodified`); and, for a destructive tool, `reauthAt` within the last 5 minutes.
7. A tool that makes an application counts in the person's daily cap across the Guide, every connected-agent grant and the apply queue (AI-D40; `ai:apply:<userId>:<IST date>`, 10 by default; 403 `AI_DAILY_LIMIT`). The person's own apply button never counts.
8. `quiet: true` on a status move is accepted only for an undo (§2.4).
9. Per-turn and per-day budgets apply. A credit-spending route called by act-as finds the turn's interaction through `tcid` (`AiToolCall.interactionId`) and raises its one reservation (§1.3).

The Stage 0 Phase 0.8 code scans fail on an employer route with a job or application id that lacks `requireJobAccess` (§1.2), on a credit-spending route whose tool isn't `metered-read` or `spend`, and on a staff tool registered on a forbidden area (§2.10).

Tests: an act-as write passes without a CSRF token on the listener; the same token on port 5000 is refused; act-as calls for 200 people in one second don't trip the DDoS guard, and one person's 101 calls in a second do; a token is refused after sign-out, after its `jti` is used, and for another method or path; a benign write without `rtm`, or after a tool result entered the context, shows a card; a metered read without `rtm`, after record text or a digest, or from a voice command, shows a card; a staff benign write always shows one; an undo passes only with an `und` claim for the same subject's EXECUTED card or `rtm`-admitted benign write, within `undoUntil` and with the stored inverse as its request, and another subject, a late call or any other body is refused; an approved staff card is refused once the approver no longer holds `ai.copilot.approve`; an agent's auto-approved write outside the two scopes is refused; the daily cap holds across the Guide, two grants and the queue; an act-as `SUSPEND_USER` and `VENDOR_EMPLOYER_CONNECT` carry the person's address, the `assist:` source and `details.assist`.

## 3. Streams

### 3.1 The Guide stream (server-sent events)

**Transport.** The browser POSTs to the website's `/api/assist/stream`. That route forwards to `POST /api/v1/assist/turn` through the in-cluster nginx (`BACKEND_INTERNAL_URL` is `http://nginx:80/api/v1`) and returns `new Response(upstream.body)`. Every hop sends:

```
Content-Type: text/event-stream; charset=utf-8
Cache-Control: no-store, no-transform
X-Accel-Buffering: no
```

- `no-transform` matters: both the backend's `compression()` and Next's `compress: true` would gzip `text/event-stream` and hold events back, and both skip a response marked `no-transform`.
- nginx gets a `location /api/v1/assist/` with `proxy_buffering off` (it buffers by default) and `proxy_read_timeout 120s` (60 s today; the 15-second heartbeats keep a stream well inside it) in `infra/k8s/apps/nginx/configmap.yaml`.
- The backend calls `res.flushHeaders()` at once; the 30-second `requestTimeout` only fires before headers are sent.
- The website route uses its own `fetch`, not `backendFetch`, because `backendFetch` has a 30-second limit and retries on timeout, which would cut the stream and could run a paid turn twice. It has no total timeout, waits at most 10 seconds for headers, passes on the browser's abort signal, and never retries once the request may have reached the backend; the browser's repeat with the same `turnId` attaches to the same turn.
- **Upstream headers:** the route builds them with the proxy's own helper, moved to `app/api/_lib/forward-headers.ts` so `/api/proxy` and the stream route share it: `Authorization` (built from the cookie), `x-bff-secret` (which passes the backend's CSRF check), `x-forwarded-for` and `x-real-ip` (the in-cluster nginx limits each visitor by them), the user agent, the device fingerprint, `cf-ipcountry`, `cf-ipcity`, the tracking header, `cf-turnstile-response` and `x-csrf-token`, plus `traceparent` and `Accept: text/event-stream`; never `x-bff-caller`. On a 401 before the stream starts it refreshes once and sets the cookies, as the proxy does. Tests: two guests from different addresses keep separate limits; audit entries carry the visitor's address, not the website pod's.
- **The panel outlives the page:** `GuideRoot` is mounted once in `app/layout.tsx` inside `<Providers>`, beside `<KeyboardShortcuts />`; it renders only on signed-in dashboard paths and guest-help surfaces, never on `isTokenLinkPath()`. The person's own navigation never aborts a running stream (a Playwright test: a stream survives `navigate`). On mobile it is a sheet with peek, half and full heights that publishes its height through `useBottomBar` and calls `lockPageScroll()` only at full height; on desktop it is non-modal.

**Frames.** Each event is written as `id: <turnId>.<seq>`, then `event: <type>`, then `data: <JSON on one line>`, then a blank line; `seq` starts at 1. The first frame is `retry: 3000`. A comment line `: hb <ms>` is sent every 15 seconds (Envoy closes a stream that is idle for 60 seconds). Text deltas are at most 1 KB, and any event at most 32 KB.

```ts
type GuideEvent =
  | {
      type: 'meta';
      turnId: string;
      conversationId: string;
      interactionId: string;
      traceId: string;
      language: string;
      persona: string;
      noModel: boolean;
      manifestHash: string;
    }
  | {
      type: 'status';
      code: 'routing' | 'searching' | 'reading' | 'thinking' | 'drafting' | 'checking' | 'waiting';
      text: string;
    }
  | { type: 'text'; delta: string } // Markdown; citations written as [1], [2]
  | {
      type: 'citation';
      ref: number;
      kind: 'help' | 'page' | 'record' | 'plan';
      title: string;
      url: string;
      recordKind?: string;
      recordId?: string;
      language?: string;
    }
  | {
      type: 'card';
      kind: 'job' | 'candidate' | 'company' | 'application' | 'vendor' | 'plan';
      id: string;
      data: unknown; // the gateway's UI item, masked, with its paid label
    }
  | {
      type: 'chips';
      items: Array<{ id: string; label: string; kind: 'reply' | 'action'; capabilityId?: string }>;
    }
  | {
      type: 'screen';
      toolCallId: string;
      tool:
        | 'navigate'
        | 'set_filters'
        | 'open_tab'
        | 'open_dialog'
        | 'select'
        | 'fill_fields'
        | 'highlight'
        | 'scroll_to'
        | 'start_tour'
        | 'open_checkout';
      args: Record<string, unknown>;
      awaitResult: boolean;
    }
  | {
      type: 'tool';
      toolCallId: string;
      tool: string;
      phase: 'started' | 'done' | 'refused' | 'failed';
      label: string;
      code?: string;
    }
  | {
      type: 'confirm';
      confirmationId: string;
      toolCallId: string;
      tool: string;
      effect: 'metered-read' | 'benign-write' | 'write' | 'spend' | 'destructive';
      summary: string; // from the tool's template, never model text
      rows: Array<{
        recordKind: string;
        recordId: string;
        label: string;
        field: string;
        fieldLabel: string;
        before: string | null;
        after: string | null;
      }>;
      affected: {
        count: number;
        text: string; // says who is told, and that they are told now: an undo can't unsend it
        channels?: Array<'email' | 'whatsapp' | 'push' | 'in_app'>;
      };
      cost?: {
        unit: 'AI_CREDIT' | 'CV_UNLOCK' | 'VENDOR_LEAD' | 'SEARCH_RESULT';
        amount: number; // the most it can use; the settled amount is never higher
        leftAfter: number | 'unlimited';
        why?: 'reasoning' | 'bulk' | 'chain' | 'past_allowance'; // why a model answer needs a card (§1.3)
      };
      undoable: boolean;
      expiresAt: string;
      bindingHash: string;
      needs: { reason: boolean; reauth: boolean; secondApprover: boolean; tapOnly: boolean };
      // staff cards over the limits: waiting for a second staff member, then approved and
      // back with the requester for 30 minutes
      approval?: { state: 'waiting' | 'approved'; approverName?: string; runBy?: string };
      editHref?: string;
    }
  | {
      type: 'plan';
      planId: string;
      totalCost?: { unit: 'AI_CREDIT'; amount: number };
      steps: Array<{
        idx: number;
        title: string;
        status: 'pending' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped';
        confirmationId?: string;
      }>;
    }
  | {
      type: 'usage';
      used: number;
      left: number | 'unlimited';
      shadow: boolean;
      resetsAt?: string;
      // the conversation's two allowances, so the panel's UsageMeter updates live
      // without reading the manifest again
      conversation: {
        creditUsed: number;
        creditAllowance: number;
        meteredUsed: number;
        meteredAllowance: number;
      };
    }
  | {
      type: 'notice';
      code:
        | 'memory_saved'
        | 'memory_used'
        | 'degraded'
        | 'no_model'
        | 'cap_reached'
        | 'consent_needed'
        | 'language'
        | 'set_by_hand'
        | 'ai_off_for_company'
        | 'locked';
      text: string;
    }
  | { type: 'retry'; turnId: string; reason: 'draining' } // this pod is shutting down: send the same turnId again
  | {
      type: 'done';
      finish:
        | 'complete'
        | 'awaiting_screen'
        | 'awaiting_confirmation'
        | 'cancelled'
        | 'limit'
        | 'retry';
      messageId: string;
    }
  | {
      type: 'error';
      code:
        | 'CREDITS_EXHAUSTED'
        | 'SPEND_CAP_REACHED'
        | 'SPEND_UNAVAILABLE'
        | 'TOOL_FAILED'
        | 'MODEL_UNAVAILABLE'
        | 'INTERNAL';
      message: string;
      retryable: boolean;
    };
```

**Rules.**

- `meta` comes first. Within 400 ms of the request, the local router's `status` (naming what it is doing: "Searching accounts jobs in Pune") or a no-model answer follows: this first streamed event is the 400 ms target (01-architecture §7.2). Model text comes later; its targets come from the Phase 0.4 bake-off. Exactly one `done` or `error` comes last.
- The model's thinking is never shown.
- A `screen` event with `awaitResult: true` ends the turn with `done.finish = 'awaiting_screen'`. The browser runs the tool and sends `input: 'screen_result'` with `screenResults`.
- A `confirm` event ends the turn with `awaiting_confirmation`. The panel calls `/assist/confirm/:id`; when that answers `next: 'continue'`, the panel sends `input: 'continue'`. A chain is the one exception to "follow-ups are one interaction": after its card (§2.4), each step runs and settles as its own interaction.
- A `benign-write` the router matched in the person's own words this turn (the `rtm` claim, §2.12) runs at once, and its undo arrives as a `chips` action. Any other `benign-write` gets a card, like a write; a staff member's always does. A `metered-read` runs at once only with the same valid `rtm` claim, with no record text or page digest in the context, not from a voice command, and inside the conversation's allowances; otherwise it gets a card showing the count and what it uses.
- Model answers: Quick and Draft work inside the conversation's credit allowance runs at once, with its cost in the status line ("Drafting · 3 credits"); Reasoning, Bulk, Chain, and anything past the allowance, show a `confirm` card with `cost.why` first. One interaction is charged once, whatever its `screen_result` and `continue` follow-ups and the credit-spending routes it calls through act-as (§1.3).
- A pod that is draining sends `retry` and ends with `done.finish = 'retry'`; the browser sends the same `turnId` again, which attaches to the turn's stored result or runs it on another pod, never twice. There is no separate state-resync event: a diff the server can't apply is answered 409 `STATE_BASE_MISMATCH` (§2.4).
- Record cards, citations and text never contain a contact, only placeholders.
- `SPEND_UNAVAILABLE` means the queue Redis can't be reached: paid work stops, and free no-model help continues in the same turn.

**Resume.** Events stay in the cache Redis (`guide:turn:<turnId>`) for 60 seconds after the last one. `GET /api/v1/assist/turns/:turnId/stream` with `Last-Event-ID: <turnId>.<seq>` replays the events after that one, and carries on live if the turn is still running. Anyone other than the turn's own subject in the same session gets 404. The panel reaches it through the website's `GET /api/assist/stream?turnId=`, in the same route file as the POST (`app/api/assist/stream/route.ts`), built like it: the shared header helper, `Last-Event-ID` passed on, no total timeout and `new Response(upstream.body)`, never `/api/proxy`, which reads the whole response. If the buffer is gone, the browser's repeat of the turn with the same `turnId` attaches to it or returns its stored result.

**Stop and lost connections.** Stop in the panel calls `POST /assist/turns/:turnId/cancel` (the turn's own subject and session only, §2.2), which cancels the model call, settles credits at what was used (0 before the model's first token), and marks the interaction CANCELLED. A closed connection (a reload, a network blip, a website pod restarting) never cancels: the website closes its upstream request, and the backend keeps the turn running within its lane limits and keeps its events in `guide:turn:<turnId>`, so the panel resumes it (above). A tool that is already running finishes; writes only happen after a confirmation anyway. Tests: a reload mid-answer resumes and charges once; Stop cancels and settles at what was used.

Example:

```
retry: 3000

id: 5b1e.1
event: meta
data: {"turnId":"5b1e","conversationId":"c9","interactionId":"a4","traceId":"4bf9","language":"hi","persona":"candidate_fresher","noModel":false,"manifestHash":"m7"}

id: 5b1e.2
event: status
data: {"code":"searching","text":"Pune mein accounts ki naukriyan dhoondhi ja rahi hain"}

id: 5b1e.3
event: text
data: {"delta":"Pune mein accounts ki 14 naukriyan mili hain [1]."}

id: 5b1e.4
event: done
data: {"finish":"complete","messageId":"m2"}
```

### 3.2 The voice socket

**Opening.** The browser opens `wss://api.hireadda.in/voice?v=1` with two subprotocols: `ha-voice.v1`, and either `t.<ticket>` or, when it reconnects after a network drop, `r.<resumeToken>`. The gateway checks both in the HTTP upgrade handler (`ws` with `noServer` and `handleProtocols`): a missing, used, expired or someone else's ticket or resume token gets a 401 before any socket exists, and the `Origin` must be one of the site's. The ticket's record and the resume record (`voice:resume:<token>`) are each taken with `GETDEL`, so each works once. Tickets never go in the URL. On accepting the socket, the gateway sends `ready` with a resume token and a once token (each 30 seconds, single use, bound to the session); after a network drop the browser reconnects once with the resume token, and a second drop ends the session. The once token lets a slow upload switch to record-then-send in the middle of an utterance (`X-Voice-Once`, §2.2). A new ticket from the same browser session takes over a stale live session (the old socket is closed with 4029), so a dropped network never locks the person out for the 90 seconds `voice:live` lasts. Within 5 seconds the first message must be `start`, or `resume` after a reconnect, or `speak` on a `speak` ticket; anything else closes the socket. The gateway reads its settings from the queue-Redis hash `voice:config` (the AI console mirrors `ai.voice` there: silence per language, provider order, the outbound budget; the shedding job adds the load-shedding step), rereading it every 30 seconds, and reads `ai:kill` at each session start and each provider switch; it has no database.

**Audio.** From the browser, audio goes in binary messages only: PCM16 little-endian, 16 kHz, mono, 20 ms per message (640 bytes), never base64, with the socket's compression off (`perMessageDeflate: false`). Nothing is sent before speech starts, except the 0.5 seconds before it, so a 5-second query is about 160 KB. The gateway regroups the frames for the provider: about 100 ms per `audio_input` message to Sarvam, as base64 `linear16` inside JSON (Sarvam takes only linear16, linear32, mulaw or alaw at 8 or 16 kHz), and 80 ms chunks to Deepgram. There is no Opus on the primary path. μ-law is a data-saver option only if Phase 6.0 shows no loss of accuracy. **Slow uplinks:** the browser watches `ws.bufferedAmount`; above 300 ms of queued audio it switches to μ-law at 16 kHz (128 kbit/s, half of PCM16), where Phase 6.0 allowed that format, and above 1.5 seconds it stops streaming and sends the rest of the utterance by record-then-send (`POST /voice/once`), with a "Slow network" note. Whenever it isn't sending audio it sends `ping` every 5 seconds, so Envoy's 15-second idle timeout never closes a socket while the Guide is answering. Text messages are JSON (UTF-8, at most 8 KB).

```ts
type VoiceClientMessage =
  | { type: 'start'; filters?: FilterNode; sampleRate: 16000 } // the screen's current filters, for context
  | { type: 'end' } // tap to stop
  | { type: 'cancel' }
  | { type: 'chip.remove'; chipId: string }
  | { type: 'chip.accept'; chipId: string } // a suggested chip was tapped
  | { type: 'speak'; sayId: string } // a premium spoken reply the server prepared (§2.5)
  | { type: 'stop' } // stop speaking (barge-in)
  | { type: 'resume'; token: string } // the first message after a reconnect
  | {
      type: 'timing'; // sent once, before closing: no words and no ids
      lastSpeechMs: number;
      decisionMs: number;
      paintedMs: number;
      path: 'hit' | 'miss' | 'metered' | 'once';
      net: string; // the connection type where the browser reports one, else 'unknown'
    }
  | { type: 'ping'; t: number }; // every 5 seconds while no audio is being sent

type VoiceServerMessage =
  | {
      type: 'ready';
      sessionId: string;
      provider: 'sarvam' | 'deepgram';
      lang: string;
      maxSeconds: number;
      frameMs: 20;
      resumeToken: string;
      onceToken: string; // for record-then-send after a switch mid-utterance (X-Voice-Once)
    }
  | { type: 'speech'; state: 'start' | 'end' }
  | { type: 'partial'; seq: number; text: string; language: string }
  | {
      type: 'patch';
      seq: number;
      patches: FilterPatch[];
      chips: Chip[]; // marked "heard"
      signature: string; // the filter tree's signature, for the browser's speculative search
      refined?: true; // the fast lane's refinement of the final words, on a free surface
      speculate?: false; // load-shedding step 1: search only at the end-of-speech decision
      notes?: Array<'set_by_hand'>;
    }
  | {
      type: 'final';
      text: string;
      language: string;
      patches: FilterPatch[];
      chips: Chip[];
      signature: string;
      confidence: number;
      words: string; // what is left for the search box
    }
  | { type: 'suggest'; seq: number; chips: Chip[] } // a metered surface's different reading, as "Did you mean…"
  | {
      type: 'audio.start';
      sayId: string;
      format: 'mp3';
      bitrateKbps: 64;
      label: string; // "Computer voice", shown while it plays
    } // binary audio follows; it starts with the spoken disclosure
  | { type: 'audio.end'; sayId: string; chars: number }
  | {
      type: 'notice';
      code: 'provider_switched' | 'slow' | 'limit_near' | 'noise' | 'type_instead';
      text: string;
    }
  | { type: 'error'; code: string; message: string; retryable: boolean }
  | {
      type: 'end';
      reason: 'final' | 'limit' | 'silence' | 'noise' | 'cancelled' | 'error' | 'idle';
      audioMs: number;
      billedMs: number;
    }
  | { type: 'pong'; t: number };
```

**Order in a search.**

1. `ready`, then `speech start`, then `partial` messages. Partial words go to the backend's understanding route (`POST /internal/understand`, §2.5), which runs the rules; the gateway never imports the extractor. Partial and final words are compared by their filter trees' signatures, never as strings (Sarvam's partials are plain transcription, and only its final words follow the code-mix mode). If the first partial misses 800 ms, the gateway sends `notice: slow`.
2. When the filter tree has been unchanged for 300 ms, a `patch` arrives and its chips show as "heard". The browser then runs a speculative search through the page's own query path (the same endpoint, masks, cache and limits as a typed search, marked `spec=1` so it is never recorded), keyed by the signature: at most 2 per utterance, a newer one cancels the older, and never on metered surfaces (the CV database search, recommended and similar candidates).
3. End of speech: the provider's end-of-turn model where it has one (Deepgram Flux), otherwise an adaptive silence rule: 350 ms when the filter tree already makes a complete query and the last word isn't a connector, 700 ms after a connector or a number without its unit, never below the pause floor Phase 6.0 measures per language. A tap or 15 seconds also ends it. The clock for the 1.2-second target starts at the last spoken word. At this decision, if no finished search matches the latest settled filter tree, the browser runs the search at once; metered surfaces search here, once.
4. `final`: the final words are re-extracted by the rules. The fast lane is never on the results' path: it runs at most once per utterance, on the final words, only when the rules leave words unexplained. On free surfaces its refinement arrives as a `patch` marked `refined`, and the browser searches once more; on metered surfaces it arrives as `suggest` ("Did you mean…"), never a second charged search.
5. At the final words the browser searches again only if the final signature differs from the one shown, and never on a metered surface, where a different reading shows as `suggest`. When the final signature equals the shown one, the results stay as they are, seeded into the page's query cache with the URL state updated. Only the search shown is reported to search events and saved to history (`pagePath ''`, §1.7). After the decision the chips stay and the page's own skeleton shows; at 2.5 seconds without results it says "Still searching… you can type".
6. Before closing, the browser sends `timing`; the gateway adds it to the session summary (§2.5) and exports `voice_last_word_to_results_seconds{lang, surface_group, path}`, which feeds the `VoiceSlow` alert and the console. Real-device runs on throttled 4G and 3G check the same number before each release.

Locked fields come back as locked chips, never as filters. Protected fields never become chips, and policy nodes are never patched. In `command` mode, the browser sends `final.text` to the Guide as a turn with `input: 'voice'`; cards that need a tap still need one. In `answer` mode, the final words fill the screening answer for the candidate to review (60 seconds per answer). In `practice` mode, the final words go to `POST /assist/practice`. In `help` mode (guests), they go to the guest help assistant. In `profile` mode, each answer becomes patches on the profile editor's voice target, shown as unsaved edits (§2.5). For a navigating target (the home hero, the dashboard header), the browser turns the final patches into the search page's URL state and opens that page.

**Spoken replies.** For `speak`, the gateway reads `voice:say:<sayId>` (checking the user matches the session), streams Bulbul v4 Flash audio sentence by sentence, and starts every spoken reply with a short spoken disclosure in its language ("Computer voice:" / "कंप्यूटर की आवाज़:"), as the IT Rules ask for each piece of synthetic speech. The label shows whenever audio plays and can't be turned off. Audio is streamed only, never offered as a file. There is no voice cloning.

**Money.** The gateway never charges credits. It counts audio seconds per person and per day (`voice:sec:<subject>:<IST date>`) and the voice pool (`ai:spend:voice:<IST date>`) in the queue Redis, and writes each session's usage (`voice:usage:<sessionId>`: billed seconds per provider, characters spoken). The backend settles spoken practice and premium replies from it; the `ai-credit-sweep` settles anything left after 15 minutes. At the voice pool's cap, new tickets get `path: 'device'` where the browser has on-device recognition, and otherwise 503 `VOICE_UNAVAILABLE`, so the mic offers typing; a live session finishes its utterance and closes with 4030. Paid work elsewhere is untouched.

**The outbound budget** (Phase 6.9a, live and drilled on staging before any beta or guest ticket): each gateway copy adds the bytes it sends to providers each second to a per-minute counter, `voice:out:<minute>` (kept 10 minutes), and the budget is the sum of the last five minutes, so it holds in any 5 minutes, never per fixed bucket (a fixed bucket would let about 200 MB out across a boundary). At 100 MB in the last five minutes no new provider socket opens (new tickets get `path: 'device'` or 503), and live sessions finish their utterance. That is about 8 continuous streams, and it binds before the 40-socket cap until the owner raises it. The platform-wide counts (sockets, guest sockets, sockets per address, Sarvam's 150 new sockets a minute, the 60-second cooldown after a 1003) are shared counters in the queue Redis (§5.5), never per pod, and fail closed when it can't be reached. Alerts: `VoiceOutboundHigh` (80% of that rolling sum), `VoiceGatewayDown`, `VoiceSlow`, `VoiceCutOffHigh`, `SpeechProviderErrors` and `VoiceCapReached`; synthetic checks run every 10 minutes on the primary provider and every 30 on the standby (stage-6 Phase 6.9a).

**Routing and providers.** The order per language comes from the ticket, and only providers named in the notice the person accepted are used: Sarvam realtime (`saaras:v4`) first, then Deepgram's India endpoint (`api.in.deepgram.com`: Flux multilingual for English, Hindi and Hinglish; Nova-3 monolingual for Tamil, Bengali, Marathi, Telugu and Kannada). The gateway switches to the standby on a fatal error or close code, or when no partial word arrives 800 ms after the first speech frame, and replays the current utterance from memory (at most 15 seconds, never written anywhere). If both fail, the browser falls back to on-device recognition where it exists, otherwise "type instead".

**Close codes.**

| Code | Meaning                                                                                                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1000 | normal close                                                                                                                                                                                                             |
| 4000 | a malformed message                                                                                                                                                                                                      |
| 4001 | the resume token is missing, used or expired                                                                                                                                                                             |
| 4003 | the origin is refused                                                                                                                                                                                                    |
| 4008 | a limit was reached (15 s for a search, or 45 s with "More time to speak"; 60 s for a turn, a screening answer or a profile answer, or 90 s with "More time to speak"; 90 s for a practice answer; or the day's minutes) |
| 4009 | the audio was too large or came too fast                                                                                                                                                                                 |
| 4029 | a newer ticket from the same browser took over this session, or this person has a live session on another device                                                                                                         |
| 4030 | the voice pool or the outbound budget is spent, or load shedding's step 3 (use the device's recognition or type)                                                                                                         |
| 4500 | both speech providers failed (use the device's recognition or type)                                                                                                                                                      |
| 4503 | the gateway is restarting (get a new ticket)                                                                                                                                                                             |

**Timers per mode.** `search`, `command` and `help` end an utterance by the end-of-speech rule above (350–700 ms), with a backstop at 1.5 seconds of silence. `answer`, `profile` and `practice` end with a tap, or with a longer silence set per language from Phase 6.0's answer recordings (at least 3 seconds; 5 with "More time to speak"), and never with the provider's early end of turn; a test checks that a 2-second pause doesn't end a screening answer. The gateway closes a session when no speech is heard within 8 seconds of opening, except a `speak` session, which takes no audio in; every session closes after 2 minutes in all, so no answer (90 s at most) outlasts the socket.

**Load shedding** (01-architecture §8.1; stage-6 Phase 6.4): the shedding job writes the current step into `voice:config`, which the gateway reads at each session start and every 30 seconds. Step 1: `patch` messages carry `speculate: false`, so the browser searches only at the end-of-speech decision. Step 2: partial calls stop, so the chips come with the final words. Step 3: no new provider sockets; a new ticket gets 503 `VOICE_UNAVAILABLE`, a new socket closes with 4030, and a session already open finishes its utterance. Each step lifts after 15 minutes below its trigger.

**Edge and cluster.** The socket gets its own Envoy route (`api-voice`, `/voice/`), never buffered, with per-address limits on upgrades, `requestTimeout: 120s` and `streamIdleTimeout: 15s` (the browser's 5-second pings keep a quiet socket open). A firewall check runs on the upgrade's headers only (`extAuth` without `bodyToExtAuth`, failing closed); Socket.IO's route has no such check today. The Cloudflare rules sit on the paths browsers actually call: `hireadda.in/api/assist/voice-ticket` (the website's route, since the API client's base URL is `/api/proxy`) and `api.hireadda.in/voice*`. The gateway pod mounts only the speech-vendor keys and `VOICE_TICKET_SECRET`, plus the Redis connection it needs. Network policies can't allow by host name, so egress is limited to the providers' published IP ranges or a small egress proxy, and a panel and an alert watch the gateway's outbound bytes. The backend and Redis policies let the gateway in. The CD workflow's backend image-tag step also updates the gateway's deployment file. On SIGTERM the gateway stops accepting sockets and lets live sessions finish (`terminationGracePeriodSeconds: 100`, so a 90-second answer can finish). Its entry point imports only `intelligence/voice`, Redis, logging and tracing, never the rule extractor (the places resolver behind it imports Prisma), Prisma or the Express app; it calls the understanding route instead, and a test checks its import graph.

## 4. Migrations and switch-ons, in order

Each migration takes the next free timestamp when it is built; the order is what matters. Every migration only adds, and the old code runs on it unchanged. A rollback is a switch or a code revert, never a database restore. The M-numbers are names: M1 to M22 were set first and M23 to M27 added later (M15a is the part of M15 that AI-D44 may bring forward), and the table lists them in release order. Columns a later revision needs are folded into the unbuilt migration of the same stage. Stage 0 Phase 0.0's fixes are code and text (the popular-searches query, the candidate did-you-mean audience, the `postingVisibility` policy node, the Sentry settings, the six help answers, the paid labels, the CV Pro filter gate) plus two migrations: M24, a trigger change, and M26, which keeps billing records when an account is deleted (item 6), and M15a if AI-D44 makes the company-bound "Recent searches" a ninth fix.

| #    | Phase                                                                     | Release                                                                                                     | Migration                    | Creates or changes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Existing rows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M24  | 0.0                                                                       | R1                                                                                                          | `user_search_sync_deletion`  | `User_search_sync_update` also watches `deletionRequestedAt` (the same trigger with one more column, as `20261109200000_search_sync_user_account_state` added `isActive` and `isSuspended`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | none rewritten; it notes the candidate profiles of accounts that already asked for deletion, so the sync removes them                                                                                                                                                                                                                                                                                                                                                                                                                 |
| M26  | 0.0 (item 6)                                                              | R1, before any purge                                                                                        | `billing_records_keep`       | `Invoice.userId`, `Order.userId`, `Payment.userId` and `GstInvoiceRequest.userId` become nullable with `onDelete: SetNull` (their child rows, such as invoice lines and refunds, follow their parents), relying on the buyer details each record already copies. This also fixes today's staff deletion, which erases them                                                                                                                                                                                                                                                                                                                                                                                                      | none rewritten: dropping NOT NULL and changing a foreign key's action change only the catalogue. Test: `deleteUser` on an account with invoices, orders and payments leaves all of them, with `userId` empty                                                                                                                                                                                                                                                                                                                          |
| M1   | 0.2                                                                       | R1                                                                                                          | `ai_team_job_access`         | `TeamJobScope`; `EmployerTeamMember.jobScope` (default ALL) and `departmentIds` (default empty); `JobAccess`; `CompanyDepartment`; `JobPost.departmentId` and its index; `CompanyAiPolicy` (with `understanding`, default true, only if AI-D39 adds the seventh switch)                                                                                                                                                                                                                                                                                                                                                                                                                                                         | none rewritten: in Postgres 11 and later, adding a column with a constant default only changes the catalogue; no policy row exists until a company saves one, and no row means every feature on (AI-D39)                                                                                                                                                                                                                                                                                                                              |
| M2   | 0.2                                                                       | R1                                                                                                          | `ai_job_publish_requests`    | `JobPublishRequestStatus`; `JobPublishRequest`; the one-open-request index                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M3   | 0.2                                                                       | R1                                                                                                          | `ai_departments_seed`        | departments from the department text of NATIVE jobs of companies with an owner (`userId` set, not merged); fills `JobPost.departmentId` for those jobs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | fills the new column only; external and unclaimed companies untouched; `ON CONFLICT DO NOTHING`                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M15a | 0.0 (item 9) if AI-D44 is accepted; otherwise the first part of M15 (4.3) | R1 if AI-D44 is accepted, else R6                                                                           | `search_history_company`     | `SearchHistory.companyId` and its `(userId, companyId, lastSeenAt)` index (§1.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | fills `companyId` on CV-search (`CANDIDATE`) rows made inside exactly one seat's window (or by a company's owner) and recomputes their `filtersHash`, summing hits on a collision; in batches of 5,000, safe to run twice                                                                                                                                                                                                                                                                                                             |
| M4   | 0.3, 0.7                                                                  | R2                                                                                                          | `ai_enum_values`             | `ResourceUnit` gains AI_CREDIT; `PlanCategory` gains CANDIDATE_AI_PACK and EMPLOYER_AI_PACK; `TicketCategory` gains AI_ANSWER and ACCESSIBILITY (02-security §17)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | none. Alone in its file, because Postgres can't use a new enum value in the transaction that added it                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| M5   | 0.3, 0.4                                                                  | R2                                                                                                          | `ai_credits_and_spend`       | `AiCreditSource`, `AiCreditStatus`; `AiCreditUsage` (with `fromFreePlan`); `AiFreeCreditClaim` (`userId` nullable, `onDelete: SetNull`); `AiSpendDaily`; `CustomPlanOffer.aiCredits` (0), `aiCreditsUnlimited` (false) and `aiFairUseDailyCap` (null: the `ai.budgets` default); `EmployerTeamMember.aiDailyCreditLimit` and `aiDailyCreditLimitOff` (false)                                                                                                                                                                                                                                                                                                                                                                    | none; older offers sell no AI credits, and a null seat limit means the role's default                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| M6   | 0.3                                                                       | R2                                                                                                          | `ai_plan_features_hidden`    | `PlanFeature` rows for every `feature.ai_*` key of 03-monetization §5.1 with `included = false`; the three packs as `Plan` rows (category CANDIDATE_AI_PACK or EMPLOYER_AI_PACK, DRAFT, `isPublic = false`), each with its AI_CREDIT `PlanResource` (`carryForwardCap: 0`). Existing plans get no AI_CREDIT resource                                                                                                                                                                                                                                                                                                                                                                                                            | adds rows; `ON CONFLICT ("planId", "key") DO NOTHING`. Plan pages list excluded features as muted lines, so they skip `feature.ai_*` keys while `ai.credits.visible` is off                                                                                                                                                                                                                                                                                                                                                           |
| M7   | 0.5                                                                       | R2                                                                                                          | `ai_records`                 | the AI enums; `AiInteraction` (with `voice`), `AiToolCall` (with `routerMatchId`, `undoUntil`, `undoRenewals` and `undoInverseEnc`), `AiRecordAccess`, `AiConfirmation` (with `approvedAt` and `undoRenewals`; no field that delays a notice), `AiFeedback`, `AiPromptVersion`, `AiEvalRun`, `AiConversation` (with `creditAllowance`, `creditUsed` and `staffGrants`), `AiMessage`                                                                                                                                                                                                                                                                                                                                             | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M8   | 0.7                                                                       | R2                                                                                                          | `ai_consent_columns`         | `UserConsent.source`, `locale`, `noticeHash`, `sessionId`, and the index                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M23  | 0.7, 8.1, 8.2a                                                            | R2                                                                                                          | `languages`                  | `TranslationStatus`; `User.locale`; `UserAiSettings`; `JobPost.machineTranslation` (default true); `TranslationEntry`; `GlossaryTerm`; `NoticeText`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | none; a constant default changes only the catalogue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| M9   | 1.2                                                                       | R2                                                                                                          | `search_vectors`             | `SearchVector`, without its trigger; `SearchSyncQueue.privacy` (default false), `search_sync_note`'s `p_privacy` argument (the two-argument version dropped in the same transaction), and the candidate, User and job sync-trigger changes that pass it (§1.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | none; existing notes are ordinary ones                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| M10  | 1.3                                                                       | R3                                                                                                          | `search_vector_sync_trigger` | `search_vector_note()` and its trigger                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | none. Ships once 99% of open jobs have a vector, so the backfill doesn't rewrite 40,000 documents twice                                                                                                                                                                                                                                                                                                                                                                                                                               |
| M11  | 1.5                                                                       | R3                                                                                                          | `lexicon`                    | `LexiconConcept`, `LexiconTerm` and their enums. The seed comes from the code's lists and the committed place-label file, through a job at deploy time that fetches nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M12  | 1.8                                                                       | R3                                                                                                          | `search_event_meaning`       | the new `SearchEvent` and `AgentEvent` meaning columns (§1.7; `AgentEvent` also `meaningMode`, `meaningMs` and `meaningRescued`, in place of the meaning plan's Part 5 list); `SearchEventSurface` gains APPLICANTS, VENDORS, JOB_BOARD and MARKETPLACE                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | none. Live, with Phase 1.8's metrics, before any surface leaves shadow                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| M25  | 1.7                                                                       | R3                                                                                                          | `vendor_scope_sync`          | `search_sync_company()` also notes a company's OPEN jobs when `openToVendors`, `integrityStatus`, `mergedIntoId` or `userId` change; `search_sync_company_owner()` and its User trigger (§1.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | none; the vendor-scope fields are filled by a rebuild of the jobs and employers indexes before the job board's adapter goes on                                                                                                                                                                                                                                                                                                                                                                                                        |
| M27  | 2.3, 2.8                                                                  | R4                                                                                                          | `agent_shape_records`        | `JobPost.lastEmployerActionAt`; `JobPost_search_sync_update` recreated with `ARRAY['views', 'updatedAt', 'lastEmployerActionAt']`; `AgentEvent.shape`, `lang`, `budget`, `tokens`, `truncated` and `passages` (§1.7)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | recreates the trigger first, then fills `lastEmployerActionAt` for direct jobs from their latest employer audit entry (else `publishedAt`) in batches, so the fill re-indexes no job                                                                                                                                                                                                                                                                                                                                                  |
| M20  | 3.5, 3.11, 3.8, Stage 3 (top choice)                                      | R5                                                                                                          | `alerts_paths_top_choice`    | `JobApplication.topChoiceAt` and the one-a-month index; `JobAlert.kind`, `seedJobId`, `seedTitle`, `similarityFloor`, `weeklyCount`, `weekStart` and `fewerLikeThis`; `CareerPathEdge`; `SearchEvent.rankFeatures` (written only from R9, with `ranking.ltr` at shadow)                                                                                                                                                                                                                                                                                                                                                                                                                                                         | none: every existing alert is a `filters` alert                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M21  | 6.5a; Stage 5 (the writers, 5.7b)                                         | R5                                                                                                          | `writer_records`             | `ResumeDesign.jobPostId`; `InterviewKit`; `ScreeningAnswer.answerEn` and `answerLanguage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M14  | 4.2                                                                       | R6                                                                                                          | `behavior_events`            | the partitioned `BehaviorEvent` (with `companyId` and `sensitive`), `behavior_event_partition()`, three months of partitions; `BehaviorDaily` (with `companyId` and `capabilityId` in its key)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M15  | 4.3–4.8                                                                   | R6                                                                                                          | `workspace_memory`           | `QueryMemoryKind`, `HabitCardState`, `ActionItemState`; `QueryMemory` (with `wordsHash` in its key, and its one-current index), `HabitCard` (with `signature` always set), `ActionQueueItem` (with `companyId`, `payload`, `requires`, `computedAt`), `WeeklyPlan`, `Streak` (with `planOpenedAt`, `remindersIgnored` and `remindersPausedAt`), `DailyPlanTask` (with `minutes`), `WorkspaceLayout`; `SearchHistory.companyId` and its index, unless M15a brought them in R1; `JobApplication.statusChangedAt`, `firstMovedAt` and `firstMovedById` and the `(jobId, status, statusChangedAt)` index; `CandidateProfile.applicationsSeenAt`                                                                                     | fills `SearchHistory.companyId` for CV-search (`CANDIDATE`) rows made inside exactly one seat's window (or by a company's owner) and recomputes their `filtersHash`, summing hits on a collision (unless M15a did it); fills `statusChangedAt`, `firstMovedAt` and `firstMovedById` from the audit trail (§1.9: status updates by application id, shortlist and select entries by candidate and `jobId`; `firstMovedAt` stays null for rows still APPLIED), in batches of 5,000, safe to run twice; the index is built `CONCURRENTLY` |
| M17  | 5.2, 5.6, 5.9                                                             | R7                                                                                                          | `guide_plans_links_memory`   | `AiPlan`, `AiDeepLink`, `AiMemoryFact`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M16  | 4.7                                                                       | R8                                                                                                          | `skill_checks`               | `SkillCheckBank`, `SkillCheckAttempt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M19  | after AI-D9                                                               | R8                                                                                                          | `ai_credit_amounts`          | an `AI_CREDIT` `PlanResource` on each plan, with the confirmed amounts and `carryForwardCap: 0`; `PlanFeature.included = true` for the confirmed keys, only where the row is still as seeded; on the hidden per-offer plans of categories `EMPLOYER_CV_ENTERPRISE_CUSTOM` and `EMPLOYER_ASSISTED_HIRING`, `included = true` on the confirmed `feature.ai_*` rows already there (an offer accepted after M6 copied them from the template as `included = false`) and the missing ones inserted; for every ACTIVE entitlement of those plans, an `AI_CREDIT` `EntitlementResource` (the offer's default for the two offer categories) and a GRANT ledger row (refType `AI_CREDIT_LAUNCH`), full or pro-rated as the owner decides | adds credits for current holders, CV Enterprise and Assisted Hiring buyers included (an offer accepted between R2 and R8 among them, a test); changes no price, validity or other resource                                                                                                                                                                                                                                                                                                                                            |
| M13  | 2.5                                                                       | R9                                                                                                          | `connected_agents`           | `OAuthClientKind`, `OAuthTokenKind`; `OAuthClient`, `ConnectedAgent` (with `dailyCaps`), `OAuthAuthorizationCode`, `OAuthToken`; the one-live-grant index                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M18  | 7.5, 7.6, 7.7                                                             | R10                                                                                                         | `staff_ai_records`           | `AiAdminAction` (with `outcome`) and its guard triggers; `AiApprovalStatus`; `AiApprovalRequest` (no foreign key to the card); `IntegrityFlagStatus`; `IntegrityFlag`; `VerificationDocument.precheck` and `precheckAt`; `TicketMessage.aiDrafted` (default false); `SearchEventSurface` gains STAFF (in a file of its own, as M4's enum values are)                                                                                                                                                                                                                                                                                                                                                                            | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| M22  | after AI-D25; Stage 0 Phase 0.0 item 6 for the two deletion kinds         | with the AI-D38 purge (the `registration` and `user_consent` copies), and before 13 May 2027 (the AI kinds) | `legal_hold`                 | `LegalHold`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

`seed-plans.ts` carries the same rows for new databases: M6's rows from Stage 0, and M19's amounts once confirmed. It is never run against production: `updatePlan` deletes and recreates every feature and resource, which would overwrite what the owner set in the plan editor.

Switches are turned on in the release order of [09-quality-operations.md](09-quality-operations.md) §9. Each goes `off`, `shadow`, `staff`, `beta`, `on` where those steps apply, and to `on` only with the owner's go-ahead. A feature's plan line (pricing pages, comparisons, plan pages, upgrade prompts, llms.txt) appears only in the release that ships it. Every phase that changes what people see has a named switch below; its rollback is that switch.

| Release            | After                                                                                                                                                                                                                                                                                                                                                                                                       | Switches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1                 | Phase 0.0's eight fixes, M24 and M26 among them (and M15a if AI-D44 is accepted) (including the paid labels and the "How results are ordered" line on today's screens, due before 1 Jan 2027 with AI-D32, and the CV Pro filter gate failing closed); the switch service and console skeleton (Phase 0.6), which Phase 0.2's switches need; M1 to M3, the default-on permission rule and `requireJobAccess` | `team.jobAccess` (on; every seat stays ALL until its company changes it), `team.publishApproval`, `agentPassages` (passages by words)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| R2                 | M4 to M9 and M23; the cache Redis; the spend pools; the console's Traces, Prompts, Evaluations and Safety tabs (Phase 0.6b); the embedder backfill, with `EmbedderDown`, `MeaningBacklog` and `VectorMemoryHigh` live before it starts                                                                                                                                                                      | the Phase 0.6b tabs (staff permissions); `ai.credits.visible` and `ai.settings.visible` stay off; providers configured with the vendor data settings (AI-D31); `meaningEmbed` on with the backfill, once `EmbedderDown`, `MeaningBacklog` and `VectorMemoryHigh` are live; `meaningSearch.*` off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| R3                 | M10; M11 with approved terms; M12 and Phase 1.8's metrics; M25; the custom OpenSearch image; the 2.19 upgrade (AI-D28) before any candidate surface. Candidate and Postgres-list surfaces (CV search, applicants, vendor directory, job board, marketplace) go one at a time: the Phase 1.7 adapter with golden tests and meaning off, then M12's metrics, then shadow, then on                             | `searchGateway.<surface>` for those surfaces; `meaningSearch.<surface>`: shadow for 7 days, then staff, beta and on, one surface at a time (public jobs and companies first, through the meaning plan's in-service path), and none leaves shadow without its Phase 1.8 shadow-week report; `understanding.<surface>`; `lexicon`; `englishPivots`, shadow then on with Phase 1.5, only after AI-D26's answer on index-time copies (posts and reviews; candidates only with the `ai-employer-summaries` consent); R8's "Read in English" depends on it                                                                                                                                                                                                                                                                                    |
| R4                 | M27; the golden tests for public jobs, companies and the agent search; Phase 2.4 without `similar_jobs`, `similar_companies` and `suggest`; Phase 2.7's turn route in JSON; Phase 2.10                                                                                                                                                                                                                      | `searchGateway.<surface>` for public jobs, companies and the agent search; `agentMode`; `agentMeaning`; `agentTools.<tool>`; `guide.guest` (the help assistant), staff then on; `safety.check`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| R5                 | Stage 6 Phases 6.0 to 6.5, 6.5a and 6.6 (6.5b is R6 and 6.6b R10), and Phase 6.10, with Phase 6.9a live and drilled on staging first; Phase 8.2a's voice strings approved in each language before its beta; Stage 3 Phases 3.1, 3.3 to 3.6 and 3.10; Stage 2 Phase 2.4's `similar_jobs`, `similar_companies` and `suggest`; M20, M21                                                                        | `team.aiPolicy` (before voice reaches company seats); `voice.search.<surface>`: staff, beta, on (guests with Turnstile), surface by surface; `voice.screening`; `voice.guestHelp`; `i18n.voice` in each language once its strings are approved; `ai.settings.visible` on (voice is the first feature that asks signed-in people for consent); `translate.answers` once AI-D26 allows; `suggest.concepts`, `suggest.related` and `suggest.profile`: staff, then on; `matching.employerRecall`: shadow for 7 days, then staff, beta and on; `matching.meaningRecall`, `matching.vendorFit`, `similar.<surface>`, `alerts.likeThis`, `alerts.sentence`, `alerts.talentMeaning` and `alerts.vendor`: shadow, then on; `agentTools.similar_jobs`, `agentTools.similar_companies` and `agentTools.suggest`; `topChoice` (with the owner's OK) |
| R6                 | M14, M15; Phase 4.10's counters and holdouts with the features they measure; Stage 5 Phase 5.2's capability generator and capability search; Stage 6 Phase 6.5b; Phase 8.2a's Guide strings; Stage 8 Phase 8.1's language switch and Phase 8.2's first areas; Stage 3 Phase 3.11's card and next-role alert                                                                                                 | `behavior.capture` (with consent), `workspace`, `workspace.frequentNav` and `workspace.teamTimes`; `workspace.habits`, `workspace.actionQueue`, `workspace.smartDigest`, `workspace.queryMemory`, `workspace.palette` and `palette.meaning`, each with a 10% holdout for 4 weeks (09-quality §4); `voice.profile`: staff, beta, on; `i18n.assist`, `i18n.shells` and `i18n.public` in each language once approved; `careerPaths`: staff, then on                                                                                                                                                                                                                                                                                                                                                                                        |
| R7                 | M17; the Quality and Safety tabs (live since R2) and the Speed tab (Stage 5 Phase 5.11) watched before `guide` leaves staff                                                                                                                                                                                                                                                                                 | `guide`: staff, then beta for each persona; `writers`: staff, then beta; `guide.writes`: staff, then beta for people; `guide.chains`, `guide.proactive` (with a 10% holdout for 4 weeks) and `deepLinks.<area>`: staff, then beta; AI-D40's daily cap enforced before `guide.writes` reaches beta; credits counted but not charged                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| R8                 | M16, M19                                                                                                                                                                                                                                                                                                                                                                                                    | `guide`, `writers`, `guide.writes`, `guide.chains`, `guide.proactive` and `deepLinks.<area>` on for each persona; `ai.credits.visible` and `ai.credits.charge` on; packs public; `workspace.dailyPlan` (with a 10% holdout for 4 weeks), `workspace.skillChecks`, `workspace.reminders`, `workspace.adaptiveLayout`; `careerPaths.plan`; `translate.profiles` ("Read in English" on profiles, with stage-5 Phase 5.7b), once AI-D26 allows and only while `englishPivots` is on; `i18n.notifications` in each language once approved                                                                                                                                                                                                                                                                                                    |
| R9                 | M13; Stage 6 Phases 6.7, 6.8 and 6.9b; Stage 2 Phases 2.5 and 2.6 with the console's Connected agents tab, then 2.9; Stage 3 Phases 3.2 and 3.7 to 3.9; Stage 8 Phases 8.7 and 8.10                                                                                                                                                                                                                         | `connectedAgents`: staff, beta, on; `webmcp` once browsers ship it; `voice.commands`, `voice.replies`, `voice.practice`; `matching.explainer` (Stage 3 Phase 3.7) and its plan line; `matching.meaningParts` and `matching.fresherSignals` (each with the owner's OK); `ranking.ltr`; `translate.content`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| R10                | M18; Stage 7; Phase 6.6b after Phase 7.1; wave 1b of Stage 8                                                                                                                                                                                                                                                                                                                                                | `guide.staff`, then the copilot's actions; for each staff surface, `searchGateway.<surface>` with meaning off, then `meaningSearch.staff_<kind>`; `workspace.staff` (Phase 7.9): a pilot group of staff, then all staff; `helpdesk.assist`; `moderation.flags`; `metrics.ask`; `matching.assistedHiring` (shadow first); `staff.verificationPrecheck` (with the owner's OK); `voice.search.staff.<table>`; `i18n.<area>` for the staff areas, unless the owner declines wave 1b                                                                                                                                                                                                                                                                                                                                                         |
| Before 13 May 2027 | M22; every `ai-*` notice text approved in English and the 22 Eighth Schedule languages (`NoticeText`), with `ai.notices` pointing at them                                                                                                                                                                                                                                                                   | the legal hold's writes, as AI-D25 decides                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Later              | Stage 8 waves 2 and 3, and Phase 8.8 once the owner decides                                                                                                                                                                                                                                                                                                                                                 | `i18n.<area>` per language, each only once its strings are approved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

## 5. Environment, configuration and secrets

### 5.1 Environment variables (configmap and `infra/docker/.env`)

| Name                                                                    | Where                  | Default                                                                                                                        | Used for                                                                                  |
| ----------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `EMBEDDER_URL`                                                          | backend                | `http://embedder:8080`                                                                                                         | the embedder (meaning plan); unset means words only                                       |
| `ASSIST_PORT`                                                           | backend                | `5001`                                                                                                                         | the act-as listener, bound to `127.0.0.1` only (§2.12)                                    |
| `AI_BEDROCK_REGION`                                                     | backend                | `ap-south-1`                                                                                                                   | the source region for Bedrock's India (`in.`) inference profile                           |
| `AI_VERTEX_LOCATION`                                                    | backend                | `asia-south1`                                                                                                                  | the personless standby lane; the résumé parser keeps `VERTEX_AI_LOCATION` (`us-central1`) |
| `VOICE_PORT`, `VOICE_METRICS_PORT`                                      | voice gateway          | `8090`, `9464`                                                                                                                 | the socket server; metrics on their own port, never routed                                |
| `VOICE_ALLOWED_ORIGINS`                                                 | voice gateway          | `https://hireadda.in,https://www.hireadda.in`                                                                                  | the Origin check on the upgrade, and CORS for `POST /voice/once`                          |
| `VOICE_BACKEND_URL`                                                     | voice gateway          | `http://backend:5000/api/v1`                                                                                                   | the cluster-only understanding and session-summary routes (§2.5)                          |
| `EMBEDDER_MODELS`, `EMBEDDER_QUERY_THREADS`, `EMBEDDER_PASSAGE_THREADS` | embedder               | `e5-small-q8`, `1`, `1`                                                                                                        | models loaded side by side, and the two lanes                                             |
| `BEHAVIOR_CONSUMER_GROUP`, `BEHAVIOR_BATCH_SIZE`                        | stream worker          | `ha-behavior-v1`, `500`                                                                                                        | the behaviour consumer                                                                    |
| `OAUTH_ISSUER`, `MCP_RESOURCE_URI`                                      | website, backend       | `https://hireadda.in`, `https://api.hireadda.in/mcp`                                                                           | OAuth metadata, and the tokens' audience                                                  |
| `ASSIST_STREAM_HEADERS_TIMEOUT_MS`                                      | website                | `10000`                                                                                                                        | how long the stream route (and the guest assistant's JSON route) waits for headers        |
| `AI_EVAL_NIGHTLY`                                                       | backend (staging only) | unset                                                                                                                          | turns on the nightly evaluation runs                                                      |
| `LEGAL_HOLD_PUBLIC_KEY`                                                 | backend                | unset until the AI-D38 purge ships (the `registration` and `user_consent` copies) or AI-D25 is answered, whichever comes first | seals legal-hold records; a public key, so it isn't a secret                              |

- **Which vector field serves** is code, not an environment variable: `MEANING_FIELDS` (`intelligence/search/meaning-fields.ts`, a list of `{ field, model, dims }`) says which `knn_vector` fields the index bodies have and which model fills each; a deploy adds or removes one and rebuilds. `ai.meaning.serving` (§5.3) picks one listed field per surface, and question vectors use that field's model. The zero-downtime switch is a five-step runbook: add `meaning_v2` to the list, fill it, shadow it, flip `serving` (the console refuses until it is at least 99% filled and its question-vector warm-up has finished), then remove `meaning_v1`. A serving field that isn't listed or filled answers words-only (a test). There is no `MEANING_MODEL` variable.
- The voice socket's address is built from the existing `NEXT_PUBLIC_SOCKET_URL`, so no new public variable is needed.

### 5.2 Secrets (sealed secret made with `kubeseal --raw`, and `infra/docker/.env`; never printed)

| Name                                                 | Held by                | Notes                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VOICE_TICKET_SECRET`                                | backend, voice gateway | at least 32 random bytes; signs and checks voice tickets, and signs the gateway's calls to the cluster-only voice routes. Its own value, never derived from `JWT_SECRET`, because the gateway must never hold `JWT_SECRET`                                                                                                                                   |
| `CACHE_REDIS_URL`                                    | backend                | the cache Redis, with its password; unset means small caches in each process. The voice gateway never gets it: its tickets, speak ids, settings and counters live in the queue Redis                                                                                                                                                                         |
| `BEDROCK_ACCESS_KEY_ID`, `BEDROCK_SECRET_ACCESS_KEY` | backend                | an IAM user allowed only `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on the India profile. Deliberately not `AWS_*`, so no other AWS SDK client (the R2 client among them) picks them up                                                                                                                                               |
| `ANTHROPIC_API_KEY`                                  | backend                | optional; the `anthropic` adapter stays off unless the owner chooses it, and then takes personless work only                                                                                                                                                                                                                                                 |
| `SARVAM_API_KEY`, `DEEPGRAM_API_KEY`                 | voice gateway only     | the speech vendors                                                                                                                                                                                                                                                                                                                                           |
| `LEGAL_HOLD_SUBJECT_KEY`                             | backend                | at least 32 random bytes; keys `LegalHold.subjectKey` (an HMAC-SHA256 of the account id), so a lawful request in any later month finds a person's holds. Its own value, never `ingest/privacy`'s monthly salt, and never rotated without re-keying the existing rows. Test: a hold written in one month is found by a lawful-request lookup in a later month |

No new secret is needed for act-as tokens (their key is derived from `JWT_SECRET` under the label `assist-act:v1`, as socket tickets use `socket-ticket:v1`), for the gateway's signed search cursors (`search-cursor:v1`, §2.3) or for the per-mobile free-credit claims (`ai-free-mobile:v1`, §1.3). Existing secrets reused: `JWT_SECRET` (those derivations; never mounted in the voice gateway), `FIELD_ENCRYPTION_KEY*` (the encrypted columns), `INGEST_IP_HASH_SECRET` (guest keys and address hashes, through `hashIp`), `BFF_SECRET` (the website's own calls, the feeds and the stream route; never act-as, never the gateway) and `CF_TURNSTILE_SECRET_KEY`. The Redis password stays as it is. The legal hold's private key never enters the cluster.

### 5.3 SystemConfig keys

Each value is JSON, read through a cache of 30 to 60 seconds; every write goes through the AI console and is audited as `AI_SETTINGS_UPDATED`. Kill switches are also mirrored to the queue Redis (§5.4), and `ai.voice` to `voice:config` for the gateway. The defaults are the plan's.

| Key                | Holds                                                                                                                                                                                                                                                                         | Defaults                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ai.switches`      | each switch's state, languages, beta targeting and holdout: `{ state, locales?, beta?: { percent?, accountIds?, planCodes?, roles?, teamRoles?, locales? }, holdout?: { percent, salt, from, to } }`                                                                          | all `off`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ai.models`        | the model for each lane, with its standby: `{ route, fast, reason, long }`, each `{ primary, standby? }`                                                                                                                                                                      | `route` and `fast`: `bedrock:in.anthropic.claude-haiku-5-5` with thinking off and effort low, standby `bedrock:in.anthropic.claude-haiku-4-5`; `reason`: `bedrock:in.anthropic.claude-sonnet-5` with adaptive thinking at effort low or medium, never shown; `long`: Sonnet 5 (Opus 5 for staff background work if the bake-off justifies it). Only models with an `in.` profile; a newer model is a configuration change once AWS adds one                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ai.providers`     | each provider's switch, region and residency                                                                                                                                                                                                                                  | `bedrock`: on, `ap-south-1`, India, data retention `none`; `vertex`: personless work only (public help questions, lexicon drafts) unless Single Zone Provisioned Throughput is bought for `gemini-3.5-flash`, `gemini-3.5-flash-lite` or `gemini-2.5-flash`; `anthropic`: off                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `ai.prices`        | paise per million input, cached-input and output tokens per model; speech per minute; text-to-speech per 1,000 characters; the rupee rate used                                                                                                                                | from the providers' price pages at the bake-off; Sarvam speech ₹0.58 a minute with GST, billed per second sent; Bulbul v4 Flash ₹2.36 per 1,000 characters with GST                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ai.costs`         | credits per class (03-monetization §3) and per feature                                                                                                                                                                                                                        | Quick 1; Draft 3; Practice round 3; spoken practice +2 a minute of answers; Reasoning turn 15; Bulk 15 per 5 records; Chain the sum of its steps; premium voice reply 1 per started 100 characters. Features: `interview_kit` Draft; `interview_probes`, the career-path plan, `explain_applicant`, the written metrics answer Quick; `practice_negotiation` Practice (+2 a minute spoken); `company_profile` Draft; `safety_check`, `compare_offer` and Speak your profile free                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ai.allowances`    | the free monthly allowances (IST months) and what they buy                                                                                                                                                                                                                    | free candidate 30 (Quick, Draft and Practice); employer with no plan 20 per company, counted on the owner's billing account (job-description drafts, interview kits, company profile drafts, Quick answers), none for a listed vendor without Vendor Connect; EMP_FREE's 40 is a ₹0 plan's resource granted once and metered as FREE_ALLOWANCE; free candidates' typed practice rounds a month (03-monetization §4.1); every free credit needs a verified mobile number, one claim per number (§1.3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ai.budgets`       | the spend pools (AI-D23) and per-person caps                                                                                                                                                                                                                                  | pools per IST day: paid ₹2,000, free ₹500, guest ₹300, voice ₹300; staff ₹5,000 a month; alert at 80%; free allowances and ₹0-plan credits at most a quarter of the paid pool a day; reasoning turns a day: 20 per candidate, 100 per employer seat; Guide writes 30 a day per person; AI-made applications 10 an IST day per person across the Guide, every grant and the apply queue (AI-D40); staff actions 100 a day; staff second approval past ₹2,000 or 5 records, counted per target (per order for refunds) over a rolling 24 hours, across all staff and across a chain, and past a staff member's own ₹20,000 of grants, credit adjustments and refunds over a rolling 24 hours (AI-D15); unlimited offers' fair-use cap 1,000 credits a day per company unless the offer sets its own (`CustomPlanOffer.aiFairUseDailyCap`; owner confirms with AI-D9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `ai.limits`        | rate and size limits                                                                                                                                                                                                                                                          | Guide 6 interactions a minute (follow-ups don't count) and 300 a day (at most 50 model-backed a day on free accounts, with a verified mobile number); act-as tool calls 60 a minute; guests 10 questions a session, 30 a day, Turnstile after 3; metered allowance 20 new CV-database results and credit allowance 10 per conversation; voice: 15 s per search (45 s with "More time to speak"), 60 s per turn, screening answer or profile answer (90 s with "More time to speak"), 90 s per practice answer, 300 s a day free, 1,800 s paid and 1,800 s for staff, guests 5 searches a day per guest id and per address and 20 per /64, guest audio 18,000 s a day in all, one profile session a day per person, 3 sockets per address, 15 guest sockets, 40 open sockets on the platform, outbound audio 100 MB in any 5 minutes (a rolling sum; binding); confirmations 10 minutes (24 hours for connected agents; 30 minutes after a staff approval), at most 25 records (10 for staff); undo window 10 minutes, renewed at most 10 times; approval requests 24 hours to decide; translations 10 a day per person; safety checks 10 a day per guest address and 20 signed in; parameterised feeds 1 fetch per address and parameter hash per 10 minutes; MCP public tools `match_preview` 10 and `similar_*` 30 a minute per address; each connected-agent grant 25 stage moves and 100 new CV results a day (the person may set them lower, `ConnectedAgent.dailyCaps`); learning-to-rank features on every SEARCH row up to 5,000 searches a day, then a stable 1-in-4 sample by search id; the signed-out meaning budget counts every meaning query, cached or not |
| `ai.meaning`       | meaning search's serving field, thresholds and window                                                                                                                                                                                                                         | `serving`: the `MEANING_FIELDS` entry per surface (`meaning_v1`); per-surface floors and strong thresholds; at most half a page meaning-only; `window` 200 (one merge window per search); RRF k 60; question timeout 300 ms (the embedder's lane); `queryTimeoutMs` 150 (the k-NN query's own); breaker per index: 5 failures in 30 seconds open it for 60 seconds; question vectors fp16, kept 7 days, at most 64 MB                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ai.understanding` | sentence understanding                                                                                                                                                                                                                                                        | minimum confidence 0.7; fast-lane budget 2,500 ms (never on the voice results' path); cache 7 days; `agentFastLane` off: agents get rules only (stage-1 Phase 1.6, AI-D42)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ai.voice`         | speech routing and timing, mirrored to `voice:config`                                                                                                                                                                                                                         | per language: Sarvam then Deepgram India (Flux for en, hi and Hinglish; Nova-3 for ta, bn, mr, te, kn); on-device for desktop Chrome `hi-IN` and `en-US`; first partial within 800 ms of the first speech frame (else `notice: slow`); end of speech 350–700 ms, never below the language's measured pause floor; speculative searches at most 2 per utterance after 300 ms stable; cut-off rate alarm at 3%; the outbound budget                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `ai.notices`       | the live `NoticeText` version and text hash for each purpose and language: `ai-guide`, `ai-voice`, `ai-personalisation`, `ai-employer-summaries`, `ai-guest-help` and the guest voice notice, in English and the 22 Eighth Schedule languages (each language its own version) | the six help languages first; the rest machine-drafted and checked by a native reviewer, all before 13 May 2027                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ai.retention`     | the in-use periods of §1.13                                                                                                                                                                                                                                                   | conversations 90, 30 and 365 days; interactions and record access 365; previews cleared after 30; deep links 1 day; company-bound rows 30 days after the seat ends; raw behaviour 90 days; summaries 13 months; remembered searches (RECENT and HABIT) 13 months after last use; action-queue items 90 days after the last change; plans and tasks 13 months; rank features 90 days; free-credit claims of deleted accounts 13 months if counsel agrees (AI-D38); integrity flags 2 years after their decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ai.vendors`       | the transfer register: `Array<{ id, vendor, purpose, region, dataKinds, contractDate, settings, enabled }>`, also published as `/legal/ai-vendors`                                                                                                                            | Bedrock (India; retention `none`), Sarvam (India; workspace "No retention" for Model APIs set before the first request, training consent declined), Deepgram (India endpoint; `mip_opt_out=true`): the vendor data settings of AI-D31, re-checked monthly                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

```ts
// The shape of 'ai.switches'
type AiSwitches = Record<
  string,
  {
    state: SwitchState;
    // the languages it is on in; flagFor reads the subject's language: User.locale (or the
    // ha_lang cookie for guests) for i18n.*, the answer language for guide.<persona>, the
    // voice language for voice.*; before R6 brings the language switch, i18n.voice reads
    // the voice language too (stage-8 Phase 8.2a). The console refuses a locale whose
    // Phase 8.2a keys aren't all APPROVED
    locales?: LocaleCode[];
    beta?: {
      percent?: number; // a stable hash of the account id
      accountIds?: string[];
      planCodes?: string[];
      roles?: string[];
      teamRoles?: string[];
      locales?: LocaleCode[]; // never a language whose strings aren't approved
    };
    // a share of the people the switch would reach is kept on today's behaviour; the
    // arm is hash(userId + salt), worked out at analysis time; exposure is a daily count
    // per arm with no ids (§2.6)
    holdout?: { percent: number; salt: string; from: string; to: string };
  }
>;
```

### 5.4 Switches

AI switches live in `ai.switches` in SystemConfig, set only through the AI console (audited) and read through a cache of 30 to 60 seconds. Firebase Remote Config isn't used for them, for four reasons. The app only reads Remote Config (`routes/feature-flag.routes.ts` has no write route), so a flip made there never reaches our audit trail. A switch needs targeting data (`beta`, `holdout`) that a flat Remote Config value can't hold. Remote Config keys may contain only letters, digits and underscores, starting with a letter or an underscore, so names like `meaningSearch.cv_search` aren't valid there. And its reads are cached 60 seconds in each pod and 60 seconds in Redis, so a flip can take about two minutes.

**Kill switches** are different: `ai.noModelMode`, one per vendor, one per model-backed feature (among them `meaningEmbed`, `englishPivots`, `agentMode`, each `agentTools.<tool>` and `searchGateway.agent_search`), and the spend pauses. The console writes them to SystemConfig and also to the queue Redis hash `ai:kill`, which every AI call reads (one `HGETALL`, no local cache), and announces each flip on the Redis channel `ai:kill`. They take effect within 5 seconds on every pod; the voice gateway reads `ai:kill` at each session start and provider switch. `flagFor(subject, name)` reads `ai.switches`; `GET /me/ai` and the manifest return the switches already worked out for the person, so the browser never evaluates targeting.

Switch names (each named in its phase; the rollback of a phase is its switch):

- **Search:** `meaningEmbed` (embedding runs; a kill switch), `meaningSearch.<surface>`, `meaningSearch.staff_<kind>`, `understanding.<surface>`, `searchGateway.<surface>`, `lexicon`, `englishPivots` (the English pivots, model-backed; a kill switch), `palette.meaning`.
- **Agents and public help:** `agentPassages`, `agentMeaning`, `agentMode`, `agentTools.<tool>` (each MCP tool on its own, with a kill switch), `connectedAgents`, `guide.guest`, `safety.check`, `webmcp`.
- **Recommendations, matching and alerts:** `matching.meaningRecall`, `matching.employerRecall`, `matching.meaningParts`, `matching.explainer`, `matching.fresherSignals`, `matching.vendorFit`, `matching.assistedHiring`, `similar.<surface>`, `suggest.concepts`, `suggest.related`, `suggest.profile`, `ranking.ltr`, `alerts.likeThis`, `alerts.sentence`, `alerts.talentMeaning`, `alerts.vendor`, `careerPaths`, `careerPaths.plan`, `topChoice`.
- **Behaviour and the workspace:** `behavior.capture`, `workspace`, `workspace.habits`, `workspace.actionQueue`, `workspace.smartDigest`, `workspace.queryMemory`, `workspace.palette`, `workspace.frequentNav`, `workspace.dailyPlan`, `workspace.skillChecks`, `workspace.reminders`, `workspace.teamTimes`, `workspace.adaptiveLayout`, `workspace.staff` (staff dashboards, Stage 7 Phase 7.9).
- **The Guide:** `guide`, `guide.<persona>`, `guide.writes` (the write, spend and destructive tools for people; staff writes follow `guide.staff` and `ai.copilot.actions`), `guide.chains`, `guide.proactive` (the proactive help chip, which carries its holdout), `guide.staff`, `writers`, `deepLinks.<area>`.
- **Voice:** `voice.search.<surface>`, `voice.guestHelp`, `voice.screening`, `voice.commands`, `voice.practice`, `voice.replies`, `voice.profile`.
- **Staff:** `helpdesk.assist`, `moderation.flags`, `metrics.ask` (staff and the CV Enterprise employer question alike), `staff.verificationPrecheck`.
- **Team and money:** `team.jobAccess`, `team.publishApproval`, `team.aiPolicy`, `ai.credits.visible`, `ai.credits.charge`, `ai.settings.visible`.
- **Languages:** `i18n.<area>` (one per area of Stage 8, among them `i18n.voice`, `i18n.assist`, `i18n.shells`, `i18n.public` and `i18n.notifications`, each turned on per language, through its `locales`, only once its strings are approved), `translate.content`, `translate.answers`, `translate.profiles` ("Read in English" on profiles; only while `englishPivots` is on and AI-D26 allows).

The provider for each lane and the spend pools are settings (`ai.models`, `ai.budgets`), not switches.

### 5.5 Redis keys

| Key                                                                                                                                                                                                                                                                                                                                                                                                       | Redis | Expiry                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qv:<model>:pub:<sha1>` (question vectors of public-surface text: job, company and help searches, agent questions)                                                                                                                                                                                                                                                                                        | cache | 7 days; fp16 bytes (768 dimensions = 1.5 KB); all `qv:` keys within 64 MB (LRU); never logged; the old model's keys deleted after a switch                                                                                                                                                                                                                                                                                                                                  |
| `qv:<model>:co:<companyId>:<sha1>` (CV search, applicants, vendor lists), `qv:<model>:u:<userId>:<sha1>` (staff and other private surfaces)                                                                                                                                                                                                                                                               | cache | 7 days; emails, phone numbers, ids and single name tokens are never embedded                                                                                                                                                                                                                                                                                                                                                                                                |
| `und:<surface>:<lang>:<mode>:<sha1>` (understanding on public surfaces); on private surfaces (`cv_search`, `applicants`, `job_board`, `marketplace`, the staff kinds) `und:<surface>:<lang>:<mode>:co:<companyId>:<sha1>` for seats and `und:<surface>:<lang>:<mode>:u:<userId>:<sha1>` for staff, as the question vectors are kept apart; never for `candidate.profile` answers, which are personal      | cache | 7 days. Test: a seat of company B can't tell whether company A typed the same sentence (no answer comes back already refined)                                                                                                                                                                                                                                                                                                                                               |
| `ans:<lang>:<audience>:<contentVersion>:<hash of the whole normalised question>` (guest help answers; audience all, candidate, employer or vendor; only answers whose whole question fits the embedder's 64-token cut and passed the injection scanner and the secrets scrubber)                                                                                                                          | cache | until the content changes                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `srch:g:<filterHash>` (a guest's `GET /search` answer), `srch:r:<filterHash>` (a server render's answer: shared only among `render` subjects, whose page cap differs, and never read for guests or signed-in subjects), `srch:s:<policyFingerprint>:<filterHash>` and, when the answer carries per-person data (match scores, applied or saved marks), `srch:s:<policyFingerprint>:<filterHash>:<userId>` | cache | as `GET /jobs` today (tagged, dropped by the job-change tags). The policy fingerprint is a hash of `compile(subject, kind, 'discover')`'s filter, fields, mask and meter plus the plan features those fields need; only guests share entries, and renders with renders. Tests: seats of two companies never share an entry, nor do a free and a Premium candidate; a guest never gets a render entry (past the guest cap of 30), and a render never gets a guest-capped one |
| `sum:<companyId>:<seatPermHash>:<candidateId>:<jobId\|->:<profileVersion>:<consentVersion>` (AI summaries)                                                                                                                                                                                                                                                                                                | cache | 24 hours; deleted on a profile change, a consent withdrawal, anonymity turned on or a deletion request                                                                                                                                                                                                                                                                                                                                                                      |
| `guide:state:<conversationId>`, `guide:turn:<turnId>`                                                                                                                                                                                                                                                                                                                                                     | cache | 24 hours; 60 seconds after the last event                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `guide:manifest:<sessionId>:<fingerprint>`                                                                                                                                                                                                                                                                                                                                                                | cache | 10 minutes; no invalidation hooks: a change of any input changes the fingerprint (§2.4)                                                                                                                                                                                                                                                                                                                                                                                     |
| `beh:f:<userId>:<companyId\|p>` (behaviour features, with the Frequent group's four and the date they were computed, `frequent` and `frequentAt`), `streak:<userId>`                                                                                                                                                                                                                                      | cache | 30 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ws:<userId>:<companyId\|p>` (the workspace answer)                                                                                                                                                                                                                                                                                                                                                       | cache | 60 seconds; `ws:<userId>:*` deleted when team permissions, job access, plan, seat status or consent change                                                                                                                                                                                                                                                                                                                                                                  |
| `feed:<parameterHash>` (parameterised feeds), `mcp:mp:<criteriaHash>` (`match_preview`)                                                                                                                                                                                                                                                                                                                   | cache | 10 minutes (LRU)                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ai:switches`                                                                                                                                                                                                                                                                                                                                                                                             | cache | 30 to 60 seconds                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `ai:kill` (hash of kill switches), `voice:config` (the gateway's settings and the load-shedding step)                                                                                                                                                                                                                                                                                                     | queue | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ai:exp:<switch>:<arm>:<IST date>` (a holdout's exposure, counted per arm without ids; Stage 4 Phase 4.10)                                                                                                                                                                                                                                                                                                | queue | 40 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ai:spend:<pool>:<IST date>` (paid, free, guest, voice), `ai:spend:paid_free:<IST date>`, `ai:spend:staff:<YYYY-MM>`, `ai:spend:u:<userId>:<IST date>`                                                                                                                                                                                                                                                    | queue | 2 days; 2 days; 40 days; 2 days                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ai:free:net:<prefix>:<IST date of sign-up>` (accounts made on one network on one day share a free budget)                                                                                                                                                                                                                                                                                                | queue | 40 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `ai:seat:<userId>:<IST date>`, `ai:reason:<userId>:<IST date>`, `ai:company:<companyId>:<IST date>`, `ai:apply:<userId>:<IST date>` (AI-made applications, AI-D40), `ai:grant:<grantId>:<kind>:<IST date>` (a connected-agent grant's stage moves and new CV results, §1.8), `ai:staffact:<adminId>:<IST date>` (a staff member's 100 actions a day)                                                      | queue | 2 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ai:staffsum:<target>` (the target account, or the order for refunds, whichever staff member acts; a sorted set of the last 24 hours' amounts and record counts)                                                                                                                                                                                                                                          | queue | 2 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ai:staffval:<adminId>` (one staff member's grants, credit adjustments and refunds, whatever the target; a sorted set of the last 24 hours' values, checked against the member budget)                                                                                                                                                                                                                    | queue | 2 days                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `assist:jti:<jti>`, `assist:confirm:<confirmationId>`                                                                                                                                                                                                                                                                                                                                                     | queue | 120 seconds; 15 minutes                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `feedwatch:<ipHash>:<parameterHash>` (`feedWatchLimiter`)                                                                                                                                                                                                                                                                                                                                                 | queue | 10 minutes                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `beh:daily:last` (the behaviour summary job's marker)                                                                                                                                                                                                                                                                                                                                                     | queue | none                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `search:history:<userId>:<companyId>` (the CV search's "Recent searches", a sorted set; today `search:history:<userId>`)                                                                                                                                                                                                                                                                                  | queue | as today; a company's list is deleted at once when the seat ends (§1.13)                                                                                                                                                                                                                                                                                                                                                                                                    |
| `voice:ticket:<jti>`, `voice:resume:<token>`, `voice:live:<subject>`                                                                                                                                                                                                                                                                                                                                      | queue | 60 seconds; 30 seconds; 90 seconds, renewed                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `voice:sec:<subject>:<IST date>`, `voice:guest:<guestId>:<IST date>`, `voice:addr:<ipHash>:<IST date>`, `voice:net64:<prefixHash>:<IST date>`, `voice:profile:<userId>:<IST date>` (one profile session a day), `voice:guestsec:<IST date>` (guest audio seconds, at most 18,000 a day)                                                                                                                   | queue | 2 days; like the other keys, they fail closed                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `voice:sockets`, `voice:sockets:guest`, `voice:sockets:addr:<ipHash>` (sorted sets of live sessions, each member refreshed every 10 seconds by its gateway copy)                                                                                                                                                                                                                                          | queue | a member not refreshed for 30 seconds no longer counts, so a dead copy's sockets stop counting within 30 seconds                                                                                                                                                                                                                                                                                                                                                            |
| `voice:out:<minute>` (bytes sent to providers that minute; the budget is the sum of the last five), `voice:sarvam:new:<minute>`, `voice:cooldown:<provider>`                                                                                                                                                                                                                                              | queue | 10 minutes; 2 minutes; 60 seconds                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `voice:say:<sayId>`, `voice:usage:<sessionId>`                                                                                                                                                                                                                                                                                                                                                            | queue | 120 seconds; 1 day                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `ai:paused:<userId>`                                                                                                                                                                                                                                                                                                                                                                                      | queue | 1 hour                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `lock:ai-credit:<billingUserId>`                                                                                                                                                                                                                                                                                                                                                                          | queue | 10 seconds                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

If the queue Redis can't be reached, every key above marked "queue" is treated as at its cap: paid and outside-money work stops, voice opens no new socket, and free no-model features continue. Deep-link state isn't in Redis: it is `AiDeepLink` in Postgres (§1.6).

### 5.6 Kafka, queues and scheduled jobs

- **Kafka:** a topic list of its own (`IntelligenceTopics`), not `ConsolidatedTopics`, because the backend's consumer subscribes to every `ConsolidatedTopics` topic:
  - `ha.behavior`: keyed by user id, kept 7 days, read by the stream worker's group (`ha-behavior-v1`).
  - `ha.behavior.dlq`: the behaviour stream's own dead letters, counted and kept 7 days. They are never replayed and never sent to `hire-adda.dlq`, whose consumer alerts staff.
  - `ha.ai`: AI usage and tool events, kept 7 days.
  - They are sent by their own producer (`intelligence/behavior/producer.ts`), never through `publishEvent()`, so they never reach the replay store. `NOT_KEPT` also lists every `behavior.*` and `ai.*` type, and a test fails if one reaches `KafkaEvent`.
  - The `APPLICATION_STATUS_CHANGED` payloads (four `publishEvent` calls in `job.service.ts`, and the new bulk route) gain `actorUserId` and `companyId`. The schemas use `.passthrough()`, so this is additive; the stream worker makes `pipeline_moved` only for the actor, with that person's consent.
- **Why embedding doesn't use Kafka:** a record's embedding follows the search-sync queue (Postgres triggers, `SearchSyncQueue`, then the BullMQ `search-embed` queue), because it must stay in step with the privacy-ordered index sync (a deletion is never overtaken by an embed), it needs one note per record with retries per record, and its input is always the current row, so a 7-day log adds nothing. Behaviour events use Kafka because they are a high-volume stream with more than one reader (the stream worker now, an analytics store later) and must never touch Postgres on the request path.
- **BullMQ queues:** `search-embed` (meaning plan); `ai-long` (long-lane jobs and verification pre-checks, concurrency 1, on the worker leader); `ai-maintenance` (deletions after a consent withdrawal, a seat ending or an erasure, and the removal of a candidate's AI copies held by others). `WORKER_COUNT` in the worker-leader test (28 today) goes up by the number of workers added.
- **Scheduled jobs** (`scheduleRecurring`, patterns in UTC), placed on minutes no current job uses; check again against the scheduler list when each is built:

| Job                      | Pattern (UTC)                                                  | IST                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `behavior-partitions`    | `45 18 * * *`                                                  | 00:15                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `meaning-sweep`          | `0 20 * * *`                                                   | 01:30: embeds what changed, never a non-live or deletion-requested account, and deletes orphan vectors and the `job` rows of jobs closed or removed more than 30 days ago                                                                                                                                                                                                                                                                                                                                       |
| `behavior-daily`         | `35 20 * * *`                                                  | 02:05: upserts only the IST days touched since its marker; never truncates                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `habit-miner`            | `0 21 * * *`                                                   | 02:30                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `lexicon-rebuild`        | `15 21 * * *`                                                  | 02:45: rebuilds the lexicon index, then its re-tag step notes the records holding any form of a changed term, in batches of 500, at most 20,000 a night (Stage 1 Phase 1.5)                                                                                                                                                                                                                                                                                                                                     |
| `ai-retention-sweep`     | `40 21 * * *`                                                  | 03:10, by the periods of §1.13 and `ai.retention`: `BehaviorDaily` past 13 months; RECENT and HABIT `QueryMemory` by `lastUsedAt` past 13 months; `ActionQueueItem` by `updatedAt` past 90 days; `WeeklyPlan` and `DailyPlanTask` past 13 months; company-bound rows 30 days after the seat's `revokedAt`; `SearchEvent.rankFeatures` past 90 days; `AiFreeCreditClaim` rows with no account past 13 months; expired `AiDeepLink` rows; decided `IntegrityFlag` rows past 2 years. A retention test covers each |
| `oauth-sweep`            | `50 21 * * *`                                                  | 03:20                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `legal-hold-erase`       | `55 21 * * *`                                                  | 03:25 (from M22)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `action-queue-refresh`   | `5 22 * * *`                                                   | 03:35 (Stage 4 Phase 4.6)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `career-paths-build`     | `20 22 * * *`                                                  | 03:50 (Stage 3 Phase 3.11)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `meaning-warmup`         | `30 22 * * *`                                                  | 04:00                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `daily-plan-build`       | `30 23 * * *`                                                  | 05:00                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `account-deletion-purge` | a free nightly minute, chosen when built                       | nightly, only if AI-D38 chooses the automatic purge: accounts 30 days past `deletionRequestedAt` go through the existing admin deletion path, after M26 keeps billing records, keeping GST invoices, audit entries and the legal hold (whose registration and consent copies are written before the delete; Stage 0 Phase 0.0 item 6)                                                                                                                                                                           |
| `rules-notice`           | a free daily minute, chosen when built                         | daily: sends the rules notice (Stage 0 Phase 0.7; 02-security §10) in the app and by email to active accounts not told in the current three-month window, in its own notification category, never twice in one window                                                                                                                                                                                                                                                                                           |
| `digest-next-steps`      | in the digest stagger, just before `digest-saved-jobs-closing` | the smart digest's two categories: `next_steps_candidate` (candidates, weekly; on its days it replaces `saved_jobs_closing`) and `next_steps_employer` (employer seats, daily; on its days it replaces `applications_awaiting`), inside the shared cap of 2 a day per audience (Stage 4 Phase 4.6)                                                                                                                                                                                                              |
| `digest-vendor-matches`  | a daily tick in the digest stagger                             | vendor alerts (category `vendor_matches`, weekly by default; Stage 3 Phase 3.5)                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `behavior-abandoned`     | `8-59/10 * * * *`                                              | every 10 minutes: derives `application_abandoned` (Stage 4 Phase 4.1)                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `plan-reminders`         | `1-59/15 * * * *`                                              | every 15 minutes: fresher plan reminders whose time fell in the last 15 minutes, unless the plan was opened that IST day; paused after two ignored in a row (Stage 4 Phase 4.7)                                                                                                                                                                                                                                                                                                                                 |
| `ai-credit-sweep`        | `*/5 * * * *`                                                  | every 5 minutes: stale reservations, expired confirmations (an AWAITING_APPROVAL card only once its approval request's 24 hours have passed), premium replies' usage                                                                                                                                                                                                                                                                                                                                            |
| `ai-approval-expiry`     | `10 * * * *`                                                   | every hour: approval requests past their 24 hours expire together with their cards                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `ai-admin-log-reconcile` | `22 * * * *`                                                   | every hour: every staff write, spend or destructive tool call has its `AiAdminAction`; a gap raises `AiAdminLogGap` (Stage 7 Phase 7.5)                                                                                                                                                                                                                                                                                                                                                                         |
| `ai-spend-reconcile`     | `52 * * * *`                                                   | every hour: the queue Redis counters into `AiSpendDaily`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

The expected scheduler count goes up by one for each job, in the phase that adds it. Nightly evaluations run on staging only.

## 6. Why some parts look the way they do

Each design point below comes from a fact in today's code (commit 349f9444), so the stage files and this appendix follow it.

1. **Team permissions are default-on keys with revokes** (§1.2). Effective permissions are the preset plus grants minus revokes, then the "seeing comes with doing" pairs, and `ROLE_PRESETS.ADMIN` is every key (`config/team-permissions.ts:145-170`, `:209-224`). New keys in a preset, or "publish implies manage", would give rights back to seats whose owner took them away.
2. **Act-as needs its own listener** (§2.12). CSRF is a signed header check on every `/api/v1` write unless the BFF secret matches (`config/csrf.ts:82-96`, `app.ts:679`). `protect` is mounted per router. `ddosProtection` and `accountOrIp` key by address, so loopback calls would share one bucket (`middleware/ddos-protection.ts`, `middleware/rate-limit.ts:46-59`). The website's server mark lifts the guest cap and skips the limiters (`utils/server-render.ts`).
3. **The Guide stream sets `no-transform` and uses its own fetch** (§3.1). Both apps gzip `text/event-stream` unless told not to (`app.ts:505`; Next's `compress: true`), the website reaches the backend through nginx with buffering on and a 60-second read timeout (`infra/k8s/apps/nginx/configmap.yaml`; `BACKEND_INTERNAL_URL`), and `backendFetch` has a 30-second limit and retries (`frontend/src/app/api/auth/_lib/proxy-helpers.ts`).
4. **Credits reserve and settle through a new helper** (§1.3). The engine has no reservations; `releaseResource` isn't idempotent; resources are copied when a plan is bought (`entitlement.service.ts:521-525`, `:673`), so zero amounts would stick and later amounts wouldn't reach current holders. The Enterprise search quota uses "null means unlimited" (`CustomPlanOffer.searchResults`), so copying it would give every existing offer unlimited AI credits.
5. **AI feature lines stay hidden on plan pages until launch** (M6): plan pages list excluded features as muted lines (`frontend/src/components/billing/plan-detail-parts.tsx`).
6. **Encryption and consent reuse what exists** (§0, §1.5): `utils/encryption.ts`, `UserConsent`, `ConsentService` and `/auth/me/consents` (whose schema today drops `version`).
7. **Two names were already taken** (§2.2, §2.3): `GET /search/suggest` (29 categories, cached 600 s) and `format=` on `/.well-known/search` (markdown or json).
8. **Switches live in SystemConfig and kill switches in the queue Redis** (§5.4): Remote Config can't be written or audited from the app, its keys can't hold dots, and its reads are cached about two minutes (`config/feature-flags.ts`).
9. **Behaviour events have their own producer and topics** (§5.6): the consumer subscribes to every `ConsolidatedTopics` topic, and `publishEvent()` stores events in `KafkaEvent` unless `NOT_KEPT` lists them (`services/kafka-replay.service.ts`).
10. **Raw behaviour events need a nightly delete** (§1.9): a monthly partition can only be dropped whole, and a partitioned table's key must include the partition column.
11. **Vendor meaning search compares in memory** (§1.7): there is no vendors index (`constants/index.ts` `ELASTIC_INDICES`).
12. **The MCP resource is a new backend route; the issuer is the website** (§2.8). The API host already routes every path to the backend (`infra/k8s/gateway/routes.yaml`), the session cookies live on `hireadda.in`, MCP 2026-07-28 deprecates dynamic client registration and forbids passing a client's token on, and fetching client metadata is outbound traffic from a server suspended twice for outbound traffic.
13. **Protected fields need their own list** (§2.1): employers see and filter by gender, age and disability today (`services/candidate.service.ts` `ADVANCED_FILTER_KEYS`; `withoutEmployerHiddenFields` doesn't drop them).
14. **AI text routes join `CONTENT_PATH_PATTERNS`** (§2.2): `xssSanitize()` would turn "salary < 20k" into entities before it reached a model (`middleware/xss-sanitize.ts`).
15. **Per-job access is one middleware on every route** (§1.2): the breakdown, coach, close-fits and benchmark routes check only the company today (`recommendation.routes.ts` lines 174 to 267), so a job scope checked only where an application is opened would leak through them.
16. **Applicants are found through the candidates index** (§1.7): the index holds every live account and carries discoverability as a flag (`search-scope.ts` `INDEXED_CANDIDATE`; `candidate-visibility.ts`), so applicants who hid their profile are already in it.
17. **A deletion request must stop discovery itself** (§1.7, §1.13): `requestAccountDeletion` only sets `deletionRequestedAt` (`auth.service.ts:2438`), `LIVE_CANDIDATE` and `INDEXED_CANDIDATE` don't read it, and the User sync trigger doesn't watch it (`20261109200000_search_sync_user_account_state`).
18. **The vendor scope needs its own triggers** (§1.7, M25): `search_sync_company` notes a company's jobs only when `companyName`, `logo`, `industry`, `companyType`, `companySize`, `isVerified`, `claimStatus`, `benefitItems`, `benefits` or `structuredPerks` change (its latest definition is in `20261128130000_benefits_and_job_fields`), while `marketplaceEmployerWhere` also reads `openToVendors`, `integrityStatus`, `mergedIntoId`, the owner and the owner's account state (`vendor.service.ts:1634`).
19. **Search history carries the company inside its hash** (§1.7): its unique key is `(userId, searchType, filtersHash)`, and the CV search's "Recent searches" reads it with no company filter today (`employer/candidates/page.tsx`), so a recruiter who changes companies would see the old company's searches.
20. **Voice, Guide and agent searches get `pageHash = keyHash('')`** (§1.7): `fillSearchPages` gives every row whose `pageHash` is null a public address built from its words, and `NOT_POPULAR_PAGES` already lists `''` (`search-history.service.ts:500`, `:614`).
21. **Stage moves get their own timestamps** (§1.9): `JobApplication` has `viewedAt`, `selectedAt`, `offeredAt` and `hiredAt` but no stage-move time, and `updatedAt` also moves when `rescoreApplications` rewrites `matchScore`.
22. **The smart digest is two categories** (§1.9): each `DIGEST_CATEGORIES` entry has one audience and one default cadence (`digest-policy.service.ts:39`).
23. **The Frequent group's flag joins the UI-preferences schema** (§1.9): `updateUiPreferencesSchema` lists the sidebar's keys and drops any other (`auth.schema.ts:477`).
24. **The admin AI log's before and after come from the executor** (§1.4): `audit/capture.ts` captures one record by id and never a create or a bulk change, and 110 routes write their success entry in the service (`audit(…, { failuresOnly: true })`, as `SUSPEND_USER` does).
25. **Act-as facts are set in `audit/context.ts`** (§1.12): `sealAuditEntry` takes the address, source and location from `currentAuditFacts()` (`services/audit-seal.ts:227`), not from `middleware/audit.ts`.
26. **The gateway's voice routes mount before the API limiter** (§2.2): `app.use('/api', apiLimiter)` keys every API request by account or address and `ddosProtection` by `req.ip` (`app.ts:369`), so every voice user would share the gateway pod's bucket.
27. **Screens get a search limiter of their own, and feeds never send the server mark** (§2.2): `searchLimiter` has no server-render skip (`rate-limit.ts:276`), while the server mark lifts the guest cap and skips `ddosProtection` and the API limiters (`rate-limit.ts:123`, `:144`; `utils/server-render.ts`).
28. **Free employer credits are metered as free** (§1.3): EMP_FREE is granted when an employer registers, before any verification (`grantStarterPlan`), and no phone-number HMAC exists today (`ingest/privacy.ts` hashes addresses with a monthly salt), so the per-number claim needs a stable key of its own.
29. **The credit adjustment is a new route** (§1.3, §2.2): `ResourceLedgerReason.ADMIN_ADJUST` exists but is never written, and the staff entitlement router has only view, grant and revoke (`entitlement.routes.ts`).
30. **Approvals keep no foreign key to their card** (§1.4): cards are swept after 1 year, approvals are kept 8 years with the admin AI log.
31. **Billing records need a migration before any purge** (§1.13, M26): `deleteUser` calls `prisma.user.delete` (`services/admin.service.ts`), and `Invoice`, `Order`, `Payment` and `GstInvoiceRequest` cascade on `userId` (`schema.prisma`), so today a staff deletion also erases the account's GST invoices, orders and payments.
32. **Guest caps need an address key of their own** (§2.2): `ipKeyOf` is an HMAC of the whole address (`community/visitor.ts:45`, through `ingest/privacy.ts`), so a client rotating IPv6 addresses gets fresh counts, and `accountOrIp` uses `ipKeyGenerator`, which groups IPv6 by /56 (`rate-limit.ts:58`). The guard reads Turnstile from the `cf-turnstile-response` header and answers 403 `COMMUNITY_CHECK_NEEDED` or 429 `COMMUNITY_TOO_MANY` (`community/guard.ts`).
33. **The vendor directory needs a live listing** (§2.3): `listPublicVendors` keeps only vendors with an active `feature.vendor_listing` entitlement (`getUsersWithActiveVendorListing`, `vendor.service.ts`), beside `LISTED`.
34. **Offers copy their template's rows as they are** (§1.3, M19): `enterpriseOfferFeatures` copies every template feature row with its own `included` flag (`quote.service.ts:830`), so an offer accepted after M6 holds the `feature.ai_*` rows switched off.
35. **Shortlist and select entries name the candidate** (§1.9, M15): `APPLICATION_SHORTLIST` and `APPLICATION_SELECT` come from the CV search's routes and record the candidate as the entity, with the job only in the request body (`employer.routes.ts`), so the backfill matches them by candidate and job.
36. **One place for each list:** 01-architecture §4 and §5 are summaries; §1 and §2.2 here are the full lists of tables and routes, §1.12 the one list of audit actions, §1.13 the one retention table and §5.4 the one list of switches.

## Sources

- Firebase Remote Config limits (key names): https://firebase.google.com/docs/remote-config/quotas-limits
- PostgreSQL: enum values in a transaction (https://www.postgresql.org/docs/current/sql-altertype.html), partitioning (https://www.postgresql.org/docs/current/ddl-partitioning.html), `DETACH PARTITION … CONCURRENTLY` (https://www.postgresql.org/docs/current/sql-altertable.html)
- MCP authorization, 2026-07-28 (https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and client registration (https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration)
- OAuth: RFC 6749 (https://www.rfc-editor.org/rfc/rfc6749), RFC 7009 revocation (https://www.rfc-editor.org/rfc/rfc7009), RFC 7636 PKCE (https://www.rfc-editor.org/rfc/rfc7636), RFC 8414 server metadata (https://www.rfc-editor.org/rfc/rfc8414), RFC 8707 resource indicators (https://www.rfc-editor.org/rfc/rfc8707), RFC 9207 `iss` in responses (https://www.rfc-editor.org/rfc/rfc9207), RFC 9728 protected resource metadata (https://www.rfc-editor.org/rfc/rfc9728)
- RFC 8785 JSON canonicalization (the confirmation binding): https://www.rfc-editor.org/rfc/rfc8785
- OpenSearch 2.18 nested k-NN (https://docs.opensearch.org/2.18/search-plugins/knn/nested-search-knn/) and the nested-filter bug (https://github.com/opensearch-project/k-NN/issues/2511)
- Amazon Bedrock: India cross-region inference (https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html), data retention (https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), prompt caching (https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html)
- Vertex AI data residency (https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency) and Single Zone Provisioned Throughput (https://docs.cloud.google.com/vertex-ai/generative-ai/docs/provisioned-throughput/szpt)
- Sarvam realtime speech-to-text (https://docs.sarvam.ai/api-reference/speech-to-text/transcribe/realtime/ws.md), pricing (https://docs.sarvam.ai/api-reference-docs/getting-started/pricing), data retention (https://docs.sarvam.ai/api/platform/data-retention), Bulbul v4 Flash (https://www.sarvam.ai/blogs/bulbul-v4-flash/)
- Deepgram regional endpoints (https://developers.deepgram.com/reference/regional-endpoints)
- DPDP Rules 2025 (retention r.8(3), security r.6(1)(e)): https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf
- IT Rules amendment on synthetic content, G.S.R. 120(E) (summary): https://www.nishithdesai.com/research-and-articles/hotline/technology-law-analysis/deepfakes-disclosure-and-due-diligence-unpacking-indias-sgi-amendments-15532
- National Cyber Crime Reporting Portal and the 1930 helpline (the safety check's report links): https://cybercrime.gov.in
- Job-scam checks in the market, apna's "Apna Safety" (Sep 2025): https://www.businesstoday.in/technology/news/story/apnaco-launches-ai-powered-tool-apna-safety-to-curb-job-scams-in-india-during-festive-hiring-495735-2025-09-25
- Company-level AI controls in other hiring systems (the company AI policy): Greenhouse https://support.greenhouse.io/hc/en-us/articles/33043749845403-Greenhouse-AI-features and Workable https://help.workable.com/hc/en-us/articles/23685011706775-Enabling-and-disabling-AI-features
- Interview kits with scorecards (Workable): https://partnerhelp.workable.com/hc/en-us/articles/23859469783191
