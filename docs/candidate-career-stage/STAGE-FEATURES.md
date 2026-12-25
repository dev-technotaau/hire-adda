# Features for each career stage: freshers and experienced candidates

27 Nov 2026 · Approved by the owner (sections 7 and 9) · Building started 27 Nov 2026 on the owner's "start" · Progress: section 10

The owner asked what Hire Adda can add, separately for freshers and for experienced candidates, so each feels the site understands and guides them at their stage. Every item has to be genuinely useful, not marketing, with free and Premium kept apart.

## 1. The rule this list follows

Each feature either works from data we really have, or does something concrete for the candidate. Production was measured first (read-only, 27 Nov 2026):

| Open jobs: 41,705 (nearly all from the external jobs engine) | Share        |
| ------------------------------------------------------------ | ------------ |
| List required skills                                         | 36,500 (88%) |
| Experience range known                                       | 20,051 (48%) |
| …open to freshers (0–1 year, known)                          | 4,109        |
| Tagged fresher or entry level                                | 7,231        |
| Show a salary                                                | 1,016 (2.4%) |
| Internships                                                  | 119          |
| Walk-in drives                                               | 0            |
| State a notice-period preference                             | 0            |
| List degrees (education level only: 1,630, 4%)               | 0            |
| Employer views of candidate profiles                         | 0            |
| Applications                                                 | 2            |

Skills and experience levels can carry stage features today. Walk-ins, notice periods, degrees, batch years and most pay are written in job descriptions rather than in fields. The job-description parse (section 5) reads them out, and the features in section 5 are built on it.

One finding shapes the list: the dashboard's "Skills in Demand" card is built only from the jobs the candidate has applied to. With 2 applications on the platform it is empty for almost everyone. F2 and E3 rebuild it from open jobs at the candidate's stage.

## 2. Freshers

### Free

| #   | Feature                                                                                             | What they see                                                                                                                                                    | Why it helps                                                                                                        | Built on                                                      | Effort |
| --- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------ |
| F1  | **Jobs open to freshers, for real**                                                                 | A "Fresher-friendly" toggle and dashboard list counting only jobs whose known experience starts at 0–1 year, internships included                                | Freshers waste applications on jobs that ask for 2+ years; today the list goes by a level tag that is often a guess | Experience known on 48%; 4,109 open to freshers               | S      |
| F2  | **What entry-level jobs ask for, in your target role** (replaces the empty "Skills in Demand" card) | "In 412 entry-level Data Analyst jobs: SQL 78%, Excel 71%, Python 52%… you list 2 of the top 5"                                                                  | Says exactly what to learn or add, from live jobs, not opinion                                                      | Skills on 88% of jobs; one aggregation per role, cached a day | M      |
| F3  | **Companies hiring freshers near you**                                                              | The companies with the most open fresher roles in their city and role, with a follow button                                                                      | Turns a vague search into a target list                                                                             | Fresher jobs by company and city                              | S      |
| F4  | **Your first resume, guided**                                                                       | In the builder, an example line for each project and internship ("Built a GST invoice tracker in Excel for 40 clients…"), and what a fresher's resume leads with | Most freshers don't know how to describe college work                                                               | The builder and checkup; written once                         | S      |
| F5  | **What freshers are paid, where it's known**                                                        | "Entry-level Data Analyst jobs that show pay offer ₹3–5 LPA (46 jobs)", only when 20 or more show it; nothing otherwise                                          | Sets a realistic expected salary (an essential of their profile)                                                    | Pay shown on jobs, and pay read from their descriptions (H4)  | S      |

### Premium (inside Candidate Premium, ₹199 / 30 days or ₹499 / 3 months: no new plan)

| #   | Feature                                   | What they see                                                                                                         | Why it helps                                                            | Built on                                                           | Effort        |
| --- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------- |
| FP1 | **The skills that open the most jobs**    | "Add SQL: 120 more entry-level jobs in Pune match you well"                                                           | Picks the one skill worth learning next, by jobs unlocked               | One-step jobs and skill gaps (Premium today), scoped to freshers   | M             |
| FP2 | **A project to prove each missing skill** | For each top missing skill, a short project brief and the line to put on the resume once done                         | Freshers can't show experience; a project is the proof employers accept | A curated library (about 60 skills to start), written once, no AI  | M (content)   |
| FP3 | **Your standing among freshers**          | "Top 25% of freshers who applied"                                                                                     | Comparing a fresher with experienced applicants says nothing useful     | Applicant standing bands (Premium today), filtered by stage        | S             |
| FP4 | **Interview prep for a first job**        | Common questions for their role family and the HR round, and a "tell me about yourself" draft made from their profile | The first interview is where freshers lose most offers                  | Curated question banks; a template filled from the profile, not AI | M–L (content) |

FP4 is built as the first part of the interview preparation in the 20 Nov product proposal (C3), so candidates get one preparation area, not two. It is preparation only: Hire Adda's hiring pipeline still has no interview step.

## 3. Experienced candidates

### Free

| #   | Feature                                                             | What they see                                                                                                            | Why it helps                                                               | Built on                                                       | Effort    |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | -------------------------------------------------------------- | --------- |
| E1  | **Jobs at your level, not just your title**                         | On cards: "Asks 8+ years; you have 4" or "Below your level"; an "at my level" filter                                     | Stops wasted applications both ways                                        | Known experience (48%); the match engine's over/under check    | S         |
| E2  | **Keep your search from your employer**                             | When employed: "Hide your profile from Infosys" in one click                                                             | The fear of being seen by a current employer stops many from searching     | Hidden companies (already exists, but buried in preferences)   | S         |
| E3  | **What jobs at your level ask for** (the same card as F2, by years) | "In 230 mid-level Data Analyst jobs, 61% ask Power BI: you list it"                                                      | Shows what the next role expects                                           | The same cached aggregation                                    | (with F2) |
| E4  | **Serving notice? Say so**                                          | A prompt to mark serving notice with a last working day                                                                  | Employers hiring soon filter for it, and it already exists in their search | Employer filters for notice and serving notice (already exist) | S         |
| E5  | **Back after a break**                                              | Jobs whose descriptions welcome a career break or a returnship, and the break shown plainly on the resume (already done) | Returners often hide breaks and lose interviews                            | A text search on descriptions; cheap                           | S         |

### Premium

| #   | Feature                                      | What they see                                                                                              | Why it helps                                    | Built on                                               | Effort |
| --- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------ | ------ |
| EP1 | **Pay against your current CTC**             | On jobs with pay: "+25–40% over your current ₹8 LPA"                                                       | The question every switcher asks first          | Job pay, shown or read from the description (H4)       | S      |
| EP2 | **Next-level roles you're close to**         | One level up (Mid → Senior) where they're one step from a good match: "Senior Analyst roles: add Power BI" | Plans the next move, not just the next job      | One-step jobs, by level                                | M      |
| EP3 | **Your standing among people at your level** | Compared with applicants of similar years                                                                  | A fairer, more useful comparison                | Applicant standing bands, filtered by years            | S      |
| EP4 | **Anonymous profile**                        | Name and current company hidden from employers until the candidate accepts their contact                   | For employed seniors who won't search otherwise | Profile visibility rules and CV unlocks: a real change | L      |

## 4. Included now: built on the job-description parse

The owner included these on 27 Nov 2026, though their data is thin today. Each is built so it works from the parse (section 5) and from employers' own jobs as they grow. Where nothing matches, it says so plainly rather than showing an empty or invented list.

| #   | Feature                                       | Free                                                                                                                                                    | Premium                                                                   | Data                                                                                                                                                                                                                              | Effort |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| H1  | **Walk-in drives near you**                   | Walk-ins near the candidate, nearest first, with date, time and venue; past drives drop off; "No walk-in drives near you right now" when there are none | An instant alert when a walk-in opens near them                           | Employers' own walk-in fields; for imported jobs, the parse marks a walk-in only when the text plainly says so, and takes the date and venue when they're written plainly (otherwise "date and place in the description")         | M      |
| H2  | **Jobs that accept your notice period**       | A filter, and a mark on cards: "Immediate joiners only", "Accepts up to 60 days"                                                                        | Alerts for jobs that accept their notice period                           | Employers' own notice preference; for imported jobs, phrases like "immediate joiners", "notice up to 30 days", "can join within 15 days"; matched with the candidate's notice period and serving-notice last day                  | M      |
| H3  | **Jobs open to your degree, branch or batch** | A filter and a mark on cards: "Open to the 2026 batch", "B.Tech (CSE, IT) only"                                                                         | Alerts for new jobs open to their degree and batch                        | Degrees into the jobs' existing degree field; branches and batch years into two new optional job fields; read from phrases like "B.E./B.Tech", "2025 and 2026 passouts". The employer job form gains the same two optional fields | M–L    |
| H4  | **Wider pay benchmarks**                      | Pay for their role and level, always with its basis ("₹4–6 LPA, from 140 jobs across India")                                                            | By city and company size, and where their current pay or expectation sits | Pay shown on jobs plus pay read from descriptions ("₹3–5 LPA", "CTC up to 6 LPA", "₹25,000 a month", made yearly). The group widens (role, level and city; then role and level; then role family) until 20 jobs back it           | M      |

**Left out by the owner:** who viewed your profile.

## 5. The job-description parse

While a job is imported, its description is read with fixed patterns (no AI) for:

- degrees and branches;
- eligible batch years;
- notice-period terms;
- walk-in drives (date, time and venue when written plainly);
- pay, made yearly.

The results go into the job's fields and the search index.

- **No crawling is added.** It reads text the engine already downloads. The second hosting suspension came from crawling, and crawling is never scaled here.
- **Additive and re-runnable:** a migration adds the new optional job fields, and CD applies it. (Branches go into the field jobs already have for them, "Degree Specializations", so only the batch years and the description's pay are new.)
- **Existing jobs are read once**, in small, throttled batches at a quiet hour, re-runnable, with no fetching. Built as the engine's usual walk (like the title walk): every five minutes from 01:00 to 06:59 India time, 400 jobs at a time, stopping by itself when all are read and starting again only when the reading rules change. Nobody has to run anything after the deploy.
- **Honest by design.** Something that isn't written plainly isn't guessed. Each parsed value keeps where it came from, so staff can check it and the parser can improve.

## 6. Build order: all of it

1. **The parse and its data:**
   - section 5;
   - the new job fields;
   - the backfill of open jobs;
   - the index fields.
2. **Free stage basics:** F1, E1, F2 and E3 (the skills card), F3, E2, E4, E5, F4.
3. **Eligibility and walk-ins:** H1, H2, H3.
4. **Pay:** F5, EP1, H4.
5. **Premium matching:** FP1, EP2, FP3, EP3.
6. **Content:**
   - FP2 project briefs and FP4 interview prep;
   - drafted by me, reviewed by the owner, live after approval;
   - FP4 inside C3's preparation area.
7. **The anonymous profile:** EP4.

Each phase ships on its own: tsc, scoped ESLint, Prettier on edited files, tests. Nothing is committed until the owner says so.

## 7. The owner's decisions (27 Nov 2026)

1. **What to build:** everything, every batch: "build all batches, do not leave behind any."
2. **Premium content** (FP2 project briefs, FP4 interview questions): yes, I draft them for the owner's review.
3. **The anonymous profile (EP4):** now.
4. **The job-description parse** (degrees, branches, batch years, notice periods; walk-ins and pay too): yes.
5. **The items held back for thin data:** include them (section 4): walk-ins near you, jobs that accept your notice period, jobs open to your degree, branch or batch, and wider pay benchmarks. "Who viewed your profile" stays out.

## 8. Cost and limits

- **No new scheduled jobs** for the features. Aggregations run when asked and are cached for a day. The parse's backfill is the engine's usual night walk (section 5): it does nothing once every job is read.
- **No AI at runtime:** only resume parsing is AI. Briefs and question banks are written once.
- **WhatsApp:** any new alert type (H1–H3 alerts) needs a Meta-approved template first. In-app, push and email alerts don't. As built, H1–H3 are ordinary job alerts and use the existing `job_alert` template; the anonymous profile's requests to connect have two new ones (#74, #75 in the root `WHATSAPP_TEMPLATES.md`).
- **No new plan or price.** Premium items join Candidate Premium.

## 9. The owner's further instructions (27 Nov 2026, verbatim where it matters)

The owner, before building started:

> "add all the premium features (not literly every one by one but by group) in the plan card and plan pages and order/checkout pages and comparison tables and candidate login/register page like there our other premium features are told in curated svg illustative cards and all" and then in candidate login/register page add these new free featuers as well (not literly every one by one but by group) like there are already features listed like resume parsing and resume generation and all. update/extend super admin system/pages/system for these features/functionalites as well like updating exiting things where needed for these new features and new page/components etc. and profile pages and edit pages etc.
> And then start the implemention properly end-to-end across full-stack without breaking or removing anything or without leaving anything behind or without gap/problem/loophole. and please implement the "Anonymous profile" system very carefully because its a breakthrough change and can break many thing if not done carefully and properly and look carefully employer's candidate unlocking system for this system as well becuase that needs carefull look (may be it does not need any update for this but still look again it won't break) and anonymous profile system should not applicable to super-admin/admin/assisted-spcialist/cv-specialist I mean staff.

### 9.1 Where the new features are presented (by group, not one by one)

**Premium groups**, shown on every place Candidate Premium's features are presented, in the same style as today's (the curated SVG illustration cards and feature lists):

- the plan card (`components/billing/PlanCard`);
- the plan pages (`/pricing`, `/pricing/[slug]`, the candidate pricing page);
- the order and checkout pages;
- the comparison tables;
- the candidate login and register pages.

The groups:

- **Fresher toolkit:** the skills that open the most jobs (FP1), a project to prove each skill (FP2), standing among freshers (FP3), first-job interview prep (FP4; only freshers see it, §10).
- **Career-move toolkit:** pay against your current CTC (EP1), next-level roles (EP2), standing at your level (EP3).
- **Anonymous profile** (EP4): for experienced candidates, and every place that lists it says so (30 Nov 2026).
- **Stage alerts:** instant alerts for walk-ins near you, jobs that accept your notice period, and jobs open to your degree or batch (H1–H3 Premium).
- **Pay insights:** benchmarks by city and company size, and where your pay sits (H4 Premium).

Candidate Premium gains these as plan features (new feature keys by group, added to the plan in `seed-plans.ts` and, for the plan already in the database, by a migration). Its price stays the same.

**Free groups** on the candidate login and register pages, alongside the features listed there today (resume parsing, resume generation…):

- **Jobs for your stage:** fresher-friendly jobs, jobs at your level, jobs that accept your notice period, jobs open to your degree or batch, walk-ins near you (F1, E1, H1–H3).
- **Know what employers want:** the skills jobs at your stage ask for, companies hiring freshers (F2, E3, F3).
- **Pay you can plan around:** pay for your role and level, with its basis (F5, H4).
- **A first resume, guided** (F4).
- **Search privately and on your terms:** hide from your employer, serving notice, back after a break (E2, E4, E5).

The copy says only what is true: no Sparkles icons, and "AI" only for resume parsing.

### 9.2 Super admin

Existing pages are extended and new ones added where a feature needs them:

- **Career content** (new): the FP2 project briefs and FP4 interview questions. I write them as drafts; the owner reviews, edits and approves them. Only approved content reaches candidates, and every change is audited.
- **Job-description parse** (in the external jobs pages):
  - the values read from each job, with the words they came from;
  - re-reading a job;
  - coverage counts;
  - the throttled backfill's progress.
- **Settings for the features:** for example the 20-job minimum for pay, the cache time, and a switch per feature.
- **Anonymous profile:** staff always see the full identity. Staff views say "Anonymous to employers", the data desk can show and filter it, and changes are audited.
- **The staff profile editor:** the new candidate settings, such as anonymity and the serving-notice last day.

### 9.3 Profile pages and edit pages

- **The candidate's profile and settings:**
  - the anonymous switch (Premium, experienced candidates only), with what employers see;
  - the serving-notice last working day;
  - hiding the current employer;
  - the career-break wording.
- **"Preview as employer"** shows the anonymous view when it's on.
- **The employer job forms** (posting, employer edit, staff edit: all three) gain the optional eligible batches and branches (H3), and their walk-in and notice fields are kept in use.

### 9.4 The anonymous profile: rules to build by

- **It's for experienced candidates (EP4), never freshers.** The career stage is the one the whole site reads (`careerStage()`). Missed when it was built, and fixed on 30 Nov 2026 (§10).
- **It hides identity from employers only.** Hidden are the name, photo, current company and contact details; their CV file can't be downloaded either. **Staff are never affected:** super admin, admin, Assisted Hiring specialists, CV specialists and any staff role always see everything.
- **It never breaks an existing right:**
  - an employer the candidate applied to sees them, because applying is consent;
  - so does an employer who had already unlocked, saved or contacted them before they turned it on.
- **The candidate unlocking system is checked end to end:**
  - credits are spent once;
  - contact details are revealed;
  - CV downloads keep their trace footer and download record;
  - team members and vendors behave correctly;
  - Assisted Hiring delivery stays right (the owner, 28 Nov 2026: Assisted Hiring isn't affected at all, since Hire Adda's staff deliver the candidates);
  - data exports, digests and emails to employers, webhooks and the API are covered.

  For an anonymous candidate, an employer asks to connect instead of unlocking. No credit is spent until the candidate accepts; then the unlock happens as usual. A decline spends nothing.

- **Search:** the name never matches an employer's search for an anonymous candidate. Cards show a stand-in ("Senior Data Analyst · 6 years · Retail · Pune").
- **Turning it off** restores everything; turning it on hides from new employers at once.
- **Every surface is covered:**
  - CV search and its cards;
  - the profile view and compare;
  - lists, saved candidates and the map;
  - similar candidates, matches and close fits;
  - recommendations to employers and digests;
  - exports.

  Assisted Hiring shortlists are not masked (the owner, 28 Nov 2026): staff deliver those profiles in full.

## 10. Progress

- 27 Nov 2026: section 9 recorded; building starts with phase 1 (the parse).
- **Phase 1 built (27 Nov 2026): the parse and its data.**
  - The reader: `backend/src/ingest/pipeline/requirements.ts`. Fixed patterns, no AI, each value with the words it came from; 26 tests, including what must not be read (a degree on sale, "MS Office", "LLM", walk-in customers, a deadline, a pay band, two pay figures that disagree, a notice period that is the job's own exit terms).
  - Where it writes (`persist/job-data.ts`, beside the title reading): degrees into `specificDegrees`, fields of study into `degreeSpecializations`, years into the new `eligibleBatches`, notice periods (every period up to the longest accepted) into `noticePeriodPreference`, walk-ins into the walk-in fields, pay into the new `descriptionPayMin`/`descriptionPayMax` (rupees a year; never shown as the job's salary). Only empty fields, only where the source's field policy shows that kind of fact, never a field a person edited. The content hash is unchanged, so no live job looks changed.
  - Migration `20261127130000_job_description_reading` (additive, re-runnable).
  - The night walk: `pipeline/requirements-walk.ts`, housekeeping `read-requirements`.
  - Search: jobs carry `eligibleBatches` and one yearly pay figure (`payYearlyMin`/`Max`/`Mid`, `payFrom`), from their salary or else their description (`services/job-pay.ts`). The jobs index rebuilds itself at deploy because its layout changed.
  - Super admin (section 9.2): the external jobs home shows "Read from descriptions" (live jobs with each fact, the walk's progress); each record shows what the description says beside what the job holds, with the words, and "Read again"; the new fields can be corrected and locked in the record's editor.
- **Phase 2 built (27 Nov 2026): the free stage basics.**
  - F1: the job search's "Open to freshers" filter (known experience from 0 to 1 year, or an internship; never a level tag alone), the fresher's dashboard list with its count, and the fresher quick action now opens it.
  - E1: an "At my level" filter (a year either side of their experience) and its dashboard list; every candidate job card says "Asks 8+ years; you have 4", "Below your level", or for a fresher "Asks 2+ years", only from experience the job states.
  - F2 and E3: the dashboard card "What entry-level jobs ask for" / "What jobs at your level ask for": the skills open jobs in their role ask for (all roles at their stage when fewer than 10 jobs match the role, said so), each with its share and whether they list it. The old card, built from jobs they had applied to, stays and is now titled "Skills in jobs you applied to".
  - F3: "Companies hiring freshers in {city}": the companies with the most open fresher jobs in their city (in their role when three or more), with follow buttons; "Add your city" when it's missing.
  - E2: the dashboard prompt "Keep your search from {employer}" (one click adds it to "Hide from these companies", which CV search, matching and shortlists already honour) and "+ Hide from my current employer" in Career preferences.
  - E4: the dashboard prompt "Serving your notice? Say so", with the last working day (new optional `CandidateProfile.lastWorkingDay`, migration `20261127140000_candidate_last_working_day`). The profile and the staff editor edit it (cleared when they stop serving notice); employers see "Serving, last day …"; staff details show it.
  - E5: a "Welcome a career break" filter (returnship and career-break phrases in the title or description) and a returner's dashboard list.
  - F4: "Your first resume" in the resume builder for freshers: what a fresher's resume leads with and an example line for each kind of project and internship; the profile's project description shows the same kind of line as its example.
  - One definition per list (`backend/src/services/stage-job-filters.ts`) for the search filters and the cards; the cards' numbers come from `services/stage-insights.service.ts` (`GET /candidates/me/stage-insights`), kept a day in Redis. The search also takes the phase 3 filters (walk-ins not yet over, accepts my notice period, open to my degree, field or batch).
- **Phase 3 built (27 Nov 2026): eligibility and walk-ins (H1–H3).**
  - H1 free: "Walk-in drives near you" on the dashboard: drives not yet over within 30 km (or in their city), nearest first, with the date, time and venue ("Date in the description" when only the text has it); a drive drops off after its last day, an undated one three weeks after it's published; "No walk-in drives … right now" when there are none. The job search's "Walk-ins not yet over" filter opens the same list.
  - H2 free: "Takes my notice period" (jobs that state their notice or a longer one, or negotiable; a candidate serving notice is counted from their last working day) as a filter and a dashboard list with its count; job cards say "Immediate joiners only" or "Accepts up to 2 months' notice".
  - H3 free: "Open to my degree or batch" (jobs that state at least one of the candidate's degree, field of study or year of passing, and don't exclude the others) as a filter and a dashboard list; job cards say "Open to the 2026 batch" and "B.Tech/B.E. (Computer Science, …)". A candidate's own degree and field are read with the same patterns as jobs. The three job forms (posting, employer edit, staff edit) gain "Eligible Batches" (year chips); the job pages (candidate, public, employer, admin, super admin) show them.
  - H1–H3 Premium, "Stage alerts" (§9.1): a dashboard card with three switches (walk-ins near you, jobs that take your notice period, jobs open to your degree and batch). Each is one of the candidate's job alerts (hourly, the alerts' channels, quiet hours and limits, so no new WhatsApp template), reading imported jobs too, with "mine" markers resolved from the profile at every run. Feature key `feature.candidate_stage_alerts`; without the plan they wait (never deleted) and a free account can't save an alert with those filters. Routes `GET`/`PUT /candidates/me/stage-alerts` (audited `JOB_ALERT_STAGE_SET`).
- **Phase 4 built (27 Nov 2026): pay (F5, EP1, H4).**
  - One pay per job, rupees a year: its own salary made yearly (monthly × 12; hourly not converted), else what its description says (phase 1); internships left out of every figure (`services/job-pay.ts`, mirrored in `frontend/src/lib/job-pay.ts`).
  - F5 and H4 free: the dashboard card "What freshers are paid" / "Pay for your role": the middle half of what jobs at their stage pay in their role, its median, and always its basis ("from 140 entry-level Data Analyst jobs across India"). The group widens from role, level and city, to role and level, to the role's area and level, until 20 jobs back it; with fewer it says so and shows no figure. The same figure sits beside the expected-salary fields on their profile, so the figure they set is realistic (`services/pay-insights.service.ts`, `GET /candidates/me/pay-insights`, kept a day).
  - H4 Premium ("Pay insights", `feature.candidate_pay_insights`): the same in their city and across India, by company size (each where 20 jobs back it), and where their current pay (or expected, for a fresher) sits: below, the lower or upper middle, or above. Computed only for holders.
  - EP1 Premium (career toolkit, `feature.candidate_career_toolkit`): on job cards and the job page, a job's pay against their current CTC ("+25–40% over your current ₹8 LPA", "Up to 25% over…", "Below your current…", "About your current…"), only where both are known.
  - Upgrade dialogs for the five new Premium groups (fresher toolkit, career toolkit, anonymous profile, stage alerts, pay insights); the keys are in `backend/src/config/stage-features.ts`.
- **Phase 5 built (27 Nov 2026): Premium matching (FP1, EP2, FP3, EP3).**
  - FP1 (fresher toolkit): "The skills that open the most jobs": the match engine's skill gaps read on fresher-friendly jobs in their city (across India when fewer than 10 there), each skill with how many more entry-level jobs it would make a good match ("Add SQL: 120 more entry-level jobs in Pune would match you well").
  - EP2 (career toolkit): "Next-level roles you're close to": the same reading on the jobs one band up (Junior → Mid → Senior → Lead), what they ask that the candidate doesn't list, with what they already have.
  - FP3 / EP3: beside "Top 25% of applicants by match" on their applications, "Top 25% of freshers who applied" or "Top half of applicants with 3–6 years who applied": the same bands among applicants at their stage (5 at least), never a count.
  - `matching/engine.ts`: `skillGapReportWith` (a scoped skill gap report; the plain report is unchanged) and `applicantStandingsAmong`; `services/stage-coach.service.ts`; `GET /recommendations/stage-coach`; the standing endpoint adds `peers` for a toolkit holder. A dashboard card shows FP1 or EP2, with the toolkit's upgrade dialog when locked.
- **Phase 6 built (27 Nov 2026): the fresher toolkit's content (FP2, FP4) and Super Admin → Career Stage (§9.2).**
  - `CareerContent` (migration `20261127150000_career_content`): project briefs and interview questions, each a draft, approved or archived. Only approved content reaches candidates. Every change is audited (`CAREER_CONTENT_CREATE`, `_UPDATE`, `_STATUS`, `_DELETE`, `_LOAD_DRAFTS`).
  - Drafts written for the owner's review: 66 project briefs (one per common entry-level skill) and 135 interview questions (the HR round and each role family), in `backend/src/data/career-content/`. They load as drafts from **Super Admin → Career Stage → Content → Load Hire Adda's drafts**; nothing shows to candidates until someone approves it.
  - FP2: under "The skills that open the most jobs", each skill's approved brief (what to build, the steps, how long it takes, and the resume line once done).
  - FP4: `/candidate/interview-prep` (sidebar "Interview Prep"): a "tell me about yourself" draft filled in from their profile (a template, not AI; it says what the profile lacks), the HR round's questions and their role family's, each with why it's asked and how to answer.
  - **Super Admin → Career Stage** (`/super-admin/career-stage`; permissions `career_stage.content.view|edit|approve`, `career_stage.settings.view|edit`): the Content tab (write, edit, approve, archive, take back, delete drafts) and the Settings tab: a switch per feature, the 20-job minimum for pay, the cache time and the walk-in radius (`stage_features.settings`; audited `STAGE_SETTINGS_UPDATE`). A card whose switch is off doesn't show.
- **The presentation built (27 Nov 2026; §9.1).**
  - Candidate Premium's five new groups (Fresher toolkit, Career-move toolkit, Stage alerts, Pay insights, Anonymous profile), each a curated card with its own SVG illustration (`billing/candidate-premium/catalog.ts`, `premium-art-stage.tsx`), on the plan card, the pricing pages, the plan page, checkout, the order page, the login and register pages, and the upgrade dialogs; a "Your career stage" group in the comparison table; "For your career stage" in the feature groups. The dashboard's upgrade banner names them.
  - The plan's features: `seed-plans.ts` and migration `20261127160000_candidate_premium_stage_features` (five plan features on the plan in the database; the price is unchanged).
  - The login and register pages' free groups (`auth/candidate/CandidateOfferings.tsx`): jobs for your stage, what employers want, pay you can plan around, a first resume guided, searching privately.
  - The profile's career-break fields read "I'm back after a career break", with what employers see (§9.3).
- **Phase 7 built (27–28 Nov 2026): the anonymous profile (EP4, §9.4).**
  - Data: `CandidateProfile.anonymousToEmployers` and `anonymousSince`, and `CandidateConnectRequest` (one per candidate and company: pending, accepted, declined, withdrawn), migration `20261127170000_anonymous_profile`. The search index carries `anonymous` (the index rebuilds itself at deploy).
  - The rules (`backend/src/services/anonymous-profile.service.ts`): employers only, never staff. A company sees an anonymous candidate as before when the candidate applied to one of its jobs (any time), accepted its request to connect, was delivered to it by Assisted Hiring (any time), or when, before they turned it on, the company unlocked or saved them. Per company: owner and team share it. When the check can't be made, the candidate stays anonymous.
  - Assisted Hiring isn't affected (the owner, 28 Nov 2026: "it's staff delivering candidates to the employer"): the request page, its CSV, the CV downloads and ZIP, the delivery email and webhook show delivered profiles in full, and a delivery opens the candidate to that company everywhere, as an application does.
  - What such an employer sees: a stand-in name ("Senior Data Analyst · 6 years · Retail · Pune", never the company), no photo, contact, links, referees, extra resumes or CV; the current company taken out of the card, the current job, the verified jobs, the role, the headline, the summary and the job descriptions.
  - Everywhere an employer meets a candidate (Assisted Hiring apart): CV search and its cards (full and compact), the profile page, compare and the map (no pin), saved candidates, candidate lists, similar candidates, a job's matches, the recommendations, close fits, followers (and the new-follower notice), the weekly "new candidate matches" digest, the candidate Excel export, the resume ZIP (refused when asked, and checked again when it runs), webhooks and the public API.
  - Search: an anonymous candidate is matched, and left out, only by their role, skills, education, certifications and city, never their name, headline, summary, current company or work history (`services/anonymous-search.ts`): "priya", "-infosys" or "company:infosys" can't reveal anyone. The current-company filter and its exclusion never place them, and the companies facet doesn't count them.
  - The unlock: `unlockContact` and adding to a job's pipeline refuse an anonymous candidate (409 `ANONYMOUS_CANDIDATE`) before anything is spent; staff are never held back. The employer asks to connect instead (`POST`/`DELETE /employers/candidates/:id/connect`, team permission "Unlock contacts"), with an optional job and message: nothing is spent. When the candidate accepts, the company sees them and the unlock runs as usual from the asker's plan (once: an answer is taken once); with no credits left they see who it is and unlock later. A decline spends nothing, and the company can ask again 30 days after it. Bulk unlock and bulk shortlist skip anonymous candidates and say so.
  - Asking takes a plan that unlocks contacts (as the Unlock button does). A company asks at most 50 candidates a day and has at most 200 requests waiting at once, so candidates aren't flooded. When the person who asked has left the company by the time the candidate accepts, the unlock and the news go to the company's owner instead.
  - The candidate: Settings → Privacy → "Anonymous profile" (Premium to turn on; always able to turn off; shows the stand-in; `GET`/`PUT /candidates/me/anonymous`, audited `CANDIDATE_ANONYMOUS_SET`); `/candidate/connect-requests` ("Requests to Connect" in the sidebar with its count; `GET /candidates/me/connect-requests`, `POST …/:id/respond`, audited `CONNECT_REQUEST_RESPOND`); a dashboard notice; email, in-app, push and WhatsApp (#74 `profile_access_request`, since 28 Nov 2026) on a request; "Preview as employer" shows the anonymous view. It never turns off by itself: a lapsed plan keeps it on, and they need the plan to turn it on again. Their data export lists the requests.
  - The employer: an "Anonymous" badge, "Ask to connect" where Unlock was (shortlist and select wait for an answer), "Request sent" with Withdraw, "Declined"; email, in-app and push on an answer, and WhatsApp on an accept (#75 `connect_request_accepted`, since 28 Nov 2026; a decline names nobody) (audited `CONNECT_REQUEST_CREATE`, `_WITHDRAW`). The emails are `templates/email/connect-request.ts`, in the template viewer.
  - Staff: everything as always; the user page says "Anonymous to employers" (since when); the staff profile editor has the switch (no plan needed; audited `ADMIN_CANDIDATE_ANONYMOUS_SET`); the data desk has the column and the filter.
  - Tests: `anonymous-profile.test.ts` (24), `anonymous-search.test.ts` (10), and a new case in the unlock test.
- **Findings for the owner (28 Nov 2026).**
  - The skill reader tags some ordinary words as skills (Move, Branch, LESS, Segment, Adjust, Foundation, Later, Metal…). They're kept off the stage cards (`stage-job-filters.ts` `AMBIGUOUS_SKILL_NAMES`); the reader itself wasn't changed, as that would touch every job.
  - The content drafts need a read before approval: the SAP brief is the weakest; AWS and Azure need a card even on the free tier; Power BI Desktop is Windows-only and sharing needs a paid licence; Talent Acquisition, Cold Calling, Field Sales, Procurement and Negotiation need a willing organisation; check Tally's Educational Mode date rule and GST rates; the Payroll brief asks candidates to look up current rates; CapCut was left out; "Sourcing" was read as recruitment sourcing and "Risk Management" as credit risk.
  - Before this work, the employer's followers list and its live update carried every follower's email address, which no CV unlock paid for, and its search matched emails. The owner's call (28 Nov 2026): hide it for all followers. Neither the list, the live update nor the search reads a follower's email now (`company-follow.service.ts` `listFollowers`); the search box says "Search by name or headline".
- **The career content lists (28 Nov 2026, the owner's request).**
  - Both tabs are paged (20 a page; 10, 20, 50 or 100), with the search, filters and page in the address, each tab under its own keys (`briefs.page`, `questions.q`).
  - The selection row ticks this page, or "Select all N" that match the filters. Approve, Back to drafts and Archive act on them, 500 ids a request.
  - "Approve all drafts (N)" approves, after a confirm, the drafts the search and topic match, or every draft when neither is set.
  - A status change touches only rows not already in that status (`setCareerContentStatus`), so approving a whole list keeps who approved the approved ones, and when.
- **WhatsApp for the requests to connect (28 Nov 2026, found in a check of every notice added since 16 Nov).**
  - A request and its answer went by email, in the app and by push only; other candidate events of that weight (an interview invitation, a job offer) go on WhatsApp too.
  - The candidate now also gets #74 `profile_access_request` (the company's name, a button to their requests), and the employer who asked gets #75 `connect_request_accepted` on an accept (the candidate's name, a button to the profile). A decline gets no WhatsApp: there is nothing to act on, and it names nobody.
  - Both go through `notificationService.sendWhatsappTemplate` (a verified number, their WhatsApp setting, the inbox's opt-outs). Both templates are set up and approved in WhatsApp Manager (the owner confirmed it on 1 Dec 2026). The email and push go too.
  - Tests: three cases in `anonymous-profile.test.ts` (27 in all).
- **The anonymous profile is for experienced candidates (30 Nov 2026; the owner asked why freshers saw it).**
  - **The cause:** EP4 is in section 3's list for experienced candidates, but Phase 7 checked only the plan and the site's switch, never the career stage. Every candidate saw the Settings card, the "Requests to Connect" link and the Premium offer. A fresher on Premium could turn it on, which would have hidden them from the employers they want to reach. Nobody had turned it on and there were no requests (checked on the live site, read-only), so no data needed fixing.
  - **The rule, on the server** (`anonymous-profile.service.ts`): turning it on takes an experienced candidate by `careerStage()` (a chosen level, or their jobs until they choose). Anyone else gets 409 `EXPERIENCED_ONLY`. Staff get it too, since they can skip the plan but not the stage. The stage is checked before the plan, so a fresher is never told to buy Premium for it. A profile save can't change it (its schema has no such field).
  - **Someone who becomes a fresher keeps it on**, because turning it off for them would show who they are. They keep the switch, can turn it off but not back on, and the card says so. Anyone with requests (waiting or answered, not withdrawn) keeps the requests page.
  - **What each place shows** comes from `GET /candidates/me/anonymous`: `experienced`, `showSwitch` (it's on, or it's offered and they're experienced) and `showRequests` (the same, or they have requests). A new account with no profile yet gets "off, not for you", where it got a 404 before: the menus now ask on every dashboard page, and 8 of the 19 live candidates had no profile.
    - **Menus:** the sidebar, the mobile menu and the command palette share one answer, `GET /candidates/me/menu` (`services/candidate-menu.service.ts`, `hooks/use-candidate-menu.ts`), which `buildNavFilter` requires. It also decides Interview Prep's link (below). Both links stay hidden until it loads, so nobody sees one flash by that isn't theirs. After the first time, the menus start from that account's last answer on that browser, and keep it if a new one can't be had. The palette asks only once opened, as it's on every page of the site.
    - **Settings:** no card for a fresher, unless it's on.
    - **The requests page:** a fresher who opens it sees who it's for and a link to their career stage. "Turn it on" shows only when Settings has the switch; before, it also led nowhere while the site had the feature off. A request is never hidden.
    - **Premium:** "Anonymous profile for experienced candidates" on the plan (`seed-plans.ts`, and migration `20261130130000_anonymous_profile_for_experienced`, which changes only our own wording), and who it's for in the comparison, its card, its upgrade dialog and the sign-in pages. The dashboard's banner names it only for experienced candidates. On the order and plan pages, its "Turn it on in Settings" card is left out when Settings has no switch, and the Fresher toolkit and Career-move toolkit cards show only for their own stage. Until the stage is known none of the three shows; if it can't be found out, they all do.
    - **The staff editor:** the switch is off limits for a fresher (it says why) unless it's on, and follows their career stage as soon as the profile is saved. The Career Stage settings say who it's for.
  - **A new career stage shows at once:** everything that depends on it is cached under the profile's key (`QUERY_KEYS.CANDIDATES.PROFILE`), so saving the profile refreshes it all: the menus, the anonymous profile, Interview Prep, and the dashboard's stage, pay, alert and coach cards. Before, Interview Prep and those cards could show the old stage's content for up to 5 to 10 minutes. The dashboard's two prompts (hide from a company, last working day) don't change the stage, so they refresh only what they do change and don't run the coach again.
  - **Tests:** `anonymous-profile.test.ts` (backend) covers the rule and what each place is told; `components/candidate/__tests__/anonymous-profile.test.tsx` (frontend) covers Settings, the requests page, the Premium cards and the staff switch; `components/layout/__tests__/candidate-menu.test.tsx` covers the three menus and what saving the profile refreshes. Not covered by a test: the dashboard banner and the migration.
- **Interview Prep is for freshers (30 Nov 2026, found by checking every other feature by career stage).**
  - **The cause:** like EP4, FP4 is in section 3's list for one stage, but the page and its menu link checked only the plan and the site's switch. An experienced candidate saw the link and was offered the Fresher toolkit. With it, they got first-job questions.
  - **The rule, on the server** (`interviewPrep()` in `career-content.service.ts`): the career stage is checked before the plan. An experienced candidate gets no questions and nothing to buy (`fresher: false`), whatever plan they're on. The menu link is for freshers, while the site offers the feature (`candidateMenu()`).
  - **The page:** an experienced candidate who opens it sees that it's for a first job, with a link to their career stage. Before the answer loads, it shows nothing that's for one stage.
  - **The FAQ** (`candidate-interview-prep`) said Hire Adda had no interview preparation tool. In all six languages it now says freshers have one, in the Fresher toolkit.
  - **Every other career-stage feature was checked too.** Only this one and the toolkit cards above were shown to the wrong stage.
  - **For the owner:** all 135 interview questions and 66 project briefs were still drafts on the live site on 30 Nov 2026 (checked read-only). Until some are approved in **Super Admin → Career Stage → Content**, freshers with the toolkit see "Questions are on their way." The owner will approve them after the next deploy (1 Dec 2026).
  - **Tests:** `candidate-menu.test.ts` (backend) checks that the menu has the link exactly when the page is for that candidate; `components/candidate/__tests__/interview-prep.test.tsx` covers the page.
