# External Jobs — Free Routes Implementation Scope

12 October 2026, updated 21 October 2026 with the owner's engine requirements (§3.0, §3.13–§3.18) and 22 October 2026 with Phase 0 and the census · status: Phases 0–3 implemented, pending deploy (§10); the owner approved every decision D1–D28 on 21 October, and on 23 October moved external jobs to an opt-out model (D29) · basis: code at commit `3823e46c` plus the live search sync · builds on `external-jobs-integration-scope.md` (6 Oct 2026, called "the master scope" below)

**What this document is.** The implementation scope for every route that brings third-party jobs onto Hire Adda without paying for data. It covers the routes themselves, the shared platform they need, a task-level delivery plan with estimates, and the decisions the owner still has to make. Shared design that the master scope already settled is summarised here and cited as "master §x"; read the master section for the full detail.

**Labels.** As in the master scope: **C** = confirmed on a primary source, **R** = reported by a secondary source, **I** = inferred. Endpoint patterns marked **I** are confirmed during the week-1 census before any code depends on them. Codebase references are `path:line` at `3823e46c`, relative to the repository root. This is a product and engineering scope, not legal advice. Items marked _counsel_ need an Indian IT/IP lawyer before launch.

---

## 0. Summary

### 0.1 What "free" means here

Free means **no data fee**. Every route below still costs engineering time, counsel's written opinion and some operations time, and one of them (public careers APIs) carries legal exposure instead of a fee. One route pays Hire Adda: aggregator feeds pay per click or application.

### 0.2 The routes in this scope

| #   | Route                                                                                                                                                                                                                          | Legal basis (`JobSourceLegalBasis`)                      | Data cost                                | Licence and risk                                      | Can be indexed by search engines?                                                  | Phase                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------- |
| R1  | **Employer ATS boards through their public careers APIs**: Workable, Lever, Ashby; then Greenhouse; Workday only through its sitemap and job-page JSON-LD. SmartRecruiters moved to R2: its API admits only LinkedInBot (§4.4) | `PUBLIC_CAREERS_API` (no licence)                        | ₹0                                       | No licence, medium risk; Workday high without consent | Yes, until the employer opts out (D29); without markup while a snippet is shown    | 1 (Greenhouse 2, Workday 3)             |
| R2  | **ATS partner programmes and employer consent**: Ashby partner feed, Lever partner list, Workable job-board programme, iCIMS, Zoho Recruit, SuccessFactors, "Connect your ATS"                                                 | `PARTNER_PROGRAMME` or `EMPLOYER_CONSENT`                | ₹0; each programme must approve us       | Licensed by the employer, low risk                    | Yes, from publication, within the daily quotas (D29)                               | 1–3                                     |
| R3  | **Inbound feeds and the push API** from employers, staffing firms and partners; multiposting tools such as Broadbean; the ONDC open network (gated, D24)                                                                       | `EMPLOYER_CONSENT` or `PUBLISHER_AGREEMENT` (feed terms) | ₹0                                       | Licensed by the sender, low risk                      | Yes, from publication, within the daily quotas (D29)                               | 1                                       |
| R4  | **Licensed aggregator and backfill feeds**: Jobg8, Talent.com, Careerjet XML, Adzuna, Jooble, WhatJobs; later Joveo, once Hire Adda has traffic                                                                                | `PUBLISHER_AGREEMENT`                                    | ₹0; they pay us per click or application | Licensed by contract, low to medium risk              | Where the publisher agreement allows it, full-text items; snippet-only items never | 2                                       |
| R5  | **Government recruitment notices**                                                                                                                                                                                             | `OFFICIAL_NOTICE`                                        | ₹0 in fees; editor time                  | Facts aren't copyright, low to medium risk            | Yes, except no job markup where the notice charges an application fee              | 3                                       |
| R6  | **Careers sites beyond the core** (§9): Personio, Breezy, BambooHR, Teamtailor feeds; employers' own careers sites (JSON-LD), Oracle and Recruitee, all listed by default (D30, D31); JazzHR with employer consent             | `PUBLIC_CAREERS_API` or `EMPLOYER_CONSENT`               | ₹0                                       | Medium without consent, low with it                   | Yes, until the employer opts out (D29), as R1                                      | 2–3, each gated by a decision (D20–D23) |

**Reachable volume (measured by the census, 21–22 Oct 2026, §4.7).** The earlier estimate of 45k–200k India jobs on R1 without any partnership (I) does not hold. Measured on the boards the census could find and read: Lever and Ashby 167 India jobs posted within 45 days, Workable about 1,100 (6 October full read; not re-measured), Greenhouse 436 more, and Workday's sitemaps show at least 2,508 India jobs among just the newest 100 per careers site of 98 employers (reachable only with consent and counsel, D7). The four R6 feeds and careers-page JSON-LD held almost none. Indian employers mostly use Darwinbox, Oracle, Workday, SuccessFactors and Keka, which are consent, partner or business-development routes (R2, R3, §9.5). R4 needs publisher accounts before it can be counted (Jobg8 states "India 250k+", R). R5 is editorial; Employment News lists a dozen notices at a time. "Reachable" is not "licensed": R1 still runs without a licence until employers consent (master §3.1).

**How the routes live in the engine.** Each route above is a `JobRoute` record, and each provider or partner under it is a `JobSource` with a chosen extraction medium (§3.0, §3.3). R1–R6 are seeded. The super-admin can add more routes and sources, pause or resume a whole route or a single source, and decide how and when each source's jobs are fetched, updated, expired and removed (§3.13).

### 0.3 Not in this scope

| Excluded                                                                              | Why                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Naukri, Indeed, LinkedIn, Apna, foundit, Shine and every other job board              | No outbound feed or API; their terms ban scraping and republishing; Naukri and LinkedIn have won in court (master §0, §2). Never, by any route (D1, rule L2)                                                                                                            |
| Paid data vendors: Fantastic.jobs, TheirStack, LinkUp                                 | Not free, and not allowed on public pages without a licence that warrants per-job provenance (master §3.4, D8)                                                                                                                                                          |
| HTML scraping of employers' careers sites                                             | See §9.2: terms and robots vary per site, copyright stays with the employer, IT Act s.43/66 exposure, and scrapers break constantly. A JSON-LD-only crawler is scoped instead. Careers pages are read through the structured source behind them, never their HTML (D25) |
| Blue-collar boards (Apna, Job Hai, WorkIndia, Quikr), staffing deals, Darwinbox, Keka | Business development, not a free technical route. Connectors are built per deal (master 3.7). ONDC is the exception: free to join, so it is scoped as a gated route (§6.5, D24)                                                                                         |
| Remotive's free remote-jobs API                                                       | Remote-only jobs, mostly outside India, and its terms bar passing them to Google Jobs (master §2 row 29)                                                                                                                                                                |
| Pushing Hire Adda's own jobs out to Indeed or Jobsora                                 | Distribution, not ingestion (master 3.6). Separate scope                                                                                                                                                                                                                |
| Google Cloud Talent for external jobs                                                 | Paid; off by default (D10). The recommendation blend (1.17) keeps external jobs visible without it                                                                                                                                                                      |

### 0.4 Effort and timeline

| Phase                                | Engineer-days (ed)                                                      | Delivers                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0 — remaining platform prerequisites | **9.5**                                                                 | The items not already closed by commits `1b6db601`–`3823e46c` (§2), plus the week-1 inventory census                                                                                                                                                                                                   |
| 1 — first live jobs                  | **108**                                                                 | R1 (Workable, Lever, Ashby; SmartRecruiters moved to R2, §4.4), R3 (pull feeds and push API), the shared platform, the engine console (routes, sources, mediums and schedules, the data warehouse, change notifications, engine controls, employer notices, deduplication), the employer notice system |
| 2 — partners, aggregators, volume    | **37.5** (34.5 without D20)                                             | R1 Greenhouse, R2 partner feeds, R4 aggregators, super-admin v2, the full analytics page, the SEO ramp; Personio, Breezy, BambooHR and Teamtailor if D20                                                                                                                                               |
| 3 — breadth                          | **23** (15 without D21–D23)                                             | R1 Workday, R2 per-employer feeds and "Connect your ATS", R5 government notices; the custom careers-site crawler and consent-key connectors if approved. The public company claim moved to a future scope (D27)                                                                                        |
| **Total**                            | **178 ed** (167 core); **about 214 ed with 20% contingency** (200 core) |                                                                                                                                                                                                                                                                                                        |

With two engineers (10 ed a week) starting Monday 19 October 2026, and half-capacity weeks for Diwali and the year end, the **first jobs go live hidden from search engines in about week 12 (early January 2027)**. Phase 1 completes in about week 14 (late January), Phase 2 in mid-February 2027, and Phase 3 in early March 2027. The engine console the owner specified on 21 October (§3.0, §3.13–§3.18) adds about 25 ed, most of it needed before go-live, which moves go-live by about three weeks. Go-live is also gated by counsel's written opinion (D13), which engineering cannot speed up.

### 0.5 Decisions needed

The master scope's decisions still apply; the ones this scope depends on are listed with the master's recommendation. D20–D24 are new. **On 21 October 2026 the owner approved every recommendation below (D1–D28), so each is now a decision**, including D20–D23 (the R6 connectors, the JSON-LD crawler, Oracle and Recruitee/JazzHR by consent) and D24 (apply to ONDC now; build after its written answer).

| #       | Decision                                                                  | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1      | Scrape Naukri, Indeed, LinkedIn or Apna?                                  | Never                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| D2      | How much attribution to show                                              | One small source chip on cards; "Apply on {X}" on the detail page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D3      | Companies behind external jobs                                            | Unclaimed company profiles, created automatically when a job is published (§3.18). The claim flow is a future scope (D27)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| D4      | Guests clicking out to apply                                              | No login required for external jobs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D5      | Ranking                                                                   | Native employers first; external jobs weighted 0.6 by default                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| D6      | Search-engine indexing                                                    | ~~Hidden at launch; then only consenting employers and partner or licensed feeds, ramped daily. Public-API jobs stay `NOINDEX` or canonical~~ **Superseded by D29 (23 Oct)**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| D7      | Workday                                                                   | Employer consent, plus a sitemap and JSON-LD crawl only if counsel clears it. Never the CXS JSON API. **Consent: superseded by D30 (28 Oct)**; counsel's clearance still applies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D9      | Notifications for external jobs                                           | Digests only; never per-job WhatsApp                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| D11     | Careerjet's live API, which needs each visitor's IP address               | No; use its XML publisher feed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| D12     | Government notices                                                        | Yes, in Phase 3                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| D13     | Counsel sign-off before go-live                                           | Required: a written opinion on description copyright and the public ATS API terms                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| D14     | Infrastructure                                                            | A separate `ingest-worker` Deployment; upgrade the VPS if the capacity baseline (0.12) finds too little headroom                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| D15–D16 | Launch cap; retention                                                     | 25k active external jobs at launch; purge descriptions 30 days after close                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D18     | Operations owner                                                          | Name the daily review-queue owner and the cover for the 3-hour takedown SLA before go-live                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| D19     | Launch segment                                                            | Re-weight the homepage role tiles to live supply; run the staffing and blue-collar track in parallel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **D20** | Add Personio, Breezy, BambooHR and Teamtailor public feeds (§9.1)?        | **Yes, Phase 2**, under exactly the R1 conditions. About 3 ed for four small connectors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **D21** | A crawler for custom-built careers sites (§9.2)?                          | **Yes, but JSON-LD only, allow-listed domains, consent-first**, Phase 3. No HTML scraping. **Allow-list and consent-first superseded by D31 (28 Oct)**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **D22** | Oracle Recruiting Cloud (§9.3)?                                           | ~~**Consent only**: list an Oracle-hosted employer only after it authorises us. Never anonymous use of its API~~ **Superseded by D30 (28 Oct)**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **D23** | Recruitee and JazzHR (§9.4)?                                              | **Yes, through "Connect your ATS"**, with the employer's own key, Phase 3. **Recruitee: listed by default since D30 (28 Oct)**, while its public API answers without a key                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **D24** | Join the ONDC Work Opportunities network (§6.5)?                          | **Apply in week 1; build only once ONDC confirms in writing that network jobs may be shown on Hire Adda's own pages and in search.** Not estimated until then                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| **D25** | How are employers' careers pages read (§3.3)?                             | **Decided by the owner (21 Oct): without HTML scraping.** Careers pages hosted on an ATS are read through its public API or feed (§4, §9.1); Workday and custom-built sites through their sitemap and the schema.org `JobPosting` JSON-LD they publish for Google (§4.6, §9.2); consenting employers through a feed, the push API or "Connect your ATS". The engine has no HTML-scraping medium                                                                                                                                                                                                                                                                                                                                                                                                         |
| **D26** | Do changes to live jobs need approval?                                    | **Decided by the owner (21 Oct): no.** Updates from the source apply automatically; the super-admin is notified and can revert, lock or hide (§3.15). A run that would change or close an unusual share of a source's jobs is still held for confirmation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **D27** | Company claim system                                                      | **Decided by the owner (21 Oct): a future scope.** External jobs auto-create unclaimed company profiles now (§3.18). Phase 1 keeps registration safe (the slug fix; a matching company is flagged to the super-admin, who can merge it); the public "Claim this page" and self-serve claims move out of this plan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **D28** | Publish mode for a route or source the super-admin adds                   | **Decided by the owner (21 Oct): `REVIEW_FIRST`** until the super-admin switches it: its records wait in the warehouse to be published by hand (§3.13–§3.14). Seeded R1 and R3 sources start in `AUTO_PUBLISH` once their dry run passes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **D29** | Opt-in or opt-out for employers listed without a licence                  | **Decided by the owner (23 Oct): opt-out.** Until an employer opts out, its external jobs and its company work like an employer's own: jobs are indexed when published (quality gate and daily quotas; JobPosting markup only where the full description is shown), unclaimed company pages are indexed and listed in the directory and featured companies, reviews are on, and an approved board goes live at once with the notice telling the employer how to opt out or consent (no 7-day wait). Unchanged: native-first ranking (D5), digest-only notifications (D9), snippets for public-API jobs until counsel or consent allows full text, the counsel gate (D13) and the 10% → 100% go-live share. An opt-out purges the jobs, hides the company page and blocks the employer everywhere (§3.7) |
| **D30** | Employers on Workday, Oracle Recruiting Cloud and Recruitee               | **Decided by the owner (28 Oct): listed by default, as in D29.** Their sources run under the public careers API terms: an approved board goes live at once, its employer gets the same notice (opt out or consent with one click), and consent still unlocks the full descriptions and JobPosting markup. A super-admin records consent given by email or phone (Employer Notices). Workday still needs counsel's clearance (D7). JazzHR stays consent-only through "Connect your ATS", because its API needs the employer's own key; Recruitee's will too from 10 Feb 2027 (§9.4). Setting a source's legal basis back to Employer consent makes it consent-first again                                                                                                                                |
| **D31** | Employers' own careers sites (§9.2)                                       | **Decided by the owner (28 Oct): boards, listed by default, as in D29 and D30.** Discovery reads the sitemap of each seed employer whose careers page links to no ATS, opens a few job pages, and files the site as a candidate board of "Company careers sites" when they carry JobPosting markup. Approving it stands in for the per-site terms review; the employer gets the same notice, and consent unlocks the full descriptions and JobPosting markup. Robots.txt is still checked on every request and only the markup is read (D25). An employer that connects its careers site ("Connect your ATS") consents its board. Setting the source's legal basis to Employer consent makes it consent-first, as in D30                                                                                |
| **D32** | Logos when the careers stack publishes none                               | **Decided by the owner (1 Nov): from the employer's own website.** The logo its home page declares (schema.org) or shows in its header, then the logo its careers site names (`og:image`), then its icons. Only image references are read, as discovery reads links: no text and no job data, so D25 stands. Robots, pacing and the licence gate (`allowLogo`) apply, and a name check keeps a wrong domain from giving a wrong logo. See §3.18                                                                                                                                                                                                                                                                                                                                                         |
| **D33** | A job in India whose place names no city or state                         | **Decided by the owner (3 Nov): published as "India".** The engine first reads an office code or town in the location, then the title, then the description's "Location:" line (`pipeline/infer-place.ts`); a job none of them places shows on India-wide lists and on no city's page, no longer rejected as `LOCATION_UNRESOLVED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **D34** | Jobs with a short description, or none                                    | **Decided by the owner (3 Nov): published and indexed whatever the length.** An employer's own job is no longer rejected for its description (aggregators and staffing feeds keep 200 characters), and every job is indexed whatever its length. One with no description carries no JobPosting markup, which Google requires a description for, and its page says the employer published none                                                                                                                                                                                                                                                                                                                                                                                                           |
| **D35** | Copies of a job on one employer's own board                               | **Decided by the owner (3 Nov): another requisition there is another job** unless it repeats the posting word for word (title, city and description), which shows once and settles itself. A similar description counts as the same job only with the same title, and the same city where both say: employers fill one template description in for many vacancies (dedupe/resolve.ts). Unconfirmed groups made under the old rule were dissolved and their copies decided again                                                                                                                                                                                                                                                                                                                         |
| **D36** | A job title of any length                                                 | **Decided by the owner (5 Nov): no length limit.** "SDE", "SDET" and a 198-character Cisco title are real jobs, so the 5–150 character rule (`TITLE_TOO_SHORT`, `TITLE_TOO_LONG`) is gone; a title with a phone number or pay in it is still turned away, and an item with no title is still dropped. The rule's earlier rejections are decided again (`reconsider`, rule set `titles`)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **D37** | A rejection a changed rule now allows, on a board that no longer lists it | **Decided by the owner (5 Nov): read again from its own page.** Workday's sitemaps often list only the newest 100 jobs, so jobs rejected for their place on 1–3 Nov, some still open, were never seen again and stayed rejected. After a day and a half unseen, a marked rejection on a Workday or careers-site board is read from its page: gone, it is closed; open, it is decided again under today's rules (`pipeline/recheck-rejected.ts`). Every record now keeps a quality score, rejected or not: a rejection wasn't scored before, so about 390 jobs published by hand from Rejected counted as the weakest                                                                                                                                                                                    |
| **D38** | Boards whose sites have no job in India                                   | **Decided by the owner (5 Nov): read weekly, and a sample first.** 29 careers-site boards (Taco Bell, CVS Health, PNC, Republic Services, Truist and others) found no job in India in a week but cost about 88,000 page reads, and Taco Bell began answering 503. A board whose last 3 runs found no job in India and that has nothing open is read weekly until one appears (`runner/quiet-board.ts`); a careers site whose last run found none stops after its first 300 pages if none of them may be in India (`connectors/jsonld.ts`)                                                                                                                                                                                                                                                               |
| **D39** | Scam keywords that are a fraud or risk role's own subject                 | **Decided by the owner (5 Nov): don't count them.** A U.S. Bancorp "Fraud Risk Analyst" (Chennai) scored 40 for "scam, fraud", two keywords, and stayed out of search engines (the index gate is under 30). In a job whose title names fraud, risk, AML/KYC, financial-crime, trust and safety, investigation, security or audit work (not "risk-free"), the keyword list's "fraud", "scam" and "phishing" don't count; the rest of the list and every scam rule still do, and the warehouse still shows every term found (`countedKeywordTerms` in `ingest/pipeline/moderate.ts`). `SCAM_RULES_VERSION` 3: `rescore-scam` lowers the stored scores and offers such a live job an indexing place                                                                                                        |

---

## 1. Ground rules every free route must pass

These are master §4 rules L1–L9 plus the counsel gate, restated as engineering requirements. Each is enforced in code, not left to process.

| Rule                                   | What the code must do                                                                                                                                                                                                                                                                                                                                                              | Where it is enforced                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Licence record per source** (L3)     | Every `JobSource` has a `legalBasis`, licence reference and dates, and `policy.permissions` flags (full text, indexing, markup, logo, altered URLs). The pipeline and the renderers read the flags; nothing is hard-coded per vendor                                                                                                                                               | `JobSource`, the policy resolver (master §7, §9)                            |
| **Fetch only where allowed** (L1)      | Check robots.txt per host before every fetch. Send a fixed identity: `HireAddaBot/1.0 (+https://hireadda.in/bot)`. No logins, CAPTCHA solving, IP rotation or user-agent spoofing. A hard 403/429 or a challenge page opens the circuit; a cease-and-desist pauses the source                                                                                                      | The outbound HTTP client (task 1.2)                                         |
| **No competitor content** (L2)         | No connector kind exists for job boards. Their hosts are deny-listed as apply destinations and as declared original sources in aggregator items                                                                                                                                                                                                                                    | `IngestBlocklist`, validation stage                                         |
| **Employer notice and opt-out** (§3.7) | Public-API boards (R1, R6) go live when approved (D29); the employer gets an email saying so once its first job is live, with one-click opt-out and consent links. A route or source can set a notice period to wait first. Opt-outs take effect within 24 hours, hide the company page and block the employer for good                                                            | `JobSourceBoard.status`, notice worker (task 1.14)                          |
| **Search-engine policy** (D29)         | `seoMode` per job, set when it is published: indexable when it passes the quality gate, within the daily quotas; `INDEX_MARKUP` only where the full description is shown, else `INDEX_NO_MARKUP`; `CANONICAL_SOURCE` where a source points search engines at the employer. Snippet-only items are never indexed. Aggregators stay `NOINDEX` unless their agreement allows indexing | `JobPost.seoMode`, page metadata, sitemaps, JSON-LD (tasks 1.10, 1.20, 2.9) |
| **Visible attribution** (L7)           | A source chip on cards; a source line and an "Apply on {company or source}" button on the detail page; licence-driven templates (for example Adzuna's 116×23 px label)                                                                                                                                                                                                             | Frontend apply resolver (task 1.10)                                         |
| **External apply only** (L8)           | `applyMethod = EXTERNAL_URL`; every apply goes through `/go/job/{id}`; the backend refuses on-platform applications to external jobs; JSON-LD `directApply: false`                                                                                                                                                                                                                 | Apply guard (0.6), redirect (1.11)                                          |
| **No fabricated signals** (L9)         | Show the real original posting date. Never show "Posted on Hire Adda", "verified", applicant counts, urgency or featured badges on external jobs                                                                                                                                                                                                                                   | Frontend (1.10), date rules (§3.5)                                          |
| **Provenance** (L6)                    | Every external job has an `ExternalJobLink` recording source, external ID, source URL, first and last seen, and licence                                                                                                                                                                                                                                                            | Persist path (1.6)                                                          |
| **Kill switch and purge** (L4)         | Pause, hide or purge any source or board. Purge returns 404, removes markup, sends IndexNow deletions and drops descriptions                                                                                                                                                                                                                                                       | Super-admin (1.12, master §9.14)                                            |
| **Audit** (L5)                         | Every source, board, policy and credential change goes through `audit()`, with credential keys on the redaction list                                                                                                                                                                                                                                                               | Super-admin router (1.12)                                                   |
| **PII scrubbing**                      | Emails and phone numbers in descriptions are removed before storage (master §10.3)                                                                                                                                                                                                                                                                                                 | Normalise stage (1.4)                                                       |
| **Counsel gate** (D13) _counsel_       | No external job is visible to the public until counsel's written opinion on description copyright and the public ATS API terms is recorded. A global setting blocks `ACTIVE` sources until then                                                                                                                                                                                    | Global settings flag checked by the admit stage                             |

---

## 2. Where the platform stands today

The master scope listed 14 Phase 0 prerequisites. Commits `1b6db601` to `3823e46c` (all 12 Oct 2026) closed several of them, and the Phase 0 work of 21–22 October 2026 closed the rest. Status after that work:

| Master item                            | Status            | Evidence, and what remains                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0.1 Replace the boot reindex           | **Done**          | Versioned indices behind aliases, one instance under a Redis lock, in the background, batched, with catch-up and an atomic switch (`backend/src/services/search-index-lifecycle.ts:301`; started at `backend/src/config/service-init.ts:162`). Restarts no longer touch search. Tested against OpenSearch 2.18.0, the production version; in production on 12 Oct the first pod cut all four indices over and the second found them up to date                                                                                                                                                                                                                                                                     |
| 0.2 Bulk-index helper and search cache | **Done (21 Oct)** | `bulkWrite` and `writeInBatches` exist in the lifecycle module. The generation counters are built as cache tags (`backend/src/services/cache-tags.ts`): the search caches and the route caches of job search, job pages and company pages put the versions of the tags they depend on (`search:jobs`, `job:{id}`, `job-slug:{slug}`, `company-slug:{slug}`…) in their keys, and the live search sync bumps the tags of every row it applies, one `INCR` each. The per-document `SCAN` is gone (`backend/src/middleware/cache.ts`)                                                                                                                                                                                  |
| 0.3 Cron wipe                          | **Done**          | `1b6db601`: all 57 recurring jobs register through `syncRecurringJobs()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 0.4 Expiry sweep                       | **Done (21 Oct)** | Expiry runs every 15 minutes, in batches of 500 with a status guard and a time budget (`backend/src/jobs/job-expiration.worker.ts`). Every path that ends a job records `closedAt` and `closedReason` through `statusChangePatch` (`backend/src/utils/job-publish.ts`: `DEADLINE`, `FILLED`, `CLOSED_BY_EMPLOYER`, `CLOSED_BY_ADMIN`; cleared on reopen) and calls `announceJobClosed` (a `job.closed` event with the reason, and the job leaves Cloud Talent). Search hides a job the moment its deadline passes (an expiry backstop in `searchJobs` that keeps jobs with no deadline), and cached pages follow through the tags (0.2). Owner notices skip companies with no owner (unclaimed external companies) |
| 0.5 Admin status keeps search in sync  | **Done**          | Database triggers note every insert, update and delete of a job, profile or company, whoever makes it (admin status changes, flags, deletes and cascades included), and the worker leader applies them to search within seconds (migration `20261012180000_search_sync_queue`, `backend/src/services/search-sync.ts`). An hourly integrity check repairs anything that bypasses the triggers                                                                                                                                                                                                                                                                                                                       |
| 0.6 Apply guard                        | **Done (21 Oct)** | `applyToJob` calls `assertAppliesOnPlatform` (`backend/src/utils/apply-guard.ts`): a job that isn't `IN_PLATFORM` gets 400 `APPLY_OFF_PLATFORM`; employer shortlisting is unaffected. The apply flow is method-aware through one resolver (`frontend/src/lib/job-apply.ts`): the candidate job page's button and its post-login `?action=apply`, which used to open the apply form for every job, and the public job page. Unit tests cover the guard and the public sanitising (master exit criterion)                                                                                                                                                                                                            |
| 0.7 Sanitise `GET /jobs/:id`           | **Done**          | Public payloads go through `sanitiseJobForPublic` (`backend/src/services/job.service.ts:755`); a job that isn't `OPEN` returns 404 to everyone but its owner and admins; the apply-by-email address goes only to signed-in candidates (`candidateContactChannels` in `backend/src/services/public-sanitiser.ts`)                                                                                                                                                                                                                                                                                                                                                                                                   |
| 0.8 Matching and alert volume          | **Done (21 Oct)** | Done in `3823e46c`: one debounced matching entry point (`backend/src/jobs/matching.queue.ts:40`), never two runs at once; job alerts claimed per alert and walked in id batches. Now: the match digest goes through `digestPolicy` as a `job_match` category, daily by default, and a held digest is rescheduled (`retryAt`), never dropped (`backend/src/jobs/matching.worker.ts`, `backend/src/services/digest-policy.service.ts`); candidates can set it, and `similar_jobs`, in notification settings. Job-alert WhatsApp goes at most once a day per person, across all their alerts (`backend/src/services/job-alert.service.ts`)                                                                            |
| 0.9 Public pagination                  | **Done (21 Oct)** | Fixed a bug the earlier status missed: the public search passed `page`/`limit`, which `searchJobs` ignores, so every page was page 1. Now `from`/`size`, exact totals (`track_total_hits`), a total order with an `id` tiebreaker, `search_after` cursors past the 10,000-result window (`nextCursor`, `maxPage`; `backend/src/utils/search-cursor.ts`), and server-side renders past the guest cap with pages of up to 100: they send the BFF secret plus `x-bff-caller: server`, which the BFF proxy never forwards from a browser (the secret alone is on every proxied browser call) (`frontend/src/lib/server-api.ts`). The RSS, Atom and JSON feeds now sort by date (they sent an ignored `sort=`)          |
| 0.10 Sitemap shards; counter writes    | **Done (21 Oct)** | Jobs sitemap sharded at 50k URLs, paged by id (the shard map in `frontend/src/app/sitemap.ts`). The view-counter flush is one raw SQL statement per batch that leaves `updatedAt` alone and restores the counts if it fails (`backend/src/jobs/view-counter-flush.worker.ts`). The shard planner now gets real totals: it asked as a guest and was capped at 30                                                                                                                                                                                                                                                                                                                                                    |
| 0.11 Keyword-less ranking              | **Done (21 Oct)** | Keyword-less browse adds `match_all`. Verified with `explain` on production OpenSearch: the filter-only query scored every job 0 (`ConstantScore(*:*)^0.0` × the weights), so freshness, featured and premium boosts did nothing; with `match_all` the boosts apply. The full new jobs query (backstop, cursor, totals) also ran clean there                                                                                                                                                                                                                                                                                                                                                                       |
| 0.12 Capacity baseline                 | **Done (21 Oct)** | Measured on 21 Oct (below). A daily 30-day `KafkaEvent` purge in batches (`prune-kafka-events`, `KAFKA_EVENT_RETENTION_DAYS`). Replica decision: the app indices use `auto_expand_replicas: 0-1`, so one replica on the 2-node cluster (they went red whenever the node holding them restarted). Backup CronJob: 3-hour deadline and a full CPU for gzip; local copies kept 7 days instead of 30, cleaned daily (R2 keeps 30)                                                                                                                                                                                                                                                                                      |
| 0.13 In-app backup                     | **Done**          | Resolved the other way from the master's suggestion: `3823e46c` makes the in-app backup work instead of removing it. pg_dump streams to R2 with flat memory, credentials via PG\* variables, redacted errors (`backend/src/jobs/backup.worker.ts:102`); the backend image installs `postgresql-client-16`. Verified in production on 12 Oct: a 1.7 MB backup in 3.7 s that reads back as a complete dump                                                                                                                                                                                                                                                                                                           |
| 0.14 **Inventory census**              | **Run 21–22 Oct** | From the owner's PC (`backend/src/scripts/census/`); results in `external-jobs-census/REPORT.md` and §4.7                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**Also already in place** from `3823e46c`, which the ingestion design relies on: `JobPost.publishedAt` (when a job went live on Hire Adda) drives search freshness, the posted-date filter and facet, "newest" sorting, job alerts and every "Posted …" label; and the search document builder is a separate function (`jobDocument` in `backend/src/services/search.service.ts`). Since the live search sync, every insert, update and delete of a `JobPost` row leaves a database note that the worker leader applies to search within seconds, so ingested jobs reach search with no indexing step of the ingest's own (§3.4).

**Capacity baseline (task 0.12, measured 21 Oct 2026).**

| Resource   | Now                                                                                                    | For the ingest and the planning ceiling (master §11)                                                                                                                                     |
| ---------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Memory     | 16 GiB node; 11.7 GiB used, 4.2 GiB available. Pod requests 10.96 GiB of 15.1 GiB allocatable (70%)    | About 4.4 GiB of request headroom. The ingest worker's 256 Mi request and 1 Gi limit fit, and the master's 1.5 GiB check passes, so no VPS upgrade is needed for Phase 1 (D14)           |
| CPU        | 4 vCPU; 0.6 used. Requests 2.82 of 4 cores                                                             | 1.18 cores of request headroom; the worker requests 0.25                                                                                                                                 |
| Disk       | 193 GB, 24% used. Prometheus 7 GB, OpenSearch 4.9 GB per node, Postgres 94 MB, backups 58 MB           | Database ~1.5–2 GB at 150k jobs plus the warehouse's raw payloads; OpenSearch 8–12 GB at 300k jobs with one replica. Both fit the 147 GB free                                            |
| Postgres   | 39 MB. `KafkaEvent` 15 MB: 40,883 rows, 33,693 older than 30 days, 98% search events. No job posts yet | The daily 30-day purge removes most of `KafkaEvent`; issue rows and staged payloads are capped by design (master §11.2)                                                                  |
| OpenSearch | Green on 2 nodes, 134 shards, 4.6 GB per node, almost all daily log indices; the app indices are tiny  | One replica for the app indices (`auto_expand_replicas: 0-1`)                                                                                                                            |
| Backups    | Dumps of 1.9 MB in ~30 s                                                                               | A multi-GB dump gzipped on one CPU fits the new 3-hour deadline; 7 local copies (~16 GB at the ceiling) fit the 20 Gi `backups-pvc`, which the old 30-day rule (up to 37 copies) did not |
| Network    | ~0.5 GB/day in, ~0.85 GB/day out                                                                       | The ingest adds about 5.5 GB/day (master §11.2), ~165 GB/month: confirm the plan's allowance in the VPS provider's panel                                                                 |

**Also fixed with Phase 0**, found on the way:

- **Webhooks went to every subscriber.** `webhookService.dispatch` sent each event to every active endpoint subscribed to that event type, so one employer's endpoint would have received another company's applications. Each endpoint now gets only its own company's job, application and company events (owner and active team members); admin and super-admin endpoints keep every event, and candidate profile changes reach admin endpoints only. Production had no endpoints, so nothing leaked. External jobs would have added thousands of job events to that path.
- **Digest preferences** had no setting for `similar_jobs` (the schema dropped it); it and the new `job_match` are in settings and the email opt-out labels.

---

## 3. Shared platform

Everything in this section is built once and used by every route. It condenses master §6–§10. §3.0 and §3.13–§3.18 add the engine console the owner specified on 21 October 2026, which goes beyond master §9.

### 3.0 The engine at a glance

The owner's model: each route holds sources, each source has a medium that fetches, updates, expires and removes its jobs on schedules, everything fetched lands in a warehouse, moderation decides what may go live, publishing decides what goes live and with which fields, and the engine keeps every live job in step with its source until it closes. The super-admin controls every step.

```text
JobRoute  (R1–R6 seeded, or added by the super-admin)          ← add, remove, pause, resume
 └─ JobSource  (Workable, Lever, a staffing firm's feed, …)     ← add with any medium, remove, pause, resume
     ├─ JobSourceBoard  (one employer account on the provider)  ← notice, opt-out, consent
     └─ medium + operations: discover · fetch new · refresh ·   ← each: on/off, auto or manual, recurring or
        check expiry · remove                                      one-time schedule, rate, quantity, re-run
              │
              ▼
     Warehouse: every fetched record, raw and normalised,       ← browse, edit, publish, hold, reject, bulk
     with a version for each change
              │
              ▼
     Moderation: validate · dedupe · scam rules · quality       ← quarantine and duplicate review
              │
              ▼
     Publish: per publish mode and field policy                 ← what to post, which fields
              │
              ▼
     Live job (company profile created if needed)
     → search, pages, digests
              │
              ▼
     Lifecycle: updates applied automatically (super-admin      ← change feed, revert, lock, hide;
     notified) · expiry · reopen · close · purge · retention       kill switches
```

| Stage                 | What happens                                                                                                                                                                     | Super-admin control                                                                                       | Section                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------- |
| Route                 | Groups sources by how, and under what right, jobs arrive. Carries defaults for its sources: legal basis, publish mode, schedules, caps, surfaces, SEO mode                       | Add, edit, remove; pause and resume everything under it                                                   | §3.13                      |
| Source                | One provider or partner under a route, with a medium, credentials, licence and policies; multi-board providers have boards                                                       | Add on any medium (generic mediums need no code), edit, remove, pause, resume, test, dry run, run now     | §3.13, master §9.2         |
| Medium and operations | How data is taken (API, XML, RSS, sitemap and JSON-LD, push, file import, manual; no HTML scraping, D25) and five operations: discover, fetch new, refresh, check expiry, remove | Per operation: on/off, auto or manual, recurring or one-time schedule, run window, rate, quantity, re-run | §3.3, §3.13                |
| Warehouse             | Every fetched item is stored as a record, with its raw and normalised versions, before anything is published                                                                     | Browse, filter, edit, publish, hold, reject, purge; bulk on everything                                    | §3.14                      |
| Moderation            | Validation, deduplication, scam rules, quality and content minimums                                                                                                              | Quarantine and duplicate review; rules                                                                    | §3.11, §3.16               |
| Publish               | Turns records into live jobs per the publish mode, the field publish policy and the caps                                                                                         | Publish mode per route and source; field policy; caps                                                     | §3.14                      |
| Live and lifecycle    | Search, pages and digests; updates applied automatically; expiry, reopen, close, purge, retention                                                                                | Change feed with revert and lock; hide; kill switches; the engine's start, pause, resume and stop         | §3.13, §3.15, master §9.14 |

### 3.1 Runtime and code layout

- **`ingest-worker` Deployment**: the backend image with its own entrypoint (`dist/ingest-worker.js`), 1 replica, 256 Mi / 250m requested, 1 Gi / 1 CPU limit. It processes only the `ingest-*` queues, so bulk XML parsing and liveness checks stay out of the API pods. Scaling it to zero is a hard kill switch (master §6.1).
- **Deploy wiring**: add its manifest to the CD tag-bump list (`.github/workflows/cd.yml:213-235`) and to the ArgoCD app. On boot it refuses to start until the expected migration is in `_prisma_migrations`.
- **Queues**: `ingest-dispatch` (every minute, decides which source operations, boards and one-time runs are due, and respects the engine state; §3.13), `ingest-sync` (one job per source or board run), `ingest-items` (batches of 200), `ingest-reconcile`, `ingest-liveness`, `ingest-notice`. All join `ALL_QUEUES` and Bull Board. There is no `ingest-index` queue: the live search sync indexes every job the ingest writes.
- **Code**: `backend/src/ingest/{connectors,mediums,http,pipeline,warehouse,persist,reconcile,policy,scheduler,notify}`, the super-admin router `routes/super-admin-external-jobs.routes.ts`, screens under `frontend/src/app/super-admin/external-jobs/*`, the apply resolver `frontend/src/lib/job-apply.ts`, the redirect `frontend/src/app/go/job/[id]/route.ts`.

### 3.2 Data model

One migration (task 1.1) adds the master §7.2 model, trimmed to free sources:

- **`JobPost`** gains `origin` (`NATIVE` / `EXTERNAL`), `sourceId`, `sourcePostedAt` (the original posting date), `seoMode`, `experienceKnown` and `jobTypeKnown`. `JobStatus` gains `PAUSED` (soft-hidden, reversible).
- **`CompanyProfile`**: `userId` becomes nullable (unclaimed external companies), plus `origin`, `claimStatus`, `primaryDomain`.
- **New models**: `JobSource`, `JobSourceBoard`, `ExternalJobLink`, `JobIngestRun`, `JobIngestIssue`, `JobMappingRule`, `IngestBlocklist`, `CompanyAlias`, `JobOutboundClick`, `ExternalApplication`, `JobReport`, `JobSourceDailyStat`.
- **`JobSourceKind`** for this scope: `WORKABLE_FEED`, `LEVER`, `ASHBY`, `ASHBY_PARTNER_FEED`, `SMARTRECRUITERS`, `GREENHOUSE`, `WORKDAY_SITEMAP`, `ICIMS_FEED`, `XML_FEED`, `JSONLD`, `PUSH_API`, `ADZUNA`, `JOOBLE`, `EDITORIAL`; plus `PERSONIO`, `BREEZY`, `BAMBOOHR`, `TEAMTAILOR` if D20, and `RECRUITEE`, `JAZZHR`, `ORACLE_RECRUITING` if D22–D23. The master's `FANTASTIC_JOBS` and `THEIRSTACK` kinds are dropped.
- **`JobSourceLegalBasis`**: `PUBLISHER_AGREEMENT`, `PARTNER_PROGRAMME`, `EMPLOYER_CONSENT`, `PUBLIC_CAREERS_API`, `OFFICIAL_NOTICE`.
- **Added for the engine console (21 Oct, §3.13–§3.18)**:
  - `JobRoute` (seeded R1–R6; defaults; state), with `JobSource.routeId`.
  - `JobSource.medium` (§3.3) and `JobSource.publishMode` (`AUTO_PUBLISH`, `REVIEW_FIRST`, `MANUAL`). `kind` stays as the adapter preset for named providers.
  - `JobSourceOperation`: one row per source and operation, holding on/off, mode, recurring schedule, run window, rate and quantity limits, and next run. `JobScheduledRun` holds one-time runs and re-runs.
  - The warehouse: `ExternalJobLink` keeps its raw and normalised payloads in every state and gains `HELD` and `REJECTED` states; `ExternalJobLinkVersion` holds one row per change.
  - `JobFieldPolicy` (which fields a route or source publishes), `JobDuplicateCluster`, `EmployerNotice` with `EmployerNoticeEvent`, and `IngestChangeEvent` (the change feed).
  - The engine state (`RUNNING`, `PAUSED`, `STOPPED`) sits in `SystemConfig` `ingest.global`.

The migration is additive, so the CD `migrate` job can run it before the new image rolls out. Making `CompanyProfile.userId` nullable needs the audit in master 1.1 (36 backend and 6 frontend references; both slug `isTaken` checks).

### 3.3 Connector contract

Every source implements master §6.2's `SourceConnector`: a config schema, capabilities (`snapshot: complete | delta | query`, `expirySignal: explicit | absence | none`, `fullDescription`, `multiBoard`, `clickUrlIsTracking`), and streaming `fetch`, with optional `listBoards` and `checkLiveness`. A new source is either a new adapter (a format nothing reads yet) or a new `JobSource` row on an existing adapter. Every Indeed-style XML feed, for example, is an `XML_FEED` row with its own field mapping.

**Mediums (owner's requirement, 21 Oct).** Each source records its **medium**: how its data is taken. The super-admin picks the medium when adding a source (§3.13). The named providers in the table after this one (Workable, Lever, Ashby and the others) are presets of these mediums, with their endpoints and mappings built in. The generic mediums take a field map, so the super-admin can add a new source on them without code; only a new protocol needs a new adapter.

| Medium           | How data arrives                                                                                                                              | Change and expiry signal                           | Added without code?          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------- |
| `JSON_API`       | Calls a JSON endpoint: URL template, auth (none, key, or OAuth client credentials), paging (page, offset or cursor), and a JSONPath field map | Absence for complete snapshots; mapped date fields | Yes                          |
| `XML_FEED`       | Reads an XML feed (Indeed-style, HR Open or custom) through an XPath field map                                                                | Absence; `expirationdate`                          | Yes                          |
| `RSS_ATOM`       | Reads an RSS or Atom feed with an item field map                                                                                              | Absence within the feed's window; `pubDate`        | Yes                          |
| `SITEMAP_JSONLD` | Walks a sitemap and reads each job page's schema.org `JobPosting` JSON-LD                                                                     | `lastmod`; `validThrough`; absence                 | Yes, per allow-listed domain |
| `PUSH_API`       | The sender posts jobs to Hire Adda (§6.2)                                                                                                     | Explicit create, update and close                  | Yes (issue a partner key)    |
| `FILE_IMPORT`    | A CSV, XLSX or JSON file uploaded in the console, or fetched from a URL on a schedule, through a column map                                   | Absence for complete files, or a status column     | Yes                          |
| `MANUAL`         | Jobs entered in the console: government notices, one-off listings                                                                             | Explicit last date                                 | Yes                          |

There is no HTML-scraping medium (D25). An employer's careers page is read through the structured source behind it: the ATS's public API or feed, a sitemap with JSON-LD, or a feed the employer sends. Every medium goes through the same outbound HTTP client (robots, crawler identity, per-host rate limits; task 1.2) and the same pipeline.

| Kind                                                      | Snapshot              | Expiry signal                      | Full description            | Multi-board   | Tracking click URL |
| --------------------------------------------------------- | --------------------- | ---------------------------------- | --------------------------- | ------------- | ------------------ |
| `WORKABLE_FEED`                                           | complete              | absence                            | yes                         | yes           | no                 |
| `LEVER`                                                   | complete              | absence                            | yes                         | yes           | no                 |
| `ASHBY`, `ASHBY_PARTNER_FEED`                             | complete              | absence                            | yes                         | yes           | no                 |
| `SMARTRECRUITERS`                                         | complete              | absence                            | yes (detail call)           | yes           | no                 |
| `GREENHOUSE`                                              | complete              | absence; deadline when set         | yes                         | yes           | no                 |
| `WORKDAY_SITEMAP`                                         | complete              | absence; `validThrough` when set   | yes (JSON-LD)               | yes           | no                 |
| `ICIMS_FEED`, `XML_FEED` (employer, Zoho, SuccessFactors) | complete              | absence; `expirationdate` when set | per feed                    | no            | no                 |
| `XML_FEED` (aggregators)                                  | complete              | absence                            | per contract; often snippet | no            | **yes**            |
| `JSONLD`                                                  | complete per page set | absence; `validThrough`            | yes                         | yes (domains) | no                 |
| `PUSH_API`                                                | delta                 | explicit close                     | per partner                 | no            | no                 |
| `ADZUNA`, `JOOBLE`                                        | query                 | none (absence unsafe)              | snippet                     | no            | **yes**            |
| `EDITORIAL`                                               | manual                | explicit last date                 | facts only                  | no            | no                 |

A `query`-snapshot source can never close jobs by absence; it relies on TTL and liveness instead (master §6.4).

### 3.4 Pipeline

As master §6.3, with the warehouse, publish and notify stages the owner's model adds: **fetch** (streaming, conditional GET, robots, per-host rate limit, size cap) → **parse** (streaming XML or JSON; cheap country and category filters counted, not stored) → **normalise** (titles; gazetteer location mapping; salary and experience parsing that never guesses; enum mapping rules; HTML sanitising; PII scrub) → **enrich** (skills, company resolution, logo re-hosting only when allowed) → **warehouse** (each item becomes or updates its `ExternalJobLink` record, keeping the raw and normalised payloads and a version for each change; §3.14) → **validate** (title, company, location, HTTPS apply URL not deny-listed, age ≤ `maxAgeDays`, India; aggregator items must name their original source) → **dedupe** (within a source by external ID; across sources and against native jobs by fingerprint, canonical apply URL and simhash; §3.16) → **moderate** (non-throwing moderation, India scam rules; quarantine or reject) → **publish** (the publish mode decides whether the record goes live now or waits for the super-admin; then caps, the field publish policy, content hash and locked fields; §3.14) → **index** (no step of its own: each `JobPost` write leaves a database note and the live search sync indexes the job within seconds, `backend/src/services/search-sync.ts`) → **reconcile** after complete runs (absence counting, close rule, mass-drop guard, reopen, TTL, staleness fuse) → **notify** (each automatic change to a live job goes to the super-admin's change feed and notifications; §3.15) → **fan-out** per the side-effect policy (§3.6).

### 3.5 Dates: "listed" versus "posted"

`3823e46c` introduced `JobPost.publishedAt`, the moment a job first went live on Hire Adda. External jobs need a second date, because the law and Google require the **real** original posting date (L9) while alerts must still fire for jobs that are new **to Hire Adda**.

| Purpose                                                                       | Native jobs   | External jobs                                                          |
| ----------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------- |
| "Posted …" label, "New" badge, compare view, feeds, JSON-LD `datePosted`      | `publishedAt` | `sourcePostedAt` (fall back to `publishedAt` if the source gives none) |
| Search freshness boost, "Posted within" filter and facet, "newest" sort       | `publishedAt` | `sourcePostedAt`                                                       |
| Job alerts' "new since last run", saved-search badge, followed-company digest | `publishedAt` | `publishedAt` (= first listed on Hire Adda)                            |
| Sitemap `lastmod`                                                             | `updatedAt`   | `updatedAt`                                                            |

Implementation (in task 1.9 and 1.10):

- The search document gains `postedAt` = `sourcePostedAt ?? publishedAt ?? createdAt`. The freshness gauss, the posted-date range filter and facet, and the date sort move from `publishedAt` to `postedAt`. Alerts keep querying `publishedAt`. This is a mapping change, so the index lifecycle rebuilds the jobs index automatically on deploy.
- `frontend/src/lib/utils.ts:49` (`jobPostedAt`) prefers `sourcePostedAt`.
- The persist path sets `publishedAt` when an external job is first admitted as `ACTIVE`, never when it is staged or quarantined.

### 3.6 Side-effect policy

External jobs must not trigger anything that native posting triggers (master §6.7). The persist path:

- writes `JobPost` and `ExternalJobLink` directly, never through `jobService.createJob`;
- publishes **no** `JOB_POSTED` Kafka event, so the consumer (`backend/src/kafka/consumer.ts:136`) never queues `match-candidates` for them and no candidate gets a per-job match message (D9);
- sends nothing to employers: unclaimed companies have no user, and claimed ones see synced jobs read-only;
- emits one Kafka run-summary per ingest run, not per job;
- excludes external jobs from `findMatchingJobs` and the employer-side candidate matching; candidates meet them in job alerts, the weekly recommendation digest and search, all of which are digests.

### 3.7 Employer notice, opt-out and consent

Needed by R1 and R6, which run without a licence. **Employers are listed until they opt out (D29, 23 Oct).** Board states: `CANDIDATE` → (admin approves) → `ACTIVE`, with the notice sent once the first job is live (changed 2 Nov 2026: its link needs a company page to open, and a board that lists nothing sends none); or `OPTED_OUT` at any point; `DEAD` when the board disappears. A route or source can set a notice period (`boards.noticePeriodDays`, 0 by default); the board then waits in `NOTICE_PERIOD` from the send until it ends.

- **Recipient**: the employer's published careers or HR contact; otherwise `careers@{primaryDomain}`. Bounces are tracked, and the super-admin is told to confirm another contact; a board in a notice period waits for it.
- **Content** (_counsel_ wording): that the jobs are listed and how (source label, apply link to the employer's site, can appear in search engines, a company page with reviews); a one-click **opt-out** link (signed token); a one-click **consent** link that switches the board to `EMPLOYER_CONSENT`: full descriptions with JobPosting markup (the ingest worker updates its live jobs).
- **Opt-out**: takes effect within 24 hours; purges the board's jobs (404, IndexNow deletion, descriptions dropped), hides the employer's unclaimed company page (404, out of search engines and the directory) and deletes its logo and cover, stops the employer's other boards unless it connected them itself, and adds an `EMPLOYER_OPT_OUT` blocklist entry for the company domain, or its name when it has none, across every source. An opt-out without a board (the `/bot` form from the employer's own domain, or a request the super-admin actions with the companies it means) does the same for every board and unclaimed company on the domain.
- **Public channels**: `/bot` explains the crawler and has an opt-out form; `/employers/feeds` documents inbound feeds and the push API.
- **Volume**: notices go out as boards' first jobs go live, at most 6 a minute; the template must be counsel-approved before the first board is.
- **Records**: every notice is an `EmployerNotice` (board, company, recipient, template version, and when it was sent, delivered, bounced, opted out of or consented to) with an `EmployerNoticeEvent` log. Resends, contact changes and manual decisions are new events.
- **Employer notices page** (super-admin, §3.10): every board's notice, opt-out and consent status in one list, filterable by status, route, source and company. On each row, the super-admin can:
  - preview the email exactly as it was sent;
  - resend it, or change the contact and resend;
  - record a manual opt-out or opt-in, with a reason and the evidence (for example a forwarded email);
  - extend or cut short the notice period;
  - act in bulk: resend, or export.

  Opt-outs and consents that arrive through the `/bot` form, the email links or the `takedown@` mailbox all land here, with the 24-hour opt-out SLA timer.

- **The notice email template** is a system template in the existing email template store (`EmailTemplate` with versions, preview and lint; `backend/src/routes/super-admin-email.routes.ts:130-182`), linked from the Employer notices page.
  - The super-admin can see it there, rendered for any board.
  - Only the super-admin can edit it, and every edit creates a new version.
  - A version is used for sending only after it is marked counsel-approved, and each notice records which version it went out with.

### 3.8 Search, SEO and pages

- **Ranking**: native jobs first; external jobs weighted 0.6 by default, per source in super-admin (D5). Weekly audit: native jobs stay on page 1 for searches matching their own title and city (≥ 95%).
- **Indexing (D29)**: an external job that passes the quality gate is indexed when it is published, like an employer's own, within each source's and the global daily quota of new indexable pages; jobs over the quota wait for the daily promotion (task 2.9). Indexing pauses while the sampled dead-link rate is 3% or more (once there are 100 samples in 14 days) or Search Console reports a manual action, and the super-admin can switch it off (Settings → Search engines).
- **JSON-LD**: only for `INDEX_MARKUP` jobs; `directApply: false`; real `datePosted`; `validThrough` when known; no markup for snippet-only items or fee-charging government notices.
- **Removal**: closing or purging a job sends an IndexNow deletion in the next batch.
- **Landing and company pages**: landing pages with fewer than 5 jobs are `noindex`; unclaimed company pages are indexed and in the sitemap and directory until the employer opts out (D29, task 1.20).

### 3.9 Apply flow and outbound clicks

- Every external "Apply" goes to `/go/job/{id}`, which logs a `JobOutboundClick`, checks the job's state, and redirects with 302. A job Hire Adda knows is closed shows a "this job has closed" page with similar jobs instead of redirecting (target: 100% of known-closed clicks intercepted).
- Tracking URLs from aggregators are redirected to, never fetched server-side, which would generate fake paid clicks.
- Bots are filtered from click counts. Guests need no login (D4).
- An "Applied elsewhere?" prompt on return records `ExternalApplication` (Phase 2, task 2.8).

### 3.10 Super-admin control centre

**Its own sidebar group (owner's requirement).** The engine gets a new top-level group, **External Jobs**, in the admin console sidebar (`frontend/src/components/layout/Sidebar.tsx`, alongside WhatsApp and Email), rather than master §9.1's sub-group inside Content & Moderation.

- Pages live under `/super-admin/external-jobs/*`, behind an `external_jobs` permission domain (master §9.16's `job_sources` keys, renamed and extended for the pages below), with MFA and audit.
- Each page appears only to admins who hold its permission. The master switch, hide-all, purge and credential edits are super-admin only.

| Page                  | Route                        | What it does                                                                                                                                                  | Spec                     |
| --------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Overview              | `/super-admin/external-jobs` | Engine state with start, pause, resume and stop; KPIs; a health light per route and source; today's runs; queues needing attention                            | §3.13, master §9.1       |
| Routes                | `/routes`, `/routes/[id]`    | Seeded R1–R6 and any route the super-admin adds; route defaults; pause and resume a route and everything under it                                             | §3.13                    |
| Sources               | `/sources`, `/sources/[id]`  | Add (pick the route and medium), edit, remove, pause, resume, test, dry run, run now; every policy tab of master §9.1; boards with approval and notice status | §3.13, master §9.1–§9.11 |
| Schedules             | `/schedules`                 | Every operation of every source on one calendar: recurring and one-time runs, run windows, rate and quantity limits, next run; re-run a failed run            | §3.13                    |
| Runs and logs         | `/runs`, `/runs/[id]`        | Run history, issues by code, retries; confirm or ignore a suspect run                                                                                         | master §9.15             |
| Warehouse             | `/warehouse`                 | Every fetched record (new, updated, removed, published, held, rejected) with its versions; publish, hold, edit, choose fields; bulk operations on everything  | §3.14                    |
| Review                | `/review`                    | Quarantine, unmapped values, company matches                                                                                                                  | master §9.13             |
| Duplicates            | `/duplicates`                | Duplicate clusters: swap the canonical copy, split, merge, "not a duplicate"                                                                                  | §3.16                    |
| Live jobs             | `/jobs`                      | Published external jobs: hide, pin, lock, override, re-check, blocklist; bulk                                                                                 | master §9.12             |
| Change feed           | `/changes`                   | Automatic updates to live jobs, newest first; revert, lock or hide from each entry                                                                            | §3.15                    |
| Employer notices      | `/notices`                   | Notice, opt-out and consent status per board; resend; manual opt-in and opt-out; the notice email template                                                    | §3.7                     |
| Companies             | `/companies`                 | Auto-created company profiles: merge, aliases, hide; registrations that match one                                                                             | §3.18                    |
| Rules                 | `/rules`                     | Mapping rules, filters, blocklists                                                                                                                            | master §9.5–§9.6         |
| Reports and takedowns | `/reports`                   | Job reports and takedowns with SLA timers                                                                                                                     | master §9.13             |
| Analytics             | `/analytics`                 | The full analytics page                                                                                                                                       | §3.17                    |
| Settings              | `/settings`                  | Global caps, ranking, SEO ramp, quiet hours, notification preferences, defaults for new routes and sources                                                    | master §9.1              |

**What ships when.**

- **Phase 1, for go-live** (tasks 1.12 and 1.23–1.31): Overview, Routes, Sources, Schedules, Runs, Warehouse, Review, Duplicates, Live jobs, Change feed, Employer notices, Reports, and Rules with a minimal mapping editor (the top unmapped values, and a seeded rule set shipped as a migration).
- **Phase 2**: task 2.7 completes the policy editors with previews (mapping, ranking and surfaces), plus Companies and Settings in full. The full Analytics page is task 2.17.

### 3.11 Quality and trust

- **Dedupe** across sources and against native jobs; the native copy always wins (§3.16).
- **Scam rules** for Indian job-scam patterns: any fee or deposit asked of the candidate rejects the job; WhatsApp-only contact, implausible pay and similar signals quarantine it (master §10.2).
- **Minimum content**: jobs below the description and field minimums are not admitted (master §10.5).
- **Dead links**: a sampler checks a share of active direct-employer URLs daily (task 1.21), then a scheduled liveness checker (2.6). Candidate "Report this job" with verified-account counting and rate limits; enough reports auto-hide a job pending review.
- **Takedowns**: a rights-holder or employer request is actioned within 3 hours (D18 names the owner).

### 3.12 Observability and service levels

Metrics per source (`job_ingest_items_total`, `job_ingest_active_jobs`, run durations, reject codes), alerts for SLA-at-risk, quarantine backlog, global outage and notification volume, and a Grafana dashboard (task 1.13). Targets: hourly sources listed and removed within 75 minutes (p95) of the change at the source; bulk feeds within one polling cycle plus 15 minutes; government notices expire at 23:59 IST on the official last date.

### 3.13 Engine controls: routes, sources, operations and schedules

**Routes (`JobRoute`).**

- R1–R6 are seeded with the legal basis, defaults and sources of §4–§9.
- The super-admin can add a route and set its defaults for the sources under it: legal basis, publish mode, schedules, caps, surfaces and SEO mode. Routes can be edited, and removed once they have no sources. A route whose sources still have live jobs must have those sources purged or moved first.
- **Pause and resume a whole route.** Every source, board and operation under it stops at the next dispatch. Jobs stay live until the staleness fuse soft-hides them, as with a source pause (master §9.14). Resume restarts the schedules.

**Sources (`JobSource`).**

- **Add** a source under any route. The super-admin:
  - picks the medium (§3.3);
  - fills in the connection: endpoint, credentials, and the field map for a generic medium;
  - records the legal basis and licence, which are required. The form refuses hosts on the job-board deny-list (L2);
  - sets the policies.

  Then **test the connection** and **dry run** before the first live run. The source takes its route's publish mode (D28).

- **Remove** a source once it is paused, choosing whether to purge its jobs or let them expire.
- **Pause, resume, hide and purge** work as in master §9.14, and now also apply per route and per operation.

**Operations.** Each source runs up to five operations, each with its own `JobSourceOperation` row:

| Operation      | What it does                                                                                                                             | Default                                                                |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `DISCOVER`     | Finds new boards on a multi-board provider (R1), or new feeds from a partner                                                             | Weekly for multi-board sources; off otherwise                          |
| `FETCH_NEW`    | Adds jobs the warehouse has not seen                                                                                                     | Hourly for boards; each feed's own cadence                             |
| `REFRESH`      | Re-reads known jobs and applies their changes (§3.15)                                                                                    | Part of `FETCH_NEW` for complete snapshots; separate for query sources |
| `CHECK_EXPIRY` | Closes jobs by absence, TTL, deadline or liveness check                                                                                  | After each complete run; liveness daily                                |
| `REMOVE`       | Removes jobs the source withdrew, or that an opt-out or a lapsed licence covers: closes them, then purges them on the retention schedule | On the event, plus a daily sweep                                       |

For each operation the super-admin sets:

- **On or off**, and the **mode**: `AUTO` (runs on its schedule) or `MANUAL` (runs only when someone presses Run).
- **Schedule**: either recurring (an interval, or a cron expression in IST) or **one-time** (a date and time, stored as a `JobScheduledRun`). Optionally a run window, and a "pause until" date.
- **Rate**: requests per minute per host, and how many boards run in parallel. The HTTP client's per-host limits and robots rules still cap it.
- **Quantity**: maximum items per run and per day, on top of the source caps (master §9.4).
- **Re-run**: re-run a failed or partial run from its run page, or schedule the re-run. Transient errors retry with backoff automatically.
- **On resume**: whether missed runs collapse into one immediate run (the default) or are skipped.

**Publish modes: automatic or manual.** Set per route and overridable per source:

- `AUTO_PUBLISH`: records that pass moderation go live, subject to the caps.
- `REVIEW_FIRST`: records wait in the warehouse until the super-admin publishes them, singly or in bulk.
- `MANUAL`: nothing runs on a schedule; the super-admin runs operations by hand and publishes from the warehouse.

Changes to jobs that are already live apply automatically in every mode (D26, §3.15).

**Quantity, quality and governance** are set per route as defaults, and a source can tighten them but never loosen a licence restriction:

- **Quantity**: caps (master §9.4) and the per-run limits above.
- **Quality**: filters, minimum content and a minimum quality score to publish (master §9.5, §10.5).
- **Governance**: licence permissions, the field publish policy (§3.14), PII scrubbing and retention (§1, §3.14).

**Engine state.** `SystemConfig` `ingest.global.state`, set from the Overview page:

- **`RUNNING`**: normal operation.
- **`PAUSED`**: the dispatcher starts nothing new, and runs in progress finish. Live jobs stay live until their staleness fuse soft-hides them. **Resume** applies each operation's missed-run rule.
- **`STOPPED`**: runs in progress are cancelled at the next batch boundary and nothing starts. Live jobs stay up unless the super-admin also presses **Hide all external jobs** (master §9.14). The super-admin restarts the engine from Overview.

The Firebase code flag and scaling `ingest-worker` to zero (master §9.14) remain as the engineering-level switches.

### 3.14 Data warehouse

Every item a medium fetches becomes, or updates, a warehouse record before anything is published. The record is the master's `ExternalJobLink`, extended:

- It keeps the latest raw item and the normalised job in every state, not only while staged. The master dropped `stagedPayload` after 14 days; retention is now as below.
- **`ExternalJobLinkVersion`** stores one row per change:
  - what arrived: new, updated, or removed at the source;
  - the field-level diff;
  - the run;
  - what the engine did with it: published, applied to the live job, held or rejected.
- **States**: the master's `STAGED`, `QUARANTINED`, `ACTIVE` (published), `HIDDEN_TEMP`, `DUPLICATE`, `SUPPRESSED`, `CLOSED` and `PURGED`, plus two new ones:
  - **`HELD`**: the super-admin chose not to publish for now;
  - **`REJECTED`**: never publish. This is remembered, so later runs don't bring the record back.

**On the Warehouse page the super-admin can:**

- **Browse and filter** every record by route, source, board, company, city, category, state, change type (new, updated, removed), date, quality and duplicate status.
- **Open a record**: its raw item, its normalised job, the version history with diffs, the moderation and dedupe decisions, and the live job if published.
- **Publish, hold, reject or restore.** Any field can be edited before publishing; edited fields are locked, so syncs never overwrite them.
- **Choose what goes into the post.** The field publish policy (`JobFieldPolicy`) per route or source decides which fields appear on the public job, within what the licence permits: for example the full description or a snippet with a link, salary, logo, skills and experience. A single record can override the policy.
- **Bulk operations** on any selection, or on everything matching a filter, using the email module's select-all-across-filter model:
  - publish, hold or reject;
  - edit a field;
  - re-run moderation, or re-check liveness;
  - move records to a different company;
  - close, or purge;
  - export to CSV or XLSX.

  Large selections run as background jobs with progress, like the email module's bulk queue.

**Publishing** creates or updates the `JobPost` through the ingest persist path (§3.6), applies the field policy, and auto-creates the company if needed (§3.18). Caps still apply (master §9.4): records over a cap stay `STAGED` and are re-evaluated every hour.

**Retention.** Raw items are dropped 30 days after a record is rejected or purged, and 30 days after a job closes (D16). The record itself and its version summaries stay, for analytics and the opt-out blocklist. Records from an opted-out board are purged at once.

### 3.15 Automatic updates and super-admin notifications

Updates apply without approval (D26). When a refresh or a complete run finds a change to a live job, the persist path writes it straight away, unless the field is locked. Each applied change is recorded as an `IngestChangeEvent`: the job, the source, the fields changed with their before and after values, and the run. These events drive:

- **The change feed** (`/super-admin/external-jobs/changes`): every automatic change, newest first, filterable by route, source, company and kind of change (title, salary, location, description, expiry, closed, reopened). Each entry offers:
  - **Revert**: restores the previous values and locks those fields;
  - **Lock**: keeps the new values and stops future syncs changing them;
  - **Hide**, and **Open job**.
- **Notifications**:
  - an in-app notification to super-admins for notable changes: a title, salary, location or company changed; a job reopened; a source closing more than its usual share in one run. These are batched, so a busy run sends one notification rather than hundreds;
  - a daily email digest of all automatic changes, grouped by route and source.

  Each super-admin chooses in Settings which kinds of change notify them.

- **Unusual runs are held.** A run that would change or close more than a set share of a source's live jobs is marked `SUSPECT` (master §6.4) and applies only after a super-admin confirms it. This is the one exception to applying without approval: it catches a broken feed or mapping before it rewrites hundreds of jobs.

### 3.16 Deduplication

Only one copy of a job is ever public (master §10.1). The checks run in the pipeline's dedupe stage, before publishing:

| Check               | Key                                                                                                                                | Strength             |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Within a source     | `(sourceId, externalId)`, unique                                                                                                   | Exact                |
| ATS identity        | `(ats, board, jobId)` parsed from the apply or source URL, for example `jobs.lever.co/{site}/{id}`                                 | Exact across sources |
| Canonical apply URL | Host lower-cased; tracking parameters and the trailing slash removed                                                               | Strong               |
| Fingerprint         | Resolved company + normalised title + canonical city, with posting dates within ±14 days                                           | Medium               |
| Near-duplicate      | Description simhash within Hamming distance 3, same company                                                                        | Medium               |
| Template spam       | The same simhash across more than 5 different companies                                                                            | Quarantine           |
| Against native jobs | An external job whose company is a registered employer's is suppressed; a native consultancy job that matches an external one wins | Policy               |

**Which copy wins**, highest first:

1. Native job.
2. Employer-consented feed or push.
3. ATS partner feed.
4. ATS public endpoint.
5. Careers-site connector.
6. Aggregator.

Ties go to the longer description, then the earlier first sighting. Losing copies become `DUPLICATE`. If the winner closes while a losing copy is still live, the losing copy is promoted automatically.

**Clusters and review.** Duplicates are grouped into a `JobDuplicateCluster`: the canonical record, its members, the check that matched, and a confidence score.

- Exact matches are resolved automatically.
- Medium-strength matches are applied, and listed for review.
- On the Duplicates page the super-admin can swap the canonical copy, split a cluster, merge two clusters, or mark a pair "not a duplicate". That decision is remembered by fingerprint, so the pair is never clustered again.

Each source's duplicate rate appears in Analytics (§3.17).

### 3.17 Analytics

A full analytics page at `/super-admin/external-jobs/analytics`, built on the nightly `JobSourceDailyStat` rollups (task 2.13) plus live counters for today.

- **Filters on every view**: date range, route, source, board, medium, city and category.
- **Comparison** against the previous period.
- **Export** to CSV or XLSX.
- **A weekly report**, which can be emailed to super-admins.

| Section                  | What it shows                                                                                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine overview          | Live external jobs (total, by route and by source, over time); jobs added, updated, closed and purged per day; the external share of all live jobs; engine uptime and pauses |
| Pipeline funnel          | Fetched → parsed → normalised → validated → deduplicated → moderated → published, with drop-offs and reject reasons by code, per source                                      |
| Freshness and timeliness | List and remove lag (p50 and p95) against the §3.12 targets; average age of live jobs; stale and soft-hidden counts                                                          |
| Runs and mediums         | Runs per source and operation; success, partial, suspect and failure rates; durations; items per run; HTTP errors and circuit openings; late or skipped runs                 |
| Warehouse                | Records by state; the held and review-first backlog and its age; publish and reject decisions                                                                                |
| Quality and trust        | Quality-score distribution; quarantine volume and outcomes; scam-rule hits; dead-link rate; reports and takedown SLA performance                                             |
| Deduplication            | Duplicate rate per source; cluster counts; which sources win most; reviewer overrides                                                                                        |
| Employer notices         | Notices sent, delivered and bounced; opt-out and consent rates; time to consent; boards in each status                                                                       |
| Candidate engagement     | Views, apply clicks, click-through, unique clickers, saves, "applied elsewhere" answers, alerts and digests that included external jobs; external compared with native       |
| Companies                | Company profiles created; jobs per company; registrations that matched one                                                                                                   |
| Revenue and cost         | Valid paid clicks and estimated revenue per aggregator (CPC); any fetch cost a source charges                                                                                |
| Breakdowns               | City, category, experience band and job type; top companies and titles                                                                                                       |

### 3.18 Company profiles for external jobs

When a record is published and its company does not resolve to an existing profile, the engine creates one (master §7.4).

- **Resolution comes first**, in this order: an existing alias for the board or company; the employer's registrable domain from its careers or apply URL; an exact match on the normalised name. Fuzzy matches go to the Review page instead of creating a profile.
- **Creation**: `CompanyProfile {origin: EXTERNAL, claimStatus: UNCLAIMED, userId: null}` with the name and domain, plus whatever the source provides and its licence allows: logo (re-hosted), website, industry, size and headquarters city. The slug comes from `buildCompanySlug`, and aliases are recorded so later jobs attach to the same profile.
  - _Status (29 Oct 2026):_ logos and covers are built (`ingest/companies/branding.ts`; runbook "Logos and covers"). The logo comes from the job's data, Workable's account API or the job page's JobPosting JSON-LD (`hiringOrganization.logo`), only where `allowLogo` and the field policy allow it. `allowLogo` is now on by default for public ATS, careers-site and partner sources (owner decision). Covers are generated from the logo's colours, never copied. `externalBranding` records the provenance; opt-outs clear both images.
  - _Status (1 Nov 2026):_ when none of that gives a logo, the employer's own website does (D32; `ingest/companies/website-logo.ts`). It looks at the home page on https, with and without www, then at the website the careers stack names and a careers site on the employer's own host. Companies without a logo from before this are looked up by the hourly upkeep, and their generated covers follow the new logo's colours. It can't always succeed: sites that refuse crawlers or offer no usable image stay without a logo, and the company's page says why.
- **Display**: the company page lists the company's external jobs with an "Unclaimed" note.
  - It is indexed and listed in the directory and the sitemaps, like any company page, until the employer opts out, which hides it (D29).
  - It is excluded from the vendor board. In the featured companies it comes after employers on Hire Adda, unless the homepage mode is mixed. (Until 25 October 2026 it was also left out of the homepage company count, then labelled "Verified companies"; the owner moved that count to every company the directory lists, unclaimed ones included, labelled "Companies".)
  - It takes reviews as any company page does; the setting can hold them for moderation or turn them off (master §7.4).
- **No user, so no notifications.** An unclaimed company has no user, so no employer email, nudge or digest is ever sent to it.
- **Registered employers**: a job whose company resolves to a registered employer's company is suppressed and recorded as a sales lead (master §7.4). It attaches to that company only if the employer opts in.
- **Claims are a future scope (D27).** Phase 1 still has to keep registration working once unclaimed profiles exist:
  - the slug-collision fix (task 1.1);
  - at onboarding, a company that matches on domain or name is flagged to the super-admin rather than starting a claim;
  - the super-admin can merge the unclaimed profile into the employer's own from the Companies page, moving its aliases, boards and follows (task 1.16).

  The public "Claim this page" flow and self-serve claims move to the future company claim scope.

---

## 4. R1 — Employer ATS boards through public careers APIs

### 4.0 Common to every R1 source

- **Legal basis** `PUBLIC_CAREERS_API`: no licence; the vendors built these APIs for the customer's own careers page (master §3.1). Every board runs under these restrictions: the notice with one-click opt-out when it is listed (§3.7, D29); full text or snippet-plus-link as counsel's opinion decides (D13), and JobPosting markup only with the full text; no Cloud Talent or partner webhooks without consent; apply URLs never altered where the source forbids it.
- **Unit of work**: one `JobSourceBoard` per employer account on the ATS, polled on its own cadence (default hourly; minimum 30 minutes).
- **Expiry**: by absence. A job missing from two consecutive complete runs closes; a run that suddenly drops more than the mass-drop threshold is marked `SUSPECT` and closes nothing (master §6.4).
- **Filters**: country India (or remote-India), `maxAgeDays` 45, the employer's opt-out status.
- **Consent upgrade**: a board whose employer consents becomes `EMPLOYER_CONSENT` and may be indexed; nothing else changes technically.

### 4.1 Workable

| Item                  | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoints             | Per account: `GET https://apply.workable.com/api/v1/widget/accounts/{slug}` (unauthenticated JSON) (C). Global feed: `https://www.workable.com/boards/workable.xml` (C; 661 MB, no change signal)                                                                                                                                                                                                                                                                                                              |
| Use of each           | The per-account JSON is the live source, polled hourly per board. The global XML is fetched **once a day off-peak** and used only to **discover** India accounts and reconcile; its whole-feed use is unlicensed                                                                                                                                                                                                                                                                                               |
| Volume                | 3,103 India jobs from 284 companies (C, own count); only 1,129 posted within 60 days, some dating back to 2021, so `maxAgeDays` matters                                                                                                                                                                                                                                                                                                                                                                        |
| Apply                 | Job URL on `apply.workable.com`, never altered (C)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Licensed upgrade (R2) | Workable's job-board integration programme (§5.1)                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Parsing note          | Stream the XML with `saxes`; about 98% of it is outside India and is filtered at parse time                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Transfer (census, C)  | Now ~860 MB, served at ~300 KB/s uncompressed, no `Range` support, 429 after a few quick requests. Compressed (`br`, chunked) it ended cleanly at ~100 MB with no error; parsed inline next to other work it was cut at 28 MB. So the connector downloads it to disk on its own connection (`Accept-Encoding: identity`, ~45 min, off-peak), checks the bytes against `Content-Length` and the closing `</source>`, then parses the file. Job URLs are `/j/{code}`; one 301 gives the `/{account}/` board name |

### 4.2 Lever

| Item                  | Detail                                                                             |
| --------------------- | ---------------------------------------------------------------------------------- |
| Endpoint              | `GET https://api.lever.co/v0/postings/{site}?mode=json` (also `mode=xml`) (C)      |
| Gives                 | Full description, `createdAt`, `applyUrl`, categories (location, team, commitment) |
| Volume                | 2k–8k India (I); measured: Paytm 162, Meesho 59 (C)                                |
| Apply                 | `applyUrl` → Lever-hosted apply                                                    |
| Licensed upgrade (R2) | Lever's job-board partner list, applied for through Lever's form (§5.1)            |

### 4.3 Ashby

| Item                  | Detail                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| Endpoint              | `GET https://api.ashbyhq.com/posting-api/job-board/{jobBoardName}?includeCompensation=true` (C)    |
| Gives                 | Full description, location, employment type, `publishedAt`, compensation when included, `applyUrl` |
| Volume                | 0.5k–3k India (I); measured: Sarvam 59 (C)                                                         |
| Apply                 | `applyUrl` → Ashby                                                                                 |
| Licensed upgrade (R2) | Dedicated partner job feeds, hourly, customer opt-in (`ASHBY_PARTNER_FEED`) (§5.1)                 |

### 4.4 SmartRecruiters — moved to R2 by the census

**Census finding (21 Oct 2026, C): `api.smartrecruiters.com/robots.txt` admits only LinkedInBot** (`User-agent: LinkedInBot Allow: /v1/companies/`, then `User-agent: * Disallow: /`). Under rule L1 HireAddaBot may not use the Posting API, so SmartRecruiters is no longer an R1 public-API source. It moves to R2: apply to SmartRecruiters' partner (marketplace) programme in week 1 (§13), and take any consenting employer's jobs through its careers-site feed, the push API or "Connect your ATS". The connector below is built when one of those is in place; the census counts employers seen on SmartRecruiters to size it.

| Item      | Detail                                                                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoints | List: `GET https://api.smartrecruiters.com/v1/companies/{companyIdentifier}/postings?country=in&limit=100&offset=…` (C). Detail (job ad text): `GET …/postings/{postingId}` (C) |
| Gives     | Posting metadata on the list call; the job ad on the detail call; `releasedDate`                                                                                                |
| Volume    | 5k–20k India (I); measured: Bosch 550, Swiggy 167 (C, before the robots check)                                                                                                  |
| Apply     | Posting URL → SmartRecruiters apply                                                                                                                                             |
| Gate      | Partner approval or employer consent; never against robots.txt                                                                                                                  |

### 4.5 Greenhouse (Phase 2)

| Item         | Detail                                                                                                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Endpoint     | `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true` (C)                                                                                                           |
| Gives        | Full description, `first_published`, `updated_at`, `application_deadline` when set, `absolute_url`                                                                                             |
| Volume       | 5k–15k India (I); about 2.7% of a 200-board sample is India (C)                                                                                                                                |
| Precondition | **Ask Greenhouse first**: a request not to republish "in a way that competes" is reported (R). Apply to its integration-partner programme in week 1; build the connector only after its answer |

### 4.6 Workday careers sites (Phase 3, D7)

| Item                      | Detail                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Method                    | Read the careers site's robots-allowed sitemap, then the schema.org `JobPosting` JSON-LD on each job page. Typical sitemap: `https://{tenant}.{wdN}.myworkdayjobs.com/{site}/siteMap.xml` (I)                                                                                                                                                                                                                                                                                                                                                                                     |
| Never                     | The undocumented CXS JSON API. Workday's site terms list "the Workday APIs" among its Sites and ban scraping them (C)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Gate                      | **Employer consent per tenant, and counsel's clearance** of whether the terms reach a customer's careers pages (clause (b), _counsel_). Without both, no Workday board is created. **Since D30 (28 Oct):** listed by default without consent; counsel's clearance is still needed before any run                                                                                                                                                                                                                                                                                  |
| Volume                    | 30k–150k India (I); measured: PwC 3,873 (C). The largest single pool                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Freshness                 | JSON-LD `datePosted` and `validThrough`; expiry by absence from the sitemap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Sitemap limit (census, C) | A careers site's `siteMap.xml` lists only its **newest 100 jobs and has no `lastmod`**; the job's location is the URL segment after `/job/`. So the sitemap is a daily window, not a snapshot: the reader takes each day's 100, reads their JSON-LD, and treats a job as closed only when its own page says so (JSON-LD gone, 404 or `validThrough` passed), never by absence. A site posting more than ~100 jobs between reads loses some; a consenting employer's feed has no such gap. Workday also answers 429 quickly, so tenants are paced at one request every few seconds |
| Shared code               | The same JSON-LD extractor as §9.2's careers-site crawler (`backend/src/ingest/extract/jobposting-jsonld.ts`, written for the census)                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### 4.7 Board discovery and the week-1 census (task 0.14, then 1.8)

The plan depends on how many India jobs R1 actually reaches. The census runs in week 1:

1. **Seed list of about 2,000 Indian employers**: NSE 500, GCC lists, funded-startup lists, and the 284 Workable companies.
2. **Probe** each for Lever, Ashby, SmartRecruiters (robots.txt allowing; it doesn't) and Greenhouse slugs (company-name variants against each API), and fingerprint careers pages for the ATS behind them (including Workday tenants, Personio, Breezy, BambooHR and Teamtailor for D20).
3. **Count** India jobs posted within 45 days per source.
4. **Result** by the end of week 1; go/no-go on the 5,000-job threshold by the end of week 2. If the census finds fewer than 5,000, the options are: lower the go-live threshold, bring R2 and R3 forward, or add R6 connectors earlier.

#### Census result (run 21–22 October 2026, from the owner's PC)

Tooling: `backend/src/scripts/census/`. Full report: `external-jobs-census/REPORT.md`; raw data (seeds, fingerprints, every board probed) in `external-jobs-census/data/`. Every request identified itself as `HireAddaBot/1.0 (+https://hireadda.in/bot)`, honoured robots.txt and was paced per host; nothing was scraped. "Fresh" means first posted within 45 days.

**What it covered.** 6,443 seed employers: all 2,606 NSE-listed companies plus 33 Wikipedia list articles (Indian lists, and large-cap, technology, multinational and capability-centre lists for global employers hiring in India): 3,329 Indian and 3,114 global, 3,620 with a known website. 3,620 careers sites fingerprinted: 2,575 read, 725 unreachable (308 of them a bot wall on robots.txt, 126 timeouts, ~80 TLS faults, 39 dead domains), 121 challenge pages left alone, 41 robots.txt refusals; 586 link to an ATS board. 39,973 board-name guesses against Lever, Greenhouse, Ashby, Personio and Breezy found 528 boards; 934 boards in all were probed.

| Source                                                    | Phase / gate                      |                           Boards read | With India jobs |    India jobs |            Fresh (≤ 45 d) |
| --------------------------------------------------------- | --------------------------------- | ------------------------------------: | --------------: | ------------: | ------------------------: |
| Lever                                                     | 1 (R1)                            |                                    56 |              12 |           334 |                       125 |
| Ashby                                                     | 1 (R1)                            |                                   139 |              19 |           104 |                        42 |
| Workable (global feed)                                    | 1 (R1)                            |                       not re-measured |               — | 3,103 (6 Oct) | 1,129 within 60 d (6 Oct) |
| Greenhouse                                                | 2 (ask first)                     |                                   236 |              54 |           945 |                       436 |
| Workday (sitemap sample: each site's newest 100, undated) | 3 (D7: consent + counsel)         |                                   255 |              98 |       ≥ 2,508 |                   undated |
| Personio · Breezy · Teamtailor                            | 2 (D20)                           |                          32 · 132 · 6 |       0 · 1 · 0 |     0 · 2 · 0 |                         0 |
| BambooHR                                                  | 2 (D20)                           | platform down (503) during the census |                 |               |                           |
| JSON-LD on careers pages                                  | 3 (D21)                           |                10 sites, 109 postings |               0 |             0 |                         0 |
| SmartRecruiters                                           | R2 (robots.txt: LinkedInBot only) |       not readable; 15 employers seen |                 |               |                           |

Workable was not re-measured: the server cut each uncompressed read of its feed at 593 and 705 MB and then rate-limited for an hour (§4.1), and the owner chose not to wait (22 October). The full read of 6 October counted 3,103 India jobs from 284 companies, 1,129 of them posted within 60 days. The largest India boards: Paytm (Lever, 79 fresh of 182), Okta (Greenhouse, 53 of 101), Pure Storage (46 of 69), MongoDB (45 of 87), WPP (31 of 62), InMobi (30 of 50), Castrol (24 of 24), Meesho (Lever, 22 of 59), Stripe (19 of 48), Coupang (16 of 42).

**Partner and consent routes, by employers seen on their ATS** (sizes R2 and "Connect your ATS"): SuccessFactors 62, Oracle Recruiting 44, Darwinbox 41, Workday 234, iCIMS 31, SmartRecruiters 15, Taleo 12, Jobvite 5, Zoho Recruit 4, JazzHR 3, Keka 2, Recruitee 1. **R5:** Employment News lists 12 notices (1 open); R5 is editorial, so this is a floor. **R4:** no aggregator publishes counts without a publisher account; Adzuna and Jooble keys can be added to the census when the owner registers.

**Verdict: below the threshold.** Phase 1's sources measure 167 fresh India jobs on Lever and Ashby plus Workable (about 1,100 on the 6 October read): roughly 1,300 against 5,000. Greenhouse would add 436 (Phase 2, after its answer). The large India pools all sit behind consent or partnership: Workday (98 employers with India jobs in their newest 100 alone), SuccessFactors, Oracle, iCIMS and Taleo (R2 feeds and "Connect your ATS"), Darwinbox and Keka (business development).

**What it says about the market.** Indian employers rarely use the four public-API ATSs: the Indian employers whose careers pages could be read link Darwinbox (38), Oracle (12), Workday (7), Zoho Recruit (3), SuccessFactors (3), Keka (2) and Lever once. R1's India jobs come from global companies' India hubs and from startups. The census found only boards named after a seed employer or linked from its careers page (Common Crawl, the usual board list, is closed to crawlers), so the true R1 pool is larger than measured; discovery v1 (1.8), employer submissions and partner listings grow it. One moderation note for Phase 1: job platforms and staffing firms are ATS customers too (Apna and Weekday AI post on Workable). Rule L2 bars a job board's listings, not its own hiring, so the board review queue (1.8) flags accounts that post for other employers (recruiters, staffing, platforms) for a decision before they are polled.

**Options at the gate** (the owner decides): (a) lower the go-live threshold to measured supply and launch hidden as planned; (b) bring R2 and R3 forward: partner programmes now, "Connect your ATS" (3.3) and the Greenhouse connector (2.1) into Phase 1, consent outreach to the top Workday and Greenhouse employers, staffing-firm push deals; (c) add R6 earlier, which the data doesn't support (the four R6 feeds and careers-page JSON-LD held almost no India jobs). Recommended: (a) and (b) together.

**Decided by the owner on 22 October 2026: go live without a job-count threshold; everything else in the plan stays as it is.** No route or task moves between phases. Phase 1 has no minimum job count (neither the 5,000 total nor the 300 per city); Phase 2's targets stand (§10, §11).

Discovery v1 (task 1.8) turns the census into a repeatable pipeline: companies from the Workable feed, slug probing, careers-page fingerprinting of seed employers (NSE, Wikipedia lists, employers who register or submit a feed) feed a **candidate-board review queue**. No board is polled until an admin approves it (and any notice period its source sets passes). The census list itself (6,415 employers after cleaning: archive links resolved, a group's shared website kept on one employer) is imported once by the ingest worker as seeds with origin `census` (`backend/src/data/census-seeds.json`, 23 Oct); super-admins add more in Boards → Discovery seeds. Fingerprinting, like every scheduled run, needs the code master on and the engine `RUNNING`.

**What the census changed here (C).** Common Crawl's index API (`index.commoncrawl.org`) and data host (`data.commoncrawl.org`) both disallow crawlers in robots.txt, and so does Wikidata's `/sparql`; under rule L1 neither is used, so "Common Crawl slug lists" are out of discovery v1. Wikipedia's article pages (`/wiki/…`) are allowed and give names and official websites; its APIs (`/w/`, `/api/`) are not. The census code is the seed of task 1.8: `backend/src/ingest/discovery/ats-fingerprints.ts` (which ATS and board a link points at), `backend/src/ingest/geo/india-location.ts` (the India filter every connector shares) and `backend/src/scripts/census/` (seeds, fingerprinting, name probes, board probes, the polite HTTP client).

---

## 5. R2 — ATS partner programmes and employer consent

### 5.1 Partner programmes

Applications go out in week 1 (business-development track, §13). Approval changes the legal basis, not the plumbing: the same connectors run, with `legalBasis = PARTNER_PROGRAMME`, and the jobs become eligible for indexing under the ramp.

| Programme                              | What it gives                                                                                 | Technical change                                                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Ashby dedicated partner job feeds      | An hourly feed of jobs from customers who opt in to Hire Adda (C)                             | New `ASHBY_PARTNER_FEED` adapter (feed format), task 2.15                       |
| Lever job-board partner list           | Listing as a job board Lever customers can publish to (R)                                     | Per-board consent flag on the existing `LEVER` connector                        |
| Workable job-board integration         | Jobs from Workable customers who publish to Hire Adda                                         | Per-company consent on `WORKABLE_FEED`; filter the feed to consenting companies |
| iCIMS Standard XML Feed for Job Boards | 12-field feed, full description, `datePosted`, 3 times a day; customers opt out per board (C) | `ICIMS_FEED` adapter with OAuth2 (task 3.2)                                     |
| Greenhouse integration partner         | Sanctioned access in place of the public board API                                            | `GREENHOUSE` connector under `PARTNER_PROGRAMME` (task 2.1)                     |
| SmartRecruiters partner (marketplace)  | Sanctioned access to customers' postings; its public API admits only LinkedInBot (§4.4)       | `SMARTRECRUITERS` connector under `PARTNER_PROGRAMME` (task 2.15)               |

### 5.2 Per-employer careers-site feeds (Phase 3, task 3.2)

| Source             | Feed                                                                                                     | Adapter                                  |
| ------------------ | -------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| SAP SuccessFactors | Careers-site XML feed generated per customer (C)                                                         | `XML_FEED` with a SuccessFactors mapping |
| Zoho Recruit       | "Request New Job Board" XML: last 30 days of jobs, refreshed every 4 hours, max 5 feeds per customer (C) | `XML_FEED` with a Zoho mapping           |
| iCIMS              | Standard XML feed, OAuth2 (C)                                                                            | `ICIMS_FEED`                             |

Each is set up per employer: the employer creates the feed in its ATS and gives Hire Adda the URL or credentials, which is consent. Credentials are stored write-only and encrypted (master §9.2).

### 5.3 Employer consent flows

| Flow                                    | Who                                                            | Result                                                                                                                                                                                                           | Task     |
| --------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Consent link in the pre-listing notice  | Any employer behind an R1 or R6 board                          | Board switches to `EMPLOYER_CONSENT`; jobs become indexable under the ramp                                                                                                                                       | 1.14     |
| Registration meets an unclaimed company | An employer signing up whose company already has external jobs | Matched by `primaryDomain` or normalised name at onboarding and flagged to the super-admin, who can merge the unclaimed profile into the employer's own (§3.18). No self-serve claim until the claim scope (D27) | 1.16     |
| Public "Claim this page"                | Anyone from the company                                        | Moved to the future company claim scope (D27)                                                                                                                                                                    | —        |
| "Connect your ATS"                      | Registered employers                                           | The employer picks its ATS and supplies a board slug, feed URL or key; synced jobs attach to its company as read-only, `EMPLOYER_CONSENT`. Recruitee and JazzHR keys join here if D23                            | 3.3, 3.9 |

---

## 6. R3 — Inbound feeds and the push API

### 6.1 Pull feeds (Phase 1, in task 1.7)

- **Formats**: Indeed-style XML (the de-facto Job Sync spec, C), schema.org `JobPosting` JSON and HR Open Standards JSON (master §2 row 61), through the `XML_FEED` and `JSONLD` adapters with per-source mapping. HR Open is mapped when the first sender needs it.
- **Rules for senders**, published on `/employers/feeds`: the feed must be complete (every open job, every time), so absence can close jobs; full descriptions; real posting dates; an HTTPS apply URL per job; optional `expirationdate`.
- **Cadence**: every 1–6 hours per feed, with conditional GET.
- **Onboarding**: super-admin creates the source from the sender's URL; a dry run shows parsed counts and the top unmapped values before activation.
- **Licence**: the sender licenses the jobs through the feed terms (`EMPLOYER_CONSENT` for an employer, `PUBLISHER_AGREEMENT` for a staffing firm or partner); indexable under the ramp.

### 6.2 Push API (Phase 1, task 1.22)

| Item          | Detail                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Operations    | Create or update a job (upsert by the partner's external ID), close a job, and full-sync (the complete current set; anything missing closes) |
| Auth          | One API key per partner; only a hash is stored; per-partner rate limit and IP allow-list                                                     |
| Idempotency   | `Idempotency-Key` header on writes; upserts keyed by `(sourceId, externalId)`                                                                |
| Latency       | Near real time: searchable within 5 minutes                                                                                                  |
| Validation    | The same pipeline as pulled jobs (§3.4); rejected items come back with reason codes                                                          |
| Who it is for | Staffing firms and partners from the business-development track (D19), and employers with in-house systems                                   |

### 6.3 Staffing firms and partners

The push API and pull feeds are the technical landing point for every deal the business-development track signs (TeamLease, Quess, Randstad, Adecco, CIEL HR). None of them runs a partner-feed programme today (master §2 row 62), so each is a deal. The connector is free; the deal terms are per partner.

### 6.4 Multiposting tools (Broadbean)

Broadbean (Veritone Hire) lets an employer post one job to many boards at once (master §2 row 33). If Broadbean lists Hire Adda as a destination board, employers who use it can send jobs to us directly. Those jobs are licensed by the employer like any feed and can be indexed under the ramp. No data fee; Broadbean has to accept us, and its posting format is mapped onto the push API (§6.2), sized once Broadbean confirms the format. Ask in week 1 (§13).

### 6.5 ONDC Work Opportunities (gated, D24)

ONDC is the government-backed open network: seller apps publish jobs and buyer apps show them. Quess alone has committed 5 lakh+ listings a year to it (master §2 row 63), which makes it the only open route to blue-collar volume. Joining is free, but Hire Adda would have to be onboarded as a network participant and integrate ONDC's protocol (Beckn). The open question is whether network jobs may be shown on Hire Adda's own pages and in search, rather than only inside the network's own flow. Apply for onboarding in week 1 and build nothing until that is confirmed in writing (D24). Not estimated until then.

---

## 7. R4 — Licensed aggregator and backfill feeds (Phase 2)

### 7.1 Preconditions before any feed is switched on

A signed publisher agreement that, in writing:

1. gives each item's **original source** (employer, ATS or board), so validation can reject any item from Naukri, LinkedIn, Indeed or other competitors;
2. carries a **no-competitor warranty**: the partner warrants that no item comes from those boards;
3. states storage, full-text, indexing and markup rights, and any attribution format;
4. states any traffic minimum.

Aggregators crawl other boards, and their apply URLs point at their own tracking hosts, so the host deny-list alone cannot catch copied Naukri postings (master §2 notes). Items without an original source are rejected.

### 7.2 Connectors

| Partner    | Format                                                              | Connector                         | Notes                                                                                                                      |
| ---------- | ------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Jobg8      | "Receiving Jobs" XML feed (C)                                       | Generic aggregator XML (task 2.3) | First ask. Pays per click or application (C). India volume "250k+" (R until a trial feed confirms)                         |
| Talent.com | XML feed, login-gated (C)                                           | Generic aggregator XML            | CPC; "one of the highest paying programs" (C)                                                                              |
| Careerjet  | XML publisher feed                                                  | Generic aggregator XML            | Never the live API, which needs each visitor's IP (D11)                                                                    |
| WhatJobs   | FeedAPI (R)                                                         | Generic aggregator XML            |                                                                                                                            |
| Adzuna     | Sponsored feed or licence; snippets; `redirect_url` (C)             | `ADZUNA` (task 2.4)               | **"Jobs by Adzuna" label at least 116×23 px on every advert** (C); `salary_is_predicted` values are never used             |
| Jooble     | Snippets, `updated` (C)                                             | `JOOBLE` (task 2.4)               | Written permission needed (C)                                                                                              |
| Joveo      | Programmatic job ads; founded in Hyderabad, with Indian clients (R) | Generic aggregator XML (task 2.3) | Pays per click. No public publisher programme yet: approach once Hire Adda has measurable job-seeker traffic (master §3.6) |

Rules for all of them:

- **Tracking URLs are never fetched server-side** (`clickUrlIsTracking`); the redirect only forwards the candidate.
- **Snippet-only items** fail Google's full-description rule (C): `noindex`, no JSON-LD, out of the sitemaps. They still appear in on-site search, cards, alerts and recommendations.
- **Attribution**: the partner's label where the contract requires it; otherwise the original employer.
- **Revenue**: clicks are logged per partner (`JobOutboundClick`) to reconcile the partner's CPC statements.

---

## 8. R5 — Government recruitment notices (Phase 3, task 3.4)

| Item              | Detail                                                                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What is published | **Facts only**: post, vacancies, eligibility, fee, key dates, and a link to the official notice. No notice text and no PDF is reproduced                                                        |
| Workflow          | Editor-assisted: a change-watcher flags new notices on allow-listed official sites; an editor fills a structured form within one business day; a second check before publish                    |
| Official domains  | An allow-list (UPSC, SSC, state PSCs, banks, railways, PSUs and others), each with its copyright-policy terms recorded (acknowledgement, prior permission or none, as in the GIGW template) (C) |
| Expiry            | **23:59 IST on the official last date**; corrigenda update the job and keep its URL                                                                                                             |
| SEO               | Indexable; **no JobPosting markup when an application fee is charged** (Google's payment rule)                                                                                                  |
| Fraud controls    | Only allow-listed domains as sources and apply destinations; fake-notice patterns flagged by the scam rules                                                                                     |
| Inputs            | Employment News "All Jobs" (C) as a cross-check; NCS through an MoU on the business-development track                                                                                           |

---

## 9. Careers sites beyond the core (R6, each gated)

These were not in the master scope's phase plan. Each is free, and each is gated by a decision.

### 9.1 Personio, Breezy, BambooHR, Teamtailor (D20, Phase 2)

Each publishes a public feed meant for the employer's own careers page (C/R, master §2 row 55), which puts them in the same position as R1. Recommended: add them as R1 connectors under exactly the same four restrictions.

| ATS        | Public feed (I, confirm in the census)               | Adapter                    |
| ---------- | ---------------------------------------------------- | -------------------------- |
| Personio   | `https://{company}.jobs.personio.de/xml` (XML)       | `PERSONIO` (XML mapping)   |
| Breezy HR  | `https://{company}.breezy.hr/json` (JSON)            | `BREEZY`                   |
| BambooHR   | `https://{company}.bamboohr.com/careers/list` (JSON) | `BAMBOOHR`                 |
| Teamtailor | `https://{company}.teamtailor.com/jobs.rss` (RSS)    | `TEAMTAILOR` (RSS mapping) |

The census confirmed the Personio XML and Breezy JSON endpoints and measured them (§4.7, `external-jobs-census/REPORT.md`). BambooHR answered 503 platform-wide during the census (a security incident on its side, 21 Oct 2026), so its endpoint shape is to be re-checked when the connector is built; a Personio subdomain that doesn't exist serves a disallow-all robots.txt. About 3 ed for all four (task 2.16).

### 9.2 Custom-built careers sites (D21, Phase 3)

**Not a general scraper.** HTML scraping of custom careers sites stays out of scope: every site has its own terms and robots rules (L1), copyright in each description stays with the employer, India's IT Act s.43/66 "without permission" exposure is untested for public pages but real (R), and HTML scrapers break with every redesign.

**Recommended instead: a JSON-LD-only crawler** (`JSONLD` kind, task 3.8) that reads the schema.org `JobPosting` markup employers already publish for Google:

- **Allow-listed domains only.** A domain is added per employer, never discovered and crawled automatically.
- **Per-domain record** of the robots.txt result and a terms review before the first fetch; any prohibition blocks the domain.
- **Consent-first**: employers who consent (through the notice, "Claim this page" or "Connect your ATS") are crawled; others only if counsel clears the public-API-style restrictions for them, in which case they run under the R1 restrictions.
- **Discovery** from the employer's sitemap; extraction only from `JobPosting` JSON-LD; pages without it are skipped, never parsed as HTML.
- The same extractor serves Workday (§4.6).

**Superseded in part by D31 (28 Oct):** careers sites are found by board discovery (the seed list) and listed by default, one board per site under "Company careers sites": a super-admin's approval stands in for the terms review, robots.txt still applies on every request, and the notice, opt-out and consent work as on R1. A site's job pages close when their own page says so, never by absence from the sitemap.

### 9.3 Oracle Recruiting Cloud (D22)

Its candidate-experience REST endpoint answers without authentication (C), but Oracle publishes no third-party terms for it. Recommended: **consent only**. An Oracle-hosted employer is listed only after it authorises Hire Adda in writing or through "Connect your ATS"; there is no anonymous use. About 1 ed as part of task 3.9. **Superseded by D30 (28 Oct):** Oracle-hosted employers are listed by default, as on R1, with the notice, opt-out and consent.

### 9.4 Recruitee and JazzHR (D23)

Both need the employer's own API key (Recruitee from 10 Feb 2027, C; JazzHR, R), so they can only run with consent. Recommended: add them to "Connect your ATS" (task 3.9), with keys stored write-only and encrypted. About 2 ed. **D30 (28 Oct):** until Recruitee needs the key, its employers are listed by default; JazzHR stays consent-only.

### 9.5 Darwinbox and Keka

Darwinbox has no public API, and its marketplace lists Naukri, LinkedIn and Indeed connectors (R); Keka's `/careers` pages are allowed by robots.txt but Keka integrates only with LinkedIn, Naukri and CareerBuilder (C/R). Both are **business development** (marketplace listings), not free technical routes. A Keka employer that consents could be read through the §9.2 crawler if its pages carry `JobPosting` JSON-LD (I).

---

## 10. Delivery plan

**Assumptions** (as master §13): two engineers who know the codebase (10 ed a week); ed covers implementation, unit tests, `tsc`/`eslint` and review; legal and business-development lead time and festival leave excluded; 20% contingency shown separately; start Monday 19 October 2026. Task numbers reuse the master's where the task is unchanged; new tasks are 1.23–1.31 and 2.17 (the owner's engine requirements of 21 October), 2.15–2.16 and 3.8–3.9.

### Phase 0 — remaining prerequisites (9.5 ed, weeks 1–2) — done 21–22 Oct 2026

Master items 0.1, 0.3, 0.5, 0.7 and 0.13 were done before; every item below was implemented on 21–22 October 2026 (evidence in §2), pending deploy.

| #    | Item                                                                                                                               | ed   | Blocks first ingest? |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------- |
| 0.2  | Generation-counter search cache in place of the per-document `SCAN` (the bulk helper already exists)                               | 0.75 | Yes                  |
| 0.4  | 15-minute expiry sweep; `closedAt`/`closedReason`; Kafka `JOB_CLOSED`; search-side expiry backstop                                 | 1.25 | Yes                  |
| 0.6  | Apply API rejects jobs that are not `IN_PLATFORM`; the apply flow becomes method-aware                                             | 0.5  | Yes                  |
| 0.8  | Daily cap on match digests through `digestPolicy`; job-alert WhatsApp at most once a day                                           | 1    | Yes                  |
| 0.9  | `track_total_hits`; `search_after` for deep pages; server-side calls past the guest cap with `X-BFF-Secret`                        | 1.5  | Before the SEO ramp  |
| 0.10 | View-counter flush in raw SQL, so it stops bumping `updatedAt`                                                                     | 0.5  | Before the SEO ramp  |
| 0.11 | Keyword-less ranking, verified with `explain`                                                                                      | 1    | Before the SEO ramp  |
| 0.12 | Capacity baseline; 30-day `KafkaEvent` purge; OpenSearch replica decision; backup CronJob deadline and PVC at the planning ceiling | 1    | Yes                  |
| 0.14 | **Inventory census** (§4.7)                                                                                                        | 2    | **Gates the plan**   |

### Phase 1 — first live jobs (108 ed, weeks 2–14)

**Status (22 Oct 2026): implemented, pending deploy.** Every item below is built:

- the engine and its worker (`backend/src/ingest/`, `backend/src/ingest-worker.ts`, `infra/k8s/apps/ingest-worker/`);
- the console (`/super-admin/external-jobs/*`);
- the public pages: `/go/job/{id}`, `/bot`, `/employers/feeds`, `/employers/notice/{token}`;
- the candidate and employer surfaces;
- metrics, the `hire-adda.ingest` alert group and the Grafana dashboard.

The go-live steps of 1.15 are operational, and `infra/EXTERNAL-JOBS-RUNBOOK.md` lists them: dry runs, the 10% → 100% publish share (it starts at 10%), and counsel's clearance and notice-template approval.

Sources: Workable, Lever and Ashby boards under the R1 restrictions; pull feeds; the push API. SmartRecruiters joins through its partner programme or employer consent once either exists (§4.4, task 2.15).

| #    | Item                                                                                                                                                                                                                                                                                                                                                                                                                                | ed  | Needed for go-live?                                                         |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | --------------------------------------------------------------------------- |
| 1.1  | Prisma migration (§3.2), including `JobStatus.PAUSED`, `experienceKnown`/`jobTypeKnown`, `ttlExpiresAt`, and the nullable `company.userId` audit                                                                                                                                                                                                                                                                                    | 4.5 | Yes                                                                         |
| 1.2  | Outbound HTTP client: robots.txt, per-host token bucket, retries, circuit breaker, conditional GET, crawler identity                                                                                                                                                                                                                                                                                                                | 3   | Yes                                                                         |
| 1.3  | Connector framework, dispatcher, queues and workers, `ingest-worker` Deployment, CD tag list, ArgoCD app, migration boot check                                                                                                                                                                                                                                                                                                      | 4.5 | Yes                                                                         |
| 1.4  | Normalise and enrich: gazetteer, salary and experience parsers, mapping engine, HTML sanitiser, PII scrubber, skills dictionary, logo re-hosting                                                                                                                                                                                                                                                                                    | 6   | Yes                                                                         |
| 1.5  | Validation, deduplication, non-throwing moderation, scam rules v1, quality score                                                                                                                                                                                                                                                                                                                                                    | 4   | Yes                                                                         |
| 1.6  | Persist path (§3.6), stable slugs, company resolution and unclaimed profiles, reconciliation, expiry and TTL, soft-hide with the staleness fuse and global outage guard, reopen                                                                                                                                                                                                                                                     | 5.5 | Yes                                                                         |
| 1.7  | Connectors: Workable (boards plus the daily discovery feed, downloaded to disk first, §4.1), Lever, Ashby; generic Indeed-XML and JSON-LD pull feeds. SmartRecruiters is built under 2.15 when its partner approval or an employer feed exists (§4.4)                                                                                                                                                                               | 6   | Yes for the first three (Workable, Lever, Ashby); the rest within the phase |
| 1.8  | Board discovery v1 on the census seed list; candidate-board review                                                                                                                                                                                                                                                                                                                                                                  | 4   | Yes                                                                         |
| 1.9  | Search document fields and mapping, including the **`postedAt` field and the listed-versus-posted split (§3.5)**; native-first ranking; `alertEligible` and `surfaces`; external jobs out of `findMatchingJobs`; side-effect policy across employer workers, Kafka, GA4, the vendor board and counters. 0.5 ed more than the master: since `3823e46c`, freshness, filters and sort key on `publishedAt` and must move to `postedAt` | 5   | Yes                                                                         |
| 1.10 | Frontend: shared apply resolver for the job cards and detail views; source chip; call-to-action copy; closed banner; hide misleading badges; real posted date (`jobPostedAt` prefers `sourcePostedAt`); unclaimed banner; JSON-LD per `seoMode`; `noindex`                                                                                                                                                                          | 7   | Yes (5 ed)                                                                  |
| 1.11 | `/go/job` redirect, click log, closed-job page, bot filter, analytics                                                                                                                                                                                                                                                                                                                                                               | 2.5 | Yes                                                                         |
| 1.12 | Super-admin v1: the External Jobs sidebar group and console shell, the `external_jobs` permission domain, and the master §9 screens Phase 1 needs (Sources with every policy tab, boards, runs, review, live jobs, kill switches, the minimal mapping editor) (§3.10). The new engine pages are 1.23–1.31                                                                                                                           | 11  | Yes (7 ed)                                                                  |
| 1.13 | Metrics, alert rules, Grafana dashboard                                                                                                                                                                                                                                                                                                                                                                                             | 2   | Partly (1 ed)                                                               |
| 1.14 | `/bot` page and opt-out form; pre-listing notice with opt-out and consent links (§3.7); `/employers/feeds` page; "Report this job"; takedown queue with SLA timers                                                                                                                                                                                                                                                                  | 4   | Yes                                                                         |
| 1.15 | Dry runs on every source, staged go-live (10% → 100%), runbook                                                                                                                                                                                                                                                                                                                                                                      | 2   | Yes                                                                         |
| 1.16 | Registration meets an unclaimed company (§3.18): the onboarding match is flagged to the super-admin, who can merge the unclaimed profile into the employer's own. The claim flow itself is a future scope (D27)                                                                                                                                                                                                                     | 1.5 | Yes                                                                         |
| 1.17 | Recommendation blend so external jobs appear without Cloud Talent                                                                                                                                                                                                                                                                                                                                                                   | 1.5 | Within the phase                                                            |
| 1.18 | Multi-pod cache invalidation; lower `s-maxage` on external job pages or purge the CDN on close                                                                                                                                                                                                                                                                                                                                      | 1.5 | Partly (0.5 ed)                                                             |
| 1.19 | Saved-search `newCount` from an OpenSearch count; review Prisma paths that scan `JobPost`                                                                                                                                                                                                                                                                                                                                           | 1   | Yes                                                                         |
| 1.20 | SEO launch safety (§3.8)                                                                                                                                                                                                                                                                                                                                                                                                            | 1.5 | Yes                                                                         |
| 1.21 | Dead-link sampler and report-driven auto-hide                                                                                                                                                                                                                                                                                                                                                                                       | 1.5 | Yes                                                                         |
| 1.22 | Push API (§6.2)                                                                                                                                                                                                                                                                                                                                                                                                                     | 3   | Within the phase                                                            |
| 1.23 | **New (owner, 21 Oct).** Routes: the `JobRoute` model with R1–R6 seeded, route defaults, add and remove, and pause and resume cascading to every source, board and operation under the route (§3.13)                                                                                                                                                                                                                                | 1.5 | Yes                                                                         |
| 1.24 | **New (owner).** Generic mediums: `JSON_API` (endpoint, auth, paging, JSONPath field map), `RSS_ATOM`, `FILE_IMPORT` (CSV, XLSX or JSON upload, or fetched from a URL) and `MANUAL` entry, with a field-map editor and a test-fetch preview (§3.3)                                                                                                                                                                                  | 5   | Within the phase                                                            |
| 1.25 | **New (owner).** Operation scheduler: `JobSourceOperation` and `JobScheduledRun`; per-operation recurring (interval or cron) and one-time runs; run windows; rate and quantity limits per run and per day; re-run and retry; the missed-run rule on resume; the Schedules page (§3.13)                                                                                                                                              | 3   | Yes (2 ed)                                                                  |
| 1.26 | **New (owner).** Data warehouse: `ExternalJobLink` payloads kept in every state, `ExternalJobLinkVersion`, the `HELD` and `REJECTED` states, the field publish policy with per-record overrides, publish, hold and reject, the diff viewer, bulk operations across a filter as background jobs, retention; the Warehouse page (§3.14)                                                                                               | 7   | Yes                                                                         |
| 1.27 | **New (owner).** Publish modes (`AUTO_PUBLISH`, `REVIEW_FIRST`, `MANUAL`) per route and source; `IngestChangeEvent`; the change feed with revert and lock; batched in-app notifications and the daily digest email; notification preferences; mass-change runs held as `SUSPECT` (§3.13, §3.15)                                                                                                                                     | 3   | Yes                                                                         |
| 1.28 | **New (owner).** Engine state `RUNNING`, `PAUSED`, `STOPPED` with start, pause, resume and stop on the Overview page, and the cancel-at-batch-boundary and missed-run semantics (§3.13)                                                                                                                                                                                                                                             | 1   | Yes                                                                         |
| 1.29 | **New (owner).** Employer notices console: `EmployerNotice` and its event log; the status list with filters; resend, contact change, manual opt-in and opt-out with evidence, notice-period changes, bulk resend and export; the notice email as a versioned, counsel-approved system template with preview (§3.7)                                                                                                                  | 2.5 | Yes                                                                         |
| 1.30 | **New (owner), moved forward from 2.7.** Deduplication clusters: `JobDuplicateCluster`; automatic resolution of exact matches; the Duplicates page with swap, split, merge and "not a duplicate" remembered by fingerprint; automatic promotion when the winner closes (§3.16)                                                                                                                                                      | 2   | Yes                                                                         |
| 1.31 | **New (owner).** The External Jobs sidebar group: every page, shown by permission (§3.10)                                                                                                                                                                                                                                                                                                                                           | 0.5 | Yes                                                                         |

- **Go-live subset**: about 87.5 ed of Phase 1, plus 6.5 ed of blocking Phase 0 work and the census, is roughly 94 ed. The 87.5 is:
  - the master's 68.5;
  - plus the 0.5 added to 1.9;
  - plus 18.5 for the owner's engine requirements (1.23, 2 ed of 1.25, 1.26–1.31, less the 1 ed taken off 1.16).

  That puts the **first jobs live in about week 12**, early January 2027. Since D29 (23 Oct) they are indexed from publication, and employer notices go out as boards are approved.

- **Dependencies**: counsel's written opinion (engage in week 1); decisions D2–D5, D9, D13, D14, D18, D19.
- **Exit criteria**:
  - no minimum job count: the owner removed the go-live threshold on 22 October (§4.7);
  - p95 list and remove SLAs met for 7 days;
  - sampled dead-link rate under 3%;
  - no notifications to unclaimed companies;
  - no WhatsApp volume anomaly;
  - indexable sitemap URLs unchanged by go-live;
  - opt-out tested end to end;
  - the engine's start, pause, resume and stop, and route and source pause and resume, tested end to end;
  - every published job traceable to its warehouse record and versions;
  - automatic updates visible in the change feed and the daily digest;
  - counsel's sign-off recorded;
  - operations owner named.

### Phase 2 — partners, aggregators, volume (37.5 ed, weeks 14–17)

**Status (22 Oct 2026): implemented, pending deploy.**

- Sources that need an outside answer are built and stay inactive until it arrives: 2.1 (Greenhouse), 2.3–2.4 (signed publisher agreements) and 2.15 (partner approvals).
- The SEO ramp (2.9) ships switched off (`seo.rampEnabled`).
- Run summaries and the daily per-source rollups also go to BigQuery (`ingest_run_events`, `ingest_source_daily`; created on first insert).

| #    | Item                                                                                                                                                                                                                                      | ed  |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 2.1  | Greenhouse connector, after Greenhouse's answer or partner approval                                                                                                                                                                       | 1.5 |
| 2.3  | Generic aggregator XML connector (Jobg8, Talent.com, Careerjet, WhatJobs): original-source enforcement, attribution templates, CPC-safe clicks                                                                                            | 3.5 |
| 2.4  | Adzuna and Jooble connectors, if licensed                                                                                                                                                                                                 | 2   |
| 2.6  | Scheduled liveness checker                                                                                                                                                                                                                | 1   |
| 2.7  | Super-admin v2 (§3.10): policy editors with previews (mapping, ranking and surfaces), plus Companies and Settings in full. Duplicate review moved to 1.30, warehouse bulk actions to 1.26, analytics to 2.17                              | 7.5 |
| 2.8  | Candidate features: "Applied elsewhere" tab and return prompt; saved-jobs closed state; compare, map and share fixes; "Easy apply on Hire Adda" filter; fix the `limit=500` bug for applied jobs                                          | 4   |
| 2.9  | SEO ramp: promotion job (consented and partner-feed jobs only), IndexNow batch queue on add and remove, Google Indexing API within the default quota, per-source sitemap inclusion, preset and collection support, feed syndication flags | 3   |
| 2.10 | Notifications: external jobs in alerts through `digestPolicy`; daily match digest; daily follower batch                                                                                                                                   | 2.5 |
| 2.12 | Retention and purge jobs; staged-pool cap                                                                                                                                                                                                 | 2   |
| 2.13 | Kafka run-summary events and BigQuery source fields; daily stat rollups                                                                                                                                                                   | 1.5 |
| 2.15 | **New.** Partner-programme variants: `ASHBY_PARTNER_FEED` adapter; per-board consent on Lever and Workable; the `SMARTRECRUITERS` connector once its partner approval or an employer feed exists (§4.4)                                   | 2   |
| 2.16 | **New, if D20.** Personio, Breezy, BambooHR and Teamtailor connectors (§9.1)                                                                                                                                                              | 3   |
| 2.17 | **New (owner, 21 Oct).** The full analytics page (§3.17) on top of the 2.13 rollups: every section, the filters, period comparison, CSV and XLSX export, the weekly emailed report                                                        | 4   |

Dropped from the master's Phase 2: 2.2 (data-vendor connector), 2.11 (Cloud Talent) and 2.14 (spend budgets), none of which is free. Master 2.5 (push API) is already in Phase 1 as 1.22. **Exit criteria**: at least 25,000 live jobs; bulk-feed removal within one cycle plus 15 minutes; indexing ramp started for consented and partner-feed jobs with no manual action; click-through at least 12%; dead-link rate under 1.5%.

### Phase 3 — breadth (23 ed, weeks 17–20, to early March 2027)

**Status (22 Oct 2026): implemented, pending deploy.**

- Per-employer feeds, the careers-site crawler and the key-based connectors run only on an employer's consent, feed or key.
- "Connect your ATS" is at `/employer/ats-connections`.
- An official notice goes live only after its second check.

| #   | Item                                                                                                                             | ed  |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | --- |
| 3.1 | Workday through sitemap and JSON-LD, per D7 (§4.6)                                                                               | 4   |
| 3.2 | SuccessFactors, Zoho and iCIMS per-employer feeds; iCIMS OAuth (§5.2)                                                            | 3   |
| 3.3 | "Connect your ATS" for registered employers (§5.3). The public "Claim this page" moved to the future company claim scope (D27)   | 2   |
| 3.4 | Government notices (§8)                                                                                                          | 6   |
| 3.8 | **New, if D21.** JSON-LD-only careers-site crawler with the per-domain allow-list, robots and terms record, consent-first (§9.2) | 5   |
| 3.9 | **New, if D22–D23.** Consent-key connectors: Recruitee, JazzHR, Oracle Recruiting Cloud (§9.3, §9.4)                             | 3   |

Dropped from the master's Phase 3: 3.5 (TheirStack or LinkUp — paid), 3.6 (pushing our jobs out — distribution), 3.7 (Darwinbox and Keka — per deal). Not estimated until their answers arrive: ONDC (§6.5, D24) and any Broadbean-specific mapping (§6.4). **Exit criteria**: at least 60,000 live jobs (depends on approvals and consents); government notices expiring exactly on their last dates; at least one employer connected through "Connect your ATS".

### Totals

| Phase         | ed                                                                  |
| ------------- | ------------------------------------------------------------------- |
| 0 (remaining) | 9.5                                                                 |
| 1             | 108                                                                 |
| 2             | 37.5 (34.5 without D20)                                             |
| 3             | 23 (15 without D21–D23)                                             |
| **Total**     | **178 ed (167 core); about 214 ed with 20% contingency (200 core)** |

| Milestone                                    | Timing (start 19 Oct 2026)                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Census result; go/no-go on 5,000 jobs        | Measured 22 Oct: below it; the owner removed the threshold, plan otherwise unchanged (§4.7)        |
| First jobs live, hidden from search engines  | About week 12 (early January 2027, with half-capacity weeks for Diwali and the year end)           |
| Phase 1 complete                             | About week 14 (late January 2027)                                                                  |
| Phase 2 complete                             | About week 17 (mid-February 2027)                                                                  |
| SEO ramp begins (consented and partner jobs) | Mid-February 2027, once the promotion job (2.9) ships and two weeks of dead-link data are under 3% |
| Phase 3                                      | About week 20 (early March 2027), partly paced by approvals and consents                           |

---

## 11. Success criteria

From master §1.2, except the Phase 1 job-count targets the owner removed: no job-count target at Phase 1 exit (the owner removed it on 22 October, §4.7) and ≥ 25,000 active external jobs at Phase 2 exit; ≥ 1,500 live jobs in each of Bengaluru, Mumbai, Pune, Hyderabad, Chennai and Delhi-NCR at Phase 2 exit; time to list and remove within the §3.12 targets; 100% of known-closed clicks intercepted; dead-link rate under 3%, then 1.5%; click-through ≥ 10%, then 12%; native jobs on page 1 for their own title and city ≥ 95%; confirmed scams under 0.1% with the takedown SLA always met; **zero search outages caused by deploys or restarts** (now structural, after `3823e46c`); zero manual actions in Search Console.

---

## 12. Risks

| Risk                                                                                                        | Likelihood                                             | Impact | Mitigation                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An employer or ATS vendor objects to listing from a public careers API                                      | Medium                                                 | Medium | Notice with one-click opt-out when listed (D29); opt-out purges and hides within 24 hours; per-board kill switch and purge; counsel's opinion before go-live; move each board to consent or a partner programme                                                             |
| The census finds fewer than 5,000 reachable jobs                                                            | Happened (22 Oct: about 1,300)                         | Medium | The owner removed the go-live threshold (§4.7); supply grows through the planned partner, consent and feed routes, and discovery v1 (1.8)                                                                                                                                   |
| Partner-programme approvals or aggregator contracts arrive late                                             | High                                                   | Medium | Phase 1 depends on neither; file every application in week 1                                                                                                                                                                                                                |
| Stale or closed jobs frustrate candidates                                                                   | Medium                                                 | High   | Hourly polling, absence-based closing, click-time interception, dead-link sampling, report-driven auto-hide                                                                                                                                                                 |
| Scam postings slip through                                                                                  | Low–medium                                             | High   | Scam rules, quarantine, reports with verified-account counting, 3-hour takedown SLA                                                                                                                                                                                         |
| External jobs crowd out native employers                                                                    | Medium                                                 | Medium | Native-first ranking, 0.6 weight, weekly page-1 audit, per-source surface controls                                                                                                                                                                                          |
| Notification flood from volume                                                                              | Low once 0.8 closes (most of it shipped in `3823e46c`) | High   | Side-effect policy: no per-job events or matching for external jobs; digests only (D9); daily caps on match digests and alert WhatsApp (0.8)                                                                                                                                |
| Aggregators pass through copied board jobs                                                                  | Medium                                                 | High   | Original-source field required, no-competitor warranty, deny-list on declared sources                                                                                                                                                                                       |
| Single-VPS capacity                                                                                         | Medium                                                 | Medium | Separate ingest worker with its own limits; capacity baseline (0.12); 25k launch cap (D15)                                                                                                                                                                                  |
| An ATS changes or blocks its public API                                                                     | Medium                                                 | Medium | Circuit breakers; per-source health alerts; jobs soft-hidden, not deleted, on outages (staleness fuse)                                                                                                                                                                      |
| Search-engine penalty                                                                                       | Low                                                    | High   | Hidden at launch; ramp only consented and licensed full-text jobs; no fabricated signals                                                                                                                                                                                    |
| A super-admin adds a source that breaks the ground rules (a job board's feed, a site that forbids crawling) | Low                                                    | High   | A legal basis and licence are required to create a source; the job-board deny-list blocks those hosts as sources, apply URLs and declared origins; robots checks on every fetch; no HTML-scraping medium exists (D25); new routes and sources start in `REVIEW_FIRST` (D28) |
| Automatic updates damage live jobs (a broken mapping, a glitch at the source)                               | Medium                                                 | Medium | The change feed and daily digest; one-click revert and lock; runs that change or close an unusual share of jobs held as `SUSPECT` until confirmed (§3.15)                                                                                                                   |
| The warehouse grows without bound                                                                           | Medium                                                 | Low    | Raw items dropped on the retention schedule; versions keep diffs only; the capacity baseline (0.12) includes the warehouse (§3.14)                                                                                                                                          |

---

## 13. Legal and business-development track (owner, from week 1)

- **Counsel (week 1)**: written opinion on description copyright and the public ATS API terms; review of every Phase 1 source, the `/bot` page, the employer notice and consent wording, the feed terms and the attribution copy; Workday clause (b) (D7); the §9.2 crawler (D21) and Oracle (D22).
- **ATS partner programmes (week 1)**: Ashby, iCIMS, Lever, Greenhouse, Workable, and SmartRecruiters (its API is closed to crawlers other than LinkedInBot, so partnership is the only route; §4.4).
- **Aggregators (week 1, Jobg8 and Talent.com first)**: then Careerjet, Adzuna, Jooble, WhatJobs; Joveo once Hire Adda has measurable traffic. Ask in writing about full descriptions, storage, indexing and markup rights, traffic minimums, the per-item original-source field and the no-competitor warranty.
- **Multiposting (week 1)**: ask Broadbean (Veritone Hire) to list Hire Adda as a destination board (§6.4).
- **ONDC (week 1)**: apply for onboarding to Work Opportunities, and ask in writing whether network jobs may be shown on Hire Adda's own pages and in search (§6.5, D24).
- **Google Indexing API quota application (week 1).**
- **Staffing firms and partners** for the push API (D19): TeamLease and Quess first, then Randstad, Adecco and CIEL HR.
- **Government**: an MoU with the Directorate General of Employment (NCS).

---

## Appendix A — Endpoint reference

| Connector               | URL pattern                                                                                          | Auth                                      | Paging             | Change signal                       | Docs                                                                                                                       | Label                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Workable (account)      | `https://apply.workable.com/api/v1/widget/accounts/{slug}`                                           | None                                      | Whole board        | Absence                             | https://help.workable.com/hc/en-us/articles/4420464031767                                                                  | C                                                            |
| Workable (global)       | `https://www.workable.com/boards/workable.xml`                                                       | None                                      | Single 661 MB file | None (daily snapshot)               | as above                                                                                                                   | C                                                            |
| Lever                   | `https://api.lever.co/v0/postings/{site}?mode=json`                                                  | None                                      | Whole board        | Absence                             | https://github.com/lever/postings-api                                                                                      | C                                                            |
| Ashby                   | `https://api.ashbyhq.com/posting-api/job-board/{jobBoardName}?includeCompensation=true`              | None                                      | Whole board        | Absence                             | https://developers.ashbyhq.com/docs/public-job-posting-api                                                                 | C                                                            |
| Ashby partner feed      | Per partner                                                                                          | Partner credentials                       | Feed               | Hourly feed                         | https://developers.ashbyhq.com/docs/dedicated-partner-job-feeds                                                            | C                                                            |
| SmartRecruiters         | `https://api.smartrecruiters.com/v1/companies/{id}/postings?country=in` and `…/postings/{postingId}` | None                                      | `offset`, `limit`  | Absence; `releasedDate`             | https://developers.smartrecruiters.com/docs/posting-api                                                                    | C · robots.txt admits LinkedInBot only: partner route (§4.4) |
| Greenhouse              | `https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true`                         | None                                      | Whole board        | `updated_at`; absence; deadline     | https://docs.greenhouse.io/job-board.html                                                                                  | C                                                            |
| Workday                 | `https://{tenant}.{wdN}.myworkdayjobs.com/{site}/siteMap.xml`, then job-page JSON-LD                 | None                                      | Sitemap            | `lastmod`; `validThrough`; absence  | https://www.workday.com/en-us/legal/site-terms.html (terms)                                                                | I (URL) · C (terms)                                          |
| iCIMS                   | Standard XML Feed for Job Boards                                                                     | OAuth2                                    | Feed               | 3 times a day                       | https://developer-community.icims.com/platform/services/standard-xml-feed-job-boards                                       | C                                                            |
| SuccessFactors          | Per-customer careers-site XML                                                                        | Per employer                              | Feed               | On fetch                            | SAP Learning, "Creating a standard XML feed"                                                                               | C                                                            |
| Zoho Recruit            | "Request New Job Board" XML                                                                          | Per employer                              | Feed (30 days)     | Every 4 hours                       | https://help.zoho.com/portal/en/kb/recruit/talent-sourcing/job-boards/request-new-job-board/articles/request-new-job-board | C                                                            |
| Inbound pull feed       | Sender's URL (Indeed XML, schema.org JSON or HR Open)                                                | Optional                                  | Feed               | Complete snapshot; `expirationdate` | https://docs.indeed.com/job-sync-xml/xml-feed (format)                                                                     | C                                                            |
| Push API                | Hire Adda endpoint (§6.2)                                                                            | Hashed partner key, IP allow-list         | n/a                | Explicit                            | `/employers/feeds`                                                                                                         | —                                                            |
| ONDC Work Opportunities | Beckn messages through the ONDC network (D24)                                                        | Network-participant keys after onboarding | Per protocol       | Per protocol                        | https://github.com/ONDC-Official/developer-docs/blob/main/registry/Onboarding%20of%20Participants.md (onboarding)          | R                                                            |
| Jobg8                   | "Receiving Jobs" feed                                                                                | Contract                                  | Feed               | Absence                             | https://www.jobg8.com/ReceivingJobs.aspx                                                                                   | C                                                            |
| Talent.com              | Publisher XML feed                                                                                   | Contract                                  | Feed               | Absence                             | https://employers.talent.com/publishers                                                                                    | C                                                            |
| Careerjet               | XML publisher feed (not the live API)                                                                | Contract                                  | Feed               | Absence                             | https://www.careerjet.com/partners/publishers                                                                              | C                                                            |
| Adzuna                  | Sponsored feed or licence                                                                            | Contract                                  | Query              | `created`; none for closing         | https://developer.adzuna.com/docs/terms_of_service                                                                         | C                                                            |
| Jooble                  | API with written permission                                                                          | Contract                                  | Query              | `updated`                           | https://jooble.org/api/about                                                                                               | C                                                            |
| WhatJobs                | FeedAPI                                                                                              | Contract                                  | Feed               | Absence                             | https://www.whatjobs.com/affiliates                                                                                        | R                                                            |
| Personio                | `https://{company}.jobs.personio.de/xml`                                                             | None                                      | Whole board        | Absence                             | Confirm in the census                                                                                                      | I                                                            |
| Breezy HR               | `https://{company}.breezy.hr/json`                                                                   | None                                      | Whole board        | Absence                             | Confirm in the census                                                                                                      | I                                                            |
| BambooHR                | `https://{company}.bamboohr.com/careers/list`                                                        | None                                      | Whole board        | Absence                             | Confirm in the census                                                                                                      | I                                                            |
| Teamtailor              | `https://{company}.teamtailor.com/jobs.rss`                                                          | None                                      | Whole board        | Absence                             | Confirm in the census                                                                                                      | I                                                            |
| Oracle Recruiting       | Candidate-experience REST (consent only, D22)                                                        | Per employer                              | Offset             | Absence                             | —                                                                                                                          | C (endpoint behaviour)                                       |
| Recruitee               | Employer API                                                                                         | Employer's token                          | Per API            | Per API                             | https://docs.recruitee.com/reference/authentication-1                                                                      | C                                                            |
| JazzHR                  | Employer API                                                                                         | Employer's key                            | Per API            | Per API                             | —                                                                                                                          | R                                                            |
| Government notices      | Allow-listed official sites; Employment News "All Jobs"                                              | None                                      | Editorial          | Change-watcher                      | https://employmentnews.gov.in/NewEmp/AllJobs.aspx?k=All                                                                    | C                                                            |

## Appendix B — Where each topic lives in the master scope

| Topic                                         | Master section |
| --------------------------------------------- | -------------- |
| Why Naukri, Indeed, LinkedIn and Apna are out | §0, §2         |
| Source-by-source feasibility evidence         | §2             |
| Legal and search-engine rules L1–L17          | §4             |
| Product principles and attribution copy       | §5             |
| Architecture, pipeline, expiry model          | §6             |
| Full Prisma model                             | §7             |
| Every job surface and how it changes          | §8             |
| Super-admin control centre in full            | §9             |
| Dedupe, scam rules, PII, dead links           | §10            |
| Capacity and cost                             | §11            |

The owner's engine requirements of 21 October go beyond the master and are specified only in this document: the engine flow (§3.0), mediums (§3.3), engine controls, operations and schedules (§3.13), the data warehouse (§3.14), automatic updates and notifications (§3.15), the employer notices console (§3.7), deduplication clusters (§3.16), the full analytics page (§3.17), company profiles with claims deferred (§3.18), and the External Jobs sidebar group (§3.10).
