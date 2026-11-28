# Resume Builder: plan and design record

25 Nov 2026. Built in the same change as this document. Extended 26 Nov 2026: five more Premium templates, everything on the profile accounted for, long profiles, and locked previews sent as pictures (see "26 November" below).

## What changed, in one paragraph

The resume generator had five near-identical templates, one free, and no candidate control beyond two checkboxes. It is now a **Resume Builder**: a full-screen page (`/candidate/resume-builder`) with a design panel beside a live preview of the candidate's own resume.

- **Templates:** 15, rebuilt from scratch. Two are free and thirteen need Premium, each with a distinct layout and typeface.
- **Fonts:** bundled web fonts, embedded in the PDF.
- **Designs:** controls for colour, fonts, spacing, page, photo, contact details, sections and single entries. They are saved as versions: one on free, five on Premium.
- **Premium:** free candidates can try every Premium option in the preview, marked "Premium preview". Making the PDF needs Premium, or one click to switch back to free options.
- **Plan feature:** "AI Resume Premium" is renamed "Premium Resume Builder", because the builder is not AI. Its plan feature, comparison table, upgrade modal, promos, auth-page offerings and FAQs now describe what it gives.

## Research (summarised)

Two research passes on 25 Nov 2026: competitor controls, and template design with PDF/ATS testing on our Chromium.

**What every serious builder has**

- A live preview.
- Accent colours and a choice of fonts.
- Spacing presets.
- Sections shown, hidden, reordered and renamed.
- Photo on or off, and A4 or US Letter.
- Several resumes, usually paid.

**Worth copying**

- **Try before you buy** (Novorésumé): apply Pro items in the editor, then swap them for free ones at download.
- **Fit to one page.**
- **Hide single entries** for each resume (Teal).
- **Contrast guards on colour.**
- **Undo** and **autosave**.

**What users hate**

- Paywalled or watermarked downloads after building.
- Download caps.
- Lost work.
- Two-column layouts that scramble in ATSs.

**ATS and PDF facts, from tests of Chrome 146 with four text extractors**

- Floats are written first and positioned text last, so neither is used for text.
- Ligatures come out as single characters ("ﬁ"), so they are switched off.
- Inter's tabular-figure feature turns digits into private-use characters, so it is never enabled.
- Variable fonts and faked bold become Type 3 fonts, 4–7× the size, so only static font files are used, with `font-synthesis: none`.
- Letter-spacing above 0.08em extracts as "E X P E R I E N C E", so capitals are spaced at 0.06em at most.
- Left date gutters and tables are read out of order, so neither is used.
- Two columns read correctly when the main column comes first in the PDF's text.

## Free and Premium

|                                                                | Free                           | Premium                                              |
| -------------------------------------------------------------- | ------------------------------ | ---------------------------------------------------- |
| Templates                                                      | Classic, Slate                 | All 15                                               |
| Live preview of their own resume                               | Yes                            | Yes                                                  |
| Colours                                                        | 8                              | 16, or any colour (with a readable shade worked out) |
| Font pairings                                                  | 3 (Inter, Source Sans, Source) | All 9                                                |
| Text size, spacing, page size, date style                      | Yes                            | Yes                                                  |
| Photo on/off and shape; icons; how links print                 | Yes                            | Yes                                                  |
| Contact details and links shown or hidden                      | Yes                            | Yes                                                  |
| Sections shown, hidden, reordered, renamed                     | Yes                            | Yes                                                  |
| Availability, personal details, career break, declaration      | Yes                            | Yes                                                  |
| Second email and phone, pronouns, full postal address          | Yes                            | Yes                                                  |
| Length: Full, Focused, Brief or One page (always one page)     | Yes                            | Yes                                                  |
| Page numbers on a longer resume                                | Yes                            | Yes                                                  |
| Fine-tuned margins, line height, section gaps                  | Try                            | Yes                                                  |
| Skill bars and dots (where the template doesn't use them)      | Try                            | Yes                                                  |
| Sidebar side; moving sections between columns                  | Try                            | Yes                                                  |
| Hiding single entries; a title line and summary for one resume | Try                            | Yes                                                  |
| Saved versions                                                 | 1 (kept extras: default only)  | 5                                                    |
| PDF and plain-text downloads                                   | Unlimited, no watermark        | Unlimited                                            |

"Try" means it shows in the preview with a "Premium preview" mark (as a picture, never HTML), and the PDF is refused (402) until the candidate upgrades or clicks "Use free options".

Privacy controls (what shows) are never paid for.

**When Premium ends.** Nothing is deleted.

- **Premium choices:** a design keeps its Premium choices and shows them as "Premium preview".
- **Versions:** the candidate keeps every version, but only the default makes PDFs and plain text. The others are marked Premium. Making one of them the default moves that.
- **Plain text:** without Premium it never applies Premium-only choices (hidden entries, a title or summary for one resume), so the text download is not a way round them.

## The fifteen templates

Each has its own layout, typeface pairing, heading style and signature detail. ATS tier is measured: **A** reads in order in every extractor; **B** has a date or label that one extractor detaches; **C** has two columns.

| Template       | Tier | For                                     | Layout and signature                                                                                                           | Fonts                          |
| -------------- | ---- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| Classic (free) | A    | Any role; government, banking, freshers | One column; serif name over a "ledger" double rule; ruled capital headings                                                     | Source Serif 4 + Source Sans 3 |
| Slate (free)   | A    | IT, analytics, operations, early career | One column; headings capped by an accent bar; skills as tags; optional photo                                                   | Inter                          |
| Executive      | B    | Directors and VPs, consulting, law      | Centred; capital name; headings between hairlines; italic dates                                                                | EB Garamond                    |
| Modern         | C    | Product, marketing, HR                  | Tinted rail down every page (photo, skill bars, languages); name and contact head the main column                              | Manrope                        |
| Minimal        | B    | Design, architecture, product           | Swiss grid; oversized name; numbered labels in their own column                                                                | Inter                          |
| Tech           | A    | Software, data, DevOps                  | Monospace layer for contact, dates and stacks; skills first                                                                    | IBM Plex Sans + Mono           |
| Horizon        | A    | Sales, customer success, marketing      | Colour band to the paper's edge; at-a-glance strip                                                                             | Poppins + Inter                |
| Duo            | C    | Hospitality, aviation, front office     | Deep-colour sidebar with portrait and skill dots; serif main column                                                            | Source Serif 4                 |
| Campus         | A    | Freshers, placements                    | Dense one-pager; tinted heading bars; education first                                                                          | Source Sans 3                  |
| Studio         | B    | Design, media, marketing                | Large display name; italic headings; framed portfolio strip                                                                    | Playfair Display + Inter       |
| Chronicle      | A    | Steady growth, team leads, operations   | A timeline: a spine from the header's rule, a ring per section, a node per role (filled: current), dates in pills              | Manrope                        |
| Scholar        | B    | Academia, research, PhD, teaching       | Academic CV: centred serif masthead over a double rule; education and publications first; numbered citations [1], [P1]         | Source Serif 4                 |
| Metro          | B    | Product, tech, startups                 | Cards: a profile card with contact chips, at-a-glance tiles, pill headings, role cards with an accent edge, tiles two to a row | Poppins + Inter                |
| Vertex         | C    | Consulting, finance, managers           | Editorial two columns with no colour band: split masthead, ruled section labels, a narrow column for education and skills      | IBM Plex Sans                  |
| Prestige       | A    | CXOs, directors, board roles            | A deep band with the name in spaced capitals and a fine rule; a line of key facts; the summary set as a quotation              | Playfair Display + Inter       |

**Smart defaults on every template**

- **Someone starting out** (no roles, or internships only): education and projects come before experience, the summary is headed "Career Objective", and experience is headed "Internships".
- **Promotions:** roles in a row at one employer are grouped under it.

**Fonts.** Nine OFL-licensed families (Fontsource) are bundled twice, as about 70 static `.woff2` files of 1.5 MB:

- `backend/src/assets/fonts/resume`, embedded in the PDF as data URIs;
- `frontend/public/resume-fonts`, which the preview loads from the site.

A size factor per family keeps x-heights even when a candidate swaps fonts. Liberation stays the fallback.

## Architecture

**Templates are code, not database rows.**

- They are HTML and CSS that run in the PDF renderer, so they get review and tests like any code. A row a super-admin could edit could break every candidate's resume or inject markup.
- What candidates choose is data, in `ResumeDesign`.
- A template is a layout file (`templates/resume/<id>.hbs`). Sections are shared partials (`templates/resume/partials/rs-*.hbs`), so every template prints the same content.

**Backend modules (all under `backend/src`)**

| Module                                     | Job                                                                                                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config/resume-templates.ts`               | The registry: tier, layout, fonts, photo, dates placement, ATS tier, default order and headings, sidebar sections                                                                   |
| `services/resume-design.ts`                | The design settings, `normalizeDesign` (reads anything a client sends), `premiumFeaturesUsed`, `withoutPremiumFeatures`                                                             |
| `services/resume-view.ts`                  | Content formatting, and `buildResumeView` (design applied: date style, order, columns, headings, hidden entries, contact, photo, declaration); `resumeOutline` for the Sections tab |
| `services/resume-styles.ts`                | Design tokens as CSS, the `@page` rule, shared PDF-safe rules, the locked-preview mark                                                                                              |
| `services/resume-fonts.ts`                 | Families, pairings and `@font-face` (preview URLs or PDF data URIs)                                                                                                                 |
| `services/resume-theme.ts`                 | Palette, and colours from one accent (a text-safe ink at 4.5:1, on-accent, tints)                                                                                                   |
| `services/resume-photo.ts`                 | Profile photo as a data URI: our image hosts only, face-cropped, cached 30 minutes                                                                                                  |
| `services/resume-render.ts`                | Handlebars, with no database or environment: what tests and scripts render too                                                                                                      |
| `services/resume-generator.service.ts`     | PDF rendering and the Premium check; pictures of locked designs and samples                                                                                                         |
| `services/resume-raster.ts`                | Pictures of resumes (WebP, drawn in the shared Chromium): its own one-at-a-time queue, a per-candidate allowance, a small cache                                                     |
| `services/resume-page-numbers.ts`          | Page numbers on a longer PDF: a footer PDF in the template's font, laid over each page with pdf-lib                                                                                 |
| `services/resume-design.service.ts`        | `ResumeDesign` CRUD with limits                                                                                                                                                     |
| `services/resume-builder.service.ts`       | Loading inputs and making and recording a PDF                                                                                                                                       |
| `services/resume-text.ts`                  | Plain text in the design's order and headings                                                                                                                                       |
| `controllers/resume-builder.controller.ts` | The routes                                                                                                                                                                          |

**Data**

- `ResumeDesign` (migration `20261125120000_resume_designs`):
  - fields: `userId`, `name`, `templateId`, `settings` (JSON), `isDefault`, `lastGeneratedAt`;
  - the default is made on first use, from the template the candidate last generated with.
- The same migration renames the plan feature's label and description and the plan summary, only where they are still the seeded text. The key `feature.candidate_ai_resume_premium` is unchanged, so entitlements are unaffected.

**Routes (`/api/v1/candidates/me/resume/…`)**

| Method and path           | What                                                                                                                                                      | Guard                                                                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET builder`             | Catalogue, plan, versions, readiness, profile text                                                                                                        | Candidate                                                                                                                                                             |
| `POST preview`            | The resume in a design (and the version, `designId`), its Premium choices, the outline: HTML, or `image` (a picture) for a Premium design without Premium | 120/min; pictures 20/min and 400/day per candidate; audit-exempt (renders only); records a "template tried" insight once per 10 min (not for the profile page's card) |
| `POST gallery`            | The resume in all 15 templates; without Premium, each Premium template's sample as a picture (`sample: true`)                                             | 20/min; audit-exempt                                                                                                                                                  |
| `GET designs`             | List                                                                                                                                                      | Candidate                                                                                                                                                             |
| `POST designs`            | Create; 402 beyond one without Premium, 409 beyond five                                                                                                   | 90/min; audited `RESUME_DESIGN_CREATE`                                                                                                                                |
| `PUT designs/:id`         | Autosave, rename, make default                                                                                                                            | 90/min; audit-exempt (cosmetic, a moment after each change)                                                                                                           |
| `DELETE designs/:id`      | Delete; the last one stays                                                                                                                                | 90/min; audited `RESUME_DESIGN_DELETE`                                                                                                                                |
| `GET designs/:id/text`    | Plain-text download (without Premium: Premium-only choices left out; a kept extra version refused)                                                        | 120/min                                                                                                                                                               |
| `POST generate`           | The PDF from a version, saved as the generated resume                                                                                                     | 20 per 10 min; audited `RESUME_GENERATE`; 402 with `details.premiumFeatures`                                                                                          |
| `GET generate` (existing) | Kept for old clients; the template's defaults                                                                                                             | 20 per 10 min                                                                                                                                                         |

**PDF rendering**

- It reuses the invoices' shared Chromium, which no longer starts twice under concurrent first use.
- At most 2 PDFs render at once per server; others wait up to 30 seconds, then get 503 `RESUME_BUSY`.
- The page loads nothing: fonts and photo are inline, every request is aborted, and the template's CSP forbids scripts.
- The template sets the paper size and margins with `@page`. Bleed templates (Modern, Horizon, Duo) use margin 0 with padding cloned onto each page, because Chromium clips negative margins.

**Frontend**

- **Page:** `app/candidate/resume-builder` (`fitScreen`: the panel and preview scroll on their own).
  - **Layout:** two panes from 1280 px. Below that, beside the dashboard's sidebar, it switches between Design and Preview.
  - **Fresh data:** the builder's data is fetched fresh on every visit, never from a cache, so an older copy can't be saved over newer changes.
  - **Undo:** a slider drag or a typed line counts as one undo step.
- **Components** (`components/candidate/resume-builder`):
  - `ResumeBuilder`: state, autosave, undo and redo, versions, generate;
  - the Template, Design, Sections and Details tabs;
  - `LivePreview`: two frames swap so it never flashes, with page-break marks and a page count;
  - `ColorControl`, `FontControl`, `VersionMenu`, the dialogs;
  - `ResumeDesignCard` on the profile's Resume page.
- **Entry points:** the sidebar ("Resume Builder"), the dashboard tile, and the profile's Resume page. The profile's Generate now uses the default design.
- **Replaced:**
  - `ResumeTemplatePicker`, with its hard-coded schematic thumbnails, by the builder's gallery (real renders of the candidate's resume or the sample).
  - `ResumeTemplatePreviewModal` by `TemplateSampleModal`: any template's sample in full, from each gallery card.

**Insights.** Each generated PDF records its design (`options.design`, no free text). `/super-admin/resume-insights` gains "Design choices": fonts, colours, spacing, photo and Letter share, and the Premium options used.

## Security and abuse

- Everything a client sends goes through `normalizeDesign`: enums, clamped numbers, capped one-line text, keys by pattern, and colours as `#rrggbb` only.
- Handlebars escapes every value. Triple braces are used only for the fixed icon SVGs and the CSS built from validated values.
- Photos are fetched only from Cloudinary and our R2 host over https, with no redirects, size and time limits, and are re-encoded by sharp.
- **A Premium design never reaches a candidate without Premium as HTML** (since 26 Nov 2026). Before, the locked preview was HTML under a mark that hid it from printing, and anyone with developer tools could copy it, take the mark off and print it. Now:
  - the live preview of a locked design is a picture of the candidate's resume (WebP) with the mark drawn in;
  - the gallery and the template samples show each Premium template's sample as a picture;
  - free templates, and everything for Premium candidates, stay HTML (nothing to protect there);
  - the PDF the platform makes and stores always needed Premium for Premium choices.
- Rate limits cover preview, saving and generating. Generating is also queued per server, because each PDF is a Chromium page.
- **Pictures cost CPU, and the server comes first** (measured: a sample card about 0.25 s of one core, a whole resume 0.6 to 1.1 s; Chromium runs inside the backend pod, which also answers the API and is capped at 2 cores):
  - one at a time per server, in a queue of their own (the PDF queue never waits on them), 15 s at most in line;
  - at most 20 a minute per server, for everyone;
  - none while the machine is busy: its 1-minute load above 60% of its cores, other pods' work included;
  - 10 a minute and 200 a day per candidate; a one-page search counts as 4;
  - a picture the candidate stopped waiting for (they changed the design again) is skipped before it starts;
  - the same HTML is drawn once (a 24 MB cache, 15 minutes; samples kept until the next deploy);
  - a resume's picture shows its first four pages (the PDF has them all), drawn at 1.1 times;
  - the builder asks for a picture less eagerly (650 ms after the last change, not 260).
  - **When there's no room**, the builder keeps the last picture and shows "Preview paused". Free designs (HTML) never wait on any of this.
  - **The gallery never draws the candidate's own resume in Premium templates** for a candidate without Premium: it shows each template's sample (drawn once per server). Personal cards measured 3 s of CPU per visit, a risk the VPS can't take.
- **PDFs** also refuse to start while the machine's load is above 90% of its cores ("try again in a minute"), on top of the 2-at-a-time queue.
- **What a candidate hides stays hidden everywhere:**
  - A hidden section never resurfaces in Horizon's at-a-glance strip or the "years of experience" line.
  - With the location hidden, the declaration names no place unless one is typed.
- **Contact rows:** templates that separate contact items with a mark show them in rows of at most three, so a mark never starts a line.
- **The candidate's data export (GDPR)** includes their saved designs.

## 26 November: more templates, everything on the profile, long profiles

**Everything on the profile, accounted for.** Every field of `CandidateProfile` either prints, prints when the candidate turns it on, or never prints:

|                                           | Fields                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Always (unless hidden)                    | Name, email, phone (or the account's mobile), location, headline, links (now with the video resume), summary, experience (with department; the current role takes the profile's industry and department), education, skills and levels, tools, certifications, projects, publications, patents, awards, volunteering, memberships, courses and test scores (with what they were part of), languages, interests and hobbies |
| With "Availability" (on by default)       | Notice period, available from, looking for work, preferred locations, relocation, job types, work modes, preferred shift, travel                                                                                                                                                                                                                                                                                           |
| With "Personal details" (off by default)  | Date of birth, gender, marital status, nationality, hometown, driving licence, own vehicle, a valid passport ("Valid till Mar 2031", never its number), veteran status                                                                                                                                                                                                                                                     |
| Off unless turned on, each its own switch | Second email, second phone, pronouns, the full postal address in place of the city, the career break (its kind and reason)                                                                                                                                                                                                                                                                                                 |
| Never                                     | Salaries, reservation category, disability, the passport number, references (other people's details), work status ("unemployed" helps no one), blocked companies, match priorities and coordinates                                                                                                                                                                                                                         |

The builder offers each switch only when the profile has that detail.

**Long profiles.** A profile with many roles, degrees, projects and certificates used to print all of it, as written, over as many pages as it took.

- **Length** (Design tab, free), how much prints:
  - _Full_: everything, as written;
  - _Focused_: the 3 most recent roles in full, earlier ones as title, employer and dates; Class 10 and 12 on a line each; write-ups for the first 4 projects;
  - _Brief_: the 2 most recent roles with their first 3 points (the description cut to whole sentences); the rest on a line; Class 10 and 12 left off once there is a degree (kept for someone starting out); write-ups for the first 2 projects; no descriptions on the shorter lists.
- Nothing is reordered or deleted from the profile. Hiding sections stays free, and hiding single entries stays Premium.
- **One page** (free, the fourth Length): always one page, whatever the profile. A fixed ladder of 20 steps, each giving a little more:
  1. Spacing first: compact, then small text, then margins, lines and gaps a little tighter than compact.
  2. Content after that, least read first: interests; older roles on a line; courses, memberships (and test scores, unless starting out); volunteering and personal details; shorter descriptions; the ends of long lists; the availability; older roles; whole sections.
  - Education keeps the highest qualifications, not the newest (a master's stays over a later certificate).
  - Someone starting out keeps their education, projects and test scores longest.
  - The builder measures and searches the steps (a binary search; a design changed a little needs one or two tries) and saves the step with the design, so the PDF prints exactly what the preview showed. Steps are laid out off screen, so the preview changes once.
  - A Premium design shown as a picture is searched on the server, in the picture queue, in the same request.
  - The PDF checks the page count again and takes a later step if the profile has grown since; the version keeps it.
  - The panel says what it changed ("6 oldest roles left out", "Left out: Courses & Training, Memberships"), or that even the last step runs over.
  - "Fit to 1 page" in the Spacing panel now switches to One page. It used to tighten spacing with Premium fine-tuning, so it was Premium; it is free now, and the plan copy says so.
- Tested: the 16-year profile with every optional part on fits one page in all 15 templates (at steps 16 to 20); the PDF at that step has exactly one page in every template; and every step is at most as long as the one before in every template.
- **A hint** appears when the resume runs past two pages.
- **Page numbers** (free, on by default): a longer PDF gets "Page 1 of 3" on the first page and "Name · Page 2 of 3" on the rest, in the template's font, on the main column's side.
- **Page breaks:** a heading can no longer be split from its own text, and an entry with no write-up no longer pulls the entries after it onto the next page. Before, a run of one-line entries moved as a block and could leave half a page empty.

Tested with a 16-year profile: 8 roles, 6 education entries, 6 projects, 6 certifications, 4 publications, 2 patents, every optional part on. In every template, Full ran to 4 to 7 pages and Brief to 3 to 6. The two-column templates carry their sidebars onto later pages with the rail unbroken.

**Every page and component, on every device (26 Nov, rendered).** The builder (every tab, One page, a locked Premium design, the phone's preview), the profile page's card, the sample window, the dialogs, the auth page's offering and the plan comparison were rendered from the real components. A local gallery used the site's own Tailwind CSS and fonts, and answered the network calls from backend-made fixtures. Each was checked in Chrome at 280, 360, 390, 768, 1024, 1280 and 1440 px, with and without Premium, and with the phone or computer set to dark mode. The site has one theme, light; its `dark:` classes never apply. The checks: sideways scrolling, anything past the screen's edge, cut-off text, WCAG AA contrast and tap targets under 24 px. 156 renders.

- No page scrolled sideways, and nothing ran past the screen at any width.
- Fixed:
  - Free, New and Premium badges, page-break labels and Premium crowns under 4.5:1 (3:1 for icons);
  - the "Learn more" link and badge on the auth page's offering cards (green and amber, shared with the employer auth page);
  - sliders and the fine-tune toggle under 24 px tall;
  - the dialogs' close button squeezed by a long title on 280 px phones (the shared Modal).
- Left as designed: at 280 px the builder's tabs scroll sideways (the shared Tabs).

## The resume checkup

The readiness lists (errors, warnings and suggestions, shown as rows of red, amber and blue chips on the profile page, and a red banner in the builder) became one checkup: `backend/src/services/resume-checkup.ts`, shown by `ResumeCheckup.tsx`. Every old check is still there, and more were added.

**Logic: it reads the resume as it prints** (`resumeDataFromProfile`), not the profile's raw fields. The old lists got these wrong:

- Skills with a level, or IT skills alone, didn't count as skills, so the PDF was refused although the resume printed them.
- A city and state didn't count as a location; a current role didn't count as a headline; a GitHub link didn't count as a portfolio; languages without a level didn't count.
- An education entry saved half-filled counted as education, though it printed nothing.
- Freshers were told to "Add work experience" and sent to an Experience section their profile page hides.

**Three levels**, each check saying why it matters and opening the field that puts it right (`?section=…&focus=<field id>`; the profile page now puts the cursor in the field):

- _Needed for your PDF_: name, email, phone, education, skills. Unchanged; the server refuses the PDF without them and now names what's missing (`RESUME_NOT_READY`, `details.missing`).
- _Recommended_: headline, summary (and one under 20 words), city, jobs with dates (a job with no end date prints as "Present") and a description, five or more skills. Freshers get projects and passing years instead of jobs.
- _Optional extras_: LinkedIn; a GitHub, portfolio or website, worded by the kind of work; certifications, projects, languages, awards; a result with a number; passing years.
- A check that waits on another (a job's dates wait on a job) stays out of sight until that one is done.

**With a design**, the checks follow that resume: its own headline and summary count, and a section, contact detail, link or entry it leaves off isn't asked for. The profile page uses the default design (the one its Generate prints); the builder gets the checkup with every preview. The required checks never change with the design.

**Strength.** A score gives each level a fixed share (required 50, recommended 35, optional 15), split evenly between its checks, so freshers and experienced candidates reach each strength the same way. _Getting there_ is below 65, _Good_ from 65, _Strong_ from 80, _Excellent_ from 90; _Not ready yet_ while the PDF can't be made. The page shows the name and a four-step meter, not a percentage, beside the profile's own completeness percentage. "2 more steps to Strong" counts the next open checks that reach the next strength.

**UI**

- The profile page's Generate section: the strength, then the next steps. These are everything the PDF needs, else the three most useful checks. "See all" groups every check by level: open ones as rows, done ones as a short ticked list.
- The builder: a Checkup button in the header (the strength at a glance) opens the same checkup in a dialog. When the PDF can't be made, a calm notice names what's missing, in place of the red banner. A step saves the design and opens the profile.
- One amber mark for what the PDF needs, green ticks for what's done, neutral for the rest; no rows of coloured chips.

The old `errors`, `warnings` and `suggestions` stay in the response for anything that still reads them. Tested in `resume-checkup.test.ts` (23 tests) and `ResumeCheckup.test.tsx`.

## Gaps closed after the audit (26 November)

**Each version keeps its own PDF.** `ResumeDesign.generatedUrl` and `generatedHash` hold it (migration `20261126130000_resume_design_pdfs`: two nullable columns; the current generated resume goes to the version that made it last). Before, every PDF replaced the one generated resume, and when that was the profile resume, a PDF of any version became what employers got.

- Now the profile resume moves to a new PDF only when it was that same version's earlier PDF.
- Choosing a version's PDF as the profile resume is explicit: the builder's "Use as my profile resume", or the profile page's list (`POST /me/resume/use-generated { designId }`).
- A PDF can be removed on its own (`DELETE /me/resume/designs/:id/pdf`).
- Deleting a version deletes its PDF too, unless it is the profile resume or was sent with an application.
- `CandidateProfile.generatedResumeUrl` stays as the latest PDF of any version, for older pages and staff tools.

**Out of date, said.** A PDF's fingerprint is a hash of the resume as it lays out in that version's design, plus the design itself, with the declaration's date pinned. When the version's fingerprint now differs, its PDF is out of date: the profile or the design changed since.

- Profile page, every section: a notice when the profile resume is an out-of-date PDF, with Update PDF (made again; employers get the new one).
- The Active card says which version the PDF came from.
- "Your resume PDFs" lists each version's PDF: up to date or not, which one is the profile resume, and Use, Update, Preview, Download, Remove (`GET /me/resume/pdfs`).
- Builder: a "PDF out of date" mark beside the version name, kept current by every preview.

**Saving on the way out.** A change made in the second before leaving the builder (the back arrow, the menu, Back) was lost: the save's timer went with the page. It is saved on the way out now, after any save already in flight, and a failure says so.

**One watched Chromium** (`backend/src/utils/shared-browser.ts`) for resume PDFs and pictures, invoices and Word files shown as PDFs:

- A tab loads nothing from the network except what the job allows: invoices may load their two Google Fonts hosts, everything else only data: URIs. Before, the Word converter launched its own Chromium per file with the network open.
- Restarted when it crashes, when it stops answering (a tab timed out and it didn't answer a 5-second check: killed), and after 300 tabs or 6 hours. A recycled browser finishes its open tabs first, for up to 3 minutes.
- Metrics: `pdf_jobs_total{kind,outcome}` (ok, failed, timeout, busy), `pdf_job_seconds`, `pdf_queue_waiting`, `chromium_tabs_open`, `chromium_restarts_total{reason}`.
- Alerts (`hire-adda.pdf` in `infra/k8s/monitoring/alerting-rules/app-alerts.yaml`; runbook entries): PdfJobsFailing, PdfBusyRefusals, ChromiumRestartsHigh, ChromiumTabsStuck. These rules are applied by hand: `kubectl apply -f infra/k8s/monitoring/alerting-rules/app-alerts.yaml`.

**Indian scripts in PDFs.** The backend image installs `fonts-noto-core` (about 12 MB to download, 43 MB on disk): static Regular and Bold Noto fonts for Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi, Odia, Sinhala, and Urdu and Arabic. Chromium falls back to them per character, so text in those scripts prints instead of boxes. The resume fonts themselves are still Latin only.

**Removed:** `GET /me/resume/generate`, the profile page's older Generate. It made a PDF in a template's defaults, with `?personal=true` for personal details, and replaced the saved resume. A GET that changes the resume can be set off by a link from another site, because the sign-in cookies (SameSite=Lax) go with a top-level GET through the site's proxy. Nothing called it.

**Account deletion** deletes the account's resume files first: the profile resume, the generated one, the other resumes, each version's PDF and the copies its applications were sent with. A file left refuses the deletion, as verification files already did (`deleteResumeFilesOf`).

## Verified, and not

**Verified locally**

- Backend and frontend `tsc`.
- Scoped ESLint (no new warnings).
- Backend: thirteen Jest suites, 186 tests, run with transpile-only ts-jest (types come from `tsc`):
  - `resume-long-profiles.test.ts` (26 Nov): every profile field, the switches, the detail levels, One page (each step shorter, the highest education kept, the notes), the page-number footers;
  - the new `resume-design.test.ts`, which caught and fixed a section-order bug;
  - the existing resume tests, every template included;
  - audit route coverage and the registry;
  - resume files and file retention.
- Frontend: the builder's design rules (`design-utils.test.ts`, 7 tests). They agree with the server's on Premium choices and "switch to free".
- Every template rendered to PDF with:
  - a full profile, a fresher and a sparse one;
  - a customised design: plum, Garamond, compact, rounded photo, link labels.
- Each PDF checked by eye and by text extraction (pypdf and `pdftotext`): main text first, no ligatures, no private-use characters, no Type 3 fonts, 80–105 KB.
- 26 Nov: all 15 templates rendered with the sample, a sparse profile and the 16-year profile at each detail level, page numbers stamped. Pictures were drawn through the real module and timed.

**Not verified here**

- The pages in a running browser. No dev server or build was run, per the team's practice.
- The migration against a database. CD applies it.

## Later, not in this change

- Cover letters in the same design.
- A share link: not until résumé files stop being public URLs (R2).
- DOCX export.
- Tailoring a version to a job description with keyword matching.
- Regional-language headings.
