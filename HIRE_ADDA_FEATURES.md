# Hire Adda — Complete Feature List

**Everything delivered in the Hire Adda platform, by audience.**

September 2026 · A delivery record, not a user manual

This document lists every capability built into Hire Adda and now running in production at
**hireadda.in**. It is organised by who each feature serves: job seekers, employers,
recruitment partners, and the team that runs the business, followed by the platform,
infrastructure and quality work that supports all of them.

Each entry names a feature and says in a sentence or two what it delivers. Nothing listed
here is planned or partial — every feature described is live.

| Area                                          | Features |
| --------------------------------------------- | -------: |
| 1. For Job Seekers                            |       70 |
| 2. For Employers                              |       80 |
| 3. Assisted Hiring and Vendor Connect         |       24 |
| 4. Administration and Staff Control           |       72 |
| 5. The WhatsApp and Email Suites              |       72 |
| 6. Reviews, Community and Reporting           |       24 |
| 7. Commerce, Billing and Payments             |       44 |
| 8. Security, Privacy and Trust                |       45 |
| 9. Platform and Technology                    |       50 |
| 10. Infrastructure and Operations             |       46 |
| 11. Design, Accessibility and Discoverability |       33 |
| **Total**                                     |  **560** |

---

## 1. For Job Seekers

### Profile and Onboarding

| Feature                            | What it delivers                                                                                                                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Guided setup wizard**            | Thirteen-step first-login flow collecting the essentials, hiding steps freshers do not need, allowing a skip that still saves, and validating forward jumps.                                       |
| **Sixteen-section profile editor** | Around 120 fields across personal, professional, education, skills, achievement and preference sections, with unlimited repeatable entries for roles, qualifications, certifications and projects. |
| **Guided field suggestions**       | Server-backed typeahead across thirty vocabularies — skills, companies, industries, locations, degrees, languages — so entries are recorded consistently rather than spelled a dozen ways.         |
| **Profile photograph**             | Square in-browser cropping and upload to Cloudinary, which generates four sizes so lists, results and full profiles each load the right image.                                                     |
| **Draft protection**               | The onboarding wizard saves to the browser every three seconds, and each long form can be kept as up to ten named server drafts.                                                                   |
| **Completeness score and tips**    | A weighted percentage linking to each missing section, rescaled fairly for freshers, with tips explaining what every addition is worth to recruiters.                                              |
| **Document verification**          | Candidates submit identity or employment documents for review by the Hire Adda team and track pending, verified, rejected or changes-requested outcomes with reviewer feedback.                    |
| **Preview as employer**            | Renders the profile exactly as recruiters see it in the CV database, across seven tabs, so candidates can judge their own listing first.                                                           |
| **Who viewed my profile**          | Employers' views counted once a day each: a dashboard tile, the companies behind them on the Analytics page (never the person), and an optional weekly digest.                                     |

### Resume Toolkit

| Feature                        | What it delivers                                                                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Resume storage**             | PDF and Word files up to 5 MB held privately on Cloudflare R2, replacements deleting the old copy, with a video resume link recorded alongside.                  |
| **Two resumes, one active**    | Candidates hold both an uploaded file and a platform-generated one and choose which goes to employers; deleting either never destroys the other.                 |
| **AI resume parsing**          | Google Document AI reads the file and Gemini structures it into roughly eighty profile fields, scored for confidence and flagged where manual review is advised. |
| **Parse review screen**        | Twenty-two sections where the candidate ticks what to keep at section, field, entry or single-tag level before anything reaches the profile.                     |
| **Resume builder readiness**   | Checks required, recommended and suggested information before generating, every missing item a button that jumps to the editor section which fixes it.           |
| **Five resume templates**      | Classic free to everyone, plus Modern, Executive, Minimal and Tech with Premium, each rendering the profile as a print-ready A4 PDF.                             |
| **Protected resume downloads** | Storage addresses never appear in any result or payload; access runs through one audited route issuing links that expire after five minutes.                     |
| **CV watermarking toolkit**    | Administrators stamp the Hire Adda brand onto platform and off-platform candidate CVs, singly or as archives, under individually granted permissions.            |

### Job Search and Discovery

| Feature                               | What it delivers                                                                                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Job search engine**                 | OpenSearch powers keyword, filter and ranking across every open posting, with a database fallback that keeps results coming if the cluster is unavailable.                                                         |
| **Typo tolerance and synonyms**       | Fuzzy matching forgives spelling errors, and thirty-three synonym groups mean "node" finds Node.js roles and "k8s" finds Kubernetes ones.                                                                          |
| **Search grammar and corrections**    | Plus, minus, quoted phrases and boolean operators in the keyword box, plus a "did you mean" suggestion drawn from the live job vocabulary.                                                                         |
| **Filters and facets**                | More than thirty filters with live result counts, including Indian-market fields: notice period accepted, PwD friendly, visa sponsorship, gender preference and diversity tags.                                    |
| **Shareable filtered searches**       | Twenty-eight filter keys carried in the web address, so a filtered search can be bookmarked, shared and reopened identically, with removable active-filter chips.                                                  |
| **Ranking and sorting**               | Relevance blends text match with freshness, paid placement, salary fit, skills overlap and proximity; candidates can also sort by date, salary or distance.                                                        |
| **Location and map search**           | Radius search from the device location, distance shown per card, nearest-first sorting, and an OpenStreetMap view with a search-this-area control.                                                                 |
| **Search autocomplete**               | Typing two characters returns matching job titles, skills, companies and locations, ranked by how many open jobs actually carry each value.                                                                        |
| **Result views and comparison**       | List, compact and map views with swipe-to-save on phones, plus side-by-side comparison of up to three jobs with differing rows tinted.                                                                             |
| **Search history and saved searches** | Recent searches, per-field history and reusable filter chips carried across from guest sessions, plus up to twenty deliberately named saved searches.                                                              |
| **Curated browsing pages**            | Roughly 650 editorial landing pages by category, city, qualification, department and collection, each a named page sitting over a stored filter set.                                                               |
| **Company directory and following**   | Search employers by industry, size, city, verified and actively-hiring status, follow them, and read an aggregated feed of every new posting.                                                                      |
| **Guest job browsing**                | Anonymous visitors get the full search and every filter, with results capped at thirty and a clear prompt to sign in for the rest.                                                                                 |
| **Result highlighting and snippets**  | Matched words are marked in the job title and skills, and two description snippets of about 150 characters each are returned centred on the match.                                                                 |
| **Skill-match score on results**      | Each job card shows how many of the role's skills the signed-in candidate holds, as a count and percentage, computed from one profile lookup shared by the whole page.                                             |
| **Featured and top-hiring companies** | The homepage carousel ranks the fifteen companies posting most in the last sixty days, dropping any with no open roles, beside curated category strips showing actively-hiring counts and review-weighted ratings. |
| **Trending jobs and searches**        | A public strip shows the most-viewed jobs and most-run searches of the rolling last twenty-four hours, with jobs that have since closed removed before the list is displayed.                                      |
| **Related jobs on every job page**    | Up to three related roles sit on each job page, matched on the same role category or city, newest first, and absent rather than breaking the page if unavailable.                                                  |
| **Sign-in intent preservation**       | A guest who presses apply, save job, save search or create alert returns to the same page after signing in with the action completed or the dialog reopened once.                                                  |

### Applying and Tracking

| Feature                           | What it delivers                                                                                                                                                            |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Five apply paths**              | The job page resolves one correct action — already applied, positions filled, external site, email or on-platform — and shows walk-in drive logistics where given.          |
| **Quick apply**                   | One-tap application from a results card, offered only on jobs taking applications on the platform that carry no screening questions.                                        |
| **Apply dialog**                  | Cover letter plus the employer's screening questions, with required answers validated by name and the employer's ideal answers never shown to the candidate.                |
| **Application acceptance checks** | Job open, seats remaining, employer cap and profile presence checked before submission; duplicates blocked, and the active CV frozen to that application.                   |
| **Nine-status pipeline**          | Applied, viewed, shortlisted, selected, interview scheduled, offered, hired, rejected and withdrawn, each stamped with its own date and rejection reason where given.       |
| **Status announcements**          | Every change reaches the candidate in-app and by push, adding email for verified addresses and WhatsApp for verified numbers, with dedicated interview and offer messages.  |
| **Applications list**             | Fifteen per page across eight status tabs, each row carrying logo, title, company rating, location, salary, elapsed time and withdraw control.                              |
| **Application detail view**       | A six-step progress widget, dated timeline, submitted answers, cover letter, offer card and rejection reason — the single answer to "where do I stand".                     |
| **Withdrawal**                    | The candidate's own transition, available up to the selected stage, confirmed in a dialog stating both consequences, and notified to the employer.                          |
| **Recruiter-initiated entries**   | Candidates found through CV search appear in their own applications list already shortlisted or selected, which signals that an employer approached them.                   |
| **Saved jobs**                    | Bookmark any listing from any card, revisit them twenty per page with the date saved, and get warned when a saved role closes soon.                                         |
| **Candidate analytics**           | Five tabs for any dates against the period before: the search at a glance with what to do next, applications, who sees the profile, the market, own activity; CSV or Excel. |

### Alerts, Matching and Notifications

| Feature                         | What it delivers                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Job alerts**                  | Up to ten named saved searches re-run hourly, daily or weekly, reporting only jobs posted since the last send, and pausable without deletion.                                                                            |
| **AI job matching**             | Every candidate is scored against every new job on thirteen weighted dimensions including skills, experience, salary, location, work mode and notice period.                                                             |
| **Recommendation feed**         | Ranked roles with a match-score dial, filterable by work mode, job type and experience level; dismissing a role removes it from all future suggestions.                                                                  |
| **Follow-up suggestions**       | Twenty-four hours after applying or being rejected, one message with up to five similar open roles, excluding that employer and anything already applied to.                                                             |
| **Candidate digests**           | Four scheduled summaries — job matches, saved jobs closing soon, jobs at followed companies and profile views — each set to daily, weekly or off.                                                                        |
| **Notification centre**         | A permanent record of every message, with an unread badge, type and category filter tabs, and live delivery to open tabs without a refresh.                                                                              |
| **Push and WhatsApp delivery**  | Mobile push through Firebase, standards-based browser push, and WhatsApp through the Meta Cloud API for time-critical news such as interviews and offers.                                                                |
| **Reminders and re-engagement** | Welcome messages, a day one, three and seven onboarding sequence, weekly profile-completion nudges, stale-profile prompts, and instant alerts when a followed company posts.                                             |
| **Notification controls**       | Six channel switches, quiet hours defaulting to 9pm–8am in the candidate's timezone, per-digest cadence, one-click unsubscribe, and SMS reserved for login codes.                                                        |
| **Essential-message bypass**    | Password changes, new-device sign-ins, suspensions, reactivations and deletion requests reach the candidate whatever the channel switches, quiet hours and digest settings say, and are queued ahead of everything else. |

### Premium, Billing and Privacy

| Feature                        | What it delivers                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Candidate Premium plan**     | ₹199 for thirty days or ₹499 for three months (16% less), GST included, bought once with no automatic renewal; searching, applying and reaching recruiters never sit behind the paywall.         |
| **Verified badge**             | A blue verified mark beside the name in recruiter search and on the profile, resolved from the live plan and never shown as a negative.                                                          |
| **Profile boost**              | Seven boost days a month (21 with three months) spent one 24-hour window at a time, stacking rather than overlapping, with a live countdown and activation that cannot double-spend.             |
| **Top visibility**             | A standing ranking uplift in recruiter search for the whole plan period, applied separately from boost days so unspent boost is never assumed.                                                   |
| **Priority WhatsApp support**  | A direct support chat with a thirty-minute response target, and any ticket raised by that account created at high priority automatically.                                                        |
| **Razorpay checkout**          | UPI, cards, net banking, wallets and EMI, with coupons applied automatically, double-charge protection, and a resume screen for payments interrupted midway.                                     |
| **GST tax invoices**           | A gap-free numbered invoice emailed on payment and downloadable indefinitely, with saved billing addresses whose GST number must match the chosen state.                                         |
| **Plan and expiry visibility** | A credits page, dashboard plan strip and header alert dot showing validity, remaining boost days and warnings as the plan nears its end.                                                         |
| **Refund requests**            | A two-day refund window with an in-product request form; every request is reviewed by the billing team and nothing is charged back automatically.                                                |
| **Privacy controls**           | Three-way profile visibility, a resume-searchability switch, blocked companies that cannot see the profile, and a full personal data export on request.                                          |
| **Contact paywall**            | Phone, email and WhatsApp details are stripped from employer views unless the employer unlocked that candidate, holds unlimited unlocks, or received their application.                          |
| **Contextual Premium offers**  | Nine surfaces, from the dashboard and profile editor to the resume template picker and help centre, open one purchase dialog headlined for the benefit touched and hidden from existing holders. |

---

## 2. For Employers

### Account, Company Profile and Verification

| Feature                                | What it delivers                                                                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Employer registration**              | Four-step sign-up with email code verification, live password rules, breach checking and bot protection. A free job-posting plan is granted automatically.                                       |
| **Onboarding wizard**                  | Eight guided steps collecting account type, company basics, PAN and registration numbers, contact details, addresses and social links, with autosave throughout.                                 |
| **Company profile record**             | One profile per account holding identity, branding, business details, registration numbers, addresses, culture, benefits, leadership, testimonials, awards, photos and notification preferences. |
| **Profile editor**                     | Eleven directly linkable sections covering every field, with change detection, validation before save, and logo and cover images cropped in the browser.                                         |
| **Completeness score**                 | Fourteen weighted checks score the profile out of 100, rescaled fairly for individual accounts, with chips linking to each unfinished editor section.                                            |
| **Business verification**              | Employers submit GST, employment or identity documents for human review, tracked as pending, approved, rejected or changes requested, with reviewer comments.                                    |
| **Verified badge**                     | A trust shield awarded only by document review, shown on the company page, directory cards and job cards, and usable as a candidate filter.                                                      |
| **Public company page**                | A permanent web address with up to eight tabs, filtered open jobs, ratings and followers; employers preview it exactly as candidates see it.                                                     |
| **Company profile views**              | Visits to the company page, its jobs and its reviews from outside the company: how people found it, their cities and devices, for any dates. Nobody is named.                                    |
| **Followers and updates**              | Candidates follow the company and are told about awards, leadership, testimonials, photos, funding and verification; the follower list is searchable and live.                                   |
| **Account settings**                   | Employers change account and hiring type, email address, phone, WhatsApp number and password later, each confirmed by one-time code, plus account deletion.                                      |
| **Individual and proprietor accounts** | A one-person account hides company-only fields across the wizard, editor and public page, relabels name and location, forces direct hiring, and sets the holder as proprietor.                   |
| **Employer notification preferences**  | Employers set a daily, weekly or off cadence for each of their four recurring summaries, and control application mail, message mail and marketing mail as three separate switches.               |

### Posting and Managing Jobs

| Feature                                  | What it delivers                                                                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Structured job posting**               | Just over ninety fields covering identity, content, classification, experience, pay, location, skills, vacancies, application method, diversity, compliance and recruiter contact. |
| **Six-step posting wizard**              | Guided creation with live suggestions for titles, skills, locations and departments, required-field checks, and a client-company field for consultancy accounts.                   |
| **Templates and drafts**                 | A posting is saved as a named company template for reuse, and the form autosaves every thirty seconds and offers the draft back.                                                   |
| **Screening questions**                  | Up to twenty questions per job — free text, yes/no, multiple choice or numeric — each with required, deal-breaker and a private ideal answer.                                      |
| **Scheduled publishing**                 | A posting can be set to go live at a chosen date and time; the platform publishes it within five minutes of that moment.                                                           |
| **Preview and strength meter**           | The final step renders the listing as candidates see it and scores twelve optional signals out of 100, with advice on what to add.                                                 |
| **Plan-driven posting rules**            | The plan caps locations per post, how long it stays live and whether urgency flags apply; chosen dates are clamped, never rejected.                                                |
| **Paid promotions**                      | Top listing boost, top search visibility and the red urgent badge add ranking weight; an explicit candidate sort still overrides scoring.                                          |
| **My Jobs**                              | Every listing filtered by open, closed, draft or expired, with visits, applications, seats filled, salary in lakhs, state badges and row actions.                                   |
| **Job control room**                     | One page per role: stats, pipeline strip, every structured field, screening questions, walk-in details, recommended candidates and the newest applicants for one-click action.     |
| **Editing a live posting**               | A single eight-card form edits any field including expiry; concurrent edits are refused rather than overwritten, and search and Cloud Talent re-sync.                              |
| **Cloning**                              | Duplicates a listing as a fresh draft with all content and screening questions but no applications, visits or expiry, to re-run a role.                                             |
| **Vacancy accounting and closing**       | Offline hires are recorded against declared openings; the job closes itself once all seats fill, and manual closing notifies every candidate who applied.                          |
| **Expiry, renewal and nudges**           | Expired postings leave search automatically, employers are warned three days ahead, and daily nudges flag jobs with no applications and dormant accounts.                          |
| **Publishing fan-out**                   | Each posting is indexed for search, geocoded, matched to candidates, announced to followers, sent to Google Cloud Talent and to search engines.                                    |
| **Content moderation**                   | Titles, descriptions and requirements are screened against a maintained fraud-term list at posting time, with a human queue for review, flagging and removal.                      |
| **Public listing privacy**               | Recruiter and walk-in contact details, internal references, notes and moderation state never appear publicly, and undisclosed salaries are masked for every visitor.               |
| **Assisted posting**                     | The Hire Adda team can post a job on a company's behalf, choosing the company directly, notifying the owner, and recording who acted.                                              |
| **Confidential and non-public postings** | A posting can be marked confidential, opted out of the public board and search engines, or flagged internal so it never appears in search; hidden listings report as not found.    |
| **Embeddable job widgets**               | Companies place their live Hire Adda listings on their own website using embeddable widgets supplied by the platform, so the careers page stays current without manual copying.    |

### Applicant Management

| Feature                          | What it delivers                                                                                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Application record**           | Each application carries the live candidate profile, a resume snapshot, cover letter, screening answers, match score, arrival source and a timestamp per stage.        |
| **Cross-job inbox**              | Every application across all jobs in one list, searchable by candidate name, filtered by stage, and sorted by newest, oldest or match score.                           |
| **Per-job applicant list**       | The same pipeline narrowed to one role, with richer cards, a Viewed tab, live application and unlock quota bars, and an allowance upsell.                              |
| **Single application view**      | The decision screen: progress timeline, screening answers beside the employer's own ideal answers, cover letter, match score, job details and the legal actions.       |
| **Nine-stage pipeline**          | Applied, viewed, shortlisted, selected, interview scheduled, offered, hired, rejected and withdrawn, with only legal moves offered and terminal stages locked.         |
| **Candidate notifications**      | Every stage change reaches the candidate in-app, by mobile and browser push, by email, and over WhatsApp for interview and offer messages.                             |
| **Match score**                  | Every application and recommendation carries a fit percentage from thirteen weighted dimensions led by skills, experience and salary, reported dimension by dimension. |
| **Candidate profile view**       | The full tabbed profile — experience, education, skills, projects, achievements — plus every application that candidate has previously made to this employer.          |
| **Rejection handling**           | Rejection runs through a confirmation dialog collecting a reason, notifies the candidate, then sends one set of up to five alternative roles later.                    |
| **Shortlist without applying**   | Employers pull a searched or saved candidate straight into a job's pipeline at shortlisted or selected stage; the candidate is notified immediately.                   |
| **New application alert**        | The moment a candidate applies, the employer is alerted naming the candidate and the role, in-app, by mobile and browser push, by email and over WhatsApp.             |
| **Applications awaiting review** | A daily summary of applications nobody at the company has opened, plus a reminder for any left untouched for forty-eight hours, grouped into one message per employer. |

### The Talent Database

| Feature                          | What it delivers                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Candidate keyword search**     | Free text matched across all fields, title, skills, designation or company, with any/all rules, plus/minus/quoted operators, typo tolerance and synonyms.                                        |
| **Filter set**                   | Roughly sixty filters across skills, experience, location, employment, pay, availability, education, demographics, accessibility, verification and recency, with live counts beside each option. |
| **Result layouts and sorting**   | List, compact and map views with a skill-match pill against the employer's own open roles, and eight sort orders including match, salary and distance.                                           |
| **Geographic search**            | Employers search by city, by browser location or by panning a map, with radius options from five to two hundred kilometres and distance ranking.                                                 |
| **Saved searches and alerts**    | Any filter combination is saved under a name, re-run in one click or turned into an alert; searches also live in shareable links.                                                                |
| **Fair search metering**         | Search credits are charged once per candidate ever seen, not per page, so repeat searches, paging back and filter changes cost nothing extra.                                                    |
| **Contact unlocking**            | One credit reveals a candidate's email and phone permanently; applicants and unlimited plans are free, and locked contacts are stripped server-side.                                             |
| **Protected resumes**            | Resume files are never handed over as raw links. Downloads run through short-lived signed links issued only after the paywall is satisfied.                                                      |
| **Bulk actions and export**      | Selected candidates can be saved, shortlisted, unlocked with a per-candidate tally, compared three at a time, or exported as spreadsheets and resume archives.                                   |
| **Saved candidates and lists**   | A free saved bucket with private notes, plus named colour-coded lists with per-member notes and a record of which recruiter added each candidate.                                                |
| **Recommended candidates**       | Every job carries AI-matched candidates with percentage scores, and an account-level recommendation is built from the employer's five most recent open postings.                                 |
| **Search candidates from a job** | Publishing a posting opens the talent database with a search built from its skills, location, experience, education and pay ceiling; a Find Candidates button repeats this for any live role.    |
| **Similar candidates**           | Every candidate profile offers up to ten look-alike profiles, five by default, matched on skills, current role, headline, industry, location and company, for building a comparable shortlist.   |
| **Unlock history**               | A paginated record, newest first, of every candidate the account has ever unlocked, so contacts already paid for are found again without repeating the search.                                   |
| **Candidate presence indicator** | An online or last-seen dot beside a candidate, drawn from live presence data, showing nothing at all when no record exists rather than a misleading grey marker.                                 |

### Teams and Seats

| Feature                   | What it delivers                                                                                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Team invitations**      | Colleagues are invited by email to a single-use link valid for seven days, tied to the invited address, with re-invites refreshing rather than duplicating. |
| **Roles and permissions** | Owner, Admin and Recruiter, with authority over the team and over billing clearly separated; an Admin can never remove or demote the Owner.                 |
| **Shared credit pool**    | Every seat draws on the owner's plan rather than buying their own, with balances updating live on every screen and concurrent spending handled safely.      |
| **Per-seat usage report** | Owners and Admins see consumption per person by credit type over seven, thirty or ninety days, including members who have spent nothing.                    |
| **Removal and handover**  | Seats are revoked with their history kept and their work retained by the company; ownership transfer moves billing to another active member.                |

### Insights and Reporting

| Feature                        | What it delivers                                                                                                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Employer dashboard**         | Five headline counters with week-on-week movement and trend lines, live plan quota bars, profile completeness and a recent-activity timeline after sign-in.                    |
| **Hiring efficiency metrics**  | Typical time to hire, hire rate, hiring velocity and a funnel of how far each applicant got, plus an advisory naming the weakest transition.                                   |
| **Hiring analytics report**    | Seven tabs for any dates against the period before: what needs the team, every job side by side, applicants, CV database, company page, team and plan, and services.           |
| **Analytics export**           | The open tab as a spreadsheet file or every tab as one Excel workbook: money in rupees, India's times, and no text that can run as a formula.                                  |
| **Reputation and reviews**     | Overall rating, star distribution, seven criteria averages and a comparison against the industry average, with any review reportable to the Hire Adda team.                    |
| **Recurring employer digests** | Recurring summaries of new candidates matching open roles, fresh results on saved CV searches, and a Monday review of the hiring week, each on a daily, weekly or off cadence. |

### Plans, Credits and Billing

| Feature                          | What it delivers                                                                                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Employer plan line-up**        | Offerings across four families — job posting, CV database, assisted hiring and Vendor Connect — each with a stated validity and GST-inclusive price.             |
| **Credit ledger**                | Job posts, applications, CV unlocks, search results, seats, lead reveals and matched CVs are counted, spent nearest-expiry first and ledgered permanently.       |
| **Capability gating**            | Locked features stay visible with a plan chip and open an upgrade prompt naming the capability, the plan carrying it and its price.                              |
| **Multi-quantity purchase**      | Up to three units of Standard, Premium, CV Lite or CV Pro in one order, multiplying credits while leaving validity, seats and capabilities unchanged.            |
| **Upgrades and downgrades**      | A higher plan retires the lower one, rolls unused credits forward within caps and charges only the pro-rated difference; downgrades await period end.            |
| **Expiry and renewal reminders** | Plans expire on an hourly sweep, with reminders seven, three and one day ahead by app, email, WhatsApp and push, and failed renewals retried.                    |
| **GST invoicing and payments**   | Razorpay checkout over UPI, cards, net banking, wallets and EMI, with automatic numbered GST invoices, correct place-of-supply tax splits and coupon validation. |
| **Refunds and clawback**         | Requests within two days are reviewed by a person; an approved refund returns money, reclaims unspent plan credits proportionally and updates the invoice.       |
| **Credit visibility**            | Balances appear on the dashboard strip, the credits page, plan family and detail pages and the unlock button, updating live across every open tab.               |

---

## 3. Assisted Hiring and Vendor Connect

### Assisted Hiring service

| Feature                      | What it delivers                                                                                                                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Assisted Hiring plan**     | One-time ₹1,499 engagement: a named specialist runs a requirement call, sets the job post up, emails four to five matched CVs within seven days.                   |
| **Instant request creation** | Razorpay payment capture opens the sourcing request automatically, seeded with the buyer's contact details and seven-day expiry, with no manual triage step.       |
| **Employer status page**     | An editable requirement brief — role, skills, location, budget, notice period — beside a five-step timeline showing status, call time and the assigned specialist. |
| **Service discovery**        | Offered in the employer sidebar, on the pricing page, and as a banner in the job-posting wizard for employers without the plan.                                    |

### Running the engagement

| Feature                  | What it delivers                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Specialist queue**     | Internal console listing paid requests oldest-unstarted first with inline claim, opening a workspace holding the brief, internal notes and curated profiles.                   |
| **Workflow permissions** | Nine separately grantable actions — view, claim, schedule call, start sourcing, add profile, remove profile, deliver, complete, cancel — so sourcers cannot close engagements. |
| **Shortlist curation**   | Candidate cards carrying headline, experience, location, CV link and recruiter notes, capped at ten per request, including CVs sourced outside the platform.                   |
| **Shortlist delivery**   | Delivery emails the employer profile cards plus a personal message and sends a WhatsApp alert to verified numbers, then marks the request delivered.                           |
| **Audit and export**     | Every staff action is audited and mirrored in the admin activity feed; the queue exports to spreadsheet, with columns holding personal data flagged.                           |

### Vendor Connect subscription

| Feature                          | What it delivers                                                                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vendor Connect plan**          | ₹199 monthly capability layered onto an employer account, opening the lead inbox, hiring job board, public listing, priority matching and WhatsApp support.                                             |
| **Vendor Connect hub**           | Employer-side home for the capability, showing a profile set-up prompt, a subscribe card explaining the monthly fee, or the live dashboard with profile status, recent leads and support.               |
| **Vendor profile setup**         | Three-step wizard for business basics, services, industries and coverage, with browser logo cropping, a permanent public web address and a visibility switch.                                           |
| **Partner directory**            | Visitors browse recruitment partners without logging in, searching and filtering by service, industry and location, with verified partners listed first and star ratings.                               |
| **Partner public business page** | Each partner holds a permanently addressed public page carrying the full description, coverage, contact email and phone, reviews and a send-a-requirement button, open to visitors without an account.  |
| **Entitlement-driven listing**   | Public visibility follows the live subscription: when a partner's entitlement lapses they leave directory search and their public page stops resolving immediately, with no manual step for operations. |

### Routing work to partners

| Feature                 | What it delivers                                                                                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Direct requirements** | Any employer, subscriber or not, sends a requirement from a partner's public page, optionally linked to a live job; duplicate sends are refused.                           |
| **Automatic matching**  | Employers describe a role; the platform scores partners on shared services, locations and industries and previews the shortlist before anyone is contacted.                |
| **Lead inbox**          | Partners work incoming requirements across five status tabs, answering each once, alerted by in-app notice, email, mobile push, web push and WhatsApp.                     |
| **Reply notifications** | When a partner answers, the sending employer is notified in-app, by email, mobile push and web push, naming the business and decision and quoting the reply.               |
| **Sent requests**       | Employers track requirements they sent with per-status counts and partner replies; unanswered requirements expire after fourteen days rather than sitting pending forever. |

### Hiring job board and oversight

| Feature                    | What it delivers                                                                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Hiring job board**       | Subscribed partners browse other employers' open vacancies with keyword, location, salary and engagement filters — new, contacted, saved — plus free unlimited bookmarks.   |
| **Metered contact reveal** | One lead credit reveals a poster's contact person, email and phone; repeat views are free, confidential postings refused, every reveal audited and disclosed.               |
| **Partner ratings**        | Employers rate partners one to five stars with written feedback, one rating each; reviews backed by real working history are badged verified.                               |
| **Partner administration** | Operations console to search partners, grant verification, force-hide with a reason and delete reviews, with lead history permission-scoped and network analytics reported. |

---

## 4. Administration and Staff Control

### Staff Roles and Access Control

| Feature                            | What it delivers                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Two staff roles**                | Super-administrators hold every capability by role and cannot be locked out; administrators start with nothing and are granted access deliberately.                                        |
| **Permission catalogue**           | 377 named permissions across nineteen business areas, 361 grantable and 69 flagged sensitive, driving navigation, the grant editor and server enforcement.                                 |
| **Area grants with exceptions**    | Grant a whole area including capabilities shipped later, then deny one part; the most specific rule wins and denials beat allowances.                                                      |
| **Ready-made and custom roles**    | Support Agent, Content Moderator, Growth, Billing Operations and Read Only Auditor ship configured; editing any role changes every holder's access immediately.                            |
| **Time-boxed reasoned grants**     | Grants and role assignments carry an optional expiry and written reason, enforced at the moment of use, not by cleanup.                                                                    |
| **Access control centre**          | Access matrix, reverse lookup by permission, role management, staff activity and session locks, plus explain-a-decision and copying one colleague's access to another.                     |
| **Layered enforcement**            | Navigation, page and server each re-check access; withheld data is named rather than shown empty, and sixteen self-referential permissions stay undelegable.                               |
| **Mandatory staff two-factor**     | Every console request re-checks two-factor is on; super-administrators set it up, disable it and reissue backup codes when a device is lost.                                               |
| **Staff accounts and credentials** | Only owners create staff, with password and breach checks; code-verified email, mobile, WhatsApp and password changes, and removal stripping grants before demotion.                       |
| **Audit trail**                    | Tamper-evident record of consequential actions with actor, record, reason, address and browser; free-text content is redacted and WhatsApp entries hidden from administrators.             |
| **Staff activity feed**            | Automatic ninety-day record of every change made across the console, including refusals and abandoned actions, filterable by staff member, area and window.                                |
| **Presence and edit locks**        | Shows who is viewing or editing a record, makes colleagues' forms read-only, and refuses saves built on a version since changed.                                                           |
| **Subject-scoped staff access**    | Around twenty-five staff operations read the target account's own type and demand the matching candidate or employer permission, so an agent scoped to candidates cannot act on employers. |
| **Own-access self-service view**   | Every staff member holds a read-only card answering what they are allowed to do, grouped by business area with exceptions listed separately, so a missing permission can be named exactly. |

### The Operations Console and Platform Controls

| Feature                          | What it delivers                                                                                                                                                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Operations dashboard**         | One landing page for both staff roles, each part by permission: every queue with work waiting, eight figures against the period before, a 30-day chart, what people did last, searches that found nothing, and a card for every console. |
| **System health and stream lag** | The database, search, cache and event stream checked live and named in words, with how many events are still to be handled, so trouble shows before customers feel it.                                                                   |
| **Event recovery tooling**       | Failed events with what each was and why it failed, to replay or dismiss, plus a replay of past events by time and kind that counts them and warns first; super-administrators only.                                                     |
| **Background queue monitor**     | Every work queue with what waits, runs, is set for later and failed; a failure's reason, and a button to run that job again.                                                                                                             |
| **System configuration editor**  | Searchable settings store showing each value with its description, saving only when changed and recording it; maintenance and watermark defaults set here.                                                                               |
| **Feature flags**                | Read view of sixteen runtime switches, each a kill switch letting the team disable an external dependency without a deployment.                                                                                                          |
| **Maintenance mode**             | Turns the platform into a service-unavailable response with a custom message and return time, while public content and health checks continue.                                                                                           |
| **Custom report builder**        | Columns, date fields, filters and format across 42 datasets, exporting CSV, Excel, JSON or PDF up to a hundred thousand rows.                                                                                                            |
| **Fixed exports and governance** | User directory and job postings as Excel plus an analytics PDF; personal-data columns are opt-in per run, recorded, and exports monitored.                                                                                               |
| **Live platform event viewer**   | The latest things the platform announced, in plain words, from a rolling buffer of the last thousand; super-administrators only.                                                                                                         |

### Account and Company Administration

| Feature                                 | What it delivers                                                                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **User roster**                         | Every candidate and employer with search, role and status filters plus profile completeness, last-active and verification filters; staff accounts are structurally excluded.                      |
| **Account lifecycle actions**           | Suspend with a written reason and optional duration, unsuspend, deactivate, reactivate, change role, delete, and a two-step code-verified password reset.                                         |
| **Bulk user operations**                | Export to spreadsheet or Excel, notify in-app and by email, suspend and activate across a selection, narrowed to customer accounts first.                                                         |
| **Account record**                      | Six tabs covering identity, sessions, the profile editable in place, applications or job posts, audit history, verifications and code-verified credential changes.                                |
| **Employer team administration**        | Every multi-seat team with owner, seats, pending invitations, plan status and thirty-day consumption, plus force-revoke of a seat against a recorded reason.                                      |
| **Vendor oversight**                    | Verification and visibility switches, lead volume, contact reveals, ratings and per-review deletion, with leads and reviews gated as third-party data.                                            |
| **Follow-graph audit**                  | Read-only totals and leaderboards for most-followed companies and most-active candidates, with drill-down lists; staff cannot follow or unfollow for anyone.                                      |
| **Resume watermark toolkit**            | Watermarks candidate CVs at download, with archive downloads capped at a hundred and a separate off-platform CV library creating no user accounts.                                                |
| **Staff-provisioned customer accounts** | An administrator holding the account-creation permission opens a job seeker or employer account on someone's behalf; the same request is refused outright if it attempts a staff account.         |
| **Staff-assisted session revocation**   | Support staff holding the grant view another user's active sessions and end one or all of them, helping a customer who reports a device they no longer control.                                   |
| **Off-platform candidate library**      | Candidates with no account, added singly with several CVs or by bulk folder import, each carrying contact details, headline, notes, tags and source, editable and individually or bulk deletable. |
| **Multi-seat team analytics**           | On Platform Analytics: companies with a team, members and those here in the period, invitations, requests to join, members by role, and the companies that use their plans most.                  |

### Moderation and Content Quality

| Feature                           | What it delivers                                                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Job moderation queue**          | Every posting with tiles and filters; approve, reject with a reason, flag to draft, edit, delete, plus bulk approve and delete.                                                  |
| **Staff job authoring**           | A seventy-field editor usable on any company's post, and a ten-field quick-poster for client postings that deliberately bypasses plan limits.                                    |
| **Prohibited-keyword screening**  | Job text and candidate headlines are screened before saving, two terms refusing the submission; staff edit the list from the console.                                            |
| **Review spam screening**         | Six signals from profanity to leaked phone and tax numbers hold suspect reviews, alongside self-review bans, duplicate checks and community reporting.                           |
| **Review moderation queue**       | Three tabs over the real public review card with approve, flag, reject and delete, each separately gated, capturing an optional reason.                                          |
| **Verification review**           | Candidate and employer requests with service-level tracking, escalation, deadline setting and previous-employer email checks; decisions are narrowed to the applicant's type.    |
| **Curated listings console**      | Eight collection types driving the mega-menu, footer and landing pages, with drag-and-drop ordering, visibility toggles and search metadata; edits clear the cache.              |
| **Public field filtering**        | A fixed filter strips recruiter contact details, internal notes, moderation state and company registration numbers from every public job and company response.                   |
| **Application monitoring**        | Read-only platform-wide view of the hiring funnel with summary cards, a thirty-day volume chart, status distribution and filters; application state is unchanged.                |
| **Per-company review moderation** | The approve, flag, reject and delete controls repeated inside a company's record, showing every review of that company across all statuses so a dispute is handled in one place. |

### Customer Support

| Feature                                | What it delivers                                                                                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Public help centre**                 | 79 questions in six languages across six categories, with typo-tolerant search, remembered language choice and markup surfacing answers in search results.                                |
| **Contact form and inbox**             | A public form storing the enquiry, opening a tracked guest ticket and emailing support; staff filter unread, mark read and delete.                                                        |
| **In-product help desks**              | Candidate and employer dashboards carry role-specific FAQs, the customer's own ticket history with status tabs, and a form raising a new ticket.                                          |
| **Agent ticket workspace**             | A filterable queue with four measurement tiles, and a ticket screen carrying the conversation, public replies, internal notes, assignment, status and timestamps.                         |
| **Ticket automation and alerts**       | Replies, assignment and resolution move status and stamp the response clock; events reach staff and customers in-app, by push, email and WhatsApp.                                        |
| **Priority support entitlement**       | Tickets from accounts holding priority or dedicated support are raised to high priority, and those customers see a direct WhatsApp card.                                                  |
| **Support analytics**                  | Six tiles over a chosen date range with charts for category, daily created against resolved, satisfaction and status, plus recent escalations.                                            |
| **Published support channels**         | A public contact page listing help centre, contact form, email, phone and WhatsApp with stated response targets, a live office-hours badge in Indian time, and a mapped postal address.   |
| **Site-wide WhatsApp button**          | A floating WhatsApp support control on every public page, a compact disc on desktop and a combined button carrying the channel link on mobile, with one instance at any width.            |
| **Dedicated employer helpline**        | A phone number shown throughout the employer journey: the shared toll-free line before sign-in, replaced by a dedicated employer helpline number once inside the dashboard or onboarding. |
| **Ticket satisfaction and escalation** | A resolved ticket asks its raiser to rate it satisfied, neutral or not satisfied with a comment; a not-satisfied rating reopens it and alerts every active super-administrator.           |

### Billing Operations

| Feature                          | What it delivers                                                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Financial dashboard**          | Eight headline figures including revenue, recurring revenue, success and refund rates, a thirty-day chart, and an action queue linking five queues.                           |
| **Orders and overrides**         | Every order with search, twelve-state filtering, CSV export and a detail page; mark paid by hand or force cancel, reason required.                                            |
| **Transactions**                 | Every payment attempt by method and state, with authorised, captured and refundable amounts, Razorpay failure diagnosis, retry capture and refund.                            |
| **Refund request queue**         | Customer requests wait on a human decision, with the two-day window flagged when missed, partial approval, speed choice and decline notes.                                    |
| **Refund processing**            | When money leaves, order, payment, invoice and ledger update together, credits are clawed back proportionally, coupon uses released and the customer notified.                |
| **Disputes and settlements**     | Chargebacks with respond-by deadlines and status, and Razorpay payouts broken into payment, refund, adjustment and tax lines for bank reconciliation.                         |
| **GST invoicing**                | Every paid order raises a tax invoice on an unbroken financial-year sequence, with CGST and SGST or IGST split and voiding.                                                   |
| **Manual entitlement grants**    | Grant a plan without payment, for a bank transfer or negotiated pilot, behind its own permission with mandatory notes and audit.                                              |
| **Coupons**                      | Five discount types with targeting by account type, plan and named customers, redemption caps, automatic best-coupon selection at checkout, and analytics.                    |
| **Enterprise quotes**            | Enquiries from anyone including guests, bot-protected by Cloudflare Turnstile, tracked across eight states with a twenty-four-hour response deadline and private plan offers. |
| **Subscriptions and dunning**    | Recurring plans with mandate health, pause, resume and two cancellation modes, plus four retries over a week and a grace period.                                              |
| **Payment fraud controls**       | Eight risk signals with thresholds tunable from the interface, a review queue offering clear, block or refund-and-block, plus manual customer flagging.                       |
| **Payment event reconciliation** | Fourteen Razorpay event types recorded, signature-verified, de-duplicated and replayable, with a scheduled status poll catching any payment the event stream missed.          |
| **Ledger and billing audit**     | A typed money journal with CSV export, a per-customer dossier of spend, orders, subscriptions and refunds, and a checksummed billing audit trail.                             |
| **Entitlement revocation**       | A plan granted by hand can be withdrawn against a recorded reason, which cancels the entitlement and clears any plan change already scheduled against it.                     |

---

## 5. The WhatsApp and Email Suites

### WhatsApp: the shared team inbox

| Feature                                  | What it delivers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Shared team inbox**                    | Three-pane live inbox, fifty conversations a page, with scopes, sorting, awaiting-reply, label, date and number filters kept in the address, pins and eleven bulk actions.                                                                                                                                                                                                                                                                                                                                                                            |
| **Composer and sending**                 | Text with all eight of WhatsApp's formats and their shortcuts, templates, eleven interactive kinds including photo, video and product carousels, files, stickers, saved replies picked by typing "/", the FAQ sent by hand, quotes and forwards, drafts, an offline queue and retry.                                                                                                                                                                                                                                                                  |
| **Every incoming message kind**          | Polls, view-once media and other content WhatsApp withholds are named with what to do; edits keep earlier versions and deletions stay visible, marked "Deleted by the customer".                                                                                                                                                                                                                                                                                                                                                                      |
| **Usernames and user IDs**               | Customers who hide their number behind a WhatsApp username are kept by Meta's user ID beside the number, answerable, searchable by @username, suppressible and erasable.                                                                                                                                                                                                                                                                                                                                                                              |
| **WhatsApp Business app on the number**  | Replies typed in the Business app, its imported chat history and its address book appear in the inbox, labelled, without alerts or automations firing.                                                                                                                                                                                                                                                                                                                                                                                                |
| **Media handling**                       | Images to 5 MB, video and audio to 16 MB, documents to 100 MB, plus locations and contact cards, scanned for dangerous content and archived in Cloudflare R2.                                                                                                                                                                                                                                                                                                                                                                                         |
| **Conversation details panel**           | Contact card with lifecycle stage, assignment, labels, snooze, bot pause, media gallery, campaign and order history, notes with @mentions, and a Platform 360 view: a candidate's profile, applications and saved jobs, an employer's company, jobs and plan.                                                                                                                                                                                                                                                                                         |
| **Satisfaction and service levels**      | One-tap rating request scoring good, okay or bad with the customer's comment, plus first-response and resolution times counting only human replies, both shown in analytics.                                                                                                                                                                                                                                                                                                                                                                          |
| **Routing, reply targets and wallboard** | New chats given to an agent who is online and under their limit, by rules on labels, language and number, in turn or to the least busy; first and next reply targets warn the assignee and tell the managers when a chat is overdue, with a live timer on each waiting chat; low ratings alert the managers (every agent when none is marked); inbox filters for replies due soon or overdue; a live wallboard; "Ravi is replying" in a thread.                                                                                                       |
| **Free assistant**                       | Suggested replies from the FAQs and saved replies, what a chat is about and the customer's mood (English, Hindi and Hinglish), a summary and a handoff note, FAQ answers to questions in the customer's own words, a handoff to a person when they ask for one or no FAQ answers, optional intent tags and inbox filters by mood and topic, all on Hire Adda's own server; translation both ways (customers' messages as they come, if an agent wants) and written summaries with Chrome's built-in AI where the browser has it. Nothing is paid for. |
| **Media library**                        | Files the team sends again and again (brochures, price lists, photos), uploaded once and sent from any chat with their caption.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Delivery fallback**                    | A message WhatsApp could not deliver (or refused outright) marks its chat "Follow up" with the reason until the customer writes again; a campaign can mark everyone it could not reach in one go; Hire Adda users can be emailed the message instead (a setting, one a day per person).                                                                                                                                                                                                                                                               |
| **WhatsApp groups**                      | Groups on the business number (blue tick needed, up to 8 people besides the business): invite links copied, reset or sent, join requests approved, members removed, messages and files sent and pinned.                                                                                                                                                                                                                                                                                                                                               |

### WhatsApp: templates, contacts and automation

| Feature                              | What it delivers                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **24-hour service window**           | Meta's free-form messaging rule enforced on every send path, scheduling included, with a live countdown and schedule and send-template buttons once it closes.                                                                                                                                                                                                                                                                                        |
| **Template library**                 | Mirrors Meta's approved templates with six-hourly sync, instant pushes, single-template refresh, drafts, editing, deletion, Meta's instant-approval library and per-template figures.                                                                                                                                                                                                                                                                 |
| **Template builder**                 | Three categories and 21 languages, headers, ten buttons of five kinds, named variables, carousels, one-tap code autofill and delivery deadlines, plus marketing coupon, offer and catalogue blocks.                                                                                                                                                                                                                                                   |
| **Platform message templates**       | Sixty-eight approved templates carrying one-time passwords, job alerts, application updates, billing receipts, security alerts and profile and set-up reminders, sent automatically and checked against consent.                                                                                                                                                                                                                                      |
| **Keyword rules and FAQ menu**       | Rules answer, or hand to a person, on defined words in priority order; a tappable ten-entry FAQ list responds to trigger words, beside ice breakers and slash commands. Answers, welcome and away messages and saved replies can each be any WhatsApp message: a photo, a document, buttons, a list, a form, a location or a template.                                                                                                                |
| **Automations**                      | When something happens to a contact (a message, a tag, a field, a stage, an order, a click, a form, a rating, a conversion, a score, an opt-in or opt-out) or time passes (a date field, no reply, inactivity), and the contact matches conditions, steps run: tag, set a field or stage, score, send a message or template, start a bot or a drip, assign, tell someone, call a webhook, wait.                                                       |
| **Contact fields and lead scoring**  | Typed fields (text, number, yes/no, date, choice) checked on entry and usable in segments, lifecycle stages, and points for what contacts do, with limits and a window.                                                                                                                                                                                                                                                                               |
| **Bot flows**                        | Multi-step conversations, started by trigger words or by hand from a conversation, that ask questions, branch on buttons, ask for a location, send a form and wait for it, save answers and hand off to a person, branch on conditions, wait, call an API, tag, jump to another flow, with drop-off per step, a simulator and published versions; every message they send, retries and cancel messages included, can be any kind of WhatsApp message. |
| **WhatsApp Flows**                   | Meta's in-chat forms designed, uploaded, published and retired from the console, their text formatted in Meta's own syntax for Flows (lists, links, rich text blocks with headings, tables and images), built with photo and document uploads, date ranges, chips, menus, images, conditional fields and live choice lists, sendable from any conversation (drafts too, for testing), with every submission readable per flow and linked to its chat. |
| **Ready-made WhatsApp forms**        | Three live forms Hire Adda answers screen by screen: a job finder over live openings, application status for verified candidates, and an employer hiring enquiry that suggests plans and files a lead.                                                                                                                                                                                                                                                |
| **QR codes and chat links**          | Editable QR codes and short links that open a chat with a message already typed, downloadable as PNG or SVG, up to 2,000 per number, plus plain wa.me links.                                                                                                                                                                                                                                                                                          |
| **Ad welcome messages**              | Welcome sequences for click-to-WhatsApp ads, with a greeting, a message typed for the customer and up to four suggested questions, created here and picked in Ads Manager.                                                                                                                                                                                                                                                                            |
| **Template groups**                  | Templates gathered by purpose and read together from Meta as sends, deliveries, reads, link clicks and spend, over up to ninety days.                                                                                                                                                                                                                                                                                                                 |
| **Catalog and orders**               | A bound Meta catalog for single and multi-product messages and catalog templates, a cart switch, and customers' orders shown in the thread and the contact's history.                                                                                                                                                                                                                                                                                 |
| **Auto-reply and business hours**    | Welcome and away messages on a timezone, daily windows and holidays, an Online/Away switch and loop protection; new customers are greeted as they open the chat.                                                                                                                                                                                                                                                                                      |
| **Contact book**                     | Consent, role, tag, block, do-not-contact and segment filters, background imports of 5,000 from five formats, duplicate merging, consent history, bulk actions and uncapped exports.                                                                                                                                                                                                                                                                  |
| **WhatsApp platform user directory** | Lists every Hire Adda account reachable on WhatsApp with the resolved number, its source, verification marker and contact status, opening the existing thread or a pre-filled template composer.                                                                                                                                                                                                                                                      |
| **Audience segments**                | Named, reusable audiences over tags, consent, platform status, role and up to 25 rules on recency, imported columns and campaign engagement, with live member counts.                                                                                                                                                                                                                                                                                 |
| **Consent and data rights**          | Self-serve opt-in, opt-out and opt-back-in keywords in many languages, a do-not-contact list checked on every send, data export and irreversible erasure of messages, media and identity.                                                                                                                                                                                                                                                             |

### WhatsApp: campaigns, measurement and governance

| Feature                               | What it delivers                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Broadcast campaigns**               | One approved template to a segment or an uploaded list of up to 20,000, with variable mapping and fallbacks, Meta pre-flight checks, cost estimate, blueprints, recurrence and test send.                                                                                                                                                                                                            |
| **Campaign safeguards**               | Four eligibility checks re-run at send time, red-rating and tier stops, business-hours holds, atomic launch and per-recipient claims, a circuit breaker and self-healing counters.                                                                                                                                                                                                                   |
| **WhatsApp A/B testing**              | Weighted template variants sent to a test sample, compared by rate, lift and 95% confidence, with the declared winner sent to the rest of the audience.                                                                                                                                                                                                                                              |
| **Control groups and best send time** | A share of a broadcast's audience held back at random, with the lift on replies, forms and purchases against it; each person sent at their own best hour within a day of the launch.                                                                                                                                                                                                                 |
| **Approval for large broadcasts**     | Campaigns above a set audience size launch only once someone other than the person who asked approves them; scheduled ones wait at their time.                                                                                                                                                                                                                                                       |
| **Send API**                          | Messages sent from a website or CRM through scoped keys, with idempotency and a limit per key.                                                                                                                                                                                                                                                                                                       |
| **WhatsApp drip sequences**           | Multi-step journeys with per-step templates, hour delays and conditions on whether the customer replied or clicked, advanced individually every five minutes rather than blasted to everyone.                                                                                                                                                                                                        |
| **Tracked links and conversions**     | A library of short links used in any message — replies, automations, bots, link buttons, campaigns — each click credited to its recipient, previews and scanners not counted, links editable and switched off with a branded page. Conversions are credited to the campaign sent before the sale, recorded in the console or posted by a website or CRM with named, revocable, address-limited keys. |
| **Click-to-WhatsApp ad attribution**  | Contacts arriving from a click-to-WhatsApp advertisement record the referring advertisement, its headline and click identifier as encrypted consent evidence, tracing advertising spend through to conversations and campaigns, and each ad's funnel: chats, those who wrote again, forms filled and purchases.                                                                                      |
| **Marketing Messages API**            | Marketing templates sent through Meta's marketing endpoint with delivery optimisation, automatic creative improvements, deadlines up to thirty days, an optional maximum price, and click, landing-page and conversion figures.                                                                                                                                                                      |
| **Conversions reported to Meta**      | Sales and leads recorded in the console or posted by a website are reported to Meta against the click-to-WhatsApp ad that started the chat, retried for a day and never sent twice.                                                                                                                                                                                                                  |
| **WhatsApp analytics**                | Date ranges, a number filter and CSV export over volume, response times, agent productivity, cost, opt-outs, clicks, ad sources, segments, cohorts and satisfaction, beside Meta's official figures.                                                                                                                                                                                                 |
| **Channel health monitoring**         | Quality, tier, send eligibility and token expiry for every connected number, pulled every fifteen minutes and pushed by Meta, with trend history and yellow and red alerts.                                                                                                                                                                                                                          |
| **Connected numbers**                 | Further WhatsApp numbers connected, tested and made default from the console with encrypted tokens, plus the business profile, number registration and two-step PIN.                                                                                                                                                                                                                                 |
| **Display name and blue tick**        | A number's display name changed from the console, with Meta's verdict and the re-registration deadline shown when it arrives, and Official Business Account requests.                                                                                                                                                                                                                                |
| **Flows encryption keys**             | Keys for WhatsApp Flows generated, uploaded, checked daily against Meta and rotated with a seven-day grace for forms already open; the private half stays encrypted on the server.                                                                                                                                                                                                                   |
| **WhatsApp webhooks**                 | The twelve WhatsApp events sent, signed and retried, to Hire Adda's own URLs, with test sends, secret rotation and a resendable delivery log; employers never receive them.                                                                                                                                                                                                                          |
| **System status and notices**         | Queue, worker and webhook health in settings, telling a quiet channel from a broken one, raw-event replay, failed-archive retry, and Meta's account notices as a staff banner.                                                                                                                                                                                                                       |
| **Console security and audit**        | Mandatory two-factor authentication, granular permissions separating drafting from launching, sixty sends per administrator each minute, and about 160 audited action types.                                                                                                                                                                                                                         |
| **Chatwoot bridge**                   | Optional mirroring of the channel into a self-hosted Chatwoot help desk, with its outbound messages routed back through Hire Adda's checks.                                                                                                                                                                                                                                                          |

### Email: the mail platform and deliverability

| Feature                         | What it delivers                                                                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Self-hosted mail server**     | Postfix, Dovecot, OpenDKIM and Fail2ban on Hire Adda's own machine with four mailboxes, so sending carries no per-message fee or provider dependency.      |
| **Mail authentication records** | SPF hard-fail, 2048-bit DKIM signing, DMARC quarantine with strict alignment, reverse DNS and enforced MTA-STS encryption, keeping mail out of spam.       |
| **Sending identities**          | Separate from-addresses with their own reply-to, caps and reputation score; five DNS checks run nightly, and unsigned identities cannot launch campaigns.  |
| **Warm-up ramp**                | A day-by-day sending schedule advanced each night for up to sixty days, introducing a new address gradually rather than tripping filters.                  |
| **Send governor and breaker**   | Hourly, daily, per-second and per-domain limits enforced across every server, with campaigns auto-paused when bounce or complaint rates pass threshold.    |
| **Transactional mail lane**     | Password resets, one-time passwords and status updates run on a separate queue, never suppressed and never unsubscribable, so marketing cannot delay them. |

### Email: audiences, content and campaigns

| Feature                           | What it delivers                                                                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Contact database**              | Contacts keyed by cleaned address, holding subscription state, engagement history, bounce and complaint counters, tags, custom fields, consent evidence and timeline.                   |
| **Contact import**                | CSV, Excel, JSON, vCard and pasted text up to 20,000 rows an import, with column mapping, de-duplication and optional double opt-in.                                                    |
| **Segments and static sets**      | Saved filters that re-resolve to whoever matches today, and frozen membership lists for audiences needing stability, with dynamic audiences freezable into sets.                        |
| **Platform-user audiences**       | Registered candidate, employer and administrator accounts filtered by role and verification, synced into contacts before a role campaign resolves so newcomers count.                   |
| **Engagement-based targeting**    | Audience filters on opened since a date, clicked since a date, not emailed since a date including never emailed, and a maximum bounce count, enabling re-engagement and win-back sends. |
| **Template studio**               | Rich editing with a raw-HTML escape hatch, preview, test send, image upload, snippets, footers, twenty-deep version history and spam scoring.                                           |
| **Personalisation and rendering** | Seven built-in variables plus every custom field, rendered per recipient with branded layout, compliance footer, tracking parameters and signed unsubscribe links.                      |
| **Email broadcast campaigns**     | A wizard covering content, audience and delivery, with timezone-aware scheduling, batching and send rate, plus launch, pause, resume and cancel.                                        |
| **Recipient build and seeds**     | A reviewable list build applying suppression, blocking, subscription and frequency checks, freezing personalisation per recipient, and adding hidden seed mailboxes.                    |
| **Email A/B testing**             | Weighted variants with their own subject lines and templates, distributed proportionally when the list is built, each reporting opens, clicks and bounces.                              |
| **Email drip sequences**          | Steps with individual templates, subjects, hour delays and open- or click-based conditions, advanced per recipient every five minutes through the same pipeline.                        |
| **Email attachments**             | Ten files of fifteen megabytes each, twenty megabytes per message, staged to Cloudflare R2 and resolved once per batch for every send.                                                  |

### Email: tracking, inbound and operations

| Feature                             | What it delivers                                                                                                                                                                                                                         |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Open and click tracking**         | Per-recipient opens and clicks, with machine opens from Apple, Gmail and corporate scanners identified and excluded, plus counts for every individual link.                                                                              |
| **Bounce and complaint processing** | Delivery failures and spam complaints read back from mailboxes, attributed three ways, classified permanent or temporary, and suppressed automatically with counters recomputed.                                                         |
| **Per-message send log**            | Every attempt — sent, skipped or failed — records the outcome, the mail server's raw response, accepted and rejected addresses, transaction duration and error text, evidencing why a person missed a message.                           |
| **Reply inbox**                     | A shared team inbox over campaign replies with threading, status, assignment, labels, snoozing, notes, first-response tracking, send-later replies and bulk actions.                                                                     |
| **Campaign reply attribution**      | Every inbound reply is matched back to the campaign that prompted it and counted in that campaign's replied stage, giving real per-campaign reply figures rather than an inferred number.                                                |
| **Inbound automation**              | Keyword rules that reply, label, assign or resolve; a welcome-once and business-hours away responder with four loop guards; canned replies with shortcuts.                                                                               |
| **Consent and unsubscribes**        | Double opt-in, a preference centre, an unsubscribe register recording method and campaign, a six-source suppression list, subject-access export and enforceable erasure.                                                                 |
| **Bulk operations**                 | Thirteen operations across eight pages, select-all-across-filter, background processing above a thousand records with live progress, and fifteen-minute undo snapshots on destructive actions.                                           |
| **Email analytics**                 | Seventeen reports covering the funnel, engagement over time, open heatmap, top links, mail clients, devices, recipient domains and campaign comparison.                                                                                  |
| **Webmail client**                  | A separate IMAP and SMTP client for one-to-one correspondence, with encrypted credentials, conversation threading, live push, sandboxed rendering, drafts and forwarding.                                                                |
| **Email console security**          | Two-factor authentication required, roughly ninety permission rules separating roles, sixty send actions per administrator each minute, and audit records for everything.                                                                |
| **Live console updates and alerts** | Both WhatsApp and email consoles update without refreshing — new messages, read state, campaign progress, counters, bulk-job progress and mailbox changes — with toast alerts when a campaign auto-pauses or authentication checks fail. |

---

## 6. Reviews, Community and Reporting

### Company Reviews and Ratings

| Feature                       | What it delivers                                                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Anonymous company reviews** | Any visitor or candidate rates an employer on one overall and seven criteria scores, with likes, dislikes and work details, published anonymously.                               |
| **Company rating summaries**  | Pre-computed averages, star distribution, gender splits, top job profiles and an industry benchmark, reused on company cards, job cards and homepage widgets.                    |
| **Company reviews page**      | A public page per company with four statistic cards, facet filters, eleven one-click chips, five sort orders, helpful votes and social sharing.                                  |
| **Reviews as search content** | Each reviews page publishes structured rating data, a dedicated review sitemap and IndexNow pings, so new reviews reach search engines within minutes.                           |
| **Rate a company page**       | A standalone public review page where visitors pick the employer from a list shown before typing, verified companies first, then matched on name, simplified query and industry. |

### Trust, Moderation and Reputation

| Feature                         | What it delivers                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Review screening controls**   | A one-way device signature blocks duplicate anonymous reviews, six checks hold profanity, spam links and personal identifiers, and rate limits cap public actions. |
| **Report a review**             | Candidates and employers escalate abusive or fake content with a reason; three reports withdraw the review publicly and alert every super-admin.                   |
| **Moderation queue**            | Super-admins approve, flag, reject or delete reviews across flagged, reported and all tabs, with operator, reason and time recorded in the audit log.              |
| **Own-review visibility**       | Employers see every review of them, flagged and rejected included, and may report but not edit; candidates track and delete their own reviews.                     |
| **Recruitment-partner reviews** | Employers rate staffing partners one to five with optional text; ratings backed by a real working relationship carry a verified badge and sort first.              |

### Following and Company Community

| Feature                          | What it delivers                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Follow a company**             | Candidates follow any public employer from anywhere on the site; a guest who signs in returns to the company and the follow completes automatically.               |
| **Followed-company job feed**    | A three-tab page listing followed companies with open-job counts and ratings, one aggregated feed of their open jobs, and follow-related updates.                  |
| **Follow notifications**         | Followers are alerted when a company publishes a job or changes its profile, profile alerts capped at one daily, respecting notification preferences.              |
| **Follower lists and oversight** | Employers search everyone following them with headline, role and location, updating live; super-admins get read-only totals, leaderboards and audited drill-downs. |

### Reporting, Exports and Analytics

| Feature                          | What it delivers                                                                                                                                                                                                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Live staff dashboards**        | A dashboard with what needs staff now and who is on the site, and Platform Analytics: fifteen tabs for any dates against the period before, covering visitors, candidates, employers, jobs, applications, search, 44 features, messages, community, services, support, money, AI agents and collected jobs. |
| **One-click exports**            | Fixed user and job spreadsheets and a circulation-ready analytics PDF by date range, with staff accounts excluded from the user file; and Platform Analytics itself as CSV or Excel.                                                                                                                        |
| **Report builder**               | Forty-two datasets across people, hiring, revenue, risk, engagement, operations and ledgers, with chosen columns, date fields and filters, output as CSV, Excel, JSON or PDF.                                                                                                                               |
| **Trend reports over time**      | Four datasets — signups, job postings, application funnel and revenue — return one row per day, week or month bucket instead of per record, making growth and revenue trends reportable.                                                                                                                    |
| **Report preview**               | Operators see a row count and sample rows before generating a file, produced by the same validation and query path as the download, and granted as a separate permission.                                                                                                                                   |
| **Personal-data controls**       | Contact and financial columns are withheld unless deliberately requested, two-factor authentication is re-checked every request, and each run is audit-logged twice.                                                                                                                                        |
| **Background exports**           | Candidate spreadsheets, resume archives and self-service personal-data exports run on a queue with emailed time-limited links, which staff can watch or cancel.                                                                                                                                             |
| **Scheduled email reports**      | Six recurring emails: weekly hiring digest, job recommendations, dormant posting nudges, renewal reminders, expiry warnings and profile completion reminders, respecting notification preferences.                                                                                                          |
| **BigQuery analytics warehouse** | Platform events mirror into Google BigQuery for user growth, application funnel, popular skills, salary trends and posting trends, falling back to live data.                                                                                                                                               |
| **Staff and support analytics**  | A filterable staff activity feed with error rates and recent-editor warnings, alongside support-desk ticket statistics, first-response times and satisfaction reporting.                                                                                                                                    |
| **Visitor analytics**            | The platform's own page views: traffic and who is on the site now, every page's growth, fall and score, landing pages and what they lead to, journeys, entry points and calls to action, heatmaps, a visitor map and problems, against the period before, with automated visits left out.                   |
| **Needs-attention alerts**       | An hourly check raises alerts for falling visits or conversions, a silent tracker, missing pages, script errors, rage clicks and slow pages; staff acknowledge, snooze or resolve them.                                                                                                                     |
| **Campaign link builder**        | Staff make campaign-tagged links for posts, emails and WhatsApp messages and see the visits, engagement and conversions each brought.                                                                                                                                                                       |
| **Search patterns**              | When people search, how many words they type, what they find, how deep they go, and the places and filters they use, as heatmaps and charts against the period before.                                                                                                                                      |

---

## 7. Commerce, Billing and Payments

### Plans, Packaging and Discounts

| Feature                         | What it delivers                                                                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nine-plan catalogue**         | Nine published plans across candidate premium, job posting, CV database, assisted hiring and vendor connect, sold on public pricing pages and inside the product.                   |
| **Plan composition and gating** | Each plan bundles commercial terms, named feature switches and counted credit allowances, every switch enforced at posting, search, unlocking and badge display.                    |
| **Catalogue governance**        | Super-admin create, edit, publish and archive control, each behind its own permission, with a version record of every price, tax, validity or credit change.                        |
| **Free job post grant**         | Every new employer automatically receives one seven-day job post with fifty application capacity, granted at registration with no checkout, card or administrator action.           |
| **Multi-unit purchases**        | Standard, Premium, CV Lite and CV Pro can be bought up to three units per order. Credits multiply; validity and seats do not.                                                       |
| **Coupon engine**               | Percentage, flat, free-plan, first-month-free and trial-extension codes scoped by plan, role, user and redemption limit, with automatic selection of the largest applicable offer.  |
| **Enterprise quote requests**   | Public bot-screened form capturing company, volume, seats and budget, stamped with a 24-hour response deadline and paged to super-admins on four channels.                          |
| **Assisted Hiring intake**      | A paid Assisted Hiring order automatically opens the service brief in the operations queue, protected against duplication, so nobody re-keys the customer requirement.              |
| **Custom private offers**       | Sales mint a genuine private plan at the agreed price, validity, unlock count and seat count; the buyer accepts it and checks out normally.                                         |
| **Stacked plan grants**         | Repeat purchases of a plan run as separate grants rather than replacing each other. Credits pool, spending draws from the nearest expiry, and access lasts until the latest expiry. |

### Checkout and Payment Collection

| Feature                         | What it delivers                                                                                                                                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Razorpay checkout**           | Cards, UPI, net banking, wallets, EMI, pay-later and bank transfer, protected by a one-time key so a repeated click cannot create a second order.                                                           |
| **Saved payment methods**       | Customers save cards, UPI addresses, net banking selections and EMI arrangements, set a default and remove one. Card numbers never reach Hire Adda.                                                         |
| **Triple payment confirmation** | Browser callback, Razorpay webhook and a background poll each confirm payment independently, producing exactly one invoice, one plan activation and one customer message.                                   |
| **Webhook pipeline**            | Signature-verified, deduplicated, queued and retried processing of payment, subscription, refund, dispute, mandate and settlement events, with administrator replay of any stored event.                    |
| **Payment fraud screening**     | Background scanning for shared cards, attempt bursts, disposable email domains and blacklisted addresses or card ranges, with administrator-tunable thresholds and a review queue.                          |
| **Offline payment recording**   | Administrators mark cash and bank-transfer orders paid, force-cancel an order, or capture an authorised payment, producing the same invoice and plan activation.                                            |
| **Checkout retry and expiry**   | An abandoned payment can be reopened against the same order and receipt number, unpaid orders cancelled, and anything unpaid after thirty minutes closed automatically. Expired upgrade quotes are refused. |
| **Checkout attempt log**        | An append-only record of every touch on an order, from creation to each gateway outcome, stamped with IP address, browser and device fingerprint, for disputed-charge investigations.                       |

### Tax, Invoicing and Billing Identity

| Feature                                         | What it delivers                                                                                                                                                                           |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Tax-inclusive pricing engine**                | One calculation behind every rupee figure: list price by quantity, coupon, pro-rata credit, then tax derived backwards. All amounts held as whole paise.                                   |
| **GST place of supply**                         | Buyer location resolved from billing address, IP lookup, GST number then default, classifying each sale as within-state, inter-state, export or exempt.                                    |
| **GST invoices and numbering**                  | Gapless financial-year invoice numbering, separate from the receipt series and allocated atomically, with seller, buyer, tax region and the money breakdown frozen at issue.               |
| **Invoice PDF**                                 | A4 document printing state name, total in words, seller registration details, payment provenance, retention period and refund window, stored on Cloudflare R2.                             |
| **E-invoice readiness**                         | The full government e-invoice document is built and stored for every invoice, ready to submit when turnover crosses the mandatory submission threshold.                                    |
| **Billing addresses**                           | Customers keep named billing addresses with validated postcode, state code and GST number. An address referenced by an issued invoice cannot be deleted.                                   |
| **Full tax document set**                       | Tax invoices, credit notes, proforma invoices and receipts are all issued from the same engine. Finance can void a document with a reason or force its PDF to be rebuilt.                  |
| **International payments and export treatment** | International cards are accepted and billed in rupees. Sales are treated as export of services, zero-rated while the Letter of Undertaking is on, and the invoice carries the export note. |

### Subscriptions and Renewals

| Feature                         | What it delivers                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vendor Connect subscription** | The recurring monthly product, charged on activation, with per-cycle invoices, credit roll-forward and an onboarding message sequence triggered by the first successful charge. |
| **Subscription controls**       | Customers cancel at period end or immediately, pause, resume, switch auto-renew off, and view payments, events and the auto-debit mandate they can cancel.                      |
| **Dunning ladder**              | A failed renewal opens a three-day grace period and four retries at zero, one, three and seven days, with nudges and expiry once exhausted.                                     |
| **Expiry reminders**            | Scheduled jobs message customers seven, three and one day before a plan or subscription lapses, plus a 24-hour auto-renew nudge, once per channel.                              |

### Plan Changes, Refunds and Disputes

| Feature                               | What it delivers                                                                                                                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pro-rata upgrades**                 | Unused time on held plans becomes credit against the new plan, valued at gross worth so chained upgrades do not decay. Recomputed at purchase.                                                                   |
| **Upgrade preview**                   | Before paying, the customer sees the credit, net charge, plans being retired, per-credit carry-forward figures, and any surplus credit that will be forfeited.                                                   |
| **Scheduled downgrades**              | Booked for the end of the current period, validated against eight conditions, locked 24 hours before maturity, then offered to the customer as checkout.                                                         |
| **Refund requests and review**        | Customers see eligibility and refundable balance, submit a reasoned request and withdraw it; a named administrator approves, partly approves or rejects with reason.                                             |
| **Refund completion**                 | Confirmed refunds update the order, payment, invoice and ledger, reverse the coupon, claw back credits in proportion and notify the customer, safely under retries.                                              |
| **Disputes and chargebacks**          | Every chargeback is mirrored with reason and respond-by deadline, drives the order state, pages super-admins on four channels, and is reconciled nightly from Razorpay.                                          |
| **Settlement reconciliation**         | Razorpay payouts recorded with gross, fees, tax, net and bank reference, broken into component transactions linked to payments and refunds, and swept nightly.                                                   |
| **Plan retirement rules**             | A higher plan retires the lower and a paid purchase retires the free trial, while a cheaper plan bought alongside a pricier one leaves both running. Separate families never interfere.                          |
| **Used-credit settlement on upgrade** | Units already spent on the retired plan are deducted from the new allowance, so credit and fresh allocation cannot hand the same value twice. A plain repurchase deducts nothing.                                |
| **Externally issued refund capture**  | A refund raised directly in the Razorpay dashboard is ingested rather than dropped: the missing record is created as administrator-initiated and the usual order, invoice, ledger and clawback consequences run. |

### Finance Operations and Oversight

| Feature                   | What it delivers                                                                                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Billing console**       | Permission-mapped super-admin area covering orders, payments, subscriptions, refunds, settlements, disputes, webhook events, the money ledger, quotes, fraud queue and per-customer billing summaries. |
| **Financial dashboard**   | Revenue, recurring revenue, churn, revenue per paying user, payment success and refund rates, settled amounts, top plans, and a queue of items needing action.                                         |
| **Billing analytics**     | Every billing event streams to Google BigQuery for long-range finance reporting, while Prometheus and Grafana chart payments, orders, webhooks, revenue, refunds and fraud signals.                    |
| **Billing notifications** | Nineteen money-related message kinds across in-app, email, WhatsApp, mobile and web push, deduplicated per customer and record, sent only to verified addresses and numbers.                           |

---

## 8. Security, Privacy and Trust

### Sign-in and account access

| Feature                              | What it delivers                                                                                                                                                                                                                                                                                |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Password policy and breach check** | Passwords must meet length and composition rules enforced on the server, and are checked against the Have I Been Pwned breach corpus, which warns rather than blocks.                                                                                                                           |
| **Email-verified registration**      | Sign-up sends a six-digit emailed code that both verifies the address and signs the user in, governed by resend cooldowns, resend caps and attempt limits.                                                                                                                                      |
| **Password reset and change**        | A forgotten password is reset by code over email, SMS or WhatsApp; changing one needs the old password plus an emailed code. Both sign out every device.                                                                                                                                        |
| **Two-factor authentication**        | Any user can enable authenticator-app two-factor with ten single-use backup codes, plus an optional thirty-day trusted device so a personal machine skips the code.                                                                                                                             |
| **Passkey sign-in**                  | Candidates, employers and staff sign in with Touch ID, Face ID, Windows Hello or a hardware key, managing named passkeys from their own security settings.                                                                                                                                      |
| **Mobile number sign-in**            | Candidates and employers sign in with their mobile number instead of an email, then the same password and two-factor steps; a number not verified yet is verified there by a texted code, and an email not confirmed yet by an emailed one. Other numbers get the answer a wrong password gets. |
| **Social sign-in**                   | One-click registration and sign-in through Google, LinkedIn and Firebase, with the email treated as verified and matched to any existing account rather than duplicated.                                                                                                                        |
| **Two-factor account recovery**      | Candidates and employers who lose both authenticator and backup codes recover by code to email and WhatsApp. Two-factor switches off, a security email says so, and staff are excluded.                                                                                                         |

### Sessions, alerts and credential changes

| Feature                                   | What it delivers                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Active session management**             | Every user sees their signed-in devices with browser, operating system, network address and last use, and can revoke one session, all others, or everything.                                           |
| **Session limits and inactivity timeout** | Each account keeps five concurrent sessions, the oldest retired when a sixth begins. A session idle for twenty-four hours ends, with a five-minute browser warning and independent server enforcement. |
| **Protected session credentials**         | Sign-in credentials sit in browser-only cookies that page scripts cannot read, pairing a fifteen-minute access credential with a single-use renewal credential valid thirty days.                      |
| **Suspicious sign-in alerts**             | New-device and impossible-travel sign-ins email the account holder with the browser, location and distance involved. The alerts inform the user without blocking a legitimate sign-in.                 |
| **Credential change flows**               | Changing an email address, mobile number or WhatsApp number needs the current password plus a code to the new destination. The old address is notified afterwards.                                     |
| **One-time code delivery**                | Codes reach users by email, by text through Twilio Verify (with ordinary Twilio SMS as the backup) or by approved WhatsApp templates.                                                                  |
| **Suspension and enforcement**            | Staff can suspend or deactivate an account. The block applies on that account's very next request and releases any records it held open for editing.                                                   |

### Platform defences

| Feature                                          | What it delivers                                                                                                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Layered application firewall**                 | Cloudflare, a cluster-edge firewall and the platform's own pattern matcher reject database injection, path traversal, scanner probes and oversized headers before anything is parsed.                                   |
| **Rate limits and burst blocking**               | Ten separate budgets cap login, search, export, review, vote and contact-reveal traffic, alongside per-address burst blocking and a fifteen-minute lockout after five failed sign-ins.                                  |
| **Turnstile bot protection**                     | Cloudflare Turnstile screens registration, forgotten-password, quote requests and first-step sign-in. A missing credential refuses the request and stops the service starting rather than passing traffic.              |
| **Injection and payload defences**               | Submitted HTML is stripped from every field, content types and body sizes are capped, and browsers receive a content security policy and one-year strict transport policy.                                              |
| **Vulnerability disclosure and privacy signals** | A standardised security contact gives researchers a route to report vulnerabilities, alongside published Global Privacy Control and Do Not Track declarations and a change-password entry password managers can follow. |
| **Content moderation screening**                 | Job posts and company reviews pass a maintained keyword blocklist and six review heuristics covering profanity, link stuffing, shouting, character flooding, phone numbers and tax identifiers.                         |
| **Paywall and quota enforcement**                | Contact columns stay locked inside bulk exports, guests see capped results, metered actions reserve units with automatic rollback, and entitlement checks refuse rather than allow on failure.                          |

### Payment fraud control

| Feature                            | What it delivers                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Payment fraud scanning**         | Every captured Razorpay payment is scanned seconds later by seven detectors covering shared cards, velocity bursts, geography, disposable email, blocklists and chargeback history.      |
| **Fraud rules and review console** | Super-admins tune each rule's threshold, action and severity, maintain three blocklists, and work flagged orders in a console sorted worst-first that records reviewer decisions.        |
| **Payment request integrity**      | Money-creating requests require an idempotency key that prevents double charges, and every provider callback from Razorpay, Meta and Twilio is signature-verified before work is queued. |

### Privacy, consent and governance

| Feature                                   | What it delivers                                                                                                                                                                                                  |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Consent ledger**                        | Five consent types are recorded append-only with document version, timestamp and address. Withdrawing one writes a new record rather than editing the old.                                                        |
| **Cookie consent management**             | A first-visit banner offers accept all, reject all or per-category choice. Analytics, tag manager and advertising scripts read that choice before loading, not after.                                             |
| **Messaging consent controls**            | WhatsApp opt-out is enforced before any send, and email carries double opt-in on import, one-click unsubscribe, a permanent suppression list and operator blocking.                                               |
| **Consent for account contact details**   | Reusing an employer's account email or mobile as the company's public contact detail requires an explicit tick, which copies and locks the fields. Typing it without consent blocks the step.                     |
| **Personal data export**                  | Any user requests a complete machine-readable copy of their account, profile, saved jobs, consents, devices, sign-in locations and activity, emailed to them as an attachment.                                    |
| **Account deletion**                      | A self-service deletion request signs out every device and erases the account after thirty days, cancellable by signing back in. Retained records are irreversibly anonymised.                                    |
| **Field-level encryption**                | WhatsApp consent evidence, internal contact notes and stored mailbox credentials are encrypted with AES-256-GCM, so database access on its own does not reveal them.                                              |
| **Public data sanitisation**              | Public job and company records are built from an allowed-field list that removes employer contact details, statutory identifiers and internal fields. Signing in reveals nothing extra.                           |
| **Message content kept out of reporting** | Reports, analytics and bulk exports carry no WhatsApp or email message bodies (a conversation's transcript and a person's data bundle do, by design), and WhatsApp's BigQuery feed carries no content.            |
| **Retention schedule**                    | Scheduled jobs delete export files, expired tokens, raw webhook payloads, inbound email, staff activity and search history on published timetables, and report what they removed.                                 |
| **Tamper-evident audit trail**            | 287 action points are recorded with actor, address, browser and a checksum, with 26 sensitive fields redacted. A separate live feed shows current staff activity.                                                 |
| **Staff access governance**               | Nineteen permission domains with deny-over-allow, expiring grants and sensitive markings. Administrators cannot manage each other, and every admin screen requires a second factor they cannot change themselves. |
| **Published privacy and legal policies**  | Privacy Policy, Cookie Policy and Terms of Service are linked from every page footer and indexed, setting out data rights under India's DPDP Act 2023 and the GDPR.                                               |
| **Data protection contact and age limit** | A named Data Protection Officer answers privacy enquiries by post or email within seven business days. The platform is closed to under-18s, with a reporting route for parents.                                   |
| **Legal document shelf**                  | Six policy pages each carry numbered sections, a dated last-updated line and a named author and reviewer. Registration and checkout show the terms and privacy text without leaving the flow.                     |

### Verification and trust signals

| Feature                              | What it delivers                                                                                                                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile and WhatsApp verification** | Users prove a phone number by SMS code and a WhatsApp number by template code. Employers on CV Pro and Enterprise can filter candidates on verified contacts.                                  |
| **Employer business verification**   | Employers submit a GST certificate or identity document for human review, seeing status as pending, approved, rejected or changes requested without contacting support.                        |
| **Verification review desk**         | Administrators review submissions under separate queue and document permissions, with escalation, deadlines, automatic breach alerts, multi-level approval chains and single-decision locking. |
| **Verified employer badge**          | An approved company carries its badge on the profile page, directory cards, homepage features, job cards and search results, with a verified-employers-only directory filter.                  |
| **Employment verification**          | A named referee at a previous employer confirms or denies a candidate's employment claim through a single-use email link, without ever creating a Hire Adda account.                           |
| **Candidate verified badge**         | Candidate Premium subscribers carry a verified badge on their profile, avatar and employer search results. Candidates without the plan are never marked as unverified.                         |

---

## 9. Platform and Technology

### Platform Architecture and Delivery

| Feature                                      | What it delivers                                                                                                                                                                                          |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Public web application**                   | Job, company and marketing pages are rendered on the server as finished HTML for crawlers, while signed-in dashboards load their data after authentication so nothing personal is cached.                 |
| **Installable offline app**                  | The site installs to a phone or desktop home screen with six shortcuts, serves cached pages when the network drops, and replays queued applications and saves later.                                      |
| **Business rules engine**                    | One application layer holds plan entitlements, credit consumption, refund eligibility, moderation, permissions and tax calculation, so nothing commercially important is enforced only in the browser.    |
| **Session and request security**             | Sign-in tokens stay unreadable by page scripts and refresh silently; every call passes flood protection, injection blocking, rate limits, size caps and forgery checks.                                   |
| **Database of record**                       | PostgreSQL holds 150 tables covering identity, candidates, employers, jobs, billing, messaging and administration, with schema changes applied automatically as part of each deployment.                  |
| **Production hosting and release**           | Kubernetes hosting with gradual canary releases and instant rollback, nightly database backups, health probes, metrics dashboards, searchable logs and end-to-end request tracing.                        |
| **Runtime configuration**                    | Super-admins change feature flags, maintenance mode, plans, pricing, curated listings, watermark defaults and messaging settings from the console, with no deployment and no engineer.                    |
| **Live updates without a refresh**           | New notifications, application status changes, entitlement changes and both messaging inboxes update in place in open tabs; a permission change re-gates an administrator's screen within about a second. |
| **Automatic client-side retry**              | A visitor who briefly trips a rate limit is retried once after the stated wait, and one authentication or network failure during a rolling release is retried after 1.5 seconds.                          |
| **Error containment and offline resilience** | A failed page section is replaced by a recovery panel offering retry, a route home and one-click copy of diagnostics for support, and losing connectivity raises a full-width banner.                     |

### Search, Matching and Discovery

| Feature                               | What it delivers                                                                                                                                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Dedicated search cluster**          | A three-node OpenSearch cluster holds job, candidate, company and suggestion catalogues, rebuildable from the database, snapshotted nightly, with a database fallback if it is unreachable.            |
| **Job search and filters**            | Candidates filter open roles on more than thirty attributes including location, salary, experience, skills, work mode and urgency, with a live result count on every option.                           |
| **CV database search**                | Employers search candidate profiles by scoped keyword and over fifty filters covering skills, experience, notice period, expected salary, education, verification and last-active window, with counts. |
| **Typeahead and query understanding** | Suggestions ranked by real hiring activity from a thirty-category vocabulary, plus 33 technology synonym groups, typo tolerance, search operators and spelling correction.                             |
| **Paid ranking boosts**               | Featured and premium job slots, and candidate top-visibility and boost entitlements, multiply search relevance, which is the mechanism by which a paid listing outranks an unpaid one.                 |
| **Saved searches and alerts**         | Recent-search chips showing new results since the last visit, up to twenty named saved searches, and job alerts that fire hourly at the candidate's chosen cadence.                                    |
| **Location-aware search**             | Addresses on jobs, profiles and companies are converted to coordinates in the background, enabling radius search, nearest-first sorting and distance-weighted ranking for candidates and employers.    |
| **Matching engine**                   | Scores candidates against roles across thirteen dimensions in both directions, and gives employers an explainable per-dimension breakdown out of 100 for any candidate and role.                       |
| **Recommendation cascade**            | Recommended jobs fall through Google Cloud Talent, then OpenSearch, then the database, so candidates and employers always see relevant results rather than an empty list.                              |

### Email and Deliverability

| Feature                           | What it delivers                                                                                                                                                                        |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Self-hosted mail server**       | Postfix and Dovecot on Hire Adda's own machine with DKIM signing, spam scoring, greylisting and brute-force blocking, so there is no per-message fee at any volume.                     |
| **Deliverability controls**       | Published sender records verified nightly and scored, a warm-up ramp, hourly and daily ceilings, per-provider pacing, and campaigns blocked from senders whose signature is unverified. |
| **Transactional email**           | Passcodes, password resets, verification results, application updates, receipts and security alerts run on their own queue, so a bulk campaign can never delay a login code.            |
| **Marketing campaign system**     | Contacts, segments, frozen sets, templates with version history, A/B tests, drip sequences, recurrence, blueprints, scheduling and fifteen reporting views for marketing staff.         |
| **Bounce and complaint recovery** | The platform reads its own mailboxes every minute, attributes each bounce and spam complaint to a person and campaign, and suppresses the address automatically.                        |
| **Campaign reply inbox**          | A shared threaded inbox with assignment, status, labels, snooze, internal notes, canned replies, send-later, attachments, and keyword-driven automatic answers for support staff.       |
| **Consent and unsubscribe**       | One global do-not-contact list, four unsubscribe routes, double opt-in, per-category digest opt-out, a preference centre, and per-contact data export and erasure.                      |
| **Staff webmail**                 | Browser webmail for company mailboxes, plus a one-to-one mail client inside the admin console with folders, threading, search, drafts and encrypted per-operator credentials.           |

### Messaging, Push and Notifications

| Feature                               | What it delivers                                                                                                                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WhatsApp shared inbox**             | A live team inbox across one or more Meta-connected numbers with assignment, status, labels, snooze, pins, notes with @mentions, canned replies, transcript export and ratings.    |
| **WhatsApp template library**         | Sixty-six pre-approved templates carry platform notifications, alongside a builder that submits new templates to Meta and mirrors their approval state back every six hours.       |
| **WhatsApp campaigns and automation** | Broadcasts, A/B tests, drip sequences, recurring sends, an FAQ menu, keyword rules and away messages, costed before launch and reported on for delivery, replies and conversions.  |
| **WhatsApp consent and compliance**   | The 24-hour messaging window, opt-out keywords, marketing frequency caps, a suppression list, stored consent evidence, channel quality monitoring, and contact export and erasure. |
| **SMS verification**                  | Twilio carries one-time passcodes and mobile verification only, through a registered Indian sender, with signed delivery receipts and passcode content never stored.               |
| **Push notifications**                | Firebase Cloud Messaging reaches phones and browsers, standards-based Web Push covers browsers directly, and dead device tokens are deleted automatically after every send.        |
| **Notification centre**               | Every notification is recorded before any channel is attempted, then shown in the header bell, a recent dropdown, and a full history page filtered by state, type and category.    |
| **Preference and digest controls**    | Per-channel and per-category switches, quiet hours in the recipient's own timezone, and a shared cap of two recurring messages per person per day across eight digests.            |

### Documents, Media and Storage

| Feature                            | What it delivers                                                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Private document vault**         | Resumes, verification papers, invoices, exports and message attachments sit on Cloudflare R2 with no public address; every user upload is scanned for type, size and embedded scripts.  |
| **Image delivery and derivatives** | Cloudinary serves avatars, logos and cover images with face-aware cropping and automatic format selection, and three smaller versions are generated in the background for every upload. |
| **Resume parsing**                 | Google Document AI reads an uploaded CV and Gemini extracts around eighty profile fields, scored for confidence and offered to the candidate as a proposal they approve field by field. |
| **Resume access control**          | Every download is checked against a ladder of rules including the employer contact paywall, is written to the audit log, and serves the version submitted with that application.        |
| **Resume builder**                 | Candidates generate a formatted PDF from their completed profile in five designs, one free and four on Candidate Premium, with a readiness check before generation.                     |
| **Resume watermarking toolkit**    | Admins stamp the Hire Adda brand onto candidate CVs in ten placements, across both platform profiles and separately held off-platform candidates, singly or in bulk.                    |
| **Invoices, exports and archives** | GST invoice PDFs with matching machine-readable files, candidate spreadsheets and bulk resume ZIP archives, all delivered by email as signed links valid for seven days.                |

### Integrations, Automation and Operations

| Feature                           | What it delivers                                                                                                                                                                                               |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Outbound webhooks**             | Employers register their own endpoints and receive signed, retried event deliveries into their recruitment software, with a full delivery log and automatic disabling after ten consecutive failures.          |
| **Payment webhook recovery**      | Razorpay notifications are signature-verified, stored before processing, de-duplicated and retried up to ten times across two sweeps, so no paid order is ever silently missed.                                |
| **Analytics warehouse**           | Platform and billing events stream into Google BigQuery for multi-year reporting, and every dashboard falls back to the live database when the warehouse is unavailable.                                       |
| **Scheduled automation**          | Fifty-six timetabled tasks cover job expiry, digests, reminders, financial reconciliation, retention pruning and backups, run by a single elected server so nothing ever happens twice.                        |
| **Background work pipelines**     | Twenty-six queues, each with its own concurrency, retry policy and rate limit, keep slow work off the request so a large campaign cannot delay a login passcode.                                               |
| **Failure visibility**            | Failed jobs, dead-lettered events and failed payment webhooks are retained, alerted to super-admins, and replayable by hand from an operations dashboard rather than lost.                                     |
| **Partner status registry**       | Every integration reports connected, ready, unconfigured, disabled or failed at startup, and any one can be switched off from a console without a deployment.                                                  |
| **Interactive API documentation** | A browsable reference for the platform interface, generated from annotations kept beside the code so it cannot describe something that no longer exists, and gated behind administrator sign-in in production. |

---

## 10. Infrastructure and Operations

### Platform foundation

| Feature                          | What it delivers                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Kubernetes platform hosting**  | Roughly thirty co-operating programs run under k3s Kubernetes on one dedicated 16 GB server behind Cloudflare, as a single managed production environment.                     |
| **Scripted server provisioning** | Ansible builds the host from a written recipe: hardening, kernel tuning, firewall rules, cluster install. A replacement machine is rebuilt, not reconfigured by hand.          |
| **Host security perimeter**      | The firewall opens six services only, cluster administration is limited to named addresses, and work is split across seven compartments running as unprivileged users.         |
| **PostgreSQL system of record**  | Every account, job, application, order, invoice and audit entry sits in a tuned database, isolated from the internet, with slow queries logged.                                |
| **Redis cache and queue layer**  | One instance carries response caching, job queues, rate-limit counters, locks, presence and payment replay protection, configured never to discard data silently.              |
| **Kafka event backbone**         | A two-broker stream carries webhooks, analytics, search updates and notifications off the request path, with duplicate protection, a dead-letter stream and journalled replay. |
| **OpenSearch search cluster**    | Three nodes power job, candidate, employer and autocomplete search plus the platform log store; new content becomes findable within one second.                                |

### Traffic, scale and resilience

| Feature                           | What it delivers                                                                                                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Public front door**             | Cloudflare, an entry proxy and an internal proxy front the platform with a ModSecurity firewall, security headers, and certificates renewed before expiry.           |
| **Automatic scaling**             | The website and the interface each run two copies, adding a third automatically when processor use passes 70 per cent or memory 80 per cent.                         |
| **Layered rate limiting**         | Limits apply at the public entry point, the internal proxy and the application, with ten business-level limiters and automatic blocking of flooding addresses.       |
| **Background job processing**     | Thirty-three queues handle email, messaging, resume parsing, matching, indexing, invoicing and analytics away from the request, with one copy elected leader.        |
| **Health checks and degradation** | Separate startup, liveness and readiness checks stop a dependency failure restarting every copy; search, events and analytics can be down while the platform serves. |

### Releasing changes safely

| Feature                             | What it delivers                                                                                                                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nine-stage release path**         | Changes reach live traffic through nine guarded stages, beginning with automatic formatting and a fixed commit grammar, with nobody typing commands on production.                     |
| **Automated check suite**           | Five parallel jobs inspect, type-check, test and build both services on two Node.js versions, and scan dependencies and packages for known vulnerabilities.                            |
| **Search-visibility validation**    | A gate starts the built website, visits every public page and validates the machine-readable descriptions search engines read, blocking releases with broken structured data.          |
| **GitOps reconciliation**           | Argo CD manages the platform as seven groups, continuously correcting drift from the repository, so there is no such thing as an undocumented production change.                       |
| **Zero-downtime migrations**        | Database changes run from the exact package being deployed, before any traffic moves, retried three times with a hard stop that aborts the release.                                    |
| **Progressive canary rollout**      | New versions take 20, then 50, then 100 per cent of traffic, with automated health measurements between stages and automatic return to the previous version.                           |
| **Release strategies and rollback** | Operators choose progressive, canary, blue-green or rolling releases, rehearse any operation without touching production, and roll back with one command.                              |
| **Release records**                 | Each release posts a marker on every dashboard, an external check of the public site, a written summary, and an IndexNow notification to search engines.                               |
| **Operator command menu**           | One self-documenting menu covers development, builds, tests, database work, Kafka topics, monitoring, deployment, backups, certificates and mail, so documented commands cannot drift. |

### Monitoring and alerting

| Feature                                 | What it delivers                                                                                                                                                                                            |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Platform-wide metrics**               | Every request, queue, container, disk, cache, broker and search node is measured every thirty seconds, with fifteen days of history kept in Prometheus.                                                     |
| **Revenue and payment metrics**         | Payments by method, orders by plan, captured revenue, renewals, refunds, fraud signals, credit consumption and active subscriptions are charted independently of traffic.                                   |
| **WhatsApp channel monitoring**         | Throughput, Meta error codes, webhook verification, send latency, quality rating and tier limits are tracked, with an alert when inbound traffic goes silent.                                               |
| **Operations dashboards**               | Eight Grafana dashboards cover platform health, reliability, server resources, Redis, search, the web front door, event streaming and live releases, behind authentication.                                 |
| **Reliability target and error budget** | Hire Adda commits to 99.5 per cent availability over a rolling thirty days, computed continuously, with burn-rate alerts separating a slow leak from an outage.                                             |
| **Alert inventory and routing**         | Thirty-three rules covering the application, WhatsApp, the server and the log pipeline reach Slack, Discord and the platform log, with email for critical alerts.                                           |
| **Structured logging with redaction**   | Requests are logged with a correlation identifier support can quote; passwords, tokens, email addresses and phone numbers are stripped before storage in both log stores.                                   |
| **End-to-end tracing**                  | OpenTelemetry follows a request through the framework, database, cache and external services, staying attached through background queues and event streams into the workers.                                |
| **Error tracking**                      | Sentry records every unhandled error with stack trace, request and user context, applies its own separate redaction layer, and works when monitoring is degraded.                                           |
| **Service map from live traffic**       | Live traces are converted into per-operation rate, error and duration measurements and a service-to-service call graph, giving an always-accurate map of how the platform's parts actually call each other. |
| **Certificate expiry monitoring**       | Certificate expiry is measured per hostname at the front door and charted as a countdown weeks ahead, so a failed renewal appears as a warning rather than a sudden outage.                                 |

### Backup and business continuity

| Feature                                 | What it delivers                                                                                                                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nightly native backups**              | The database, Redis and the search indexes are each captured nightly in their own native format, so a restore returns data the way each product expects.                                            |
| **Whole-platform backup**               | Velero copies every service definition, credential, network rule and uploaded file nightly, weekly, and as a configuration-only archive kept seven, thirty and ninety days.                         |
| **Off-site storage and retention**      | Backups land in Cloudflare R2, away from the server and free of download charges, with retention enforced in four independent places.                                                               |
| **Disaster recovery runbook**           | Six scenarios from a crashed service to total server loss are documented with detection signals, ordered steps, published recovery times and worst-case data loss.                                  |
| **Backup verification and drills**      | Weekly checks confirm the recovery scripts still work, a monthly rehearsal restores a real backup into an isolated area, and three failure drills can be armed.                                     |
| **Sealed secret credentials**           | Every production credential is encrypted against a key held only inside the cluster and stored in version control, making a rotation a reviewable one-line change.                                  |
| **Backup outcome reporting**            | Every backup run records whether it succeeded, failed or cleaned up old copies, readable in one operator command, and a failed backup emails the super-administrator rather than passing unnoticed. |
| **Movable infrastructure dependencies** | The database, cache and event stream each run as a managed cloud service or inside the cluster; one scripted switch moves any of them, controlling cost and surviving provider outages.             |

### Speed and visitor experience

| Feature                          | What it delivers                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Server-rendered public pages** | Visitors and crawlers receive complete readable HTML in the first response, with public statistics, job listings and pricing cached on the server for minutes.                 |
| **Eight caching layers**         | Browser, service worker, server render, in-browser data, API response, conditional request, search result and connection pool caches each remove work the layer below repeats. |
| **Asset optimisation**           | Images convert to AVIF or WebP and resize per screen, one self-hosted typeface is used throughout, and fifteen analytics scripts load after the page is interactive.           |
| **Anticipatory navigation**      | Job and company pages are rendered invisibly before a visitor clicks, marketing pages are prefetched, and connections open early to the hosts pages need.                      |
| **Installable offline app**      | Hire Adda installs on Android, iOS, Windows and macOS with five offline caches, background replay of applications and saved jobs, push notifications and shortcuts.            |
| **Real-visitor measurement**     | Six Core Web Vitals, browser traces and network error reports are collected from real devices in India and sent to Google Analytics and Sentry.                                |

---

## 11. Design, Accessibility and Discoverability

### Accessibility

| Feature                     | What it delivers                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Accessibility statement** | A published nine-section commitment to WCAG 2.1 Level AA and the RPwD Act 2016, with an accessibility mailbox, phone line and stated response times.                           |
| **Screen reader support**   | A skip-to-content link, named page landmarks, and forty-nine shared components carrying their own announcements, so every screen speaks correctly to NVDA, JAWS and VoiceOver. |
| **Accessible forms**        | Labels bound to their fields, errors and helper text that never contradict, character counters, and mobile keyboards switching between letters and digits mid-entry.           |
| **Keyboard operation**      | Everything doable with a mouse is doable by keyboard, including a Command-K palette indexing every destination the signed-in staff member may reach.                           |
| **Managed focus**           | A brand-blue focus ring on every element for keyboard users, focus trapped in dialogs and returned on close, and hover controls revealed on focus.                             |
| **Reduced motion**          | Thirty-seven rules honour the operating system reduce-motion setting: loops stop, confetti is skipped, and the testimonial carousel never autoplays for visitors who asked.    |
| **Zoom and small screens**  | Pinch-zoom to 500%, layouts usable down to 320 pixels, dialogs becoming bottom sheets on phones, 44-pixel touch targets, and padding clear of notches.                         |

### Design System

| Feature                                 | What it delivers                                                                                                                                                                                                           |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Design token system**                 | One stylesheet defines every colour, radius, shadow, easing curve and animation, so a rebrand or contrast fix is one edit, not hundreds.                                                                                   |
| **Blue Professional palette**           | Three brand families, four status colours and ten neutrals, with contrast decisions recorded as measured ratios beside the interface they govern.                                                                          |
| **Typography and browser fixes**        | Self-hosted Inter with real fallbacks, plus corrections stopping browsers overriding the brand on tick boxes, number fields, autofill, scrollbars and selection.                                                           |
| **Component library**                   | Fifty shared parts — buttons, cards, dialogs, tabs, toasts, date picker, file dropzone, image cropper, rich text editor — one fix reaches every screen.                                                                    |
| **Indian identity fields**              | PAN, TAN, GSTIN, CIN and LLPIN fields validating by position as typed, rejecting illegal characters and inserting fixed ones, for employers entering statutory identifiers.                                                |
| **Search and filter controls**          | A search bar drawing on five suggestion sources, a tag-entry field, a dropdown replacement, an experience picker, and a filter sidebar with match-any operators.                                                           |
| **Page chromes and navigation**         | Four page frames — marketing, dashboard, sign-in and a hybrid that swaps by sign-in state — fed by one navigation model shared with the palette.                                                                           |
| **Custom illustrations**                | Every graphic on marketing, about, sign-in and billing pages drawn for this platform, embedded in the page, and described for screen readers.                                                                              |
| **Employer sign-up marketing surface**  | Employer registration doubles as a sales page: brand video hero, four offering cards linking into pricing, panels for enterprises, small businesses and agencies, testimonials, an FAQ and a contact form.                 |
| **Trust and payment credibility marks** | Seven credibility marks with explanations — RBI-licensed aggregator, PCI-DSS Level 1, 256-bit encryption, GST, MSME/Udyam, Startup India, Make in India — plus a bar showing accepted cards, UPI, wallets and net banking. |

### Search Engine Visibility

| Feature                                        | What it delivers                                                                                                                                                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Crawl policy and protection**                | Private dashboards blocked three independent ways, contact details stripped from public responses, and eight crawler tiers covering search, link previews, AI engines and scrapers.                                |
| **Addresses and canonicals**                   | Job, company and search-demand addresses from one rule set, with eight written variants of each role-and-city page collapsing onto a single canonical.                                                             |
| **Landing-page curation**                      | Super-admins create and order public landing pages without a developer; the same entries drive the mega-menu, footer links, homepage chips and sitemaps.                                                           |
| **Demand-driven landing pages**                | Around 650 pages targeting role-plus-city and role-plus-experience searches, each with its own answer paragraph, headline and ten real crawlable job links.                                                        |
| **Structured data library**                    | Thirty-five machine-readable description types generated from live data, including the job posting markup that puts listings into Google Jobs and Bing Jobs.                                                       |
| **Metadata and share cards**                   | One builder gives every public page a title, description, canonical link and three social image sizes, so links pasted into WhatsApp render cards.                                                                 |
| **Sitemaps and instant indexing**              | Eleven sharded sitemap files sized automatically from the live catalogue with honest freshness dates, plus IndexNow pushes that index a new job within minutes.                                                    |
| **Feeds and browser integration**              | RSS, Atom and JSON feeds of the hundred newest jobs, a browser search-engine description, and pre-rendering so search-result clicks land on a warm page.                                                           |
| **Search engine ownership verification**       | Domain ownership proved with Google Search Console, Bing Webmaster Tools, Yandex Webmaster, Pinterest and Norton Safe Web, unlocking impressions, indexing errors and manual-action diagnostics from each service. |
| **Voice and answer-engine targeting**          | A written 40-to-60-word plain answer on every public listing surface and a generated one-line answer on each company profile, with markers naming the paragraphs an assistant reads aloud.                         |
| **AI usage policy and machine-readable layer** | A root-level AI usage policy, full manifest and Spawning intent declaration stating that AI engines may cite public pages but must never ingest profiles, resumes, applications or signed-in content.              |

### Engineering Quality

| Feature                    | What it delivers                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Type and config safety** | Both applications compile in the strictest mode against the database schema, and the platform refuses to start until all 247 settings pass validation.                                     |
| **Change gates**           | Seven checks between keyboard and live site: commit lint, message standards, five parallel integration jobs, peer review, and a rollout that aborts on regressions.                        |
| **Automated verification** | Test suites covering WhatsApp handling and resume parsing, a structured-data validator on every build, and a weekly check that recovery commands still exist.                              |
| **Secret handling**        | No credential committed, logged or baked into an image: cluster secrets sealed, sensitive database fields encrypted, twenty-six field categories redacted from audit records.              |
| **Documentation**          | Roughly three thousand lines covering setup, architecture, project structure, contribution rules, a disaster-recovery runbook and credential bootstrap, so the platform survives handover. |
