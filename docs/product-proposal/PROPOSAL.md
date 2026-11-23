# Hire Adda product proposal: make trust free, sell hiring outcomes

> **What this is.** A proposal, prepared on 20 Nov 2026, of what to add and improve so that paying candidates and employers get a clearly better premium experience and every user gets more trust, less friction, better accessibility and reasons to stay. Nothing in it is built yet.
>
> **Your asks it covers, each with its own entry:**
>
> - **Auto-apply:** C1.
> - **Personalisation:** C2.
> - **Interview prep:** C3.
> - **Interview step:** C4.
> - **Final selection to joining day:** C5.
> - **Chat, voice and video calls inside Hire Adda:** C6.
> - **The eight gaps found in the code:** G1–G8. These are messaging, consent before contact, invite to apply, auto-close, responsiveness signal, scam warnings, translated interface, and joining and no-show tracking.
> - **Your eleven findings from Reddit (added 20 Nov 2026):** R1–R9. Table 4 maps each finding to its entry. Two findings also extend existing entries: reliable status (G4, C4, C5) and scam resistance (G6). Finding 11 (employer type and "Hiring for") is mostly built already; R9 covers what's missing.
> - **Employer plan extensions (added 20 Nov 2026):** these are P1–P3.
>   - **P1:** choose how many of a plan to buy (1, 2 or 3), with volume discounts and longer use, for job posts and CV plans.
>   - **P2:** combo plans that join a job plan and a CV plan, each part with its own quantity.
>   - **P3:** a full custom-offer builder for CV Enterprise.
>
> **How it was put together.**
>
> - **Research:** seven research passes ran on 20 Nov 2026, covering:
>   - Indian candidates, global candidates and employers;
>   - competitors' plans and prices;
>   - accessibility, trust and retention;
>   - auto-apply, interview prep and personalisation;
>   - interviews, selection and in-app contact.
> - **Synthesis:** the passes were combined into this report.
> - **Code check:** the report was then checked against Hire Adda's code and product rules. Every "Today" line was read from the code that day.
> - **Notes:** the full research notes, with every source, are in `D:\tmp\hire-adda-research\research_notes\Job portal needs and premium features\`.
>
> **Gaps in the evidence.** Reddit, X and app-store reviews mostly blocked automated reading, and the session's web-search allowance ran out near the end. User sentiment therefore comes from surveys, complaint sites, review aggregators and the press (see Appendix D).

Hire Adda should make trust and closure free for every user and charge only for features whose results a buyer can see. The research is lopsided: **93% of Indian job seekers have met suspicious offers and 51% cannot tell a real recruiter from a scammer** ([CXOToday](https://cxotoday.com/research/indeed-report-job-scams-erode-trust-as-50-of-indian-job-seekers-struggle-to-spot-real-recruiters/)), **61% of freshers rarely or never hear back** after applying ([CXOToday](https://cxotoday.com/others/the-first-job-hurdle-why-70-of-young-jobseekers-say-the-hunt-has-gotten-harder/)), and candidates read any fee for a job, a contact or a status update as the mark of a scam. In-platform chat with verified employers, a consent step before contact details move, scam warnings where contact leaves the platform, automatic closure of untouched applications, earned responsiveness badges and a Hindi interface therefore belong in the free tier. Premium should sell outcomes instead: for candidates, a ledger of what Premium did, capped auto-apply on Hire Adda's own jobs and interview preparation built from each job's requirements, at today's **₹199 for 30 days plus a new ₹499 90-day pass** (Naukri Pro is ₹999 for one month); for employers, the pipeline after the application (interviews with in-platform video, offers accepted on the platform, notice-period check-ins and a free re-opening when a hire does not join), with **contact credits spent only when a candidate says yes** and a new **₹2,999 Hiring Desk plan** for small firms filling several roles. Everything except calling is light database work; calling is a bandwidth problem, held down by browser-to-browser calls, a self-hosted relay capped at a few dozen sessions, standard-definition video, one-to-one calls only and no recording. Free trust fixes can ship within weeks, chat, consent, invites and the interview step in months 1–3, and calls, selection-to-joining, auto-apply and prep in months 3–5, with DPDP readiness due before the core duties apply on 13 May 2027. Nineteen owner decisions gate the build, chief among them when unlock credits are spent, how far the call relay may stretch, and whether auto-apply is on by default for employers.

_Reading guide._

- _The entries:_
  - _C1–C6 and G1–G8 answer the fourteen asks the owner named._
  - _F1–F3 add premium value and pricing._
  - _D1–D5 cover accessibility, inclusion, trust and safety, retention and DPDP._
  - _R1–R9 answer the eleven findings from your own Reddit reading; Table 4 maps each one._
  - _P1–P3 extend the employer plans: quantity, combos and custom Enterprise offers._
- _Table 3 lists what changes in features Hire Adda already has._
- _"Today" lines were read from the code on 20 Nov 2026._
- _All Hire Adda prices are INR and include tax._
- _The appendices:_
  - _A: the detailed evidence;_
  - _B: competitor prices;_
  - _C: call-relay sizing;_
  - _D: the limits of the evidence._

## Thirty-four proposals on one page

Effort: **S** is up to one developer-week, **M** two to four weeks, **L** one to three months. VPS risk: **Low** is bounded database work, **Medium** is bursty jobs or extra memory, **High** is sustained bandwidth.

**Table 1. Every proposal, where it sits and what it costs to build**

| ID  | Proposal                                              | Free tier gets                                                                              | Paid placement and new prices (incl. tax)                                                                                   | Effort      | VPS risk    |
| --- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------- |
| C1  | Auto-apply on Hire Adda's own jobs                    | A review-and-send queue, 5 a day                                                            | Candidate Premium (₹199/30 days; new ₹499/90 days): automatic sending, up to 10 a day                                       | M           | Low         |
| C2  | Personalisation                                       | Candidates: every feed and alert control. Employers: saved views, 3 message templates       | Standard: knock-outs with delayed declines, stage labels. Premium, Hiring Desk, CV Pro: talent rediscovery                  | M           | Low         |
| C3  | Interview preparation                                 | Interview-day card, prep guides, verified interview experiences                             | Premium: job-specific prep pack, private practice recorder, Hindi question sets; optional AI feedback under a monthly quota | M + content | Low         |
| C4  | Interview step                                        | Slots, reminders, confirm or reschedule, outcome deadline, on every job plan                | Standard: rounds, scorecards, video. Premium: one walk-in drive per job; Hiring Desk: unlimited; new add-on ₹499 per drive  | L (core M)  | Low–Medium  |
| C5  | Selection, offer, acceptance, joining day             | Decision step, in-platform offer, accept or decline, offer check code, joining confirmation | Standard and up: notice-period tracker, check-ins, dropout-risk flag                                                        | M–L         | Low         |
| C6  | Chat, voice and video calls                           | Chat and voice on every plan; always free for candidates                                    | Video (one-to-one, SD): Standard, Premium, Hiring Desk, CV Pro, Enterprise                                                  | L           | Medium–High |
| G1  | In-platform messaging                                 | Threads, scam checks, report and block                                                      | Higher daily caps on new threads by plan                                                                                    | M           | Low–Medium  |
| G2  | Consent before contact                                | The candidate decides on every contact request                                              | Credits spent only on acceptance in every paid plan; new Contact pack ₹499 for 50 accepted contacts                         | M           | Low         |
| G3  | Invite to apply                                       | Receiving invites                                                                           | Standard 25 a job, Premium 100 a job, Hiring Desk 300 a month, CV Lite 100, CV Pro 300                                      | S–M         | Low         |
| G4  | Auto-closing untouched applications                   | All of it                                                                                   | None                                                                                                                        | S–M         | Low–Medium  |
| G5  | Responsiveness signal                                 | All of it; earned, never sold                                                               | None                                                                                                                        | S           | Low         |
| G6  | Scam warnings where the risk is                       | All of it; never paid                                                                       | None                                                                                                                        | S–M         | Low         |
| G7  | Translated interface                                  | Hindi, then Bengali, Marathi, Tamil, Telugu                                                 | None                                                                                                                        | L           | Medium      |
| G8  | Joining and no-show tracking                          | Capture of every outcome                                                                    | Standard: per-job rates. Premium, Hiring Desk: trends and Joining Cover                                                     | M           | Low         |
| F1  | Premium that proves its value                         | Weekly summary; viewers by industry                                                         | Premium: viewer names, results ledger, quiet-month extension                                                                | S–M         | Low         |
| F2  | New plans and add-ons                                 | None                                                                                        | Premium 90 ₹499; Hiring Desk ₹2,999/30 days; Walk-in Drive ₹499; Contact pack ₹499                                          | S–M         | None        |
| F3  | Public salary pages                                   | All of it                                                                                   | None                                                                                                                        | M           | Low–Medium  |
| D1  | Accessibility to WCAG 2.2 AA                          | All of it                                                                                   | None                                                                                                                        | M           | None        |
| D2  | Inclusion fields and filters                          | All of it                                                                                   | None                                                                                                                        | M           | None        |
| D3  | Trust and safety beyond warnings                      | All of it, including an "ID verified" signal for every verified candidate                   | None                                                                                                                        | M           | Low         |
| D4  | Retention                                             | All of it                                                                                   | Premium ledger (F1)                                                                                                         | S–M         | Low         |
| D5  | DPDP readiness                                        | Compliance for all                                                                          | None                                                                                                                        | M           | Low         |
| R1  | Updates that matter, on both sides                    | All of it                                                                                   | Premium candidates' and Premium jobs' instant alerts keep their speed                                                       | M           | Low         |
| R2  | Fresh, honest listings (no ghost or stale jobs)       | All of it                                                                                   | None                                                                                                                        | M           | Low         |
| R3  | Hiring status on every job card and page              | All of it                                                                                   | None                                                                                                                        | S–M         | Low         |
| R4  | Application progress candidates can see               | All of it; never sold                                                                       | Premium keeps its standing among applicants (bands)                                                                         | S–M         | Low         |
| R5  | Fresher-fair matching, ranking and alerts             | All of it                                                                                   | None                                                                                                                        | M           | Low         |
| R6  | A fit-ranked applicant queue that explains its order  | The queue and the explanation, on every plan                                                | Breakdown and hiring priorities stay Standard and up                                                                        | M           | Low         |
| R7  | Precise targeting, fewer careless applications        | Pre-apply check, application caps, must-haves                                               | Knock-outs and the job coach stay Standard and up                                                                           | M           | Low         |
| R8  | A hiring pipeline that never loses anyone             | List, notes and the needs-action inbox                                                      | Board view, tags and mentions: Standard and up; team analytics: Enterprise                                                  | M–L         | Low         |
| R9  | Who is really hiring: employer type and "Hiring for"  | All of it                                                                                   | None                                                                                                                        | S–M         | Low         |
| P1  | Quantity with volume pricing (job posts and CV plans) | None                                                                                        | Standard, Premium, CV Lite and CV Pro: ×2 at 10% off, ×3 at 15% off, with a longer window to use them                       | S–M         | None        |
| P2  | Combo plans: a job plan plus a CV plan                | None                                                                                        | Four combos at 10% off the pair, each part bought 1–3 times                                                                 | M           | None        |
| P3  | Custom-offer builder for CV Enterprise                | None                                                                                        | A super-admin tool covering usage, features, team, price, payment and renewal terms, versions and approvals                 | M–L         | None        |

**Table 2. What each plan gains, against the nearest rival price** (sources in Appendix B; rival employer prices are mostly quoted before GST, Hire Adda's include it, so the real gap is wider than shown)

| Plan                             | Price (incl. tax)                                                             | What it gains                                                                                                                                                                                                                                               | Nearest rival price                                                                                                                   |
| -------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Candidate Free                   | ₹0                                                                            | Chat and calls with verified employers, consent before contact, invites, closure on every application, responsiveness badges, scam warnings, Hindi interface, feed and alert controls, apply queue (5 a day), interview-day card and guides, weekly summary | Apna, Cutshort, Indeed: free                                                                                                          |
| Candidate Premium                | ₹199 / 30 days (unchanged)                                                    | Auto-apply (up to 10 a day), job-specific prep packs, viewer names and results ledger, quiet-month extension, first message to the recruiter after shortlisting (in-app)                                                                                    | Naukri Pro ₹999 / month; LinkedIn Premium Career about ₹1,400–1,900 / month (unconfirmed)                                             |
| Candidate Premium 90 (new)       | ₹499 / 90 days                                                                | Same as Premium, one-time, no renewal                                                                                                                                                                                                                       | Naukri Pro ₹1,999 / 3 months; iimjobs Pro ₹2,000 / 6 months                                                                           |
| Employer Free                    | ₹0                                                                            | Chat and voice with applicants, interview scheduling and reminders, decision step, offers, joining confirmation, closure                                                                                                                                    | Naukri free post: 7 days, 50 applications (reported); LinkedIn: one free post at a time                                               |
| Standard                         | ₹499 / job (unchanged)                                                        | Video interviews, rounds and scorecards, 25 invites, knock-outs with delayed declines, notice-period tracker; its 10 unlocks become 10 accepted contacts                                                                                                    | Naukri Hot Vacancy ₹1,650 + GST; apna from about ₹699                                                                                 |
| Premium                          | ₹999 / 3 jobs (unchanged)                                                     | One walk-in drive per job, 100 invites per job, Joining Cover, talent rediscovery, 20 accepted contacts, hiring trends                                                                                                                                      | foundit ₹2,400 for 3 posts (unconfirmed); Naukri SMB ₹2,500 + GST / 30 days, 2 posts                                                  |
| Hiring Desk (new)                | ₹2,999 / 30 days                                                              | Up to 10 live jobs with Premium features, 3 team seats, 100 accepted contacts, 300 invites, unlimited walk-in drives, video, Joining Cover                                                                                                                  | WorkIndia ₹2,350 / 30 days, one active job; Shine ₹4,999 / 30 days, 3 posts (unconfirmed); Naukri SMB ₹4,950 + GST / 60 days, 5 posts |
| CV Lite                          | ₹1,999 / 15 days (unchanged)                                                  | 200 accepted contacts (charged on acceptance), 100 invites, chat and voice                                                                                                                                                                                  | Resdex Lite ₹4,000 for 100 views (unconfirmed)                                                                                        |
| CV Pro                           | ₹3,999 / 30 days (unchanged)                                                  | 500 accepted contacts, 300 invites, video, rediscovery                                                                                                                                                                                                      | Resdex Lite ₹10,500 for 300 views; LinkedIn Recruiter Lite about ₹8,260 / month (reported)                                            |
| CV Enterprise                    | Custom                                                                        | Joining analytics across teams, team-wide templates and stage labels, custom limits                                                                                                                                                                         | Resdex and LinkedIn Recruiter by quote                                                                                                |
| Walk-in Drive add-on (new)       | ₹499 / drive                                                                  | Slots, tokens, reminders, check-in and attendance for Free and Standard jobs                                                                                                                                                                                | WorkIndia charged ₹50 per call received (2022, dated)                                                                                 |
| Contact pack add-on (new)        | ₹499 / 50 accepted contacts, 30 days                                          | More accepted contacts for job-plan employers                                                                                                                                                                                                               | CV Lite works out at about ₹10 a contact                                                                                              |
| Assisted Hiring                  | ₹1,499 / 7 days (unchanged)                                                   | CVs shared only after each candidate consents                                                                                                                                                                                                               | Cutshort Assisted: 8.33% of CTC on hire                                                                                               |
| Quantity packs (new pricing, P1) | ×2 at 10% off, ×3 at 15% off; e.g. 3 Standard posts ₹1,272, 3 CV Lite ₹5,097  | A chooser on every plan card and pricing page, and up to 45 or 60 days to use the credits                                                                                                                                                                   | foundit ₹5,000 for 10 posts; Resdex Lite ₹10,500 for 300 views against ₹4,000 for 100 (unconfirmed)                                   |
| Combos (new, P2)                 | A job plan plus a CV plan at 10% off the pair; e.g. Standard + CV Lite ₹2,248 | One checkout, each part with its own quantity                                                                                                                                                                                                               | Naukri SMB ₹2,500 + GST / 30 days with 2 posts and 60 CV views; Shine ₹4,999 / 30 days with 3 posts and 100 views (unconfirmed)       |

**Table 3. What changes in features Hire Adda already has** (improvements, not new products)

| Today                                                                                                                                 | What changes                                                                                                                                             | Entry              |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Contact access and CV unlocks reveal phone and email as soon as the employer pays                                                     | A contact request the candidate accepts; the credit is spent only on acceptance                                                                          | G2                 |
| Premium's "Call or WhatsApp HR" and "recruiter contact when shortlisted" hand over phone numbers                                      | In-app call and chat; current buyers keep the old way until their plan ends                                                                              | C6, G1, decision 3 |
| Rejection reason is optional and goes one application at a time                                                                       | Reasons from a list, polite bulk declines after two working days, undo before sending                                                                    | G4, C2             |
| Applications wait in Applied or Viewed for ever                                                                                       | Digest nudges at 7 and 14 days, a neutral closure at 21                                                                                                  | G4                 |
| The Verified badge needs Premium plus an ID check                                                                                     | Employers see an "ID verified" signal on every ID-verified candidate for free; the Premium badge stays                                                   | D3, decision 11    |
| Profile Boost and top visibility are sold with no proof of what they did                                                              | A results ledger and a free extra month after a quiet month                                                                                              | F1                 |
| Candidates see only a count of profile views                                                                                          | Viewers by industry free; by company name in Premium                                                                                                     | F1                 |
| Salary insights sit inside the candidate's analytics                                                                                  | Public salary pages built only from disclosed pay                                                                                                        | F3                 |
| Job alerts and the daily digest                                                                                                       | Alert intensity per channel, "not interested" feeding alerts, hide applied and seen jobs                                                                 | C2                 |
| "Did you apply on X?" on external jobs                                                                                                | A "heard back from X?" follow-up at day 21                                                                                                               | G4                 |
| Assisted Hiring emails CVs to the employer                                                                                            | Only after each candidate consents                                                                                                                       | G2                 |
| The "never pay" warning lives on the Security page                                                                                    | Warnings on jobs, in apply, at contact reveal, in chat, with offers and invites                                                                          | G6                 |
| Open-to-work status, profile visibility and blocked companies                                                                         | Presets that also set alert volume; employed candidates visible only to verified employers                                                               | C2, D4             |
| Custom date and time pickers (arrow keys already work)                                                                                | Typed entry and a full keyboard and screen-reader pass                                                                                                   | D1                 |
| Uploaded résumés stored at public file URLs                                                                                           | Streamed through the API, as verification documents have been since 25 Oct 2026                                                                          | D5 (Phase 0)       |
| Walk-in details are text on the job                                                                                                   | A walk-in drive manager: slots, tokens, check-in, attendance                                                                                             | C4                 |
| Selected, Offered and Hired are bare statuses                                                                                         | A decision step, an in-platform offer, acceptance and joining confirmation                                                                               | C5                 |
| Consultancies fill a "Client Company" field; jobs show "{Client} via {Agency}"; only the company page says "Staffing agency"          | A "Hiring for" field (required for agencies, or "confidential client"), a type chip on every card, client confirmation, a "direct employers only" filter | R9                 |
| "No longer accepting applications" appears only on a closed job's own page                                                            | One status chip on every card, page, alert and email, with the Apply button following it                                                                 | R3                 |
| The application page shows its status and history                                                                                     | A stage tracker with "what happens next, and by when"                                                                                                    | R4                 |
| Matching reads skills, target role and degree                                                                                         | It also reads certifications, project technologies, field of study and internships                                                                       | R5                 |
| Best-match sort with reasons                                                                                                          | A review queue and a "how this list is ordered" panel, Premium tie-break included                                                                        | R6                 |
| Applicant lists with filters, sorting, export and bulk actions                                                                        | Notes, tags, @mentions, a board view and a needs-action inbox                                                                                            | R8                 |
| A 1–3 quantity stepper appears only at checkout: full price per unit, one shared 15- or 30-day window                                 | A chooser on every plan card and pricing page, volume discounts and longer use-by windows                                                                | P1                 |
| CV Enterprise offers set only price, validity, unlocks, seats and expiry, and their plan always copies CV Enterprise's fixed features | A full offer builder: usage, features, team, payment and renewal terms, versions and approvals                                                           | P3                 |

## Scams and silence decide where the paywall goes

The Indian evidence ranks trust and silence above any missing feature. Fear costs more than fraud: **over 75% of job seekers at times pass up genuine-looking openings for fear of a scam, while only 3% report losing money** ([CXOToday](https://cxotoday.com/research/indeed-report-job-scams-erode-trust-as-50-of-indian-job-seekers-struggle-to-spot-real-recruiters/)), and LinkedIn finds **90% of reported scam attempts push the conversation to personal messaging apps, over half in the first message** ([People Matters](https://www.peoplematters.in/news/performance-management/82percent-indian-professionals-now-check-if-jobs-are-scams-before-applying-linkedin-49585)). Naukri, foundit and Apna each tell candidates that a genuine job never costs money ([Naukri](https://www.naukri.com/faq/job-seeker-security-advice); [foundit](https://www.foundit.in/career-advice/beware-of-fraud-calls-in-the-name-of-monster/); [Apna](https://apna.co/candidate-help-center/73/how-to-know-if-a-job-is-genuine-or-fake)), so anything resembling payment to be contacted, to learn an application's fate or to stay safe reads as the scam pattern. That rule puts G1–G7, the chat and voice half of C6, D3 and the cores of C4 and C5 in the free tier, and it is why G2 lets the candidate, not the payer, decide when a phone number moves.

Indian candidates pay for information and control they can check. The few positive verdicts on paid tiers concern seeing who viewed a profile and how one compares with other applicants ([Grapevine](https://www.grapevine.in/post/is-it-worth-buying-linkedin-premium-2a43f6c6-3367-420a-875b-2258e6f0f37e)); the many negative ones concern visibility that brought no calls, auto-renewal and sales calls ([Trustpilot](https://www.trustpilot.com/review/www.naukri.com)). Hire Adda's Premium already sells the right kind (Match Coach, standing among applicants) beside the risky kind (Profile Boost, top of recruiter search), so F1 adds proof, and C1 and C3 add effort-saving tools that Naukri bundles at ₹999 a month. With about **₹1,900 a month called "pricey" for LinkedIn Premium** ([Fishbowl](https://www.fishbowlapp.com/post/at-1900-per-month-linkedin-premium-seems-quite-pricey-for-the-indian-market-would-love-to-know-experiences-of-people-who)) and Hire Adda at a fifth of Naukri Pro's monthly price, the proposal adds value at today's price and a longer pass rather than a higher price.

Employers judge a platform by a relevant, real candidate who joins, while most platforms bill for posts, views and credits; the angriest employer reviews come from buyers promised an outcome that never arrived ([Trustpilot](https://www.trustpilot.com/review/internshala.com)). Indeed withdrew per-application billing after disputes and surprise bills ([SHRM](https://www.shrm.org/in/topics-tools/news/talent-acquisition/indeed-pay-per-application-pricing-ends-dec-18)), and Info Edge says selling its AI recruiting agent "was creating a lot of friction", so it now gives it free to many recruiters ([Info Edge](https://www.infoedge.in/pdfs/financial_pdfs/f_Earnings/investor-concall-transcript-28May2026.pdf)). Hire Adda should link price to outcome only where the rule is simple and the cost bounded (credits spent on acceptance, a free re-opening when a hire fails to join) and charge for the hiring pipeline rather than for AI.

## The owner's fourteen asks, one entry each

### C1. Candidate auto-apply, with controls and customisation

**Problem.** Bulk bots perform badly: one job seeker's roughly **5,000 bot applications brought about 20 interviews**, about what 200–300 manual ones had produced ([The Independent SG](https://theindependent.sg/man-applies-5000-jobs-using-ai-job-gpt-gets-solid-offer-after-20-interviews)), while 34% of recruiters already spend up to half their week on junk applications ([Greenhouse](https://www.greenhouse.com/newsroom/an-ai-trust-crisis-70-of-hiring-managers-trust-ai-to-make-faster-and-better-hiring-decisions-only-8-of-job-seekers-call-it-fair)). Naukri's Neo, sold inside Pro, sets the Indian benchmark: it applies only to live Naukri jobs ([Naukri](https://www.naukri.com/naukri360/neo-auto-apply-job-agent)) under a 50-a-day cap on all applications ([Naukri FAQ](https://www.naukri.com/faq/job-seeker-search-how-many-jobs-can-i-apply-to-in-a-day-/-month)).

**Today.** Easy apply on direct jobs; "Did you apply on X?" on the 20–25k external jobs; Premium's Match Coach drafts an application note. Nothing applies on its own.

**Build.** A strong-match queue for everyone and automatic sending for Premium, both only to Hire Adda's direct jobs from verified employers; external jobs are never submitted by machine. The agent halts at any screening question without a confirmed saved answer, never invents pay or eligibility answers, sends hidden-pay jobs to the queue rather than judging them against a pay floor (so hidden pay cannot be inferred), applies at most twice to one company in 30 days, and logs "why we applied" and the outcome on each application. Employers get an "Auto-applied" label, a filter and a per-job off switch; auto-applications never fill more than half of a Free job's 50-application cap.

**Controls.** Match threshold (default 75%, range 70–90); radius, work mode, shift, notice-period fit and a pay floor on disclosed pay; excluded companies and keywords; which CV and note template to use; mode ("ask me each time", "send after 12 hours unless I remove it" as default, or "send now"); pause. One daily cap shared with manual applying (suggest 30), of which 10 automatic, 5 in the first week.

**Placement.** Free: the review-and-send queue, 5 a day. Premium (₹199/30 days; new ₹499/90 days): automatic sending. Payment buys saved effort and better targeting, never a bigger cap or a lower quality floor.

**Effort and VPS risk.** M. Low: one daily pass per Premium user on the existing match engine, spread with jitter; employer alerts batched into digests.

### C2. More personalisation for candidates and employers

**Problem.** Irrelevant, high-volume alerts are the most visible Indian complaint about portals ([G2](https://www.g2.com/products/naukri-com/reviews)), and uninstalls rise beyond about two pushes a day ([MoEngage](https://info.moengage.com/hubfs/Retention%20Benchmark%20reports/e-commerce-app-india-report_final.pdf)). Rivals give the fixes away: Naukri hides jobs that miss salary or location preferences, and Indeed's "Not interested" also cleans alerts ([Naukri FAQ](https://www.naukri.com/faq/job-seeker-getting-around-naukri); [Indeed Help](https://in.indeed.com/help/job-seekers/articles/32603395892109-adding-or-editing-job-search-preferences)).

**Today.**

- Candidates have:
  - match scores and reasons on every job;
  - recommendations;
  - alerts, saved searches and a daily digest;
  - quiet hours;
  - near-me search;
  - an open-to-work status, a profile-visibility setting and a blocked-companies list.
- Premium candidates also get priorities and match filters.
- Employers have best-match sort, hiring priorities (Standard), saved candidates, talent pools and saved-search alerts (CV Pro).

**Build for candidates.** "Not interested" with a reason on every job, feeding both feed and alerts; hide applied or seen jobs; three alert intensities ("fewer, better" means 70%+ matches and at most one push a day; standard; everything), set per channel; pay floor on disclosed pay, commute radius, shift and work-mode preferences; a "broaden my feed" switch; search-status presets (active, open, not looking) that also set visibility and alert volume. Protected traits never feed matching, since audits find gender bias where declared gender does ([IZA](https://ideas.repec.org/p/iza/izadps/dp17245.html)).

**Build for employers.** Saved applicant views, message templates, stage labels inside the standard statuses (candidates keep seeing the standard ones), and knock-out rules whose declines go out politely after a two-working-day delay and can be undone, the opposite of Workable's silent disqualification ([Workable](https://help.workable.com/hc/en-us/articles/115012238688)). Talent rediscovery surfaces past applicants who asked to be kept in mind when a similar job is posted ([SHRM](https://www.shrm.org/topics-tools/news/technology/talent-rediscovery-tools-help-address-labor-shortages)).

**Placement.** Candidate controls free, as at every rival; Premium keeps priorities and match filters. Employers: saved views and 3 templates free; knock-outs, labels and unlimited templates in Standard; rediscovery in Premium, Hiring Desk and CV Pro.

**Effort and VPS risk.** M. Low: preferences become filters on existing search queries.

### C3. Candidate interview preparation

**Problem.** Only **32% of Indian job seekers feel ready for interviews**, and confidence falls from 44% of English-medium to 26% of regional-language candidates ([Business Today](https://www.businesstoday.in/education/exams/story/only-3-in-10-indians-feel-ready-confident-for-job-interviews-freshers-hit-hardest-report-477396-2025-05-22)). Free prep is plentiful (AmbitionBox, Glassdoor, InterviewBit, Apna's lounges) and Naukri bundles AI mock interviews into Pro at ₹999 a month ([Tribune](https://www.tribuneindia.com/news/business/naukri-launches-ai-powered-resume-maker-to-help-job-seekers-build-professional-recruiter-ready-cvs-effortlessly)), so paid prep must be personal to the job; generic "you said um 12 times" feedback is widely dismissed ([Jobscan](https://www.jobscan.co/blog/not_all_ai_mock_interviews_tools_are_equal/)).

**Today.** No prep. Match Coach and skill gaps already know each job's requirements and the candidate's gaps.

**Build.** Free: an interview-day card for each scheduled interview (time, calendar file, place or link, what to bring, and "no genuine interview asks for money or an OTP"); role, HR-round and fresher aptitude guides; interview experiences written only by candidates who reached an interview through Hire Adda, moderated (no confidential test content, no named interviewers, no removal of compliant posts at an employer's request, nothing attached to a confidential employer). Premium: a prep pack per job built by the match engine (likely questions for each requirement, the candidate's own CV evidence to cite, honest framing for each gap, the company's interview experiences) and a practice recorder that runs in the browser and uploads nothing, scored against a rubric of requirement terms covered, length and structure. English and Hindi come first. Pay talk uses market bands, never a job's hidden pay.

Optional AI feedback (decision 12):

- **What it does:** practice answers, typed or transcribed in the browser, are sent for feedback against the job's requirements.
- **How it runs:** through the Gemini (Vertex AI) integration that résumé parsing already uses, under a monthly quota like the 1 / 5 parse quota.
- **What it costs:** each call is billed per use, but it adds no CPU on the VPS.

Left out: a live LLM mock interviewer, and live-interview "copilots", which employers treat as cheating.

**Placement.** Basics free; job-specific packs in Premium, because personalisation is what paid prep must add.

**Effort and VPS risk.** M, plus content work on question banks per skill. Low: templating only; recordings stay on the device.

### C4. An interview step in the hiring pipeline

**Problem.** Scheduling is table stakes and often free: Zoho Recruit's free plan includes it and Indeed's video interviews were free ([Zoho](https://www.zoho.com/recruit/pricing.html); [Indeed](https://www.indeed.com/news/releases/indeed-expands-free-video-interviewing-options-to-all-jobs-posted-on-site)). India has no independent no-show figure; a vendor puts peaks at **20–30% in manual volume hiring** ([TheHireHub](https://www.thehirehub.ai/blog/interview-no-show)), and vendors report **30–33% fewer no-shows from WhatsApp booking with 24- and 2-hour reminders** ([Cronofy](https://www.cronofy.com/case-studies/booking-interviews-via-whatsapp); [Recruitee](https://recruitee.com/whatsapp-hiring-old)). Proxy interviews are rising: Infosys postponed assessments for 20,000+ applicants after impersonation ([People Matters](https://www.peoplematters.in/amp/news/recruiting-and-onboarding/infosys-postpones-hiring-exams-for-20000-candidates-following-impersonation-cases-50153)).

**Today.** Nothing in the product. The database has an unused `INTERVIEW_SCHEDULED` status and `interviewDate`/`interviewNotes` fields; jobs carry walk-in details; webhooks have no interview events.

**Build.** From an application the employer proposes one to three slots, or a walk-in window, and a mode: in person, in-app voice, in-app video or an outside link. The candidate confirms, picks, asks for another time or declines in one tap. Reminders go 24 and 2 hours ahead by app, push, email and a WhatsApp template with confirm and reschedule buttons; both sides get a calendar file; either side can record a no-show, including "interviewer didn't join". After each interview the employer records next round, selected, on hold until a date, or not selected, with nudges at days 3, 7 and 14 and a neutral auto-closure at day 30 that counts against responsiveness (G5). The "ID verified" mark shows in every interview header. Standard adds rounds, panel members from the team, a short scorecard, an interview kit drawn from the job's requirements, video and interview webhooks. The walk-in drive manager adds slot capacity, token numbers, check-in by code, attendance and show-up rates, with remaining slots shown as a band ("few left"), never a count.

**Placement.** The core is free on every job plan, as at rivals; depth is paid. Premium includes one walk-in drive per job and Hiring Desk unlimited drives; Free and Standard jobs buy the ₹499 add-on.

**Effort and VPS risk.** L overall; the core is M. Low–Medium: reminders cluster on round hours, so add jitter and rate-limit sends.

### C5. Final selection: offer, acceptance and joining day

**Problem.** In India a hire counts on the joining date. Third-hand figures put 2025 offer dropout at **28% in GCCs and 38% at product startups**, with most drop-outs traced to 60–90-day notice periods and about 42% to counter-offers ([The People's Board](https://www.thepeoplesboard.com/hr-voices/the-90-day-notice-period-debate-is-it-hurting-indian-tech-hiring/)); recruiter contact fades once an offer is accepted ([People Matters](https://www.peoplematters.in/article/recruiting-and-onboarding/offer-accepted-but-will-they-join-why-yes-doesnt-always-mean-yes-in-todays-hiring-landscape-43384)). HR suites offer digital acceptance with "return with comments" ([Darwinbox](https://darwinbox.com/blog/introducing-candidate-login)); none of the portals reviewed covers offer to joining.

**Today.** SELECTED, OFFERED and HIRED statuses with a notification on each change; no offer document, acceptance or joining confirmation.

**Build.** A decision step: selected, on hold until a date, or not selected with an optional reason from a list that excludes protected traits. An in-platform offer: role, CTC (visible to that candidate only), location, joining date, expiry and an optional PDF kept in private storage. The candidate accepts with an OTP-confirmed click (timestamp and document hash, no paid e-signature), declines with a reason, or asks a question in chat. Each offer carries a code that a public page checks, confirming validity and date and naming the employer only for non-confidential jobs; 49% of recruiters say candidates already ask them to confirm roles are real ([LinkedIn](https://news.linkedin.com/2026/LinkedIn-Job-Search-Safety-Pulse)). The notice-period tracker records the last working day and buyout status entered by the candidate, asks "still joining on <date>?" at 30, 14, 7 and 1 days with a private "something changed" answer, adds a pre-joining checklist and raises a rule-based dropout-risk flag. On the day both sides confirm "joined", which sets HIRED, or "didn't join". No shared lists of candidates who renege.

**Placement.** Decision, offer and joining confirmation free on every plan, because they produce the data G8 sells; the tracker follows the job's plan from Standard up.

**Effort and VPS risk.** M–L. Low: check-ins scheduled with jitter; offer files streamed, never served from public links.

### C6. Contact inside the platform: chat, voice and video calls

**Problem.** Scams live off-platform: 90% of those reported to LinkedIn push the chat to personal messaging ([People Matters](https://www.peoplematters.in/news/performance-management/82percent-indian-professionals-now-check-if-jobs-are-scams-before-applying-linkedin-49585)), and one exposed number drew 5–6 spam calls a day within a week ([Apna](https://apna.co/career-central/?p=8011)). Yet the phone is India's real hiring channel (Apna sells candidates' numbers for database credits ([Apna help](https://employer-help-centre.apna.co/support/solutions/articles/1060000120759-what-is-apnadatabase-how-can-i-access-it-with-credits-))), and masking fails if the real number sits beside the call button ([Edesy](https://edesy.in/number-masking/use-cases/recruitment)). Built-in video is rare: only Indeed (free) and Hirect offered it among the products reviewed.

**Today.** No chat or calls; contact moves to phone, email or WhatsApp after an unlock. Socket.IO 4 with the Redis adapter, Firebase presence, push, email and WhatsApp templates already exist.

**Build.** Chat as in G1. Voice and video run browser to browser (WebRTC) with signalling on Socket.IO and a self-hosted coturn relay for sessions that cannot connect directly; plan for **25–35% of Indian sessions to need the relay**, because over 90% of mobile operators use carrier-grade NAT ([Sover](https://sover-docs.pages.dev/annex-webrtc-p2p-direct-connection-rates-mobile-home-nat)). A call starts only when the other side accepts a request, or at a booked interview slot; quiet hours apply; calls are one-to-one, since panels need a media server; video is capped at standard definition and drops to audio under strain; nothing is recorded. Relay guards: credentials that expire and go only to the two people in an accepted call, never an open relay; a ceiling on concurrent relayed sessions (start at 10 video and 50 audio, about 16 Mbps each way at full load); per-session bitrate limits; above the ceiling, audio only, then chat or an outside meeting link. Browser-to-browser calls reveal each side's IP address, so candidates get an "always relay my calls" switch that counts toward the ceiling. Confidential employers appear as "Verified employer (confidential)" until they reveal themselves.

**Placement.** Free for candidates, always; Premium's "call or WhatsApp HR" becomes an in-app call (decision 3). Employers: chat and voice on every plan; video from Standard, plus Hiring Desk, CV Pro and Enterprise, because the relay is the one real running cost.

**Effort and VPS risk.** L. Medium–High, from bandwidth rather than CPU: **a relayed SD call moves about 1 GB an hour through the server** (Appendix C). The web ingress holds port 443 on the server's address. TLS relaying therefore needs port 5349, or routing by SNI, and some locked-down office networks will fall back to the outside link. Firebase presence: check which Firebase plan the project is on. The free Spark plan caps the Realtime Database at 100 simultaneous connections. If chat pushes past that, move presence to the Socket.IO and Redis setup that already exists.

### G1. In-platform messaging

**Problem.** As in C6; Apna keeps chats in-app because reports and enforcement only work there ([Apna](https://apna.co/career-central/how-apna-detects-blocks-fake-recruiters/)).

**Today.** None.

**Build.** One thread per employer, candidate and job, opened by an application, an accepted invite or an accepted contact request.

- **Verified employers** may write first in any of their threads.
- **Unverified employers** may write only to their own applicants, at a quarter of the caps, under a "not yet verified" label and the stronger warning panel. This keeps them from being pushed to phone calls.
- **Candidates** can always reply. Premium candidates may write first once shortlisted, which is today's "recruiter contact" promise moved in-app. New-thread caps per employer per day (Free 20, Standard 100, Premium 300, Hiring Desk 500), lower in an employer's first week. Every message is checked with simple patterns for fees, deposits, OTPs, Aadhaar, bank or UPI details, "message me on WhatsApp or Telegram", phone numbers and short links; a hit shows the candidate an inline warning with one-tap report, and a fee demand freezes the employer pending human review. PDF and image attachments up to 5 MB, in private storage. Candidates can hide read receipts. WhatsApp carries only a template nudge for a message unread after an hour (at most one per thread a day, outside quiet hours), never the conversation, so template-less sending stays declined. Threads are kept 12 months after closing, the DPDP Rules' one-year floor for logs, then deleted.

**Placement.** Free for candidates; included in every employer plan within the caps.

**Effort and VPS risk.** M. Low–Medium: one socket per online user; pattern checks are cheap; no retry loops on delivery, since event floods and resource spikes have triggered suspensions before.

### G2. Consent before a paying employer sees contact details

**Problem.** Spam calls after a CV is shared rank third in the research's synthesis of Indian complaints, and many candidates believe their CVs are passed on ([Business Today](https://www.businesstoday.in/latest/trends/story/linkedin-naukri-nothing-short-of-horror-frustrated-job-seeker-on-how-job-platforms-in-2025-are-sucking-soul-460167-2025-01-09)). Employers resent paying for stale or unreachable profiles, and Resdex payments are not refunded ([Naukri FAQ](https://company.naukri.com/landing-page/naukri_faq/new/recruiter/account_management.html)). Lawyers advise explicit consent for any use beyond the application itself ([Mondaq](https://www.mondaq.com/india/data-protection/1591018/handling-resume-submissions-under-indias-digital-personal-data-protection-act)).

**Today.** Unlock credits open phone and email behind a paywall; candidates can go private, leave search and hide from named companies.

**Build.** For anyone who has not applied to that employer, an unlock becomes a contact request naming a live job, with an optional note. The candidate sees the verified badge, the job, match reasons and pay if disclosed, and chooses "share number and email", "chat only", "not interested" or "block this company". Requests expire after 7 days. **The credit is held on request, spent on acceptance and returned on decline or expiry**, so employers pay only for people who say yes; outstanding requests are capped at twice the credits left. Candidate defaults: ask every time, or auto-share with verified employers for 70%+ matches, or never share my number. Applying still shares contact with that employer, with a "chat only" option. Employer notifications report counts only.

The same gate covers:

- CVs emailed by Assisted Hiring;
- Vendor Connect leads;
- CV Enterprise's bulk CV download, which includes contact details only for candidates who accepted or who chose to auto-share.

Each acceptance is stored as a consent record.

**Placement.** Free for candidates. In Standard, Premium and the CV plans, "unlocks" become "accepted contacts"; a new Contact pack sells 50 for ₹499 (30 days), in line with CV Lite's roughly ₹10 a contact.

**Effort and VPS risk.** M. Low.

### G3. Invite to apply

**Problem.** **74% of Indian recruiters struggle to find qualified candidates** ([Storyboard18](https://www.storyboard18.com/digital/ai-generated-job-applications-add-to-hiring-challenges-in-india-report-88724.htm)), but invitations turn into noise: Apna says candidates skip interviews partly because they get several invitations at once ([Apna](https://apna.co/employer-help-center/739/why-are-candidates-not-turning-up-for-interviews)).

**Today.** No invites; Premium employers see close fits, and CV search ranks by fit.

**Build.** From CV search, close fits, a talent pool or a profile, an employer invites a candidate to one live job. The candidate sees the job, the employer's verification, match score and reasons and pay only if disclosed, then applies in one tap (screening questions still apply), declines with a reason, or snoozes. An invite shares no contact details. Limits on both sides: per job per day by plan; at most three invites a day per candidate across all employers and one per employer per job family a month; candidates choose who may invite them (any verified employer, 70%+ matches only, or nobody). Invited applications carry a tag; employer notifications report counts only.

**Placement.** Standard 25 per job, Premium 100 per job, Hiring Desk 300 a month, CV Lite 100, CV Pro 300, Enterprise by quote. Free job plans have no sourcing tools and get none; receiving invites is free.

**Effort and VPS risk.** S–M. Low.

### G4. Auto-closing applications nobody acts on

**Problem.** 61% of Indian freshers rarely or never hear back ([CXOToday](https://cxotoday.com/others/the-first-job-hurdle-why-70-of-young-jobseekers-say-the-hunt-has-gotten-harder/)); **34% of candidates assume they have been ghosted after one silent week** ([Criteria](https://www.criteriacorp.com/blog/ghostbusters-how-keep-candidate-communication-expectations)); most of the top-rated employers in the largest benchmark decide within 3–5 days, and any feedback lifts candidates' willingness to refer by 50–75% ([Survale](https://survale.com/2025-candidate-experience-cande-benchmark-research-key-statistics/)). Ontario now requires a decision update within 45 days of the last interview ([Hicks Morley](https://hicksmorley.com/2025/12/16/new-year-new-rules-ontario-job-posting-requirements-take-effect-january-1-2026/)).

**Today.** Applications stay Applied or Viewed indefinitely.

**Build.** Digest nudges with counts at days 7 and 14 for untouched applications. At day 21 without an employer action, the application closes with a neutral message and a new terminal status distinct from rejection.

That status ships in two deploys:

1. The first deploy adds the value and the code that can show it.
2. The second deploy starts writing it.

That way, pods still on the old code never read a value they don't know. An employer may extend an application once by 14 days, which tells the candidate "still reviewing". Filling or closing a job closes its open applications at once. A listing expiring does not, because employers keep reviewing after a 7- or 15-day listing ends; the 21-day timer still runs. Bulk "not selected" goes out after two working days, politely, reversible until sent, with optional reasons. Every closure offers "keep me in mind for similar roles here", the consented pool behind rediscovery. External applications never auto-close: at day 21 the candidate is asked "heard back from X?", and the job stays listed whatever the state of its source.

**Placement.** Free on every plan; closure is the core of trust.

**Effort and VPS risk.** S–M. Low–Medium: close in chunks, and send these closures by app and email only.

### G5. An employer responsiveness signal

**Problem.** Indeed India badges employers whose response rate tops 51% over a rolling 30 days ([Workable help](https://help.workable.com/hc/en-us/articles/16965390312215-What-is-a-Responsive-Employer-Badge-on-Indeed); [Indeed India](https://in.indeed.com/help/employers/articles/what-is-an-employer-response-badge)), and LinkedIn steers members to jobs where they are likely to hear back ([Fortune](https://fortune.com/2025/02/02/linkedin-indeed-greenhouse-job-seekers-likely-response-interviews/)). Candidates already screen for staleness: 34% check when a job was first posted ([Resume Builder](https://www.resumebuilder.com/ghost-jobs/)). No platform has published the badge's effect.

**Today.** None.

**Build.** Nightly, per company over 90 days of direct applications: the share that got a real action (shortlist, decline with a message, interview, chat reply; a view does not count) before auto-closure, and the median days to it. Positive bands on job and company pages ("Responds to most applicants", "Usually replies within 3 days") once at least 10 applications fall in the window, and "Actively reviewing" when the employer acted on that job in the past 3 days; otherwise "New on Hire Adda" or nothing. The signal feeds ranking and recommendation reasons. On confidential jobs the badge uses that job's own figures, never the company's, so it can't hint at who is hiring. External jobs show only a positive "seen live on the company site in the last 3 days", never a stale warning. Employers see their own figures. The badge is earned, never sold.

**Placement.** Free.

**Effort and VPS risk.** S. Low: one nightly aggregate.

### G6. Scam warnings where the risk is

**Problem.** Half of Indian candidates name a verified recruiter identity as the strongest trust signal ([CXOToday](https://cxotoday.com/research/indeed-report-job-scams-erode-trust-as-50-of-indian-job-seekers-struggle-to-spot-real-recruiters/)), and they feel most exposed while browsing listings and at a recruiter's first message ([People Matters](https://www.peoplematters.in/news/performance-management/82percent-indian-professionals-now-check-if-jobs-are-scams-before-applying-linkedin-49585)). Apna reports 45% less scam exposure after fee-demand alerts, a recruiter phone check and verification, a company claim ([Business Today](https://www.businesstoday.in/technology/news/story/apnaco-launches-ai-powered-tool-apna-safety-to-curb-job-scams-in-india-during-festive-hiring-495735-2025-09-25)).

**Today.** The "never pay anyone for a job" warning sits only on the Security page; job reports, company verification and claim, the integrity system and moderation exist.

**Build.** A one-line "Hire Adda and genuine employers never charge you" on every job, with a stronger panel on risky patterns (work from home, part-time "tasks", data entry, overseas, unverified or brand-new employers). Warnings in the apply flow for unverified employers, at every contact reveal, inside chat on pattern hits (G1), with every offer (code check, C5) and with interview invites (no fees for training, uniforms or "processing"). A "check a recruiter" lookup by phone or email that returns verified, registered, unknown or blocked, rate-limited against harvesting. Fee language held for review at job submission. Agent-posted overseas jobs must show the agent's eMigrate registration. Reporters hear the outcome, and every warning links the 1930 helpline and cybercrime.gov.in ([RTI Wiki](https://righttoinformation.wiki/cyber/online-job-scam)). WhatsApp templates gain a "Hire Adda never asks for money" line as they are re-approved.

Added from your Reddit findings:

- **A trust card on every job and company page:** verification status, time on Hire Adda, the responsiveness band (G5), the employer type (R9) and reports acted on.
- **Payment-request flags at every way a fee can arrive:** the job text at submission, chat (G1), offers (C5) and interview invites (C4). Each flag offers one-tap reporting, and the reporter hears the outcome.

**Placement.** Free for everyone, never paid.

**Effort and VPS risk.** S for the warnings, M for the lookup and chat checks. Low.

### G7. A translated interface

**Problem.** **98% of Indian internet users use Indic languages online** ([Business Today](https://www.businesstoday.in/technology/news/story/indias-internet-revolution-key-insights-from-kantar-and-iamai-report-461043-2025-01-16)); in 2021, 57% of Apna's users chose a regional language to search ([Business Standard](https://business-standard.com/article/companies/57-indians-prefer-using-regional-languages-for-job-search-apna-com-study-121120101216_1.html)); 92% of frontline postings need no or only basic English ([Outlook Business](https://www.outlookbusiness.com/news/employer-outreach-lagging-behind-female-demand-for-frontline-jobs-report)).

**Today.** English interface; FAQs in English, Hindi, Bengali, Marathi, Tamil and Telugu.

**Build.** Translate the candidate journey first (search, job-page frame, apply, applications, chat, interview and offer screens, notifications, settings and every safety warning): Hindi first, then the four other FAQ languages. Structured job facts (pay, location, shift, job type, walk-in hours, experience) render in the reader's language automatically; free-text descriptions stay as written, because machine translation needs a paid API or heavy CPU, with an optional employer-written Hindi summary. Emails and in-app messages are localised; WhatsApp needs a separately approved template per language, so only the top events get Hindi templates at first. Employer screens and SEO pages stay in English for now.

**Placement.** Free.

**Effort and VPS risk.** L: string extraction, translation and review by staff or a one-off contractor. Medium: per-language rendering adds frontend memory, which has run short before, so load translation bundles per route and subset the Indic fonts.

### G8. Joining and no-show tracking

**Problem.** No independent Indian figure exists for interview or joining no-shows. One HR firm says **at least 25% of new hires fail to show on joining day** ([Ascent HR](https://ascent-hr.com/resources/in-the-press/understanding-career-catfishing-a-growing-trend-across-junior-mid-career-hiring/)), and an op-ed collects 25–40% dropout figures without method ([The Hans India](https://assets.thehansindia.com/hans/young-hans/an-integrity-pact-can-effectively-address-indias-offer-dropout-problem-1007580)). Candidates add that recruiters skip their own commitments ([Business Today](https://www.businesstoday.in/latest/trends/story/no-e-mail-no-call-just-ghosted-jobseekers-post-on-hiring-managers-hits-home-internet-backs-him-up-496954-2025-10-06)).

**Today.** HIRED is the last status; attendance, acceptance, joining and dropouts go unrecorded.

**Build.** Record, through C4 and C5, every booked, confirmed, attended, rescheduled and missed interview for both sides; every offer accepted, declined or expired, with its reason; every joined, didn't-join or moved date. Employers see show-up, acceptance and joining rates per job (Standard) and trends with reasons (Premium, Hiring Desk, Enterprise, with webhooks). Interviewer no-shows count against the employer's responsiveness. **Joining Cover:** when a hire is marked "didn't join" within 30 days of the joining date, the job reopens free for its original period and runners-up who asked to be kept in mind are alerted. Individual no-show histories are never shared across employers.

**Placement.** Capture free; per-job rates in Standard; trends and Joining Cover in Premium and Hiring Desk.

**Effort and VPS risk.** M. Low.

## Your eleven findings from Reddit, one entry each

You read Reddit threads on 20 Nov 2026 and brought back eleven things candidates and employers say a job portal should do. The research above backs each of them. Where an entry already covered a finding it is extended; the rest get new entries, R1–R9. "Today" lines were read from the code on 20 Nov 2026.

**Table 4. Where each finding is answered**

| #   | Your finding                                                                                                                   | Answered in                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| 1   | Visibility and meaningful updates on both sides: jobs, applications, profiles                                                  | R1 (new); F1 weekly summary; G5 responsiveness                                                     |
| 2   | Ghost, stale and hard-to-find jobs                                                                                             | R2 (new); G5                                                                                       |
| 3   | A reliable workflow and accurate status                                                                                        | R3 and R4 (new); G4 closure; C4 interview step; C5 selection; G8 tracking                          |
| 4   | Job cards and pages saying clearly whether the job still takes applications, is filled or is closed                            | R3 (new)                                                                                           |
| 5   | Application progress candidates can see                                                                                        | R4 (new)                                                                                           |
| 6   | Scam resistance, trust cues, reporting, flags on payment requests                                                              | G6 (now with a trust card and payment flags everywhere); G1 message checks; D3; C5 offer check; R9 |
| 7   | Fairer access for freshers in recommendations, matching, ranking and alerts, using the onboarding choice and the whole profile | R5 (new); D2 fresher job fields                                                                    |
| 8   | A fit-based applicant queue for employers, with an explanation of the ranking                                                  | R6 (new)                                                                                           |
| 9   | Help employers target roles precisely; discourage indiscriminate applications                                                  | R7 (new); C1 caps; C2 knock-outs                                                                   |
| 10  | A reliable workflow for large applicant pools, losing track of no one                                                          | R8 (new); G4                                                                                       |
| 11  | Employer type on job and company cards and pages; a "Hiring for" field for staffing firms                                      | R9 (mostly built today)                                                                            |

### R1. Updates that matter, on both sides

**Problem.** Silence is the top theme in candidate resentment, and only 55% of candidates get even an automated thank-you ([Survale](https://survale.com/2025-candidate-experience-cande-benchmark-research-key-statistics/)). 61% of Indian freshers rarely or never hear back ([CXOToday](https://cxotoday.com/others/the-first-job-hurdle-why-70-of-young-jobseekers-say-the-hunt-has-gotten-harder/)). Yet irrelevant pushes drive uninstalls beyond about two a day ([MoEngage](https://info.moengage.com/hubfs/Retention%20Benchmark%20reports/e-commerce-app-india-report_final.pdf)). Users want fewer updates that mean more (your finding 1).

**Today.**

- Candidates are notified on every status change, including "Viewed", and get daily digests and job alerts.
- Employers get new-applicant notifications and digests.
- Premium adds instant alerts on both sides.
- Each event goes out on its own. There is no single "what changed" timeline, and some updates carry little meaning.

**Build.** One "Updates" timeline per person, fed only by events that change what the reader can do next.

- **Candidates** hear about:
  - shortlisting, an interview proposed or changed, a decision, an offer;
  - their job being filled or closed, and what that means for their application;
  - the job's requirements edited after they applied, with the new score;
  - an application closing in 3 days, or the employer extending its review;
  - an invite, a message, and profile views by employer type (F1).
- **Employers** hear about:
  - applicants waiting over 3 days (a count) and a strong new applicant;
  - a candidate who withdrew, accepted or declined, or an invite accepted;
  - an interview confirmed or missed;
  - a job about to expire with unreviewed applicants;
  - a reply.

Every update says what happened, what it means, and what comes next and by when.

Noise rules:

- "Viewed" folds into the next real update and the digest, and is never its own push.
- At most one push per thread an hour.
- Quiet hours apply, and per-channel intensity follows C2.

Employers see "profile updated N days ago" and which sections changed since they last looked.

**Placement.** Free on both sides. The instant alerts sold in Candidate Premium and the employer Premium plan keep their speed.

**Effort and VPS risk.** M. Low: the events already exist, the timeline is a read model, and batching cuts sends.

### R2. Fresh, honest listings: no ghost or stale jobs

**Problem.** 34% of job seekers check when a job was first posted, and 27% avoid repeatedly reposted roles ([Resume Builder](https://www.resumebuilder.com/ghost-jobs/)). Ontario now makes postings disclose whether the vacancy is real ([Hicks Morley](https://hicksmorley.com/2025/12/16/new-year-new-rules-ontario-job-posting-requirements-take-effect-january-1-2026/)). No Indian measure exists, but candidates name stale listings among their top complaints (your finding 2).

**Today.**

- Direct jobs expire with their plan: 7, 15 or 30 days.
- External jobs are re-read from careers sites. They close only when the site shows them gone, never because a source is silent (your rule). A paused external job shows "temporarily unavailable".
- Cards show how old a posting is.
- Missing:
  - a "last confirmed hiring" date;
  - tracking of reposted jobs;
  - a way for candidates to say a job is filled.

**Build.**

- **"Last confirmed" on every job.** For external jobs, it's the date the careers site last showed it. For direct jobs, it's the employer's last action on the job, or a one-tap "still hiring" answer.
- **Direct jobs ask the employer "still hiring?"** at days 7 and 14, with three answers: yes, filled, or paused. If there's no answer and no activity for 14 days, the job shows "Not reviewing applications" and drops in search. It is never hidden, and one tap restores it.
- **Reposts.** A job reposted with the same title, company and place within 60 days, with no hire or shortlist, shows "Reposted" and counts against responsiveness (G5). Repeated reposts go to staff review.
- **"Is this still open?" reports from candidates.** Answers like "told it's filled" or "no one replies" feed a review queue. They never close a job on their own.
- **Search.** An "Actively hiring" filter and a freshness boost in ranking. "Hard to find" jobs, the 20–25k on companies' own sites, carry the same status and appear in alerts.

**Placement.** Free.

**Effort and VPS risk.** M. Low: a nightly pass and no extra crawling.

### R3. Hiring status on every job card and page

**Problem.** Candidates can't tell whether applying still makes sense, and an Apply button on a dead job costs trust (your findings 3 and 4).

**Today.**

- A closed or expired job's own page tells candidates it is "no longer accepting applications", and so does the page of a removed public job.
- A paused external job says "temporarily unavailable".
- Cards show no status, and a filled job is simply "closed".
- The `JobPost` statuses are OPEN, CLOSED, EXPIRED, PAUSED, DRAFT and PENDING_REVIEW. Off-platform hires are already recorded.

**Build.** One status chip, the same everywhere: cards, the job page, saved jobs, applications, alerts and emails. The statuses:

- "Accepting applications", with "closes in N days" in the last 3 days;
- "Actively reviewing" (from G5);
- "Not reviewing applications" (R2);
- "Applications paused";
- "Position filled", once a hire is recorded on or off the platform;
- "Closed" and "Expired";
- for external jobs: "Open on the company site, last checked <date>".

How it behaves:

- The Apply button follows the status. On a closed job it is replaced by the reason and "similar open jobs".
- A status change reaches everyone who saved or applied (R1).
- Search leaves filled and closed jobs out by default, behind a "show closed" switch. Closed pages stay up for search engines, as now.
- A job's status flows down to its applications (G4), so the two never disagree.

**Placement.** Free.

**Effort and VPS risk.** S–M. Low.

### R4. Application progress candidates can see

**Problem.** Silence is candidates' top complaint ([Survale](https://survale.com/2025-candidate-experience-cande-benchmark-research-key-statistics/)). iimjobs sells "application status" inside its paid Pro plan ([iimjobs FAQ](https://iimjobs.com/faq)), which candidates read as charging for something that should be free (your findings 3 and 5).

**Today.** Each application's page shows its status, its history, the rejection reason when the employer gives one, and a withdraw button.

**Build.**

- **A stage tracker** on every application and in the applications list: Applied, Reviewed, Shortlisted, Interview, Decision, Offer, Joined, each with its date.
- **"What happens next, and by when"**, using G4's 21-day closure, C4's deadlines and the employer's usual response time (G5).
- **Honest wording.** "Reviewed on <date>" replaces a bare "Viewed". "Not yet reviewed (this employer usually replies within 3 days)" shows while waiting.
- **External applications** get the candidate's own tracker: "Applied on the company site", then "heard back?".
- **No counts or rank, ever.** Premium keeps its standing among applicants, as bands.

**Placement.** Free, never sold.

**Effort and VPS risk.** S–M. Low.

### R5. Fresher-fair matching, ranking and alerts

**Problem.** 72% of Indian freshers say entry-level roles demand experience, and 61% rarely or never hear back ([CXOToday](https://cxotoday.com/others/the-first-job-hurdle-why-70-of-young-jobseekers-say-the-hunt-has-gotten-harder/)). Freshers are also the group most exposed to scams. Matching must read a fresher's whole profile (your finding 7).

**Today.**

- Onboarding asks "Fresher / Experienced" and skips the experience steps for freshers.
- Matching treats a fresher as 0 years, with "Open to freshers" as a reason, and the Match Coach suggests marking yourself a fresher.
- A profile with neither a target role nor skills is capped at 40, so "fresher" alone doesn't make every fresher job a strong match.
- Matching reads skills, target role, highest degree and the job's degree requirement. It ignores evidence freshers usually have, all of which the profile already stores:
  - certifications;
  - the technologies in their projects;
  - field of study or specialisation;
  - internships.
- The job coach already tells employers "Open it to freshers too".

**Build.**

- **Count fresher evidence:**
  - project technologies and certification names count as skills, weighted below listed skills and shown as "from your projects";
  - field of study is matched against the job's field;
  - internships count as capped experience.
- **No phantom experience gaps.** A 0–1-year or "freshers welcome" job never shows an experience gap to a fresher.
- **Mislabelled entry-level jobs.** A job marked entry level that asks for 2+ years is flagged to the employer before publishing: "Entry-level jobs asking 2+ years reach few freshers". It is not sent to freshers as a strong match.
- **A monthly fairness check.** Compare the score spread of fresher and experienced profiles with similar skills. Adjust the scoring, never the 70% alert line, if freshers sit unfairly low.
- **Onboarding** has freshers add a target role and their top skills before finishing, the two inputs that lift the cap, with quick-add from their education.
- **Fresher filters and fields:** "Freshers welcome", "Paid internship", "Training provided", with pay and exact location shown (D2). Employers get a "Freshers welcome" switch on the job.

**Placement.** Free.

**Effort and VPS risk.** M. Low: features are worked out when profiles are indexed.

### R6. A fit-ranked applicant queue that explains its order

**Problem.** Only 26% of candidates trust AI to evaluate them fairly ([Gartner](https://www.gartner.com/en/newsroom/press-releases/2025-07-31-gartner-survey-shows-just-26-percent-of-job-applicants-trust-ai-will-fairly-evaluate-them)). Meanwhile 34% of recruiters spend up to half their week filtering junk applications ([Greenhouse](https://www.greenhouse.com/newsroom/an-ai-trust-crisis-70-of-hiring-managers-trust-ai-to-make-faster-and-better-hiring-decisions-only-8-of-job-seekers-call-it-fair)). A ranking helps only if both sides understand it (your finding 8).

**Today.**

- Applicant lists sort by best match (free), oldest or newest.
- Every applicant shows a match score, the top reasons and the main gap.
- Standard adds the full breakdown and hiring priorities. The CV search says "Ordered by the job's priorities".
- Among equally good fits, Premium candidates come first ("matched first"), and nothing on the list says so.

**Build.**

- **A review queue:** one applicant at a time in fit order, with the breakdown, screening answers and CV.
  - One-key actions: shortlist, decline with a reason, keep in mind, next.
  - Progress shown as "12 of 48 reviewed".
- **A "How this list is ordered" panel on every ranked list.** It explains:
  - the score's parts and their weights, in plain words;
  - the job's hiring priorities;
  - the tie-break, including that Premium candidates lead equally good fits (decision 13);
  - what is never used: gender, age, religion, caste, photo and disability. Audits found bias where declared gender fed matching ([IZA](https://ideas.repec.org/p/iza/izadps/dp17245.html)).
- **The same honesty for candidates:** "Employers see applicants ordered by fit to the job's requirements; among equal fits, Premium members may come first."

**Placement.** The queue and the explanation are on every plan. The breakdown and priorities stay Standard and up.

**Effort and VPS risk.** M. Low.

### R7. Precise targeting and fewer careless applications

**Problem.** Applicants per job in India have more than doubled since 2022, and over half of recruiters who find hiring harder blame AI-written applications ([Storyboard18](https://www.storyboard18.com/digital/ai-generated-job-applications-add-to-hiring-challenges-in-india-report-88724.htm)). Greenhouse customers averaged 222 applications per opening, about three times 2021 ([Fortune](https://fortune.com/2025/11/18/hiring-job-seekers-recruiters-talent-acquisition-ai-doom-loop-application-technology/)). Applicant-tracking vendors now ship per-candidate limits ([Ashby](https://docs.ashbyhq.com/application-limits)). (Your finding 9.)

**Today.**

- Screening questions, must-have skills and match scores shown to candidates on every job.
- The job coach (Standard) shows what rules people out and what to change.

**Build.**

- **For employers:**
  - Requirements split into must-have and nice-to-have, with knock-out screening answers (C2).
  - A pre-publish check for vague titles ("Executive": say the actual role), a level that doesn't match the experience asked for, and missing pay.
  - An optional "who this job is not for" line.
  - An optional minimum match. Applications below it go to a separate "Below your bar" tab with polite, delayed closure (G4). It never blocks anyone from applying (decision 15).
  - A per-job quality summary: the share of applicants who meet every must-have. When that share is low, the coach suggests sharpening the job.
- **For candidates:**
  - A one-screen check before applying under 40% or without a must-have: "This job asks for X and Y, which your profile doesn't show". They can apply anyway or update their profile first.
  - A daily application cap shared with auto-apply (C1), plus repeat-apply limits per company.

**Placement.**

- Free: the pre-apply check, caps, must-haves and the minimum-match tab.
- Standard and up: knock-outs and the coach.

**Effort and VPS risk.** M. Low.

### R8. A hiring pipeline that never loses anyone

**Problem.** Employers face hundreds of applicants per opening ([Fortune](https://fortune.com/2025/11/18/hiring-job-seekers-recruiters-talent-acquisition-ai-doom-loop-application-technology/)), and candidates' top complaint is silence ([Survale](https://survale.com/2025-candidate-experience-cande-benchmark-research-key-statistics/)). A recruiter needs to see at a glance who is waiting and what's next (your finding 10).

**Today.**

- Per-job applicant lists with statuses, filters, sorting, export and bulk actions.
- Saved candidates and talent pools, both with notes.
- Team roles and an activity log.
- Missing:
  - notes or tags on an application;
  - a board view;
  - a "needs action" view;
  - reminders.
- The database's `interviewNotes` field is unused.

**Build.**

- **Two views per job:** a board by stage (the statuses, with C2's custom labels) and a list. Applicants move by drag or in bulk, with undo.
- **Private team notes and tags on every application.** @mention a teammate to notify them. Each applicant has an activity history: who did what, and when.
- **A needs-action inbox across all jobs,** with G4's timers visible ("closes in 6 days"). It lists:
  - the applicants who have waited longest;
  - interviews without an outcome;
  - offers about to expire;
  - joining dates coming up.
- **Duplicates.** One person who applied to several of your jobs shows once, with every application.
- **Already proposed elsewhere:** saved views (C2), keyboard shortcuts in the queue (R6), and CSV export as today.
- **No limbo.** Every applicant always has a next step or a closure (G4). Notes are kept 12 months after the job closes, like threads (D5).

**Placement.**

- Every plan: the list, notes and the needs-action inbox. These produce the closures candidates need.
- Standard and up: the board, tags, mentions and team activity.
- Enterprise: analytics across teams.

**Effort and VPS risk.** M–L. Low.

### R9. Who is really hiring: employer type and "Hiring for"

**Problem.** Fee-charging "consultancies" and impersonation of big brands are the most reported Indian job-scam patterns ([CXOToday](https://cxotoday.com/research/indeed-report-job-scams-erode-trust-as-50-of-indian-job-seekers-struggle-to-spot-real-recruiters/); [Apna](https://apna.co/career-central/how-apna-detects-blocks-fake-recruiters/)). Candidates also blame consultancies for spam calls after they apply ([Business Today](https://www.businesstoday.in/latest/trends/story/linkedin-naukri-nothing-short-of-horror-frustrated-job-seeker-on-how-job-platforms-in-2025-are-sucking-soul-460167-2025-01-09)). Candidates should always see who is actually hiring (your finding 11).

**Today: mostly built.**

- **Employer type.** At onboarding, employers say whether they hire for themselves or for clients (`CompanyProfile.hiringType`: DIRECT or CONSULTANCY), and whether they are a company or an individual. Settings can change both.
- **The client field.** Consultancies see a "Client Company" field on the job post and edit forms (`JobPost.clientCompanyName`).
- **Where it shows:**
  - Job cards and job pages show "{Client} via {Agency}", with the client as plain text and only the agency linked.
  - The company page says "Staffing agency".
  - Confidential jobs hide both names.
  - Direct employers show nothing extra, as you wanted.

**What's missing, to build.**

- **The field:** rename it "Hiring for" and add help text. Make it required for consultancies, with a "Confidential client" option shown as "Hiring for a confidential client".
- **A type chip** ("Staffing agency" or "Individual recruiter") on every job card, job page, company card and company page. The company card in listings shows nothing today.
- **Treat the client name as the agency's claim.**
  - Show it as "Hiring for {Client}, posted by {Agency} (staffing agency)", never as the employer's own name, and never linked unless the client confirms.
  - A claimed company can confirm an agency, or block its name from being used ("Not authorised by {Client}").
  - Staff review agency jobs that name large brands.
- **A "Direct employers only" filter** in search and alerts.
- **On every agency job:** "Agencies may not charge candidates any fee" (G6).

**Placement.** Free.

**Effort and VPS risk.** S–M. Low. Most of the data already exists.

## Employer plan extensions: quantity, combos and custom Enterprise offers

Your three asks on 20 Nov 2026:

- choosing how many of a plan to buy, with a discount and more use for buying more;
- combo plans of a job plan and a CV plan, each part with its own quantity;
- far more control for the super-admin when building a CV Enterprise offer.

All prices below include tax and are suggestions; decisions 16–19 settle them.

### P1. Buy more, pay less: quantity with volume pricing

**Problem.** Rivals discount packs. foundit sells 1 post for ₹1,000 and 10 for ₹5,000, and Resdex Lite costs ₹4,000 for 100 CV views but ₹10,500 for 300 (both unconfirmed; [Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/), [Internshala](https://internshala.com/blog/employer-naukri-job-posting-price/)). Small firms filling several roles end up paying again and again under one-job plans with short validity ([WorkIndia](https://www.workindia.in/pricing/); [apna](https://employer-help-centre.apna.co/support/solutions/articles/1060000124688-what-features-do-i-get-in-the-premium-plan-)).

**Today.** Quantity exists, but it's hidden and gives nothing back.

- **Where you can choose it:** the checkout page has a 1–3 stepper for Standard, Premium, CV Lite and CV Pro, with the note "each unit adds the plan's full credits". A "Buy again — add credits" button tops up a plan you already hold. This is the multi-quantity feature from June 2026.
- **Price:** the unit price times the quantity, with no discount.
- **Validity:** it doesn't grow. Three Standard posts share one 15-day window, and job live days and seats never multiply.
- **Visibility:** the public pricing pages and plan cards never show the choice.

**Build.**

- **A quantity chooser (1, 2, 3) everywhere:** every plan card, the pricing pages, the plan page and checkout. It shows the total, the price per unit and the saving, e.g. "3 Standard posts: ₹1,272, ₹424 each, you save ₹225".
- **Volume pricing:** 10% off for 2 and 15% off for 3 (decision 16), applied before any coupon.
- **More use for buying more:** the window to use the credits grows with the quantity (decision 17). Each job still stays live for its plan's 15 or 30 days from the day it's posted.

| Plan                                | ×1     | ×2               | ×3                 | Use within (×1 / ×2 / ×3) |
| ----------------------------------- | ------ | ---------------- | ------------------ | ------------------------- |
| Standard (1 job post)               | ₹499   | ₹898 (₹449 each) | ₹1,272 (₹424 each) | 15 / 30 / 45 days         |
| Premium (3 job posts)               | ₹999   | ₹1,798           | ₹2,547             | 30 / 45 / 60 days         |
| CV Lite (200 unlocks, 500 results)  | ₹1,999 | ₹3,598           | ₹5,097             | 15 / 30 / 45 days         |
| CV Pro (500 unlocks, 1,500 results) | ₹3,999 | ₹7,198           | ₹10,197            | 30 / 45 / 60 days         |

- **Unchanged rules:**
  - credits multiply; seats and job live days don't;
  - the invoice keeps one line with the quantity, and the volume discount goes on that line as a line discount, the way rounding already does;
  - partial refunds claw back credits in proportion;
  - upgrades target one unit.
- **Hiring Desk (F2) still serves continuous hiring across many roles.** Packs are for occasional buyers.
- **Super-admins set the tiers per plan** in the plan editor, so changing them needs no code.

**Placement.** Standard, Premium, CV Lite and CV Pro. Free plans and the services (Assisted Hiring, Vendor Connect) stay at one unit.

**Effort and VPS risk.** S–M; the quantity machinery already exists. VPS risk: none.

**Code notes.**

- `computePricing` already multiplies before the coupon and GST; it gains the discount step.
- `MULTI_QUANTITY_PLAN_CODES` (one list in the backend, one in the frontend) stays the allow-list.
- The use-by window is set when the plan is granted, from the order's quantity.
- The tiers live on the plan, in an additive column.

### P2. Combo plans: a job plan and a CV plan in one checkout

**Problem.** Employers who post a job usually search CVs for it too, and rivals sell the two together (both unconfirmed; [Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/)):

- Naukri's ₹2,500-plus-GST 30-day pack carries 2 posts and 60 CV views.
- Shine's ₹4,999 bundle carries 3 posts and 100 views.

Hire Adda's job plans already include CV unlocks for the job's matches (10 on Standard, 20 on Premium), so a combo extends a path employers already use.

**Today.** One order holds one plan. A job plan and a CV plan are two checkouts, two invoices and no saving.

**Build.**

- **Four combos:** Standard + CV Lite, Standard + CV Pro, Premium + CV Lite and Premium + CV Pro. Each part has its own 1–3 chooser.
- **Price:** each part at its volume price, then 10% off the pair (decision 18). The total discount never goes above 25%.

| Combo (×1 each)    | Parts         | Combo price | You save |
| ------------------ | ------------- | ----------- | -------- |
| Standard + CV Lite | ₹499 + ₹1,999 | ₹2,248      | ₹250     |
| Standard + CV Pro  | ₹499 + ₹3,999 | ₹4,048      | ₹450     |
| Premium + CV Lite  | ₹999 + ₹1,999 | ₹2,698      | ₹300     |
| Premium + CV Pro   | ₹999 + ₹3,999 | ₹4,498      | ₹500     |

With quantities, Premium ×2 + CV Pro ×1 comes to ₹1,798 + ₹3,999 = ₹5,797, then ₹5,217 after the combo discount (13% off list).

- **One checkout:** one payment and one invoice, with a line per part.
- **Each part behaves exactly as if bought alone:**
  - it grants its own entitlement and keeps its own validity and rules;
  - a job part supersedes or stacks like a job plan, and a CV part like a CV plan;
  - refunds go part by part.
- **Where combos appear:** the employer pricing page, the auth pages' plan showcase, and checkout (e.g. "Add CV Lite to this job plan and save ₹250").

**Placement.** New combos for anyone buying a job plan or a CV plan.

**Effort and VPS risk.** M. VPS risk: none.

**Code notes.**

- An order holds one plan today. A combo needs a parent "bundle" that groups the part orders under one payment and one invoice, using additive tables and no new enum values on rows live code reads.
- Razorpay takes one amount, and its confirmation grants each part.

### P3. A full custom-offer builder for CV Enterprise

**Problem.** Enterprises buy by quote everywhere (Resdex, LinkedIn Recruiter; Appendix B). They want ATS integration, fraud control, data and branding. Their complaints are opaque pricing, price rises and renewal pressure from account managers who change at every billing ([Trustpilot](https://www.trustpilot.com/review/naukri.com)). A quote is only as good as what the seller can put in it.

**Today.**

- **The quote flow works end to end:**
  - a request form;
  - staff are notified, and the quote is assigned with a response deadline;
  - the offer is emailed and leads into the normal checkout when accepted;
  - it expires after 7 days by default, editable per offer.
- **The offer editor sets six things:** price, validity, CV unlocks, search results (a number or unlimited; built 22 Nov 2026), seats and when the offer expires.
- **The plan an offer creates is fixed:** it always carries CV Enterprise's fixed feature list plus those unlocks, search results and seats, and it is always a one-time payment.
- **Custom features and resources go nowhere.** The offer record can store them, but nothing applies them.
- **Missing:**
  - templates and versions;
  - discounts and payment schedules;
  - renewal terms and top-up rates;
  - approvals and attached terms.

**Build: the offer builder.**

1. **Start** from a template ("Enterprise 1k", "Enterprise 5k", "Agency", "Bulk hiring"), or clone a previous offer for a renewal.
2. **Usage:**
   - CV unlocks;
   - search results, as a number or unlimited (built 22 Nov 2026);
   - job posts, with their level and live days;
   - invites (G3) and accepted contacts (G2);
   - saved searches with alerts;
   - bulk CV downloads a month;
   - API and webhook limits;
   - Assisted Hiring requests.
3. **Features:** every employer feature as a switch, grouped into CV search, job matching, team, integrations and support, with limits on the countable ones. The default is everything CV Enterprise has today.
4. **Team:** seats, optional unlock quotas per seat, default roles, and several branches or brands under one contract.
5. **Price:**
   - a list price worked out from the usage chosen (a rate card);
   - a discount in rupees or percent, with a reason;
   - the final price, tax-inclusive;
   - below a per-unit floor price, a second approval is needed (decision 19).
6. **Payment terms:**
   - one payment;
   - monthly, quarterly or annual auto-renewal through the existing subscription engine;
   - or an annual price paid in instalments.

   The invoice carries a PO number and GSTIN, and validity starts on payment or on a set date.

7. **Renewal terms:**
   - unused unlocks carry over, up to a set share;
   - a renewal price lock or a set uplift;
   - auto-renew on or off;
   - the existing plan reminders.
8. **Top-up rate card:** agreed prices for extra unlocks, seats or job posts. The employer can buy these mid-term without a new quote.
9. **Service:** a named account manager (a staff user), a support response target, an onboarding session and priority verification.
10. **Terms:** custom terms and attachments, such as the contract and a DPDP data-processing addendum. They are accepted with the offer, with a timestamp and document hash, as offers are in C5.
11. **Versions and approval:**
    - an offer can be revised as v2 or v3, keeping the history and showing what changed;
    - the employer always sees the latest version;
    - a discount above the threshold, or a price below the floor, needs a second super-admin's approval;
    - every step is audited.
12. **The employer's side:**
    - an offer page with the full breakdown, "request changes" comments, and accept-and-pay;
    - after purchase, a usage page showing unlocks, searches and downloads by seat, for the employer's admin and for staff;
    - mid-term changes, such as adding seats or unlocks pro-rated with the existing engine, or extending validity.

The same builder can make custom job-post packs for bulk hirers, not only CV plans.

**Placement.** A super-admin tool for CV Enterprise and other custom deals.

**Effort and VPS risk.** M–L. VPS risk: none.

**Code notes.**

- Build the hidden plan from the offer's own features and resources. `CustomPlanOffer.features` and `resources` exist, but `quote.service.ts` builds the plan from CV Enterprise's fixed list instead.
- Versions, approvals and payment and renewal terms go in additive columns.
- Recurring offers reuse the subscription engine.
- New admin permission keys must be registered before routes use them; an unregistered key crash-looped the 16 Nov deploy.

## Further moves: premium proof, pricing, access and compliance

### F1. Premium that proves what it did

**Problem.** Candidates measure paid tiers by calls, not features: Naukri's Trustpilot score is 1.6 from 200 reviews, and by the researchers' count about half the visible reviews concern paid plans that brought no recruiter contact ([Trustpilot](https://www.trustpilot.com/review/www.naukri.com)). Texas is investigating whether LinkedIn Premium buyers were misled by ghost jobs ([ERE](https://www.ere.net/articles/texas-takes-aim-at-linkedin-over-ghost-jobs)).

**Today.** Free users see a profile-view count; Premium has Profile Boost, top of recruiter search, "matched first" and applicant standing.

**Build.** Free: a weekly "your search this week" summary, and viewers grouped by industry and company size. Premium: viewers by company name (a view from a confidential job shows as "a company hiring for a confidential role") and a ledger of what each perk did: searches the candidate appeared in, views during the boost against before it, invites, shortlists and chats. A **quiet-month rule**: a Premium buyer with a complete profile who applied to at least five 70%+ matches and got no employer action in 30 days receives 30 more days automatically.

**Placement.** Summary free; names, ledger and the rule in Premium.

**Effort and VPS risk.** S–M. Low.

### F2. New plans and add-ons

**Problem.** Searches outlast a month: in one tracker's data the median first interview came after about three weeks and the slowest tenth waited over four months ([Huntr](https://huntr.co/research/job-search-trends-q3-2025)). Auto-renewal draws complaints ([Trustpilot](https://ca.trustpilot.com/review/www.naukri.com?page=2)). Small employers filling several roles pay repeatedly under one-active-job plans and 15-day validity ([WorkIndia](https://www.workindia.in/pricing/); [apna](https://employer-help-centre.apna.co/support/solutions/articles/1060000124688-what-features-do-i-get-in-the-premium-plan-)).

**Build.** **Candidate Premium 90:** ₹499 for 90 days, one-time, no renewal, same features as the 30-day pass. **Hiring Desk:** ₹2,999 for 30 days, with up to 10 live jobs carrying Premium job features, 3 team seats, 100 accepted contacts, 300 invites, unlimited walk-in drives, video interviews and Joining Cover. **Add-ons:** Walk-in Drive at ₹499 a drive for Free and Standard jobs; Contact pack at ₹499 for 50 accepted contacts.

**Placement and why.** Premium 90 works out at ₹166 a month against Naukri Pro's ₹1,999 for three months ([App Store](https://apps.apple.com/in/app/naukri-job-search-app/id482877505)) and iimjobs Pro's ₹2,000 for six ([iimjobs](https://iimjobs.com/faq)). Hiring Desk prices ten jobs near Naukri's ₹2,500-plus-GST 30-day pack, which carries two ([Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/)). Existing prices hold until F1's ledger shows what Premium delivers.

**Effort and VPS risk.** S–M; billing, pro-rating and multi-quantity purchases already exist. None.

### F3. Public salary pages by role and city

**Problem.** 62% of Indian job seekers prefer listings with pay, yet only about half of postings showed it by mid-2025 ([The People's Board](https://www.thepeoplesboard.com/news/over-50-of-job-postings-in-india-now-share-salary-information-indeed-report/)).

**Today.** Salary insights sit only inside candidate analytics.

**Build.** Public pages per role and city built only from disclosed pay, with ranges by experience band and links to live jobs; no page below 10 data points; hidden pay never feeds any figure. Premium's prep (C3) reuses the bands.

**Placement.** Free, for retention and search traffic.

**Effort and VPS risk.** M. Low–Medium: cache the pages; the threshold keeps thin pages out of the sitemap.

### D1. Accessibility

**Problem.** **95.9% of the top million home pages fail automated WCAG checks**, led by low contrast and unlabelled fields ([WebAIM](https://webaim.org/projects/million/)). In the only end-to-end study, expert blind users completed **55.6% of job applications**; keyboard traps caused 53% of blockers and custom date pickers and dropdowns about a third ([PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC10961918/)). A July 2026 draft would bind every establishment serving India to IS 17802, with a published conformance report within 18 months for smaller firms ([IndiaLaw](https://www.indialaw.in/blog/regulatory/rpwd-amendment-rules-2026/)), and the Supreme Court has held digital access part of the right to life ([LiveLaw](https://www.livelaw.in/amp/supreme-court/e-governance-platforms-digital-payment-systems-govt-websites-must-be-accessible-to-persons-with-disabilities-supreme-court-290853)).

**Today.** An accessibility statement, skip link, aria-live in places, reduced motion, layouts down to 280px, offline PWA.

**Build.** A WCAG 2.2 AA pass on the candidate journey: sign-up, profile, search, apply, chat, booking and offer. Hire Adda uses its own DatePicker and TimePicker everywhere, and that stays. The DatePicker already handles arrow keys. Both need typed entry and a full keyboard and screen-reader pass. Every field labelled; errors announced; status chips with text, not colour alone; OTP paste and autofill, no puzzle CAPTCHA; fields prefilled from the parsed CV; a button for every drag-and-drop; chat bubbles and sticky bars never covering focus. Any selfie or liveness step in ID verification needs a document-only or assisted path. Publish a self-assessed conformance report now.

**Placement.** Free. **Effort and VPS risk.** M. None.

### D2. Inclusion

**Problem.** Women returning from a career break get **49% fewer callbacks** ([Ashoka University](https://www.ashoka.edu.in/research/restart-women-career-breaks-and-employer-response/)); 83% of women surveyed skipped applications that looked incompatible with caregiving ([Business Today](https://www.businesstoday.in/india/story/most-indian-women-do-not-apply-for-a-job-due-to-caregiving-responsibilities-survey-531497-2026-05-14)). A PwD-only portal filled just 2.8% of its 55,201 openings ([Youth4Jobs/Kotak](https://www.kotak.bank.in/content/dam/Kotak/about-us/csr-policy/impact-assessment-reports/FY-2024-25/Youth4jobs-India-Foundation.pdf)). About 61% of Indian respondents see age bias in job ads ([Randstad](https://info.randstad.in/hubfs/Thought%20leadership%20reports/Ageism%20Report%202024%20%281%29.pdf)).

**Today.** Career-break type and reason, disability type and percentage, a PwD-friendly job flag, shift types, walk-in details, near-me search.

**Build.** Accommodation fields on job posts (step-free access, assistive technology provided, flexible hours, interview adjustments), which no platform reviewed shows; candidate-controlled disability disclosure (hidden, shown only to employers who opted into inclusive hiring, or shown after shortlisting); returner-friendly, flexible-hours, part-time and remote fields and filters, with career breaks displayed neutrally; for fresher jobs, pay, exact location, duration and "no experience needed" up front; no required birth date or graduation year, with age caps flagged in private posts; an optional ex-servicemen flag.

**Placement.** Free. **Effort and VPS risk.** M. None.

### D3. Trust and safety beyond warnings

**Problem.** Background checks find discrepancies in 4–6% of white-collar hires ([AuthBridge](https://authbridge.com/newsroom/hiring-discrepancies-pose-systemic-risks/)). In a Bengaluru trial, paid visibility combined with verified applicant backgrounds raised small firms' contacts by **147%, against 68% for visibility alone** ([IGC](https://theigc.org/blogs/how-online-job-portals-can-help-smaller-firms-hire-top-talent)).

**Today.** Company verification and claim, integrity checks, moderation and free candidate ID verification; the visible "verified" badge needs Premium.

**Build.** Verification of individual recruiters (work-email domain plus ID); a free "verified employers only" filter; tighter limits on posts, invites and messages in an employer's first week; an "ID verified" signal and filter for employers covering every verified candidate; the verified mark in interview headers and an in-person final-round option against proxies; a 24-hour target for acting on fee-demand reports.

**Placement.** Free; making the ID signal free changes a Premium perk (decision 11). **Effort and VPS risk.** M. Low.

### D4. Retention

**Problem.** Silence is the top theme in candidate resentment ([Survale](https://survale.com/2025-candidate-experience-cande-benchmark-research-key-statistics/)); in India most uninstalls happen in the first days and irrelevant pushes are a leading cause ([MoEngage](https://www.moengage.com/industry-reports/e-commerce-app-retention-trends-india/)). Re-engaging past finalists is cheaper than re-advertising if their first experience was good ([SHRM](https://www.shrm.org/topics-tools/news/technology/talent-rediscovery-tools-help-address-labor-shortages)).

**Build.** "Fewer, better" alerts as the default in a user's first week; the weekly summary (F1); an "open to offers" mode, built on the existing open-to-work status, visibility setting and blocked-companies list, that keeps employed candidates visible only to verified employers outside their blocked companies; closure on every application (G4); response nudges and rediscovery for employers (C2). Reminders stay on app, push, email and WhatsApp: adding SMS or robocalls would bring TRAI's sender rules and 1600-series numbering into play ([FoneArena](https://www.fonearena.com/blog/446114/trai-tcccpr-2025-tougher-rules-spam-calls-sms.html)).

**Placement.** Free. **Effort and VPS risk.** S–M. Low.

### D5. Data protection (DPDP)

**Problem.** The DPDP Rules' core duties apply from **13 May 2027**: standalone itemised notices, withdrawal as easy as consent, a detailed breach report to the Board within 72 hours, grievances closed within 90 days, logs kept at least a year and verifiable parental consent under 18 ([Khaitan & Co](https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf)). MeitY floated shortening the window to 12 months ([Storyboard18](https://www.storyboard18.com/digital/meity-seeks-industry-views-on-fast-tracking-dpdp-act-rollout-proposes-12-month-compliance-timeline-88332.htm)); penalties reach ₹250 crore ([India Briefing](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html)).

**Today.** Data export, account deletion, consent records and cookie consent.

**Build.** A separate consent switch for each purpose (searchable by employers, sharing with a named employer under G2, auto-apply, talent pool, WhatsApp alerts, marketing), each withdrawable in one tap; itemised notices in every interface language; a retention schedule (closed threads, call metadata and closed applications 12 months; inactive profiles expire after notice); a breach runbook for the 72-hour report; a grievance page with a 90-day limit; adults only until a parental-consent flow exists; guardian checks for PwD users; no call recording. Two items now:

1. **Check the DPDP compliance date.** Find out whether the 12-month compression was notified. If it was, the duties have applied since 13 Nov 2026.
2. **Fix résumé storage.** The code still stores uploaded résumés as public file URLs: `uploadResume` in `backend/src/services/candidate.service.ts` writes under the `resumes/` prefix of the bucket served at `R2_PUBLIC_URL`. That makes résumés the most serious exposure on record. There are two fixes:
   - stream them through the API, as verification and claim documents have been since 25 Oct 2026;
   - or add a Cloudflare rule that blocks the private prefixes on the public host.

**Placement.** Compliance, free. **Effort and VPS risk.** M. Low.

## Build in four phases, after nineteen decisions

| Phase                        | Window                         | Ship                                                                                                                                                                                                                                                                                                                                           | Depends on                               |
| ---------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 0. Free trust fixes          | Weeks 0–4 (to mid-Dec 2026)    | G6 warnings on jobs, apply flow and contact reveals; G4 auto-close and nudges; G5 metrics computed silently; C2 "not interested", hide applied, alert intensity; D1 apply-flow fixes; D5: stream résumé files instead of public URLs, and check the compression status; about a dozen new WhatsApp templates sent to Meta in English and Hindi | Nothing; all S–M                         |
| 1. Contact and interviews    | Months 1–3 (Dec 2026–Feb 2027) | G1 chat; G2 consent gate; G3 invites; C4 interview core; G6 recruiter lookup and chat checks; G7 Hindi candidate journey; G5 badges live once 60–90 days of data exist; D5 consent switches                                                                                                                                                    | Decisions 1–3, 9, 10; Meta approvals     |
| 2. Calls, selection, premium | Months 3–5 (Feb–Apr 2027)      | C6 voice, then video under relay caps; C4 depth (rounds, scorecards, walk-in drives); C5 and G8 with Joining Cover; C1 auto-apply; C3 prep; C2 employer tools; F1 ledger; F2 plans and add-ons; D3; D5 notices, retention, breach runbook and grievance page before 13 May 2027                                                                | Decisions 4–8, 11, 12; a relay load test |
| 3. Reach and depth           | Months 5–9 (May–Aug 2027)      | G7 four more languages; F3 salary pages; D1 full audit and conformance report; D2 fields and filters; talent rediscovery; joining analytics for Enterprise; D4 open-to-offers mode                                                                                                                                                             | Data from phases 1–2                     |

Your eleven findings fit into the same phases:

| Phase | Entries                                                                                                      |
| ----- | ------------------------------------------------------------------------------------------------------------ |
| 0     | R3 status chips, R4 progress tracker, R9 "Hiring for" (all small, and free trust fixes), and G6's trust card |
| 1     | R1 updates, R2 fresh listings, R5 fresher-fair matching, R7 targeting                                        |
| 2     | R6 review queue and R8 pipeline, built beside C4 and C5                                                      |

The employer plan extensions fit in as follows:

| Phase | Entries                                                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------ |
| 0     | P1: a quantity chooser on every card and page, volume pricing and longer windows (the quantity machinery already exists) |
| 1     | P2 combos                                                                                                                |
| 1–2   | P3, the custom-offer builder: templates, usage, features and approvals first, then payment and renewal terms             |

Phase 0 is free, small and safe, and it starts the two slow clocks: responsiveness bands need 60–90 days of history, and Meta must approve each new event's template (invite, contact request, unread message, interview proposed, reminder, change, decision, offer, offer expiry, joining check-in, walk-in slot, auto-apply summary), once per language. Chat and consent come before calls because calls ride on threads and consent decides who may call. Calls follow a relay load test because they are the only item that can strain the server. DPDP work is spread across phases 1–2 so it lands before 13 May 2027.

| #   | Decision                                                                                                                               | Recommendation                                                                                                                                                                                                                                                                                                                                                                                           | Why it matters                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | Build order for the interview step, selection step and calling (asked for on 20 Nov 2026)                                              | In phases, starting with the free core                                                                                                                                                                                                                                                                                                                                                                   | Without C4 there is nothing to remind about, prepare for or measure                             |
| 2   | When unlock credits are spent                                                                                                          | On acceptance; rename "unlocks" to "accepted contacts"                                                                                                                                                                                                                                                                                                                                                   | Turns access pricing into outcome pricing; changes plan copy                                    |
| 3   | Existing off-platform promises (Premium's "call or WhatsApp HR" and "recruiter contact once shortlisted"; Standard's "contact access") | Move in-app for new purchases; honour current buyers until expiry                                                                                                                                                                                                                                                                                                                                        | Off-platform hand-offs are where scams start                                                    |
| 4   | Auto-apply defaults and caps                                                                                                           | On by default per job, with label, filter and off switch; 30 applications a day overall, 10 automatic, 5 in week one                                                                                                                                                                                                                                                                                     | Employers fear volume; candidates want effort saved                                             |
| 5   | Candidate prices and the quiet-month rule                                                                                              | Hold ₹199; add ₹499 for 90 days; adopt the rule                                                                                                                                                                                                                                                                                                                                                          | Cheap passes and visible proof answer "I paid and nothing happened"                             |
| 6   | Employer prices                                                                                                                        | Launch Hiring Desk ₹2,999, Walk-in Drive ₹499 and Contact pack ₹499; hold the rest                                                                                                                                                                                                                                                                                                                       | Captures multi-role small firms without repricing                                               |
| 7   | Video placement, relay ceiling and host                                                                                                | Standard and up; 10 video and 50 audio concurrent relayed sessions; SD; one-to-one; no recording; self-hosted coturn. Cloudflare Realtime's 1,000 GB free monthly allowance would take relay traffic off the VPS ([Fora Soft](https://www.forasoft.com/learn/video-streaming/articles-streaming/turn-bandwidth-calculator)), but it is a paid service beyond that, an exception only the owner can grant | The only item with real infrastructure risk                                                     |
| 8   | Responsiveness display                                                                                                                 | Positive bands only; closure (G4) covers the rest                                                                                                                                                                                                                                                                                                                                                        | Negative labels could deter employers from posting                                              |
| 9   | Closure timers                                                                                                                         | 21 days after applying; 30 days after the last interview; one 14-day extension                                                                                                                                                                                                                                                                                                                           | Shorter timers close the loop; longer ones tolerate slow hiring                                 |
| 10  | Languages and translators                                                                                                              | Hindi first; staff or a one-off contractor; Hindi WhatsApp templates for top events only                                                                                                                                                                                                                                                                                                                 | Each language multiplies template approvals                                                     |
| 11  | Free "ID verified" signal and viewer names                                                                                             | Show ID verification to employers for every verified candidate; name viewing companies to Premium candidates, except for confidential jobs                                                                                                                                                                                                                                                               | Trust signals should not be paywalled; names make Premium verifiable                            |
| 12  | DPDP basics and AI scope                                                                                                               | Verify the compression now; fix résumé storage now; adults only for now; 12-month retention for closed threads. No live mock interviewer. Optional AI feedback on practice answers through the existing Gemini integration, under a monthly quota                                                                                                                                                        | Legal exposure, a per-call AI cost, and suspension risk                                         |
| 13  | Say in the ranking explanation that Premium candidates lead equally good fits                                                          | Yes, to employers and candidates alike                                                                                                                                                                                                                                                                                                                                                                   | A hidden paid ordering would undercut the very explanation users asked for                      |
| 14  | Direct jobs with no employer activity for 14 days                                                                                      | Show "Not reviewing applications" and lower them in search; never hide them                                                                                                                                                                                                                                                                                                                              | Stale listings are a top complaint, but hiding a job hurts an employer who is away              |
| 15  | Low-match applications                                                                                                                 | A pre-apply check for candidates and a "Below your bar" tab for employers; never a block                                                                                                                                                                                                                                                                                                                 | Cuts careless applying without shutting anyone out                                              |
| 16  | Volume discount tiers                                                                                                                  | 10% off for 2 units and 15% off for 3, shown as the price per unit and the saving                                                                                                                                                                                                                                                                                                                        | Rivals already discount packs (foundit, Shine, Resdex); Hire Adda gives nothing for buying more |
| 17  | What "more use" means when buying several                                                                                              | A longer window to use the credits (15, 30, 45 days; or 30, 45, 60), never bonus credits                                                                                                                                                                                                                                                                                                                 | Fixes "all three posts within 15 days"; bonus credits would complicate refunds and clawbacks    |
| 18  | Combo discount, and how it combines with coupons                                                                                       | 10% off a combo, stacking with volume discounts up to 25% in all; coupons don't stack (checkout applies whichever saves more)                                                                                                                                                                                                                                                                            | One rule employers can follow, and it protects margin                                           |
| 19  | How far a super-admin can discount alone                                                                                               | Up to 20% off the rate card without approval; beyond that, or below a set floor, a second super-admin approves                                                                                                                                                                                                                                                                                           | Custom deals need room, but not unchecked                                                       |

## Conclusion

The research reframes what "premium" can mean for Hire Adda. Rivals charge for access (posts, views, unlocks, boosts), and their worst reviews come from buyers who paid for access and got silence. Hire Adda can charge for the same things while removing the silence: credits spent only when a candidate says yes, a Premium that reports what it did, a job plan that reopens free when a hire fails to join. That places Hire Adda in the empty middle the notes identify, between a ₹400–1,650 job post and an 8.33%-of-CTC consultancy fee, without the dispute machinery that sank Indeed's per-application billing.

The free features also double as the measurement system the Indian market lacks. Closure, responsiveness, interview attendance and joining confirmation will produce the no-show, dropout and response figures that no independent Indian source has published; once collected, they become the employer analytics sold from Standard up and the evidence for future price changes. The single VPS constrains only calling, and there the binding resource is bandwidth, which relay caps, standard-definition video and a one-to-one rule keep bounded.

## Appendix A. The evidence behind the entries

### A1. Scams and the trust tax

An Indeed survey of 1,161 Indian employees and job seekers found 93% had met suspicious or fraudulent opportunities, 51% were not confident they could tell a genuine recruiter from a scammer, over 75% at least sometimes ignored opportunities for fear of fraud, 31% trusted recruiters less, 14% had missed genuine roles through caution and only 3% had lost money; about half named a verifiable recruiter identity as the strongest trust signal and 47% trusted contact from an official company email ([CXOToday](https://cxotoday.com/research/indeed-report-job-scams-erode-trust-as-50-of-indian-job-seekers-struggle-to-spot-real-recruiters/); [Free Press Journal](https://www.freepressjournal.in/mumbai/93-of-indian-job-seekers-encounter-recruitment-scams-finds-indeed-survey)). Gen Z and people with 0–2 years' experience meet fraud significantly more often; a reported 46% Gen Z money-loss figure conflicts with the 3% overall and should be treated with caution ([Business Today](https://www.businesstoday.in/jobs/story/more-than-9-in-10-job-seekers-encounter-fake-job-offers-542006-2026-07-09)). LinkedIn's March 2026 survey of 8,512 people in five countries found 82% of Indian professionals check whether a role is fraudulent before applying and 49% of Indian Gen Z nearly fell for a scam; its platform data shows 90% of reported scam attempts try to move to personal messaging, over half in the first message ([People Matters](https://www.peoplematters.in/news/performance-management/82percent-indian-professionals-now-check-if-jobs-are-scams-before-applying-linkedin-49585); [LinkedIn News](https://news.linkedin.com/2026/LinkedIn-Job-Search-Safety-Pulse)). LocalCircles found at least 42% of Indian WhatsApp users had received fake job offers ([Angel One](https://www.angelone.in/news/economy/what-is-the-localcircles-survey-is-saying-about-whatsapp-scams-in-india)). Government figures put 2024 cyber-fraud losses at ₹22,845 crore, up 206% ([India TV](https://www.indiatvnews.com/technology/news/indians-lost-over-rs-22-845-crore-to-cyber-fraud-in-2024-incidents-skyrocket-by-206-government-2025-07-22-1000037)); I4C has warned of fake "interviews" that harvest face scans and Aadhaar details ([Asianet Newsable](https://newsable.asianetnews.com/india/mha-warns-job-seekers-of-fake-online-interviews-ai-biometric-scams-articleshow-gy3y9qr)), and fake overseas jobs have ended in scam compounds ([Tribune](https://www.tribuneindia.com/news/india/283-indians-rescued-from-myanmar-job-scam-repatriated-to-india)). Platforms answer with layered verification and in-chat alerts: Apna checks recruiters against GST, PAN and CIN records plus Aadhaar, flags fee demands in real time and offers a recruiter phone check, and claims 45% less scam exposure and 60% fewer safety complaints ([Business Today](https://www.businesstoday.in/technology/news/story/apnaco-launches-ai-powered-tool-apna-safety-to-curb-job-scams-in-india-during-festive-hiring-495735-2025-09-25)); LinkedIn added verified badges, a verified-jobs filter and ID checks for higher-risk posters ([The People's Board](https://www.thepeoplesboard.com/news/linkedin-introduces-new-verification-tools-as-job-scams-surge-in-india/)).

### A2. Silence, ghosting and closure

Indeed's fresher report (2,633 respondents) found 61% rarely or never hear back, 49% find shortlisting the hardest step, 64% have lost confidence and 72% say entry-level roles demand experience ([CXOToday](https://cxotoday.com/others/the-first-job-hurdle-why-70-of-young-jobseekers-say-the-hunt-has-gotten-harder/)). In LinkedIn's January 2025 research, 49% of Indian professionals were applying to more jobs than ever but hearing back less ([India Retailing](https://indiaretailing.com/2025/01/20/india-looking-for-new-job-in-2025)); by late 2025 applicants per open role in India had more than doubled since early 2022 ([Education21](https://education21.in/linkedin-research-76-say-job-search-has-become-tougher-citing-competition-uncertainty-about-role-fit-and-skills-gaps/)). A 2024 Business Standard poll's 73% "ghosting" figure is reported inconsistently as employer ghosting or ghost jobs ([Media India](https://mediaindia.eu/?p=133538)). Globally, ghosting by employers rose from 38% in 2024 to 53% in 2026 in Criteria's series ([Fortune](https://fortune.com/2026/03/20/job-seekers-arent-imagining-things-candidates-ghosted-by-employers-hit-three-year-high/)). The CandE 2025 benchmark (66,000+ surveys) found silence the top negative theme, only 55% received even an automated thank-you, any feedback raised willingness to refer by 50–75%, an offer within a week of the final interview raised it by 108%, preboarding raised relationship willingness by 133% though only 20% of companies offered it, and top performers decide within 3–5 days ([Survale](https://survale.com/2025-candidate-experience-cande-benchmark-research-key-statistics/)). 70% of US candidates expect the whole process to take three weeks or less ([HR Dive](https://www.hrdive.com/news/job-seekers-less-likely-to-consume-brand-after-negative-hiring-experience/728297/)). Responsiveness labels exist at Indeed (since 2018), LinkedIn (testing) and Greenhouse (verified-process badges), with no published effect ([Fortune](https://fortune.com/2025/02/02/linkedin-indeed-greenhouse-job-seekers-likely-response-interviews/)). Lawmakers are converging on "disclose and expire": Ontario requires a decision update within 45 days of the last interview and anti-fraud tools on job platforms ([Hicks Morley](https://hicksmorley.com/2025/12/16/new-year-new-rules-ontario-job-posting-requirements-take-effect-january-1-2026/)). Candidates protect themselves already: 34% check posting dates and 27% avoid repeatedly reposted roles ([Resume Builder](https://www.resumebuilder.com/ghost-jobs/)).

### A3. What candidates pay for, and why they feel cheated

Naukri Pro costs ₹999, ₹1,999 or ₹2,999 for one, three or six months and bundles an AI resume maker, AI mock interviews and "hidden job invitations" ([Tribune](https://www.tribuneindia.com/news/business/naukri-launches-ai-powered-resume-maker-to-help-job-seekers-build-professional-recruiter-ready-cvs-effortlessly)); iimjobs Pro costs ₹2,000 for six months and sells a comparison with other applicants plus application status ([iimjobs FAQ](https://iimjobs.com/faq)). Sellers sell exposure and disclaim outcomes: a FastForward receipt disclaims interview calls ([Scribd](https://www.scribd.com/document/639315013/FastForward)) and iimjobs says it will not chase recruiters. Complaints cluster on paying with no calls, auto-renewal on by default, upsell calls and refused refunds ([Trustpilot](https://ca.trustpilot.com/review/www.naukri.com?page=2); [Voxya](https://voxya.com/consumer-complaints/paid-service-delivered-no-results-refund-not-given/270029)), and on Internshala placement-guarantee courses with narrow refund terms ([Trustpilot](https://jp.trustpilot.com/review/www.internshala.com)). Price anchors are anecdotal: ₹1,900 a month called "pricey" ([Fishbowl](https://www.fishbowlapp.com/post/at-1900-per-month-linkedin-premium-seems-quite-pricey-for-the-indian-market-would-love-to-know-experiences-of-people-who)), ₹1,250–1,300 called worth it ([Grapevine](https://www.grapevine.in/post/is-it-worth-buying-linkedin-premium-2a43f6c6-3367-420a-875b-2258e6f0f37e)). One thread asks whether a premium badge makes a bad impression on HR ([Fishbowl](https://www.fishbowlapp.com/post/is-naukri-premium-worth-it-or-it-creates-bad-impression-on-hr)). Globally, LinkedIn Premium passed $2 billion a year ([TechCrunch](https://techcrunch.com/2025/01/29/linkedin-passes-2b-in-premium-revenues-in-12-months-with-overall-revenues-up-9-on-the-year)), while the Texas Attorney General is investigating whether Premium Career buyers were misled by ghost jobs ([ERE](https://www.ere.net/articles/texas-takes-aim-at-linkedin-over-ghost-jobs)).

### A4. Auto-apply

The market has full agents (JobCopilot, LazyApply, AIApply, LoopCV, Jobright), autofill helpers where the person still presses submit (Simplify, Indeed Career Scout) and, in India, Naukri's native Neo, which applies only to live Naukri jobs inside Pro ([Naukri](https://www.naukri.com/naukri360/neo-auto-apply-job-agent)). Naukri caps every account at 50 applications a day with bulk apply of 5 ([Naukri FAQ](https://www.naukri.com/faq/job-seeker-search-how-many-jobs-can-i-apply-to-in-a-day-/-month)); LinkedIn bans automation tools ([LinkedIn Help](https://www.linkedin.com/help/linkedin/answer/a1341387)). Jobright says it applies only when the candidate qualifies and steps back where sites block bots ([The Register](https://www.theregister.com/2025/06/24/ai_may_take_jobs_but/)). Outcomes are poor where documented: the LazyApply user's 5,000 applications produced about 20 interviews ([The Independent SG](https://theindependent.sg/man-applies-5000-jobs-using-ai-job-gpt-gets-solid-offer-after-20-interviews)), reviewers report wrong CVs and invented answers ([Wobo](https://www.wobo.ai/blog/lazyapply-review)), and Sonara's 2024 shutdown wiped users' histories mid-search ([LoopCV](https://blog.loopcv.pro/what-happened-to-sonara/)). Recruiters push back: Greenhouse customers averaged 222 applications per opening in early 2024, about three times 2021 ([Fortune](https://fortune.com/2025/11/18/hiring-job-seekers-recruiters-talent-acquisition-ai-doom-loop-application-technology/)), and ATS vendors now ship per-candidate application limits ([Ashby](https://docs.ashbyhq.com/application-limits)). In India, more than half of recruiters who find hiring harder blame AI-generated applications ([Storyboard18](https://www.storyboard18.com/digital/ai-generated-job-applications-add-to-hiring-challenges-in-india-report-88724.htm)). No product found labels auto-applied applications for the employer or lets an employer opt a job out, which is the open design space C1 uses.

### A5. Interview preparation

Apna's Interview Readiness Index (10,000+ respondents) found 32% feel ready, with readiness at 45% in tier-1 cities and 26% in tier 3 ([Business Today](https://www.businesstoday.in/education/exams/story/only-3-in-10-indians-feel-ready-confident-for-job-interviews-freshers-hit-hardest-report-477396-2025-05-22)); in a LinkedIn India survey 84% of professionals felt unprepared to find a job in 2026 ([Careers360](https://news.careers360.com/ai-reshapes-hiring-84-indian-professionals-feel-unprepared-in-2026-top-hiring-job-roles-linkedin-survey/amp)). Apna's AI Job Prep runs voice mock interviews in English, Hindi and Hinglish ([CXOToday](https://cxotoday.com/media-coverage/apna-co-launches-ai-job-prep-clocks-39-lakh-minutes-across-7-6-lakh-ai-interviews/)); AmbitionBox and Glassdoor carry free candidate-written questions, with layered moderation and no removal of compliant reviews on request ([AmbitionBox FAQ](https://ambitionbox.com/faq); [Glassdoor](https://api.glassdoor.com/about/trust/when-is-content-removed/)). Paid options run from Naukri Pro's bundle to US tools such as Exponent ($79 a month) and Final Round AI, whose live "copilot" is widely treated as cheating ([Weekday](https://www.weekday.works/post/final-round-ai-review)). Gartner reports 6% of candidates admit interview fraud ([Gartner](https://www.gartner.com/en/newsroom/press-releases/2025-07-31-gartner-survey-shows-just-26-percent-of-job-applicants-trust-ai-will-fairly-evaluate-them)).

### A6. Personalisation and privacy

Naukri offers three search-status presets and daily, weekly or never frequency per email type ([Naukri blog](https://www.naukri.com/blog/greater-control-over-communication-from-naukri-com)); Indeed's hidden-job details apply to both feed and alerts ([Indeed Help](https://www.indeed.com/help/job-seekers/articles/about-search-results-and-recommendations)); hiding applied jobs on Indeed needs a paid browser add-on ([HideJobs](https://addons.mozilla.org/firefox/addon/hidejobs)). In the UK, 46% would share data with an AI platform for better matches while 56% have privacy concerns ([Totaljobs](https://www.totaljobs.com/recruiter-advice/hiring-people/ai-in-recruitment-candidate-experience/)). Explaining recommendations reduces their creepiness ([RecSys 2019](https://interactivesystems.info/system/pdfs/934/original/RecSys-19.pdf)); an audit of four Chinese job boards traced gender bias to declared gender used as a matching input ([IZA](https://ideas.repec.org/p/iza/izadps/dp17245.html)), and open-source language models gave women lower callback rates on 332,044 ads from India's National Career Service ([eWeek](https://www.eweek.com/news/news-ai-hiring-tools-gender-bias)).

### A7. Interview step, no-shows and proxies

Zoho Recruit's free plan includes scheduling, with video sold as a per-job add-on ([Zoho](https://www.zoho.com/recruit/pricing.html)); Keka puts scorecards in its advanced plan ([Keka](https://keka.freshdesk.com/support/solutions/articles/84000385983-keka-hire-overview-of-the-new-pricing-model)); Indeed's free browser interviews launched in 2020 and its interview API was still being updated in 2025 ([Indeed docs](https://docs.indeed.com/release-notes/2025/2025-03-31)). WorkIndia's 2022 model charged employers ₹50 per call, with about three calls per walk-in and three walk-ins per hire ([Business Today](https://www.businesstoday.in/latest/story/this-startup-for-blue-collar-hiring-lets-candidates-call-employers-332791-2022-05-09)). No-show figures are vendor estimates: 20–30% at peak in manual BPO, IT and BFSI hiring, under 10% called healthy ([TheHireHub](https://www.thehirehub.ai/blog/interview-no-show)); WhatsApp booking and reminders reportedly cut no-shows by 30–33% ([Cronofy](https://www.cronofy.com/case-studies/booking-interviews-via-whatsapp); [Recruitee](https://recruitee.com/whatsapp-hiring-old)). 41% of organisations say candidates ghost them during interviews ([SHRM](https://www.shrm.org/in/about/press-room/candidate--ghosting--and-employer-competition-are-fueling-talent)). SHRM India describes semi-organised proxy-interview operations and cites EY data that 45% of flagged IT/ITeS candidates held dual employment, advising identity checks before the interview stage ([SHRM India](https://www.shrm.org/in/topics-tools/news/how-to-navigate-ai-candidate-fraud-race); [EY](https://www.ey.com/en_in/newsroom/2025/05/employment-fraud-on-the-rise-ey-study-calls-for-tech-enabled-vigilance-in-hiring-amidst-rising-risks-across-sectors)).

### A8. Offer to joining

SHRM India's 2025 report, known only third-hand, puts offer dropout at 28% in GCCs, 38% at product startups and over 40% at Series B and C startups, traces nearly three-quarters of dropped offers to the notice period, and attributes about 42% to counter-offers and 31% to competing offers ([The People's Board](https://www.thepeoplesboard.com/hr-voices/the-90-day-notice-period-debate-is-it-hurting-indian-tech-hiring/)). Other figures are similar but unsourced: at least 25% of new hires missing joining day ([Ascent HR](https://ascent-hr.com/resources/in-the-press/understanding-career-catfishing-a-growing-trend-across-junior-mid-career-hiring/)), 25–35% monthly dropout and 50–60% for niche skills ([The Hans India](https://assets.thehansindia.com/hans/young-hans/an-integrity-pact-can-effectively-address-indias-offer-dropout-problem-1007580)). Taggd's chief executive lists offers used as insurance, counter-offers, reluctance to relocate and a fragmented post-offer experience, with responses such as local hiring and screening out long notice for urgent roles ([People Matters](https://www.peoplematters.in/article/recruiting-and-onboarding/offer-accepted-but-will-they-join-why-yes-doesnt-always-mean-yes-in-todays-hiring-landscape-43384)). About one in three Indian postings now wants an immediate joiner, up 58% since 2022 ([SocialNews/IANS](https://www.socialnews.xyz/2026/03/18/nearly-1-in-3-job-postings-in-india-want-newcomers-to-join-immediately-report/)), and LinkedIn added notice-period and salary filters in India in February 2026 ([Storyboard18](https://www.storyboard18.com/digital/ai-generated-job-applications-add-to-hiring-challenges-in-india-report-88724.htm)). Rescinding cuts both ways: IITs barred more than 20 companies from placements for revoking offers ([Business Today](https://www.businesstoday.in/education/story/iits-ban-over-20-companies-from-placement-for-rescinding-offers-last-minute-504605-2025-12-02)).

### A9. Contact channels, masking and telecom rules

Apna charges a database credit to see a candidate's phone number and sells metered AI calling ([Apna help](https://employer-help-centre.apna.co/support/solutions/articles/1060000124767-how-will-credit-system-work-)); Hirect ran chat-first hiring with in-app voice and video ([Digital Terminal](https://digitalterminal.in/news/28289.html)). Exotel bills masking per two-leg call and does not list recruitment as a use case ([Exotel](https://exotel.com/use-cases/number-masking/)). TRAI's February 2025 amendment puts promotional calls on 140-series numbers and service calls on 1600-series numbers, bans 10-digit numbers for telemarketing and threatens disconnection for repeat violations ([FoneArena](https://www.fonearena.com/blog/446114/trai-tcccpr-2025-tougher-rules-spam-calls-sms.html)). Call recordings count as personal data under the DPDP Rules ([Grant Thornton](https://www.grantthornton.in/globalassets/1.-member-firms/india/assets/pdfs/flyers/dpdpa-rules-detailed-brochure_final-25th-november-2025-1.pdf)); no Indian source settled whether one or both parties must consent to recording, which is why C6 records nothing.

### A10. What employers complain about and pay for

Applicants per job in India have more than doubled since 2022 and 74% of recruiters struggle to find qualified people ([Storyboard18](https://www.storyboard18.com/digital/ai-generated-job-applications-add-to-hiring-challenges-in-india-report-88724.htm)). Fake or inflated candidates are common: EY found 32% of discrepant IT/ITeS candidates submitted documents from companies that did not exist or denied issuing them ([EY](https://www.ey.com/en_in/newsroom/2025/05/employment-fraud-on-the-rise-ey-study-calls-for-tech-enabled-vigilance-in-hiring-amidst-rising-risks-across-sectors)), and Gartner predicts one in four candidate profiles worldwide will be fake by 2028 ([Gartner](https://www.gartner.com/en/newsroom/press-releases/2025-07-31-gartner-survey-shows-just-26-percent-of-job-applicants-trust-ai-will-fairly-evaluate-them)). Money complaints centre on Resdex price rises, renewal pressure and no refunds, and on Internshala guarantees not honoured ([Trustpilot](https://www.trustpilot.com/review/naukri.com); [Trustpilot](https://www.trustpilot.com/review/internshala.com)). Employers keep paying for database access, visibility and data products, while AI agents are unproven: Naukri gives AI-Rex free to drive use ([Info Edge](https://www.infoedge.in/pdfs/financial_pdfs/f_Earnings/investor-concall-transcript-28May2026.pdf)). Consultancies charge 8.33–16.67% of annual CTC ([Goodspace](https://goodspace.ai/blogs/709434/recruitment-agency-fees-in-india-what-employers-actually-pay-in-2026)), which frames any outcome-linked price. Small firms hired more when visibility came with verified applicant information ([IGC](https://theigc.org/blogs/how-online-job-portals-can-help-smaller-firms-hire-top-talent)).

### A11. Accessibility and inclusion

WebAIM's 2026 scan found low-contrast text on 83.9% of home pages and unlabelled inputs on 51%, with careers home pages averaging 46.2 errors ([WebAIM](https://webaim.org/projects/million/)). WCAG 2.2 added criteria that map onto portals: focus not obscured, dragging alternatives, 24-pixel targets, consistent help, redundant entry and accessible authentication ([W3C](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)). The Supreme Court struck down India's advisory-only accessibility rule in November 2024 ([SCC Online](https://www.scconline.com/blog/post/2024/11/12/union-mandate-rules-under-rpwd-act-ensure-accessibility-of-public-places-supreme-court/)); the July 2026 draft rules would give establishments under ₹500 crore turnover 18 months to publish a conformance report and do not name job portals specifically ([IndiaLaw](https://www.indialaw.in/blog/regulatory/rpwd-amendment-rules-2026/)). Blind Indian job seekers report recruiters doubting them after disclosure and rely on WhatsApp and peer groups for leads ([arXiv](https://arxiv.org/html/2506.22741v1)). PwD platforms add sign-language video, low-distraction display modes, SMS and WhatsApp alerts and employer sensitisation ([The CSR Universe](https://thecsruniverse.com/articles/india-s-first-inclusive-jobtech-for-pwds-inside-swarajability-s-vision-for-dignified-livelihoods)). In LinkedIn's 2022 survey, among women who had taken a career break, 42% had left it off their CVs and 35% had lied about it ([YourStory](https://yourstory.com/herstory/2022/04/linkedin-report-women-quit-flexibility)); flexible hours are the top priority for 53% of Indian women surveyed ([People Matters](https://www.peoplematters.in/article/compensation-benefits/indeed-survey-8-in-10-women-in-india-prioritise-flexibility-over-traditional-career-growth-49753)). PM Internship offers were declined over location, duration and stipend, with many candidates unwilling to travel more than 5–10 km ([ThePrint](https://theprint.in/india/governance/why-modi-govts-flagship-internship-scheme-is-off-to-a-stuttering-start-with-low-turnout-high-attrition/2620299); [Dinamalar](https://l-www.dinamalar.com/news/kalvimalar-news-en/location-considerations-duration-among-reasons-for-applicants-not-accepting-pmis-offers-govt/56871)); 72% of blue-collar candidates were unwilling to relocate and 92% wanted the office location to visit ([CXOToday](https://cxotoday.com/media-coverage/80-of-employers-welcome-non-local-talent-but-only-24-of-candidates-willing-to-relocate-finds-workindia-survey/)). A randomised trial in Delhi found personalised WhatsApp messages intensified young people's job search ([IFMR LEAD](https://digitalplatformsandwomen.ifmrlead.org/wp-content/uploads/2025/09/RCT_with_QJOBS_Compressed.pdf)).

### A12. DPDP and notification rules

The DPDP Rules were notified on 13 November 2025; consent-manager rules apply from 13 November 2026 and the core fiduciary duties from 13 May 2027 ([Khaitan & Co](https://www.khaitanco.com/sites/default/files/2025-11/ERGO%20-%20Digital%20Personal%20%20Data%20Protection%20Rules%20-%2015%20November%202025.pdf)). Notices must be standalone and itemised; breaches go to the Board without delay with a detailed report within 72 hours and to users without delay; logs are kept at least one year; job portals are not among the classes with a fixed three-year maximum; parental consent is needed under 18 and guardians of PwD users must be verified ([India Briefing](https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html)). Lawyers disagree on whether candidate data can rest on legitimate use; recruitment guides advise explicit consent for anything beyond the application ([Mondaq](https://www.mondaq.com/india/data-protection/1591018/handling-resume-submissions-under-indias-digital-personal-data-protection-act); [KSK](https://ksandk.com/data-protection-and-data-privacy/employee-background-verification-and-pre-employment-screening-under-the-dpdp-act/)). On notifications, MoEngage's 2022 study found over half of Indian e-commerce users uninstall without opening an app and uninstall rates rise beyond two pushes a day ([MoEngage](https://info.moengage.com/hubfs/Retention%20Benchmark%20reports/e-commerce-app-india-report_final.pdf)); CleverTap's 2022 India study measured monthly new-user uninstall rates from 21% to 46% by category ([CleverTap](https://clevertap.com/blog/mobile-usage-study-india-2022/)); TRAI requires an opt-out in every promotional message and bars asking again for 90 days ([TRAI](https://cms.trai.gov.in/sites/default/files/2025-02/PR_No.11of2025.pdf)).

## Appendix B. Competitor prices against Hire Adda's

Rival employer prices are mostly quoted before GST; Hire Adda's include tax. "Unconfirmed" means the figure comes from a competitor's blog or a search snippet because the vendor's own page refused automated access.

**Candidate products**

| Platform                        | What is sold                                                                                 | Price                                                                        | Status                                                                                                                                                                                                                                                                                    |
| ------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Naukri                          | Pro (AI resume maker, AI mock interviews, hidden-job invitations); Neo auto-apply inside Pro | ₹999 / 1 month; ₹1,999 / 3; ₹2,999 / 6                                       | Official ([App Store](https://apps.apple.com/in/app/naukri-job-search-app/id482877505); [Tribune](https://www.tribuneindia.com/news/business/naukri-launches-ai-powered-resume-maker-to-help-job-seekers-build-professional-recruiter-ready-cvs-effortlessly)); Neo's own price not found |
| Naukri                          | Expert Power Profile; resume writing                                                         | ₹2,299; ₹4,699–7,099                                                         | Official ([App Store](https://apps.apple.com/in/app/naukri-job-search-app/id482877505))                                                                                                                                                                                                   |
| LinkedIn                        | Premium Career                                                                               | Store entries ₹999–1,899, terms unlabelled; blogs about ₹1,400–1,900 a month | Store official, web price unconfirmed ([App Store](https://apps.apple.com/in/app/linkedin-network-job-finder/id288429040))                                                                                                                                                                |
| iimjobs                         | Pro; Early Applicant                                                                         | ₹2,000 / 6 months; ₹1,499                                                    | Official ([FAQ](https://iimjobs.com/faq); [App Store](https://apps.apple.com/in/app/iimjobs/id538258273))                                                                                                                                                                                 |
| Apna, Cutshort, foundit, Indeed | Search and apply                                                                             | Free                                                                         | Official ([Cutshort FAQ](https://cutshort.io/faq); [apna App Store](https://apps.apple.com/in/app/apna-job-search-app-india/id6751943956))                                                                                                                                                |
| Hire Adda                       | Premium; proposed Premium 90                                                                 | ₹199 / 30 days; ₹499 / 90 days                                               | Tax-inclusive                                                                                                                                                                                                                                                                             |

**Employer products**

| Platform      | What is sold                              | Price                                                                                        | Status                                                                                                                                                                                        |
| ------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Naukri        | Standard, Classified, Hot Vacancy per job | ₹400, ₹850, ₹1,650 + GST                                                                     | Company release ([ThePrint](https://theprint.in/ani-press-releases/from-free-to-premium-how-naukri-supports-business-hiring-needs/2832027))                                                   |
| Naukri        | SMB packs                                 | ₹2,500 / 30 days (2 posts, 60 CV views); ₹3,500 / 45 days; ₹4,950 / 60 days (5 posts), + GST | Unconfirmed ([Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/))                                                                                               |
| Naukri        | Free post                                 | 7 days, 1 posting, up to 50 applications                                                     | Unconfirmed ([Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/))                                                                                               |
| Naukri        | Resdex Lite                               | ₹4,000 (100 CV views, 90 days); ₹10,500 (300 views)                                          | Unconfirmed ([Internshala](https://internshala.com/blog/employer-naukri-job-posting-price/))                                                                                                  |
| apna          | Job credits                               | From about ₹699, live 15 days                                                                | Own guide, snippet ([apna](https://apna.co/career-central/budget-friendly-hiring-platforms-for-small-businesses-india/))                                                                      |
| WorkIndia     | Time plans, one active job                | ₹2,350 / 30 days; ₹4,999 / 90; ₹11,000 / year                                                | Official snippet; an older listing differs ([WorkIndia](https://www.workindia.in/pricing/))                                                                                                   |
| foundit       | Posting packs                             | ₹1,000 for 1 to ₹5,000 for 10                                                                | Unconfirmed ([Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/))                                                                                               |
| Shine         | Bundles                                   | ₹4,999 / 30 days (3 posts, 100 views) to ₹22,999 / 90 days                                   | Unconfirmed ([Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/))                                                                                               |
| Internshala   | Single listing                            | ₹2,999                                                                                       | Own blog ([Internshala](https://internshala.com/blog/employer-job-posting-cost-comparison/))                                                                                                  |
| hirist        | Premium posting credit                    | ₹3,000                                                                                       | Unconfirmed ([Betterteam](https://www.betterteam.com/in/hirist-tech))                                                                                                                         |
| LinkedIn      | Promoted posts; Recruiter Lite            | Daily or total budget (₹100 a day example); about ₹8,260 a month                             | Budget official ([LinkedIn](https://business.linkedin.com/in/en/hire/hiring-pro/pricing)); Lite reported ([Internshala](https://internshala.com/blog/employer-linkedin-recruiter-lite-cost/)) |
| Cutshort      | Freedom Plan; Assisted                    | From ₹10,000 a month; 8.33% of CTC on hire                                                   | Official ([Cutshort FAQ](https://cutshort.io/faq))                                                                                                                                            |
| Consultancies | Placement fee                             | 8.33–16.67% of annual CTC                                                                    | Vendor blogs ([Goodspace](https://goodspace.ai/blogs/709434/recruitment-agency-fees-in-india-what-employers-actually-pay-in-2026))                                                            |
| Hire Adda     | Standard; Premium; proposed Hiring Desk   | ₹499 / job; ₹999 / 3 jobs; ₹2,999 / 10 jobs for 30 days                                      | Tax-inclusive                                                                                                                                                                                 |

## Appendix C. Sizing the call relay

Measured relay shares are old: about 22% of sessions needed a relay in 2015–16 data ([webrtcHacks](https://webrtchacks.com/usage-stats/)), and vendors still quote 15–25% for consumer apps ([Fora Soft](https://www.forasoft.com/learn/video-streaming/articles-streaming/turn-bandwidth-calculator)). Because over 90% of mobile operators use carrier-grade NAT, the safer Indian planning figure is 25–35%, with a stress case of 40–45% ([Sover](https://sover-docs.pages.dev/annex-webrtc-p2p-direct-connection-rates-mobile-home-nat)). A relayed stream passes through the server twice, in and out. The figures below are calculated from Fora Soft's bitrates in the research notes.

| Call type  | Each direction | Through the relay per call-hour (in + out) |
| ---------- | -------------- | ------------------------------------------ |
| Audio only | about 0.1 Mbps | about 0.09 GB                              |
| SD video   | about 1.1 Mbps | about 1 GB                                 |
| 720p video | about 3.1 Mbps | about 2.8 GB                               |

| Interview call-hours a month | Relayed hours at 30% | Relay traffic if all SD video | Relay traffic if audio only |
| ---------------------------- | -------------------- | ----------------------------- | --------------------------- |
| 500                          | 150                  | about 150 GB                  | about 14 GB                 |
| 2,000                        | 600                  | about 600 GB                  | about 54 GB                 |
| 10,000                       | 3,000                | about 3 TB                    | about 270 GB                |

Peak load matters more than monthly volume on one server: 10 concurrent relayed SD calls need about 11 Mbps each way and 50 need about 55 Mbps. The recommended starting ceiling (10 relayed video and 50 relayed audio sessions) peaks near 16 Mbps each way. Run the relay over UDP and TCP; in the old data about 9% of sessions needed TCP because of corporate firewalls ([webrtcHacks](https://webrtchacks.com/usage-stats/)). Issue time-limited credentials only to the two participants in an accepted call, alarm on relay bandwidth and concurrent sessions, and degrade to audio, then to chat, when the ceiling is reached. Check the VPS plan's monthly transfer allowance and port speed before raising the ceiling, and measure the real relay share on Jio, Airtel and Vi during a pilot.

## Appendix D. What the evidence cannot settle

Four limits shape how far to trust this proposal. First, there is no independent Indian measure of interview or joining no-shows, of the effect of responsiveness badges, or of willingness to pay for any feature proposed here; the effect sizes quoted (30–33% fewer no-shows, Apna's 45% and 60%, Indeed's 38% hiring lift) are company claims, so each feature should launch with its own counters and be judged on Hire Adda's data. Second, several competitor prices are unconfirmed because naukri.com, workindia.in and other vendor pages refused automated access, and LinkedIn's official rupee prices were not found. Third, user sentiment comes from complaint sites, review aggregators and press coverage rather than Reddit, X or app-store reviews, so it over-represents angry buyers. Fourth, legal questions need Indian counsel before launch: whether the 12-month DPDP compression was notified, the final status of the 2026 accessibility rules, the validity of an OTP-confirmed click as offer acceptance under the IT Act, and the consent rule for recording calls. The research also found little on non-IT white-collar and tier-2/3 white-collar candidates, and its language-preference data dates from 2021.
