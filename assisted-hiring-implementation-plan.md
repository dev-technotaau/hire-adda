# Assisted Hiring — Implementation Plan

**Status:** approved 27 Oct 2026 (all five phases, the nine recommended decisions); **built 27 Oct 2026** — all five phases, backend and frontend. Not yet committed or deployed; the migration runs in CD before rollout; the two new WhatsApp templates need Meta approval.
**Scope:** the ₹1,499 `ASSIST_HIRING` engagement end to end — data model, lifecycle, automation, the specialist workspace (super-admin), the employer experience, billing and privacy integration, reporting and docs. Nothing existing is removed; old endpoints keep working.

## What the plan promised (payment plan §0, product walkthrough §13)

One role, a requirement call, job-post setup help, 4–5 matched CVs by email inside 7 days, fast sourcing, WhatsApp support. Employer status page with a timeline and an editable brief; a specialist queue with claim, call, curation and delivery; records freeze when completed or cancelled; every staff action audited; a report export.

## What the audit found (27 Oct 2026)

- No server-side state machine: illegal transitions, claim stealing, double delivery; records never froze.
- Employer API leaked internal notes and undelivered profiles; the page showed profiles before delivery.
- No validation; the delivery email interpolated raw text and links; CVs shared as public links.
- Refunds didn't cancel the request; 1 credit per delivery meant the refund rule "every CV delivered" never applied.
- Requests lived under the owner's user id only: a handover hid them, teammates couldn't see them.
- No notifications beyond delivery, no SLA/expiry automation, no call details, no notes/timeline/messages, manual-only curation, no job-post link, no employer feedback/close/rating, no manual requests, no settings.
- Report filter offered a non-existent status; audit filter allow-lists lacked the actions and entity; the sidebar link vanished after 7 days.

## Decisions (owner approved the recommended defaults)

1. Delivered requests auto-complete at the later of the validity end and 3 days after delivery; the employer can close earlier and is asked to rate.
2. Undelivered at expiry: never auto-cancelled; flagged overdue to managers; staff can extend validity.
3. The employer may ask once, within validity, for a second batch; the cap stays 10 profiles in total.
4. CVs: sign-in-protected downloads (never public links), watermarked with a "Shared by Hire Adda with <company>" footer (switchable in settings).
5. Delivered Hire Adda candidates' contacts unlock for that company (no CV credit); candidates who blocked the company can't be added.
6. One `MATCHED_PROFILE_EMAIL` credit per delivered CV.
7. Staff can open a request for a company without an order (complimentary / enterprise / replacement), with a reason.
8. Specialists can post the job for the company (no job credit) or link one the company posted.
9. SLA defaults: claim within 4 h, call booked within 24 h, "due soon" 24 h before expiry — all in settings.

## Phase 1 — Foundation and correctness

- Migration `20261027120000_assisted_hiring_lifecycle` (additive): request `companyId` (backfilled), `reference` `AH-000001` (backfilled), `source` ORDER/MANUAL, step timestamps (claimed, brief submitted, sourcing started, call held, completed, cancelled), cancel reason, call link/duration/outcome/summary, preferred call times, more-profiles request, rating, hire confirmation, SLA alert markers; profile delivery state (`deliveredAt`, batch, position), employer feedback, contact fields, private CV key, off-platform link; new `AssistedHiringEvent` (timeline, internal notes, messages).
- Server-enforced transitions (atomic `updateMany` on the expected status → 409 on a race); delivery sent once.
- Zod validation on every endpoint; free text through the multipart `payload` transport + `cleanLine`/`stripTags`.
- Employer API returns only employer-safe fields, delivered profiles and visible events.
- Email templates escape everything, https-only links, a button to the status page, Reply-To the specialist.
- Audit allow-lists (actions + entity), report dataset fixed and extended.

## Phase 2 — Lifecycle and automation

- Notifications: employer team (owner + `services.manage` members) by email + in-app for opened, specialist assigned, call booked/moved, reminder, sourcing, delivered, more delivered, job posted, message, extended, completed (rate), cancelled; staff alerts for new, unclaimed, call not booked, due soon, overdue, employer updates.
- `assisted-hiring-sla` recurring job (every 15 min): unclaimed / call-due / due-soon / overdue alerts, call reminders, brief nudges, auto-complete.
- Validity extension with reason; full refund cancels the request; refund reviewers see delivery state.
- Settings `assisted_hiring.settings` (SystemConfig).
- Order receipt: "Tell us about the role" for Assisted Hiring orders.

## Phase 3 — Specialist workspace

- Queue: stats, search (reference, role, company, email), views (open, mine, unclaimed, overdue, due soon, all), status and sort; SLA badges; permission-aware claim; "New request".
- Workspace: reference, company, employer contacts, SLA countdown, assignee (claim / assign / unassign); order + payment + refund panel; brief editable by staff; call scheduling (link, duration) + outcome; profiles from Hire Adda search (auto-filled, blocked-company check), the off-platform CV library, or manual with CV upload; edit, reorder, remove before delivery; delivery dialog (choose profiles, message, preview); timeline, internal notes, messages; job post create/link; extend; cancel with required reason.
- New permissions: `assisted_hiring.assign`, `.edit`, `.workflow.extend`, `.profiles.edit`, `.notes`, `.messages`, `.create`, `.job_post`, `.settings`.

## Phase 4 — Employer experience

- `/employer/assisted-hiring` lists the company's requests; `/employer/assisted-hiring/[id]` shows status, dated timeline, call card (link, Google Calendar, `.ics`, preferred times), specialist, guided brief, delivered profiles (secure watermarked CV, in-app profile with contacts for Hire Adda candidates, Interested / Not a fit / Hired), request more, messages, close and rate, order and job post links.
- Dashboard card for an active request; sidebar link while the company has the plan or any request.

## Phase 5 — Compliance and docs

- Personal data export: the account's requests (employer) and where a candidate's profile was shared (candidate).
- WhatsApp templates `assisted_hiring_call_scheduled`, `assisted_hiring_call_reminder` in the registry and `WHATSAPP_TEMPLATES.md` (Meta approval needed before they send).
- Walkthrough sections updated; memory updated.

## Verification

`tsc --noEmit` and scoped ESLint/Prettier in both packages; no build, jest or dev server. The migration is applied by CD before rollout.

Done 27 Oct 2026: backend `tsc` 0 errors, ESLint clean; frontend `tsc` 0 errors, ESLint clean on every touched file (one older `<img>` warning in `MobileSidebar.tsx`). Added while building: delivery re-checks Hire Adda candidates (blocked the company since, or account no longer active), the hand-over note on assignment stays internal, a company search for opening requests that doesn't need job rights (`GET /companies`), and `GET /:id/jobs` for linking a job.

Second audit, 27 Oct 2026 (against the original proposal, item by item): every bug, missing piece, phase item and decision is in place. Fixed in that pass: credits are drawn from the request's own order (`consumeFromOrderEntitlement`), so deliveries after an extension still count and a `consumed: false` result is no longer counted as used; the 15-minute sweep opens the request of any paid order that has none (the payment hook is fire-and-forget); shortlist additions lock the request row and edits/uploads/reorders/removals are conditional writes (no cap or duplicate races, nothing changes after delivery or cancellation); deleting an employer account moves the company's requests they bought to the current owner instead of cascading them away; CV downloads are rate-limited; reassignment copy no longer says the call is still to be booked; the receipt's button reads "Tell us about the role" and opens the request (order detail includes it); the WhatsApp support card stays during a live engagement past the plan's validity; request contact details come from the buyer's checkout details; and the notifications page has an Assisted Hiring tab.

Third check, 27 Oct 2026 (against the original request, layer by layer): the Assisted Hiring migration matches the schema exactly (17 DDL statements, `prisma migrate diff` schema-to-schema, no database touched) and its 8 backfill statements are sound; production had no Assisted Hiring requests, profiles or orders (read-only count), so the backfill and the sweep's first run touch nothing live; the WhatsApp registry and `WHATSAPP_TEMPLATES.md` agree on all 54 templates, and the delivered template's dynamic URL button takes the per-request path without changes in Meta. Fixed: a request opened by hand and taken by its opener now sends the company the "meet your specialist" notice; due-soon and overdue alerts (and the workspace and employer banners) no longer say "nothing delivered" when a first batch went out and the extra profiles are what's pending.
