# Fresher and experienced candidates: findings and plan

27 Nov 2026 · Built the same day (uncommitted), every phase, with the owner's answers: all the recommendations, and Campus stays Premium · As built: section 11

The owner asked for research into how Hire Adda treats freshers and experienced candidates end to end, and a plan that makes both experiences excellent without breaking or removing anything.

## 1. In short

**Already right:**

- Onboarding asks "Fresher or Experienced" first and skips the employment steps for freshers.
- The completion score already leaves out Professional, Experience and Resume for a fresher.
- The resume checkup already asks freshers for projects and passing years.
- The resume puts education and projects first for someone without jobs.

**What is wrong:**

1. **Nobody can reach 100%, fresher or experienced.** The score asks for extras few people have: publications, patents or volunteering; references; and a document (passport, driving licence, visa or work permit). In production none of the 8 profiles has the first two. The best fresher is at 92%, the best experienced candidate at 70%. So your report is right about the symptom, but the cause is different: it isn't the work-experience fields, which a fresher's score already skips.
2. **Being a fresher is a one-way door.** After onboarding, nobody can change it:
   - the only control is the Experience Level list, inside the Experience section, which freshers never see;
   - that list leaves out "Fresher".
     A fresher who gets a job can't add it, and an experienced candidate can't switch to fresher, even though the match coach tells candidates to "mark yourself a fresher".
3. **Freshers can't add internships.** An internship is a work-history entry, and that section is hidden from freshers. The resume even has an "Internships" heading for exactly this, which a fresher can never reach.
4. **Four different meanings of "fresher".** The score and the resume checkup read the level. The resume layout reads the jobs (none, or internships only). Employer search reads the years (0 to 1). The profile page reads the level again. On real profiles they disagree.
5. **Silent changes and contradictions.**
   - Applying a parsed resume can set a new level and add jobs, with no word that this changes the candidate's stage. For a fresher, the added jobs then sit in a section they can't see, but they still print on the resume.
   - Production has a fresher marked "Employed" and two "Entry level" candidates with years of experience but no jobs.
6. **Everything after onboarding looks the same for both.**
   - The dashboard has no fresher-specific content at all.
   - Employers see "0 yrs exp" on every fresher.
   - Employers also see the completion score ("65% complete"), so a strong fresher looks unfinished for lacking references.
7. **The stored score goes stale.**
   - It is recalculated only when the profile form is saved, so after a resume or photo upload the dashboard can show two different numbers, and employers see the old one.
   - The "profile completed" conversion event has never fired, because nobody reaches 100%.

## 2. What was checked

**Code**, reading every path that touches career stage:

- onboarding;
- the profile page and its sections;
- the completion score and its stored copy;
- the dashboard;
- the resume builder: checkup, layout, templates and parse review;
- matching and the match coach;
- job and candidate search, and the candidate index;
- the employer's candidate cards, profile view and compare modal;
- profile reminders.

**Production data**, read-only and aggregate only (no personal data), 27 Nov 2026:

|                                                                  | Freshers                    | Experienced                     |
| ---------------------------------------------------------------- | --------------------------- | ------------------------------- |
| Profiles (of 15 candidate accounts; 7 never finished onboarding) | 4                           | 4 (2 Entry, 1 Mid, 1 Executive) |
| Score range                                                      | 52–92% (average 65)         | 60–70%                          |
| At 100%                                                          | 0                           | 0                               |
| With a job in their work history                                 | 0                           | 1                               |
| With a resume                                                    | 1                           | 4                               |
| With a project                                                   | 0                           | 0                               |
| With references                                                  | 0                           | 0                               |
| With publications, patents or volunteering                       | 0                           | 0                               |
| With a document (passport, licence, visa, permit)                | 1                           | 1                               |
| Contradictions                                                   | 1 fresher marked "Employed" | 2 with years but no jobs        |

## 3. Findings in detail

### 3.1 Career stage: stored once, read four ways

- **Stored:** `CandidateProfile.experienceLevel` (FRESHER, ENTRY, MID, SENIOR, LEAD, EXECUTIVE) plus `experienceYears`, `workStatus` and `hasCareerBreak` (`backend/prisma/schema.prisma`, CandidateProfile).
- **Set:** onboarding's "I Am" step sets FRESHER (`frontend/src/app/candidate/onboarding/page.tsx` ~1721). The experienced path's level list excludes FRESHER (~2392). The profile's Experience Level list excludes it too (`components/profile/ExperienceSection.tsx:118`).
- **Read:**
  - The score: `level === FRESHER` (`backend/src/services/candidate.service.ts:1152`).
  - The resume checkup: the same (`backend/src/services/resume-checkup.ts:193`).
  - The resume layout: no jobs, or internships only and under a year (`backend/src/services/resume-view.ts:610`).
  - Employer search: years 0 to 1 (`backend/src/services/search.service.ts` "Fresher" bucket; `frontend/src/app/employer/candidates/page.tsx` ~987).
  - The profile page: the level (`frontend/src/app/candidate/profile/page.tsx:226`).
- **No way back:**
  - The profile page hides the Experience section for freshers (`profile/page.tsx:227` and `:638`), and that section holds the only level control.
  - The onboarding wizard is closed once completed.
  - The match coach's advice, "Add your work experience (or mark yourself a fresher)" (`backend/src/matching/engine.ts:151`, `coach.ts:530`), can't be followed from the profile.
- **Contradictions allowed:**
  - A fresher may pick "Employed" as their work status in onboarding (all five statuses are offered).
  - A parsed resume's level and jobs are applied through the review (`components/common/ResumeParseReview.tsx`) with no stage check.

### 3.2 Completion score

- **One weighted list** (`candidate.service.ts:1077–1238`), normalised to 100. For freshers, Professional, Experience and Resume weigh 0.
- **Out of reach for both.** Reaching 100% needs every extra: Publications/Patents/Volunteer, References, Documents, Interests, Languages, Social. For a fresher the core items (personal, contact, skills, education, headline, preferences) add up to about 66%.
- **A resume doesn't count for freshers**, though it is what they apply with and the builder can make one from their profile. Only 1 of 4 freshers has one.
- **Refreshed only on a profile save** (`candidate.service.ts:119–130`). Resume and photo uploads don't refresh it.
  - The dashboard's stat card shows the stored number (`app/candidate/page.tsx:302`); its completeness card shows a live one (`:516`).
  - The candidate index and employer views read the stored number.
- **Seen by employers:** "N% complete" on the candidate view (`components/candidate-search/CandidateEmployerView.tsx:247`) and in the compare modal.
- **Weekly reminder below 80%** (`backend/src/jobs/profile-reminder.worker.ts:32`) with a generic message: most candidates are nudged indefinitely.

### 3.3 Onboarding

- **Fresher path:** I Am, Photo, Personal, Professional Summary, Education, Skills, Preferences, Social, Review (`onboarding/page.tsx:314–333`, hidden steps at `:915`).
- **No proof-of-work step:** the wizard has no projects, internships or certifications step.
- **Resume step hidden from freshers:** the fresher version of that step ("we'll help you build a great profile… your education, skills, projects, and certifications", ~1894) never shows.
- **No "still studying":** education has no such flag; a future end date stands in for it (`types/candidate.ts:253`).

### 3.4 Dashboard

- **Same sections for everyone** (`app/candidate/page.tsx`): welcome, searches, Premium, boost, completeness, tips, stats, quick actions, charts, skills gap, career tools, recommended jobs, applications, activity.
- **Tips come only from missing score items**, so a fresher never sees advice about projects, internships, passing year or making a first resume.

### 3.5 Resume

- **Generating needs** name, email, phone, education and skills, for everyone. Work experience is only "recommended", even for experienced candidates (3 of 4 have no jobs listed).
- **Checkup and layout can disagree** on who is a fresher (3.1). A candidate with internships only and level "Entry" is asked for full job details, but gets the fresher layout.
- **The fresher template is Premium.** "Campus" (education first, placement-cell one-pager) is Premium; the free "Classic" lists freshers among its uses. The template tab recommends nothing by stage (`components/candidate/resume-builder/TemplateTab.tsx`).

### 3.6 Employer side

- **Cards** show "{years} yrs exp", so "0 yrs exp" for every fresher (`employer/candidates/page.tsx:3074` and `:3671`).
- **The profile view** shows years only when above 0, and nothing about degree, graduation year, internships or projects up top (`CandidateEmployerView.tsx:277`).
- **The candidate index** has `experienceLevel`, but no graduation year or stage, so "final-year students" or "graduating in 2026" can't be searched.

## 4. Principles

- **Nothing removed.** Every section and field stays available to everyone. Stage changes the order, the wording, the guidance and what counts as essential, never what may be entered.
- **One definition of career stage**, in one helper on each side, used everywhere.
- **The candidate owns their stage.** The system suggests a change, never makes one silently.
- **100% means "employers have what they need".** Extras are shown and rewarded separately and never block it.
- **Backward compatible.** Columns and API fields keep their meaning (0–100); everything new is an addition.
- **Light on the VPS.** No new scheduled jobs. A one-off backfill and a small reindex (8 profiles today).

## 5. The design

### 5.1 Career stage, one definition

- **Stored as today:** `experienceLevel = FRESHER` means fresher; any other level means experienced. No new column.
- **Finer stages for wording only:**
  - Student: a fresher whose work status is Student, or whose latest education ends in the future.
  - Graduate fresher.
  - Experienced.
  - Returning after a break: experienced, with a career break.
- **One helper per side:** `careerStage(profile)` in `backend/src/services/career-stage.ts` and `frontend/src/lib/career-stage.ts`. Both are tested against the same fixtures, so they can't drift.
- **Conflicts the helper flags, never fixes.** Each one becomes a prompt on the dashboard and the profile, e.g. "You're marked as employed: add your job, or switch to experienced".
  - A fresher marked Employed.
  - A fresher with a full-time job entry.
  - An experienced candidate with years but no jobs.
  - An experienced candidate with internships only.
- **Fallback:** the resume layout keeps its jobs-based test for a profile with no stage set.

### 5.2 Profile page

- **A "Career stage" choice at the top**, always visible: "Student or fresher" or "I have work experience". It says what changes, and that nothing is deleted.
- **The work-history section for freshers too**, as "Internships & work experience", with Internship as the default type. Adding a full-time job offers to switch stage.
- **"Fresher" back in the Experience Level list**, kept in step with the stage choice.
- **Section order by stage.**
  - Freshers: Education, Projects, Internships, Skills, Certifications, then the rest.
  - Experienced: Experience, Education, Skills, then the rest.
- **The parsed-resume review checks stage.** When the resume's level or jobs disagree with the stage, it asks ("Your resume shows two years at Infosys: switch to experienced?"). Internships stay internships.

### 5.3 Completion score, version 2: essentials and extras

|                                          | Freshers                                                                                                                                                                                                                                           | Experienced                                                                                                                                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Essentials** (together, 100%)          | Name and phone · city · headline · about you · education with its passing year (or the expected one) · 3+ skills · job preferences · a resume (uploaded, or made in the builder) · one piece of proof: a project, an internship or a certification | Name and phone · city · headline · about you · current status (role and company when employed) · total experience · work history (a job with its dates) · education · 3+ skills · preferences with notice period and expected salary · a resume |
| **Extras** ("Stand out", never blocking) | Photo, languages, links, certifications and awards, courses and test scores, volunteering, publications and patents, memberships, interests, references, documents                                                                                 | The same                                                                                                                                                                                                                                        |

- **The stored column keeps its meaning.** `profileCompleteness` stays 0–100, now the essentials score.
- **The API only gains fields.** It keeps `percentage`, `completed` and `missing`, and adds `stage`, `essentials`, `extras` (done of total), `nextSteps` (at most three, in priority order) and `version: 2`.
- **One refresh after every change**, through `refreshCompleteness(userId)`: profile save, resume upload, removal or default change, photo, parse apply, and a generated resume.
- **After deploy:** a one-off, re-runnable backfill script recalculates every profile, then the candidate index is resynced. You run it; it changes nothing but the score.
- **Reminders keep the below-80% rule**, but say the next step for the person's stage.

### 5.4 Onboarding

The owner's decision (27 Nov 2026): onboarding is the essential setup, not a way to reach 100%. The resume, and internships, projects and certifications, stay on the profile, where the dashboard's next steps ask for them. So onboarding gains no step:

- **Fresher work statuses:** Student, Graduated and looking, or Freelancing. No "Employed"; choosing Fresher clears an Employed status so it's asked again.
- **Education's End Date says** "Still studying? Use the date you expect to finish" (the profile's too). "Still studying" comes from that date.
- **The experienced path stays as it is.** No step is added or removed.

### 5.5 Dashboard

- **A "Your next steps" card**, up to three items from the score's `nextSteps`. Freshers get things like "Add a project", "Add your internship", "Add your passing year" and "Make your first resume". Experienced candidates get things like "Add dates to your jobs", "Set your notice period" and "Update your current role".
- **Profile strength:** "Complete" (essentials) and "Stand out: 3 of 11 extras".
- **One number.** The stat card and the completeness card read the same value.
- **Job rails by stage:** "Internships & fresher jobs" for freshers, "Jobs at your level" for experienced.
- **The conflict prompts** from 5.1.

### 5.6 Resume builder and checkup

- **The checkup and the layout use the same stage** (the 5.1 helper, falling back to the jobs test).
- **Freshers:** the required items stay as today (name, email, phone, education, skills). Recommended: one piece of proof (a project or an internship), passing years, summary and headline.
- **Experienced:** work history, with how strongly it is asked for to be decided (D3), plus job dates and descriptions as today.
- **Templates:** a "Suits freshers" marker and a stage-based suggestion. Whether Campus stays Premium is decided in D5.
- **Internships print** under "Internships", as the layout already supports.

### 5.7 Matching and jobs

- **The coach's "mark yourself a fresher" links to the stage choice.**
- **Freshers' preferences suggest the Internship job type.** No change to match scores.

### 5.8 Employer side

- **Cards and the profile view:** "Fresher · B.Tech CSE, 2026" or "Final year, graduating Jun 2026" instead of "0 yrs exp", with counts of internships and projects.
- **The score employers see:** the stage-aware score, or a "Profile complete" badge (D4).
- **CV search:** the Fresher bucket keeps years 0 to 1 and also matches the stage. "Graduating in" is optional: it needs `careerStage` and `graduationYear` in the candidate index, and a reindex (D7).

### 5.9 Staff

- **Staff profile editors** get the same stage choice.
- **The candidate data desk** gains a stage filter, and its completeness filter reads version 2.

### 5.10 Measuring it

- **A `career_stage_changed` event:** from, to, and where it changed.
- **`profile_completed` becomes reachable**, reported by stage.
- **Funnels split by stage.**

## 6. Data, API and compatibility

- **No schema migration** for the core. The stage stays in `experienceLevel`; graduation year and "still studying" come from education end dates.
- **The API only gains fields** (5.3). Older pages keep working on `percentage`, `completed` and `missing`.
- **Stored scores change once, at the backfill:** essentials-based, so most go up. The candidate index is resynced afterwards.
- **No data is changed for anyone.** Contradictions become prompts the candidate answers.

## 7. Rollout, in order

1. **Foundation:**
   - the career-stage helper on both sides, with shared fixtures;
   - the stage choice on the profile;
   - internships for freshers;
   - the parse-review stage check;
   - `refreshCompleteness` on every write;
   - one number on the dashboard.
2. **Score version 2:**
   - essentials and extras;
   - the new API fields;
   - the profile banner and dashboard card;
   - reminders;
   - the backfill script and index resync.
3. **Onboarding:** the resume step for freshers, the proof-of-work step, "still studying", fresher work statuses, "Make my resume now".
4. **Dashboard and jobs:** next steps, profile strength, stage-based quick actions and job rails, conflict prompts.
5. **Resume:** one stage for the checkup and layout, template suggestions, the experienced work-history rule.
6. **Employer side and staff:** fresher badges and lines, the score employers see, filters, staff editors and the desk.

Each phase ships on its own, with tsc, scoped ESLint and Prettier on edited files, plus the tests below.

## 8. Tests

- **The career-stage helper:** one fixture set run on both sides. It covers a student, a graduate fresher, experienced, experienced with no jobs, a fresher marked employed, internships only, and a career break.
- **Score version 2 per stage:** essentials reach 100% without extras; extras are counted; the API stays compatible; the stored score refreshes on every write path.
- **The checkup and layout agree** on every fixture.
- **Onboarding:** each path's steps, fresher work statuses, and the resume step for freshers.
- **The parse review** asks before changing stage.
- **Employer cards** read "Fresher · degree, year".

## 9. Decisions for you

| #   | Question                                                        | Recommendation                                                                                                                          |
| --- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | How the score works                                             | **Essentials = 100%, extras shown separately** (5.3). The alternative keeps one weighted list with weights per stage.                   |
| D2  | A resume as an essential for freshers                           | **Yes:** uploaded, or made from the profile in one click.                                                                               |
| D3  | An experienced candidate with no jobs listed generates a resume | **A clear warning with "Generate anyway"**, not a block: 3 of 4 experienced profiles have no jobs today, and blocking would break them. |
| D4  | What employers see                                              | **A "Profile complete" badge**, plus the stage line (5.8), instead of a raw percentage.                                                 |
| D5  | The Campus template (built for freshers) is Premium             | Your business call: keep it Premium, or make it free for freshers. Classic stays free and suits freshers.                               |
| D6  | How many stages                                                 | **Keep the single Fresher/Experienced choice**, with Student and Returning used only for wording (5.1).                                 |
| D7  | "Graduating in" filter for employers                            | **Include it in phase 6** (two index fields and a small reindex), or leave it for later.                                                |
| D8  | When a fresher adds a full-time job                             | **Ask to switch stage**, never switch automatically.                                                                                    |

## 10. Not changing

- No field, section, step or template is removed.
- Match scores and how the engine weighs experience.
- The rule that the completion score needs no extra scheduled job.
- The required items for generating a resume, for freshers.

## 11. As built (27 Nov 2026)

**Backend**

- `services/career-stage.ts`: the stage, its detail, conflicts, graduation year, still studying, internships and jobs. The cases in `services/__tests__/career-stage.fixtures.json` run on both sides.
- `services/profile-completeness.ts`: score version 2.
  - Essentials (weights out of 100):
    - freshers: education with its passing year 15, skills (3+) 15, a resume 10, proof (project, internship or certification) 10, headline 10, about 10, city 10, name and phone 10, job preferences 10;
    - experienced: work history 14, current role and company (or work status) 8, total experience 6, skills 10, a resume 6, headline 8, about 8, expected salary 6, notice period 4 (only while employed; the rest are reweighted otherwise), education 8, city 8, name and phone 8, job preferences 6.
  - Extras (12, the same for both): projects, certifications or awards, links, photo, languages, courses or test scores, volunteering, publications or patents, memberships, interests, references, documents.
  - Next steps: choosing a stage and conflicts first, then missing essentials, then extras; at most three.
- `refreshProfileCompleteness` stores the score in SQL, so `updatedAt` stays as the candidate left it (the untouched-profile reminders read it) and the search-sync trigger still sees the change. It runs after:
  - a profile save, resume upload or removal, photo upload or removal;
  - a generated resume set as the profile's, the builder's PDF and version changes;
  - staff and admin edits;
  - the candidate's own read of their score.
- **Resume:**
  - the checkup and the layout read one stage (`ResumeData.careerStage`, set only when the candidate chose one; the layout's jobs test is the fallback);
  - a "Your career stage" check when none is chosen;
  - an experienced candidate with no job gets a warning with "Make it anyway" (`ResumeCheck.confirm`), never a block.
- **Candidate index:** `careerStage`, `careerStageDetail`, `graduationYear`, `studying`, `internshipCount` and `projectCount`. The mapping change rebuilds the index on its own at deploy.
- **Employer search filters:**
  - `careerStage` (open to every plan, as experience is);
  - `graduationYearMin` and `graduationYearMax`, and `studying`, which are advanced filters, as education's are.
- **The data desk** has a career-stage filter: freshers, experienced, or not chosen yet.
- **Weekly reminder:** it uses score version 2 (nobody at 80% or more), with the stage's own list and the next step.
- **`career_stage_changed` event:** from, to, and via (onboarding or profile). `profile_completed` carries the stage.

**Frontend**

- `lib/career-stage.ts`: the same rules, run on the same cases.
- **Profile page:**
  - the "Career stage" card at the top;
  - the work history shown to freshers as "Internships & experience", with Internship as the default type, and a full-time entry offering the switch;
  - "Fresher" back in the Experience Level list;
  - sections ordered by stage;
  - the score card, version 2.
- **The parsed-resume review** leaves the level unticked when it would change the stage, and says so.
- **Dashboard:**
  - the score card and "Your next steps";
  - one score number;
  - fresher job and internship links on the jobs rail;
  - a quick action for the stage.
- **Resume builder:** the "make it anyway" dialog, and a "Suits freshers" marker for freshers.
- **Employer views:** "Fresher · graduating 2027 · 2 internships" in place of "0 yrs exp"; "Profile complete" in place of the percentage; the career-stage, graduation and still-studying filters.
- **Staff profile editor:** the same stage card, kept when the profile is saved.

**Second pass (27 Nov 2026): what the first build left short, now done**

- **The parsed-resume review checks jobs, not only the level.** A fresher's resume that lists jobs says they come in and the stage stays fresher until switched.
- **The fresher line includes the latest qualification** ("Fresher · B.Tech in Computer Science, 2024 · 1 internship"), on every employer card:
  - applicants;
  - an application;
  - saved candidates;
  - lists;
  - followers;
  - a job's matched, close-fit and similar candidates;
  - the map.
- **The CV search's "Fresher" bucket** (or any range up to a year) also takes candidates whose stage is fresher.
- **Funnels by career stage.** Candidate onboarding's steps carry the stage once "I am" is answered, and the funnel report adds a "By career stage" panel.
- **Freshers' job types suggest internships**, on the profile and in onboarding: a one-click link under the field, not a step.
- **The match coach's "mark yourself a fresher" step** opens the career-stage card.
- **Dashboard:**
  - a complete profile shows "Profile complete" with its extras ("Stand out");
  - experienced candidates' jobs rail reads "jobs at your level" and links to their level.
- **The template tab tells a fresher** which templates put education and projects first.
- **On the profile, section order and names follow a chosen stage**, so they always match the work-history view.
- **Tests added:**
  - storing the score (SQL only, never `updatedAt`; `profile_completed` once);
  - the checkup and layout agreeing;
  - the employer fresher line;
  - the parse review's notes.

**Chosen on purpose**

- **"Experienced, with years but no jobs" isn't a contradiction prompt.** It is the work-history essential, the first next step ("Add the jobs your experience comes from"), so it isn't said twice.
- **The recalculation after deploy records no `profile_completed`** for profiles that are already complete. That would count a burst of conversions at the deploy moment that nobody made then.
- **Graduation year and still studying are advanced (paid) filters**, as education's are. Fresher or experienced is open to every plan, as experience is.

**Found and fixed on the way**

- **The internship test matched "intern" anywhere**, so "Internal Auditor" and "International Sales Manager" read as internships. It now matches the word (and the resume heading follows).
- **The match coach sent expected salary and notice period to Preferences**, but they're under Experience.
- **"Mark yourself a fresher" now opens the career stage.**

**Deploy**

- CD deploys as usual; there is no migration.
- After it, run the score recalculation once, from a backend pod:
  - dry run (prints counts only): `node dist/scripts/recalculate-profile-completeness.js`
  - then write the scores: `node dist/scripts/recalculate-profile-completeness.js --apply`
- The candidate index rebuilds itself for its new fields.
