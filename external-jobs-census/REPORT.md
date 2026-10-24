# External jobs census (task 0.14)

Run from the owner's PC, 2026-10-21 to 2026-10-22. "Fresh" means first posted within 45 days (§4.0 `maxAgeDays`). Every request identified itself as `HireAddaBot/1.0 (+https://hireadda.in/bot)`, honoured robots.txt and was paced per host.

## Verdict

BELOW THRESHOLD: Phase 1 sources reach 167 fresh India jobs against 5,000 without Workable (not re-measured; the full read of 6 Oct 2026 counted 3,103 India jobs from 284 companies, 1,129 posted within 60 days). With Greenhouse and the R6 feeds (Phase 2) the total is 603. On 22 Oct 2026 the owner removed the go-live threshold; the plan otherwise stands (scope §4.7).

## India jobs by source

| Source            | Route | Phase | Boards checked | Boards found | With India jobs | India jobs | Fresh (≤45 d) | Undated | Employers seen on careers pages | Gate                                                                                                                                                                                                 |
| ----------------- | ----- | ----- | -------------: | -----------: | --------------: | ---------: | ------------: | ------: | ------------------------------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WORKABLE          | R1    | 1     |              0 |            0 |               0 |          0 |             0 |       0 |                               6 | Public careers API; notice and opt-out first. Not re-measured: the feed read did not complete (the full read of 6 Oct 2026 counted 3,103 India jobs from 284 companies, 1,129 posted within 60 days) |
| LEVER             | R1    | 1     |             62 |           56 |              12 |        334 |           125 |       0 |                              23 | Public careers API; notice and opt-out first                                                                                                                                                         |
| ASHBY             | R1    | 1     |            140 |          139 |              19 |        104 |            42 |       0 |                              44 | Public careers API; notice and opt-out first                                                                                                                                                         |
| SMARTRECRUITERS   | R1→R2 | —     |             14 |            0 |               0 |          0 |             0 |       0 |                              15 | API robots.txt admits only LinkedInBot: partner programme needed                                                                                                                                     |
| GREENHOUSE        | R1    | 2     |            237 |          236 |              54 |        945 |           436 |       0 |                              66 | Ask Greenhouse first (§4.5)                                                                                                                                                                          |
| WORKDAY           | R1    | 3     |            289 |          255 |              98 |      2,508 |             0 |   2,508 |                             234 | Sitemap + JSON-LD only, employer consent and counsel (D7)                                                                                                                                            |
| PERSONIO          | R6    | 2     |             32 |           32 |               0 |          0 |             0 |       0 |                               1 | D20: R1 restrictions                                                                                                                                                                                 |
| BREEZY            | R6    | 2     |            132 |          132 |               1 |          2 |             0 |       0 |                               3 | D20: R1 restrictions                                                                                                                                                                                 |
| BAMBOOHR          | R6    | 2     |              3 |            0 |               0 |          0 |             0 |       0 |                               3 | D20: R1 restrictions                                                                                                                                                                                 |
| TEAMTAILOR        | R6    | 2     |              7 |            6 |               0 |          0 |             0 |       0 |                               8 | D20: R1 restrictions                                                                                                                                                                                 |
| ORACLE_RECRUITING | R6    | 3     |             86 |            0 |               0 |          0 |             0 |       0 |                              44 | Consent only (D22)                                                                                                                                                                                   |
| RECRUITEE         | R6    | 3     |              1 |            0 |               0 |          0 |             0 |       0 |                               1 | Employer key via Connect your ATS (D23)                                                                                                                                                              |
| JAZZHR            | R6    | 3     |              4 |            0 |               0 |          0 |             0 |       0 |                               3 | Employer key via Connect your ATS (D23)                                                                                                                                                              |
| ICIMS             | R2    | 3     |             93 |            0 |               0 |          0 |             0 |       0 |                              31 | Partner feed (iCIMS programme) or employer feed                                                                                                                                                      |
| SUCCESSFACTORS    | R2    | 3     |             53 |            0 |               0 |          0 |             0 |       0 |                              62 | Per-employer careers-site feed                                                                                                                                                                       |
| TALEO             | R2    | —     |              9 |            0 |               0 |          0 |             0 |       0 |                              12 | Employer feed or consent                                                                                                                                                                             |
| ZOHO_RECRUIT      | R2    | 3     |              4 |            0 |               0 |          0 |             0 |       0 |                               4 | Per-employer "job board" XML                                                                                                                                                                         |
| DARWINBOX         | —     | —     |             40 |            0 |               0 |          0 |             0 |       0 |                              41 | Business development (§9.5)                                                                                                                                                                          |
| KEKA              | —     | —     |              1 |            0 |               0 |          0 |             0 |       0 |                               2 | Business development; JSON-LD with consent (§9.5)                                                                                                                                                    |
| FRESHTEAM         | R2    | —     |              1 |            0 |               0 |          0 |             0 |       0 |                               1 | Employer consent                                                                                                                                                                                     |
| JOBVITE           | R2    | —     |              5 |            0 |               0 |          0 |             0 |       0 |                               5 | Employer consent                                                                                                                                                                                     |

Workday counts come from careers-site sitemaps, which list each site's newest 100 jobs and no dates (131 of 255 sites hit that limit): India jobs among recent postings, a lower bound, all "undated". Full Workday totals would need its CXS API, which D7 rules out; consenting employers can send a feed instead. Workable counts come from its global feed, which covers every account.

### LEVER: top employers by fresh India jobs

| Employer                               | Fresh | All India |
| -------------------------------------- | ----: | --------: |
| One97 Communications                   |    79 |       182 |
| Meesho                                 |    22 |        59 |
| Zeta (company)                         |     8 |        23 |
| Veeva Systems                          |     7 |        33 |
| CRED                                   |     3 |         9 |
| FloQast                                |     3 |         5 |
| MoonPay                                |     2 |         5 |
| Spotify                                |     1 |         1 |
| LinkedIn                               |     0 |        14 |
| Hive (artificial intelligence company) |     0 |         1 |
| DLocal                                 |     0 |         1 |
| Coupa                                  |     0 |         1 |

Cities: Bengaluru 111, Noida 96, Mumbai 39, Hyderabad 33, Pune 7, Other India 6, Ahmedabad 5, Delhi 4, Kochi 3, Chennai 3, Patna 2, Jaipur 2

### ASHBY: top employers by fresh India jobs

| Employer                       | Fresh | All India |
| ------------------------------ | ----: | --------: |
| UiPath                         |     8 |         8 |
| ElevenLabs                     |     7 |         8 |
| Snowflake                      |     5 |         6 |
| ClickHouse                     |     4 |        21 |
| Gen Digital                    |     3 |        12 |
| OpenAI                         |     3 |         7 |
| Airwallex                      |     3 |         7 |
| Cursor (company)               |     2 |         6 |
| Tractable (company)            |     2 |         3 |
| Redis Labs                     |     2 |         2 |
| Novo (company)                 |     1 |         2 |
| Amplitude (company)            |     1 |         2 |
| Notion (productivity software) |     1 |         2 |
| Harvey (software)              |     0 |         6 |
| Libra Group                    |     0 |         5 |

Cities: Bengaluru 40, Other India 39, Chennai 9, Delhi 7, Pune 4, Mumbai 3, Hyderabad 2

### GREENHOUSE: top employers by fresh India jobs

| Employer                  | Fresh | All India |
| ------------------------- | ----: | --------: |
| Okta                      |    53 |       101 |
| Everpure                  |    46 |        69 |
| MongoDB                   |    45 |        87 |
| WPP                       |    31 |        62 |
| InMobi                    |    30 |        50 |
| Castrol                   |    24 |        24 |
| Stripe                    |    19 |        48 |
| Coupang                   |    16 |        42 |
| GitLab                    |    15 |        29 |
| OneTrust                  |    12 |        20 |
| Toast                     |    10 |        18 |
| Cognite - AI for Industry |    10 |        13 |
| Careers at KKR            |     9 |        19 |
| Quince                    |     8 |        18 |
| GoDaddy                   |     8 |         8 |

Cities: Bengaluru 595, Gurugram 105, Other India 75, Mumbai 45, Chennai 40, Pune 39, Hyderabad 21, Delhi 9, Jaipur 8, Lucknow 5, Hubballi 1, Indore 1

### WORKDAY: top employers by fresh India jobs

| Employer             | Fresh | All India |
| -------------------- | ----: | --------: |
| GE Vernova           |     0 |       329 |
| Splunk               |     0 |       314 |
| Micron Technology    |     0 |       313 |
| Johnson Controls     |     0 |       154 |
| GE Healthcare        |     0 |       137 |
| RTX                  |     0 |       101 |
| FIS (company)        |     0 |        59 |
| Arctic Wolf Networks |     0 |        51 |
| Labcorp              |     0 |        48 |
| General Mills        |     0 |        41 |
| Unisys               |     0 |        38 |
| ApplyBoard           |     0 |        37 |
| Aveva                |     0 |        36 |
| Hoffmann-La Roche    |     0 |        33 |
| State Street         |     0 |        33 |

Cities: Bengaluru 1,121, Hyderabad 396, Pune 187, Mumbai 176, Chennai 169, Other India 166, Noida 105, Gurugram 86, Vadodara 26, Ahmedabad 18, Delhi 14, Kolkata 10

### BREEZY: top employers by fresh India jobs

| Employer | Fresh | All India |
| -------- | ----: | --------: |
| Vagaro   |     0 |         2 |

Cities: Ahmedabad 2

## Seeds and careers pages

- Seed companies: 6,443 (3,329 Indian, 3,114 global employers with India hiring), 3,620 with a known website.
- Seed sources: wikipedia lists 5,951, nse 2,606.
- Careers pages fingerprinted: 3,620; outcomes ok 2,575, unreachable 725, robots 41, http_error 158, challenge 121; 586 link to an ATS board; 628 had no careers link we could follow.
- Unreachable sites by cause: robots.txt HTTP 403 308, UND_ERR_CONNECT_TIMEOUT 126, other 62, UNABLE_TO_VERIFY_LEAF_SIGNATURE 39, ENOTFOUND 39, robots.txt HTTP 503 27, CERT_HAS_EXPIRED 15, ECONNRESET 12, robots.txt HTTP 429 12, ERR_TLS_CERT_ALTNAME_INVALID 11, ECONNREFUSED 10, robots.txt HTTP 500 9. Certificate-chain errors are sites whose TLS chain browsers repair and Node does not; the census never turns verification off.
- ATS among Indian employers: DARWINBOX 38, ORACLE_RECRUITING 12, WORKDAY 7, ZOHO_RECRUIT 3, SUCCESSFACTORS 3, KEKA 2, FRESHTEAM 1, LEVER 1, TALEO 1, SMARTRECRUITERS 1, JOBVITE 1.
- ATS among global employers: WORKDAY 227, GREENHOUSE 66, SUCCESSFACTORS 59, ASHBY 44, ORACLE_RECRUITING 32, ICIMS 31, LEVER 22, SMARTRECRUITERS 14, TALEO 11, TEAMTAILOR 8, WORKABLE 6, JOBVITE 4, BREEZY 3, DARWINBOX 3, BAMBOOHR 3, JAZZHR 3, PERSONIO 1, ZOHO_RECRUIT 1, RECRUITEE 1.
- Job-board links on careers pages (never sources, rule L2): GLASSDOOR 58, LINKEDIN 34, INDEED 7, NAUKRI 5, SHINE 1.
- schema.org JobPosting markup on careers pages (D21 crawler, consent-first): 10 sites, 109 postings, 0 in India (0 fresh).
- Board-name guesses: 39,973 tried, 528 boards found, 6,212 answered with a disallow-all robots.txt (no such board), 0 errors.

## Government notices (R5)

Employment News "All Jobs": 12 notices from 12 organisations, 1 still open. R5 is editorial (Phase 3): an allow-list of official sites with a change watcher, so this is a lower bound.

## Aggregator feeds (R4)

- Adzuna: needs account — Free API key from developer.adzuna.com; snippet-only, licence needed to display (§7.2)
- Jooble: needs account — API key on request; written permission needed to display (§7.2)
- Jobg8: needs account — Publisher agreement first (§7.1); no public endpoint to count
- Talent.com: needs account — Publisher agreement first (§7.1); no public endpoint to count
- Careerjet (XML publisher feed): needs account — Publisher agreement first (§7.1); no public endpoint to count
- WhatJobs: needs account — Publisher agreement first (§7.1); no public endpoint to count
- Joveo: needs account — Publisher agreement first (§7.1); no public endpoint to count

## Partner routes (R2, R3)

Not measurable before the programmes and partners answer (§5.1, §6). The employer counts per ATS above size R2: every employer seen on iCIMS, SuccessFactors, Zoho Recruit, Taleo or SmartRecruiters is a "Connect your ATS" or partner-feed candidate.

## Requests

| Host group            | Requests |    OK | robots.txt refusals | Network errors | Stopped                                        |
| --------------------- | -------: | ----: | ------------------: | -------------: | ---------------------------------------------- |
| breezy                |   12,481 | 6,357 |                   9 |             26 |                                                |
| greenhouse-api        |    9,207 |   239 |                   0 |             11 |                                                |
| lever-api             |    9,199 |    62 |                   0 |             14 |                                                |
| ashby-api             |    9,195 |   139 |                   0 |              8 |                                                |
| wikipedia             |    8,728 | 4,530 |                   0 |              7 |                                                |
| personio              |    6,321 | 6,273 |               6,203 |             31 |                                                |
| workday               |      528 |   497 |                  16 |              1 |                                                |
| archive.org           |      190 |    81 |                  11 |              4 |                                                |
| workable              |       83 |     5 |                   0 |              0 |                                                |
| cisco.com             |       43 |    25 |                   0 |              0 |                                                |
| gsk.com               |       31 |    20 |                   0 |              0 |                                                |
| indiatodaygroup.com   |       30 |     9 |                   0 |              0 |                                                |
| tata.com              |       28 |    18 |                   0 |              0 |                                                |
| wellsfargo.com        |       27 |     8 |                   0 |              1 |                                                |
| amazon.jobs           |       27 |    13 |                   0 |              0 |                                                |
| hdfc.bank.in          |       26 |    19 |                   0 |              0 |                                                |
| bd.com                |       26 |    12 |                   0 |              0 |                                                |
| deutsche-boerse.com   |       26 |    18 |                   0 |              0 |                                                |
| skoda-vw.co.in        |       24 |    12 |                   0 |              0 |                                                |
| gicre.in              |       23 |    10 |                   0 |              0 |                                                |
| archiesonline.com     |       22 |     8 |                   0 |              0 |                                                |
| indianrailways.gov.in |       22 |     4 |                   4 |              8 |                                                |
| salesforce.com        |       22 |    12 |                   0 |              0 |                                                |
| sanofi.com            |       22 |    14 |                   0 |              0 |                                                |
| blackberry.com        |       21 |     7 |                   0 |              0 |                                                |
| duolingo.com          |       21 |     8 |                   1 |              1 |                                                |
| adityabirla.com       |       20 |    10 |                   0 |              0 |                                                |
| ltm.com               |       20 |    14 |                   0 |              0 |                                                |
| cummins.com           |       20 |     6 |                   0 |              0 | challenge page from www.cummins.com (HTTP 403) |
| arcor.com             |       20 |     5 |                   0 |              0 |                                                |
| lyondellbasell.com    |       20 |    12 |                   0 |              0 |                                                |
| unitel.mn             |       20 |     6 |                   0 |              0 |                                                |
| ab-inbev.com          |       19 |     8 |                   0 |              0 |                                                |
| emtek.co.id           |       19 |     4 |                   0 |              1 |                                                |
| nse                   |       18 |     6 |                   0 |              9 |                                                |
| hindujagroup.com      |       18 |     7 |                   0 |              0 |                                                |
| jiobp.com             |       18 |     9 |                   0 |              0 |                                                |
| tatapower.com         |       18 |     0 |                   3 |              0 |                                                |
| lumen.com             |       18 |    13 |                   0 |              0 |                                                |
| balmerlawrie.com      |       18 |    13 |                   0 |              0 |                                                |
