/**
 * Suggestions and hints that follow a candidate's earlier answers outside
 * education (education-suggestions.ts has those): the score format a test
 * uses, the body that issues a certification, and the visa and work-permit
 * choices a nationality makes sense with.
 *
 * The issuers each certification rule offers are admin-edited lists
 * (`issuer.<id>`, lib/suggestion-groups.ts); the ones here are what each
 * holds until the admins' version has loaded.
 */
import { groupList } from '@/lib/suggestion-groups';

// ── Test scores, by the test ──────────────────────────────────────────────

/** Ordered: the first pattern that matches the test's name gives its example. */
const TEST_SCORE_HINTS: Array<{ match: RegExp; hint: string }> = [
  { match: /^gre\b/, hint: 'e.g. 320 (out of 340)' },
  { match: /^gmat\b/, hint: 'e.g. 655 (out of 805)' },
  { match: /^toefl\b/, hint: 'e.g. 105 (out of 120)' },
  { match: /^ielts\b/, hint: 'e.g. 7.5 (band, out of 9)' },
  { match: /^pte\b/, hint: 'e.g. 75 (out of 90)' },
  { match: /^duolingo\b/, hint: 'e.g. 125 (out of 160)' },
  { match: /^cambridge english\b/, hint: 'e.g. 190 (Cambridge English Scale)' },
  { match: /^sat\b/, hint: 'e.g. 1450 (out of 1600)' },
  { match: /^act\b/, hint: 'e.g. 30 (out of 36)' },
  // Not AP ICET / AP EAMCET, Andhra Pradesh's entrance tests
  { match: /advanced placement|^ap$/, hint: 'e.g. 5 (out of 5)' },
  { match: /^nmat\b/, hint: 'e.g. 240 (out of 360)' },
  {
    match:
      /^(cat|xat|cmat|mat|snap|iift|micat|atma|kmat|tancet|mah cet|ap icet|tissnet|mht cet|jee main|lsat)\b/,
    hint: 'e.g. 98.5 percentile',
  },
  { match: /^gate\b/, hint: 'e.g. 650 (GATE score, out of 1000)' },
  { match: /\bnet\b|\bset\b/, hint: 'e.g. Qualified for JRF' },
  { match: /^neet pg\b/, hint: 'e.g. 550 (out of 800)' },
  { match: /^neet\b/, hint: 'e.g. 620 (out of 720)' },
  { match: /^clat\b/, hint: 'e.g. 95 (out of 120)' },
  { match: /^ailet\b/, hint: 'e.g. 80 (out of 150)' },
  { match: /^bitsat\b/, hint: 'e.g. 300 (out of 390)' },
  {
    match:
      /^(jee advanced|viteee|srmjee|comedk|kcet|wbjee|ap eamcet|ts eamcet|keam|aiims|jest|tifr|nbhm)\b/,
    hint: 'e.g. Rank 2,500',
  },
  { match: /^amcat\b/, hint: 'e.g. 650 (out of 900)' },
  { match: /^(elitmus|cocubes|wheebox)\b/, hint: 'e.g. 90 percentile' },
  { match: /^tcs nqt\b/, hint: 'e.g. 75 (NQT score)' },
  { match: /^infosys\b/, hint: 'e.g. 70%' },
  { match: /^leetcode\b/, hint: 'e.g. 1850 contest rating' },
  { match: /^codechef\b/, hint: 'e.g. 1850 (4★)' },
  { match: /^codeforces\b/, hint: 'e.g. 1650 (Expert)' },
  { match: /^hackerrank\b/, hint: 'e.g. 5★ in Python' },
  { match: /^(topcoder|hackerearth)\b/, hint: 'e.g. 1600 rating' },
  { match: /^geeksforgeeks\b/, hint: 'e.g. 1500 coding score' },
  { match: /^(aws|azure)\b/, hint: 'e.g. 850 (out of 1000)' },
  { match: /^google cloud\b/, hint: 'e.g. Pass' },
  { match: /^salesforce\b/, hint: 'e.g. Ranger' },
  { match: /^github\b/, hint: 'e.g. 1,200 contributions' },
];

/** The score's example in the test's own format (GRE out of 340, CAT as a percentile…). */
export function testScoreHintFor(testName: string | undefined): string {
  const name = (testName ?? '').toLowerCase().trim();
  if (!name) return 'Score, percentile or rank';
  return TEST_SCORE_HINTS.find((h) => h.match.test(name))?.hint ?? 'Score, percentile or rank';
}

// ── Certification issuers, by the certification ──────────────────────────

export const ISSUERS: ReadonlyArray<{
  /** The key of its list: `issuer.<id>` (the rule's first pattern, as words) */
  id: string;
  match: RegExp;
  issuers: readonly string[];
}> = [
  { id: 'aws', match: /\baws\b|amazon web services/, issuers: ['Amazon Web Services (AWS)'] },
  {
    id: 'azure',
    match: /\bazure\b|microsoft|power bi|power platform|dynamics 365|\b(az|dp|ai|pl|sc|mb)-\d{3}\b/,
    issuers: ['Microsoft'],
  },
  { id: 'google-cloud', match: /google cloud|\bgcp\b/, issuers: ['Google Cloud'] },
  {
    id: 'google',
    match: /^google\b|google (analytics|ads|ux|data|it support|project)/,
    issuers: ['Google', 'Coursera'],
  },
  {
    id: 'kubernetes',
    match: /kubernetes|\bck(a|ad|s)\b|\bkcn?sa?\b|istio|prometheus|linux foundation|\blfcs\b/,
    issuers: ['The Linux Foundation (CNCF)'],
  },
  { id: 'red-hat', match: /red hat|\brh(csa|ce|ca)\b|openshift/, issuers: ['Red Hat'] },
  { id: 'hashicorp', match: /hashicorp|terraform|vault/, issuers: ['HashiCorp'] },
  { id: 'oracle', match: /oracle|\bjava (programmer|se)\b|\bocp\b|\boca\b/, issuers: ['Oracle'] },
  { id: 'salesforce', match: /salesforce|trailhead/, issuers: ['Salesforce'] },
  { id: 'mongodb', match: /mongodb/, issuers: ['MongoDB University'] },
  { id: 'docker', match: /docker/, issuers: ['Docker'] },
  { id: 'databricks', match: /databricks/, issuers: ['Databricks'] },
  { id: 'snowflake', match: /snowflake|snowpro/, issuers: ['Snowflake'] },
  { id: 'tableau', match: /tableau/, issuers: ['Tableau (Salesforce)'] },
  { id: 'sas', match: /\bsas\b/, issuers: ['SAS Institute'] },
  { id: 'cloudera', match: /cloudera/, issuers: ['Cloudera'] },
  { id: 'dbt', match: /\bdbt\b/, issuers: ['dbt Labs'] },
  { id: 'spark', match: /\bspark\b/, issuers: ['Databricks'] },
  { id: 'tensorflow', match: /tensorflow/, issuers: ['Google (TensorFlow)'] },
  { id: 'ibm', match: /^ibm\b|\bibm\b/, issuers: ['IBM', 'Coursera'] },
  {
    id: 'pmp',
    match: /\bpmp\b|pmi-|\bcapm\b|project management professional/,
    issuers: ['Project Management Institute (PMI)'],
  },
  {
    id: 'csm',
    match: /\bcsm\b|certified scrum ?master|scrum alliance/,
    issuers: ['Scrum Alliance'],
  },
  { id: 'psm', match: /\bpsm\b|professional scrum/, issuers: ['Scrum.org'] },
  { id: 'safe', match: /\bsafe\b/, issuers: ['Scaled Agile'] },
  { id: 'prince2', match: /prince2|\bitil\b/, issuers: ['PeopleCert (AXELOS)'] },
  { id: 'six-sigma', match: /six sigma|\blean\b/, issuers: ['ASQ', 'IASSC', 'KPMG'] },
  { id: 'togaf', match: /togaf/, issuers: ['The Open Group'] },
  { id: 'cobit', match: /cobit|\bcisa\b|\bcism\b/, issuers: ['ISACA'] },
  { id: 'cissp', match: /cissp|\bccsp\b/, issuers: ['ISC2'] },
  { id: 'ceh', match: /\bceh\b|ethical hacker/, issuers: ['EC-Council'] },
  { id: 'comptia', match: /comptia/, issuers: ['CompTIA'] },
  { id: 'oscp', match: /\boscp\b|offensive security/, issuers: ['OffSec'] },
  { id: 'giac', match: /\bgiac\b|\bgsec\b/, issuers: ['GIAC'] },
  { id: 'iso', match: /\biso \d{4,5}\b|soc 2/, issuers: ['BSI', 'TÜV SÜD', 'PECB'] },
  { id: 'cspo', match: /\bcspo\b|scrum product owner/, issuers: ['Scrum Alliance'] },
  { id: 'icagile', match: /icagile/, issuers: ['ICAgile'] },
  { id: 'crisc', match: /\bcrisc\b/, issuers: ['ISACA'] },
  { id: 'cfe', match: /\bcfe\b|fraud examiner/, issuers: ['ACFE'] },
  { id: 'shrm', match: /\bshrm\b/, issuers: ['SHRM'] },
  { id: 'sphr', match: /\bs?phr\b|professional in (human resources|hr)/, issuers: ['HRCI'] },
  { id: 'cipd', match: /\bcipd\b/, issuers: ['CIPD'] },
  { id: 'cplp', match: /\bcplp\b|\baptd\b|talent development/, issuers: ['ATD'] },
  {
    id: 'cscp',
    match: /\bcscp\b|\bcpim\b|\bclp\b|supply chain professional/,
    issuers: ['ASCM (APICS)'],
  },
  { id: 'leed', match: /\bleed\b/, issuers: ['USGBC'] },
  {
    id: 'cem',
    match: /\bcem\b|energy manager/,
    issuers: ['AEE', 'Bureau of Energy Efficiency (BEE)'],
  },
  { id: 'cqe', match: /\bcqe\b|quality engineer/, issuers: ['ASQ'] },
  { id: 'cpa', match: /\bcpa\b|certified public accountant/, issuers: ['AICPA'] },
  { id: 'cia', match: /\bcia\b|internal auditor/, issuers: ['The IIA'] },
  { id: 'cfp', match: /\bcfp\b|financial planner/, issuers: ['FPSB India'] },
  { id: 'caia', match: /\bcaia\b/, issuers: ['CAIA Association'] },
  { id: 'elastic', match: /\belastic\b/, issuers: ['Elastic'] },
  { id: 'confluent', match: /confluent|\bkafka\b/, issuers: ['Confluent'] },
  { id: 'spring', match: /\bspring\b/, issuers: ['VMware (Broadcom)'] },
  { id: 'nvidia', match: /nvidia/, issuers: ['NVIDIA'] },
  { id: 'neo4j', match: /neo4j/, issuers: ['Neo4j'] },
  {
    id: 'lpic',
    match: /\blpic\b|linux professional institute/,
    issuers: ['Linux Professional Institute'],
  },
  { id: 'semrush', match: /semrush/, issuers: ['Semrush'] },
  { id: 'hootsuite', match: /hootsuite/, issuers: ['Hootsuite'] },
  { id: 'nielsen-norman', match: /nielsen norman/, issuers: ['Nielsen Norman Group'] },
  {
    id: 'interaction-design-foundation',
    match: /interaction design foundation/,
    issuers: ['Interaction Design Foundation'],
  },
  { id: 'hfi', match: /\bhfi\b|usability analyst/, issuers: ['Human Factors International'] },
  { id: 'astronomer', match: /astronomer|airflow/, issuers: ['Astronomer'] },
  { id: 'cisco', match: /cisco|\bccn[ap]\b|\bccie\b/, issuers: ['Cisco'] },
  { id: 'juniper', match: /juniper|\bjncia\b/, issuers: ['Juniper Networks'] },
  { id: 'meta', match: /^meta\b|meta blueprint|facebook/, issuers: ['Meta'] },
  { id: 'hubspot', match: /hubspot/, issuers: ['HubSpot Academy'] },
  { id: 'adobe', match: /adobe/, issuers: ['Adobe'] },
  { id: 'figma', match: /figma/, issuers: ['Figma'] },
  { id: 'servicenow', match: /servicenow/, issuers: ['ServiceNow'] },
  { id: 'workday', match: /workday/, issuers: ['Workday'] },
  { id: 'sap', match: /\bsap\b|abap/, issuers: ['SAP'] },
  { id: 'cfa', match: /\bcfa\b/, issuers: ['CFA Institute'] },
  { id: 'frm', match: /\bfrm\b/, issuers: ['GARP'] },
  { id: 'acca', match: /\bacca\b/, issuers: ['ACCA'] },
  { id: 'chartered-accountant', match: /chartered accountant|^ca\b/, issuers: ['ICAI'] },
  { id: 'company-secretary', match: /company secretary|^cs\b/, issuers: ['ICSI'] },
  { id: 'cma', match: /\bcma\b|\bicwa\b/, issuers: ['ICMAI', 'IMA (US CMA)'] },
  { id: 'nism', match: /\bnism\b/, issuers: ['NISM'] },
  { id: 'ncfm', match: /\bncfm\b/, issuers: ['NSE Academy'] },
  { id: 'nptel', match: /nptel/, issuers: ['NPTEL (IIT Madras)'] },
];

/** The bodies that issue this certification (none known: the general list). */
export function issuerSuggestionsFor(certification: string | undefined): readonly string[] {
  const name = (certification ?? '').toLowerCase().trim();
  if (!name) return [];
  const rule = ISSUERS.find((i) => i.match.test(name));
  return rule ? groupList(`issuer.${rule.id}`, rule.issuers) : [];
}

// ── Visa and work permit, by nationality ─────────────────────────────────

/** Whether a nationality field says Indian (empty counts: most candidates are). */
export function isIndianNationality(nationality: string | undefined | null): boolean {
  const n = (nationality ?? '').toLowerCase().trim();
  return !n || /^(indian?|bharatiya|in|ind)$/.test(n) || n.startsWith('indian');
}

/** For people who aren't Indian citizens (OCI and PIO are only given to them). */
const FOREIGN_ONLY = new Set(['OCI Card Holder', 'PIO Card Holder', 'Employment Visa (India)']);

/**
 * Visa statuses in the order that fits the nationality: an Indian citizen
 * first sees "Indian Citizen" and the visas for working abroad; a foreign
 * national sees the statuses that let them work in India, and no "Indian
 * Citizen". A value saved before stays listed.
 */
export function visaStatusOptionsFor(
  all: readonly string[],
  nationality: string | undefined | null,
  current?: string | null,
): { value: string; label: string }[] {
  const indian = isIndianNationality(nationality);
  const list = indian
    ? all.filter((s) => !FOREIGN_ONLY.has(s))
    : [
        ...all.filter((s) => FOREIGN_ONLY.has(s)),
        ...all.filter((s) => !FOREIGN_ONLY.has(s) && s !== 'Indian Citizen'),
      ];
  const options = list.map((s) => ({ value: s, label: s }));
  if (current && !list.includes(current)) options.unshift({ value: current, label: current });
  return options;
}

/** Where a candidate may work, as they would say it, for their nationality. */
export function workPermitSuggestionsFor(
  nationality: string | undefined | null,
): readonly string[] {
  return isIndianNationality(nationality)
    ? [
        'Authorised to work in India',
        'Need visa sponsorship to work abroad',
        'Valid work permit for UAE',
        'Valid work permit for Saudi Arabia',
        'Valid work permit for Qatar',
        'Valid work permit for USA',
        'Valid work permit for UK',
        'Valid work permit for Canada',
        'Valid work permit for Australia',
        'Valid work permit for Singapore',
        'Valid work permit for Germany / EU',
      ]
    : [
        'Need an Indian employment visa',
        'Hold an Indian employment visa',
        'OCI: authorised to work in India',
        'Authorised to work in my home country',
        'Need visa sponsorship',
      ];
}
