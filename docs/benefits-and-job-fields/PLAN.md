# Benefits, amenities and the missing job fields

28 Nov 2026 · Approved by the owner (section 10) · Built 28 Nov 2026, not committed · Progress: section 12

The owner asked whether employers and jobs can say what they offer (amenities, facilities, features, finances, legal, care, health, benefits and perks), with proper icons, both for the whole company and for one job; and whether the job forms and job pages have Role, Job Summary, Preferred Skills (chips and rich text, separately) and Key Technical Skills (rich text). This plan covers all of it.

## 1. What exists today

Checked in the code and in production (read-only), 28 Nov 2026.

**The company profile:**

- "Benefits & Perks": a chip list, typed or picked from 123 suggestions, with 6 quick adds.
- "Perks by category": categories typed freely (5 suggested: Health & Wellness, Financial, Work-Life Balance, Learning & Development, Office & Facilities), each with perks typed in.
- Workplace policies: a title and a description each.
- No amenities, facilities, legal or care fields: only a custom category could hold them.
- Revenue, funding stage and investors describe the company, not what employees get.

**Where the company's benefits show:** on the company page's Benefits tab, as plain text tiles (perks get a small dot). No job page shows them.

**The job forms** (post, employer edit, staff edit: the same fields):

- Benefits (rich text), Job Perks (chips), and tick boxes for accommodation, relocation assistance and travel.
- No amenities, facilities, health, care or legal sections.
- Job pages (candidate, public, employer) show the Benefits text, the perks as plain tags and "Relocation assistance available".

**Icons:** none. No benefit or perk has an icon anywhere.

**The job fields asked about:**

| Field                           | In the forms                                                         | On job pages |
| ------------------------------- | -------------------------------------------------------------------- | ------------ |
| Location                        | Yes, with extra cities                                               | Yes          |
| Experience                      | Yes: level, minimum and maximum years                                | Yes          |
| Role                            | No: only Job Title and Role Category                                 | —            |
| Job Summary                     | No: the description is the only overview                             | —            |
| Key Responsibilities            | Yes, rich text                                                       | Yes          |
| Preferred Skills, chips         | Yes, as "Nice-to-Have Skills"                                        | Yes          |
| Preferred Skills, rich text     | No                                                                   | —            |
| Industry Type                   | Yes, as "Industry"                                                   | Yes          |
| Department                      | Yes                                                                  | Yes          |
| Employment Type                 | Yes, as "Job Type"                                                   | Yes          |
| Role Category                   | Yes                                                                  | Yes          |
| Job Description                 | Yes, rich text                                                       | Yes          |
| Key Technical Skills, rich text | No: only "Required Skills" chips and a general "Requirements" editor | —            |

**Production:**

- 767 companies (12 owned or claimed): none has benefits, perks or policies filled in.
- 41,582 open imported jobs: none has benefits, perks, responsibilities or requirements in those fields (their descriptions hold everything).
- 1 open native job.

Nothing needs moving to a new shape: the old fields are empty.

**A gap found on the way (fixed with this work):** job moderation screens only the title, description and requirements, and only when a job is posted. Key responsibilities, benefits, perks, interview process and walk-in instructions are never screened, and no edit is ever screened. So a clean job could be posted and then edited to say anything. Section 7.

## 2. What this adds

1. **A curated catalogue** of what an employer offers: 15 groups, about 160 items, each with its own icon (section 3). The same catalogue serves the company and each job.
2. **The company's offer** (company-wide): picked from the catalogue in the profile editor, the onboarding wizard and the staff editor; shown with icons on the company page, and on each of the company's own job pages (section 4).
3. **The job's offer** (role-specific): picked in all three job forms; shown with icons on every job page, with the company-wide items after it; a few on job cards (section 5).
4. **Four job fields:** Role, Job Summary, Preferred Skills (rich text, beside the chips) and Key Technical Skills (rich text), in all three forms and on every job page (section 6).
5. **Moderation of every job text field, on posting and on every edit** (section 7).

## 3. The catalogue

Fixed in code, not typed by employers: each item has a stable key, a name, its group, an icon (lucide-react 0.563, every name checked to exist) and the other ways people write it (to fold old chips in and, if approved, to read imported jobs). No sparkle icons; nothing says "AI". An employer can add their own item in any group (decision D2), and add a short note to any item ("₹5 lakh cover", "after 6 months", "for night shifts").

Icons repeat where the meaning does. The groups, with their icon:

1. **Health & insurance** (HeartPulse): Health insurance (ShieldPlus) · Family health insurance (Users) · Parents' health cover (UsersRound) · Term life insurance (HeartHandshake) · Personal accident cover (LifeBuoy) · Critical illness cover (Hospital) · OPD and medicines cover (Pill) · Dental and vision cover (Smile) · Annual health check-up (Activity) · On-site doctor (Stethoscope) · Vaccination drives (Syringe) · Mental health support and counselling (Brain) · Gym or fitness allowance (Dumbbell) · Wellness programmes (Leaf)
2. **Care & family** (HandHeart): Maternity leave beyond the law (Baby) · Paternity leave (PersonStanding) · Adoption leave (HandHeart) · Crèche or daycare (Baby) · Childcare support (Baby) · Elder care support (HandHelping) · Fertility and family planning support (HeartPulse) · Family days and events (PartyPopper)
3. **Time off** (CalendarDays): Paid leave (Palmtree) · Sick leave (CalendarHeart) · Casual leave (CalendarCheck) · Period leave (Flower2) · Mental health days (Sunrise) · Bereavement leave (CalendarOff) · Marriage leave (Gift) · Birthday leave (Cake) · Sabbatical (Plane) · Comp-off for extra days (CalendarClock) · Floating holidays (CalendarRange) · Unlimited leave (Infinity) · Volunteering leave (HandHelping) · Study and exam leave (BookOpen)
4. **Pay & bonus** (BadgeIndianRupee): Performance bonus (Trophy) · Annual bonus (Banknote) · Joining bonus (HandCoins) · Retention bonus (Medal) · Referral bonus (Megaphone) · Incentives and commission (Percent) · Overtime pay (Timer) · Annual increment (TrendingUp) · Spot awards (Award) · Profit sharing (Coins) · Night-shift allowance (Moon)
5. **Savings, stock & retirement** (PiggyBank): Stock options, ESOPs (ChartLine) · RSUs (ChartLine) · NPS contribution (PiggyBank) · Voluntary PF (PiggyBank) · Pension or superannuation (Landmark) · Retirement planning help (Route)
6. **Loans & money help** (HandCoins): Salary advance (Wallet) · Emergency loan (LifeBuoy) · Housing loan help (House) · Vehicle loan help (Car) · Tax and financial planning help (ReceiptIndianRupee)
7. **Allowances & reimbursements** (Receipt): Travel or fuel allowance (Fuel) · Mobile bill (Smartphone) · Internet allowance (Wifi) · Meal allowance or food coupons (Sandwich) · Leave travel allowance, LTA (Luggage) · Home-office setup allowance (Armchair) · Education reimbursement (GraduationCap) · Uniform provided (Shirt)
8. **Work style** (Laptop): Work from home days (House) · Hybrid work (Building) · Flexible hours (Clock) · 5-day week (CalendarCheck) · 4-day week (CalendarRange) · Core hours only (Timer) · No-meeting days (CalendarOff) · Workation (Plane) · Work from anywhere (Globe)
9. **Learning & growth** (GraduationCap): Training budget (BookOpenCheck) · Certification reimbursement (BadgeCheck) · Online course subscriptions (MonitorSmartphone) · Conferences and events (Presentation) · Mentorship (Lightbulb) · Leadership programme (Rocket) · Internal job moves (Route) · Learning days (CalendarDays) · Book allowance (BookOpen) · Higher studies support (GraduationCap) · Hackathons and innovation time (Code)
10. **Food** (Utensils): Free meals (UtensilsCrossed) · Subsidised canteen (Utensils) · Snacks and beverages (Coffee) · Tea and coffee pantry (CupSoda)
11. **Office amenities** (Sofa): Recreation room (Gamepad2) · Rest or nap room (BedSingle) · Gym at the office (Dumbbell) · Library (Library) · Music room (Music) · Prayer room (DoorOpen) · Laundry (WashingMachine) · Showers (ShowerHead) · Pet-friendly office (PawPrint) · Lactation room (Baby) · Air-conditioned office (AirVent) · Ergonomic furniture (Armchair) · Laptop provided (Laptop) · Second monitor (Monitor)
12. **Transport & facilities** (BusFront): Cab pick-up and drop (CarTaxiFront) · Shuttle or bus service (Bus) · Safe night drop for women (ShieldCheck) · Parking (SquareParking) · EV charging (PlugZap) · Power backup (Zap) · Accessible office: ramps, lifts (Accessibility) · Medical room and first aid (Hospital) · Near a metro station (MapPin)
13. **Stay & relocation** (Home): Accommodation provided (BedDouble) · Shared hostel or PG (Hotel) · Relocation assistance (Truck) · Joining travel paid (Luggage) · Help for a spouse's move (HeartHandshake)
14. **Statutory & legal** (Scale): Provident Fund, PF (Landmark) · ESI (ShieldCheck) · Gratuity (HandCoins) · Statutory bonus (Banknote) · Appointment letter and written contract (FileSignature) · Monthly salary slips (ReceiptIndianRupee) · Salary paid on a fixed date (CalendarCheck) · POSH-compliant workplace with an Internal Committee (ShieldCheck) · Grievance redressal (Flag) · Legal help for employees (Gavel) · Employee's compensation insurance for accidents at work (LifeBuoy) · Working hours and leave as the law requires (ScrollText)
15. **Culture & inclusion** (PartyPopper): Team outings and offsites (Tent) · Festival celebrations (PartyPopper) · Annual awards (Trophy) · Clubs and sports (Ticket) · Volunteering and CSR days (Sprout) · Diversity and inclusion programmes (Rainbow) · Women-friendly workplace (Venus) · Accessible workplace and assistive tools (Accessibility) · LGBTQ+ inclusive policies (Rainbow) · Returnship for people back after a break (Route) · Veteran-friendly hiring (Flag)

How each group maps to the owner's words: health (1), care (2), finances (4–7), legal (14), amenities (10, 11), facilities (12, 13), features (8, 15), benefits and perks (all).

The 123 suggestions in the current benefit list all land in an item (by name or another spelling) or are left to "add your own"; the build checks that.

## 4. The company's offer (company-wide)

**Editing:**

- The profile's Benefits step becomes a picker: the 15 groups as sections with their icons, every item a tick with its icon, an optional note per ticked item, "Add your own" in each group, and a search box over every item.
- The same picker in the employer onboarding wizard's Benefits step and in the staff company profile editor.
- Workplace policies stay as they are, on the same step.
- The old "Benefits & Perks" chips and "Perks by category" give way to the picker (D11). Anything already in them is folded in when the picker opens: each entry matched to an item by its spelling, else kept as the company's own item, so nothing typed is lost.

**Showing:**

- **Company page, Benefits tab:** a card per group with its icon, the items with theirs, and notes in small type; workplace policies after. A group with nothing ticked doesn't show.
- **Company page, overview:** "What they offer": up to 8 items across groups, the strongest first by a fixed order (health insurance, PF and ESI, cab, meals, accommodation…), and "See all benefits".
- **Super admin:** the company details card lists them by group; the staff editor edits them.
- **Company directory:** a "Benefits" filter (D6).

## 5. The job's offer (role-specific)

**Editing, in all three job forms** (post, employer edit, staff edit):

- The same picker, in the "Skills, Tags & More" step where Job Perks is now, titled "What this job offers".
- It starts with the company's own items marked "From your company profile", so an employer adds only what is special to the role (a night-shift allowance, accommodation at a plant, a joining bonus). Those company items aren't stored on the job twice.
- The tick boxes for accommodation and relocation assistance become the catalogue's "Accommodation provided" and "Relocation assistance" items, kept in step with the existing fields that search and filters read. Travel stays where it is: it's a requirement, not a benefit.
- "Benefits" (rich text) stays, renamed "Anything else about benefits", for what a list can't say.
- Work from home, hybrid and remote are the job's Work Mode already, so the job picker leaves those three items out.
- The Preview step shows the section as candidates will see it.

**Showing, on every job page** (candidate, public, employer, admin, super admin, and the job review page):

- "Benefits & perks": the job's own items with icons, then "Also at {Company}": the company-wide items not already listed, with "See {Company}'s benefits". Then "Anything else about benefits".
- **Never the company's items on a confidential job** (they'd name the company) **or on an agency's job for a client** (they'd be the agency's, not the client's).
- **Job cards:** up to 3 items as small icons with names, by the same fixed order (D5).
- **Compare jobs:** a "Benefits" row.
- **Job search:** a "Benefits" filter (D6), counting the job's items and the company's (where shown).
- **Structured data:** native jobs' `JobPosting` gets `jobBenefits` (the items' names); imported jobs carry no markup (by design).

## 6. The four new job fields

| Field                | Kind                                                              | In the forms                                 | On job pages                                                                                                             |
| -------------------- | ----------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Role                 | Short text, suggestions from the job-title list; optional         | Basics, after Job Title                      | In the facts block as "Role", with Industry Type, Department, Employment Type and Role Category                          |
| Job Summary          | Plain text, at most 600 characters, with a counter (D8); optional | Description step, first                      | At the top of the job's description, before everything else; the page's meta description and share text when it's filled |
| Key Technical Skills | Rich text; optional                                               | Description step, after Key Responsibilities | Its own section, under Required Skills' chips                                                                            |
| Preferred Skills     | Rich text; optional                                               | Description step, after Key Technical Skills | Its own section, under the Nice-to-Have Skills chips (renamed "Preferred Skills" on pages and in the form)               |

The job page's order becomes, as on the big Indian job sites: Job Summary → Job Description → Key Responsibilities → Key Technical Skills → Preferred Skills → Requirements → Benefits & perks → the facts block (Role, Industry Type, Department, Employment Type, Role Category, Education, Key Skills). The facts block renames its labels to those words ("Industry" → "Industry Type", "Job Type" → "Employment Type").

**Everywhere a job's fields go**, each new field goes too:

- the three forms and their Preview step, the job's completeness meter in the post form (Role, Summary and the two skills texts each count);
- duplicating a job, and saving or using a job template;
- the job pages listed in section 5, and the external jobs record editor for staff;
- rich-text cleaning (the job rich-text list), moderation (section 7) and the audit trail (automatic);
- the jobs search index (Role searched like the title, the Summary and the two texts like the description);
- the public API and webhooks' job payload.

**Imported jobs** (D7): descriptions from Indian job sites often carry these as labelled lines ("Role:", "Industry Type:", "Department:", "Employment Type:", "Role Category:", "Key Skills:"). The job-description reader (the career-stage work's) can read them into empty fields only, with the words they came from, under each source's field policy, as it reads degrees and notice periods now. It's database-only: no new fetching.

## 7. Moderation of every job text field

Every text a job holds is screened on posting and on every edit (employer, team and staff edits alike):

- title, description and requirements (screened now, at posting only);
- key responsibilities, benefits, interview process and walk-in instructions (never screened now);
- the new Summary, Role, Key Technical Skills and Preferred Skills;
- every item the employer added in their own words, and every note.

Same severity rules as today; an edit with prohibited terms is refused with the terms named, as a new post is.

## 8. Data

- **CompanyProfile.benefitItems** and **JobPost.benefitItems** (JSON lists): each `{ key, note? }` for a catalogue item, or `{ key: "custom", label, group, note? }` for the employer's own. At most 60 items; names up to 60 characters and notes up to 80. Keys are checked against the catalogue; unknown ones are refused.
- **JobPost.role**, **summary**, **keyTechnicalSkills**, **preferredSkillsText**: new optional columns.
- One additive migration, re-runnable; CD applies it.
- The old `benefits`, `structuredPerks` and `jobPerks` stay in the database (nothing is deleted). `jobPerks` keeps the items' names for API and webhook users.
- **Search:** jobs carry `benefitKeys` (the job's items, plus the company's where they show); companies carry theirs. Both indices rebuild themselves at deploy because their layout changes.
- **The catalogue** lives in one backend file (keys, names, groups, other spellings) and its frontend copy (with the icons), kept equal by a test, like the other shared lists.

## 9. Build order

1. **Moderation** of every job text field on post and edit (section 7): it protects everything after it.
2. **The catalogue and the data:** both copies, the test, the migration, checking in the API, search fields.
3. **The company's offer:** the picker (profile, onboarding, staff editor), the company page's Benefits tab and overview, the staff details card.
4. **The job's offer:** the picker in the three forms with the company's items marked, every job page, cards, compare, `jobBenefits`.
5. **The four job fields:** forms, pages, templates, duplicates, index, API, record editor.
6. **Filters** (D6).
7. **Reading imported jobs' labelled fields** (D7).

Each phase: tsc, scoped ESLint, Prettier on edited files, tests. Nothing is committed until the owner says so.

## 10. Decisions for the owner

| #   | Question                                                                                                                | My recommendation                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | The groups and items in section 3: keep, add or remove any?                                                             | Keep as listed; adding more later is a small change                                                                                                                                                  |
| D2  | May employers add their own items?                                                                                      | Yes, in any group, with the group's icon; staff can later add common ones to the catalogue                                                                                                           |
| D3  | A short note per item ("₹5 lakh cover")?                                                                                | Yes, up to 80 characters                                                                                                                                                                             |
| D4  | Show the company's items on its job pages?                                                                              | Yes, under "Also at {Company}", never on confidential or client jobs                                                                                                                                 |
| D5  | Up to 3 items on job cards?                                                                                             | Yes, by a fixed order of what candidates look for first                                                                                                                                              |
| D6  | A "Benefits" filter in job search, and in the company directory?                                                        | Yes for job search (a short list: health insurance, PF and ESI, cab, meals, accommodation, joining bonus…); the directory too                                                                        |
| D7  | Read imported jobs' labelled lines (Role, Industry Type, Department, Employment Type, Role Category) into empty fields? | Yes, as the description reader does now; and benefits only from a "Benefits"/"Perks"/"What we offer" part of the description, never elsewhere (an insurance sales job mentions insurance everywhere) |
| D8  | Job Summary: plain text or rich text, and how long?                                                                     | Plain text, at most 600 characters: it doubles as the meta description and share text                                                                                                                |
| D9  | Should Role feed the match engine (as another way to name the job's role)?                                              | Yes, as an alias beside the title; the score's rules stay the same                                                                                                                                   |
| D10 | Required, or optional?                                                                                                  | All optional; the post form's completeness meter counts them                                                                                                                                         |
| D11 | Replace the old Benefits & Perks chips and Job Perks with the picker?                                                   | Yes, folding in anything already typed (production has none)                                                                                                                                         |
| D12 | Let candidates mark the benefits that matter to them, to rank jobs?                                                     | Later, as its own piece                                                                                                                                                                              |
| D13 | Free or Premium?                                                                                                        | Free for employers and candidates alike                                                                                                                                                              |

**The owner's answer (28 Nov 2026):** "as for the decisions I would choose your recommendations for all 13 decisions except D12 - do that together as well". So D1–D11 and D13 as recommended, and D12 is built now too: candidates mark the benefits that matter to them, and jobs are ranked and marked by them (section 13). The owner also said: "start the implementation and do it all and nothing should left behind … without breaking or removing anything and without gap/loophole/problems".

## 11. Cost and limits

- No new scheduled jobs. Phase 7 uses the description reader's existing night walk (a rules-version bump) and fetches nothing: the second hosting suspension came from crawling, and crawling is never scaled here.
- No AI anywhere: the catalogue and its spellings are fixed patterns.
- Two index rebuilds at deploy (jobs and companies), automatic.
- No new WhatsApp or email templates.

## 12. Progress

- 28 Nov 2026: plan written; the owner approved it (section 10); building starts with phase 1 (moderation).
- 28 Nov 2026, backend done (not committed): phase 1 moderation (`services/job-moderation.ts`, every text and list, own items, notes and screening questions, on posting, on edits that touch them and on going live); the catalogue (`data/benefits-catalog.json`, 15 groups, 141 items, its frontend copy and shared test cases); migration `20261128130000_benefits_and_job_fields` (the five job columns, the company list, the candidate's list, the company search trigger watching the offer); API checks (`schemas/benefits.schema.ts`); `services/job-benefits.ts` keeping `jobPerks` and the accommodation and relocation switches in step, and `companyBenefitItems` on job pages (never confidential or client jobs); search (`benefitKeys`, Role searched as the title, the summary and both skills texts as the description, the Benefits filter and its counts, the company directory's, saved alerts and "My benefits"); webhooks and the API's job (`role`, `summary`, `benefits`); the match engine reads Role as the title (D9) and Premium's ranking leans to the candidate's benefits (D12); D7 in the description reader (rules version 2: labelled lines, benefits parts only); the external jobs record editor's new fields.
- 28 Nov 2026, frontend done (not committed): the picker (`components/benefits/`), the grouped display, chips and the job page section; the profile editor (employer and staff), the onboarding wizard, the company page's Benefits tab and "What they offer", the older company page, the staff company views; the three job forms (Role, Job Summary, Key Technical Skills, Preferred Skills in words, "What this job offers" with the company's items marked, the two tick boxes as items, "Anything else about benefits", previews, posting strength, templates and drafts); every job page (candidate, public, employer, admin, super admin, the review queue) with the new order and labels; cards (3 items, the summary as the snippet, "3 of your benefits"), compare, the job search's Benefits filter and "My benefits", the directory's filter, saved-search labels; the candidate's Preferences and staff details (D12); `jobBenefits` markup, the meta description and share text; the external jobs record editor and its reading table.
- 28 Nov 2026, checked: backend and frontend type checks clean; ESLint clean on every changed file; Prettier run; backend tests 114 suites (1,350 tests) around the changed areas pass, among them the new catalogue, offer, moderation, reader and ranking tests; frontend tests pass (the catalogue's shared cases, markup, the forms' payload and the share text). Not run: a build or dev server (by rule). At deploy: the migration (CD), the jobs and companies indices rebuild (their layout changed), and the description reader's night walk reads stored imported jobs again (rules version 2).

- 28 Nov 2026, audit against this plan and the first findings, gaps fixed:
  - The job picker marked the company's items only on hover: they now say "From your company profile" on the tile (phones too), and the company's own items (not the catalogue's) are listed in their group, marked.
  - The candidate's benefits (which can say maternity or fertility support) reached employers through the profile page and the applicants lists: never now. The applicants lists also carried the fields employers must never get (passport, home address and point, date of birth, marital status, category, hidden companies, parsed resume, notification settings, past pay, resume file links, and referees' contact while locked): withheld now, as the profile page always did (`candidate-visibility.ts` `withoutEmployerHiddenFields`).
  - A company's own benefit names and notes show on all its job pages: they're now screened on save like a job's words (`assertBenefitItemsClean`).
  - Every facts block says "Employment Type" (employer, admin and staff pages too, and the post form's preview); "See {Company}'s benefits" is on every job page that can link the company.
  - Cards: the compact card shows its 3 items; the homepage cards, the company page's and followed companies' job cards, and the related jobs carry the summary and the offer.
  - The API and webhooks' job carries the two skills texts too.
  - Candidate Premium's priorities card says the marked benefits count, with a link to Preferences.
  - "Key Skills:" lines: imported jobs' skills already come from the whole description through the skills dictionary, so no second reader was added.

## 13. The candidate's benefits (D12)

- Candidates mark the benefits that matter to them, from the same catalogue, in their profile's Preferences (and the staff editor): at most 10.
- Job cards and job pages say "3 of your benefits" with those items first; the job search's Benefits filter has "My benefits" to apply them at once.
- Ranking: where the candidate's list already orders jobs by their priorities (Candidate Premium's "Your priorities in every list"), their benefits become one more priority; the free lists mark them but keep their order. A job's benefits count the company's items where they show (section 5).
- Free (D13); staff see the candidate's list in the user details.
