# Hire Adda — Super-Admin WhatsApp System Implementation Plan

> **Status:** Planning (scoped June 2026). Enterprise-grade, full-stack, phased.
> **Owner surface:** Super-Admin panel.
> **Transport:** Meta WhatsApp **Cloud API** (Graph API) — the same integration the platform already uses for notifications.
> **Grounding:** This plan was produced from a 6-agent recon of the actual backend, frontend, and K3s infra plus a web-verified WhatsApp Cloud API reference. File paths are real.

---

## 1. Goal & Scope

Build a **full-fledged, one-on-one + broadcast WhatsApp system inside the Super-Admin panel**:

- **Live two-way inbox** — chat 1:1 with **on-platform** users (linked to a `User`) and **off-platform** people (arbitrary phone numbers), with real-time inbound/outbound, media, interactive messages, read receipts.
- **Template management** — sync/create/submit Meta message templates, track approval + quality, send templates, view per-template analytics.
- **Marketing campaigns / bulk** — build a campaign from an audience segment or uploaded list, send an approved template at scale, rate-limited, with per-recipient delivery status and campaign analytics; pause/resume/schedule.
- **Bulk operations** — import contacts, tag/segment, opt-in/opt-out management, exports.
- **Optional open-source "on-the-go" client** — feature-flagged **Chatwoot** bridge so admins can chat from the official Chatwoot mobile apps, with **our backend as the single source of truth**.
- **Enterprise concerns** — opt-in/opt-out compliance, 24-hour window enforcement, quality-rating protection, idempotency/dedup, audit logging, OTel tracing, RBAC + MFA gating, graceful degradation.

**Out of scope (v1):** per-employer/per-company inboxes (this is a **platform-owned** number operated by super-admins), WhatsApp Commerce catalogs, WhatsApp Flows builder (data model leaves room; UI deferred).

---

## 2. Baseline — What Exists Today

| Area                                            | State                                | Reference                                                                                                                                                                       |
| ----------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outbound **template** send                      | ✅ Working                           | `backend/src/services/whatsapp.service.ts` — `sendWhatsAppMessage(to, templateName, lang, components)` on Graph **v17.0**                                                       |
| BullMQ queue + worker                           | ✅ Working                           | `jobs/whatsapp.queue.ts` (attempts 3, expo backoff), `jobs/whatsapp.worker.ts` (concurrency `BULLMQ_WHATSAPP_CONCURRENCY=10`, limiter 20/s, smart 4xx/429/5xx retry, OTel span) |
| 30 code-defined templates                       | ✅ Defined (not all created in Meta) | `templates/whatsapp/index.ts`                                                                                                                                                   |
| Notification dispatch                           | ✅ Working                           | `notification.service.ts#dispatchWhatsApp`, smart targeting via `getWhatsappTarget()`                                                                                           |
| Env config                                      | ⚠️ Partial                           | `META_WHATSAPP_PHONE_ID`, `META_WHATSAPP_TOKEN` (both optional, `config/env.ts:181-186`)                                                                                        |
| User WhatsApp fields                            | ✅                                   | `isWhatsappVerified`, `whatsappNumber`, OTP fields on `User`                                                                                                                    |
| Inbound **webhook**                             | ❌ Missing                           | No `GET/POST /webhooks/whatsapp`, no signature verify, no `hub.challenge`                                                                                                       |
| **Status callbacks**                            | ❌ Missing                           | No sent/delivered/read/failed ingestion                                                                                                                                         |
| **Two-way conversations**                       | ❌ Missing                           | Outbound-only today                                                                                                                                                             |
| **Templates from Meta**                         | ❌ Missing                           | No sync/create/approval/quality tracking                                                                                                                                        |
| **Campaigns / bulk**                            | ❌ Missing                           | Single-recipient only                                                                                                                                                           |
| **Media in/out**                                | ❌ Missing                           | No media handling                                                                                                                                                               |
| `WABA_ID`, `APP_SECRET`, `WEBHOOK_VERIFY_TOKEN` | ❌ Missing                           | Required for webhooks/templates                                                                                                                                                 |

**Net:** a solid outbound-template foundation exists; everything conversational, inbound, template-lifecycle, and campaign-related must be built.

---

## 3. Architecture Overview

```
                          ┌──────────────────────────── Meta WhatsApp Cloud API ───────────────────────────┐
                          │  graph.facebook.com/vXX  ·  Phone Number ID  ·  WABA ID  ·  System-User token   │
                          └───────▲───────────────────────────────────────────────────────────▲────────────┘
        outbound (send)           │                                                            │  inbound + status webhooks
   POST /{PNID}/messages          │                                                            │  POST /api/v1/webhooks/whatsapp
                                  │                                                            │  (X-Hub-Signature-256, raw body)
┌─────────────────────────────────┴───────────────────────  BACKEND POD (existing)  ──────────┴─────────────────────────────┐
│  Express app                                                                                                               │
│   ├─ webhook router (raw body, signature verify, hub.challenge)  ──enqueue──► whatsapp-inbound-queue                       │
│   ├─ super-admin WhatsApp routes (protect + SUPER_ADMIN + MFA + audit)                                                     │
│   └─ services: wa-channel, wa-conversation, wa-message(send), wa-template, wa-campaign, wa-contact, wa-media               │
│                                                                                                                            │
│  BullMQ workers (leader-elected, in-process — worker-leader.ts)                                                            │
│   ├─ whatsapp-queue (existing send)        ├─ whatsapp-inbound-queue (parse/persist/emit)                                  │
│   ├─ whatsapp-campaign-queue (batch send)  └─ whatsapp-status reconciliation (via inbound queue)                           │
│                                                                                                                            │
│  Socket.IO (existing)  ──► room `wa:inbox` (super-admins) + `wa:conv:{id}` (open thread)                                  │
│  Redis (queues, dedup sets, CSW timers)   ·   Postgres (Prisma models)   ·   Cloudflare R2 (media)   ·   OTel/Sentry      │
└────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
        │ optional, feature-flagged
        └─ fan-out worker ──re-POST normalized inbound──► Chatwoot (self-hosted) ──outbound via our send-proxy──┘
```

**Key principle (from open-source recon):** **our backend is the single Meta webhook receiver and single outbound sender (source of truth).** Chatwoot, if enabled, is fed by a fan-out worker and routes its replies back through our send proxy — avoiding duplicate webhooks and split-brain outbound.

---

## 4. Infrastructure Decision — **Reuse the Backend Pod** (definitive)

The recon was conclusive: **no new pod is required.** Workers run **in-process** in the backend pod under Redis **leader-election** (`worker-leader.ts`, lock `ha:worker-leader`). The backend already exposes `/api/v1/webhooks/*` publicly (Razorpay webhook lives there), Socket.IO is initialized with sticky-session ingress, and Redis/Postgres/R2 are cluster services.

| Concern               | Decision                                                                                                                                                                                                                                                                        |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment            | **Extend existing backend Rollout** (2 replicas + HPA max 3). No new Deployment.                                                                                                                                                                                                |
| Webhook ingress       | Reuse `api.hireadda.in/api/v1/webhooks/whatsapp`. **Optional** dedicated ingress rule to exempt the webhook path from the 10 r/s API rate limit + ModSecurity (recommended). `infra/k8s/ingress/ingress.yaml`                                                                   |
| Campaign workers      | **In-process** BullMQ `whatsapp-campaign-queue`, registered in `worker-leader.ts`. Concurrency tuned by config.                                                                                                                                                                 |
| Secrets               | Extend `infra/k8s/security/sealed-secrets/backend-sealed-secret.yaml` via `kubeseal`.                                                                                                                                                                                           |
| Config                | Extend `infra/k8s/apps/backend/configmap.yaml` (batch size, delays, API version, rate caps).                                                                                                                                                                                    |
| ArgoCD                | Auto-syncs on commit to `infra/k8s/apps/backend/*` (App `hire-adda`).                                                                                                                                                                                                           |
| **When to split out** | Only at **Meta Tier 3+ (1,000+ msg/sec)** — you hit Meta's tier/throughput ceiling **long before** pod CPU/RAM. At that point, add a dedicated `whatsapp-worker` Deployment running the same image with a `WORKER_ONLY=true` entrypoint flag. **Designed-for, not needed now.** |

**Load reality:** Meta caps throughput (~80 msg/sec default per number; tiers 250→1k→10k→100k→unlimited unique recipients/24h, per Business Portfolio since Oct 2025). The pod has ~1200m CPU / ~600Mi RAM headroom. **Meta is the bottleneck, not infra.**

---

## 5. Prerequisites (Meta-side — needed before webhook goes live)

These are **operational** steps (super-admin / Meta Business Manager), required in parallel with Phase 0 code:

1. **WhatsApp Business Account (WABA)** + a **Business phone number** (the platform's number). Capture **`WABA_ID`** and confirm the existing **`META_WHATSAPP_PHONE_ID`**.
2. **System User permanent access token** (replace the user token in `META_WHATSAPP_TOKEN`) with `whatsapp_business_messaging` + `whatsapp_business_management` scopes. Long-lived, non-expiring.
3. **App secret** (`META_WHATSAPP_APP_SECRET`) for webhook HMAC validation.
4. **Webhook verify token** (`META_WHATSAPP_WEBHOOK_VERIFY_TOKEN`) — a random secret we choose.
5. **Subscribe the App to the WABA** and set the **callback URL** to `https://api.hireadda.in/api/v1/webhooks/whatsapp`, subscribe to fields: `messages` (covers inbound + statuses).
6. **Pin the Graph API version** (bump from v17.0 → a current stable, e.g. **v21.0+**) via `META_WHATSAPP_API_VERSION`.
7. **Create/approve message templates** in Meta for anything sent outside the 24h window (campaigns, re-engagement). Existing code templates must exist in Meta with matching names.
8. **Business verification** + display name approval (raises tier ceilings + unlocks higher throughput).

> Phase-0 backend code (models, webhook scaffolding, signature verify) can be built and merged **without** live creds; the webhook only activates once 1–6 are in place.

---

## 6. Data Model (Prisma) — `backend/prisma/schema.prisma`

Platform-scoped (super-admin operated). New enums + models. Indexed for inbox + campaign queries.

```prisma
enum WaDirection { INBOUND OUTBOUND }

enum WaMessageStatus { QUEUED SENT DELIVERED READ FAILED }   // monotonic state machine, keyed by WAMID

enum WaMessageType { TEXT IMAGE VIDEO AUDIO DOCUMENT STICKER LOCATION CONTACTS INTERACTIVE BUTTON REACTION TEMPLATE SYSTEM UNSUPPORTED }

enum WaConversationStatus { OPEN PENDING RESOLVED }          // agent workflow, not Meta's CSW
enum WaOptInStatus { UNKNOWN OPTED_IN OPTED_OUT }

enum WaTemplateCategory { MARKETING UTILITY AUTHENTICATION }
enum WaTemplateStatus { LOCAL DRAFT PENDING APPROVED REJECTED PAUSED DISABLED IN_APPEAL }
enum WaTemplateQuality { GREEN YELLOW RED UNKNOWN }

enum WaCampaignStatus { DRAFT SCHEDULED QUEUED RUNNING PAUSED COMPLETED FAILED CANCELLED }
enum WaCampaignRecipientStatus { PENDING SENT DELIVERED READ FAILED SKIPPED }

/// A connected WhatsApp Business number (channel). Usually one, but modelled
/// as many so multiple numbers / a Chatwoot pilot number can coexist.
model WaChannel {
  id                String   @id @default(uuid())
  phoneNumberId     String   @unique           // META_WHATSAPP_PHONE_ID
  wabaId            String
  displayPhone      String                      // E.164 for display
  displayName       String?
  isActive          Boolean  @default(true)
  isDefault         Boolean  @default(false)
  messagingTier     String?                     // 250 | 1K | 10K | 100K | UNLIMITED (from Meta)
  qualityRating     WaTemplateQuality @default(UNKNOWN)
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt
  conversations     WaConversation[]
  messages          WaMessage[]
  campaigns         WaCampaign[]
  @@index([isActive])
}

/// A person we talk to. May be on-platform (userId set) or off-platform.
model WaContact {
  id              String   @id @default(uuid())
  phone           String   @unique             // E.164, normalized
  waId            String?                       // Meta wa_id
  name            String?                       // profile name from inbound, or admin-set
  userId          String?  @unique              // link to platform User (on-platform)
  user            User?    @relation(fields: [userId], references: [id], onDelete: SetNull)
  optInStatus     WaOptInStatus @default(UNKNOWN)
  optInAt         DateTime?
  optInSource     String?                       // form | reply | import | api
  optOutAt        DateTime?
  tags            String[]                      // segmentation
  attributes      Json?                         // arbitrary CRM-ish fields for personalization
  lastInboundAt   DateTime?                     // drives 24h CSW
  lastOutboundAt  DateTime?
  isBlocked       Boolean  @default(false)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  conversations   WaConversation[]
  messages        WaMessage[]
  campaignRecipients WaCampaignRecipient[]
  @@index([userId])
  @@index([optInStatus])
  @@index([lastInboundAt])
  @@index([tags])
}

model WaConversation {
  id              String   @id @default(uuid())
  channelId       String
  channel         WaChannel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  contactId       String
  contact         WaContact @relation(fields: [contactId], references: [id], onDelete: Cascade)
  status          WaConversationStatus @default(OPEN)
  assignedTo      String?                       // super-admin User id
  assignee        User?    @relation("WaAssignee", fields: [assignedTo], references: [id], onDelete: SetNull)
  windowExpiresAt DateTime?                     // lastInboundAt + 24h; null/past => template-only
  unreadCount     Int      @default(0)
  lastMessageAt   DateTime?
  lastMessagePreview String?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  messages        WaMessage[]
  @@unique([channelId, contactId])
  @@index([status])
  @@index([assignedTo])
  @@index([lastMessageAt])
}

model WaMessage {
  id              String   @id @default(uuid())
  wamid           String?  @unique              // Meta message id — dedup + status keying
  channelId       String
  channel         WaChannel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  conversationId  String
  conversation    WaConversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  contactId       String
  contact         WaContact @relation(fields: [contactId], references: [id], onDelete: Cascade)
  direction       WaDirection
  type            WaMessageType
  status          WaMessageStatus @default(QUEUED)
  text            String?                        // body / caption
  payload         Json?                          // full type-specific payload (interactive, location, template vars, etc.)
  mediaId         String?                        // Meta media id (inbound)
  mediaUrl        String?                        // R2 URL after download / for outbound
  mediaMime       String?
  templateName    String?
  contextWamid    String?                        // reply-to (threading)
  errorCode       String?
  errorTitle      String?
  pricingCategory String?                        // marketing|utility|authentication|service (from status webhook)
  sentByUserId    String?                        // which super-admin sent it
  campaignId      String?
  campaign        WaCampaign? @relation(fields: [campaignId], references: [id], onDelete: SetNull)
  sentAt          DateTime?
  deliveredAt     DateTime?
  readAt          DateTime?
  createdAt       DateTime @default(now())
  @@index([conversationId, createdAt])
  @@index([contactId])
  @@index([status])
  @@index([campaignId])
  @@index([direction])
}

/// Mirror of a Meta message template + lifecycle/quality/analytics.
model WaTemplate {
  id              String   @id @default(uuid())
  metaId          String?  @unique              // Meta template id
  name            String
  language        String                         // en_US
  category        WaTemplateCategory
  status          WaTemplateStatus @default(LOCAL)
  quality         WaTemplateQuality @default(UNKNOWN)
  components      Json                           // header/body/footer/buttons definition
  variableSample  Json?                          // example values for preview
  rejectionReason String?
  lastSyncedAt    DateTime?
  createdBy       String?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  campaigns       WaCampaign[]
  @@unique([name, language])
  @@index([status])
  @@index([category])
}

model WaCampaign {
  id              String   @id @default(uuid())
  name            String
  description     String?
  channelId       String
  channel         WaChannel @relation(fields: [channelId], references: [id], onDelete: Cascade)
  templateId      String
  template        WaTemplate @relation(fields: [templateId], references: [id])
  status          WaCampaignStatus @default(DRAFT)
  // Audience
  audienceType    String                         // segment | upload | manual
  audienceFilter  Json?                          // tag/optIn/attribute filter for segment
  variableMapping Json?                          // template var -> contact attribute mapping
  // Scheduling + throttle
  scheduledAt     DateTime?
  batchSize       Int      @default(100)
  throttlePerSec  Int      @default(15)
  // Counters (denormalized for dashboard)
  totalRecipients Int      @default(0)
  sentCount       Int      @default(0)
  deliveredCount  Int      @default(0)
  readCount       Int      @default(0)
  failedCount     Int      @default(0)
  skippedCount    Int      @default(0)
  estimatedCostPaise Int?
  startedAt       DateTime?
  completedAt     DateTime?
  createdBy       String
  creator         User     @relation("WaCampaignCreator", fields: [createdBy], references: [id], onDelete: SetNull)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  recipients      WaCampaignRecipient[]
  messages        WaMessage[]
  @@index([status])
  @@index([scheduledAt])
}

model WaCampaignRecipient {
  id            String   @id @default(uuid())
  campaignId    String
  campaign      WaCampaign @relation(fields: [campaignId], references: [id], onDelete: Cascade)
  contactId     String
  contact       WaContact  @relation(fields: [contactId], references: [id], onDelete: Cascade)
  status        WaCampaignRecipientStatus @default(PENDING)
  wamid         String?                          // resolved message id for status reconciliation
  variables     Json?                            // resolved template variables for this recipient
  errorCode     String?
  sentAt        DateTime?
  createdAt     DateTime @default(now())
  @@unique([campaignId, contactId])
  @@index([campaignId, status])
  @@index([wamid])
}

/// Raw webhook envelope log for replay/debug + at-least-once dedup audit.
model WaWebhookEvent {
  id            String   @id @default(uuid())
  eventType     String                           // message | status | unknown
  wamid         String?
  payload       Json
  signatureOk   Boolean
  processedAt   DateTime?
  createdAt     DateTime @default(now())
  @@index([wamid])
  @@index([createdAt])
}
```

Back-relations to add on existing models: `User { waContact WaContact? · waAssignedConversations WaConversation[] @relation("WaAssignee") · waCampaigns WaCampaign[] @relation("WaCampaignCreator") }`.

**Dedup strategy:** primary inbound/status dedup via a **Redis set** (`wa:seen:wamid`, TTL ~3d) for speed; `WaMessage.wamid @unique` + `WaWebhookEvent` as the durable backstop. Status transitions only move **forward** (QUEUED→SENT→DELIVERED→READ / →FAILED); regressions ignored.

---

## 7. Backend Modules

Folder additions under `backend/src/` (follows the established service/controller/route/schema/jobs convention):

```
services/   whatsapp-channel.service.ts · whatsapp-conversation.service.ts · whatsapp-send.service.ts
            whatsapp-template.service.ts · whatsapp-campaign.service.ts · whatsapp-contact.service.ts
            whatsapp-media.service.ts · whatsapp-webhook.service.ts (parse/normalize)
controllers/whatsapp-webhook.controller.ts · whatsapp-inbox.controller.ts · whatsapp-template.controller.ts
            whatsapp-campaign.controller.ts · whatsapp-contact.controller.ts
routes/     whatsapp-webhook.routes.ts (public) · super-admin-whatsapp.routes.ts (protected)
schemas/    whatsapp.schema.ts (Zod: send, template, campaign, contact, audience)
jobs/       whatsapp-inbound.queue.ts + .worker.ts · whatsapp-campaign.queue.ts + .worker.ts
middleware/ whatsapp-webhook-raw.ts (raw-body + HMAC verify, mirrors razorpay raw-body pattern)
```

### 7.1 Webhook receiver — `whatsapp-webhook.controller.ts` + raw-body middleware

- **GET** `/api/v1/webhooks/whatsapp` → if `hub.verify_token === META_WHATSAPP_WEBHOOK_VERIFY_TOKEN`, respond `200` with raw `hub.challenge`; else `403`.
- **POST** `/api/v1/webhooks/whatsapp` → **raw body** captured (express.raw, like the Razorpay webhook); compute `HMAC-SHA256(rawBody, APP_SECRET)`, **constant-time compare** to `X-Hub-Signature-256`. On mismatch → `401`. On match → persist `WaWebhookEvent`, **enqueue** to `whatsapp-inbound-queue`, respond `200` **immediately** (Meta retries non-200). Mounted **before** the API rate limiter so Meta isn't throttled.

### 7.2 Inbound worker — `whatsapp-inbound.worker.ts`

For each `entry[].changes[].value`:

- **`messages[]`** (inbound): dedup on WAMID (Redis set); upsert `WaContact` (phone, profile name); upsert `WaConversation` (set `lastInboundAt`, `windowExpiresAt = now+24h`, `unreadCount++`); create `WaMessage` (INBOUND). For media types → enqueue media download (`whatsapp-media.service`: `GET /<MEDIA_ID>` → short-lived URL fetched with auth → store to **R2** → set `mediaUrl`). Handle `interactive`/`button` replies (capture payload), `reaction`, `location`, `contacts`. Emit Socket.IO `wa:message` to room `wa:inbox` + `wa:conv:{id}`.
- **`statuses[]`** (delivery): resolve `WaMessage`/`WaCampaignRecipient` by WAMID; advance status state machine (`sent/delivered/read/failed` + timestamps); capture `errors[]` (code/title) and `pricing` category on FAILED/billing; update campaign counters; emit status update over Socket.IO.
- Wrapped in `withExtractedContext(...)` OTel span (CONSUMER), per the queue convention.

### 7.3 Send service — `whatsapp-send.service.ts` (refactor + extend existing)

Generalize beyond templates. Methods:

- `sendSessionMessage(conversationId, { type, text|media|interactive, contextWamid? })` — **only allowed if `windowExpiresAt > now`** (open 24h CSW). Otherwise throw `WINDOW_CLOSED` (UI must use a template).
- `sendTemplateMessage(channelId, to, templateName, language, variables, mediaHeader?)` — builds the Meta `components` array from a `WaTemplate` + variable mapping.
- `sendMediaMessage(...)`, `sendInteractive(...)` (buttons/list/cta_url).
- Persists `WaMessage` (QUEUED) **before** the API call; enqueues to the existing `whatsapp-queue`; on send the worker captures `messages[0].id` → set `wamid`, status SENT. **Retry only when no WAMID returned** (no idempotency key on Meta's side → avoid duplicate sends). Honors `WaContact.isBlocked` / `OPTED_OUT` for marketing; bumps `lastOutboundAt`.
- Bump Graph version to `META_WHATSAPP_API_VERSION`; keep the existing 4xx/429/5xx retry classification + `Retry-After` handling.

### 7.4 Conversation/inbox service — `whatsapp-conversation.service.ts`

List conversations (filters: status, assignee, unread, search by contact name/phone, on/off-platform); get a thread (paginated messages); send reply (delegates to send service with window gate); mark read (reset `unreadCount`, optionally send read receipt); assign/resolve; merge contact ↔ User link.

### 7.5 Template manager — `whatsapp-template.service.ts`

- **Sync**: `GET /<WABA_ID>/message_templates` → upsert `WaTemplate` (status, quality, components). Scheduled refresh (reuse `scheduler-queue`) + on-demand.
- **Create/submit**: `POST /<WABA_ID>/message_templates` (category, language, components with examples). Track `PENDING→APPROVED/REJECTED` (+ rejectionReason). Surface the **pause ladder** (3h→6h→disabled) and quality.
- **Analytics**: `GET /<WABA_ID>/template_analytics` → sent/delivered/read/clicks per template.
- **Preview/validate**: validate variable counts vs components before send (avoid error 132000).

### 7.6 Campaign engine — `whatsapp-campaign.service.ts` + `whatsapp-campaign.worker.ts`

- **Build**: pick channel + approved **template** (campaigns send to people outside the 24h window → must be templates), define audience (segment filter on tags/optIn/attributes, or uploaded CSV/manual list), map template variables → contact attributes, schedule.
- **Materialize**: resolve audience → `WaCampaignRecipient` rows (skip `OPTED_OUT`/`isBlocked`/no-consent for MARKETING), compute `totalRecipients` + estimated cost.
- **Run**: on `scheduledAt` (or "send now"), the campaign service chunks recipients into `batchSize` jobs on `whatsapp-campaign-queue`. The worker sends each recipient's template at `throttlePerSec` (respecting Meta tier), writes `WaMessage` + sets `WaCampaignRecipient.wamid`, increments counters. **Status reconciliation** happens via the inbound status webhook (delivered/read/failed update recipient + campaign counters). Supports **pause/resume/cancel** (drain queue + flag), retry-failed.
- Concurrency conservative (2 batches) — leader-elected; tunable via configmap.

### 7.7 Contacts & opt-in — `whatsapp-contact.service.ts`

CRUD, **bulk CSV import** (phone normalization to E.164, dedup), tagging/segmentation, **opt-in capture** (source + timestamp), **opt-out** handling — including auto opt-out when a contact replies "STOP"/"UNSUBSCRIBE" (inbound worker hook), exports.

### 7.8 Routes & RBAC

All super-admin routes: `protect` → `restrictTo(SUPER_ADMIN)` → `requireMfaEnabled` → `validate(...)` → `audit('WA_*', '...')`. Webhook routes are **public** (signature-gated). Register queues in `admin.routes.ts` for **Bull Board** visibility.

```
# super-admin (mounted under /api/v1/super-admin/whatsapp)
GET    /conversations            GET /conversations/:id            POST /conversations/:id/messages
POST   /conversations/:id/read   POST /conversations/:id/assign    POST /conversations/:id/resolve
GET    /contacts                 POST /contacts/import             PATCH /contacts/:id (tags/optIn/block)
GET    /templates                POST /templates                   POST /templates/sync   GET /templates/:id/analytics
GET    /campaigns                POST /campaigns                    POST /campaigns/:id/send|pause|resume|cancel
GET    /campaigns/:id            GET  /campaigns/:id/recipients     GET  /analytics (overview)
GET    /channels                 GET  /media/:id (signed R2 proxy)
# public
GET/POST /api/v1/webhooks/whatsapp
```

---

## 8. Real-time (Socket.IO)

Reuse the existing JWT-authenticated Socket.IO server. Super-admin sockets join `wa:inbox`; opening a thread joins `wa:conv:{conversationId}`. Server emits: `wa:message` (new inbound/outbound), `wa:status` (delivery/read/failed), `wa:conversation` (unread/assignment changes), `wa:campaign` (live counters). Frontend invalidates React Query caches + patches the open thread on these events.

---

## 9. Frontend (Super-Admin)

Add a **"WhatsApp"** group to the super-admin accordion sidebar (`Sidebar.tsx`, with `ROUTES.SUPER_ADMIN.WA_*`, `API.SUPER_ADMIN.WA_*`, and a `super-admin-whatsapp.service.ts`). Uses existing custom components (no native selects), `DashboardLayout requiredRole={['SUPER_ADMIN']}`, React Query, and the Socket.IO client hook.

Pages under `frontend/src/app/super-admin/whatsapp/`:

- **`inbox/`** — 3-pane: conversation list (search, filters: unread/assignee/on-off-platform/status) · message thread (bubbles, media, status ticks, day separators, infinite scroll) · composer (text/emoji/media/interactive; **24h-window banner** that swaps the composer to "template picker" when the window is closed). New-conversation dialog (enter any number → must start with a template). Real-time updates.
- **`templates/`** — list (status + quality badges, category), create/submit wizard (header/body/footer/buttons builder with live preview + variable examples), per-template analytics, sync button.
- **`campaigns/`** — list with live progress bars; **builder** (name → channel → template → audience segment/upload → variable mapping → schedule → review with recipient count + cost estimate); detail page (counters, recipient table with per-recipient status, pause/resume/cancel, retry-failed).
- **`contacts/`** — table (search/tags/opt-in/blocked), CSV import, tag/segment management, opt-in/opt-out + block actions, export.
- **`analytics/`** — overview dashboard (recharts): messages in/out, delivery/read rates, campaign performance, template quality, tier/quality-rating health, cost.
- **`settings/`** — channel(s), quality/tier status, opt-out keywords, Chatwoot bridge toggle (Phase 6).

---

## 10. Optional Open-Source On-the-Go — Chatwoot Bridge (Phase 6, feature-flagged)

**Recommendation:** self-hosted **Chatwoot** (official iOS/Android agent apps) as an optional add-on. **Our backend stays the sole Meta webhook receiver + sole outbound sender.**

- **Inbound fan-out:** a worker re-POSTs each normalized inbound event to Chatwoot's native `/(webhooks)/whatsapp/{phone_number}` endpoint (identical Meta payload shape → Chatwoot's parser accepts it).
- **Outbound unification:** configure Chatwoot's WhatsApp channel to send through **our send proxy** (not directly to Graph), so all outbound keeps one rate-limiter, template gate, audit trail, and DB record — no split-brain.
- **Isolation alt:** for a pilot, use Meta `override_callback_uri` on a **separate** number pointed at Chatwoot directly. Not for the primary number.
- Gated behind a feature flag; **deferred to a later phase** — does not block the core system.

---

## 11. Security, Compliance & Quality

- **Webhook**: raw-body HMAC-SHA256 signature verify (constant-time), verify-token handshake, at-least-once dedup, fast 200.
- **RBAC**: SUPER_ADMIN + MFA required on all management routes; full audit logging (`WA_SEND`, `WA_CAMPAIGN_CREATE/SEND`, `WA_TEMPLATE_CREATE`, `WA_CONTACT_IMPORT`, opt-out changes).
- **Opt-in/opt-out**: marketing sends require stored consent (source+timestamp); auto opt-out on STOP; opt-out + block enforced at send time; transactional ≠ marketing consent.
- **24h window** enforced in the send service (free-form only inside CSW; templates otherwise).
- **Quality protection**: respect tiers/throttle; warm-up volume; surface quality rating + template pause ladder (3h→6h→disable) in UI; prefer Utility over Marketing where genuinely transactional; per-user marketing-cap handling (error 131049).
- **Idempotency**: gate send retries on WAMID; inbound/status dedup on WAMID.
- **Data**: media stored in R2 with signed access; PII redaction in audit/Sentry; DPDP-aware consent handling.

## 12. Observability

OTel CONSUMER spans on inbound/campaign workers + CLIENT spans on Graph calls (existing convention); Bull Board for the new queues; structured logs; Sentry on webhook/worker failures; dashboard metrics (delivery/read/fail rates, queue depth, tier/quality).

## 13. Env & Secrets

**New env (Zod `config/env.ts`, optional with graceful-degradation):**

```
META_WHATSAPP_WABA_ID
META_WHATSAPP_APP_SECRET                 # webhook HMAC
META_WHATSAPP_WEBHOOK_VERIFY_TOKEN       # GET handshake
META_WHATSAPP_API_VERSION=v21.0          # pin + bump from v17.0
WHATSAPP_CAMPAIGN_BATCH_SIZE=100
WHATSAPP_CAMPAIGN_THROTTLE_PER_SEC=15
WHATSAPP_OPT_OUT_KEYWORDS=STOP,UNSUBSCRIBE
WHATSAPP_CHATWOOT_BRIDGE_ENABLED=false   # + CHATWOOT_BASE_URL / token (Phase 6)
```

Secrets → `kubeseal` into `infra/k8s/security/sealed-secrets/backend-sealed-secret.yaml`; non-secrets → `infra/k8s/apps/backend/configmap.yaml`. Optional webhook ingress rule in `infra/k8s/ingress/ingress.yaml`.

## 14. Testing

- **Unit**: signature verify, payload normalization (all message types), window gate, dedup, opt-out, campaign materialization, template component builder, status state machine.
- **Integration**: webhook → inbound queue → DB → Socket.IO; send → WAMID → status reconciliation; campaign batch lifecycle. Mock Graph API.
- **E2E (staging)**: real number, send/receive text+media+interactive+template, a small real campaign, verify analytics + opt-out.
- **Load**: queue throughput sim at tier caps; confirm pod headroom.

---

## 15. Phased Rollout (each phase end-to-end, verified, single commit per the batch-then-commit preference)

| Phase                            | Deliverable                                                                                                                                                                          | Gate                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| **0 — Foundation**               | Prisma models + migration; env/secrets/configmap; webhook receiver (verify + signature + dedup + enqueue) + raw-body middleware; `WaWebhookEvent`/`WaChannel` seed.                  | Webhook verifies + logs events (no UI).          |
| **1 — Live 1:1 Inbox**           | Inbound worker (persist conv/message, media→R2, Socket.IO); send service (session text/media within CSW); super-admin **Inbox UI** (list+thread+composer, real-time, window banner). | Two-way chat with on/off-platform numbers works. |
| **2 — Templates**                | Template manager (sync/create/submit/status/quality/analytics) + send template messages + Templates UI.                                                                              | Can send approved templates outside CSW.         |
| **3 — Contacts & Opt-in**        | Contacts CRUD + CSV import + tags/segments + opt-in/opt-out + block + STOP auto-opt-out + Contacts UI.                                                                               | Audiences manageable + compliant.                |
| **4 — Campaigns / Bulk**         | Campaign engine (builder, materialize, batch worker, throttle, schedule, pause/resume/cancel, per-recipient status, reconciliation) + Campaigns UI + Analytics dashboard.            | A real campaign sends + reports.                 |
| **5 — Advanced**                 | Interactive composer (buttons/list/cta), canned replies, assignment/resolve workflow, search, exports, quality/tier health widgets.                                                  | Enterprise UX complete.                          |
| **6 — Optional Chatwoot bridge** | Feature-flagged fan-out worker + outbound send-proxy + settings toggle + docs.                                                                                                       | On-the-go via Chatwoot mobile apps.              |

---

## 16. Open Decisions (need your input before/at Phase 0)

1. **Number ownership** — confirm this is **one platform-owned** WhatsApp Business number operated by super-admins (model supports multiple channels if needed). ✅ assumed.
2. **Meta prerequisites** — who provisions the System-User token, App secret, verify token, WABA ID, and template approvals (Section 5)? Phase-0 code can land first; webhook activation needs these.
3. **Peak bulk size** — expected max recipients per campaign (drives throttle/tier planning; pod is fine either way).
4. **Chatwoot** — include the optional bridge in scope now (Phase 6) or defer entirely?
5. **Marketing posture** — will marketing campaigns require opt-in capture surfaces on the platform (web form/checkbox) so consent is provable? (Recommended.)

---

**Bottom line:** Runs **inside the existing backend pod** — no new pod until Meta Tier 3. Build is **6 phases**, each full-stack and verifiable. The hardest correctness pieces (signature/dedup/idempotency, 24h window, status state machine, quality/opt-in compliance) are explicitly designed in. Ready to start **Phase 0** on your go-ahead.

---

## 17. Implementation Audit — Gap Closure (post-build)

A line-by-line audit of this plan against the built system closed every remaining
gap. Notable items now implemented:

- **Redis dedup set** (`wa:seen:{wamid}`, NX + ~3d TTL) as the fast path; `WaMessage.wamid @unique` + `WaWebhookEvent` remain the durable backstop.
- **Inbound media → R2**: inbound worker downloads media to Cloudflare R2 (`whatsapp-media/*`) and sets `WaMessage.mediaUrl`; the media endpoint serves the durable R2 copy first, falling back to the short-lived Meta proxy.
- **Outbound media**: `sendMediaMessage` + `POST /conversations/:id/media` (multipart → Meta `/media` upload → send) + composer attach button.
- **Interactive `cta_url`** (URL-button) added to the send service, schema, and composer.
- **Template analytics**: `GET /templates/:id/analytics` (computed from our own message records) + per-template analytics UI + `rejectionReason` now captured on sync.
- **Campaigns**: `estimatedCostPaise` computed (category rate cards) + shown in builder/detail/analytics; **retry-failed** action (service + `POST /campaigns/:id/retry-failed` + UI); **scheduled send** (SCHEDULED status auto-launched by a per-minute scheduler-queue job); **scheduled template refresh** (6-hourly); concurrency tunable via `WHATSAPP_CAMPAIGN_CONCURRENCY`; `/campaigns/:id/send` alias.
- **Webhook**: invalid `X-Hub-Signature-256` now returns **401** (still persisted for audit).
- **Real-time**: `wa:conversation` (unread/assignment/status) and `wa:campaign` (live counters) events now emitted + consumed.
- **Inbox**: status / assignee / on-off-platform filters, day separators, infinite scroll (load older), emoji picker, read receipts to Meta on mark-read.
- **Observability**: `whatsapp-inbound-queue` + `whatsapp-campaign-queue` registered in Bull Board.
- **Analytics** uses `recharts`; **Settings** page added (channel health, opt-out keywords, Chatwoot bridge status).
- **Data integrity**: `WaCampaign.creator` is `onDelete: SetNull` (deleting an admin preserves their campaigns).
- **Tests**: unit suite for the pure logic (signature verify, event classification, phone normalization, opt-out detection, window gate, template-component builder).

**Added beyond the original plan:** `WaCannedReply` model + canned-reply CRUD (Phase 5 quick-reply snippets).

**Deliberate deviation:** inbox/campaign sends dispatch **synchronously** (immediate UX feedback + persisted FAILED state) rather than via a separate send queue; the campaign batch worker provides the bulk throttling/retry the plan's queue was for. The k8s sealed-secret/configmap entries for the new env keys are applied in the final deploy step.
