# Job discovery: five additions of our own

9 Dec 2026 · **Planned, not built.** Build only when the owner says go. · Questions to settle first: section 9

## 1. The plan in short

Five additions that help people find the right jobs, all built on what Hire Adda already has (OpenSearch, Postgres and the match engine), with no outside service:

1. **A job-title map.** It knows which titles are the same kind of job ("Accounts Executive" and "Accountant"). Recommendations, match alerts and the weekly digest use it to find jobs that today's word-based search misses.
2. **Help when a search finds nothing.** After the retries we already do, the page shows jobs of the same kind, the same search a little wider around the place, and related searches, instead of an empty page.
3. **Related roles on job pages.** "Same kind of job, other titles", beside today's related jobs.
4. **Commute time.** "About 25 minutes by car" on job cards and a commute filter, from a routing server we run ourselves.
5. **Learning from activity.** "People who looked at this also looked at…", and tuning the match score from what employers shortlist and hire.

Each one is an addition. Nothing that works today is replaced, and the match score keeps deciding the order.

## 2. Decisions

**D1. Build these ourselves.**

- **Locked (owner, 9 Dec 2026):** all five are built in-house, without Google Cloud Talent Solution.
- **Not chosen:** reading results back from Cloud Talent (its search, alerts, commute search and events). The research behind that option is in appendix A, in case it's ever reopened.

**D2. Google Cloud Talent stays as it is.**

- **Locked (owner, 9 Dec 2026):** the feed that sends our employers' jobs to Cloud Talent keeps running unchanged, and nothing reads from it. Its known faults (appendix A) are left alone on purpose. They affect no one while nothing reads from it.

**D3. None of this is AI.**

- **Locked (existing rule, 22 Nov and 9 Dec 2026):** these features make no model calls, so they never say "AI". The words are "similar jobs", "same kind of job", "smart matching" and "about" for any estimate. Icons follow the site's icon rules: `Compass` for recommendations, `Layers` for similar jobs, and never a sparkle.

## 3. What exists today

The pieces each part builds on, checked in the code on 9 Dec 2026.

- **Match engine** (`backend/src/matching/`):
  - `vocabulary.ts`: titles folded to role words; 20 role families; 20 functional areas; skill aliases; related-skill groups.
  - `engine.ts`: `gatherJobDocs` finds the jobs to score with one OpenSearch query (`jobRecallShould`: role words, skills, cities, work mode, functional area), with a database fallback (`gatherJobRows`).
  - `score.ts`: the score, 9 weighted parts. `signals.ts`: applied and dismissed jobs left out; saves, follows, dismissal reasons and freshness move the order, never the score.
  - `benchmark.ts`: measures the engine on real data, read-only.
  - Used by: the Recommendations page and dashboard, match alerts (`matchingJobsForAlerts`), the weekly digest, "one step away", job search match badges.
- **Search** (`backend/src/services/search.service.ts`):
  - A search that finds nothing is retried: first with the spelling corrected, then with any of the words (`retryEmptySearch`). The page says which (`SearchCorrectionNotice`).
  - Related searches from the titles of what was found (`RelatedSearches` chips).
  - Related jobs on a job page: `relatedJobIds`, a more-like-this on title and skills. Outside jobs appear only where their source allows "related"; our employers' jobs come first.
  - 141 synonym rules, place spellings, and place search (`services/places/`).
- **Job titles:** the suggestion catalogue, which admins control, held 7,127 approved job titles on 13 Nov 2026.
- **Where jobs are:**
  - A job has a `location` (usually a city) and `latitude`/`longitude`, geocoded from that location. So they mostly point at the city centre.
  - Walk-in jobs have a `walkInVenue`.
  - Companies have a street address (`addressLine1`, `addressLine2`, `pincode`) and coordinates.
  - Geocoding uses OpenStreetMap's Nominatim by default, with Google as an option (`GEOCODING_PROVIDER`).
  - "Near me" puts each job at its own coordinates or at the centre of a hub city (about 180 cities). It records `geoPrecision` and shows "~8 km".
  - Our place data (districts, towns, villages, pincodes, post-office areas) has **no coordinates**. The India Post file it's built from has them, but the build drops them (`scripts/build-place-data.ts`).
- **Activity we record:**
  - `TrackingEvent`: `job_view`, `job_apply_click` and `application_submitted`. Visitor and session ids are kept only with analytics consent; under Do Not Track, GPC or a refusal, events carry no id. Kept 180 days unless changed.
  - Also: `SavedJob`, `DismissedRecommendation`, `SearchHistory`, `JobApplication`.
- **Scale on 7 Dec 2026** (re-check before building):
  - About 48,000 jobs (40,340 in the search index).
  - 37 users, 13 candidate profiles, no applications.
  - The server (8 cores, 32 GB): CPU 25% on average, about 13 GB memory and 270 GB disk free.

## 4. Part 1: the job-title map

**Goal.** Know which titles are the same kind of job, much more finely than today's 20 role families, so the engine finds jobs whose titles share no words with the person's roles.

**How.**

- **Kinds of job.** A list of kinds, each with its titles and its closest neighbouring kinds. Built every night from three sources:
  1. **Our titles:** the approved job titles in the suggestion catalogue, and the titles of open jobs.
  2. **Shared skills:** titles whose jobs ask for the same skills are the same kind of job. For each folded title, count the skills its jobs ask for, weighted so common skills count less. Titles whose skill lists are close enough are grouped. This also measures how close two kinds are.
  3. **An open list of occupations (optional, D4):** India's National Classification of Occupations (NCO-2015), or the EU's ESCO, which lists alternative titles for each occupation. It names the kinds and links titles that our data alone can't. It's a download, so ask first and check its terms of reuse.
- **Admins correct it.** A super-admin page shows each kind with its titles. An admin can move a title, merge two kinds or split one, and their changes win over the nightly build. Changes are audit-logged and need a permission, as every admin write does.
- **Where it's used:**
  - `gatherJobDocs`: one more way of finding jobs, for jobs whose titles map to the person's kinds of job or their close neighbours. The engine scores them as it scores everything else.
  - The database fallback gets the same.
  - Whether a close kind should also earn part of the score's "role" part is a separate question (D5). Part 1 changes only which jobs are found.
- **Storage.** New tables (kind, title-to-kind, kind-to-kind closeness, admin corrections), added by a migration that CD applies. The nightly build is a scheduler job. Results are cached, and the ranked-list cache key gets a new version.
- **Switch:** a feature flag (`enableJobKinds`), off until checked.

**How we'll know it works.** Run `benchmark.ts` on real profiles before and after, read-only. Count how many well-scoring jobs the old search missed, and spot-check that they really fit.

**Size:** medium. Parts 2a and 3 come almost free once this exists.

## 5. Part 2: help when a search finds nothing

**Goal.** No empty results page when something close exists.

**How.** After the two retries we already do, in this order:

- **2a. Same kind of job** (needs Part 1): jobs of the same kind as the words searched, in the same place.
- **2b. A little wider** (can be built first): the same search 25, then 50, then 100 km around the place, using the coordinates we already have, stopping at the first that finds jobs.
- **2c. Related searches:** the chips we already compute.

**The page says plainly what it's showing**, for example "No jobs for 'tally accountant' in Baramati. Jobs within 50 km:". It never mixes these into the results as if they matched. Count empty searches and clicks on each kind of help, so we can see what helps.

**Where:** `search.service.ts` (`retryEmptySearch` and the job search answer), the search pages (`SearchCorrectionNotice` or a new notice next to it). Whether the agent search and the MCP server get the same help is a choice (D8).

**Size:** small (2b and 2c), then small again for 2a after Part 1.

## 6. Part 3: related roles on job pages

**Goal.** On a job's page, show jobs of the same kind under other titles, beside today's related jobs.

**How.** Jobs of the same kind (Part 1) in the same place, without the ones the more-like-this list already shows. Outside jobs appear only where their source allows "related", and our employers' jobs come first, as today. The block has its own heading ("Same kind of job, other titles").

**Where:** next to `relatedJobIds` in `search.service.ts`, and the job page's related jobs.

**Size:** small once Part 1 exists.

## 7. Part 4: commute time

**Goal.** "About 25 minutes by car" on job cards, and a filter for jobs within a chosen travel time from where the person is.

There are two halves. The first is the real blocker.

**4A. Knowing where each job is within its city.** Today most jobs point at their city's centre, so every job in Pune is the same distance from everyone. Ways to place jobs closer, best first:

- **The walk-in venue**, geocoded.
- **The company's street address**, when the job is in the company's city.
- **An area or pincode named in the job's location or text** ("Hinjewadi, Pune", "411057"). This needs post-office coordinates in our place data. The India Post file has them, and the build drops them. Re-adding them means fetching the file again with the data.gov.in key, which the owner runs (the key is never stored).
- **Later, maybe:** an "office area" field on the job form (D10). A new form field has to be added in several places: the form, the API, the OpenAPI description, webhooks, and the suggestion catalogue's fields.

Each job records how precise its position is (street, area or city). Times are shown only for street or area positions.

**4B. A cheap first step: distance.** Once jobs have area positions, show "about 6 km away" from the person's point. The near-me code already shows distances, so this is mostly data.

**4C. Travel times from our own routing server.**

- **Valhalla** (free, open source) with OpenStreetMap's map of India, running as a service on our cluster.
- **Modes:** car, motorbike and scooter, walking and cycling everywhere. Public transport only where a city publishes its timetables (GTFS). Delhi's Open Transit Data publishes some; other cities need checking.
- **How a search uses it:** one "reachable area" for the person's start point and time limit (Valhalla's isochrone), used as a map filter on the job search. Then travel times only for the jobs on the page (its matrix call).
- **The map download** is about 1.5 GB from Geofabrik (check the size first). It needs the owner's OK.
- **Preparing the map takes heavy CPU for a while.** Hostinger caps the server's CPU on its own after sustained high use, so prepare it somewhere else (a GitHub Actions runner or a local machine) and copy the result over. Refresh it monthly the same way.
- **Running it:** a few GB of disk and some memory, which we have, with resource limits, a network policy and monitoring like every other service. Check the real sizes before deciding.
- **Times are estimates:** OpenStreetMap has no live traffic. Say "about", and give OpenStreetMap the credit its licence requires ("© OpenStreetMap contributors") wherever times appear.

**Privacy.** The start point comes from "near me" or a place the person picks. It's never stored, never put in a web address and never logged, as the near-me rules already require.

**Size:** large (4A and 4C); 4B is small once 4A has data.

## 8. Part 5: learning from activity

**Goal.** Use what people do on Hire Adda to suggest better, without sending anything to anyone else.

**How.**

- **"People who looked at this also looked at…"** Every night, count which jobs are viewed, saved and applied to by the same people. Use it for related jobs and as one more way for the engine to find jobs.
  - Only from activity we're allowed to link: signed-in people, and visitors with analytics consent. Events under Do Not Track, GPC or a refusal carry no id, so they're never linked. That's how they're recorded today.
  - It switches itself on only past a minimum amount of activity (D9), so a handful of views never decides anything.
- **Tuning the score from outcomes.** When employers shortlist, interview and hire, compare those outcomes with the score's 9 weights offline (`benchmark.ts`). A proposed change to the weights goes to the owner before it's applied.
- **Data stays on our servers.** The Do Not Track policy needs no change, since nothing goes to another company. Keep to the 180-day retention.

**Data reality.** On 7 Dec 2026 there were 37 users, 13 candidate profiles and no applications. The plumbing can be built at any time; it becomes useful once there's activity. The switch-on threshold makes that automatic.

**Size:** medium.

## 9. Questions to settle before building

- **D4. An open list of occupations for Part 1:** NCO-2015, ESCO, both, or only our own data? Each is a download; check its terms first.
- **D5. Should a close kind of job earn part of the score's role part?** Recall-only is the safe start. Scoring changes every match percentage, so it needs its own decision and a benchmark run.
- **D6. The order of the help in Part 2:** same kind of job first, or wider place first?
- **D7. Commute modes to offer first:** car and two-wheeler only, or walking and cycling too? Public transport only in cities with timetables?
- **D8. Should the agent search and the MCP server get Part 2's help?** It's more useful to agents, at the cost of more work per question.
- **D9. Part 5's minimums:** how many shared views, saves or applications before a link counts, and before the whole part switches on.
- **D10. An "office area" field on the job form** for Part 4, and whether employers must fill it.

## 10. Order

1. **2b, 2c:** small, and help at once.
2. **Part 1**, then **2a** and **Part 3**.
3. **4A** (positions), then **4B** (distance).
4. **4C** (routing server), once D7 and the download are approved.
5. **Part 5**: the plumbing whenever convenient; it switches itself on with activity.

Every part ships behind its own feature flag, off until checked, with tests. Migrations are applied by CD. New admin write routes are audit-logged.

## Appendix A. Google Cloud Talent Solution, as researched on 9 Dec 2026

For reference only, if the decision in D1 is ever reopened.

- **The feed today:** our employers' jobs are sent when posted, approved or edited, and removed when closed (`backend/src/services/talent-matching.service.ts`, `config/talent.ts`; flag `enableCloudTalent`). Outside jobs are never sent. `getAIRecommendedJobs` and `getAIRecommendedCandidates` have no callers, so nothing reads from it.
- **Known faults, left alone by D2:**
  - An edit sends the job as new (`createJob`), which Google refuses because it already exists. The error is logged at debug level, so edits never arrive.
  - No `postingExpireTime` is sent, so Google expires each job 30 days after it was added.
  - Searches go out as one fixed user (`recommendation-engine`) with a new random session each time. Google asks for a hashed id per person.
  - The backfill script skips jobs Google already has, so it can't refresh them.
- **The API:** v4 is the version still in service; v3 and v4beta1 were shut down in 2021. Its latest release note is 19 Dec 2024 (a relevance threshold, and a change to address resolution), and nothing announces an end. Quotas (a page dated January 2021): 3,000 searches a minute, 300 indexing calls a minute, 3 million jobs. The pricing page didn't render, so prices are unconfirmed. v4 has no candidate search.
- **What it would have offered:**
  - title understanding across occupations;
  - a search tuned for alert emails (`searchForAlert`);
  - commute search by car, public transport, walking or cycling, up to an hour, and only for jobs with street-level addresses;
  - autocomplete;
  - pay histograms;
  - learning from events we send it (impressions, views, applications).
