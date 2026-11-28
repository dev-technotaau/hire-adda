# Assisted Hiring by quote: plan and design record

Started 27 Nov 2026. Assisted Hiring stops being one fixed ₹1,499 plan. An employer describes what they need on a quote form. Hire Adda prices it as an offer, the employer accepts and pays, and the service runs as it does today, but across several roles, each with its own vacancies and level.

## Decisions

1. **One quote system, two kinds.** `QuoteRequest` and `CustomPlanOffer` (the CV Enterprise flow) gain a `kind` (`CV_ENTERPRISE`, `ASSISTED_HIRING`). Everything the CV Enterprise flow already does carries over unchanged: guest quotes, Turnstile, staff assignment, contacted and rejected, one live offer at a time (a new one replaces it), withdraw, accept, checkout of the hidden plan, paid detection and guest linking on sign-up. Only what is specific to Assisted Hiring is new: the roles on the form, the roles and profiles on the offer, and the plan the offer creates.
2. **What a role is.** A title, vacancies, a level (Entry, Mid, Senior, Executive, Specialized) and a CTC band (up to 3, 3–5, 5–10, 10–15, 15–30, 30–50, 50–70, 70+ lakh a year). Choosing a band suggests a level, which the employer can change. The form also takes locations, work mode, employment type, experience range, key skills and a note per role.
3. **Profiles per role.** The offer commits a number of profiles per role. The suggested number is 3 per vacancy, never fewer than 5 and never more than 60:
   - 1 vacancy: 5 (today's 4–5)
   - 2 vacancies: 6
   - 5 vacancies: 15
   - 10 vacancies: 30

   Agencies usually put forward three to five screened candidates per opening. Three per vacancy keeps a sensible shortlist without promising unbounded work, and the minimum of five keeps a single opening at today's promise. Staff can change any role's number on the offer. The three figures are settings.

4. **More profiles.** Once a role's committed profiles are delivered, the employer may ask once for more on that role, within the validity, up to twice the committed number. The old rule was one ask per request, up to 10 profiles.
5. **Validity.** The service runs 5 days (it was 7). The offer sets it, with 5 as the default; staff can still extend.
6. **Offer expiry is enforced everywhere.** An offer can be accepted, opened at checkout and paid only before it expires. A daily sweep expires offers, archives their plans, and reminds the employer a day before. Before this, an accepted offer could be paid after its expiry date, for CV Enterprise too.
7. **Delivery happens on Hire Adda.** Email, WhatsApp, in-app and push say a batch is ready and link to the request page. CVs are viewed and downloaded there (stamped "Shared by Hire Adda with <company>"), and the employer can export every delivered candidate as CSV, or all CVs as a ZIP, per role or the whole request.
8. **No job post needed.** A request never needs a job post on Hire Adda. Staff can still link one, or post one for the company, per role.
9. **External candidates.** A candidate from outside Hire Adda (the CV library, or typed in by hand) needs a CV file and the key details before they can be delivered. Hire Adda candidates' details fill in from their profile.
10. **Guests.** A guest's quote and its offer are tied to the quote's email. Signing up with that email, verified, links them, as for CV Enterprise. A verified mobile number that matches the quote's phone now links it too. Matching a company name is never used, because anyone can type one. Guests are emailed their offer, with a link to sign up or sign in to accept it; until now a guest heard nothing, for either kind.
11. **The fixed plan.** `ASSIST_HIRING` becomes a quote plan (`requiresQuote`), so its card asks for a quote and checkout refuses it. Requests already bought on it carry on as one-role requests. A migration gives each of them a single role made from its brief.

## Data model (migration `20261127120000_assisted_hiring_quotes`)

- `enum QuoteKind { CV_ENTERPRISE ASSISTED_HIRING }`; `QuoteRequest.kind` (default `CV_ENTERPRISE`), `requirements Json?` (the roles and the rest of the form), `rolesCount Int?`, `totalVacancies Int?`.
- `CustomPlanOffer.hiringRoles Json?`: the roles the offer sells, each with its committed profiles.
- `enum AssistedHiringLevel { ENTRY MID SENIOR EXECUTIVE SPECIALIZED }`.
- `model AssistedHiringRole`:
  - what was sold: title, vacancies, level, ctcBand, profilesCommitted, position;
  - the brief per role: requirementText, mustHaveSkills, niceToHaveSkills, education, experienceMin and experienceMax, locations, workMode, employmentType, noticePeriod, ctcMin and ctcMax, joinBy, notes, briefSubmittedAt;
  - more profiles: moreRequestedAt, moreRequestNote, moreFulfilledAt;
  - jobPostId.
- `AssistedHiringRequest.quoteRequestId` and `offerId`.
- `AssistedHiringMatchedProfile.roleId`, `qualification`, `currentCtc` and `screeningSteps`.
- Backfill: one role per existing request from its brief (5 committed profiles; one already delivered promised what it got, 1 to 5), and its profiles moved onto it.
- `ASSIST_HIRING`: `requiresQuote` on, validity 5 days, the new copy.

## The flow

1. **Quote** (`/billing/quote/assisted-hiring`, public; guests and signed-in employers):
   - It takes company and contact details (pre-filled for a signed-in employer), the roles, the hiring timeline, an optional budget and notes, behind Turnstile and a limit of 6 an hour per IP or account (both quote forms).
   - The employer is told by email at the address on the form; when signed in, also in-app, push and WhatsApp (`quote_request_received`, only to their verified number: never one typed on a form, so there is no opt-in to ask).
   - Super admins get the quote on every channel (Assisted Hiring: its own email and `assisted_hiring_quote_lead`).
2. **Review** (Super Admin → Billing → Quotes, filtered by kind): roles, vacancies, levels and bands; assign, contacted, reject, link account.
3. **Offer:**
   - It sets the price (GST included or added), the service validity (5 days by default), when the offer itself expires, each role with its committed profiles (suggested by rule 3), and notes for the employer and for staff.
   - It creates a hidden plan in the Assisted Hiring category, with what it includes and `MATCHED_PROFILE_EMAIL` credits equal to the committed profiles.
   - The employer is told on every channel; a guest is emailed.
4. **Accept and pay.** On the employer's quote page they accept and are sent to checkout. Payment opens the request, with its roles from the offer and each brief pre-filled from the quote.
5. **Brief, per role.** The employer completes each role's brief: requirement, must-have and nice-to-have skills, education, experience, locations, work mode, employment type, notice, CTC range, join-by date and notes. Staff can edit the briefs, and add, edit or remove roles on manual requests.
6. **Call and sourcing.** As today, with one call for the whole request. Each role has its own shortlist, filled from Hire Adda candidates (suggested from that role's skills and title), the CV library or by hand.
7. **Delivery.**
   - A batch may cover several roles. The request is Delivered once every role has its committed profiles and no ask for more is still open; otherwise it stays In progress, with what has been delivered visible.
   - Each batch is announced on every channel.
   - The company's webhooks receive the roles.
8. **More, close, rate.**
   - More: per role, once each (rule 4).
   - Close: the employer can close once anything is delivered, the team can complete, and the sweep completes as before.
   - Rating: as before.

## Gaps closed on the way

- An accepted offer could be paid after it expired (rule 6).
- Guests never heard about their offer (rule 10).
- The CV Enterprise quote form told the employer nothing after they sent it; the confirmation email now goes for both kinds.
- Only the plan code `ASSIST_HIRING` opened a request, was swept for a missing request, or was cancelled on refund. All three now go by the Assisted Hiring category, so offer plans work too.

## Build checklist

- [x] 1. Schema, migration, backfill, seed plan
- [x] 2. Quote intake for Assisted Hiring (validation, notifications, guest linking by email and mobile)
- [x] 3. Assisted Hiring offers (create, plan features, notify guests and accounts, expiry enforcement and sweep)
- [x] 4. Payment opens the request with roles; orphan sweep and refunds by category
- [x] 5. Multi-role lifecycle: briefs, shortlist per role, caps, delivery and status, more per role, close, exports, notifications, webhooks
- [x] 6. Super admin: quotes list and detail by kind, offer modal, workspace per role, manual request with roles, settings
- [x] 7. Employer: quote form, quote page, request page per role, exports
- [x] 8. Plan cards, pricing, upgrade modal, FAQs in 6 languages, refund policy and the rest of the copy; registering the new public page
- [x] 9. Tests, docs, memory

## How it is built (27 Nov 2026)

- **Backend.**
  - `services/assisted-hiring-roles.ts`: the vocabulary, the candidates rule, the form and offer schemas, `ensureRoles`.
  - `services/quote.service.ts`: kinds, the Assisted Hiring offer and its plan (`assistedHiringOfferFeatures`), expiry at accept, checkout and payment, `sweepCustomOffers` (run by the daily billing reminder job), `linkGuestQuotesByPhone`.
  - `services/quote-notify.ts` and `templates/email/quotes.ts`: the customer's notices.
  - `services/assisted-hiring.service.ts`: roles on the employer's side (`loadRoles`, `roleView`, `syncRequestFromRoles`, `updateRoleBrief`, more per role, close once delivered).
  - `services/assisted-hiring-staff.service.ts`: roles on the team's side (`addRole`, `updateRole`, `removeRole`), shortlist per role, what an outside candidate needs (`missingForDelivery`), delivery by role.
  - `services/assisted-hiring-export.ts`: the CSV and the CVs' ZIP (100 CVs a ZIP, more in parts with `?part=`; two built at once; 10 ZIPs an hour per account). Each download is in the request's history for the team (`EXPORTED`).
- **Routes.**
  - `POST /billing/quotes/assisted-hiring`; `GET /super-admin/quotes/offer-features/assisted-hiring`.
  - `PATCH /assisted-hiring/:id/roles/:roleId/brief`; `GET /assisted-hiring/:id/export/candidates.csv`; `GET /assisted-hiring/:id/export/cvs.zip`.
  - `POST`, `PATCH` and `DELETE /super-admin/assisted-hiring/:id/roles[/:roleId]`.
- **Billing.** Assisted Hiring purchases stack: a second one no longer cancels the first (`entitlement.service` same-category supersede).
- **Frontend.**
  - `app/billing/quote/assisted-hiring` (the form).
  - `components/super-admin/billing/AssistedHiringOfferModal.tsx`.
  - `components/assisted-hiring/EmployerRoles.tsx`.
  - `components/assisted-hiring/staff/RolesSection.tsx`.
  - `constants/assisted-hiring-roles.ts`.
- **Needs the owner (WhatsApp Manager).** Templates #71 `quote_request_received`, #72 `assisted_hiring_quote_lead`, #73 `billing_offer_expiring` (root `WHATSAPP_TEMPLATES.md`).

## Second pass (27 Nov 2026): gaps found and closed

Added to what was asked:

- Screening per candidate (phone screened, interest, CTC, notice, location, skills, CV checked, interview availability): the team ticks it, and the company sees it on the profile, in the delivery email, the CSV and the webhook.
- Hires per role ("1 of 2 hired"), a job post per role (posting prefills from the role's brief), the contact and budget edit on a request with roles, the data desk's "add to request" asking which role.
- Search on the quotes list; the nav badge counts partial deliveries; refund reviewers see what was promised; an expired offer's checkout says so.
- Emails and the next-step line speak of each role when there are several.

Review findings fixed:

- Quotes sent while signed in were saved as guests' (no route set the user). Both quote forms now read the account, and a sign-in links guest quotes sent with the account's confirmed email, as a sign-up does.
- "Resume payment" on an old order now runs a new order's checks: an archived plan, a quote-only plan or an ended offer is refused. A payment that still arrives for an offer staff ended (a checkout left open) is honoured, any newer offer ends, and the team is told; so is a second payment for one offer.
- Accepting an offer is one guarded step, so a withdraw or a new offer landing at the same moment wins.
- The daily sweep ends offers that lapsed more than 2 days ago without emailing anyone.
- A ZIP download the browser dropped freed its slot only on a restart: it is freed at once now.
- Adding a role to a delivered request reopens it.
- Requests from before roles that were already delivered promise what they got (1 to 5), so they read as fulfilled.
- The employer can't rename a role an offer sold (only an unnamed one, or one bought on the old fixed plan).
- The guest confirmation reads back nothing typed on the form unless the address is the sender's own confirmed email, and goes at most once a day per address.
- Impossible dates are refused (they caused a 500); a role's ranges are checked against what it already holds.
- The join-by date moved back a day on every save; staff opening a request lost the roles they left unnamed; the security check never reset after a failed quote submission.
- `/pricing` no longer gives search engines Assisted Hiring's old list price, and a quote plan's card has no "GST inclusive" chip.
- Smaller: a team member without "Buy and manage plans" is told who can pay; the order page waits for the new request; quote pages list every location; a delivered role no longer reads "Brief needed"; copy written for one role; body limits for both quote forms and the offer.

Left as designed: the staff alert for a new quote is a summary (the quote page has everything); limits stay in Settings.

## Needs the owner

- Three WhatsApp templates must be approved by Meta (WhatsApp Manager) before they send: #71 `quote_request_received` (the employer's confirmation), #72 `assisted_hiring_quote_lead` (the staff alert) and #73 `billing_offer_expiring` (an offer ending soon). The offer-ready message reuses the approved `billing_custom_quote_ready`.
