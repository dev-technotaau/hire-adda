# Stage 3: Recommendations, matching, ranking, suggestions and alerts by meaning

16 Dec 2026 · Part of the [intelligence programme](README.md) · **Planned, not built.**

- **Needs:**
  - Stage 1 (vectors, hybrid retrieval, the lexicon and the AI's own language detector). Every candidate surface waits for Stage 1 Phase 1.9's step to OpenSearch 2.19 (AI-D28). Phase 3.3 also waits for the CV search's gateway adapter (Stage 1 Phase 1.7) and migration M12, because employer-side meaning runs only on the policy compiler's filter.
  - Stage 0 Phase 0.0: the shared lists fixed (for Phase 3.6's related searches); deletion requests out of discovery (item 6); paid labels and the "How results are ordered" line on today's screens (item 7, before 1 Jan 2027), which every list this stage changes keeps. Phase 0.1 (the compiler, the field registry and the derived-signal registry) and Phase 0.2 (`requireJobAccess`). Phases 0.3, 0.4 and 0.7 only for the parts that use a model (Phase 3.7 and Phase 3.11's plan): credits, the model gateway, consents.
  - Decisions: AI-D2 and AI-D3 (Phases 3.7 and 3.11), AI-D9 (credits charged), AI-D17 (languages), AI-D26 (Phase 3.7's employer side), AI-D32 (paid labels), and the owner's OK for Phase 3.2 (it changes scores people see), Phase 3.9 and Phase 3.10 (a new signal employers see on applicants).
- **Unlocks:** better inputs for the Guide's coaches (Stage 5), the action queue (Stage 4), and the agents' public tools `similar_jobs`, `similar_companies` and `suggest` (Stage 2 Phase 2.4), which ship with this stage.
- **Releases** ([09-quality-operations.md](09-quality-operations.md) §9): R5 (Phases 3.1, 3.3–3.6 and 3.10), R6 (Phase 3.11's card and alert), R8 (Phase 3.11's plan, once credits are charged), R9 (Phases 3.2, 3.7–3.9).
- **People see:** more relevant recommendations and matched candidates, "jobs like this" alerts, alerts from a sentence, suggestions and place names in their own script, explanations in their language, agencies' requirements in best-fit order, career paths, and a free "top choice" flag.
- **Size:** large (11 phases).

## 1. Goal

Recommendations, matching, ranking, suggestions and alerts should understand meaning and language the way Stage 1's search does, without making the match engine a black box. The engine's scores stay absolute, explainable and calibrated; meaning widens what it considers and helps it read roles and skills.

## 2. What doesn't change

- The engine (`backend/src/matching/`) stays the only source of match scores, labels, caps and explanations. No model decides a score, and no model advances, rejects or ranks anyone.
- `RECOMMEND_MIN` 45, `ALERT_MIN` 60, strong thresholds, Premium features and their gates, "matched first" tie-breaks, the ranked-list caches and their keys (a version bump where inputs change).
- Paid placement stays a separate step, after any meaning recall or learned ranking. Every result placed or ordered by payment keeps its label in every list this stage changes: "Featured" for `isFeatured` jobs, the owner's word for `isPremium` jobs (recommended "Promoted"), and "Boosted" for boosted profiles (Stage 0 Phase 0.0 item 7, AI-D32).
- Protected fields (candidate gender, pronouns, age and date of birth, reservation category, disability, whether a person had a career break and its type and reason, veteran status, marital status, religion, health, nationality, hometown, photo and video résumé; a job's gender preference and age limits) never enter recall, scoring, ranking, alerts, suggestions, career paths or explanations through this stage.
- Candidates who asked for their account to be deleted, and suspended or inactive accounts, never appear in any list, alert, career-path count or explanation here (Stage 0 Phase 0.0 item 6: `LIVE_CANDIDATE` and `INDEXED_CANDIDATE` also check `deletionRequestedAt`).
- Google Cloud Talent stays fed and unread. The job discovery plan's five additions (`docs/job-discovery/PLAN.md`) are separate and keep their own decisions; this stage doesn't touch the job-title map and calls none of its parts AI.

## 3. Phases

Each phase ends with its switch and release, gate, rollback, tests and size. Switches live in SystemConfig `ai.switches` and go `off`, `shadow`, `staff`, `beta`, `on` where those steps apply ([09-quality-operations.md](09-quality-operations.md) §4). Where a gate is shared, it is in 09-quality §1.3.

### Phase 3.1: Meaning recall for candidates' recommendations

- The engine's recall pool (`POOL`, 400 jobs from OpenSearch with the page's filters, `matching/engine.ts`) gains a second source: the candidate's `candidate_self` vector against the jobs' vectors under the same filters (k = 200). The two pools are merged and de-duplicated before scoring.
- Scoring is unchanged, so a meaning-recalled job that scores under 45 is still not recommended. What changes is that good matches whose words differ ("Accounts Executive" for a "bookkeeper") get scored at all.
- The ranked-list cache (`match:jobs:<LIST_VERSION>:…`, `LIST_TTL` 600 s) is versioned by `LIST_VERSION`, `v2` today. This phase bumps it, and the key gains the model version.
- **Where it shows:** `/candidate/recommendations`, the dashboard's recommended jobs, recommendation emails and digests, and everything that reads `recommendedJobs` later (the Guide's `find_jobs_for_me`, connected agents).
- **Website:** no new control. A job recalled only by meaning adds one line to its "Why am I seeing this?" panel (§4): "Found because your profile and this job describe similar work."
- **Fallback:** an embedder or k-NN timeout (300 ms) or error means today's word pool, counted in `match_meaning_fallback_total` (§8). The scores never differ.
- **Cost:** one k-NN query per list refresh, cached 10 minutes per person; no model.
- **Switch and release:** `matching.meaningRecall`, R5. Shadow first: the console compares the recommended lists with and without meaning recall for test profiles and a sample of real ones (counts and score bands only); then on.
- **Gate:** 09-quality §1.3 "Recommendations".
- **Rollback:** the switch; the versioned cache key lets old lists expire within 10 minutes.
- **Tests:** §7 Recall and Engine.
- **Size:** medium.

### Phase 3.2: Meaning-assisted role and skill reading (owner's OK required)

- Today the role part (24) and skills part (26) read words through the vocabulary (role folding, `skillKey`, related-skill credit). When the vocabulary finds no relation, the part scores low or unknown.
- The change: when the vocabulary finds nothing, the similarity of the role titles (and of each unmatched skill to the job's skills) by meaning may give partial credit, capped below a vocabulary match (at most 60% of the part), and only above a high similarity calibrated on the matching-pairs set: 1,000 labelled pairs (same role / related / different) per language group (09-quality §1.1).
- **Because scores people see would move,** this phase runs in shadow for two weeks with a report: score shifts by band, alerts that would newly fire, Premium coach advice that would change. The owner decides from the report. Caches are versioned.
- **Switch and release:** `matching.meaningParts`, R9: shadow for two weeks, then on only with the owner's OK.
- **Gate:** 09-quality §1.3 "Matching pairs", then the owner's OK on the shadow report.
- **Rollback:** the switch; caches are versioned, so scores return to today's within 10 minutes.
- **Tests:** §7 Engine (the calibrated pair tests).
- **Size:** medium.

### Phase 3.3: Employers' matched candidates by meaning

- **Surfaces:** the job page's matched candidates (`candidatesForJob`, its pool `JOB_POOL` 300; `GET /api/v1/recommendations/candidates/:jobId`, job plans), "Recommended for you" on Find Candidates (`GET /api/v1/recommendations/candidates`, CV database plans, metered), close fits (`GET /api/v1/recommendations/employer/jobs/:jobId/close-fits`) and employer match alerts (`jobs/employer-match-alerts.ts`). Each gains meaning recall: the job's vector against candidates' employer-facing chunks (nested k-NN).
- **The filter is the compiler's.** The k-NN filter is the one `compile(subject, 'candidate', 'discover')` returns, the same one the CV search's gateway adapter uses (Stage 1 Phase 1.7): `DISCOVERABLE_CANDIDATE`, not blocking the company, no deletion request, and the plan's mode (CV database, or the job-matches mode for job plans). The query returns ids only (`fields.source`), so no masked field leaves OpenSearch. Below OpenSearch 3.1 that filter uses top-level fields only (Stage 1 Phase 1.3). The routes keep their chains, and those that take a job id add `requireJobAccess` (Stage 0 Phase 0.2).
- **When:** only after Stage 1 Phase 1.9's 2.19 step (AI-D28), the CV search's gateway adapter with its golden tests, and M12's metrics.
- Anonymous profiles are matched only on their non-identity chunks (skills, languages, education, certifications, and a current role that names no employer), so no "matched on" line ever names their work history.
- The engine scores the candidates as today; for other profiles, `inner_hits` tells the card which part of the profile matched ("matched on: Area Sales Manager, 2020–2023").
- **Metering unchanged:** only what's served is charged.
- **Website:** the "matched on" line on candidate cards (`components/matching/`), with its source in "Why am I seeing this?"; the Boosted label stays on boosted profiles. On phones the line wraps under the headline, and screen readers read it as part of the card.
- **Fallback:** words-only recall, which is today's list.
- **Switch and release:** `matching.employerRecall`, R5, after the gates above: shadow for 7 days (counts, score bands and leak checks), then staff, beta and on.
- **Gate:** the leak generator's employer-recall run at 0 (09-quality §1.3 "Leaks and paywall"), and the "Recommendations" gate on the employer side.
- **Rollback:** the switch.
- **Tests:** §7 Leaks.
- **Size:** medium.

### Phase 3.4: "Similar" everywhere, by meaning

| Where                                                | Change                                                                                                                                                                                                                                                                                                                                                                                        | Switch                      |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Similar jobs (job pages' related jobs, emails)       | Vector neighbours of the job under public filters, then the engine for the person (45+ in emails, as now)                                                                                                                                                                                                                                                                                     | `similar.jobs`              |
| Similar candidates (employer)                        | Vector neighbours of the candidate's chunks under the compiled policy filter; still loads on click and is metered (`GET /api/v1/employers/candidates/:candidateId/similar`)                                                                                                                                                                                                                   | `similar.candidates`        |
| Similar companies                                    | Vector neighbours of the company                                                                                                                                                                                                                                                                                                                                                              | `similar.companies`         |
| Companies hiring for you                             | Adds companies whose open jobs are near the candidate's self vector                                                                                                                                                                                                                                                                                                                           | `similar.companiesForYou`   |
| Vendor auto-match and vendor suggestions             | `relevanceOf` still decides; meaning adds vendors whose services read like the request                                                                                                                                                                                                                                                                                                        | `similar.vendors`           |
| Requirements for an agency (vendor job board, leads) | A "Best fit for your agency" order (below); newest first stays the default                                                                                                                                                                                                                                                                                                                    | `matching.vendorFit`        |
| Earlier applicants who fit (talent rediscovery)      | For a new job, people who applied to the company's earlier jobs and chose "keep me in mind" are found by meaning and scored by the engine, shown with the breakdown; contact rules as today. That opt-in is the product proposal's (C2, G4) and isn't built yet, so this row stays off until it exists. The proposal places rediscovery in Premium, Hiring Desk and CV Pro; the owner decides | `similar.rediscovery` (off) |

All additive: groups never collapse (the additive-only grouping rule). Stage 2 Phase 2.4's `similar_jobs` and `similar_companies` tools use the first and third rows with the guest subject, and ship with this phase in R5.

Why the last two rows: agencies work many client mandates at once, and recruitment firms are slightly more than a fourth of Naukri's revenue; rediscovery of earlier applicants is already sold by applicant-tracking vendors (Sources).

**"Best fit for your agency":**

- **Data:** a `SearchVector` kind `vendor_lead`: the lead's `requirementText` after `maskText` (contacts never enter it), or the linked job's `job` vector when `jobPostId` is set. It is made by the `search-embed` queue when a lead arrives or changes, deleted with the lead, and removed by `meaning-sweep` once the lead expires (vectors are deleted explicitly, never by cascade). Board jobs use their `job` vectors and the agency its `vendor` vector (services, places and industries).
- **Backend:** `GET /api/v1/vendor/jobs?sort=fit` and `GET /api/v1/vendor/me/leads?sort=fit`, with `newest` the default and today's chains (`vendors.manage`, `planGate(feature.vendor_leads)`).
  - The allowed ids come from today's Postgres rules first: `BOARD_JOB_WHERE` AND `marketplaceEmployerWhere(vendor)` for the board, and the seat's own vendor profile for leads. Best fit only reorders them, in memory, up to 10,000 ids; above that the list stays newest first with `meta.degraded`.
  - Each item gains `fit: { score, reasons[] }`. The score (0–100) comes from structured overlap with the agency's services, places and industries, as `relevanceOf` reads them, plus meaning similarity, which is at most 40% of it. Reasons come from the overlap ("Matches your service: IT staffing", "In your area: Pune"), never from a model.
  - Employer contacts stay hidden until a connect (`VendorEmployerConnect`), as today, and reasons never contain them.
- **Website:** a "Newest | Best fit" control on `/employer/vendor/jobs` and `/employer/vendor/leads`, kept in the URL (`?sort=fit`), with a reason line on each card. It is a labelled segmented control that works by keyboard; on phones it sits above the list.

**The phase as a whole:**

- **Fallback:** without vectors, every row falls back to today's lists (words, `relevanceOf`, newest first).
- **Cost:** k-NN queries and in-memory comparisons only; no model.
- **Switches and release:** the table's column, R5: each in shadow (the console compares each new list with today's), then on.
- **Gate:** today's similar lists pass their golden tests with the switches off; each row's shadow comparison is reviewed; the employer rows' leak runs are at 0.
- **Rollback:** each row's switch.
- **Tests:** §7 Similar and Vendors.
- **Size:** medium.

### Phase 3.5: Alerts by meaning

**"Jobs like this"** (candidates):

- A candidate can make any open job they may see the seed of an alert, with "Alert me to jobs like this" on the job's page (the public and the candidate job pages; guests get the sign-in prompt the page already uses).
- The dialog is today's alert dialog, filled in: the name "Like: <job title>", the place, pay and type filters taken from the job (the person may change them) and the frequency. It saves through the existing `POST /api/v1/candidates/me/job-alerts`, whose schema gains an optional `seedJobId`. The server checks that the person may see the job (public job rules), sets `kind: like_this` and keeps `seedTitle`. It embeds the seed job's title and must-haves into a row of its own (`SearchVector` kind `alert_seed`), frozen when the alert is made, because `meaning-sweep` deletes the vectors of jobs closed more than 30 days ago. Only the title is kept as text, for the alert list; never the description.
- New jobs inside the alert's filters and above its similarity floor (`similarityFloor`, taken from the job surface's strong threshold in `ai.meaning` and frozen on the alert) are scored by the engine for the person and sent at 60+ (`ALERT_MIN`), through today's job alerts (`process-alerts`), digests, budgets, cadence, quiet hours and opt-outs.
- **Weekly cap:** at most 10 jobs a week per "jobs like this" alert (`weeklyCount`, counted from the IST Monday in `weekStart`).
- **"Fewer like this":** one tap in the alert list (`POST /api/v1/candidates/me/job-alerts/:id/fewer`, audited `JOB_ALERT_UPDATE`) raises the floor by one step (0.02 of similarity); the third tap pauses the alert, and the list says so with a switch to turn it back on (`fewerLikeThis` counts the taps). Emails link to the alert list, where the button is; nothing changes on a GET, so mail scanners can't press it.
- **The alert list** (`/candidate/job-alerts`) shows these alerts as "Like: <title>", with the week's count ("4 of 10 this week") and the button.

**Alerts from a sentence** (candidates):

- Saving a search that was typed or spoken as a sentence keeps the understood filter tree and its semantic node: the words Stage 1's understanding didn't turn into filters. A sentence alert is an ordinary `filters` alert whose filters hold them. The node is stored flat, as `filters.semantic` (its words, at most 200 characters) and `filters.semanticLocale`, so both today's alert filters and today's saved-search schema (whose values are strings, numbers, booleans or string lists) take it unchanged. "Remote content writing in Hindi" then means that, not just its words.
- At run time the meaning part's vector comes from the question-vector cache (Stage 1 Phase 1.2). It scores within the filters and never widens them (Stage 1 Phase 1.4 item 11).
- Protected fields never come from a sentence (Stage 1 Phase 1.6 item 5).

**Employer talent alerts** (CV Pro and Enterprise saved searches):

- The same semantic node on saved CV searches (`SavedSearch.filters.semantic`, stored flat as above), run under the CV database policy: Phase 3.3's compiled filter, so deletion requests and blocking companies are excluded and anonymous profiles match only on their non-identity chunks.
- Delivered as today's `cv_search_alerts` digest, with counts of strong fits. The digest shows counts only; opening the results spends `SEARCH_RESULT` as today.
- **Website:** the CV search's existing "Save search" keeps the sentence and shows "Includes the meaning of: …" on the saved search, so the employer sees what the alert will look for.

**Vendor alerts** (Vendor Connect seats):

- A seat with `vendors.manage` and Vendor Connect (`feature.vendor_leads`) can save a job-board or marketplace search: `SavedSearch.searchType` gains `VENDOR_BOARD` and `VENDOR_MARKETPLACE`. For these two types, `/api/v1/saved-searches` checks the team permission and the plan as the board's own routes do (today it checks only that the person is signed in).
- The seat hears about new matching employers and board jobs, found under the vendor rules (`BOARD_JOB_WHERE` AND `marketplaceEmployerWhere`) and ordered by best fit (Phase 3.4).
- **Delivery:** a new digest category, `vendor_matches`, WEEKLY by default, inside the shared cap of 2 digests a day. `DIGEST_CATEGORIES` has no vendor audience today, so it uses the employer audience, gated by Vendor Connect. `schemas/digest-prefs.schema.ts` gains the key (it strips unknown keys), `services/notification-optout.service.ts` its label, and Settings → Notifications its row.
- A new daily tick, `digest-vendor-matches`, in the digest stagger, as the other digests have; the person's cadence decides whether it sends.
- WhatsApp: none (the decision recorded, as the WhatsApp rule requires).
- **Website:** "Save this search" on `/employer/vendor/jobs` and `/employer/vendor/employers`, and the saved list in the vendor area.

**Alerts made by voice:** after a voice search, "Alert me for this" (candidates) or "Save as talent alert" (employers) opens the same dialog, filled from the voice filter tree, and saves on a tap (stage-6 Phase 6.4 step 12, R5). An alert made by voice is exactly the alert the same typed search would make.

**Rules kept:** alerts never use the empty-search retry or relaxed matching. A new alert kind needs a WhatsApp decision: "jobs like this" and sentence alerts reuse the approved match templates (no new template); vendor alerts send none.

**Data** (appendix §1.10): `JobAlert` gains `kind` (`filters` or `like_this`, default `filters`), `seedJobId` (no foreign key, because the job may go), `seedTitle`, `similarityFloor`, `weeklyCount`, `weekStart` and `fewerLikeThis`; existing alerts stay `filters` and run unchanged. `SavedSearch.searchType` gains two values (a string column, so no migration; only its Zod schema changes). `SearchVector` kind `alert_seed` (appendix §1.7) is deleted with its alert and with the person's account.

**Website states:** saving shows a toast (`showToast`); a full weekly cap shows "You'll hear about more next week"; plan features a person lacks (talent alerts without CV Pro, vendor alerts without Vendor Connect) show today's upgrade prompt. Dialogs are sheets on phones; every control has a label and works by keyboard. All strings come from the Stage 8 catalogue (the candidate job-search and vendor areas); alert emails get their language variants in Stage 8 Phase 8.5.

- **Fallback:** without the embedder or vectors, "jobs like this" runs on the seed title's words, sentence and talent alerts on their words, and vendor alerts on their filters. Never relaxed matching.
- **Cost:** no model; one vector copy per seed; the k-NN queries are batched in the hourly `process-alerts` run.
- **Switches and release:** `alerts.likeThis`, `alerts.sentence`, `alerts.talentMeaning` and `alerts.vendor`, R5. Each runs in shadow for two weeks (alerts counted, not sent), then on.
- **Gate:** in shadow, no alert under 60 and every weekly cap holds; once on, if "fewer like this" taps pass 10% of a week's sends, the starting floor rises a step.
- **Rollback:** each switch; alerts made while it was on keep running on their words.
- **Tests:** §7 Alerts.
- **Size:** medium.

### Phase 3.6: Suggestions across languages and scripts

- **Concept suggestions:** a new `GET /api/v1/search/suggest/concepts?q=&kinds=role,skill,place,company&locale=&limit=10` (`searchLimiter`, `optionalAuth`, `validate`), beside `/suggest/skills`, `/suggest/places` and `/suggest/companies`. `locale` is the same parameter as appendix §2.3's contract and the gateway's `SearchRequest.context.locale`. It reads the lexicon index (Stage 1) in any script and shows the canonical English beside the native form ("लेखाकार · Accountant").
  - The existing `GET /api/v1/search/suggest` (29 categories, `category` required, cached 600 s, tagged by the suggestion lists, used by the forms) and its siblings (`/autocomplete`, `/suggest/*`, `/did-you-mean`, `/popular`) stay as they are. They may gain optional fields (`native`, `language`, `conceptId`) and nothing else; golden tests run per endpoint.
  - Suggestions taken from candidates' profiles go only where Stage 0 Phase 0.0 item 3 lets candidate suggestions go: employer seats with what the CV search needs (`feature.cv_db_access`, `candidates.search` and an ACTIVE seat) and staff by their permission. A free employer gets none.
- **Location boxes and typeahead in any script:** from R3 the places resolver behind the location inputs already finds approved lexicon place terms, native-script and romanised, each mapped to a place id, and `/suggest/places` and `/suggest/locations` return the optional `native` field (Stage 1 Phase 1.6 item 12, under `lexicon`). This phase adds the typeahead's website side, so "पुणे" typed into a location box offers "पुणे · Pune" as it is typed.
- **Website:** `frontend/src/hooks/use-search.ts` gains `useConceptSuggest(q, kinds, locale)` and `frontend/src/services/search.service.ts` `suggestConcepts()`. The search boxes and the location boxes (`components/search/PlacePicker.tsx`, `PlaceFacetField.tsx`) call it for non-Latin input, or for Latin input the existing autocomplete doesn't match, and show "पुणे · Pune". Choosing one sets the canonical value (place id, skill key or role), so filters, URLs and saved searches stay language-neutral. The dropdown keeps today's combobox behaviour (arrow keys, Enter, Escape); the native text carries its `lang`, so screen readers pronounce it.
- **Did you mean across scripts:** a Latin-script Hindi word with no results suggests its Devanagari or English concept.
- **Related searches by meaning:** neighbours of the question's vector in the shared public question list (job and company searches only; texts at least 5 different people searched in the last 30 days, whose words are lexicon terms or places; Stage 0 Phase 0.0), beside today's `significant_terms` chips. Never from CV searches, voice transcripts or Guide messages.
- **Profile suggestions** (free):
  - Free: skills the lexicon relates to skills the candidate already lists ("you list Tally; people who list Tally often add GST filing"), and, for freshers, the approved certifications and project ideas from the career-stage content (`careerStage()` decides first). No counts of what jobs ask for, and no gap list for a target role. They show as "Add to profile" chips in the profile editor's skills section and on the dashboard's profile card; a tap adds the skill to the form, and saving stays the person's own.
  - "What employers in your target roles ask for", with what the person lacks, stays Candidate Premium's skill-gap report (`GET /api/v1/recommendations/skill-gaps`, `feature.candidate_skill_gaps`). Free users see its existing locked preview (`SkillGapsCard`, `PremiumTeaser`) with a link to it. The free dashboard card "What entry-level jobs ask for" / "What jobs at your level ask for" (STAGE-FEATURES F2 and E3) stays exactly as it is.
  - The same boundary holds wherever suggestions appear: the Guide's profile improver (Stage 5 Phase 5.7a), the daily plan (Stage 4 Phase 4.7), digests and agents. "Skill gaps for a target role" is an entry of the derived-signal registry (`intelligence/policy/derived-signals.ts`), with a paywall-parity test for a free subject (03-monetization §5.2).
  - Later, and low priority: free course links from a list the owner approves.
- **Filter suggestions:** a chip "Add Bengaluru?" when the words imply it (Stage 1 Phase 1.6's suggested chips, under `understanding.<surface>`). Never a protected field.
- **Fallback:** without the lexicon index or the embedder, today's suggestion endpoints answer as now, and concept suggestions return nothing rather than an error.
- **Cost:** lexicon queries and cached question vectors; no model.
- **Switches and release:** `suggest.concepts` (concept suggestions, native place names in the typeahead, did-you-mean across scripts), `suggest.related` (related searches by meaning) and `suggest.profile` (profile suggestions), R5, each staff, then on. Stage 2 Phase 2.4's `suggest` tool ships with them.
- **Gate:** 09-quality §1.3 "Suggestions"; the existing endpoints' golden tests unchanged; the paywall-parity test for free profile suggestions.
- **Rollback:** each switch; the existing endpoints never changed shape.
- **Tests:** §7 Suggestions.
- **Size:** medium.

### Phase 3.7: Explanations in your language (paid, AI credits)

- The engine's `explainMatch()` (parts, binding limits, adjustments) and the coaches' outputs (`coach.ts`, `employer-coach.ts`) become a short explanation in the person's language, written on the fast lane (Claude Haiku 5.5 on Amazon Bedrock's India profile, thinking off) from those facts only. The prompt receives no free text about the person beyond what the engine already uses, no protected attributes, and, on the employer side, "Candidate A" instead of the name (the browser shows the real name).
- **Free:** the existing deterministic breakdowns, unchanged; their labels move into the Stage 8 message catalogue (the candidate and employer areas of Phase 8.2), so they're translated too.
- **Paid** (`feature.ai_match_explainer`, Candidate Premium, for candidates; `feature.ai_applicant_summaries`, Standard and up and the CV plans, for employers, for every match, with no strong-match limit): the written explanation is a Quick action, 1 credit, reserved before the call and settled after it; a failed call returns it (Stage 0 Phase 0.3). Where the bake-off shows the fast lane isn't good enough in a language, that language's explanation is written on the reasoning lane (Claude Sonnet 5) as a Reasoning turn, 15 credits, or stays deterministic only, as the owner decides.
- **Free credits never buy it:** "a match explained in words" is an entry of the derived-signal registry (03-monetization §5.2), and the request table of 03-monetization §3.3 maps `explain_match` to `feature.ai_match_explainer` and `explain_applicant` to `feature.ai_applicant_summaries`. The Guide's output check refuses it for a subject without the feature (Stage 5 Phase 5.4).
- **The candidate's say:** on the employer side the explanation is written only for candidates whose `ai-employer-summaries` consent allows AI summaries of their profile for employers (Stage 0 Phase 0.7; AI-D26 sets the default). Otherwise the employer gets the breakdown alone and pays nothing.
- **The company's say:** on the employer side the explanation sends a candidate's match facts to a model, so it falls under the company AI policy's `candidateSummaries` (Stage 0 Phase 0.2). With it off, the credit meter refuses it with 403 `AI_OFF_FOR_COMPANY`, and the breakdown stays.
- **Endpoints:**
  - `GET /api/v1/recommendations/jobs/:jobId/explanation?lang=`: `protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('matching.explainer')`, `explainLimiter`, `planGate({ require: ['feature.ai_match_explainer'] })`, `validate`, and the credit through the meter.
  - `GET /api/v1/recommendations/employer/applications/:applicationId/explanation?lang=`, beside the applicant breakdown route: `protect`, `restrictTo(EMPLOYER)`, `requireAiSwitch('matching.explainer')`, `explainLimiter`, `requireTeamPermission('applications.view')`, `requireJobAccess({ from: 'param' })` (resolved through the application), `planGate({ require: ['feature.ai_applicant_summaries'] })`, `validate`, the AI-D26 consent check, and the credit through the meter, which also checks the company's `candidateSummaries`. Another company's application answers 404.
  - `lang` must be a supported answer language and defaults to the person's answer language (`UserAiSettings.answerLocale`, Stage 8 Phase 8.1). `explainLimiter` allows 30 explanations an hour per account. The switch check makes the rollback real, and it also answers 403 `AI_NOT_AVAILABLE` for an account flagged under 18.
- **The Guide's tools:** `explain_match` (candidates) and `explain_applicant` (employers) call these routes as the person (act-as), with the effect `metered-read` in AI credits (Stage 5 Appendix A).
- **Cache:** 7 days per (candidate, job, engine version, language) for the candidate's own view, and per (company, application, engine version, language) on the employer side. A cached explanation costs nothing more and is never served across people or companies.
- **Website:** "Explain in my language · 1 credit" under the match details (`components/matching/MatchDetails.tsx`) and the applicant breakdown. States: locked (the existing Premium teaser); loading (a skeleton under the breakdown); the answer, labelled "Written by AI from your match details. Check it."; an error that says no credit was used; and, for employers when the consent is off, "An explanation isn't available for this profile", without the reason. The text carries its `lang`; on phones it opens under the breakdown.
- **Evaluation:** explanations are one of the "Writers and coaches" sets (09-quality §1.1): every sentence traceable to an engine fact, rated by two native reviewers in each first-wave language.
- **Fallback:** without a model, after a failed call, or with the paid pool at its cap: the breakdown alone, and the credit returned.
- **Cost:** a Quick action within ₹0.25 a credit, measured per language (03-monetization §3).
- **Switch and release:** `matching.explainer`, R9: staff, beta, on. Its line on plan cards appears only when it ships.
- **Gate:** 09-quality §1.3 "Writers and coaches" for explanations in each first-wave language, plus the consent and cross-company tests.
- **Rollback:** the switch; free breakdowns are untouched.
- **Tests:** §7 Explanations.
- **Size:** small-medium.

### Phase 3.8: Learning to rank (ready now, on only past a threshold)

- **Now:** with `ranking.ltr` at `shadow`, each search and recommendation page logs the features its served results had on the search's `SearchEvent` SEARCH row, in a new `rankFeatures` column (appendix §1.7; its migration is in appendix §4, and it is written only from R9): the first page only (at most 20 results), each with its id, position, word score, meaning similarity, engine score, freshness and paid tier. Numbers and ids only, never words. Clicks already join through `searchId` and `position`. `ai-retention-sweep` clears the column after 90 days; above 5,000 searches a day (a threshold in `ai.limits`) it logs a stable 1-in-4 sample by search id (capacity in 09-quality §6.1). Stage 4's behaviour events add signals only for people with personalisation consent.
- **Later,** when a surface has 50,000 searches with clicks and 2,000 applications: an offline model (gradient-boosted trees) per surface, trained off the server from an export of features, positions and clicks with no ids or words, and evaluated against the labelled sets and the click logs (counterfactual, position-debiased). It ships as an OpenSearch learning-to-rank rescore (the plugin is bundled from 2.19, Stage 1 Phase 1.9) or a re-rank in our code, with a fairness check (§4).
- Paid placement stays a separate, disclosed and labelled step after any learned ranking.
- **Switch and release:** `ranking.ltr`, R9: `shadow` logs features (and, once a model exists, works out its order without showing it); `on` re-ranks, per surface, only with the owner's OK.
- **Gate:** offline nDCG@10 at least 3% above today's order on the labelled sets and the click logs, no language mode worse, the fairness check passed, and the paid-placement golden tests unchanged.
- **Rollback:** the switch.
- **Tests:** §7 Ranking.
- **Size:** medium (later).

### Phase 3.9: Fresher-fair signals (optional; from the product proposal's R5)

- Freshers have little experience to match on. With the owner's OK, the engine gains (deterministically) credit for certifications, project technologies, field of study and internships, and meaning recall on project and internship chunks.
- Calibrated on the matching-pairs set's fresher pairs; a fresher with a relevant project and degree should reach "Good" for entry-level jobs.
- Shadow for two weeks with a report like Phase 3.2's.
- **Switch and release:** `matching.fresherSignals`, R9, with the owner's OK.
- **Gate:** on the labelled fresher cases, a fresher with a relevant project and degree reaches "Good" for entry-level jobs in at least 80%, and experienced candidates' scores move by at most 2 points.
- **Rollback:** the switch; caches are versioned.
- **Tests:** §7 Engine.
- **Size:** medium.

### Phase 3.10: A "top choice" flag (owner's OK required)

- A candidate can mark one application a month as their top choice. It can't be moved once given, and it resets on the 1st (IST). It is stored on the application (`JobApplication.topChoiceAt`, nullable, with a one-a-month index; migration M20), set through `PUT /api/v1/jobs/applications/:applicationId/top-choice` (`protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('topChoice')` (403 when off), a 403 for any request carrying act-as facts, audited `APPLICATION_TOP_CHOICE_SET`).
- The employer sees a "Top choice" chip on the applicant and can sort by it. It changes order among equal fits only, like "matched first"; it never changes the score.
- Free and never sold. Only the person sets it, by hand: the route refuses any act-as request (the Guide or a connected agent) and any automatic applying.
- **Website:** "Mark as top choice" on the candidate's application, with a confirmation that says it can't be moved and that one is allowed a month; the chip and the sort on the applicants lists.
- Why: AI cover notes and automatic applying make effort signals cheap, and one scarce signal a month keeps its value. Greenhouse's "Dream Job" works this way; Greenhouse says flagged candidates are 5 times more likely to be hired (a company claim).
- It needs nothing from Stage 1 and can ship on its own.
- **Switch and release:** `topChoice`, R5, with the owner's OK.
- **Gate:** the owner's OK, and §7's tests.
- **Rollback:** the switch hides the button and the chip; stored marks stay.
- **Tests:** §7 Top choice.
- **Size:** small.

### Phase 3.11: Career paths

- **Who it serves:** experienced candidates planning a move, and freshers choosing a first role. Today there is only "Next-level roles you're close to" (STAGE-FEATURES EP2, Candidate Premium, one band up) and the fresher coach's one broader role (Stage 5 Phase 5.7a). LinkedIn Premium's Next Role Explorer and Naukri's career navigation (Naukri Neo, July 2026) show multi-step paths with the skills to build (Sources).
- **Data** (appendix §1.10): `CareerPathEdge { fromConceptId, toConceptId, source: LADDER | OBSERVED, people, updatedAt }`, keyed by (from, to, source); it holds no personal data. A nightly job, `career-paths-build` (`scheduleRecurring` on the worker leader; the scheduler count goes up by one), rebuilds it:
  - `LADDER` edges from `matching/vocabulary.ts` role families and their level bands (Junior → Mid → Senior → Lead), plus role-to-role links the owner approves in the Lexicon tab;
  - `OBSERVED` edges from consecutive experience entries (one title to the next, both mapped to role concepts), counted once per person and kept only where at least 20 different people made that move. Only live accounts count (deletion requests excluded); anonymous profiles' work history never counts; no protected field is read. The privacy policy already says aggregated and anonymised data is used for analytics and research; the yearly review of notices (09-quality §7) checks that it covers these counts.
- **Backend:** `GET /api/v1/candidates/me/career-paths` (`protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('careerPaths')`, cached 5 minutes per person). `careerStage()` decides first: the experienced get 2–3 next roles from their current role; freshers get 2–3 first roles from their field of study, projects and target role. Each role carries:
  - its basis: "a common next step in this role family" (LADDER) or "23 people here made this move" (OBSERVED);
  - the open jobs for it now (a count, with the area it covers);
  - the free pay band of pay insights: the middle half of what open jobs at that level pay across India, shown only when at least 20 jobs back it ("from 140 jobs");
  - the skills its open jobs ask for most, as shares ("SQL in 78%"), with no mark for what the person lists or lacks.
  - The answer carries, per role, `topSkills: Array<{ skill, share }>`, the pay band, the open jobs and the basis. The personal `gaps` list is in the JSON only for a subject holding `feature.candidate_skill_gaps`; for everyone else it is left out, not masked or emptied.
- **Candidate Premium** (`feature.candidate_skill_gaps`, the feature that sells the skill-gap report, as 03-monetization §3.3 sets it; EP2's one-band-up reading stays under `feature.candidate_career_toolkit`) adds, on the same card:
  - what the person would need to add for each role (the scoped gap reading `skillGapReportWith` already does for EP2);
  - a "how to get there" plan: 3–5 steps written by the fast lane from engine facts only (the gaps, approved project briefs and certifications, open jobs), a Quick action at 1 AI credit, reserved and settled through the meter (Stage 0 Phase 0.3), fact-checked like the writers (09-quality §1.1), cached 7 days per (person, role, engine version, language), in the person's answer language. Route: `POST /api/v1/candidates/me/career-paths/plan` with `{ conceptId, lang }` (`protect`, `restrictTo(CANDIDATE)`, `requireAiSwitch('careerPaths.plan')`, `planGate({ require: ['feature.candidate_skill_gaps'] })`, `validate`, the credit through the meter; the Idempotency-Key header, so a retried click is charged once; exempt from audit because it changes no record, with its reason in `audit/route-exemptions.ts`). The plan has this route of its own and is never a kind of the Guide's drafts route;
  - a one-tap next-role alert: a Phase 3.5 job alert whose filter is that role (anyone can still make the same alert by hand, as today).
- **Free and paid:** the card is free; the personal gap list and the plan are Candidate Premium's. The gap list falls under the derived-signal registry's "skill gaps for a target role" entry, and the plan gets an entry of its own (03-monetization §5.2), so neither the Guide, the daily plan, a digest nor an agent can give a free person either in other words.
- **The Guide:** `get_career_paths` reads the card (free) and `plan_career_path` asks for the plan (Candidate Premium, Quick), through these routes as the person (Stage 5 Phase 5.7a).
- **Website:** a dashboard card (`components/candidate/career/CareerPathsCard.tsx`) beside the stage cards: 2–3 roles as rows, each number with its basis in plain words, "See open jobs" (a job search for the role), and the Premium parts as the existing locked preview for everyone else. States: a loading skeleton; "Not enough data yet for your role" when no edge passes its floor (never a guess); an error with retry. On phones the rows stack; every number is text, not only a chart; strings come from the Stage 8 catalogue.
- **Fallback:** the card needs no model; without the fast lane the plan says it isn't available and charges nothing.
- **Cost:** one nightly aggregation (seconds at today's 13 profiles); the plan's model cost inside the ₹0.25-a-credit rule.
- **Switches and release:** `careerPaths` (the card and the next-role alert), R6: staff, then on; `careerPaths.plan`, R8, once credits are charged, with its plan line only then.
- **Gate:** every observed move shown has at least 20 people; every number shows its basis; the paywall-parity test passes for a free subject (no gaps and no plan by any route; a free candidate's raw answer has no `gaps` field); the owner reviews the ladders for the first wave's top 50 roles.
- **Rollback:** the switches; the table is rebuilt every night.
- **Tests:** §7 Career paths.
- **Size:** medium.

### Voice in recommendations, alerts and matching (built in Stage 6)

- `/candidate/recommendations` and a job's matched candidates get voice targets and field scopes in stage-6 Phase 6.6 (R5). On metered surfaces voice searches once, at the end-of-speech decision, never speculatively.
- The employer's recommended and similar candidates (metered) take no filters, so they get no voice box; voice reaches them through the Guide, always with a card (stage-6 Phase 6.7, R9).
- After a voice search, "Alert me for this" and "Save as talent alert" make Phase 3.5's alerts.
- Voice intents for alerts, "jobs for me" and "why is this a match" come with the Guide's voice commands (stage-6 Phase 6.7, R9) and call this stage's routes as the person.

### Staff: Assisted Hiring sourcing and match reviews (built in Stage 7)

- Staff source candidates for Assisted Hiring requests through `GET /api/v1/super-admin/assisted-hiring/:id/candidates` (`assisted_hiring.profiles.add`). In stage-7 Phase 7.1 this becomes the CV search through the staff subject, with that permission compiled into the filter, so this stage's meaning recall, engine scores and "matched on" lines reach staff under the same discovery rules (deletion requests, blocking companies, anonymity), and staff reads are logged (`audit/reads.ts`).
- Staff see the engine's breakdowns. They never get explanations written on a company's credits (Phase 3.7).
- The fairness view (§4) is the staff view of this stage's outputs.

## 4. Fairness and transparency

- Recommendation and ranking inputs exclude protected attributes (§2). The console's fairness view compares who is recommended or shortlisted with who applied, by the attributes candidates chose to share, in aggregate only (groups of 20 or more), for staff with `analytics` permissions.
- **"Why am I seeing this?"** on recommended jobs and candidates shows the engine's reasons and, when meaning recalled it, "Found because your profile and this job describe similar work". It is a button on each card that opens a small panel (keyboard reachable; Escape closes it and focus returns), never a hover-only tooltip.
- **Paid placement is labelled and the order is explained.** The labels and the "How results are ordered" line come from Stage 0 Phase 0.0 item 7 (before 1 Jan 2027, AI-D32) and stay on every list this stage changes: recommendations (a paid tie-break among equal ranks, `paidTier`), matched and recommended candidates (top visibility and boosts), and the similar lists. The line names relevance (the engine's fit), freshness, followed companies, paid boosts and the matched-first tie-break, and links to the help answer on ordering. Phase 0.0 item 7's test, that every paid-ordered result carries its label, runs on every list here.
- Top choice changes order only among equal fits, and only the candidate sets it.
- The yearly dark-pattern self-audit (AI-D30) screenshots these lists, their labels and the alert controls in each language.

## 5. Integrity rules

1. Scores come only from the engine; meaning changes recall (and, after Phase 3.2's approval, partial role and skill credit within caps).
2. Employer-side meaning recall runs only on the compiler's filter and fields (the same as the CV search's gateway adapter), on employer-facing chunks without protected fields; anonymous profiles only on their non-identity chunks; never people who asked for deletion.
3. Paid placement is a separate, labelled step; every list here keeps the labels and the ordering line of Stage 0 Phase 0.0 item 7.
4. Free suggestions never include a target-role gap list, a career-path gap list or a written explanation; each paid output is in the derived-signal registry with a paywall-parity test.
5. Alerts keep every existing budget, cadence, quiet hour, opt-out and channel rule; a new digest category joins the shared cap; nothing changes on a GET.
6. Every changed list's cache key carries the model and engine versions (`LIST_VERSION`).
7. Related searches and other shared lists come only from job and company searches that at least 5 people made.
8. Explanations and plans are written only from engine facts, only where the person's plan and, for employers, the candidate's consent allow, and are charged as Quick actions.
9. Best fit and the similar lists only reorder or add within what today's rules allow; contacts stay behind their existing gates.
10. Career paths show a move only when at least 20 people made it, and every number shows its basis.
11. The existing suggestion endpoints keep their shapes.

## 6. Problems to expect

| Problem                                                             | Handling                                                                                                                        |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| More recall means more borderline matches                           | The engine's thresholds don't move; borderline jobs still fall under 45                                                         |
| Phase 3.2 shifts scores and Premium advice                          | Shadow report and the owner's decision; versioned caches; a switch to undo                                                      |
| "Jobs like this" alerts send too much                               | Digest budgets and cadence apply; a weekly cap per alert; one-tap "fewer like this"; the floor rises if taps pass 10% of sends  |
| A "jobs like this" seed job closes and the sweep deletes its vector | The alert keeps its own copy (`alert_seed`)                                                                                     |
| Mail scanners open the "fewer like this" link                       | The link opens the alert list; only the button there changes anything                                                           |
| Vendor alerts crowd out other digests                               | The shared cap of 2 a day decides; weekly by default                                                                            |
| Agencies dislike a reordered board                                  | Newest first stays the default; best fit is a choice                                                                            |
| Best fit reveals an employer before a connect                       | It reorders only what the board already shows; reasons never include contacts                                                   |
| Free suggestions give away Premium's skill gaps                     | Free suggestions use only related skills and approved fresher content; target-role gaps are a derived signal with a parity test |
| Career paths built on thin data look precise                        | Ladders first; observed moves only from 20 people; every number shows its basis; "not enough data" rather than a guess          |
| Rediscovery reaches people who didn't ask for it                    | Only applicants who chose "keep me in mind"; off until that opt-in exists                                                       |
| Top choice becomes a mass signal                                    | One a month, can't be moved, set only by hand                                                                                   |
| Explanations sound confident about guesses                          | Written only from engine facts; numbers checked; free text about people never in the prompt                                     |
| An explanation is weak in one language                              | Gated per language by native reviewers; that language uses the reasoning lane or stays deterministic, as the owner decides      |
| A suggestion endpoint changes shape and breaks a form               | The new concept endpoint is separate; golden tests per existing endpoint                                                        |
| An alert made by voice differs from the typed one                   | Both come from the same filter tree; a test compares them                                                                       |

## 7. Tests

- **Recall:** on the labelled sets, recommendations' recall at 50 improves for paraphrased roles, with no change for exact roles.
- **Engine:** existing matching suites unchanged with each switch on; Phases 3.2 and 3.9 have their own calibrated pair tests.
- **Leaks:** employer-side meaning recall with generated subjects and candidates, including anonymous (no "matched on" from work history), private, unsearchable, blocking and deletion-requested ones; nothing before the 2.19 gate; the k-NN filter equals the CV search adapter's compiled filter (a golden test); routes that take a job id refuse a seat without access to it.
- **Similar:** today's related jobs, similar candidates, similar companies and vendor auto-match lists unchanged with the switches off; similar candidates stays metered and loads on click.
- **Vendors:** best fit only reorders the allowed board ids (generated vendors and boards); a seat sees only its own leads; contacts stay hidden until a connect; newest stays the default; a lead's `vendor_lead` vector goes with the lead.
- **Alerts:** no relaxed matching; budgets and opt-outs respected; WhatsApp template reuse; `alert_seed` survives the sweep and is deleted with the alert and with the account; the weekly cap and "fewer like this" (each tap raises the floor; the third pauses the alert, and turning it back on works); the email link changes nothing on a GET; a seed job the person may not see is refused; sentence alerts never widen their filters; `vendor_matches` stays inside the shared cap and needs Vendor Connect and `vendors.manage`; `/saved-searches` refuses vendor types without them; an alert made from a voice tree equals the typed one.
- **Suggestions:** golden tests per existing endpoint (shapes unchanged); concept suggestions in every first-wave script and in romanised Hindi and Tamil; the location boxes' typeahead shows "पुणे · Pune" for "पुणे" and for "Puney", and choosing it sets Pune's place id; a free employer, and a seat without `candidates.search`, get no profile-based concepts from `/suggest/concepts`; related searches never drawn from CV searches, voice or Guide text; free profile suggestions hold no job-demand counts or target-role gaps, checked for a free subject through the screen, the Guide and the daily plan.
- **Explanations:** every sentence traceable to an engine fact (a checker matches numbers and named parts); no protected attributes or names in prompts; with the candidate's consent off, the employer route returns the breakdown only and charges nothing; with the company's `candidateSummaries` off, it answers 403 `AI_OFF_FOR_COMPANY` and charges nothing; with `matching.explainer` off, both routes answer 403; the 31st explanation in an hour is refused by `explainLimiter`; another company's application answers 404; a seat without access to the job is refused; credits reserved, settled and returned on failure; caches never cross people or companies.
- **Ranking:** the feature log holds numbers and ids only; the paid-placement golden tests hold with a learned order; the order changes only with `ranking.ltr` on.
- **Top choice:** one a month, reset on the 1st (IST); never changes a score; refused for act-as requests (the Guide and connected agents); refused with `topChoice` off.
- **Career paths:** an observed move made by 19 people never shows; every number carries its basis; no protected field is read; anonymous work history and deletion requests never count; a free subject never gets the gaps or the plan, through the card, the Guide, a digest or an agent, and a free candidate's raw answer, like the Guide's `get_career_paths` result, has no `gaps` field; a retried plan request with the same Idempotency-Key is charged once, and a failed one returns its credit; `careerStage()` decides first.
- **Accessibility** (09-quality §2): axe and keyboard runs of the alert dialog and list, the "Newest | Best fit" control, "Why am I seeing this?", the career-path card and the explanation panel; 320 px layouts.
- **End to end** (Playwright on staging): a candidate makes a "jobs like this" alert and taps "fewer like this"; a vendor switches the board to best fit; a free candidate sees the career-path card with its locked parts; an employer with the consent off sees no explanation and no charge.

## 8. Monitoring, rollout and cost

- **Metrics** (Prometheus):
  - `match_recall_total{surface, source}` (words, meaning, both), `match_recall_seconds{surface}` and `match_meaning_fallback_total{surface, reason}`;
  - `alerts_sent_total{kind}` (filters, like_this, sentence, talent, vendor), `alerts_capped_total{kind}` and `alerts_fewer_total`;
  - `similar_requests_total{surface}` and `vendor_fit_requests_total{list}`;
  - `suggest_concepts_total{script}` and their zero-result rate;
  - `explanations_total{side, lane, language, outcome}` and the credits they spent;
  - `career_paths_edges{source}`, `career_paths_build_seconds` and `career_paths_shown_total`;
  - `top_choice_set_total`.
- **The AI console:** the shadow comparisons of Phases 3.1, 3.3 and 3.4 (counts and score bands only), alerts by kind (sent, capped, "fewer like this", opt-outs), explanations by language (calls, failures, credits), career paths (edges by source and how many pass the floor) and the fairness view (§4), each chart with a table view.
- **Alerts** (`app-alerts.yaml`, each with a runbook row in 09-quality §5): `MatchRecallFallbackHigh` (more than 20% of recommendation lists built without meaning recall for 30 minutes), `AlertRunSlow` (a `process-alerts` run over 30 minutes, or two failed runs in a row), `ExplainerErrorRateHigh` (more than 5% of explanation calls failing over an hour), `CareerPathsBuildFailed` (no successful build for 36 hours).
- **Switches:** those named in each phase, all in 01-architecture §10 and appendix §5.4: `matching.meaningRecall`, `matching.meaningParts`, `matching.employerRecall`, `similar.<surface>`, `matching.vendorFit`, `alerts.likeThis`, `alerts.sentence`, `alerts.talentMeaning`, `alerts.vendor`, `suggest.concepts`, `suggest.related`, `suggest.profile`, `matching.explainer`, `ranking.ltr`, `matching.fresherSignals`, `topChoice`, `careerPaths` and `careerPaths.plan`.
- **Cost:** no model except Phase 3.7's explanations and Phase 3.11's plan (Quick, 1 credit each, from the paid pool); vectors for alert seeds and leads are a few thousand rows; one k-NN query per list refresh, cached 10 minutes; one nightly aggregation; the ranking feature log's storage. Capacity is in 09-quality §6.1.

## 9. Files

**Changed:**

- Backend: `matching/engine.ts` (recall sources, the `LIST_VERSION` bump), `matching/score.ts` (Phase 3.2 only, behind its switch), `matching/features.ts` (Phase 3.9), `jobs/matching.worker.ts`, `jobs/employer-match-alerts.ts` and `jobs/job-alert.worker.ts` (alerts by meaning), `services/digest-policy.service.ts` (`vendor_matches`), `schemas/digest-prefs.schema.ts`, `services/notification-optout.service.ts`, `jobs/recurring-digests.queue.ts` (`digest-vendor-matches`), `schemas/job-alert.schema.ts` and the job-alert controller (`seedJobId`, "fewer like this"), `schemas/saved-search.schema.ts` and the saved-search controller (vendor types and their checks), `services/vendor.service.ts` and `controllers/vendor.controller.ts` (`sort=fit`), `routes/recommendation.routes.ts` (the two explanation routes), `routes/candidate.routes.ts` (career paths, "fewer like this"), `routes/search.routes.ts` (`/suggest/concepts`) and the existing suggestion controllers (optional fields only), the places resolver (lexicon place terms), Prisma (`JobApplication.topChoiceAt`, the `JobAlert` fields, `SearchEvent.rankFeatures`).
- Website: `hooks/use-search.ts` and `services/search.service.ts` (concept suggestions), `components/search/PlacePicker.tsx` and `PlaceFacetField.tsx`, `components/matching/*` (matched-on lines, explanations, the Top choice chip), the recommendations, applicants and Find Candidates pages, the job pages ("Alert me to jobs like this"), `/candidate/job-alerts`, the vendor job board, marketplace and leads pages (best fit, saved searches), the candidate dashboard.

**New:** `backend/src/intelligence/search/similar.ts`, `intelligence/understanding/suggest.ts`, `intelligence/prompts/match-explainer.prompt.ts`, `intelligence/prompts/career-plan.prompt.ts`, `services/career-paths.service.ts` and its job, `CareerPathEdge` (Prisma), `components/candidate/career/CareerPathsCard.tsx`, the fairness view in the AI console.

**Recurring jobs:** `digest-vendor-matches` (a daily tick) and `career-paths-build` (nightly); the scheduler's list grows by 2 in this stage.

## 10. Done means

- Meaning recall is live for candidates' recommendations, and for employers' matched candidates after the 2.19 gate and the CV search's gateway adapter, each after its shadow review.
- "Jobs like this", sentence alerts, talent alerts and vendor alerts are live within their budgets and caps.
- Suggestions work in every first-wave language and script (Latin, Devanagari, Bengali, Tamil, Telugu, Kannada) and in Latin-script Hindi and Tamil, the location boxes' typeahead included; the existing endpoints' golden tests are unchanged; free profile suggestions hold no paid output.
- Paid explanations are live in the first-wave languages (R9); free breakdowns are unchanged.
- Career paths are on the candidate dashboard, with the Premium parts behind Candidate Premium.
- Top choice is live.
- Every list this stage changes carries its paid labels and the ordering line.

## Sources

Checked 16 Dec 2026.

- Greenhouse's "Dream Job" ([announcement](https://www.greenhouse.com/newsroom/greenhouse-launches-dream-job-to-fix-job-hunting-and-boost-candidates-chances-of-getting-hired), [for job seekers](https://greenhouse.com/for-job-seekers)).
- Recruitment firms are "slightly more than a fourth" of Naukri's revenue, and AI-Rex has a version for consultants ([Info Edge investor call, 14 Aug 2026](https://www.infoedge.in/pdfs/financial_pdfs/f_Earnings/investor-concall-transcript-14aug26.pdf)).
- Talent rediscovery as a shipped product ([Ashby](https://ashbyhq.com/ai)).
- Career paths elsewhere: LinkedIn's Next Role Explorer ([LinkedIn Help](https://www.linkedin.com/help/learning/answer/a6231389)); Naukri Neo's career navigation, July 2026 ([report](https://www.investywise.com/?p=96969)).
- Code read for this file (16 Dec 2026): `matching/engine.ts` (`POOL` 400, `JOB_POOL` 300, `LIST_VERSION` v2, `holdsPremium`), `controllers/recommendation.controller.ts` (`/skill-gaps` locked for free users), `routes/recommendation.routes.ts`, `routes/vendor.routes.ts`, `services/vendor.service.ts` (`BOARD_JOB_WHERE`), Prisma `JobAlert`, `SavedSearch` and `VendorLead`, `services/digest-policy.service.ts`, `services/pay-insights.service.ts` (the 20-job floor), `docs/candidate-career-stage/STAGE-FEATURES.md` (F2, E3 and EP2).
