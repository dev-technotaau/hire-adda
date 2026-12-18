# Stage 8: A multilingual platform

16 Dec 2026 · Part of the [intelligence programme](README.md) · **Planned, not built.**

- **Needs:**
  - Stage 0: Phase 0.7 (consent records, `GET` and `PUT /me/ai`, the notice versions), Phase 0.4 (the model gateway, for drafts and translations) and Phase 0.6 (switches and the AI console). This stage's data (appendix §1.14, migration M23) ships in R2 with Phase 0.7, because `PUT /me/ai` writes `UserAiSettings`.
  - One hard date: privacy notices and consent requests in English and the 22 languages of the Eighth Schedule before 13 May 2027 (Phases 8.1, 8.3, 8.4 and 8.5), which Stage 0 Phase 0.7 depends on.
  - Phase 8.2a's strings for a language come before any `voice.search` (R5) or `guide.<persona>` (R7) beta in that language.
  - Decisions: AI-D17 (with Kannada in wave 1 and the staff interface as wave 1b), AI-D20 (the place-name download), AI-D25 (what the notices say the legal hold keeps), AI-D26 (English lines under candidates' text), AI-D29 (the contact every notice names), and the SEO decision in Phase 8.8.
- **Releases** ([09-quality-operations.md](09-quality-operations.md) §9): M23 in R2; R4 (Kannada's help answers, with stage-2 Phase 2.7); the dated notices row before 13 May 2027 (Phase 8.1's consent picker, 8.3, 8.4's notice pages, 8.5's notices); R5 (Phase 8.2a's voice strings, Phase 8.6's place names in suggestions, Phase 8.7's English line under screening answers once AI-D26 allows, and Phase 8.9's coverage views); R6 (Phase 8.2a's Guide strings, Phase 8.1's language switch, Phase 8.2's first areas, then one or two areas per release); R8 ("Read in English" on candidates' profile text for employers, `translate.profiles`); R9 (Phase 8.7's "Read in" on public pages, and Phase 8.10); R10 (wave 1b); later, waves 2 and 3 and Phase 8.8.
- **People see:** the dashboards, menus, forms, emails and notices in their language; the public site's frame (menus, filters, job page labels, pricing, the help centre, sign-in and sign-up) in the language a visitor picks; the privacy notice and consent choices in any of 23 languages; place names in their script; job ads readable in their language on request; candidates' Indian-language answers with an English line for employers; staff screens in Hindi.
- **Size:** large (11 phases: 8.1 to 8.10 and 8.2a), done area by area.

## 1. What's multilingual before this stage

- Search understands every first-wave language and script from Stage 1 (R3), place names in sentences and in location boxes included (stage-1 Phase 1.6). From R5 the location boxes' typeahead also shows native-script places ("पुणे · Pune"; stage-3 Phase 3.6).
- Agents get answers in any language from Stage 2, and the guest help assistant answers in the visitor's language (Stage 2 Phase 2.7, R4).
- The Guide and voice answer in the person's language from Stages 5 and 6.
- Help answers exist in six languages today (English, Hindi, Bengali, Marathi, Tamil and Telugu); Kannada's come in R4 (§2).
- What remains is the interface itself (signed-in and public), the AI surfaces' fixed strings, notices, notifications, place names on display, and reading content in another language.

`languages-supported` is one of the six help answers that say untrue things today (stage-0 Phase 0.0 item 5): it says interface translations for Hindi, Tamil, Telugu, Bengali and Marathi are "rolling out … through 2026" and that matching understands queries in all major Indian languages; neither is true on 16 Dec 2026. Phase 0.0 corrects it with owner-approved text. Each wave of this stage updates it, in every help language, when the wave ships, and it never claims more than the evaluation sets show (Phase 8.9).

## 2. Languages (AI-D17)

| Wave    | Languages                                                                                                                    | Scope                                                                                                                                                           |
| ------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | English, Hindi, Kannada, Bengali, Marathi, Tamil, Telugu (the help languages plus Kannada), with mixed Hinglish and Tanglish | Search, AI answers and voice (Stages 1–6); the AI surfaces' strings (Phase 8.2a); the public interface and the candidate interface, then the employer interface |
| 1b      | Hindi for staff                                                                                                              | The staff interface (158 super-admin and 17 admin pages), after the employer screens, unless the owner declines                                                 |
| 2       | Gujarati, Malayalam, Punjabi, Odia                                                                                           | The same as wave 1, once reviewers are found                                                                                                                    |
| 3       | Urdu                                                                                                                         | After a right-to-left layout review                                                                                                                             |
| Notices | English and the 22 languages of the Eighth Schedule                                                                          | Privacy notices and consent requests only, before 13 May 2027 (Phase 8.5)                                                                                       |

- **Why Kannada is in wave 1:** in apna's study, 57% of users preferred a regional language for job search, and after English the most used were Hindi, then Kannada and Tamil. The study is from 2021, so Hire Adda's own place data re-checks it before wave 1 is fixed.
- **Hinglish and Tanglish** are ways people type and speak, not interface languages: search, voice and AI answers understand them, and people choose Hindi, Tamil or English for the interface.
- **The content behind each wave-1 language**, Kannada included, is planned with the language, not after it:
  - help answers: all 83 (`whatsapp-support-channel` included), approved by the owner. Kannada's ship in R4 with the guest help assistant (stage-2 Phase 2.7), before Phase 8.3's screen exists, so they are translated and owner-approved in code, as the five translations were; later changes to any language's answers go through Phase 8.3;
  - the interview-practice and skill-check banks (owner-approved, in Super Admin → Career Stage): each wave-1 language through Phase 8.3, with the owner's approval as the last step. Practice and skill checks open in a language only once its bank is approved there (stage-5 Phase 5.0, stage-4 Phase 4.7);
  - the AI surfaces' strings (Phase 8.2a), the lexicon's terms (Stage 1 Phase 1.5) and the notices (Phase 8.5);
  - evaluation sets for search, help, the Guide, the writers and voice (stage-1 Phase 1.0, stage-6 Phase 6.0, 09-quality §1.1);
  - its font (Phase 8.4) and its voice route: Sarvam's realtime model first and Deepgram's model on its India endpoint as the standby. Chrome's on-device recognition has no Kannada, so Kannada's last step is typing (stage-6 §2).
- **Staff** get every AI and search feature in their language from the stage that builds it: search by meaning in any language (Stage 7 Phase 7.1, through Stage 1), the copilot answering in the staff member's language (Stage 5's language rule), voice filters on staff tables in English, Hindi and Hinglish (stage-6 Phase 6.6b, R10, after Stage 7 Phase 7.1) and translations of customers' messages (Stage 7 Phase 7.6). The staff interface itself comes in Hindi as wave 1b, unless the owner declines it as part of AI-D17.
- **Guests and the public site:** the public shell (Phase 8.2) renders in the language a visitor picks, on the same addresses. Language addresses and `hreflang` are the separate SEO decision of Phase 8.8.
- **Messages from the backend** that screens show (toasts, validation errors) are translated by code for every audience (Phase 8.2).
- **Language detection:** the AI uses a detector of its own (`intelligence/language/detect.ts`, built in Stage 1 Phase 1.6). It imports the script tables of `utils/wa-language.ts` and adds per-word detection, Tanglish and Kannada word lists, and the Marathi–Hindi split through the lexicon. The shared `detectLanguage` is never changed in place, so WhatsApp routing and the free WhatsApp assistant keep today's behaviour; a golden test pins their answers (§6).

## 3. Phases

Each phase ends with its switch and release, gate, rollback, tests and size. Interface areas are switched one by one (`i18n.<area>`); the switches live in SystemConfig `ai.switches` with the rest ([09-quality-operations.md](09-quality-operations.md) §4).

### Phase 8.1: The language setting

- **Data** (appendix §1.14, M23, shipped in R2):
  - `User.locale VarChar(8)`: the interface language, which the notification service reads for emails, WhatsApp, SMS, in-app and push (Phase 8.5); null means English.
  - `UserAiSettings` (`userId`, `answerLocale`, `voiceLocale`, `voiceReplies`, `voiceFirst`, `proactiveHelp`, `simpleWords`, `meteredAllowance`, and the Guide's `creditAllowance` for new conversations): the AI's settings. `answerLocale` defaults to the interface language and `voiceLocale` to detecting the language.
  - Both are written by `PUT /api/v1/me/ai` (Stage 0 Phase 0.7; audited): `language.interface` goes to `User.locale`, the rest to `UserAiSettings`. `User.locale` is also set once at sign-up, from the guest's `ha_lang` cookie (below). The language part works for every signed-in person, whatever their AI switches, consents or age flag, because choosing a language isn't an AI feature. `GET /me/ai` reads both, so each preference has one home.
  - The UI preferences (`PUT /auth/me/ui-preferences`) keep only the sidebar; the language never goes there.
- **Guests:** a first-party cookie, `ha_lang`, holding only the language code (no personal data; one year), set only when the visitor picks a language. With no cookie the site renders in English exactly as today, so crawlers (which send no cookie) and shared links see today's pages. A one-time banner may offer the browser's language (read in the browser after load, from `navigator.languages`); it never switches by itself. When a guest signs up, by any sign-up path (§8), the cookie's language becomes `User.locale`. The Cookie Policy lists `ha_lang` as a strictly necessary preference cookie, set only by the visitor's choice, so `CONSENT_VERSION` doesn't move (as for stage-6's voice guest cookie).
- **A language switch** in the header, the public footer and Settings; the help pages' existing language picker joins it.
  - Which language the help pages show: a `/help?lang=` link shows that language and keeps working, without setting `ha_lang`; otherwise `User.locale` for signed-in people and `ha_lang` for guests; otherwise English. Help modals follow the interface language the same way.
  - The picker's stored choice today, `ha_faq_locale` in local storage (`hooks/use-faq-locale.ts`), is read once: it becomes `ha_lang` (or, signed in, `User.locale`) when neither is set, and is then removed.
- **The consent screen has its own language picker,** with English and all 22 Eighth Schedule languages, whatever the interface language (Phase 8.5). The choice is recorded with each consent (`UserConsent.locale`, M8).
- **`html lang`,** fixed to "en" in `layout.tsx` today, follows the language the page renders in. The root layout already reads `headers()`, so pages render per request and the first paint is already in the right language; `dir` stays `ltr` on `html` (Phase 8.4).
- **Website:** `frontend/src/i18n/` reads the language on the server (signed in: `User.locale` from the session; guests: the cookie), so server and client render the same text and hydration matches.
- **Switch and release:** the data in R2 (M23); the switch control with the first translated areas (`i18n.shells` and `i18n.public`, R6); the consent picker in the dated notices row.
- **Gate:** with no cookie and no `User.locale`, every public page renders byte for byte as today (§6).
- **Rollback:** the area switches turn off; the stored preference stays.
- **Tests:** §6.
- **Size:** small.

### Phase 8.2a: AI surfaces first

- **Why first:** the Guide's cards, status lines, lock reasons and capability labels, and the mic's messages, are fixed text, not model text (a card's summary comes only from its tool's template). Without translated fixed text a Tamil answer would sit inside English controls, or builders would ship unreviewed machine strings. So these strings are approved before any language's beta.
- **The library spike** that Phase 8.2 needs runs here first: `next-intl`, or a small in-house `t()` on `@formatjs/intl`, tried with the React Compiler on, in server and client components, with ICU plurals and numbers. Every later area uses its result.
- **Catalogues:** `frontend/src/messages/<locale>/{voice,assist,capabilities,field-help}.json`:
  - `voice`: the mic and its states, live words and chips, "type instead", "This filter can only be set by hand", locked-chip reasons, the voice notice's screen text (the notice itself is a notice text, Phase 8.5), the spoken "Computer voice:" prefix, the alert labels shown after a voice search, and the guest help panel's labels, which get the mic in the same release (until then, from R4, that panel shows marked English labels while it answers in the visitor's language). Later releases add the eight "Speak your profile" questions and the flow's screen text (stage-6 Phase 6.5b, approved per language before R6) and the staff-table status labels, in English and Hindi only, because Phase 6.6b serves English, Hindi and Hinglish (stage-6 Phase 6.6b, R10);
  - `assist`: the Guide panel, confirmation-card templates, router status lines, lock reasons, undo and renew texts, error and limit messages;
  - `capabilities`: each capability's label and description (Stage 5 Phase 5.2's tree);
  - `field-help`: the field-help registry (Stage 5 Phase 5.8).
- **Before the language switch:** until Phase 8.1's switch arrives in R6, R5's `voice` strings follow the person's voice language (the mic shows it, and a tap changes it; stage-6 Phase 6.2), and the guest help panel's labels follow the language the visitor asks in. A language whose keys aren't all approved shows the marked English labels.
- **Message codes:** tool templates, lock reasons and router status lines reach the browser as a code with parameters, and the browser renders them from the catalogue in the person's language. A test fails if a template has no code.
- **How they're made:** the reasoning lane drafts them with the glossary (staff budget); native reviewers approve them for hi, kn, bn, mr, ta and te in the Translations screen (Phase 8.3).
- **The rule:** no `voice.search` or `guide.<persona>` beta in a language until its strings are approved. A language whose keys aren't all approved shows English labels, marked as English (`lang="en"` on those elements, for screen readers), while answers stay in the person's language. CI lists the missing keys per language and area.
- **Switches by language:** a switch and its beta name the languages they are on for (`locales`, appendix §5.3). `flagFor` compares them with the language the person sees: for `i18n.*` the interface language (`User.locale`, or `ha_lang` for guests; before R6, the voice language for `i18n.voice`, as above), and for `guide.<persona>` and `voice.*` the answer or voice language. The console refuses a language whose Phase 8.2a keys aren't all approved.
- **Needs:** Phase 8.3's Translations screen and glossary, and M23.
- **Switch and release:** `i18n.voice` in R5, before each language's `voice.search` beta; `i18n.assist` (with capabilities and field help) in R6, approved before R7's betas.
- **Gate:** every key of the area approved in that language; the pseudo-locale run clean on the panel, cards and chips; a native reviewer's sign-off on screenshots.
- **Rollback:** the area's switch shows the marked English labels again.
- **Tests:** §6.
- **Size:** medium.

### Phase 8.2: Translating the interface

- **Library:** the one Phase 8.2a chose.
- **No change to addresses** for signed-in screens or the public shell: the language comes from the preference or the guest's cookie, not the URL.
- **Areas, in this order,** each with its own switch (`i18n.<area>`):
  1. `shells`: the signed-in frame (header, sidebar, command palette, footer, account menus);
  2. `public`: the public shell: the public header and footer, search filters and chips, job and company page labels (never the members' own text), pricing, the help centre's interface, sign-in and sign-up, the safety check page (stage-2 Phase 2.10), and the guest help and voice strings from Phase 8.2a. It renders in the guest's chosen language on the same addresses (Phase 8.1); crawlers get English, so SEO is unchanged;
  3. `candidate_onboarding`: candidate onboarding and the profile;
  4. `candidate_search`: job search and applications, with the match breakdown labels of stage-3 Phase 3.7;
  5. `candidate_dashboard`: the dashboard and plans;
  6. `employer_onboarding`: employer onboarding and job posting;
  7. `employer_applicants`: applicants and the CV search;
  8. `employer_team_billing`: team and billing;
  9. `vendor`: the vendor screens;
  10. wave 1b: `staff_shells` and the busiest staff screens, then `staff` for the rest.
- **Strings move out of components** into catalogues (`frontend/src/messages/<locale>/<area>.json`); a lint rule flags new hard-coded strings in converted areas; missing keys fall back to English, never to a key name.
- **Approved strings reach the website** through an export: `npm run i18n:export` downloads each area's approved strings from `GET /api/v1/super-admin/ai/translations/export?area=&locale=` (a staff token with `ai.translations.review`) and writes them to `frontend/src/messages/`, committed with the code. One file per language and area keeps each page's download to the areas it shows. Strings are part of the build, so a page never waits on a live call; CI fails when a released area misses a key in a released language, or an approved string's placeholders differ from the English.
- **Backend messages by code:** every message the backend sends for a screen to show (toasts, validation errors, refusals) carries a stable code beside today's English text, and the catalogue translates it by that code, falling back to the English text. Errors that already carry a code (such as `TEAM_PERMISSION_DENIED`) keep it.
- **Never translated:** members' own text (job ads, company pages, profiles, reviews, posts), which is Phase 8.7's "Read in", on request; and ids, URLs, slugs, enum values and data.
- **States and layout:** every converted screen is checked in each language at 320 px and at 200% zoom, with its loading, empty and error states; numbers, dates and plurals come from ICU (Phase 8.4).
- **Switch and release:** `i18n.shells` and `i18n.public` in R6; then one or two areas per release, in the order above; wave 1b in R10.
- **Gate (per area):** every key approved in the language; the pseudo-locale run clean on every converted screen; screenshots reviewed by a native speaker; axe clean; for `public`, the no-cookie byte-for-byte test.
- **Rollback:** the area's switch (English again).
- **Tests:** §6.
- **Size:** very large (spread over many releases).

### Phase 8.3: How translations are made

- **Glossary** (`GlossaryTerm`, appendix §1.14): product words (Hire Adda is never translated; "Guide", "credits" and plan names as the owner decides), role and skill names from the lexicon, legal terms from reviewed sources.
- **Drafts** by the reasoning lane (on the staff budget) with the glossary and the string's context (where it's shown, its length limit), then **review by native speakers** in a super-admin "Translations" screen (`/super-admin/ai/translations`: side by side, comments, approve). Only approved strings ship.
- **Translation memory** (`TranslationEntry`: key, area, locale, text, `sourceHash`, status, origin, reviewer): `area` is one of the catalogue areas of Phases 8.2a and 8.2 (`voice`, `assist`, `capabilities`, `field-help`, `shells`, `public`, `candidate_onboarding` and the rest, to `staff`), or `notifications` or `help`. Approved strings are reused, and a changed English string (a new `sourceHash`) marks its translations stale, for review again.
- **Routes** (appendix §2.10; the staff chain `protect`, `restrictTo(ADMIN, SUPER_ADMIN)`, `requireMfaEnabled`, `trackAdminActivity` and `requirePermission('ai.translations.review')`):
  - `GET /api/v1/super-admin/ai/translations?area=&locale=&status=`;
  - `POST /api/v1/super-admin/ai/translations/draft` (drafts an area's missing keys in a language, on the staff budget);
  - `PUT /api/v1/super-admin/ai/translations/:id` (edit), `POST /api/v1/super-admin/ai/translations/:id/approve` (one string) and `POST /api/v1/super-admin/ai/translations/approve` (a batch of at most 200 ids), each approval audited `TRANSLATION_APPROVED`;
  - `GET /api/v1/super-admin/ai/translations/export?area=&locale=` (Phase 8.2);
  - `GET` and `PUT /api/v1/super-admin/ai/glossary` (audited `GLOSSARY_TERM_UPDATED`);
  - `GET /api/v1/super-admin/ai/notices`, `POST /api/v1/super-admin/ai/notices` (a new notice version, waiting for approval) and `POST /api/v1/super-admin/ai/notices/:id/approve` (audited `AI_NOTICE_TEXT_APPROVED`), which also needs `ai.manage`, because the owner approves notices last (Phase 8.5).
- **Notice texts** go through the same flow (`NoticeText`: purpose, locale, version, `textHash`, `approvedAt`), with the owner's approval as the last step, before 13 May 2027.
- **Content banks:** the interview-practice and skill-check banks, the help answers (after Kannada's first set, §2) and the eight "Speak your profile" questions (stage-6 Phase 6.5b; a language offers that flow only once its questions are approved, before R6) go through this flow per wave-1 language (§2).
- **When:** the screen, the glossary and the memory are built with the dated notices row, early in 2027 at the latest, and in R5 if R5 comes first, because Phase 8.2a's voice strings need them.
- **Reviewers:** native speakers the owner arranges, or a vendor, working as staff accounts that hold `ai.translations.review` only.
- **Checks:** a pseudo-locale (longer text, accented letters) on every converted screen for overflow; screenshots per language in review.
- **Switch and release:** none (staff tooling behind `ai.translations.review`); the dated notices row, or R5 if earlier.
- **Gate:** only a reviewer holding the permission can approve; a machine draft that breaks the glossary or drops a placeholder can't be approved; every approval is audited; a notice needs the owner's approval as well.
- **Rollback:** a string goes back to review, and its area shows English for it.
- **Tests:** §6.
- **Size:** medium (tooling), then ongoing.

### Phase 8.4: Formats and fonts

- Numbers in the Indian system (lakh, crore) where the interface shows amounts, dates and plurals by locale (ICU), ₹ formatting as today.
- **Fonts:** Noto Sans for each wave's script, through `next/font` (Google Fonts downloaded at build time in CI, never by the server; committed OFL files where a font isn't offered there), subset, `font-display: swap`, and loaded only for the active language (`preload: false` for the rest). Inter stays for Latin text.
- **Layout:** line heights and button widths tested per script (Indic scripts need taller lines); right-to-left for the whole interface comes before Urdu (wave 3).
- **The notice pages come first.** Before 13 May 2027 the consent screen and the privacy notice need every notice language's script, including scripts outside the waves, and right-to-left text, ahead of wave 3's full layout review:

| Language                                                         | Script                                                                | Font                                                           | Direction                                  |
| ---------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------ |
| English                                                          | Latin                                                                 | Inter (as today)                                               | left to right                              |
| Assamese, Bengali                                                | Bengali–Assamese                                                      | Noto Sans Bengali                                              | left to right                              |
| Hindi, Marathi, Nepali, Konkani, Maithili, Dogri, Bodo, Sanskrit | Devanagari                                                            | Noto Sans Devanagari                                           | left to right                              |
| Gujarati                                                         | Gujarati                                                              | Noto Sans Gujarati                                             | left to right                              |
| Punjabi                                                          | Gurmukhi                                                              | Noto Sans Gurmukhi                                             | left to right                              |
| Odia                                                             | Odia                                                                  | Noto Sans Oriya                                                | left to right                              |
| Tamil, Telugu, Kannada, Malayalam                                | each its own                                                          | Noto Sans Tamil, Telugu, Kannada, Malayalam                    | left to right                              |
| Santali                                                          | Ol Chiki                                                              | Noto Sans Ol Chiki                                             | left to right                              |
| Manipuri                                                         | Meetei Mayek and Bengali (both, unless counsel says one is enough)    | Noto Sans Meetei Mayek and Noto Sans Bengali                   | left to right                              |
| Urdu                                                             | Perso-Arabic (Nastaliq)                                               | Noto Nastaliq Urdu                                             | right to left                              |
| Kashmiri                                                         | Perso-Arabic                                                          | Noto Nastaliq Urdu (Noto Naskh Arabic for any letter it lacks) | right to left                              |
| Sindhi                                                           | Perso-Arabic and Devanagari (both, unless counsel says one is enough) | Noto Naskh Arabic and Noto Sans Devanagari                     | right to left for the Perso-Arabic version |

- **Two scripts:** Manipuri and Sindhi are each written in two scripts in India. Until counsel says one is enough, each gets a notice version in both scripts, picked by script on the consent screen, with BCP 47 tags that fit `NoticeText.locale` (`mni-Mtei` and `mni-Beng`, `sd-Arab` and `sd-Deva`). This is part of the owner's decision AI-D17 (README §5).
- **Right-to-left without flipping the app:**
  - `dir="rtl"` and `lang` go on the notice's container only, never on `html`, so nothing else on the page flips;
  - the notice components use Tailwind v4's logical utilities (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) and the `rtl:` variant, never left or right;
  - English words inside right-to-left text (Hire Adda, Sarvam AI, Amazon Bedrock) go in `<bdi>`, and email addresses and URLs in `dir="ltr"` spans, so they read the right way round;
  - digits are Western digits in every notice, unless counsel says otherwise.
- **Switch and release:** the notice fonts and right-to-left in the dated notices row; each wave's fonts with its first area (`i18n.<area>`).
- **Gate:** every notice language renders with no missing glyph and reads correctly, checked by screenshot, axe and a native reviewer's sign-off.
- **Rollback:** a notice language without an approved, rendered version isn't offered; the consent screen keeps the others.
- **Tests:** §6.
- **Size:** small-medium.

### Phase 8.5: Notices in the person's language

- **Privacy notices and consent requests (a hard date).** DPDP Act s.5(3) and s.6(3) give each person the option to read the notice and the consent request in English or any language of the Eighth Schedule: Assamese, Bengali, Bodo, Dogri, Gujarati, Hindi, Kannada, Kashmiri, Konkani, Maithili, Malayalam, Manipuri, Marathi, Nepali, Odia, Punjabi, Sanskrit, Santali, Sindhi, Tamil, Telugu and Urdu. These duties start on 13 May 2027.
  - The texts are ready in English and all 22 languages before then. The six help languages and Kannada come first; the rest are machine-drafted and checked by a native reviewer (Phase 8.3), then approved by the owner.
  - Each language is its own notice version, stored as a `NoticeText` with its text hash, so a consent record shows exactly what the person read (Stage 0 Phase 0.7; 02-security §8.3 and §8.4).
  - The consent screen's language picker offers all 23 (Phase 8.1). A notice language the interface doesn't have yet shows the notice in that language and the rest of the screen in English.
  - Every notice names the grievance officer and DPO contact (AI-D29) and says what the legal hold keeps (AI-D25).
  - An open question for counsel: whether the IT Rules also require the privacy policy and the user agreement in the user's chosen Eighth Schedule language (the compliance review pointed to r.3(1)(a) as amended in 2022). If they do, the policy pages come forward (Phase 8.8).
- **Which language a message goes in:** the notification service reads `User.locale` (Phase 8.1) and sends the approved variant in that language, else English.
- **Email:** each template in the registry gains language variants; approved strings are exported to the backend's template catalogues (`backend/src/templates/email/messages/<locale>.json`, committed like the website's); the preview registry shows each language; the subject rule (never override `subject:`) holds per language.
- **WhatsApp:** each language variant of a template is a new Meta template submission (staff action, Meta's approval); until approved, the English template is sent.
- **SMS:** language variants need DLT registration (pending with the owner); until then, English.
- **In-app and push:** from the catalogue, by message code.
- **Switch and release:** notices in the dated notices row; channel variants with `i18n.notifications`, from R8, after the candidate areas (09-quality §9).
- **Gate:** each notice approved by the owner, with its version and text hash stored; each channel variant approved (Meta for WhatsApp, DLT for SMS) before it sends.
- **Rollback:** the English template; a notice language without an approved version isn't offered.
- **Tests:** §6.
- **Size:** medium (plus the 22 notice translations, and Meta and DLT approvals outside the code).

### Phase 8.6: Places in Indian scripts

- **Where the names come from:** state, district and city labels in each wave's scripts from Wikidata (CC0). They are fetched once, with the owner's OK (AI-D20), on a developer machine, never from the server; reviewed; and committed as a data file. Stage 1 Phase 1.5 seeds the lexicon from the same file. The deploy-time seed job reads only that file, so nothing is fetched from the VPS (the Hostinger rule).
- **Search**, location boxes included, finds native place names from R3 (the lexicon, stage-1 Phase 1.6 item 12); from R5 the location boxes' typeahead shows them ("पुणे · Pune", stage-3 Phase 3.6).
- **Display:** this phase adds the labels to the places data as code (like the pincodes), so place pages' labels, chips and filters show the native name beside the English one wherever the interface is in that language.
- URLs and ids stay English.
- Villages and localities without labels use ICU transliteration for matching only, never displayed as if official.
- **Switch and release:** `suggest.concepts` (stage-3 Phase 3.6) for suggestions, in R5; the display with each area's `i18n.<area>`.
- **Gate:** a native reviewer checks every state and district label of each wave language before it's used.
- **Rollback:** the switches; the English names never changed.
- **Tests:** §6.
- **Size:** medium.

### Phase 8.7: Reading content in your language

- **"Read in हिन्दी"** (or the person's language) on job pages, company pages, vendor pages and help answers: a translation by the fast lane, cached per record version and language, labelled "Machine translation", with the original one tap away. Route: `GET /api/v1/translate/:kind/:id?to=` (kinds `job`, `company`, `vendor`, `help`; `optionalAuth`, `translateLimiter`, `validate`; appendix §2.11).
- **Candidate text an employer may already read** (English lines; they need AI-D26's answer):
  - **Screening answers:** `ScreeningAnswer.answerEn` (appendix §1.10), a labelled machine translation made once at submit by the fast lane, inside the free pool, when the AI's own detector (§2) says the answer isn't in English. It shows under the original, marked "Machine translation". Typed and spoken answers (stage-6 Phase 6.5a) get it the same way. Switch `translate.answers`, from R5 with spoken screening answers.
  - **Profiles:** "Read in English" shows Stage 1's English pivot (`pivot_en`), with no new model call, and never an anonymous profile's identity fields. Profile views read it from the candidate document's `<field>_en` fields (`bio_en`, `experienceText_en`) in OpenSearch `_source`, which the field registry lists under `fields.source`. It comes with the employer's applicant views (stage-5 Phase 5.7b, R8), under its own switch, `translate.profiles`.
  - Both are gated by the reader's `fields.source` from the policy compiler, given only to employers who may already read the original, and never cached across companies. The candidate's notice names this use (02-security §8.2), under the `ai-employer-summaries` consent; until AI-D26 is answered, employers see the original only.
- **Free for everyone, with fair use,** because it's about access, not an outcome: 10 new translations a day per person (`TRANSLATION_DAILY_LIMIT`, counted per IST day in the queue Redis), and a translation already cached for that record version and language doesn't count. Signed-in people's translations come from the free pool and guests' from the guest pool; at a pool's cap, the original text shows (03-monetization §8).
- **Employers can turn it off** for their jobs: `JobPost.machineTranslation` (default true, M23) with a toggle on the job form; then the route answers 403 `TRANSLATION_OFF`.
- **Translated text is never indexed** as a new page and never sent to agents as the original.
- **Website:** the "Read in" control under the content, with the original one tap away; a loading line, an error that keeps the original, and the daily-limit message. The translation carries its `lang`.
- **Switches and release:** `translate.content` ("Read in" on public pages), R9: staff, then on; `translate.answers` (the English line under screening answers), R5, once AI-D26 allows; `translate.profiles` ("Read in English" on profiles), R8 with stage-5 Phase 5.7b, once AI-D26 allows and only while Stage 1's `englishPivots` is on.
- **Gate:** the fast lane's translations pass the "Writers and coaches" rubric for translations in each wave-1 language (09-quality §1.3); the limits and the job opt-out hold.
- **Rollback:** the switch; originals were never changed.
- **Tests:** §6.
- **Size:** medium.

### Phase 8.8: Public pages in Indian languages (an SEO decision, later)

- This phase is only about language addresses: translated public pages at their own addresses (`/hi/...`) with `hreflang` alternates, per-language sitemaps, the robots and legal lists, Markdown copies and agent passages per language. The public shell on today's addresses is Phase 8.2's `public` area.
- Risks: thin or duplicate pages, legal wording in policies, maintenance.
- **Decision for the owner when Stages 1–6 are live** (part of AI-D17); not planned in detail until then. If counsel finds the IT Rules require it (Phase 8.5), the privacy policy and the Terms come forward on their own, ahead of the rest.
- **Switch and release:** none until the owner decides (09-quality §9, "Later"); the decision names its switch.
- **Gate:** set with the decision. At the least, today's English addresses still render byte for byte (§6 "No cookie, no change"), and every new address is on both robots lists and the legal list before it is linked.
- **Rollback:** set with the decision. Today's English addresses never change, so taking the language addresses down leaves today's site as it is.
- **Tests:** set with the decision; §6's "No cookie, no change", fonts and accessibility runs apply to every language address.
- **Size:** set with the decision.

### Phase 8.9: Language coverage and quality

- The console shows, per language: searches and zero results, voice accuracy (from corrections), Guide helpfulness, missing interface strings per area, the translation review backlog, which notice languages are approved, and "Read in" use, cache hits and failures.
- Each language's evaluation sets (search, help, the Guide, the writers, voice; 09-quality §1.1) run before a language is called supported for a feature.
- The `languages-supported` help answer is updated in every help language whenever a wave or feature ships, and never claims more than the evaluation sets show.
- **Switch and release:** none; from R5, with the first languages for voice.
- **Gate:** none of its own; it feeds the others.
- **Rollback:** nothing to roll back: the console views only read counters, and a wrong `languages-supported` answer is corrected through the usual help-answer review.
- **Tests:** §6 "Catalogue completeness" and "Notices" feed the console's counts; 09-quality §1.1's per-language sets decide "supported".
- **Size:** small.

### Phase 8.10: Plain language and accessibility

- A "simple words" setting (`UserAiSettings.simpleWords`: shorter sentences, fewer options) for the Guide and key screens, tied to voice-first mode (stage-6 Phase 6.8).
- Reading-level checks on translated onboarding strings.
- **Switch and release:** with voice-first mode, R9.
- **Gate:** the reading-level check passes on the converted onboarding areas.
- **Rollback:** the setting is off by default.
- **Tests:** §6 "Accessibility" with simple words on and off; the reading-level check on the converted onboarding strings.
- **Size:** small.

## 4. Integrity rules

1. English stays the source and the fallback; a missing translation never breaks a screen, and an English fallback is marked as English.
2. Only reviewed translations ship; machine translations of content are labelled and never indexed.
3. Notice channels never send an unapproved template.
4. Ids, URLs and data stay language-neutral.
5. From 13 May 2027 the consent screen offers English and all 22 Eighth Schedule languages, each an approved notice version with its own text hash.
6. With no language chosen, every page is exactly today's.
7. No `voice.search` or `guide.<persona>` beta in a language before its fixed strings are approved.
8. The shared `detectLanguage` never changes; the AI has its own detector.
9. Nothing is fetched from the server for this stage: place names and fonts come at build or from committed files.

## 5. Problems to expect

| Problem                                         | Handling                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Hundreds of screens to convert                  | Area by area, the public shell and candidates first; a lint rule stops new hard-coded strings in converted areas                            |
| Finding native reviewers                        | The owner arranges them or a vendor; the glossary reduces their work                                                                        |
| 22 notice languages before 13 May 2027          | Start early in 2027; machine drafts plus one native reviewer per language; the six help languages and Kannada first; tracked in the console |
| Scripts and right-to-left text before wave 3    | Fonts and right-to-left for the notice and consent pages only, on their own container, ahead of the full layout review                      |
| The Guide or voice ships with English controls  | Phase 8.2a's strings come first; no beta in a language without them; unapproved keys show marked English                                    |
| A cookie-based language confuses search engines | No cookie means today's English page; language addresses are Phase 8.8's decision                                                           |
| Kannada voice has no on-device path             | Sarvam first, Deepgram's India endpoint as the standby, then typing                                                                         |
| Font weight on slow phones                      | Subsets per script, loaded only when used                                                                                                   |
| WhatsApp and SMS approvals lag                  | English until approved; tracked in the console                                                                                              |
| A detector change re-routes WhatsApp chats      | The AI's detector is separate; a golden test pins `detectLanguage`                                                                          |
| An employer reads a wrong machine translation   | Labelled "Machine translation", the original one tap away; never used for any decision by the platform                                      |

## 6. Tests

- **Catalogue completeness:** CI lists missing keys per language and area; a released area with a missing key in a released language fails; a key name never shows (English fallback, marked).
- **English fallback:** with each area's switch off, and with a key removed, the screen shows today's English.
- **Pseudo-locale overflow:** every converted screen at 320 px and 200% zoom with the pseudo-locale (longer text, accented letters) has no clipped or overlapping text.
- **No cookie, no change:** a public page rendered with no cookie and no `User.locale` matches today's output byte for byte, and hydration matches in every language.
- **Language setting:** each sign-up path turns `ha_lang` into `User.locale`; a `/help?lang=` link shows its language without setting `ha_lang`; `ha_faq_locale` is read once, carried over only when nothing else is set, and removed.
- **Message codes:** every tool template, lock reason and router status line has a code; every backend message a screen shows has a code.
- **Notices:** each language's notice version stores its text hash; a consent records the version and hash of the language the person read; the consent screen offers only approved languages; the owner's approval is required.
- **Right-to-left:** per-language screenshot snapshots of the Urdu, Kashmiri and Sindhi notices; `dir` never on `html`; English words and addresses read in order; axe clean; a native reviewer's sign-off recorded.
- **Fonts:** every notice language renders with no missing glyph (a glyph-coverage check on the notice texts); only the active language's font loads.
- **Email variants:** the preview registry renders each template in each approved language; the subject rule holds per language; WhatsApp and SMS send English until their variants are approved.
- **Translate:** the 10-a-day limit, cached translations not counted, the guest and free pools at their caps showing the original, `TRANSLATION_OFF` for a job with the toggle off, never indexed, never sent to agents.
- **English lines:** `answerEn` made only when the AI's detector says the answer isn't English; the reader's `fields.source` gates it; anonymous profiles get none; no cache across companies; nothing before AI-D26's answer; switching `translate.answers` off removes the line and nothing else.
- **Language detection:** `detectLanguage` and the WhatsApp assistant's scorer return today's outputs on the cases in `services/__tests__/whatsapp-assist.service.test.ts` plus a Tanglish sample.
- **Places:** the seed job reads only the committed file and opens no network connection; "पुणे" finds Pune in every first-wave script's test.
- **The 8.2a rule:** a `voice.search` or `guide.<persona>` beta can't target a language whose strings aren't approved (the console refuses it).
- **Accessibility:** axe and keyboard runs on converted screens in each language; screen readers announce `lang` changes; the language switch works by keyboard.

## 7. Monitoring, rollout and cost

- **Metrics:** `i18n_missing_keys{locale, area}`, `translate_requests_total{kind, outcome}`, `translate_cache_hits_total`, `answer_en_total{outcome}`, and the review backlog per language (Phase 8.9).
- **Alerts** (`app-alerts.yaml`, with runbook rows in 09-quality §5): `NoticeTranslationsDue` (daily from 1 Apr 2027 while any Eighth Schedule notice language lacks an approved version) and `TranslateErrorsHigh` (more than 5% of "Read in" calls failing over an hour).
- **Switches:** `i18n.<area>` for each area of Phases 8.2 and 8.2a, `i18n.notifications`, `translate.content`, `translate.answers` and `translate.profiles`, all in 01-architecture §10 and appendix §5.4.
- **Cost:** drafts of interface strings on the staff budget; "Read in" and English lines on the free and guest pools, capped at 10 new translations a day per person; fonts are static files; capacity in 09-quality §6.1.

## 8. Files

**New:** `frontend/src/messages/<locale>/…`, the i18n setup (`frontend/src/i18n/…`), the Translations screen and its routes, the glossary, the notice texts per language and version, the place labels data file, `backend/src/templates/email/messages/<locale>.json`, the content translation route (`/api/v1/translate/:kind/:id`), the `npm run i18n:export` script, `components/i18n/` (the language switch, the guest banner, the marked-English wrapper).

**Changed:** converted components (staff areas in wave 1b), email templates (language variants), the notification service (language selection from `User.locale`), the places data and lexicon, the help page language picker (joins the global setting; `hooks/use-faq-locale.ts` reads `ha_faq_locale` once), the sign-up paths that create an account (email sign-up in `services/auth.service.ts`, `controllers/firebase-auth.controller.ts`, Google and LinkedIn through `config/passport.ts`, and `services/company-claim.service.ts`: `ha_lang` into `User.locale`), the Cookie Policy (`ha_lang`), the help answers (`frontend/src/data/faqs/`: Kannada, and the `languages-supported` answer), the consent screen (its language picker), backend error responses (message codes), `layout.tsx` (the `lang` attribute; `dir` only on notice containers), `PUT /me/ai` (the interface language into `User.locale`), the job form (the "Read in" opt-out), Prisma (M23: `User.locale`, `UserAiSettings`, `JobPost.machineTranslation`, `TranslationEntry`, `GlossaryTerm`, `NoticeText`; `ScreeningAnswer.answerEn`).

## 9. Done means

- Before 13 May 2027: privacy notices and consent requests in English and all 22 Eighth Schedule languages, approved, versioned and selectable on the consent screen, right-to-left ones included.
- The Guide's and voice's fixed strings are approved in every wave-1 language before that language's beta.
- Wave 1 languages, Kannada included: the public shell, the candidate interface, then the employer interface, fully translated and reviewed; notices in those languages where channels allow; place names in their scripts; content readable on request; English lines under candidates' answers for employers.
- Wave 1b: the staff interface in Hindi, unless the owner declined it.

## Sources

- DPDP Act 2023, s.5(3) and s.6(3) (notice and consent in English or any Eighth Schedule language): [MeitY](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf); DPDP Rules 2025, G.S.R. 846(E), whose notice and consent duties start on 13 May 2027: [MeitY](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf)
- apna's language study (2021): [India Education Diary](https://indiaeducationdiary.in/?p=216811); [Business Standard](https://business-standard.com/article/companies/57-indians-prefer-using-regional-languages-for-job-search-apna-com-study-121120101216_1.html)
- Speech languages: [Deepgram models and languages](https://developers.deepgram.com/docs/models-languages-overview); [Sarvam streaming speech-to-text](https://docs.sarvam.ai/api-reference-docs/speech-to-text/apis/streaming)
- Fonts and right-to-left: [Noto fonts](https://fonts.google.com/noto); [Tailwind CSS logical properties and the `rtl` variant](https://tailwindcss.com/docs/hover-focus-and-other-states#rtl-support); [`<bdi>`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/bdi)
- Code read for this file (16 Dec 2026): `frontend/src/data/faqs/faqs.*.ts` (six languages, 83 answers in English; the `languages-supported` answer), `frontend/src/app/super-admin/` and `frontend/src/app/admin/` (158 and 17 pages), `frontend/src/app/layout.tsx` (`html lang="en"`, Inter only, `headers()` read per request), `backend/src/schemas/auth.schema.ts` (UI preferences hold only the sidebar), `backend/src/utils/wa-language.ts`, `frontend/src/hooks/use-faq-locale.ts` (`?lang=`, then `ha_faq_locale` in local storage).
