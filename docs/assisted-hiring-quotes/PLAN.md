# Assisted Hiring by quote: plan and design record

Started 27 Nov 2026. Assisted Hiring stops being one fixed ₹1,499 plan. An employer describes what they need on a quote form. Hire Adda prices it as an offer, the employer accepts and pays, and the service runs as it does today, but across several roles, each with its own vacancies and level.

## Decisions

1. **One quote system, two kinds.** `QuoteRequest` and `CustomPlanOffer` (the CV Enterprise flow) gain a `kind` (`CV_ENTERPRISE`, `ASSISTED_HIRING`). Everything the CV Enterprise flow already does carries over unchanged: guest quotes, Turnstile, staff assignment, contacted and rejected, one live offer at a time (a new one replaces it), withdraw, accept, checkout of the hidden plan, paid detection and guest linking on sign-up. Only what is specific to Assisted Hiring is new: the roles on the form, the roles and profiles on the offer, and the plan the offer creates.
2. **What a role is.** A title, vacancies, a level (Entry, Mid, Senior, Executive, Specialized) and a CTC band (up to 3, 3–5, 5–10, 10–15, 15–30, 30–50, 50–70, 70+ lakh a year). Choosing a band suggests a level, which the employer can change. The form also takes locations, work mode, employment type, experience range, key skills and a note per role. (30 Nov 2026: an unusual pair asks for a second look; see "Third pass".)
3. **Profiles per role.** The offer commits a number of profiles per role. Since 30 Nov 2026 the suggested number depends on the role's level as well as its vacancies (the owner's decision, with at least 3 for the second row):

   | Level                          | Rule                      | 1 vacancy | 2   | 5   | 10  |
   | ------------------------------ | ------------------------- | --------- | --- | --- | --- |
   | Entry, Mid                     | 3 per vacancy, at least 5 | 5         | 6   | 15  | 30  |
   | Senior, Executive, Specialized | 2 per vacancy, at least 3 | 3         | 4   | 10  | 20  |

   Never more than 60. A role without a level takes the one its band suggests, and one with neither takes 3 per vacancy, at least 5 (the rule for every level until 30 Nov 2026). Agencies usually put forward three to five screened candidates per opening, and executive search firms three to five finalists: a single opening stays in that range at every level, and three leaves a real choice if one drops out. Staff can change any role's number on the offer. Every figure is a setting (each level's two, the pair for no level, and the most).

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
   - Super admins get the quote on every channel (Assisted Hiring: its own email and `assisted_hiring_quote_submitted`).
2. **Review** (Super Admin → Billing → Quotes, filtered by kind): roles, vacancies, levels and bands; assign, contacted, reject, link account.
3. **Offer:**
   - It sets the price (GST included or added), the service validity (5 days by default), when the offer itself expires, each role with its committed profiles (suggested by rule 3), and notes for the employer and for staff.
   - It creates a hidden plan in the Assisted Hiring category, with what it includes and `MATCHED_PROFILE_EMAIL` credits equal to the committed profiles.
   - The employer is told on every channel; a guest is emailed.
4. **Accept and pay.** On the employer's quote page they accept and are sent to checkout. Payment opens the request, with its roles from the offer and each brief pre-filled from the quote's role it came from (30 Nov 2026), its salary from the band.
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
- **Done in WhatsApp Manager** (the owner confirmed it on 1 Dec 2026). Templates #71 `quote_request_received`, #72 `assisted_hiring_quote_submitted` and #73 `billing_quote_valid_until` (root `WHATSAPP_TEMPLATES.md`) are set up and approved.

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

## Third pass (30 Nov 2026): level, salary and the brief

The owner asked whether the candidates should depend on the level, whether CTC and level should be linked, and whether the brief fills in from the quote, for guests too.

**Candidates by level** (decision 3 above).

- `delivery.byLevel` in the settings: each level's "per vacancy" and "at least". `profilesPerVacancy` and `minProfilesPerRole` are now the pair for a role with neither a level nor a band. Settings saved before read as they were, with the new defaults for each level.
- `suggestedProfiles(role, delivery)` takes the whole role, and `profileRule()` gives the pages the same rule.
- The quote form reads that rule from `GET /billing/quotes/assisted-hiring/candidates` (public, numbers only). It had its own copy of the figures, so it never followed Settings. It shows no number until the rule arrives and a level is chosen.
- The offer, "Open a request" and "Add a role" share `components/assisted-hiring/staff/role-terms.tsx`. The suggestion follows the level, band and vacancies until someone types a number, and one tap goes back to it. An existing role keeps the number it was sold with.
- The plan card, the upgrade modal and the FAQs (6 languages) no longer quote numbers, which would go stale whenever Settings change: they say what the number depends on. Migration `20261130120000_assisted_hiring_candidates_by_level` changes the card's one line, only where it still has the old wording.
- Offers already sent and requests already open keep their numbers.

**Level and CTC.** A suggestion and a note, never a refusal: the same pay can be a fresher's at one company and a senior's at another.

- `levelMismatch()` flags a level two or more steps from the one the band suggests: Entry from ₹15 lakh, Mid from ₹30 lakh, Senior up to ₹5 lakh and Executive below ₹15 lakh. Specialized never is. `LevelCheck` shows the note on the quote form, the quote staff read and the team's three forms, with one tap to the suggested level where it can be changed. The form still sends.
- The band suggests the level the same way everywhere (`levelAfterBand`): until someone picks one, and clearing the band leaves the level. Before, the offer had no link at all, and the two other staff forms kept the first band's level when the band changed. A level read back counts as picked when it isn't the one its band suggests.
- A brief's salary outside the role's band shows a note in the company's form, is flagged on the specialist's role card and in the team's form, and is added to the "Brief submitted" or "Brief updated" notice. It is saved either way.

**The brief starts from the quote.** It's the same for a guest's quote, because the details come from the quote when its offer is paid, not from the account that paid.

- Each of an offer's roles remembers the quote's role its brief starts from: `hiringRoles[].quoteRole`, its place on the quote (0 for the first), or null for a blank brief. Staff can change it on the offer ("Their brief starts from"), for example to a blank brief when they turn the role into a different job. It isn't sent to the customer.
- Until now a role was matched by its place and its name together. Removing a role left the ones after it blank, renaming one lost its details, and with two roles of the same name, removing the first gave the second the first one's details.
- An offer sent before this doesn't say, so its roles are matched by name, in order, and only while the offer has as many of that name as the quote. Otherwise the brief is blank: that's better than another role's details.
- The salary starts from the band on the offer ("Up to ₹3 lakh" has no lower end, "₹70 lakh and above" no upper one). A role opened by hand starts from its band too. In the team's form the salary follows a new band while it is still the old band's, or is empty in a brief nobody has sent.
- The form says what was filled in. The company still has to describe the role before it can send the brief.
- When they need people isn't turned into a join-by date, which the company never chose. It shows beside that field and above the roles, with their note (for whoever on the team can open the quote: the owner and anyone with `billing.view`).
- Specialists work the request without access to quotes, and the request's link to the quote was refused for them. The request now shows what the quote said besides the roles (when, who asked and how to reach them, the company's size, industry, city and website, and the note), and the link shows only to those who can open it. The service budget and the offer stay on the quote.
- The phone for the call is the order's or the account's, else the quote's.

**Found while testing: labels went to the first role's fields.** Our shared fields took their id from their label's words. On a page with several roles every "Level" had the same id, so clicking the second role's label opened the first role's list. The whole site had this problem, so it is fixed in the shared fields (`hooks/use-field-id.ts`): each field now has its own id, and these forms need nothing of their own.

**Tests.**

- Both copies of these rules pass the same cases: `assisted-hiring-roles.fixtures.json`, read by the backend's test and `frontend/src/constants/__tests__/assisted-hiring-roles.test.ts`.
- `frontend/src/components/assisted-hiring/__tests__/role-forms.test.tsx` uses the real quote form, offer, team's role form, company's brief and settings page. It covers the numbers at each level, the note that never blocks, each brief starting from the right role, and every field having its own id. "Open a request" uses the same shared code but isn't opened there.

## Needs the owner

- Three WhatsApp templates needed Meta's approval (WhatsApp Manager) before they could be sent. They're set up and approved (the owner confirmed it on 1 Dec 2026): #71 `quote_request_received` (the employer's confirmation), #72 `assisted_hiring_quote_submitted` (the staff alert) and #73 `billing_quote_valid_until` (an offer ending soon). The offer-ready message reuses the approved `billing_custom_quote_ready`.
