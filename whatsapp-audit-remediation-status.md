# WhatsApp Audit — Remediation Status (COMPLETE)

Companion to [whatsapp-system-audit-findings.md](whatsapp-system-audit-findings.md). All P0 + P1 + P2 + P3
findings are implemented; the remaining items below are deliberate, documented deferrals.

## Verification (final)

- Backend: `tsc` 0 · eslint 0 · jest **58/58** (4 suites: pure logic, CSV-injection, webhook integration, inbound-worker lifecycle)
- Frontend: `tsc` 0 · eslint 0
- Prisma migration: **21 tables** (additive, single migration `20260626000000_add_whatsapp_system`)

## Implemented (highlights beyond the main P0–P3 build)

**Correctness / security / compliance**

- Campaign worker re-validates `optInStatus` at send time (opt-out-after-materialize window closed; marketing requires OPTED_IN, any-category skips OPTED_OUT)
- Webhook `change.field` events handled: `message_template_status_update` (template status/rejection), `phone_number_quality_update` (channel quality/tier + health snapshot), `account_alerts` (logged); `classifyWhatsappEvent` surfaces the field name
- WhatsApp opt-out / erase propagates to the platform: clears `User.isWhatsappVerified` (notification prefs live on Candidate/Company profiles)
- `sendMediaMessage` link path validated (`isSafePublicMediaUrl`: http(s) only, blocks localhost / RFC-1918 / link-local / metadata)
- Conversation search debounced (~300ms) before hitting the query

**Features**

- Suppression list (global do-not-contact) — model + service + campaign-eligibility exclusion + settings UI
- Saved audience segments — model + CRUD + campaign-builder picker (`segmentId`) + settings UI
- Conversion tracking — model + record/summary/by-campaign + `WaCampaign.convertedCount` + funnel "Converted" stage + analytics card
- Catalog / coupon (COPY_CODE) / Limited-Time-Offer templates — send-component builder + create-wizard authoring
- Platform-360 embedded context — `getPlatformContext` (user + recent applications + plan + profile completeness) shown in the inbox details panel
- Inbound-worker lifecycle test (`processInboundEvent`) — persistence, Redis+DB dedup, forward-only status machine, media-enqueue

## Deliberate deferrals (with rationale)

1. **pg_trgm GIN index** for message full-text search — message search works today via indexed ILIKE; `CREATE EXTENSION pg_trgm` in the auto-run CD migration would fail if the DB role lacks the privilege. Apply manually on the VPS when desired:
   `CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE INDEX CONCURRENTLY wa_message_text_trgm ON "WaMessage" USING gin (text gin_trgm_ops);`
2. **FK `onDelete: Cascade` → `Restrict`** on history-bearing relations — soft-delete (`archivedAt`) + DPDP erase (anonymize) already cover retention; flipping to Restrict risks intentional campaign/conversation cleanup. Kept Cascade by design.
3. **Full OTP/transactional → unified inbox path** — the security/compliance gate (opt-out/block) is enforced on the legacy path; routing every transactional send through `sendTemplateToConversation` would require all code templates synced+approved as `WaTemplate`s and risks breaking OTP delivery. Deferred (not a security gap).
4. **Media streaming (vs buffering)** — `streamMedia`/`archiveInboundMedia` buffer; piping a web `ReadableStream` trips the Node-version eslint rule. Functionally correct.
5. **k8s sealed-secret** for `META_WHATSAPP_*` secret keys — the documented final deploy step (non-secret tunables are already in the configmap).

## Operational note

Push is the planned "lastly push everything" — a single commit auto-runs the migration on CD. Nothing committed/pushed without go-ahead.
