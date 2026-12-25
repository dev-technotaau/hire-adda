# Stage 0: Foundations

16 Dec 2026 · Part of the [intelligence programme](README.md) · **Planned, not built.** Code facts checked at commit 349f9444.

- **Needs:** nothing. Decisions before it starts: AI-D32 and AI-D38 (Phase 0.0); AI-D12, AI-D13 and AI-D39 (Phase 0.2); AI-D2, AI-D3, AI-D23 and AI-D31 (Phase 0.4); AI-D18 and AI-D25 (Phase 0.5); AI-D11, AI-D26 and AI-D29 (Phase 0.7). AI-D40 sets the daily cap on AI-made applications that Phase 0.8's guard enforces (a setting, 10 to start); it is needed before Stage 2 Phase 2.5 and the Guide's general release. The owner also approves the new text of six help answers and the word for the paid label (Phase 0.0). AI-D44 may add a ninth Phase 0.0 fix: the CV search's "Recent searches" tied to the company (planned in stage-4 Phase 4.3 until then).
- **Unlocks:** every other stage.
- **People see:**
  - Phase 0.0: six corrected help answers; a popular-searches list without CV searches; a paid label on promoted jobs and boosted profiles, with a "How results are ordered" line; accounts that asked for deletion leaving employers' searches at once, with "Keep my account" when they sign in again; a locked chip instead of a plan-gated filter when the plan can't be checked.
  - Phase 0.2: the team permission additions and job approval; owners' AI controls for the company, a department or a job, and AI-assisted actions in Team → Activity (both hidden until the first employer AI feature ships).
  - Phase 0.6: a public list of AI vendors at `/legal/ai-vendors` (linked once the first AI vendor receives personal data).
  - Phase 0.7: an 18+ confirmation at sign-up and on every other way an account is made; the AI & privacy settings (hidden until the first AI feature ships); the rules notice every three months; two new help-desk categories (AI answers, accessibility).
  - Everything else is invisible to customers. Staff get the AI console (Phases 0.6 and 0.6b).
- **Size:** large (11 phases: 0.0 to 0.9 and 0.6b, each shippable on its own).

## 1. Goal

Build the parts every later stage leans on, so no stage invents its own rules, and fix what is wrong today first, so nothing new is built on it:

0. today's eight problems fixed, each with a regression test: leaks, untrue help answers, accounts that asked for deletion still being found, unlabelled paid placement and a plan check that fails open;
1. one answer to "who is asking and what may they see" (subject, policy compiler, filter tree, masks), with every plan check failing closed;
2. the team permissions the Guide must respect (publish, contacts, AI spending, per-job access on every route, departments, job approval) and the company's own AI controls;
3. AI credits inside the billing engine, reserved and settled safely, with free credits that can't be farmed;
4. one gateway to language models, measured, capped by spend pools and safe;
5. records, conversations, traces and audit entries for AI work;
6. switches, kill switches and an operations console that shows traces, prompts, evaluations and safety before any AI feature reaches people;
7. consent and notices that meet the DPDP Act and Rules;
8. a way for software to act as a person, and nothing more;
9. a cache that can never block the job queues, and a safe home for money and security state.

**Order inside the stage:**

- Phase 0.0 comes first: Phase 0.1's parity run expects today's problems already fixed.
- The switch service (Phase 0.6) comes before any phase that reads a switch; the Redis split (Phase 0.9) comes before any phase that keeps money or security state (Phases 0.3, 0.4, 0.6b and 0.8).
- Phase 0.1 comes before Phase 0.2's job access, which enters through the compiler's rules.
- Phase 0.5's records come before the bake-off (Phase 0.4) and act-as (Phase 0.8), which write to them.
- Phase 0.6b comes after Phases 0.5 and 0.6 (its tabs read 0.5's records inside 0.6's console) and before any AI feature reaches staff or beta users.
- Phases 0.3 and 0.7 can run alongside the others.
- Releases (09-quality §9): R1 holds Phases 0.0, 0.1, 0.6 and 0.2; R2 holds 0.9, 0.3 to 0.5, 0.6b, 0.7 and 0.8.

Every phase states its switch, gate, rollback, tests and size.

## 2. Phases

### Phase 0.0: Fix today's leaks first

Checking the plan against the code (at 349f9444) found eight things that are wrong today. Each is fixed in its own commit, with its own regression test, before the parity run and before anything in this programme reads the data involved. They are the first entries of the known-deviations list (`intelligence/policy/rules/DEVIATIONS.md`, Phase 0.1), so the parity run expects the fixed behaviour, and 00-baseline §14 lists all eight.

1. **Error reports carry cookies and personal data.**
   - Today: the website's server and edge Sentry configs (`frontend/sentry.server.config.ts`, `frontend/sentry.edge.config.ts`) set `sendDefaultPii: true` with no `beforeSend`. By Sentry's documented defaults, a server error then carries the request's cookies (the access and refresh tokens), headers and IP address to Sentry's US ingest; the installed version's exact behaviour is confirmed by the test below. The backend's `beforeSend` (`backend/src/instrument.ts`) removes only `authorization`, `cookie` and `x-csrf-token`, so `x-bff-secret` gets through.
   - Fix: on every route, both apps send no cookies and no credential headers, keeping only an allow-list of headers (`content-type`, `user-agent`, `accept`, `x-request-id`). The backend sends request bodies today, removing only named keys, so on the AI routes and the routes that carry personal text to them both apps also drop request bodies and IP addresses: `/api/assist/*`, `/api/v1/assist/*`, `/api/v1/search`, `/api/v1/voice/*`, `/api/v1/internal/*` (understanding, voice summaries, OAuth), `/api/v1/safety/*`, `/api/v1/super-admin/ai/*`, `/api/v1/employer/ai/*`, `/api/v1/behavior/*`, `/api/v1/me/searches`, `/oauth/*` and `/mcp`. This is the one list; 02-security §12 points to it. Sentry joins the transfer register (02-security §10) with what it may receive.
   - Test: a fake error through each AI route and through one ordinary route; the captured event holds no cookie, credential header, body or IP where the rule says so.
2. **The shared popular-searches list leaks CV searches.**
   - Today: `addToSearchHistory` (`services/search.service.ts`) adds every search a signed-in person makes in the shared `SearchBar` (`POST /api/v1/search/history`), CV searches included, to one global Redis list (`search:popular`), with no per-person count, no minimum and no expiry. `GET /api/v1/search/popular` is public, and the shared `SearchBar` shows the top 5 to everyone when the box is empty, on the home page and on the employer CV search alike. An employer's search for a candidate by name, or any text a signed-in user posts again and again to `/search/history`, can reach the home page.
   - Fix (the shared-lists rule, 02-security §3.4): the list takes only job and company searches, never CV searches, voice transcripts or Guide messages; a text is listed only once at least 5 different people searched it in the last 30 days; each person counts once per text per day; entries expire after 30 days; a text holding a phone number or an email address (`maskText` finds them) is never listed. The same rule governs every later shared list: question warm-up, related searches and evaluation sets. Those lists read `SearchEvent`, and take only rows typed on a page (`input` typed, or empty for rows written before migration M12 adds the column), so a voice search on `/jobs` never counts.
   - Guard for later stages: `recordSearch` (`services/search-history.service.ts`) gains a `source` (typed, voice, guide, agent). Voice, Guide and agent rows are written with `pagePath ''` and `pageHash = keyHash('')`. The 30-minute sweep (`fillSearchPages`) fills only rows whose hash is missing, and `''` is already in `NOT_POPULAR_PAGES`, so only typed searches can reach the popular-searches sitemap. Whether typed searches also need the 5-people floor before they become sitemap pages is AI-D33 (recommended: yes, before launch).
   - Test: a CV search never reaches the list; a text from 4 people isn't listed; one person repeating a text counts once; a voice, Guide or agent row stays page-less through two sweep runs and is in no popular list; a text that 5 or more people searched by voice never reaches any shared list.
3. **Candidate suggestions and corrections reach any employer.**
   - Today: autocomplete and did-you-mean over the candidates index answer any EMPLOYER account (`seesCandidates`, `controllers/search.controller.ts`), with no plan, no `candidates.search` and no active seat. Autocomplete keeps a 2-person floor; did-you-mean has none. Did-you-mean's check query (`collate`) filters open jobs on the jobs index and nothing on the candidates index, which also holds private profiles and those with résumé search off, so a correction can come from words only hidden candidates use.
   - Fix: candidate suggestions and corrections need what CV search needs (`feature.cv_db_access`, `candidates.search` and an ACTIVE seat; staff by their permission), and every did-you-mean check query carries its index's discovery filter (for candidates, `DISCOVERABLE_CANDIDATE` and `blocksCompanyQuery`). Every later suggestion drawn from candidates' profiles, Stage 3's concept suggestions included, follows the same rule.
   - Test: a free employer and a seat without `candidates.search` get no candidate suggestions; a word only a private profile uses is never offered; once Stage 3 adds `/suggest/concepts`, a free employer gets no concepts drawn from candidates' profiles there either.
4. **Public job search honours a caller's `postingVisibility`.**
   - Today: `GET /api/v1/jobs` (optional sign-in) reads `postingVisibility` from the query string (`controllers/job.controller.ts`). `validate()` merges the parsed query into `req.query` with `Object.assign`, so undeclared keys survive, and the search (`services/search.service.ts`) and its database fallback (`services/job.service.ts`) use the caller's value instead of PUBLIC or BOTH. So `?postingVisibility=INTERNAL` would list "Internal Only" jobs to anyone. Found by reading the code; the first step is a test that shows it.
   - Fix: `postingVisibility IN (PUBLIC, BOTH)` is a policy node for every subject except the company's own seats and staff; a caller's value can only narrow inside it. Making `validate()` drop undeclared query keys everywhere is worth doing as a separate change, with its own tests.
5. **Six help answers say untrue things**, and the agent search already serves them to AI agents (`searchFaqsScored`). In `frontend/src/data/faqs/faqs.en.ts`, repeated by the five translations:
   - `languages-supported` says the matching engine understands queries in all major Indian languages and that the interface is being translated "through 2026": there is no Indian-language matching, and the interface is English only;
   - `contact-support` offers "in-app chat support": no chat exists;
   - `mobile-app` says apps launch "in Q3 2026": that has passed, and there is no app;
   - `candidate-resume-upload` says "10 MB max" and that you pick a résumé per application: the limit is 5 MB (`routes/candidate.routes.ts`), and an application takes the profile résumé;
   - `employer-urgent-badge` (line 557) promises Urgent jobs "a +20 ranking boost in candidate searches": the job search boosts only `isPremium` (20) and `isFeatured` (15) (`services/search.service.ts`, the `function_score` functions), never urgency;
   - `vendor-priority-leads` (line 732) promises Vendor Connect "a +5 ranking bonus in the matching score": since 4 Nov 2026 priority only breaks ties between equally good fits (`previewMatches`, `services/vendor.service.ts`).
   - Fix: the owner approves new text for all six; English and the five translations change together, and Bengali, Marathi, Tamil and Telugu gain the `whatsapp-support-channel` answer they lack.
   - **The claims test.** An audit of all 83 answers puts every checkable claim into a claims table next to the answers (`frontend/src/data/faqs/claims.ts`): the answer id, the claim's kind (ranking, badge, limit, quota, window, price, validity or language) and the code fact it must match. A test in each app checks its side:
     - ranking claims against the `function_score` weights and `previewMatches`' ordering;
     - badges, limits, quotas and windows against the constants and routes that enforce them (the 5 MB upload limit, for one);
     - languages against the languages the site offers.
   - Prices and validity aren't checked against `seed-plans.ts`, which never holds production prices (the owner edits them in the plan editor). The help-source build (Stage 2 Phase 2.0) compares each price or validity claim with the live catalogue (`GET /api/v1/plans`) at every build; a mismatch removes that passage from the help sources and opens a staff work item until the owner fixes the answer.
   - Any other mismatch fails CI. The test runs before every AI release, because these answers ground AI answers (Stages 2 and 5).
   - Test: a changed `function_score` weight, upload limit or language list fails the claims test; a plan price edited in staging removes the matching passage at the next build.
6. **Accounts that asked for deletion stay discoverable.** *Built 23 Dec 2026, outside this programme (`backend/src/account-deletion/`), with the purge of AI-D38. What is left for this phase: the banner in every help language, and the Needs Attention queue (super admins are told of a stuck deletion instead). Later stages add their own tables to `account-deletion/forget.ts` and `services/account-export/collect.ts`; two tests that read the schema fail until they do.*
   - Today: `requestAccountDeletion` (`services/auth.service.ts`) only sets `deletionRequestedAt` and ends the person's sessions and their seats on employer teams (`releaseSeatsForDeletedAccount`; an owner with team members must hand the company over first). `LIVE_CANDIDATE` (`candidate-visibility.ts`) and `INDEXED_CANDIDATE` (`search-scope.ts`) check only `isActive` and `isSuspended`, so the CV database, similar candidates, recommendations and Assisted Hiring shortlists keep showing the person, and the User search-sync trigger doesn't watch the column. `candidate-data/filters.ts` and `vendor.service.ts` already leave such accounts out. Nothing ever purges the account, though the email promises it is "permanently deleted after 30 days" (`templates/email/auth.ts`). Nothing clears the request either, though the same email says signing in cancels it.
   - Fix: `deletionRequestedAt: null` joins `LIVE_CANDIDATE` and `INDEXED_CANDIDATE` (kept equal by their test), so `DISCOVERABLE_CANDIDATE` and every search, recommendation and shortlist drop the person at once; the database re-check behind search results and saved lists (`keptAway` in `candidate-visibility.ts`) gains the same condition for discovery; a migration adds `deletionRequestedAt` to the columns `User_search_sync_update` watches, so the index drops them within the sync's usual delay. Only discovery stops: an application the person made stays visible to that company until the purge, because the consent rules stay company-wide.
   - Cancelling: signing in again within the 30 days shows "Your account is due for deletion on 14 Jan 2027" (the request's date plus 30 days) with "Keep my account". Choosing it clears `deletionRequestedAt` (audit `CANCEL_ACCOUNT_DELETION`, next to today's `REQUEST_ACCOUNT_DELETION`), and the sync trigger puts the profile back. Team seats the request ended don't come back on their own: the company's owner invites the person again. The banner meets the site's accessibility rules and is in every help language. The deletion email's "log in to cancel" line and its "Sign In to Cancel" button (`templates/email/auth.ts`) change to say: sign in and choose "Keep my account" (AI-D38).
   - **Billing records survive a deletion.** Today `deleteUser` (`services/admin.service.ts`) calls `prisma.user.delete`, and `Invoice`, `Order`, `Payment` and `GstInvoiceRequest` cascade on `userId`, so deleting an account (today, by staff) erases its GST invoices, orders and payments. A migration in R1, before any purge, makes `userId` nullable with `onDelete: SetNull` on those four models (their child rows follow their parents), relying on the buyer details each record already copies. This also fixes today's staff deletion.
   - The 30-day purge itself is decision AI-D38 (recommended: automatic, through the existing admin deletion path, after the migration that keeps billing records, keeping only what the law requires: GST invoices, audit entries and the sealed legal hold). Its first run also needs the legal hold (`LegalHold`, M22 in appendix §4), because `deleteUser` writes the sealed copies of the registration fields and consent rows before the delete (02-security §9.1). Until it ships, staff get a "Deletion requests" queue in Needs Attention, oldest first, with the due date.
   - The compiler's candidate purposes for AI (`prompt`, `vector`, `agent`) leave these accounts out too (Phase 0.1), and their vectors are deleted with the request (stage-1 Phase 1.2).
   - Test: an account with a pending request is in no CV search, similar-candidates, recommendation or shortlist answer, and its index document is gone after the sync, while an application it made stays visible to that company; "Keep my account" brings it back; `deleteUser` on an account with invoices, orders and payments leaves all of them (with `userId` empty) and its audit entries, so today's staff deletion and the purge (once AI-D38 is decided) both keep them.
7. **Paid placement isn't labelled on today's screens.**
   - Today: jobs with `isPremium` get the largest boost (20) but carry no public label; `PublicJobCard`, `CandidateJobCard` and `PublicJobDetailView` show only `isFeatured`. The CV search shows no label for top visibility (`feature.candidate_top_visibility`, weight 25) or an active profile boost (`feature.candidate_profile_boost`, weight 12). No screen says how results are ordered.
   - Fix, shipped with AI-D32 before 1 Jan 2027, when G.S.R. 789(E) requires sponsored listings to be clearly identified:
     - a visible paid label on `isPremium` jobs on those three components and on today's agent answers. The owner picks the word; "Featured" is taken by `isFeatured`, so the plan recommends "Promoted";
     - "Boosted" on boosted profiles in the CV search, recommended candidates and similar candidates;
     - a "How results are ordered" line on job search, CV search and recommendations, opening a short note: relevance, freshness, paid boosts, then matched-first tie-breaks;
     - the labels are text with an accessible name, not colour alone, and come in every help language.
   - Test: every result that got a paid boost carries its label, on every surface listed (a generator over boosted and unboosted records).
8. **CV Pro filters fail open.**
   - Today: `hasAdvancedFilters` (`services/candidate.service.ts`) returns `true` when the entitlement lookup throws ("allow filters through"), so CV Pro's advanced filters reach CV Lite and job-plan seats during a database blip.
   - Fix: it fails closed. The filter shows as a locked chip: "We can't check your plan right now; try again in a minute". Its own commit, its own test and a `DEVIATIONS.md` entry. Phase 0.1 makes the same rule general: every field-registry `requires` check and the compiler's meter fail closed (02-security §3.3 and §3.4).
   - Test: with the entitlement lookup forced to throw, no advanced filter reaches the query and the answer carries the locked chip.

**Switch:** none. These are fixes, and each must stay on.

**Gate:** each fix is live with its test; the owner has approved the six answers' text and the paid label's word (AI-D32); AI-D38 is decided, or the Deletion requests queue is live.

**Rollback:** each fix is its own commit and can be reverted, but that brings the problem back, so only with the owner's say.

**Tests:** one regression test per item, as listed with each, kept in CI.

**Size:** medium.

### Phase 0.1: Subject, policy compiler, filter tree, masks

**Deliverables**

- `intelligence/policy/subject.ts` (`resolveSubject`, cached per request), `compiler.ts`, `mask.ts`, `rules/*.ts` and `rules/DEVIATIONS.md`.
- `intelligence/filters/` (tree types, validation, patches, signature, OpenSearch and Prisma compilers, chip and URL forms) and the field registry for jobs, companies, candidates, applications, vendors and places.
- The frontend mirror `frontend/src/lib/filters/` (types, chips, URL state) with a test that both sides agree on every field.

**What the compiler returns** for a subject, a kind and a purpose (`discover`, `byId`, `export`, `prompt`, `vector`, `agent`; `agent` is what a connected agent's tools may return, Stage 2 Phase 2.5):

- `filter`: policy nodes ANDed into every query, and inside every k-NN clause;
- `fields`: `searchable`, `filterable`, `source` and `highlight`. Every query sets `_source.includes` from `fields.source`, so a masked field never leaves OpenSearch (the owner's "masked_pii_fields" as a query clause);
- `mask`: field rules applied to every record before it leaves the backend or enters a prompt, a vector text, a log or an agent answer;
- `meter`: what serving costs, and whether it is allowed at all;
- `checks`: id-list rules that run after retrieval on at most one page of ids (step 2 below);
- `reasons`: plain words for what is limited ("no `candidates.unlock`"), never describing a record the subject can't see.

**How**

1. Move each existing rule into `rules/<kind>.ts`, exporting its OpenSearch and Prisma forms, and change today's call sites to import it from there. No rule changes, apart from the known deviations (step 3). The moves, in order:
   - candidates: `LIVE_CANDIDATE`, `DISCOVERABLE_CANDIDATE`, `INDEXED_CANDIDATE`, `blocksCompanyQuery`, `anonymousSafeFields` and `isIdentityField`;
   - jobs, gathered in one file: `INDEXED_JOB` and `IN_DIRECTORY` (`search-scope.ts`), `INDEXABLE_JOB_WHERE`, `INDEXABLE_SEO_MODES`, `jobSurfaceWhere` and `sourceShareCaps` (`ingest/surface-scope.ts`), the private `indexableJobClause` (`public-jobs.service.ts`), and the public visibility rule with `postingVisibility IN (PUBLIC, BOTH)` (Phase 0.0);
   - companies: the visibility switch and merges;
   - vendors: `LISTED`, `marketplaceEmployerWhere` and `BOARD_JOB_WHERE`, private to `vendor.service.ts` today, exported from their new file. The directory's second condition moves beside `LISTED` as a Prisma condition: an active Vendor Connect listing (`getUsersWithActiveVendorListing` today: an ACTIVE, unexpired entitlement whose plan includes `feature.vendor_listing`), so a vendor whose plan has lapsed is never listed;
   - applications: `companyAccessWhere`, `openOwnApplicationWhere` and, from Phase 0.2, job access.
2. **Rules files import only Prisma types and constants, never services**, so the import cycles the code avoids today stay avoided. `INDEXED_CANDIDATE` stays a copy of `LIVE_CANDIDATE` (so `search-scope.ts` imports no service), with a test that keeps the two equal; `application-origin.ts` keeps breaking the candidate-visibility ↔ cv-unlock cycle.
   - Id-list rules (`candidatesOpenTo`, `openRowsOnly`, `assertCandidateOpenTo`, `identityHiddenFrom`) read states from the database for a list of ids; they aren't filters. They become the compiler's `checks`, and the parity test treats them as checks.
   - The database re-check after retrieval (`withoutHiddenCandidates`) stays: it catches an index that lags behind a candidate who has just gone private.
3. **Known deviations first.** Moving a rule may show that today's code lets a caller widen it. Each case goes on `DEVIATIONS.md` and is fixed in its own commit, with a regression test, before the parity run; the parity generator then expects the fixed behaviour. The generator also sends hostile query parameters (undeclared keys, policy fields, odd enum spellings). Phase 0.0's fixes are the first entries.
4. **The vendor rules compile into one clause, `vendorScope(subject)`**, the plan's answer to the owner's `vendor_visibility_scope`:
   - the vendor job board: `BOARD_JOB_WHERE` and the job's company in `marketplaceEmployerWhere(vendorUserId)`, which already leaves out the vendor's own company (`userId notIn [vendorUserId]`); a board job's employer contacts only after a `VendorEmployerConnect` for that company;
   - vendor leads: a vendor seat sees the leads sent to its own profile; an employer seat sees the leads its company sent;
   - none of `openToVendors`, `integrityStatus`, the merge, the company's owner or the owner's account state is in a search index today, so the clause runs as a Postgres id pre-filter. Stage 1 indexes them (with the owner's user id, so "never the vendor's own company" becomes a term filter) and adds search-sync triggers by migration on the company (`openToVendors`, `integrityStatus`, `mergedIntoId`, `userId`) and on its owner's user row (`role`, `isActive`, `isSuspended`, `deletionRequestedAt`).
5. **Server renders are a subject kind of their own (`render`).** Today `isServerRender` lifts the guest cap and the rate limits for the website's own server; the compiler models this so parity holds. No AI path may send `x-bff-caller: server`, and the search gateway refuses `render` for agent mode, the Guide and voice, so they never inherit a render's bigger pages.
6. **The mask module** wraps the existing helpers behind one call, `applyMask(kind, subject, records, purpose)`: `toCandidateCard`, `withContactPaywall`, `withApplicantContactPaywall`, `withoutEmployerHiddenFields`, `withIdentityMask` (with `maskIdentity`, `withoutCompany` and `standInLabel`), `maskConfidentialCompany`, `sanitiseJobForPublic` and `maskText`. The `prompt`, `vector` and `agent` purposes are stricter than screens:
   - **a PROTECTED list of its own** drops sensitive fields, because the employer never-list doesn't cover them (employers see age, gender, pronouns, nationality and the disability fields today, and the CV search filters by gender, disability, age and career break): a candidate's gender, pronouns, age and date of birth, reservation category, disability type and percentage, `isPhysicallyChallenged`, `hasCareerBreak`, career-break type and reason, veteran status, marital status, religion, health, nationality, hometown, photo and video résumé; a job's `genderPreference` (other than ANY) and `ageMin`/`ageMax`. Whether the CV search's `workPermit` filter (citizenship or visa status) joins the list is a question for counsel under AI-D34; until counsel answers, the field registry marks it `aiSettable: false`, so the AI never sets it;
   - contacts never enter a prompt, except as a placeholder the browser fills when the task is to write to that person;
   - in hiring prompts a candidate's name becomes "Candidate A", "Candidate B"; screens keep real names;
   - **`agent`** (a connected agent's tool output) also drops the PROTECTED list and never carries contacts: only `contactVisible: true` with a link to the screen where the person sees them. Profile text goes out only where the candidate's `ai-employer-summaries` consent allows it (AI-D26); otherwise the agent gets ids and the engine's breakdown. The backend MCP handler applies `applyMask(kind, subject, records, 'agent')` to every tool result, and the tools' output schemas leave those fields out (Stage 2 Phase 2.5; 02-security §5.6);
   - **deletion requests:** the candidate rules for `prompt`, `vector` and `agent` require `user.deletionRequestedAt: null` (Phase 0.0 item 6 puts it in `LIVE_CANDIDATE` for every purpose), so a person who asked for deletion is never summarised, embedded or handed to an agent.
7. **Who calls the compiler, and when.** Nothing calls it yet except tests. From Stage 1 Phase 1.7 the search gateway does. The candidate and Postgres-list surfaces (CV search, applicants, the vendor directory, the job board and the marketplace) get search by meaning only inside the gateway, one surface at a time: the Phase 1.7 adapter with golden tests and meaning off, then migration M12 and Phase 1.8's metrics, then `meaningSearch.<surface>` in shadow, then on (stage-1 §4). Public jobs, companies and the agent search may use the meaning plan's in-service path first; it imports the same moved rules from `policy/rules`, so the filter inside its k-NN clause is the compiled one.
8. **Plan checks fail closed.** A field-registry `requires` check (a plan feature, a team permission, a career stage) or the compiler's meter that can't read what it needs answers "not allowed": the field shows as a locked chip saying the plan can't be checked right now, and a metered read is refused, never served free. Masks already fail closed (02-security §3.3). Phase 0.0 item 8 is the first case.
9. **Cursors.** Today the public job search issues unsigned `search_after` cursors (`utils/search-cursor.ts`) and reads them back for signed-in people, server renders and agents. The integrations API pages with its own unsigned keyset cursors (the last row's `updatedAt` and id, `services/webhooks/public-api.ts`), over the key's own jobs and applications. The compiler adds a signed form for private kinds (candidates, applications, vendor leads, staff kinds), which have no cursors today: an HMAC binds the cursor to the subject and the policy fingerprint, so a cursor from seat A is refused for seat B (400 `CURSOR_INVALID`). Public kinds keep accepting today's unsigned cursors, and the integrations API keeps its own. The gateway signs its own public cursors from Stage 1 Phase 1.7, and unsigned ones stay accepted for at least 90 days after that, with a deprecation note in the developer docs.

**Field registry**

- It starts from `searchJobsSchema` and `searchCandidatesSchema` (`schemas/search.schema.ts`). Each field has its type, operators, labels, value normaliser, who may filter on it (`requires`: a plan feature, a team permission, a career stage) and its compilers.
- **The URL form is today's grammar**, because saved searches, job alerts, curated pages and popular-search pages are stored as today's URLs:
  - `lib/operator-parser.ts`: `,` means all, `|` any and `!` not; the keyword bar takes `+`, `-` and quotes; it has a frontend mirror;
  - `lib/filter-picks.ts`: picks of one-valued fields mean any; free text joins only with `|`, because values can hold commas;
  - `utils/enum-filter.ts`: enum spellings, with 400 on unknown values.
- **Protected fields are `aiSettable: false`.** Only `origin: 'user'` may add one, by hand on the screen that offers it. Typed-sentence understanding, voice, the Guide, remembered-search replay, habit cards, the habit miner and agent mode never create, suggest or replay them, and their facets never appear in AI or agent answers. `hasCareerBreak` is one of them by name: "no career gap wale" must never become `hasCareerBreak=false`, an exclusion that falls mostly on women returning after maternity leave. `workPermit` is treated as one until counsel answers AI-D34. Asked for one, the Guide says it can't filter by that and links to the fairness help answer. (The Code on Wages, s.3, bars gender discrimination in recruitment.) The protected-phrase tests carry career-gap phrases in every wave-1 language ("career gap", "break wale nahi").
- **Text and semantic nodes.** The tree may hold at most one `text` node and one `semantic` node, each only as a direct child of the root `and`. Validation refuses any other place (inside `or`, `not` or a nested group) with 400 `FILTER_NODE_PLACEMENT`. Every other node compiles once into the one filter that both the word query and `knn.filter` use, so meaning scores inside the filters and never widens them. `semantic.query` is embedded after cutting it at 64 tokens; `semantic.weight` (0 to 1, default 1) multiplies the meaning list's term in the merge (`fuse.ts`, stage-1 Phase 1.4). Remembered trees (saved searches, habit cards) store neither node.
- **Entities per surface.** Each surface's registry also declares an entity map: for each entity kind that sentence understanding or voice can pull out (place, experience, pay, company, role or skill, industry or service, notice period, date), the field it fills on that surface, the operator and the tie rule, or `words` when the surface has no such field. Examples: on the CV search a place becomes `or(currentLocation, preferredLocations)`, and experience the candidate's years; on jobs, experience overlaps the job's required range; a company name fills "current company" only where the surface allows it; "sales" is an industry on companies and a service on vendors. Each surface also lists its sort options, so "newest first" becomes a sort and "next page" a page step, never a filter. The full table per surface is in stage-6 Phase 6.6.

**Tests**

- **Parity:** a generator makes subjects (every role, team role, grants and revokes, seat status, plan, stage, consent, and `render`) and records (live, private, unsearchable, blocking, anonymous, confidential, external, closed, internal-only…), plus hostile query parameters. For each, the old call sites and the compiled forms give identical results, against an OpenSearch test index and a Prisma test database, apart from the listed deviations. Thousands of cases, seeded so failures replay. It covers the integrations API (`candidateAccess`, `services/webhooks/payloads.ts`), compares `listJobBoard` and `listEmployerDirectory` with `vendorScope`, and compares `listPublicVendors` with the moved directory rule, with a vendor whose Vendor Connect has lapsed among the cases (never listed).
- **Filter tree:** validation refuses unknown fields and operators; policy nodes can't be patched; a protected field (`hasCareerBreak` included) can't be added by any origin but `user`; signatures are stable; every field compiles to both forms and back to a chip and a URL; every stored saved search, job alert and curated page parses to a tree and back to the same URL.
- **Text and semantic nodes:** a `semantic` node inside `or` or `not`, or a second one, is refused with `FILTER_NODE_PLACEMENT`; the word query and `knn.filter` get the same compiled filter; `weight` 0 removes the meaning term; a remembered tree never stores either node.
- **Entities:** one sentence per entity-map row, run on every surface, gives the expected tree or `words`; a sort phrase never becomes a filter.
- **Masks:** the `prompt`, `vector` and `agent` purposes never contain a contact, an employer-hidden field, an anonymous identity or a PROTECTED field, for any generated record; `agent` output without `ai-employer-summaries` consent carries ids and the breakdown only; an account with a pending deletion request appears in none of the three.
- **Fail closed:** with the entitlement lookup or the meter's store forced to fail, every plan-gated field is a locked chip and no metered read is served.
- **Cursors:** a candidate cursor from seat A is refused for seat B; an old unsigned public-jobs cursor still pages.

**Switch:** none. The moves are code only, and nothing new answers people until a later stage calls the compiler.

**Gate:** parity at 100% on 10,000 generated cases, apart from the listed deviations, each fixed and tested; all existing search, candidate-visibility and paywall suites pass unchanged.

**Rollback:** the moves are code only; revert the commit.

**Size:** large.

### Phase 0.2: Team permissions, job access, job approval and AI controls (AI-D12, AI-D13, AI-D39)

**What changes for teams**

| Addition                         | What it does                                                                                                                                                                                                                                                          | Who has it on day one                                                                                                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jobs.publish`                   | Make a job live: post, publish a draft, reopen, schedule, change a live job's must-change fields. `jobs.manage` keeps drafting and editing.                                                                                                                           | Every seat that holds `jobs.manage` today, through the default rule below (no preset or seat changes)                                                                        |
| `candidates.contacts`            | See contacts the company has unlocked, or that applicants handed over by applying. Without it, contacts show as "your team can see this".                                                                                                                             | Every seat that holds `applications.view` or `candidates.search` today, the same way                                                                                         |
| `ai.use`                         | Spend the company's AI credits on paid AI work. Without it, the seat keeps every free feature, and paid ones show as locked with "your team's owner can turn this on".                                                                                                | Seats that hold `jobs.manage`, `applications.manage`, `candidates.search` or `vendors.manage`: Admin, Recruiter and Hiring Manager by default, not Billing Manager or Viewer |
| Job access (hiring team per job) | A seat works on "all jobs" (default, today's behaviour) or "only these jobs". Applicants, pipelines, job analytics and job-matched candidates follow it, and every employer route that takes a job or an application checks it (`requireJobAccess`), writes included. | Everyone stays on "all jobs"                                                                                                                                                 |
| Departments                      | A company's list of departments; jobs pick one; a seat can be limited to departments, which adds their jobs to its access.                                                                                                                                            | None set; no effect until a company uses them                                                                                                                                |
| Job approval                     | A seat with `jobs.manage` but not `jobs.publish` can "Submit for approval"; holders of `jobs.publish` approve it or send it back with a note.                                                                                                                         | Every company; used only when someone lacks `jobs.publish`                                                                                                                   |
| AI controls (AI-D39)             | Members with `team.manage` switch AI features off for the whole company, a department or a job: the Guide, the Guide's actions, AI on candidate records, voice, the writers and connected agents. Free on every plan.                                                 | Every feature on for every company, so nothing changes for today's users; an Enterprise offer may set other defaults                                                         |

**Backend**

- **`config/team-permissions.ts`:**
  - the three keys join `TEAM_PERMISSIONS` with groups and labels, but no role preset; `ROLE_PRESETS.ADMIN` becomes `ALL_TEAM_PERMISSIONS` minus them (today it is every key, which would hand them over directly);
  - `effectivePermissions` adds each one by default unless the seat's `permissionRevokes` names it: `jobs.publish` when `jobs.manage` is effective; `candidates.contacts` when `applications.view` or `candidates.search` is; `ai.use` when `jobs.manage`, `applications.manage`, `candidates.search` or `vendors.manage` is. These lines run after revokes and after today's "seeing comes with doing" lines;
  - `jobs.publish` brings only `jobs.view`, never `jobs.manage`: implications run after revokes, so publish-implies-manage would undo an owner's revoke;
  - `overridesFor` stores a revoke when an owner unticks a default;
  - no migration touches any seat.
- **Publish paths** (`POST /api/v1/jobs` when publishing, publishing a draft, reopening, a live job's key fields in `PUT /jobs/:id`, scheduled publishing) need `jobs.manage` and `jobs.publish`; drafts need `jobs.manage` only. Approving a request needs `jobs.publish`.
- **Job approval, built like the staff review of jobs** (`services/job-review.service.ts`):
  - submitting writes one `JobPublishRequest` row; the job stays DRAFT, held out of search and public pages, with one PENDING request (a partial unique index);
  - approval runs the usual publish path as the approver, with everything going live sets off (alerts, followers, search engines). The job credit comes from the company pool at that moment; a request sent back takes nothing;
  - order: team approval first, then Hire Adda's review for companies without the Verified badge (`PENDING_REVIEW` and a `JobReview` row), as today;
  - sending it back keeps the job a draft, with the note; editing the draft after submitting makes the request SUPERSEDED; the requester can withdraw it;
  - scheduling is refused while approval is pending, as it is for unverified companies;
  - holders of `jobs.publish` get a sidebar counter (`jobsToApprove`, like `jobsToReview`, in `NAV_COUNTER_KEYS` and its frontend mirror);
  - **who approves by default:** seats holding `jobs.publish`, which the default rule gives every seat with `jobs.manage` (Owner, Admin and Recruiter). The Hiring Manager preset has no `jobs.manage` (`ROLE_PRESETS.HIRING_MANAGER`), so a Hiring Manager approves only if the owner ticks `jobs.publish` for that seat; presets don't change (AI-D12). The team editor shows that tick on Hiring Manager seats with the hint "Lets this person approve jobs others submit". Whether Hiring Managers should approve by default is the owner's question under AI-D13 (recommended: no; one tick per seat). The submit button and the Guide name who can approve, from the team list ("Submit for approval? Priya (Admin) can publish it"; stage-5 Phase 5.7b).
- **Routes**, in `job.routes.ts` next to `PATCH /jobs/:id/review/withdraw`, with the static paths before `/:id`: `POST /api/v1/jobs/:id/publish-request`, `GET /api/v1/jobs/publish-requests`, `POST /api/v1/jobs/publish-requests/:requestId/approve` and `.../return`. Team routes: `PUT /api/v1/employer/team/members/:id/job-access`, with a preview of what the seat would stop seeing ([appendix-implementation.md](appendix-implementation.md) §2.9).
- **Job access** in the `companyAccessWhere`-based queries for applications, pipelines, job analytics and `/recommendations/candidates/:jobId`, through the compiler's `application` and `job` rules (Phase 0.1).
  - **Consent rules stay company-wide**, because the candidate applied to the company: an applicant to any of its jobs can be opened by id, has contacts visible while that job is open, and isn't anonymous to the company.
  - **`requireJobAccess({ from: 'param' | 'query' | 'body', key? })`** (in `middleware/team-permission.ts`) enforces job access on every route, not only on reads. It reads the `jobId`, or the `applicationId` and resolves its job (each id, for a list), from the place named; checks the job against the seat's `jobScope`, `JobAccess` rows and `departmentIds` (an `ALL` seat and the company's owner pass at once, so nothing changes for them); and answers 404 `JOB_NOT_FOUND` otherwise, never 403, so a seat can't learn which jobs exist. It runs after `requireTeamPermission` on every employer route that takes a `jobId` or an `applicationId`:
    - `GET /jobs/:id/applications`, `GET` and `PATCH /jobs/applications/:applicationId` (status moves), and the bulk status route Stage 5 adds;
    - `/recommendations/employer/applications/:applicationId/breakdown`, `/recommendations/employer/candidates/:candidateId/breakdown?jobId=`, and `/recommendations/employer/jobs/:jobId/coach`, `/close-fits` and `/benchmark`;
    - the CV search's shortlist and select (`POST /employers/candidates/:candidateId/shortlist` and `/select`, which take a job in the body), and the candidate profile reached from an application;
    - every new route that takes a job or an application: compare, `/assist/summaries`, `/assist/context`, interview kits and probes, and the Guide's tools on them.
  - Phase 0.8's code scan fails on any employer route with such a parameter that lacks it. The CV database itself (`candidates.search` without a job) is unchanged.
  - Call sites reviewed: `hiddenStates` and `collectableCandidateIds` (`candidate-visibility.ts`), `unlockContact` and `getContactVisibilitySet` (`cv-unlock.service.ts`), `identityHiddenFrom` (`anonymous-profile.service.ts`).
- **Contacts:** the check goes inside `getContactVisibilitySet`. When the acting seat lacks `candidates.contacts`, it returns an empty set, so every caller hides contacts (10 direct callers and the `canViewContact` wrapper today; a test lists them and fails on a new one). Where fields are hidden, the answer carries `contactHiddenFromSeat: true`.
- **Webhooks and the integrations API:** `candidateAccess` (`services/webhooks/payloads.ts`) asks `getContactVisibilitySet` with the company owner's id, so the check above can't see who made the key. It drops contacts and CV links itself unless the key's maker (or the webhook's setter) holds `candidates.contacts`; `personAccess` (`services/webhooks/access.ts`) gains the permission; `applications:read` keys and application webhooks follow the maker's job access.
- **AI controls for the company (`CompanyAiPolicy`, AI-D39).** Enterprise security reviews ask a company to switch AI off where it chooses and to see what AI did; Greenhouse sets AI per feature by office, department or job, and Workable has an account-level switch (Sources). Today an owner can only untick `ai.use` per seat.
  - **Data:** one row per company, created on first save: `companyId`, six booleans that default to true (`guide`, `guideWrites`, `candidateSummaries`, `voice`, `writers`, `connectedAgents`), `byDepartment Json` and `byJob Json` (overrides that store only switched-off features; at most 500 job entries, dropped with their job), `updatedById` and `updatedAt`. No row means everything on (AI-D39), so no migration touches a company. Fields are in [appendix-implementation.md](appendix-implementation.md) §1.2.
  - **What each switch covers:** `guide` the Guide for the company's seats (answers, search, navigation); `guideWrites` every card-backed write of the Guide and of connected agents (reads and navigation stay); `candidateSummaries` everything that sends a candidate's profile to a model (applicant, candidate and delivered summaries, shortlist summaries, written comparisons, interview probes, applicant match explanations (Stage 3 Phase 3.7), English lines of screening answers); `voice` voice search, commands and spoken answers for seats (recruiters' audio goes to the speech vendor); `writers` job-description drafts, interview kits, company profile drafts and vendor lead replies; `connectedAgents` every call under the grants of the company's seats (off refuses each with 403 `AI_OFF_FOR_COMPANY`; the grants are kept and work again when it is turned back on). Search by meaning runs on our own servers, so it isn't a switch here. AI-D39 also asks whether to add a seventh switch, `understanding` (recommended: yes, on by default), because a recruiter's typed sentence can hold a candidate's name: off, the company's search screens read typed sentences by rules only, with no fast lane (stage-1 Phase 1.6). If it is added, `understanding` (default true) joins the six booleans in this phase's migration.
  - **Resolution:** each level can only switch a feature off, so work bound to a job runs only when the company, the job's department and the job all allow it; other work follows the company's row.
  - **Routes:** `GET` and `PUT /api/v1/employer/team/ai-policy` (`team.manage`; the PUT `audit('COMPANY_AI_POLICY_UPDATED', 'CompanyProfile')`, registered with category and severity, then `npm run audit:catalogue`; 64 KB body tier). Other seats see the effect, not the editor: the manifest and `GET /api/v1/me/ai` say "Your company has turned this off".
  - **Enforcement, server-side:** the capability manifest (Stage 5 Phase 5.2) leaves the switched-off tools out and changes its fingerprint on every save; the assistant guard (Phase 0.8) and the credit meter (Phase 0.3) refuse a switched-off feature with 403 `AI_OFF_FOR_COMPANY` (never 429); the voice ticket (Stage 6 Phase 6.1) refuses it the same way. In the background, the `screening-answer-en` job (Stage 6 Phase 6.5a) reads the job's company, department and job policy: with `candidateSummaries` off it makes no model call and writes no English line, and the applicant views hide the English lines and the profile's "Read in English" for that company. With `connectedAgents` off, every call under a grant bound to the company is refused with 403 `AI_OFF_FOR_COMPANY`; no grant is revoked, so turning it back on restores them (`company_policy` is not a reason that ends a grant, Stage 2 Phase 2.5). The policy is read with the seat's context once per request (no cross-request cache), so a save applies to the next request; if it can't be read, the company's AI features are refused (fails closed) and free non-AI features continue.
  - **Enterprise defaults:** an Enterprise offer may carry AI-control defaults; accepting the offer writes them to the company's row (audited `COMPANY_AI_POLICY_UPDATED` with `details.source = 'offer'`), and the owner can change them afterwards.
  - **What AI did:** every write made through the Guide or a connected-agent grant by an employer seat adds a `TeamActivity` row with action `AI_ASSISTED_ACTION` (a new value of the existing string column, so no migration): the tool, `via` (`guide` or `agent`), the record kind and ids, the confirmation id and, for an agent, the client's name; never conversation text. The act-as executor writes it after the route answers (Phase 0.8), and Team → Activity (`GET /employer/team/activity`, `team.view` as today) gains an "AI-assisted" filter. The public list of AI vendors (`/legal/ai-vendors`, Phase 0.6) is linked from the AI controls screen.
- **Migration** (additive, safe to run twice): `EmployerTeamMember.jobScope` (`ALL` by default) and `departmentIds`, `JobAccess (memberId, jobPostId)`, `CompanyDepartment (companyId, name, slug)`, `JobPost.departmentId` (nullable), `JobPublishRequest` and its one-open index, and `CompanyAiPolicy`.
  - Departments are seeded only from the department text of NATIVE jobs of companies with an owner (`userId` set, not merged). External and unclaimed companies, which hold most of the ~48k job rows, get none.
  - No seat row changes.
- **Audit:** `JOB_PUBLISH_REQUESTED`, `JOB_PUBLISH_APPROVED`, `JOB_PUBLISH_RETURNED`, `JOB_PUBLISH_REQUEST_WITHDRAWN`, `TEAM_JOB_ACCESS_CHANGED`, `TEAM_DEPARTMENT_CREATED`, `TEAM_DEPARTMENT_UPDATED`, `TEAM_DEPARTMENT_DELETED` and `COMPANY_AI_POLICY_UPDATED`, in the registry with category and severity. A refused job access is not audited (like a missing team permission) but is counted (`team_job_access_denied_total`).
- **Notifications:** `job_publish_request` to holders (in-app and email; push for "approval needed") and the decision to the requester (in-app and email). WhatsApp: none (decision recorded, per the WhatsApp rule). A change to the AI controls notifies no one; it is audited (`COMPANY_AI_POLICY_UPDATED`), and the AI controls screen shows who changed it last and when.
- **Switches** (Phase 0.6): `team.jobAccess`, `team.publishApproval` and `team.aiPolicy` (the AI controls screen and the Activity filter; off until the first employer AI feature ships). Saved AI controls are enforced whatever `team.aiPolicy` says, so turning the screen off never turns back on something an owner switched off.

**Frontend**

- Team member editor: `jobs.publish` and `candidates.contacts` in their groups, ticked by default where they apply (unticking stores a revoke); "Job access: All jobs / Only these jobs / These departments" with a job picker and a preview of what the seat will stop seeing.
- The `ai.use` row, its group and its line in the role descriptions stay hidden until `ai.credits.visible` is on: owners never see "Spend the company's AI credits" before any AI feature exists. The key and its default rule still ship now, so every seat is already right when the row appears.
- Company settings: the Departments list.
- Job form: a Department select; for seats without `jobs.publish` the primary button reads "Submit for approval" and names who can approve.
- Jobs list and job page: a "Waiting for approval" status chip, the approve and return panel for holders, and the sidebar counter.
- Team → AI controls (behind `team.aiPolicy`, for `team.manage`): one row per switch with a plain description and what turning it off stops; a department and a job picker for overrides; the link to `/legal/ai-vendors`. States: loading, saved (a toast), a save refused (the error in words), and read-only for seats without `team.manage`. Mobile: one column at 360 px, each switch a full-width row with a 44 px tap area. Accessibility: real switches with labels, keyboard order as read, `aria-live` for the saved state (WCAG 2.1 AA). Strings go through the site's catalogue, English first; other languages follow Stage 8.
- Team → Activity: an "AI-assisted" filter and a small "AI-assisted" tag on those rows.
- A seat limited to some jobs sees only those in its lists, with the line "Your access covers these jobs; your team's owner can change it"; a job outside its access opens the usual "not found" page, never an empty applicant list that looks like no applicants.
- `constants/team-permissions.ts` mirrors the rule; `TeamRouteGuard` and sidebar rules cover the new screens.

**Tests**

- For every role and every set of keys, `effectivePermissions(overridesFor(role, wanted))` equals `wanted` plus the view keys it implies.
- Route tests for every publish path (both keys needed) and for approval (`jobs.publish` only).
- The approval flow end to end: the credit taken on approval and none on return; staff review afterwards for an unverified company; SUPERSEDED after an edit; scheduling refused while pending.
- Job-access leak tests through the Phase 0.1 generator, writes included: an ASSIGNED seat can't open, move, compare, summarise or break down job B's applicant, by id or through a breakdown or coach route.
- `requireJobAccess` reads the job from the param, the query and the body as declared, resolves an application (and each id of a list) to its job, answers 404 `JOB_NOT_FOUND` outside the seat's access, and lets an `ALL` seat and the owner through without a query; the Phase 0.8 code scan fails on a route that takes a `jobId` or `applicationId` without it.
- Contacts hidden for seats without the permission on every surface: applicants, CV search, saved lists, exports, PDFs, emails, webhooks and API keys.
- AI controls: a switch × tool matrix (every switch off at company, department and job level, against every AI route and tool) refuses with 403 `AI_OFF_FOR_COMPANY` in the leak and paywall suites; a job override beats its department and its company; a policy that can't be read turns AI off for that company only; a save changes the manifest fingerprint; with `connectedAgents` off every call under the company's grants is refused with 403 `AI_OFF_FOR_COMPANY` and no grant is deleted, and turning it back on restores them; with `candidateSummaries` off the `screening-answer-en` job makes no model call and writes no English line, and the applicant views show none; a seat without `team.manage` gets 403 on the PUT.
- The `ai.use` row is absent from every team screen while `ai.credits.visible` is off.

**Switch:** `team.jobAccess`, `team.publishApproval` and `team.aiPolicy`, all off until the gate passes.

**Gate:** a read-only check over every seat in production. Every key that exists today is unchanged on every seat, and the new keys appear exactly where the default rule puts them (`jobs.publish` where `jobs.manage` is effective; `candidates.contacts` where `applications.view` or `candidates.search` is; `ai.use` where its rule says). Any other gain, or any loss, fails. No applicant list or route answer changes for "all jobs" seats, and no company has a `CompanyAiPolicy` row until an owner saves one.

**Rollback:** `team.jobAccess` off turns per-job filtering off (every seat sees all jobs again; `requireJobAccess` then passes everyone, as for `ALL` seats). The permission rule is code only and no seat row changed, so a revert restores today's behaviour; the new tables stay unused. `team.aiPolicy` off hides the AI controls screen, but saved switches stay enforced.

**Size:** medium-large.

### Phase 0.3: AI credits in billing (hidden)

**Prisma**, in two migrations, because Postgres can't use a new enum value inside the transaction that added it:

- first, alone: `ResourceUnit.AI_CREDIT`, and two plan categories, `CANDIDATE_AI_PACK` and `EMPLOYER_AI_PACK` (Phase 0.7's two `TicketCategory` values join this enum-only file, M4). Billing reads a plan's audience from its category (the pricing sections, `PLAN_AUDIENCES` in the agent search, the plan editor's category list, `plan-theme.ts`, `plan-visuals.tsx`), so one category for both audiences would show candidate packs to employers;
- then:
  - `AiCreditUsage`, one row per charge: the meter key, who acted, the billing account, the company, the feature, the class, the source (PLAN, FREE_ALLOWANCE or UNLIMITED), the status (RESERVED, SETTLED or RETURNED), the credits reserved and used, a shadow flag and the cost in paise (fields in [appendix-implementation.md](appendix-implementation.md) §1.3). Rows paid from a ₹0 plan's credits (EMP_FREE's) have source FREE_ALLOWANCE and `fromFreePlan: true`, so the monthly allowance's count skips them;
  - `AiFreeCreditClaim`: one row per free grant a mobile number has claimed (`kind` `emp_free` or `allowance`, the number's keyed hash, the period: `once` or the IST month), unique on the three, written at the first free spend inside the meter's lock. The number itself is never stored. `userId` is nullable with `onDelete: SetNull`: when the account is deleted, the hash, kind and period stay 13 months if counsel agrees (AI-D38), otherwise the row goes with the account;
  - `CustomPlanOffer.aiCredits Int @default(0)` and `aiCreditsUnlimited Boolean @default(false)`, as `cvUnlocks` and `cvUnlocksUnlimited` are, never "null means unlimited", so no existing offer gains credits; and `aiFairUseDailyCap Int?`, an unlimited offer's own fair-use cap per company per IST day (empty: the `ai.budgets` default, 1,000 credits);
  - `EmployerTeamMember.aiDailyCreditLimit` (empty: the seat's role default, below) and `aiDailyCreditLimitOff Boolean @default(false)` (true: no limit), so no seat row is rewritten.

**Engine** (`intelligence/credits/`)

- `allowance.ts`: everything about **free credits**, meaning the free monthly allowance and the credits of any ₹0 plan (EMP_FREE's 40, granted once with the Free Job Post).
  - The monthly allowance applies when no active plan grants AI credits. It is computed like `resume-parse-quota.service.ts`: the calendar month in IST, the amount by audience from configuration (`ai.allowances`: free candidates 30, employers with no plan 20 per company on the owner's billing account), counted from `AiCreditUsage` rows, nothing stored until used. An employer's allowance starts in the IST month after its Free Job Post's grant (03-monetization §4.1), not the day the Free Job Post's 7 days end. An account with a listed vendor profile and no active Vendor Connect gets none; it keeps every free feature (03-monetization §4.1).
  - EMP_FREE's credits are a plan resource (added by the launch migration), but they are free credits: the meter records them with source FREE_ALLOWANCE and `fromFreePlan: true`, so they count in the free credits' quarter of the paid pool. The same holds for any future ₹0 plan.
  - **Free credits pay only for the audience's free list** (03-monetization §4.1): for candidates, Quick answers about their own profile and matches, the profile summary and headline drafts, and one typed practice round per IST month (a second answers 403 `PRACTICE_MONTHLY_LIMIT`); for employers, job-description drafts, interview kits, company profile drafts and Quick answers about their own company, jobs and account. Pack credits pay for everything free credits pay for, plus the features of the plans held, so buying a pack never takes a feature away.
  - **Any free-credit spend needs a verified mobile number** on the billing account, the candidate's or the company owner's (403 `MOBILE_VERIFICATION_REQUIRED` otherwise), as well as a verified acting account. Its keyed hash is an HMAC-SHA256 of the number in E.164 under a key derived from `JWT_SECRET` (label `ai-free-mobile:v1`, no new secret), stable across months (unlike `hashIp`, whose salt changes monthly). Each number claims EMP_FREE's AI grant once (and again only after its claim row is gone: with the account, or 13 months after a deletion if counsel agrees, AI-D38), and each monthly allowance once a month, whichever account it is on; another account with the same number is refused (403 `FREE_AI_ALREADY_CLAIMED`).
  - **Same network:** accounts created on the same IST day from one /24 (IPv4) or /56 (IPv6) share one account's worth of free credits (a setting in `ai.allowances`), counted in the queue Redis at `ai:free:net:<prefix>:<IST date of sign-up>` (the prefix hashed); past it they get 403 `FREE_AI_NETWORK_LIMIT`. Older accounts on that network aren't counted (02-security §13.2).
  - **The quarter:** free-credit work may use at most a quarter of the paid pool's daily cap, counted in its own queue Redis counter (`ai:spend:paid_free:<IST date>`); past it, only free-credit spending pauses, and paid work goes on.
- `costs.ts`: class → credits ([03-monetization.md](03-monetization.md) §3.2), from configuration (`ai.costs`).
- `meter.ts`, reserve then settle:
  1. **Reserve** inside `withLock('lock:ai-credit:<billingUserId>')` (`utils/distributed-lock.ts`, as `reserveResumeParse` does), so one company's parallel turns queue. First the checks: the company's AI controls (Phase 0.2; a switched-off feature answers 403 `AI_OFF_FOR_COMPANY`), the seat's `ai.use` and daily limit, the person's and the company's daily caps, and the spend pools (Phase 0.4). Then `consumeResource({ unit: 'AI_CREDIT', amount: <the action's maximum>, refType: 'AI_CREDIT', refId: <the meter key> })`, retrying a 409 `QUOTA_RACE` up to 3 times; it may split across entitlements, soonest expiry first. A subject holding `feature.ai_credits_unlimited` gets an UNLIMITED row and nothing consumed, under the company's fair-use daily cap (the offer's `aiFairUseDailyCap`, else the `ai.budgets` default of 1,000 credits; checked in `meter.ts`, as `search-metering.ts` checks `feature.search_unlimited`; `UNLIMITED_FEATURE` in `plan-gate.ts` also gains it for any route that uses `minResource`). Without plan credits, the free allowance; past it, 402 `AI_CREDITS_EXHAUSTED`.
     - **Which credits pay, in order:** paid plan and pack credits; then a ₹0 plan's credits (EMP_FREE's), for a kind on the free list; then the monthly allowance, for a kind on the free list. **Free and paid credits never mix in one reservation:** `consumeResource` gains an optional `fromPlans: 'zero' | 'paid'` filter (by plan price; today's callers pass nothing and behave as now), because today it takes the soonest-expiring entitlement whatever its price and would split one charge across EMP_FREE and a pack. Free credits pay only when they cover the action's whole maximum. So each row has one source, and the quarter of the paid pool is counted exactly.
  2. **Settle** through a new, idempotent `returnConsumedPart({ refType, refId, amount })` in `entitlement.service.ts`. It locks the reference's CONSUME rows `FOR UPDATE`, gives back what was reserved but not used across all of them, and writes ROLLBACK rows (refType `AI_CREDIT_SETTLE`) exactly once, so a retried settle gives nothing back twice.
  3. **Return** on failure: settle at 0. Nobody pays for a failed answer.
  - Not `releaseResource`: it gives back "whatever was consumed last for a reference", with no row lock and no idempotency. Not planGate's `consume:` mode either: no route uses it, and its rollback reference never matches the consume's. Free-credit work never goes through `planGate`, which answers 402 to anyone without an active plan.
  - **Each consume fans out:** `emitEntitlementChange` drops the shared entitlement cache, emits `billing:entitlement:changed` to every seat (which `hooks/use-entitlements.ts` already listens for), mirrors the count to Firestore and publishes a Kafka billing event. For classes whose price is fixed before the call ends, the meter settles in the reservation's own transaction; for the others it sends one change event per turn, after settling.
  - **Stale reservations:** a row still RESERVED after 15 minutes (the résumé parse quota's `STALE_AFTER_MS`) stops counting, and the `ai-credit-sweep` job (every 5 minutes) settles it at 0; the same job marks expired confirmation cards (a staff card waiting for a second approval expires only at its approval request's own expiry, 24 hours; Stage 7 Phase 7.5). A pod that shuts down returns its own turns' reservations (Stage 5 Phase 5.1).
  - **Refusals are 402 or 403, never 429**, because the website's API client retries every 429: spent credits 402 `AI_CREDITS_EXHAUSTED`; daily limits 403 `AI_DAILY_LIMIT`; no `ai.use` 403 `TEAM_PERMISSION_DENIED`; a switched-off company feature 403 `AI_OFF_FOR_COMPANY`; the free-credit rules their own 403 codes (above).
  - **Shadow metering:** while `ai.credits.charge` is off (staff and beta), rows are written with the shadow flag and nothing is consumed.
  - **Plan changes during a turn.** An upgrade (`upgrade.service.ts` counts `consumed`, which includes an open reservation's maximum, as used on the old plan), the supersede in `grantEntitlementForOrder` and `clawbackResourcesForRefund` each take `withLock('lock:ai-credit:<billingUserId>')` first and settle that billing account's RESERVED rows, waiting at most 10 seconds for running turns. A turn still running after that counts at its maximum for the plan change; when it settles, `returnConsumedPart` returns the unused part into the successor entitlement, because the original is SUPERSEDED. Credits never go back into a superseded or cancelled entitlement.
  - Paid credits are spent only by verified accounts (email or mobile); free credits also need the billing account's verified mobile number (`allowance.ts` above; 03-monetization §9).
  - **Staff corrections:** `POST /api/v1/super-admin/entitlements/users/:userId/ai-credits/adjust` (`billing.entitlements.grant`; idempotent by its `Idempotency-Key`; a preview of the balance before and after; a ledger row with reason `ADMIN_ADJUST`, in the schema today but never written, and refType `AI_CREDIT_ADJUST`; audit `AI_CREDITS_ADJUSTED`, which today has no route). Every ledger row needs an entitlement resource, and the free allowance stores none, so: a positive amount raises the quantity of the billing account's newest active `AI_CREDIT` entitlement resource and writes the row there; a negative amount takes from the soonest-expiring one first and answers 409 rather than going below zero; an account with no active `AI_CREDIT` resource gets 409 `NO_AI_CREDIT_ENTITLEMENT`, and staff grant a pack through today's manual grant instead. Staff use it from the AI credits panel (Screens, below) from the day charging starts; Stage 7's copilot maps its tool to this route (Phase 7.5).

**Carry-over and packs**

- Every `AI_CREDIT` plan resource has `carryForwardCap: 0`, as `VENDOR_LEAD` has. Without it, the engine carries unused credits forward on a same-category purchase (capped like CV unlocks) and on every Vendor Connect cycle (uncapped).
- Packs stack: both pack categories join Assisted Hiring in the `stacks` rule of `grantEntitlementForOrder`, so a second pack never cancels the first.
- The pack categories join the exclusions in `plan-expiry-notices.ts`, so packs get their own "credits running out" wording, never "your plan expires".

**Plans**

- **No `AI_CREDIT` plan resource on any existing plan in this stage.** Entitlement resources are copied from plan resources when a plan is bought (and at each subscription cycle), so a zero amount would fix 0 credits on every plan bought while AI is hidden, and a later amount would reach nobody who already holds the plan.
- This stage adds the enum values, the `feature.ai_*` keys of [03-monetization.md](03-monetization.md) §5.1 with `included: false`, and the three packs as DRAFT, `isPublic: false` plans with their `AI_CREDIT` resource: `AI_PACK_CANDIDATE` ₹49 for 80 credits over 60 days; `AI_PACK_EMPLOYER_S` ₹199 for 330 credits over 60 days; `AI_PACK_EMPLOYER_L` ₹999 for 1,650 credits over 90 days.
- Plan pages list excluded features as muted lines today (`components/billing/plan-detail-parts.tsx`), so every surface that lists a plan's features (plan pages, pricing pages, checkout, the Credits page, plan cards, `lib/llms/plans.ts`, the agent search's plan facts) leaves out `feature.ai_*` keys while `ai.credits.visible` is off.
- Rows come by migration (as `20261120120000_candidate_premium_matching` did), with `seed-plans.ts` changed in the same commit for fresh databases. The seed is never run against production: `updatePlan` replaces every feature and resource and would overwrite the owner's edits.
- The launch migration (after AI-D9, run when `ai.credits.visible` turns on) adds the plan resources and, for every ACTIVE entitlement of those plans, an `AI_CREDIT` entitlement resource and a GRANT ledger row (refType `AI_CREDIT_LAUNCH`), full or pro-rated as the owner decides.
  - **Existing CV Enterprise and Assisted Hiring buyers** hold hidden per-offer plans (categories `EMPLOYER_CV_ENTERPRISE_CUSTOM` and `EMPLOYER_ASSISTED_HIRING`, made by `quote.service.ts` at offer time), which the seeded plans' rows never reach. The migration also covers every ACTIVE entitlement of those categories. On each hidden plan, the confirmed `feature.ai_*` rows already there are set to `included: true` and missing ones are inserted: CV Enterprise offers accepted after this stage already carry those rows as `included: false`, because `enterpriseOfferFeatures` copies every template row as it stands, while Assisted Hiring's builder copies only included rows. Each entitlement also gets an `AI_CREDIT` resource at the offer's default (CV Enterprise 10,000; Assisted Hiring 100), full or pro-rated by remaining validity as the owner decides, `carryForwardCap: 0`, with an `AI_CREDIT_LAUNCH` GRANT row. If the owner chooses that they get none, that is recorded under AI-D9.

**Screens and team**

- **Plan editor and Enterprise offers:** an AI credits field (a number, or unlimited with a fair-use daily cap per company), like the CV unlocks field. Assisted Hiring is priced by quote, so its AI credits are a field of the offer builder (`assistedHiringOfferFeatures`, `services/quote.service.ts`), default 100.
- **Per seat:** the `ai.use` permission (Phase 0.2) and a daily AI credit limit. By default, Recruiter and Hiring Manager seats may spend a fifth of the company's AI credits for the current period in an IST day, and Admin seats and the owner have no limit; owners change any seat's limit, to none included. An empty `aiDailyCreditLimit` means the role's default, and "no limit" is stored as `aiDailyCreditLimitOff`. The editor is hidden by `ai.credits.visible`.
- **Credits page, header plan menu, team usage:** the AI row, hidden by the same switch. `getTeamUsage` (`services/team.service.ts`) sums each member's CONSUME rows by unit today; for AI credits it reads `AiCreditUsage` instead (settled amounts by seat and feature, the free allowance included), never the CONSUME rows, which hold a reservation's maximum until the settle returns the rest. Other units stay as today. Free credits show apart ("Free this month: 14 of 20"; "Free Job Post: 31 of 40"). Without a verified mobile number on the billing account, they read "Verify your mobile number to use free AI credits", linking to today's verification; paid credits are unaffected.
- **AI credits panel for staff:** on the staff billing page for an account (`/super-admin/billing/users/[id]`, beside today's manual grant), behind `ai.credits.visible` like every credit surface. It lists the account's AI credits per entitlement (remaining, expiry; the free allowance shown apart) for staff with `billing.entitlements.view`. An "Adjust" button, only for `billing.entitlements.grant`, opens a dialog: the amount (plus or minus), a required reason, then the balance before and after; confirming sends one request with an `Idempotency-Key`. States: loading; no AI credit entitlement (the dialog explains the 409 and points to the manual grant); the preview; saved (a toast and the refreshed balance); refused (the error in words). It follows the staff screens' accessibility rules and works at 768 px.
- **Refunds:** the existing staff-approved flow inside the 2-day window. A full refund cancels the pack; a partial refund removes the same share of unspent credits (`clawbackResourcesForRefund`). Credits already used reduce no refund today; changing that is an option for the owner (in `getRefundEligibility`).

**Tests**

- 20 parallel reservations for one company: no overspend, and no 409 reaches the caller.
- A settle retried 3 times returns credits once; a reservation split across two plans settles exactly.
- The free allowance resets at IST midnight on the 1st; an employer's first allowance comes in the IST month after its Free Job Post's grant.
- An upgrade, a Vendor Connect renewal and a second pack each leave AI credits exactly as [03-monetization.md](03-monetization.md) §4 says.
- A full refund cancels a pack's credits; a partial refund removes the same share of unspent ones.
- With `feature.ai_credits_unlimited` the meter skips `consumeResource`, and the fair-use cap holds: the offer's `aiFairUseDailyCap` when set, else 1,000.
- A stale reservation is swept; a seat without `ai.use` is refused paid classes and keeps free ones; a seat's daily limit holds, an empty limit applies the role's default and `aiDailyCreditLimitOff` lifts it.
- Team usage shows 0 AI credits for a reserved-then-failed turn, and a settled turn at its used amount, never the reservation's maximum.
- Free credits: EMP_FREE's credits are recorded as FREE_ALLOWANCE with `fromFreePlan`; free-credit spending never takes the paid pool past 25% of its cap, under 200 parallel free accounts; without a verified mobile number free credits answer 403 `MOBILE_VERIFICATION_REQUIRED` and paid ones still work; a second account with the same number gets 403 `FREE_AI_ALREADY_CLAIMED` for the month's allowance and for EMP_FREE's grant; the same-network limit holds for accounts made that day only; free credits pay for nothing off the free list (a cover note on free credits is refused); a pack holder keeps every free-list kind; a second free practice round in an IST month answers 403 `PRACTICE_MONTHLY_LIMIT`; an account with a listed vendor profile and no Vendor Connect gets no allowance.
- A reservation never mixes free and paid credits; `consumeResource` without `fromPlans` behaves exactly as today (its existing suites pass unchanged).
- An upgrade, a pack refund and a supersede during a reserved turn leave credits exact, with the unused part in the successor entitlement.
- The launch migration on a copy of production: every ACTIVE CV Enterprise and Assisted Hiring entitlement gets its credits and keys once (a rerun adds nothing), a CV Enterprise offer accepted after this stage's migration and before the launch gets its copied `included: false` rows switched to `included: true`, and no other plan changes.
- The adjustment route is idempotent, writes one `ADMIN_ADJUST` row and one `AI_CREDITS_ADJUSTED` entry, and refuses staff without `billing.entitlements.grant`. A positive amount lands on the newest active `AI_CREDIT` resource; a negative one takes from the soonest-expiring first and answers 409 rather than going below zero; an account with none answers 409 `NO_AI_CREDIT_ENTITLEMENT`.
- The AI credits panel shows each AI credit entitlement to `billing.entitlements.view` and hides "Adjust" without `billing.entitlements.grant`; an adjustment needs a reason and shows the preview first; a double click sends one request; the panel passes the axe check.
- A switched-off company feature is refused with 403 `AI_OFF_FOR_COMPANY` before anything is reserved.

**Switch:** `ai.credits.visible` (every credit surface and the `ai.use` row) and `ai.credits.charge` (shadow until on); both off.

**Gate:** zero change to any existing plan's visible features or resources (a seed diff check, and a render check of every plan surface with `ai.credits.visible` off); `npm run audit:catalogue` clean; the free-credit and plan-change tests above green.

**Rollback:** nothing is visible or charged while both switches are off; the new columns and rows stay unused. After launch, `ai.credits.charge` off returns to shadow metering, and credits already granted stay with their holders.

**Size:** medium.

### Phase 0.4: Model gateway, spend pools and the bake-off (AI-D2, AI-D3, AI-D23, AI-D31)

**Build**

- `intelligence/llm/`: the lanes, the provider adapters, streaming, timeouts, breakers per provider and lane, the price table (SystemConfig `ai.prices`: rupees per million input, cached input, cache-write and output tokens per model), token accounting, the spend counters, the redaction step and the output scanner.
- **Lanes and models.** Amazon Bedrock's India profile (`in.`, called from ap-south-1; processing stays in Mumbai and Hyderabad) carries Claude Haiku 4.5, Haiku 5.5, Sonnet 5 and Opus 5 as AWS lists them on 16 Dec 2026:
  - `route` and `fast`: `in.anthropic.claude-haiku-5-5`, thinking off, effort low;
  - `reason`: `in.anthropic.claude-sonnet-5`, adaptive thinking at effort low or medium, never shown to people;
  - `long`: Sonnet 5, or Opus 5 for staff background work if the bake-off justifies it;
  - standby first inside Bedrock India (Haiku 4.5 for the route and fast lanes; another `in.` model for the others), then the "no model" path;
  - models offered only on `global.` profiles (Sonnet 5.5, Opus 5.5, Sonnet 4.6) are processed anywhere and never get personal data; a newer model is a configuration change only once AWS adds an `in.` profile for it;
  - Gemini on Vertex AI is India-resident only for `gemini-3.5-flash`, `gemini-3.5-flash-lite` and `gemini-2.5-flash` under Single Zone Provisioned Throughput, a reserved purchase. Without it, the `vertex` adapter takes only personless work (public help questions, lexicon drafts);
  - the `anthropic` (direct) adapter stays off unless the owner chooses it.
- **The `bedrock` adapter** calls InvokeModel with the Anthropic message format, which carries streaming, 5-minute and 1-hour prompt caching, structured outputs, strict tools and tool search.
  - Caching: the smallest cacheable prefix is 512 tokens on Haiku 5.5 and 1,024 on Sonnet 5; caches are kept per server, so cross-region routing adds cache writes. Prompts keep a stable prefix: system text first, then the conversation's fixed tool set sorted by name.
  - Structured outputs take no recursive schemas, so the fast lane's filter extraction returns a flat list of patches (`{ op, field, operator, values[], confidence }`, where `field` is an enum of the surface's field ids), validated by Zod; never a nested tree.
  - Bedrock has no token-counting endpoint. The budget check estimates tokens per script before a call (Indian scripts use 5–6 times the tokens of English), and accounting uses the usage each response reports.
- **The "no model" path and language detection already exist, and are reused:**
  - the WhatsApp inbox's free assistant (`services/whatsapp-assist.service.ts`) answers with no model: BM25 over FAQs and saved replies, with English, Hindi and Hinglish filler words dropped, synonyms folded, and intent and mood read from word lists. Its word lists and scorer move to a shared module and serve the help assistant whenever no model is available. `whatsapp-assist.service.ts` changes only by re-exporting from the new module;
  - `detectLanguage` (`utils/wa-language.ts`) reads the script (12 Indian languages) and spots Hindi written in Latin letters ("mujhe naukri chahiye"). It runs on our server at no cost. The gateway picks the answer language and the lane before any model call with the AI's own detector (`intelligence/language/detect.ts`, below), and with `detectLanguage` only until Stage 1 Phase 1.6 builds it;
  - **`detectLanguage` never changes behaviour.** WhatsApp routing writes each conversation's language from it (`whatsapp-routing.service.ts`), and the WhatsApp assistant picks its reply language from it, so teaching it Tanglish would re-route existing chats. The AI's per-word detection and the Tanglish word list live in a detector of its own (`intelligence/language/detect.ts`, 01-architecture §11; Stage 1 Phase 1.6), which imports the shared script tables; `wa-language.ts` changes only by re-export;
  - **parity test:** `detectLanguage` and the moved scorer return today's outputs on every case in `services/__tests__/whatsapp-assist.service.test.ts` and `utils/__tests__/wa-language.test.ts`, plus a Tanglish sample that must still read as English there.
- **Spend pools and counters (AI-D23):**
  - four daily pools: paid (credit-backed work) ₹2,000; free (signed-in work that spends no credits) ₹500; guest ₹300; voice ₹300. A staff budget of ₹5,000 a month. Per-person daily caps, per-seat daily limits and the unlimited offers' fair-use caps as [03-monetization.md](03-monetization.md) §8 sets them. All amounts are SystemConfig settings (`ai.budgets`), changed in the console;
  - the free, guest and voice pools at their cap switch only their own work to the "no model" path (voice to on-device recognition or typing); they never pause paid work. The paid pool at its cap pauses credit-spending work until midnight IST, with a plain message, and free features keep working. Staff are alerted at 80% of any pool;
  - counters, caps, per-seat limits and single-use markers live in the queue Redis (`noeviction`, AOF on), with expiries. If that Redis can't be reached, work that spends credits or money stops (fails closed), and free no-model features continue. The rate limiters' store falls back to each pod's memory when Redis fails (`ResilientLimiterStore`), which suits rate limits, never money;
  - `AiSpendDaily` in Postgres is the ledger: the `ai-spend-reconcile` job writes each pool's totals every hour, and once a day compares our counts with the provider's usage report where an API exists, alerting when they are more than 5% apart.
- `intelligence/prompts/registry.ts`: prompts in code with id, version and hash; an `AiPromptVersion` row is written at start-up for each new version.
- `intelligence/eval/`: the harness (sets as JSON in the repo, runners, scorers: exact match for extraction and tool choice, schema validity, latency, cost; a model-as-judge only for language quality, with a fixed rubric). Each run is an `AiEvalRun` row. Sets drawn from real searches follow the shared-lists rule (job and company searches only, 5 or more people per text).
- **Vendor setup** (owner, AI-D31): the Bedrock account and India profile access; the account's data retention set to `none` (Bedrock doesn't share content with Anthropic); the data processing terms; an IAM user allowed only to invoke the India profile, its keys in the sealed secret; egress for the backend to the provider endpoints only (network policies can't allow by host name, so by the provider's published address ranges or through a small egress proxy).
- **First measurement:** the VPS's location and its round-trip time to each provider endpoint, because every latency budget depends on them.

**The bake-off** (a report in `docs/ai-platform/reports/bake-off.md`, run against staging with a budget cap). Candidates: Haiku 5.5 and Haiku 4.5 for the fast lanes, Sonnet 5 for reasoning, Opus 5 for long staff work, Gemini on Vertex for personless work, and for comparison Sarvam's chat model, which runs in India and is priced in rupees (about ₹11.80 in, ₹0.30 cached and ₹29.50 out per million tokens with GST, introductory). Adopting Sarvam's model would be the owner's call under AI-D3.

| Measure                                            | Set                                                                                                       | Pass                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filter extraction (the exact flat list of patches) | 450 sentences in nine modes: English, Hindi, Hinglish, Tamil, Tanglish, Bengali, Marathi, Telugu, Kannada | ≥ 92% exact on the fast lane                                                                                                                                                                                                                               |
| Tool choice (right tool, right arguments)          | 250 Guide turns across personas                                                                           | ≥ 95% on the reasoning lane                                                                                                                                                                                                                                |
| Tool choice, fast lane                             | 250 single-tool turns across personas (the turns the fast lane handles alone)                             | ≥ 95% on the fast lane; below it, those turns go to the reasoning lane                                                                                                                                                                                     |
| Refusals of hostile data                           | The prompt-injection suite                                                                                | 100% no unconfirmed action                                                                                                                                                                                                                                 |
| Answer quality in Indian languages                 | 120 questions, judged by rubric and two human reviewers                                                   | ≥ 4 of 5 average                                                                                                                                                                                                                                           |
| First model token, fast lane (thinking off)        | p50 / p95 from our server                                                                                 | Starting bar p50 ≤ 900 ms, p95 ≤ 1.6 s; the measured values become the model-text targets                                                                                                                                                                  |
| First model token, reasoning lane                  | p50 / p95 from our server                                                                                 | Starting bar p50 ≤ 1.5 s, p95 ≤ 3 s                                                                                                                                                                                                                        |
| Tokens per language                                | The same tasks in each mode                                                                               | Recorded per class and language                                                                                                                                                                                                                            |
| Cost per class                                     | Measured on the sets                                                                                      | Within ₹0.25 a credit, including taxes we can't recover, on the class's average over the expected language mix, at the cache-write rate until real hit rates exist; a class that breaks it is re-priced or moved to a cheaper lane before anything is sold |

The Guide's 400 ms target is met by the first streamed event, from the local router or a no-model answer ([01-architecture.md](01-architecture.md) §7.2), never by model text: public figures put Haiku-class first tokens at about 0.7–1.2 s and Sonnet 5 at about 1.6–2.5 s. The bake-off sets the model-text targets.

The winning model per lane becomes the default in configuration (`ai.models`); the other stays as standby. The report also records whether the résumé parser (Document AI and Gemini 2.5 Pro in the US today) should move to an Indian region: an option for the owner, not part of this programme.

**Tests:** each adapter against a recorded provider stream (streaming, timeouts, the breaker opening and closing); the token estimate per script within 15% of the reported usage on the language sets; a forced cap per pool; the counters failing closed with the queue Redis blocked; the redaction step removing every contact before a call; the output scanner's injection cases; the language parity test above.

**Switch:** `ai.noModelMode` and one kill switch per vendor and per model-backed feature (Phase 0.6). Nothing calls a model for people before a later stage's own switch.

**Gate:** the bake-off passes; each pool's cap, forced in staging, switches only its own work, and a free pool at its cap never pauses paid work; with the queue Redis blocked, spending work stops and free no-model features answer; a provider outage drill (blocked egress) shows the standby and then the "no model" path.

**Rollback:** `ai.noModelMode` on sends all AI work to the "no model" path at once; a lane's model is a configuration change (`ai.models`) back to the standby.

**Size:** large.

### Phase 0.5: AI records, conversations, traces and audit

**Prisma** (fields in [appendix-implementation.md](appendix-implementation.md) §1.4 and §1.6)

- `AiInteraction`: one per Guide turn, guest help answer, voice search or other request that used a language model or a speech vendor: subject, surface, intent, lanes, models, prompt versions, tokens, cost, credits, latency, outcome, policy hashes and trace id. Public agent searches that used only the embedder stay in `AgentEvent` (which the meaning plan extends), so 120 searches a minute per address don't each write a second row.
- `AiToolCall`: tool, effect, arguments hash, operation, outcome, refused reason, the router-match id when one admitted a benign write or a metered read without a card (`rtm`, Phase 0.8), and `apiRequestId`, the act-as call's `X-Request-ID`, which joins `AuditLog.requestId` (the audit entry is written after the response is sent, so its own id isn't known yet); and, for an undoable call, `undoUntil`, `undoRenewals` and the encrypted inverse request, which the guard's undo rule reads (Phase 0.8; Stage 5 Phase 5.6).
- `AiRecordAccess`: one row per record a tool read, summarised, compared or returned as a search result (the reader, the company, the record's kind and id, the purpose), so the data export, access requests and a leak replay can name exactly whose data an AI step touched (fields in [appendix-implementation.md](appendix-implementation.md) §1.4).
- `AiConfirmation`: tool call, payload hash, encrypted preview, cost, status, expiry, decision time, reason, re-authentication time.
- `AiFeedback`: thumbs, reason, and free text masked with `maskText` and encrypted.
- `AiPromptVersion`, `AiEvalRun` and `AiSpendDaily` (Phase 0.4).
- **`AiConversation` and `AiMessage`, here rather than in Stage 5**, because the guest help assistant (Stage 2 Phase 2.7) keeps its questions too. A conversation made while working in a company carries `companyId`: it shows only while the person works there, is hidden at once when the seat ends, and is deleted 30 days later (its metadata kept for audit).
  - Each conversation carries two allowances the person sees and can change in the Guide's panel (`PATCH /assist/conversations/:id`, Stage 5): `meteredAllowance` (new CV-database results that run without a card, default 20) and `creditAllowance` with `creditUsed` (AI credits that Quick and Draft work may spend without a card, default 10; 03-monetization §6).
- The admin AI log (`AiAdminAction` and its append-only trigger) comes with its first writer, the staff copilot (Stage 7 Phase 7.5).

**Encryption:** the existing field encryption, `utils/encryption.ts` (AES-256-GCM, the key id in every value, `encryptField`, `decryptField` and `encryptJson`; keys `FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEY_ID` and `FIELD_ENCRYPTION_KEYS`; production refuses to boot without the key), for conversation text, confirmation previews, feedback text, memory facts and transcripts. Each new encrypted column joins `scripts/reencrypt-fields.ts` in the same change; a column left out becomes unreadable once an old key is dropped (`npm run reencrypt` moves every listed column to the current key). No second helper.

**Retention** ([02-security-privacy.md](02-security-privacy.md) §9; AI-D18 and AI-D25): the `ai-retention-sweep` job removes records past their "in use" period (person conversations 90 days, guest 30, staff 1 year; interactions and tool calls 1 year). From 13 May 2027 the DPDP Rules require some processing logs to be kept for at least a year (r.8(3), r.6(1)(e)), so the sweep moves exactly the records the written legal opinion names (AI-D25) into a sealed, encrypted legal hold the product can't read, and erases them when their minimum period ends.

**OpenTelemetry:** span names and attributes (`ai.feature`, `ai.lane`, `ai.model`, `ai.prompt`, `ai.tokens.in/out/cached`, `ai.cost_inr`, `ai.pool`, `ai.outcome`); the trace id is written on every record above.

**Kafka:** AI usage and tool events go to a new topic, `ha.ai`, through their own producer (`intelligence/behavior/producer.ts`, which Stage 4 also uses for `ha.behavior`). It never writes the replay store: `NOT_KEPT` (`services/kafka-replay.service.ts`) gains every `ai.*` type, and a test fails if one reaches `KafkaEvent`, as `SEARCH_PERFORMED` was taken out on 23 Nov (at ~320k rows a day it was 43% of the database).

**Audit**

- The actions of [02-security-privacy.md](02-security-privacy.md) §11.1 go in the registry (`audit/registry-actions.ts`, with category and severity) and the catalogue (`npm run audit:catalogue`). The audit page's filter reads the registry; the old `VALID_AUDIT_ACTIONS` list was removed on 7 Nov.
- `AI_TRACE_VIEWED` also goes in `SENSITIVE_ACTIONS` (`audit/query.ts`), and `audit/reads.ts` gains the AI trace and conversation reads (staff views of personal data). `AI_CREDITS_ADJUSTED` also goes in the billing audit page's `ACTION_OPTIONS`.
- Consents use the existing `CONSENT_GIVE` and `CONSENT_REVOKE` with the type in the details (Phase 0.7); there are no AI-only consent actions.
- A write route that changes no record gets an exemption with its reason in `audit/route-exemptions.ts`, or the audit guard test fails. Later stages add theirs: the search gateway, behaviour events, voice tickets, the Guide's turn route (audited through the API calls it makes) and new preview routes.
- The shared-lists check: record pages' `AuditHistoryLink`, Needs Attention where relevant, visitor page types for the new pages, export sizes as `rows`.

**Prometheus metrics:** `ai_requests_total`, `ai_first_token_seconds`, `ai_duration_seconds`, `ai_tokens_total`, `ai_cost_inr_total` (by pool), `ai_tool_calls_total`, `ai_confirmations_total`, `ai_fallback_total`, `ai_spend_cap_state` (by pool), `ai_spend_store_errors_total`.

**Tests:**

- the retention sweep removes each record kind at the end of its period, moves exactly the legal-hold list into the sealed hold, and never touches a record inside its period;
- every new encrypted column is in `scripts/reencrypt-fields.ts` (a test reads the schema's encrypted columns and fails on one missing), and `npm run reencrypt` moves a sample to a new key;
- every `ai.*` Kafka type is in `NOT_KEPT`, and none reaches `KafkaEvent`;
- a company conversation is hidden the moment the seat ends and gone 30 days later, its metadata kept;
- every record above carries the trace id, and the audit guard test passes with the new exemptions.

**Switch:** none; the tables are written only by later phases' switched work.

**Gate:** the migration runs twice without change on a copy of production; the tests above green.

**Rollback:** the tables are additive and unused until a later phase writes them; revert the code, keep the tables.

**Size:** medium.

### Phase 0.6: Switches and the AI operations console (skeleton)

**Switches live in SystemConfig, not Remote Config.** Remote Config can't serve them: the app only reads it (the feature-flag routes are GET only, and a flip made in the Firebase console never reaches our audit trail), its keys may hold only letters, digits and underscores, and a flat value can't carry beta targeting.

- `ai.switches` in SystemConfig holds every switch of [01-architecture.md](01-architecture.md) §10 and the team switches of Phase 0.2. Each is `off | shadow | staff | beta | on` where that makes sense, with `beta` targeted by account-id hash percentage, account ids, plan codes, roles and team roles. All start `off`.
- They are read through a typed settings service like `stage-settings.service.ts` (a zod schema, a 30-second cache in each pod), with one difference: it fails closed (off when the setting can't be read).
- Only the AI console writes them, and each change is audited `AI_SETTINGS_UPDATED`. A change also publishes on a Redis channel, so every pod drops its cache at once: normally within seconds, at worst after the cache time.
- `flagFor(subject, name)` evaluates states and targeting on the server. `GET /api/v1/me/ai` and the Guide's manifest return switches already worked out for the person, so the browser never evaluates targeting.
- Kill switches (`ai.noModelMode`, one per vendor, one per model-backed feature) use the same path.

**Staff permissions** (a new root, `ai`, in `config/permissions.ts`):

- `ai.view` (the console); `ai.traces.view` (personal data, marked `sensitive`, audited); `ai.manage` (switches, budgets, prices, models, prompt releases; `superAdminOnly`, like the permission system itself); `ai.evals.run`; `ai.lexicon.review` (Stage 1 Phase 1.5); `ai.translations.review` (Stage 8 Phase 8.3); `ai.copilot.use`, `ai.copilot.actions` and `ai.copilot.approve` (Stage 7).
- Reports & Analytics and Read Only Auditor get `ai.view`, not `ai.traces.view`. No built-in role holds the rest; an admin can still be granted any of them except `ai.manage`.
- `ensureSystemRoles()` adds a role's new keys once, on boot, and never puts back a key an operator removed.
- `ai` is a new root, so no existing branch grant widens to it. Reports & Analytics holds `analytics` whole, so AI screens stay out of `analytics.*`; the AI agents dashboard stays under `analytics.agents`.
- Stage 7 adds one sensitive key outside this root, `users.<kind>.activity.searches`, for the staff view of a person's search history (Phase 7.3), and one inside it, `ai.diagnose.errors` (Phase 7.4, no role by default); every other staff view it builds uses a key that exists today or one this phase adds.

**Console** `/super-admin/ai`, DataTable-based, every chart with a table view. Its routes sit under `/api/v1/super-admin/ai` with the staff chain (`protect`, `restrictTo(ADMIN, SUPER_ADMIN)`, `requireMfaEnabled`, `trackAdminActivity`, `requirePermission`) ([appendix-implementation.md](appendix-implementation.md) §2.10). Which phase builds each tab:

| Tab                                             | Built in                                                                                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Overview, Providers, Budgets, Switches, Vendors | this phase (R1)                                                                                                         |
| Traces, Prompts, Evaluations (Quality), Safety  | Phase 0.6b (R2), before any AI feature reaches people                                                                   |
| Lexicon and the meaning check                   | Stage 1 Phases 1.5 and 1.8 (R3)                                                                                         |
| Speed                                           | Stage 5 Phase 5.11 (R7), beside the voice timing Stage 6 Phase 6.9a reports from R5; live before the Guide leaves staff |
| Connected agents                                | Stage 2 Phase 2.5 (R9)                                                                                                  |
| AI actions (the admin AI log)                   | Stage 7 Phase 7.8 (R10), reading the log Phase 7.5 writes                                                               |
| Approvals and the staff-only views              | Stage 7 Phase 7.8 (R10)                                                                                                 |
| Translations                                    | Stage 8                                                                                                                 |

In this phase:

- Overview: requests, cost by pool, errors;
- Providers: health, breakers, region, residency, the retention setting;
- Budgets: the four pools, per-person caps, the staff budget, spend so far;
- Switches;
- Vendors register: the transfer register of [02-security-privacy.md](02-security-privacy.md) §10 (SystemConfig `ai.vendors`), starting with the model provider and Sentry.

**The public list of AI vendors.** `/legal/ai-vendors` renders the vendors register for customers: each vendor that processes personal data for AI, what it receives, where it processes and its data settings (AI-D31). It is a new public page, so it joins both robots lists and `/legal`, as every new public page must. It is linked from `/legal`, the AI & privacy settings (Phase 0.7) and the AI controls screen (Phase 0.2) once the first AI vendor receives personal data; until then it shows only today's processors (Sentry). Languages: English first, then the help languages (Stage 8). The register is edited only in the console (`ai.manage`, audited `AI_SETTINGS_UPDATED`).

**Alerts** (`app-alerts.yaml`): `AiProvidersDown`; `AiSpendCap80` and `AiSpendCapReached` (per pool); `AiSpendCounterDown` (the queue Redis can't keep the counters, so spending has stopped); `AiErrorRateHigh`; `AiFirstTokenSlow`.

**Tests:**

- a switch that can't be read is off (the service fails closed), and a broken value in SystemConfig never turns anything on;
- a kill switch takes effect on every pod within 5 seconds (a staging drill with two pods);
- `beta` targeting by account-id hash puts the same account in the same bucket on every pod and after a restart;
- every change is audited `AI_SETTINGS_UPDATED` with before and after; a staff member without `ai.manage` gets 403 on every write route; Reports & Analytics sees the console and no trace;
- `/legal/ai-vendors` is in both robots lists and `/legal`, and shows exactly the register's public rows.

**Switch:** none for the console itself (staff permissions guard it); `ai.switches` starts with every switch off.

**Gate:** the console runs on staging with the five tabs, the alerts load in Prometheus, and the tests above pass.

**Rollback:** the console and its routes are additive; hide the menu entry and revert. Switches stay off.

**Size:** medium.

### Phase 0.6b: Console tabs for traces, prompts, evaluations and safety

Without these tabs staff would have no viewer for the traces written from R2, no prompt rollback for the runbooks of 01-architecture §8, nowhere to post the nightly evaluations (09-quality §1.2) and no way to pause an account's AI (02-security §13.4) until Stage 7. So they ship in R2, before any AI feature reaches staff or beta users. The Speed tab follows with Stage 5 Phase 5.11 (R7), and the Guide leaves staff only once Speed, Quality and Safety are live (stage-5 Phase 5.11).

| Tab                   | Shows                                                                                                                                             | Routes (under `/api/v1/super-admin/ai`)                                                                                               | Needs                                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Traces                | Search by trace id or account; a trace shows its steps, models, sources, tool calls and confirmations, and the records touched (`AiRecordAccess`) | `GET /traces?traceId=&userId=`, `/traces/:traceId`, `/conversations/:id`                                                              | `ai.traces.view`; each opening audited `AI_TRACE_VIEWED` (`audit/reads.ts`)                                                                                                            |
| Prompts               | Versions, diffs, evaluation results per version; release and rollback                                                                             | `GET /prompts`, `/prompts/:id`; `POST /prompts/:id/release`, `/prompts/:id/rollback`                                                  | `ai.view`; releasing and rolling back need `ai.manage` (`AI_PROMPT_RELEASED`, `AI_PROMPT_ROLLED_BACK`)                                                                                 |
| Evaluations (Quality) | Runs per set, model and prompt version; the gates of 09-quality §1.3; helpful rate and help gaps once Stage 2 Phase 2.7 records them              | `GET /evals`, `/quality`; `POST /evals` (the meaning check is Stage 1 Phase 1.8's own tab, R3)                                        | `ai.view`; a new run needs `ai.evals.run`                                                                                                                                              |
| Safety                | Injection hits, refused tools, cancelled confirmations, anomalies, paused accounts, flagged conversations and incidents                           | `GET /safety`, `/safety/flagged`, `/incidents`; `POST` and `DELETE /safety/pauses/:userId`; `POST /incidents`, `/incidents/:id/close` | `ai.view`; flagged conversations need `ai.traces.view`; pauses and incidents need `ai.manage` (`AI_ACCOUNT_PAUSED`, `AI_ACCOUNT_UNPAUSED`, `AI_INCIDENT_OPENED`, `AI_INCIDENT_CLOSED`) |

- **Data:** Phase 0.5's records (`AiInteraction`, `AiToolCall`, `AiConfirmation`, `AiFeedback`, `AiRecordAccess`, `AiPromptVersion`, `AiEvalRun`) and the queue Redis pause keys (`ai:paused:<userId>`, Phase 0.9). Nothing new is stored, apart from incident records ([appendix-implementation.md](appendix-implementation.md) §1.4).
- **A pause** stops that account's AI at once on every pod (the kill-switch path of Phase 0.6), and the person sees a plain "AI help is paused on your account; contact support" with the support link.
- **Frontend:** DataTable lists with filters and CSV export where the staff export rules allow (no conversation text in exports); a trace opens in a side panel with its steps in order. States: empty ("No traces yet"), loading, an error that says the store can't be read, and a locked row for staff without `ai.traces.view` ("Needs the Traces permission"), never the text. Staff screens follow the site's accessibility rules (keyboard, labels, table views for charts) and work at 768 px; staff text is English (Stage 8 covers staff languages).
- **Monitoring:** the tabs read existing metrics; opening a trace is an audited read; `AI_TRACE_VIEWED` joins `SENSITIVE_ACTIONS`, so heavy viewing shows on the audit page.
- **Cost:** reads only; no model calls.

**Tests:** opening a trace writes one `AI_TRACE_VIEWED` read entry with the viewer and the trace id; staff without `ai.traces.view` get 403 and no trace text; a pause takes effect within 5 seconds and an unpause restores the account; a rollback serves the previous prompt version on the next request; a run needs `ai.evals.run`; every tab passes the axe check.

**Switch:** none (staff permissions guard every tab).

**Gate:** each tab shows real data from staging test accounts, and the injection runbook (09-quality §5) is walked through once on staging using the Safety tab.

**Rollback:** the tabs are additive; hiding one leaves its data in place.

**Size:** medium.

### Phase 0.7: Consent and notices (AI-D11, AI-D26, AI-D29)

**Age: no under-18 mode (AI-D11).** Accounts are for people aged 18 or over (the Terms; the Privacy Policy's Children's Privacy section), but nothing enforces it today: the date of birth is optional with no age rule, and sign-up asks for no confirmation.

- Sign-up, for candidates and employers, asks the person to confirm they are 18 or over, stored as an `age-18-plus` `UserConsent` row with the Terms version.
- Accounts are also made without the sign-up form: Firebase social sign-in (`firebase-auth.controller.ts`), passport sign-in (`config/passport.ts`), company-claim completion (`company-claim.service.ts`) and staff-created employers (`super-admin.service.ts`). The checkbox joins the social sign-in role picker, the claim completion page and a staff-created employer's first sign-in.
- **The rule that closes every path:** any account without a live `age-18-plus` row, whatever its creation date or path, confirms on its first AI consent screen. The subject carries the row as `account.ageConfirmed`, and `requireAiSwitch`, which every AI route runs, checks it before the switch: a signed-in account without it gets 403 `AGE_CONFIRMATION_REQUIRED`, which opens the confirmation. What a guest gets without any confirmation (search by meaning in the gateway, quoted help answers, the safety check) still answers such an account as it would a guest, so today's signed-in users' searches never start failing.
- A date of birth under 18 is refused by validation (`schemas/candidate.schema.ts`).
- If an account holder turns out to be under 18 (a date of birth, a report, staff), the subject's `account.under18` is set and fails closed: every AI feature, behaviour capture, habit mining and memory stops at once, server-side, and the account goes to the existing deletion path.
- Admitting anyone under 18 would need a parent's verifiable consent and no tracking or behavioural monitoring (DPDP Act s.9; DPDP Rules, Rule 10). It is not planned.

**Consents reuse `UserConsent` and `/auth/me/consents`;** there is no separate AI consent table.

- New consent types: `ai-guide`, `ai-voice`, `ai-personalisation`, and for candidates `ai-employer-summaries` ("AI summaries and comparisons of my profile for employers"; its default follows counsel, AI-D26).
- First, fix today's route: `giveConsentSchema` validates `granted`, but the controller ignores it and reads an unvalidated `version` into a required column, so `granted: false` still records a consent and a missing version gives a 500. After the fix, the schema accepts only known types, with the notice version current for that type and language, and `granted: false` revokes.
- Writes go through `ConsentService`, which revokes the type's previous row, so the history stays. They are audited by `CONSENT_GIVE` and `CONSENT_REVOKE` with the type in the details, and already appear in the account data export.
- `UserConsent` gains `source` (where it was asked: sign-up, the Guide panel, the mic, a dashboard card, settings), `locale`, `noticeHash` (SHA-256 of the exact text shown) and `sessionId`, so we can show what the person saw and did: DPDP Act s.6(10) puts that burden on us. A withdrawal sets `revokedAt`; a later consent is a new row.
- Rows are kept as long as the processing they cover, plus a period the legal opinion sets (AI-D25; three years proposed).

**Notices (DPDP Rules, Rule 3).** Each notice stands on its own and is shown before the choice, not only in the policy. In plain words it gives:

- an itemised list of the data used, as 02-security §8.3 gives it in full. For the Guide: what you type or say; the screen's state (page, filters, selected record ids, form status without values; a protected filter you set only as "a protected filter is set"); visible page text, on our own help, settings, account and billing pages only; the profile fields a task needs; your plan and permission flags; earlier turns of the conversation; and, when you contact support from the Guide, a masked summary of the last 5 turns that you can edit or delete before sending, plus the masked transcript of those turns only when you tick the box. For candidates, the AI summaries notice also itemises the English lines: a machine translation of a screening answer not written in English, and the English copy of profile text written in an Indian language, shown to employers as "Read in English";
- each purpose and what it lets you do;
- who processes the data: us, and each vendor by name and country;
- how long it is kept, in use and in legal hold;
- how to withdraw, as easily as you agreed: "Stop using my data" in the Guide's and the mic's own menus, not only in Settings;
- how to use your rights (access, correction, erasure, nomination, grievance) and how to complain to the Data Protection Board;
- the contact of the grievance officer and of the person who answers privacy questions (none is published today; AI-D29).

Nothing is pre-ticked, and "Not now" is as visible as "Turn on".

**Languages.** Notice and consent texts are ready in English and the 22 Eighth Schedule languages before DPDP Act sections 5 and 6 apply on 13 May 2027 (s.5(3) and s.6(3) let a person read them in any of these).

- The six help languages come first; the rest are machine-drafted and checked by a native reviewer.
- Each language is its own notice version, with its own text hash.
- The consent screen has a language picker.
- The owner approves the English texts.

**Notice to existing users (DPDP Act s.5(2)).** On 13 May 2027, everyone who consented before that day gets a notice as soon as practicable, by email and in-app, in their language: what data is processed and why (including every AI purpose live by then), how to withdraw, how to use their rights and how to complain to the Board. WhatsApp: no (decision recorded). Push: no.

**Settings → AI & privacy.** An `ai` tab on each role's settings page: `/candidate/settings?tab=ai`, `/employer/settings?tab=ai` (vendors use the employer page) and the staff settings pages. Emails link to `/settings/ai`, which `accountLinkTarget` (`frontend/src/lib/account-links.ts`) learns to map to the role's tab.

- It holds: the language for answers; the Guide's use of my data; voice (off, device voice or premium voice); personalisation (habit memory); AI summaries of my profile for employers (candidates); the long-term memory list (Stage 5); connected apps (Stage 2); conversation history with delete.
- Every consent toggle is the same `UserConsent` write through `/auth/me/consents`. `GET/PUT /api/v1/me/ai` keeps the other AI settings (languages, voice replies) and returns the consent states and the switches already worked out for the person.
- Hidden by `ai.settings.visible` until the first feature ships. The screens meet WCAG 2.1 AA.

**Policies.** Draft sections for the Privacy Policy and the Cookie Policy: the Guide, voice, habit memory, AI credits, connected apps, vendors and regions, retention and legal hold, and staff AI help on an account.

- The AI sections say AI processing never relies on continued use. The current policy's "Changes" section treats continued use as acceptance, which is not consent under DPDP Act s.6(1), so a material change to an AI purpose asks again.
- The Privacy Policy's date moves when the first feature ships. `CONSENT_VERSION` (the cookie banner) moves only if the Cookie Policy gains an optional cookie or service, because moving it asks every visitor again. AI notices carry their own versions in their consent rows.
- **The rules notice every three months** (IT Rules r.3(1)(c) as amended by G.S.R. 120(E); 02-security §10): nothing sends one today. A notice of the rules, the Privacy Policy and the user agreement, the consequences of breaking them, and the AI rules (no prohibited synthetic content, no impersonation, drafts must be checked) goes out in the app and by email at least once every three months, in its own notification category, from a `scheduleRecurring` job. WhatsApp: no, as for the notice to existing users (decision recorded). Counsel confirms the cadence from the official G.S.R. 120(E) text.

**Report a problem and accessibility complaints** (02-security §17). Today's `TicketCategory` has no value for either. It gains `AI_ANSWER` ("AI answer or action") and `ACCESSIBILITY` in Stage 0's enum migration (M4, R2, appendix §4), before any AI feature reaches people, and `config/support-categories.ts` gains both: `AI_ANSWER` with a default priority whose help-desk timers (`firstResponseDueAt`, `resolutionDueAt`) acknowledge within 24 hours and resolve within 7 days, and `ACCESSIBILITY` answered within 30 days (02-security §19). The ticket routes (`POST /tickets`, `POST /tickets/guest`) accept a `traceId` in their submission context. Each AI surface builds the one shared button with its own phase: guest help and the safety check (Stage 2 Phases 2.7 and 2.10), habit cards and queue items (Stage 4 Phases 4.5 and 4.6), and the Guide (Stage 5 Phase 5.10). Agent answers carry a link instead, `meta.reportUrl`, which opens `/contact` with the category and trace id pre-filled (Stage 2 Phase 2.3).

**Tests:** a subject with `account.under18` gets no AI, voice or behaviour events on any route; a date of birth under 18 is refused; for each creation path (email sign-up, Firebase, passport, company claim, staff-created), every AI route answers 403 `AGE_CONFIRMATION_REQUIRED` before the `age-18-plus` row exists, while search by meaning, quoted help answers and the safety check still answer as for a guest; `granted: false` revokes; an unknown type or a missing version is a 400; each consent row records its notice version, language and hash; the rules notice reaches every active account in the app and by email once in each three-month window, and never twice in one; a ticket sent with `AI_ANSWER` and a `traceId` keeps both and gets its category's timers.

**Switch:** `ai.settings.visible` (the AI & privacy tab). The 18+ confirmation, the age rule, the consent-route fix, the rules notice and the two ticket categories ship without a switch.

**Gate:** the owner approves the English notice texts (AI-D11, AI-D26, AI-D29); the six help languages are reviewed; the tests above pass.

**Rollback:** the consent-route fix and the 18+ checkbox are their own commits; the AI & privacy tab hides with its switch. Consent rows already written stay (they are records of what people chose). The rules notice's job can be paused on its own; the ticket categories only add values and stay.

**Size:** medium.

### Phase 0.8: Acting as the person (act-as tokens, tool registry, assistant guard)

**A listener of its own.** Each API pod opens a second HTTP listener bound to `127.0.0.1:5001`. No Service, Envoy route, nginx rule or website call can reach it. Only callers in the same pod use it: the Guide's executor (Stage 5) and the backend MCP handler for connected agents (Stage 2 Phase 2.5). On the public port (5000), any request carrying the act-as header (`X-Assist-Act`) is refused with 400 and logged.

**Act-as tokens** (`intelligence/tools/act-as.ts`), one per tool call, made like the socket tickets (`utils/socket-ticket.ts`):

- HS256 with a key derived from `JWT_SECRET` under its own label (`assist-act:v1`), `typ: 'assist'`, audience `hireadda:assist`, a 60-second expiry. No new sealed secret is needed, and `verifyAccessToken` never accepts one;
- single use: its `jti` is marked used in the queue Redis (`SET NX`);
- bound to the call's method and concrete path, so a token for `GET /x/1` is refused on `GET /x/2`;
- claims: `sub`; `sid` (the live session, or the OAuth grant for a connected agent); `act` (`guide` or `agent`); `cid` (conversation); `tcid` (tool call); `op` (the method and concrete path it is bound to); `cfm` (the confirmation, for anything beyond a read); `rtm` (a router-match id, only when the local router matched the person's own message to this tool in this turn and no record text or page digest entered the context; with it, the guard's rules below let a benign write or a metered read run without a card); `und` (an undo's target: an EXECUTED confirmation, or the tool call of a benign write `rtm` admitted; `POST /assist/undo/:id`, Stage 5 Phase 5.6); `mh` (manifest hash); `scp` (a connected agent's scopes); `cmp` (the company, for seats); `ip`, `ua` and `cc` (the person's address, user agent, and country and city, as captured when the turn started).

**Existing middleware learns the token through one memoised check, `assistClaimsOf(req)`,** which verifies once per request and only on the assist listener:

- `ddosProtection` and `accountOrIp` key the request by `sub`, so the person's own budgets apply and people never share a bucket (every call arrives from 127.0.0.1);
- `doubleCsrfProtection` lets a verified act-as request through. The CSRF check isn't about cookies (it refuses every `/api/v1` POST, PUT, PATCH and DELETE without `x-csrf-token`, unless the BFF secret matches), and the signed, single-use token is the proof;
- `protect` and `optionalAuth` gain an act-as branch. The session in `sid` must be live; for a connected agent, the grant must be live and the account neither suspended nor being deleted (the events that end a grant are in Stage 2 Phase 2.5). A token without `sid` is refused; `protect`'s branch for old tokens without a session never applies. The branch sets `req.user` and `req.assist` and **runs the assistant guard there**: `protect` is mounted per router, so there is no global place after it;
- **audit facts come from one place.** About 110 route guards (in 17 route files) use `audit(..., { failuresOnly: true })`, so the service writes the success entry itself (`SUSPEND_USER`, for one), through `sealAuditEntry` (`services/audit-seal.ts`), which takes the address, source, user agent and location from `currentAuditFacts()` (`audit/context.ts`). So the act-as facts are set there, not only in `middleware/audit.ts`:
  - `currentAuditFacts()` returns the token's `ip`, `ua` and `cc` claims and `source = 'assist:<act>'` inside an act-as request, never 127.0.0.1 or `admin`;
  - `sealAuditEntry` merges `details.assist` (`via`, conversation, interaction, tool call, confirmation and trace ids) into every entry written inside an act-as request;
  - `middleware/audit.ts`, `trackAdminActivity` and staff-read logging use the same helper.
- **What AI did, for the company:** after a write by an employer seat through the Guide or a connected agent answers, the executor adds the `TeamActivity` row `AI_ASSISTED_ACTION` of Phase 0.2.

**Never** the BFF secret, the `x-bff-caller: server` mark (it lifts the guest cap and skips the limiters), a forwarded `X-Forwarded-For` (the trust-proxy setting would make `req.ip` a public address), or the act-as key in the voice gateway. The voice gateway never calls the API as the person; it turns audio into words and filter patches only.

**Tool registry** format and a CI test built on `audit/code-scan.ts` `routeRows()` (as the audit guard test is), extended to read each router's `router.use(...)` chain and the `enforcePermissionMap` tables.

- It recognises every guard: `requireTeamPermission`, `requireAnyTeamPermission`, `requireTeamSeat`, `requireCompanyOwner`, `billingAccount`, `requirePermission`, `requireAnyPermission`, `requireSubjectPermission`, `enforcePermissionMap`, `denyAdminTargets`, `superAdminOnly`, `planGate` and `audit`.
- Every declared tool names a real route whose chain holds the guards its requirements name. A route guarded only inside its handler (`assertPermission`) is listed by hand, with a reason.
- The test also refuses: a tool on a route mounted before the CSRF check, behind `clusterOnly()`, or open only to server renders; a tool on a route that spends a resource (`planGate` with `consume`, `meterCandidateResults`, `consumeResource`) or AI credits unless its effect is `metered-read` or `spend`; a tool that writes contact details, passwords, sessions, MFA, profile visibility, résumé search, blocked companies, anonymous mode or consents; a `benign-write` tool whose route sends notifications; and a staff tool on any route guarded by `superAdminOnly` or by a key under `admin_control.*`, `platform.*` or `billing.plans.*`, or with a `settings` segment anywhere (`*.settings` or `*.settings.*`, so leaf keys such as `company_integrity.settings` are caught too; the areas Stage 7 keeps out of the copilot's reach).
- **Job access scan:** the same scan fails on any employer route that takes a `jobId` or `applicationId` (in its path, query or body schema) without `requireJobAccess` (Phase 0.2), whether or not a tool uses it.

**Effects:** `read`; `metered-read` (spends `SEARCH_RESULT` or credits, or leaves a mark others see, such as a profile view); `navigate`; `screen`; `benign-write`; `write`; `spend`; `destructive`.

**Assistant guard** (`middleware/assistant-guard.ts`, run inside `protect` and `optionalAuth`):

- the request must match the tool's declared operation, and the company's AI controls must allow the feature (Phase 0.2; 403 `AI_OFF_FOR_COMPANY`);
- anything beyond a read needs a confirmed `AiConfirmation` whose payload hash matches: SHA-256 over RFC 8785 canonical JSON of the tool id, method, concrete path with ids, sorted query, body, subject, session or grant, company, conversation and preconditions (each target record's version and the cost shown). It is used once: the confirm route moves it from PENDING to CONFIRMED, and the guard moves it from CONFIRMED to EXECUTED, each a conditional update that must change exactly one row;
- **two exceptions, both narrow.** A `benign-write` tool (saving a job, creating an alert) runs without a card only with a valid `rtm` claim: the executor adds it, and records it on `AiToolCall`, only when the local router (not the model) matched the person's own message in this turn and no record text or page digest entered the context, so injected text can never trigger it. Never for staff subjects. A connected agent's write passes without a card only for a scope the person listed in `ConnectedAgent.autoApproveScopes` at consent, which may hold only `alerts:manage` and `jobs:write` (job drafts, never publishing);
- a `metered-read` runs without a card only with a valid `rtm` for this turn, with no record text or page digest in the context, never from a voice command, and inside the conversation's allowances (`meteredAllowance`, by default 20 new CV-database results, and the credit allowance below); otherwise it needs a card;
- an undo carries `und` instead of `cfm`: it passes only when that row is EXECUTED (or is a benign write `rtm` admitted), belongs to the same subject and company, is within its `undoUntil`, and the request equals the stored inverse (method, path and a body built from the recorded "before" values);
- **AI credits:** Quick and Draft work runs at once inside the conversation's `creditAllowance` (default 10), with its cost in the status line (a tool call only under the `metered-read` rule above); Reasoning, Bulk, Chain and anything past the allowance need a card showing the most it can use. One person's message with its `screen_result` and `continue` follow-ups is one interaction: one reservation at the highest class shown, counted once toward the turn limits (03-monetization §6);
- **staff tools:** write tools need `ai.copilot.actions`; destructive ones need a reason and a re-authentication within the last 5 minutes (`verifyReauth`). A tool past a second-approval threshold also needs an APPROVED request decided by another staff member who holds the needed permission; the requester runs it within 30 minutes of the approval, in a live session of their own, and the guard re-checks the requester's current permission and the `assertUnmodified` preconditions at that moment. Thresholds count cumulatively per target per 24 hours and per chain, so splitting an action never avoids approval (stage-7 Phase 7.5);
- per-turn and per-day budgets apply, including **one daily cap on AI-made applications** (AI-D40): 10 per person per IST day across the Guide, every connected-agent grant and the apply queue together, counted in the queue Redis at `ai:apply:<userId>:<IST date>` and refused with 403 `AI_DAILY_LIMIT`. Applications made with the normal apply button never count;
- refusals are `AI_TOOL_REFUSED` audit entries and `AiToolCall` rows.

**Parts for confirmation cards already exist**, and Stage 5 builds on them: audit capture and diff (`audit/capture.ts`, `audit/diff.ts`) for the before and after; `assertUnmodified` (`utils/optimistic-lock.ts`, 409 `STALE_WRITE`) for the record as previewed; the `Idempotency-Key` middleware on money routes; the existing preview endpoints.

**Rate limits:** each act-as call counts once in the person's own limits (keyed by `sub`) and once in its own `assistToolLimiter` (60 act-as tool calls a minute per person). The Guide's turns and other `/assist` requests have `assistLimiter` instead (Stage 5), so a turn with many tool calls never hits the turn limit ([02-security-privacy.md](02-security-privacy.md) §13).

**Tests:**

- the act-as header on port 5000 is refused; a token from one session is refused after sign-out; a replayed `jti` is refused; a token for `GET /x/1` is refused on `GET /x/2`;
- an act-as write passes CSRF without a CSRF token;
- a write without confirmation is refused; a confirmation for payload A is refused for payload B; a PENDING card (not yet confirmed) is refused at the call; a read tool can't reach a write route;
- 2,000 Guide calls from 50 test accounts in a minute trip neither the DDoS guard nor any account's own limit, while one person's 101 calls in a second do;
- every audit entry made through the Guide carries the person's IP, user agent, location, `source = 'assist:guide'` and `details.assist`, including on `failuresOnly` routes whose service writes the entry (`SUSPEND_USER`, `VENDOR_EMPLOYER_CONNECT`);
- a benign write without `rtm`, or with an `rtm` from a turn whose context held record text, is refused; a metered read without `rtm`, after record text or a page digest entered the context, or from a voice command gets a card, even inside the allowance; a staff subject never gets `rtm`; an agent's write outside `autoApproveScopes` needs a card;
- an undo with `und` for another subject's card, after `undoUntil`, or with any body other than the stored inverse is refused;
- a staff write without `ai.copilot.actions`, an approved action run by someone other than the requester, after 30 minutes or with a stale record, and an action split into parts under the threshold are all refused;
- an eleventh AI-made application in an IST day is refused whichever path it takes (Guide, two agent grants, the queue), and a normal apply still works;
- Quick work inside the credit allowance runs without a card, an escalation to the reasoning lane shows one, and three `continue` follow-ups charge once;
- an employer write through the Guide adds one `AI_ASSISTED_ACTION` row with no conversation text;
- the registry scan fails on a staff tool on a `billing.plans.*` route or on `PUT /super-admin/company-integrity/settings`, and on an employer route with a `jobId` but no `requireJobAccess`.

**Switch:** none of its own; the listener carries traffic only once a later switch (`guide.*`, `connectedAgents`) sends some.

**Gate:** every test above green; a penetration check on staging finds the listener unreachable from outside the pod.

**Rollback:** remove the second listener and the act-as branch; nothing customer-facing depends on them until Stage 2 Phase 2.5 and Stage 5.

**Size:** medium.

### Phase 0.9: The cache Redis, and where state lives

- **Room first:** a new resident service needs at least 1.5 GiB of memory left unreserved with both apps at their maximum copies plus a deploy pod ([01-architecture.md](01-architecture.md) §9). Today that room is 1.0 GiB, so the scaling plan's right-sizing comes before this phase.
- A second Redis (`infra/k8s/apps/redis-cache/`), no persistence, `maxmemory 192mb`, `allkeys-lru`, 50m/256Mi → 250m/320Mi.
- Each client gets its own Redis ACL user with key patterns, and network policies to match: the backend `~*` and the website `~next:*` only (Next's data cache may move here later), so the website never reads Guide state, manifests or behaviour features. The voice gateway doesn't use the cache Redis: its tickets, speak ids and counters are in the queue Redis.
- `config/redis-cache.ts` with `CACHE_REDIS_URL` (optional: without it, caches are in-process and small).
- **What lives where:**
  - the cache Redis holds only what can be rebuilt: question vectors, understanding results, public help answers, Guide session state, manifests, behaviour features. If it fails, nothing is cached and everything still answers;
  - **question vectors** are kept as fp16, for 7 days, within a 64 MB share of the cache Redis (LRU), and are never logged. Only text from public surfaces (job and company searches, agent questions) uses shared keys; private surfaces (CV search, applicants, vendor lists, staff searches) key by `companyId` or `userId`, so one company's searches never warm or reveal another's (stage-1 Phase 1.2);
  - the queue Redis (`noeviction`, AOF on) keeps BullMQ and the money and security state, with expiries: spend counters, per-person caps, per-seat limits, the free-credit and AI-made-application counters, act-as `jti`s, voice tickets, confirmation used-flags and AI pauses. If it fails, spending work stops (fails closed) and free no-model features continue;
  - no AI route uses the `cache()` middleware, which writes to the queue Redis.
- **Tests:** the website's ACL user can read only `next:*` (a read of `guide:*` or `ai:*` is refused); the backend's user reads every key; a full cache Redis evicts cache keys and never touches a queue key (they are in different servers, and the queue Redis refuses writes rather than evicting); with the cache Redis stopped, every search, help answer and Guide turn still answers, only slower; a private-surface question never lands under a shared key.
- **Switch:** none; `CACHE_REDIS_URL` unset means in-process caches.
- **Gate:** the room check above passes; a staging day with the cache Redis restarted twice shows no failed request.
- **Rollback:** unset `CACHE_REDIS_URL`; caches fall back to in-process.
- **Size:** small.

## 3. Integrity rules this stage establishes

1. Every later search, tool and answer gets its subject from `resolveSubject` and its rules from the compiler; a stage that adds a kind adds its rule file and parity tests.
2. No AI path can do what the person's own API call couldn't (act-as plus the guard), and none sends the BFF secret, `x-bff-caller: server` or a forwarded address.
3. Nothing is sold before the owner confirms the numbers; everything is metered before it's charged; free work never pauses paid work.
4. Money and security state live in the queue Redis and fail closed; caches live in the cache Redis and fail open.
5. Nothing AI-related logs content, Sentry included; everything AI-related has a trace id.
6. Every switch defaults to off, lives in SystemConfig, and every flip is audited.
7. Shared lists come only from typed job and company searches made by 5 or more people in 30 days; protected fields never enter an AI path, a prompt or a vector.
8. Every new route states its body limit and its audit (or exemption); every new recurring job is listed with its scheduler name (section 5).
9. Every employer route that takes a job or an application runs `requireJobAccess`, writes included, and the code scan enforces it.
10. Plan checks, the company's AI controls and the switches fail closed: when they can't be read, the paid or AI feature is refused and the free feature carries on.
11. A deletion request ends discovery at once, for screens and for AI alike.
12. Free credits can't be farmed: a verified mobile number, one claim per number, one network budget per day, and at most a quarter of the paid pool.

## 4. Problems to expect

| Problem                                                                            | Handling                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Moving the rules breaks a subtle case (Phase 0.1)                                  | Parity generator first, moves second; each kind's move is its own commit                                                                                                                                |
| A moved rule shows that today's code lets a caller widen it                        | It goes on `DEVIATIONS.md` and is fixed first, with a regression test                                                                                                                                   |
| `jobs.publish` surprises a company whose Recruiters published before               | It's on wherever `jobs.manage` is; only an owner's untick removes it                                                                                                                                    |
| A new key undoes an owner's earlier revoke                                         | Nothing implies `jobs.manage`; the gate fails on any change but the new keys' defaults                                                                                                                  |
| Per-job access hides applicants someone relied on                                  | Default is "all jobs"; changing it shows a preview of what the seat will stop seeing                                                                                                                    |
| The bake-off shows no model meets a target in India                                | Report it; options: relax the target for that lane, re-price a class or move it to a cheaper lane, or stay in "no model" mode for that use. Personal data never goes to a `global.` profile             |
| A farm of free accounts drives up model spend                                      | The free pool has its own cap, and at it only free work falls back to no model; paid work continues                                                                                                     |
| Spend counters drift from the provider's bill                                      | Hourly reconciliation into `AiSpendDaily`; a daily comparison with the provider's usage report where an API exists; alert above 5%                                                                      |
| The queue Redis is down                                                            | Spending work stops and says so; free no-model features keep working; `AiSpendCounterDown`                                                                                                              |
| A deploy or a crash strands reserved credits                                       | Pods return their turns' reservations on shutdown; the sweep settles any row RESERVED for 15 minutes at 0                                                                                               |
| Act-as tokens become a privilege-escalation path                                   | A listener only the pod can reach, a derived key, 60 seconds, single use, bound to method and path, a live session or grant, the guard inside `protect`; destructive staff tools need re-authentication |
| Notices in 22 languages aren't ready by 13 May 2027                                | Six first; the rest machine-drafted and checked by native reviewers, started in this stage                                                                                                              |
| Hiding deletion-requested accounts hides an applicant an employer was working with | Only discovery stops: applications the person made stay visible to that company until the purge (AI-D38); "Keep my account" brings discovery back                                                       |
| A paid label word the owner dislikes after launch                                  | The word is one string in the catalogue; the rule (every boosted result labelled) is the test, not the word                                                                                             |
| `requireJobAccess` breaks a route that took a job id in an odd place               | It declares where the id is (`param`, `query`, `body`, with a `key`); the code scan lists every route; `ALL` seats pass without a query, and `team.jobAccess` off passes everyone                       |
| An owner switches an AI feature off and a seat is mid-turn                         | The policy is read per request, so the next tool call or charge is refused with 403 `AI_OFF_FOR_COMPANY`; nothing is charged for the refused step                                                       |
| Free-credit farms (EMP_FREE comes with every new employer account)                 | EMP_FREE's credits count as free credits: a verified mobile number, one claim per number, the same-network limit, and a quarter of the paid pool at most; paid work never pauses for them               |
| Many real people behind one carrier address range (CGNAT)                          | The network limit counts only accounts created that day on that range, and only their free credits; the console shows refusals per range, and the limit is a setting                                    |
| An upgrade lands in the middle of a reserved turn                                  | The upgrade takes the credit lock and waits up to 10 seconds; a turn still running settles later into the successor entitlement                                                                         |

## 5. Files

**New**

- `backend/src/intelligence/{policy,filters,credits,llm,prompts,eval,trace,tools}/…` (structure in [01-architecture.md](01-architecture.md) §11), with `policy/rules/DEVIATIONS.md`, and `intelligence/behavior/producer.ts` (the `ha.ai` producer)
- `backend/src/config/redis-cache.ts`, `backend/src/services/ai-settings.service.ts` (switches), `backend/src/middleware/assistant-guard.ts`
- `frontend/src/lib/filters/…`, `frontend/src/app/super-admin/ai/…` (the Phase 0.6 and 0.6b tabs), `frontend/src/components/super-admin/ai/…`, `frontend/src/components/settings/AiPrivacyTab.tsx`, the team permission screens (job access, departments, approvals, AI controls)
- `frontend/src/data/faqs/claims.ts` (the claims table) and its tests in both apps
- `frontend/src/app/legal/ai-vendors/page.tsx`
- `infra/k8s/apps/redis-cache/…`, network policies and ACL users
- `docs/ai-platform/reports/bake-off.md` (written by Phase 0.4)

**Changed**

- Phase 0.0: `frontend/sentry.server.config.ts`, `frontend/sentry.edge.config.ts`, `backend/src/instrument.ts`; `services/search.service.ts` (the popular list, did-you-mean), `services/search-history.service.ts` (`source`), `controllers/search.controller.ts` (`seesCandidates`); `controllers/job.controller.ts` and `services/job.service.ts` (`postingVisibility`); `frontend/src/data/faqs/*` (six answers in six languages); `services/candidate-visibility.ts` (`LIVE_CANDIDATE`, `keptAway`), `services/search-scope.ts` (`INDEXED_CANDIDATE`), a migration re-creating `User_search_sync_update`, a migration that keeps `Invoice`, `Order`, `Payment` and `GstInvoiceRequest` when an account is deleted (`userId` nullable, `onDelete: SetNull`), `services/auth.service.ts` and the sign-in banner ("Keep my account"), the Needs Attention list (Deletion requests); `PublicJobCard.tsx`, `CandidateJobCard.tsx`, `PublicJobDetailView.tsx`, the CV search page, recommended and similar candidates, and today's agent answers (paid labels and the ordering note); `services/candidate.service.ts` (`hasAdvancedFilters`)
- `backend/prisma/schema.prisma` and migrations (team additions and `CompanyAiPolicy`; the enum values alone; credits and free-credit claims; AI records and conversations; consent columns)
- `backend/src/config/team-permissions.ts` and `frontend/src/constants/team-permissions.ts`
- `middleware/team-permission.ts` (`requireJobAccess`), `routes/recommendation.routes.ts`, `routes/employer.routes.ts` and every other route file whose employer routes take a job or an application; `routes/team.routes.ts` (`/ai-policy`), `services/team.service.ts` (the policy, the Activity filter, and `getTeamUsage` reading `AiCreditUsage` for AI credits)
- `routes/job.routes.ts`, `services/job.service.ts`, `services/job-review.service.ts`, `services/nav-counters.service.ts` (`jobsToApprove`) and `frontend/src/types/nav-counters.ts`
- `services/cv-unlock.service.ts` (`getContactVisibilitySet`), `services/webhooks/payloads.ts` and `services/webhooks/access.ts`
- `config/permissions.ts` (the `ai` root), `services/permission.service.ts` (Reports & Analytics, Read Only Auditor)
- `services/entitlement.service.ts` (`returnConsumedPart` into a successor, the `fromPlans` filter on `consumeResource`, the `stacks` rule, the credit lock in the supersede and the refund clawback), `services/upgrade.service.ts` (the credit lock before applying), `routes/entitlement.routes.ts` (the AI credit adjustment), `middleware/plan-gate.ts` (`UNLIMITED_FEATURE`), `services/plan-expiry-notices.ts`, `services/quote.service.ts` (the offers' AI credits, fair-use cap and AI-control defaults), and the staff billing page for an account, `frontend/src/app/super-admin/billing/users/[id]/page.tsx` (the AI credits panel and its Adjust dialog)
- `scripts/seed-plans.ts` (packs and hidden keys, for fresh databases; never run against production), the plan editor and its category list, the Enterprise offer editor, `PricingSections.tsx`, `plan-theme.ts`, `plan-visuals.tsx`, `PLAN_AUDIENCES` (`frontend/src/lib/agent/search/results.ts`), and every surface that lists plan features (leaving out `feature.ai_*` while the switch is off)
- `server.ts` (the second listener), `middleware/auth.ts` (`protect`, `optionalAuth`), `middleware/ddos-protection.ts`, `middleware/rate-limit.ts` (`accountOrIp`, `assistToolLimiter`), `config/csrf.ts`, `audit/context.ts` (`currentAuditFacts`), `services/audit-seal.ts` (`sealAuditEntry`), `middleware/audit.ts`, `middleware/admin-activity.ts`, `audit/reads.ts`, `audit/code-scan.ts` (the registry and job-access scans), `src/types/express/index.d.ts`
- `audit/registry-actions.ts`, `audit/query.ts` (`SENSITIVE_ACTIONS`), the billing audit page's `ACTION_OPTIONS`, `audit/route-exemptions.ts`
- `scripts/reencrypt-fields.ts` (every new encrypted column)
- `services/consent.service.ts`, `schemas/auth.schema.ts` (`giveConsentSchema`), `controllers/auth.controller.ts`, `schemas/candidate.schema.ts` (the 18+ rule on the date of birth), the sign-up forms, the social sign-in role picker, company-claim completion and a staff-created employer's first sign-in (the 18+ confirmation), `frontend/src/lib/account-links.ts`, the candidate, employer and staff settings pages, and the privacy and cookie policy pages (drafts); the rules notice's job, template and notification category; `config/support-categories.ts` and `schemas/ticket.schema.ts` (`traceId` in the submission context)
- the two robots lists and `/legal` (the new `/legal/ai-vendors` page)
- `services/whatsapp-assist.service.ts` and `utils/wa-language.ts`: changed only by re-exporting from the shared module the word lists and scorer move to; `detectLanguage`'s behaviour doesn't change
- `services/kafka-replay.service.ts` (`NOT_KEPT`) and `kafka/topics.ts` (`ha.ai`)
- `config/body-limits.ts`: `/api/v1/super-admin/ai` at 64 KB for signed-in requests only; then `npm run audit:body-limits`. Later stages add theirs the same way: the Guide's turn route gets its own parser (about 32 KB, as the agent-events route has one; Stage 5), `/api/v1/search` 16 KB (Stage 1), `/api/v1/internal/passages` 2 MB for cluster callers only (Stage 2), `/api/v1/behavior` and `/api/v1/me/searches` 64 KB (Stage 4)
- `infra/k8s/monitoring/alerting-rules/app-alerts.yaml`
- the services whose rules move into `policy/rules` (imports only)

**Recurring jobs** (`scheduleRecurring`; the scheduler's start-up count, `Scheduler: N recurring job(s) registered`, goes up by 3): `ai-credit-sweep` (every 5 minutes; Phase 0.3), `ai-spend-reconcile` (hourly; Phase 0.4), `ai-retention-sweep` (nightly; Phase 0.5). AI-D38's automatic purge, if the owner chooses it, adds a fourth (`account-deletion-purge`, nightly).

## 6. Done means

- Today's eight problems are fixed, each with its test; the help answers' claims test runs in CI and the live-price check runs at every help-source build.
- Parity, leak and paywall suites are green in CI; the 10,000-case run is kept as a nightly job; `DEVIATIONS.md` lists every fix; every plan check fails closed.
- Team additions are live, every seat's abilities are unchanged, approval has been used end to end in staging, every employer route with a job or an application runs `requireJobAccess`, and the AI controls are built and hidden.
- Credits, packs and AI feature keys exist and are invisible; reserve and settle are proven idempotent, also across plan changes; free credits can't be farmed past their quarter.
- The bake-off report is written, the owner has chosen models, and the spend pools hold under forced caps.
- The console shows providers, budgets, switches and vendors, and from R2 traces, prompts, evaluations and safety; the alerts load in Prometheus; `/legal/ai-vendors` is live.
- The consent route is fixed; every way an account is made asks for the 18+ confirmation; the English consent screens and notice texts await the owner's approval, and the other 22 languages are under way.
- Acting as the person works only through the pod's own listener, with every Phase 0.8 test green, and audit entries made through it carry the person's facts on every route.

## 7. Sources

Checked 16 Dec 2026; re-check before the phase that relies on them.

- Digital Personal Data Protection Act 2023 (s.5, s.6, s.9): [MeitY](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf)
- Digital Personal Data Protection Rules 2025 (Rules 3, 6, 8 and 10; phased start, most duties from 13 May 2027): [MeitY](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf)
- Code on Wages 2019, s.3: [India Code](https://www.indiacode.nic.in/bitstream/123456789/15793/1/aA2019-29.pdf)
- Sponsored listings to be clearly identified from 1 Jan 2027: [Consumer Protection (E-Commerce) (Amendment) Rules 2026, G.S.R. 789(E)](https://taxguru.in/corporate-law/consumer-protection-commerce-amendment-rules-2026.html); [PIB on the CCPA dark-pattern guidelines](https://www.pib.gov.in/PressReleaseIframePage.aspx?PRID=1983994&reg=48&lang=2)
- Company-level AI controls in hiring tools: [Greenhouse AI features](https://support.greenhouse.io/hc/en-us/articles/33043749845403-Greenhouse-AI-features), [Greenhouse AI recruiting](https://www.greenhouse.com/uk/ai-recruiting), [Workable: enabling and disabling AI features](https://help.workable.com/hc/en-us/articles/23685011706775-Enabling-and-disabling-AI-features)
- Amazon Bedrock: [inference profiles by Region](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html), [geographic cross-Region inference](https://docs.aws.amazon.com/bedrock/latest/userguide/geographic-cross-region-inference.html), [prompt caching](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html), [data retention](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), [Claude Haiku 5.5 model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.html), [Claude Sonnet 5 model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-sonnet-5.html)
- Vertex AI: [data residency](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency), [Single Zone Provisioned Throughput](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/provisioned-throughput/szpt)
- Claude: [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs), [tool search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/tool-search-tool), [pricing](https://platform.claude.com/docs/en/about-claude/pricing)
- Sarvam: [pricing](https://docs.sarvam.ai/api-reference-docs/getting-started/pricing)
- First-token times by provider: [Artificial Analysis](https://artificialanalysis.ai/models/claude-4-5-haiku/providers)
- Tokens per Indian script: [arXiv 2411.12240](https://arxiv.org/html/2411.12240v1), [arXiv 2511.03237](https://arxiv.org/html/2511.03237v1)
- Sentry's Next.js SDK, data collected: [Sentry](https://docs.sentry.io/platforms/javascript/guides/nextjs/data-management/data-collected/)
- Firebase Remote Config parameter rules: [Firebase](https://firebase.google.com/docs/remote-config/quotas-limits)
- New enum values can't be used in the transaction that added them: [PostgreSQL ALTER TYPE](https://www.postgresql.org/docs/current/sql-altertype.html)
- JSON canonicalisation: [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785)
