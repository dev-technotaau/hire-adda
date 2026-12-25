import { createHash } from 'crypto';
import { careerStage } from './career-stage';
import elasticClient, { searchAs } from '../config/elasticsearch';
import { engineQueryOf, type EngineInsights } from './query-insights';
import logger from '../config/logger';
import { ELASTIC_INDICES, JOB_STATUS } from '../constants';
import { redis } from '../config/redis';
import { prisma } from '../config/prisma';
import { JobStatus, type Prisma } from '@prisma/client';
import {
  bulkWrite,
  INDEX_BATCH_SIZE,
  syncSearchIndices,
  writeInBatches,
  type IndexBody,
  type IndexKind,
  type SyncOptions,
  type WriteResult,
} from './search-index-lifecycle';
import { checkSearchIntegrity, drainSearchSync } from './search-sync';
import { INDEXED_CANDIDATE, IN_DIRECTORY } from './search-scope';
import {
  LIVE_ENTRY,
  LIVE_PEOPLE,
  contextualLists,
  ensureCatalogReady,
  forgetOwners,
  importStarterData,
  liveEntriesPage,
  reconcileAll,
  recordOwners,
  rolesForTitle as approvedRolesForTitle,
  standingsOf,
  suggestionDocument,
  type OwnerRow,
  type ReconcileResult,
  type ValueStanding,
} from './suggestions/catalog';
import type { OwnerKind } from './suggestions/fields';
import { suggestionKeyOf, type SuggestionList } from './suggestions/text';
import { SEED_SUGGESTIONS } from '../data/seed-suggestions';
import {
  ANYWHERE_IN_INDIA_CANDIDATES,
  panIndiaApplies,
  placeClause,
  placeShould,
  type PlaceIndex,
  type PlaceSearchFilter,
} from './places/clauses';
import { filterIdOf, placeById, type Place } from './places/model';
import {
  placesIndexBody,
  suggestPlaces,
  writePlaceDocuments,
  type PlaceSuggestion,
} from './places/place-index';
import { resolvePlaceRequest, type PlaceResolution } from './places/resolve';
import { placeListDecisions } from './places/list-decisions';
import {
  labelledPlaceBuckets,
  narrowerPlaces,
  placeSummaryOf,
  type PlaceSearchSummary,
} from './places/summary';
import { candidatePlaces, companyPlaces, jobPlaces, type PlaceFields } from './places/locate';
import { pincodeDataVersion, placeModelVersion } from './places/model';
import { blockedCompanyKeys, blocksCompanyQuery } from '../utils/blocked-companies';
import {
  SEARCH_TAGS,
  SUGGESTIONS_TAG,
  companySlugTag,
  jobSlugTag,
  jobTag,
  tagVersions,
} from './cache-tags';
import { encodeSearchCursor } from '../utils/search-cursor';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { isFeatureEnabled } from '../config/feature-flags';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { searchProfileFor } from '../ingest/search-profile';
import { getGlobalSettings } from '../ingest/policy/global-settings';
import { sourceLogos, sourceShareCaps } from '../ingest/surface-scope';
import { anyOfClauses, picksOf, textAnyOfClause } from '../lib/filter-picks';
import {
  cleanSearchText,
  inTheirWords,
  parseSearch,
  searchWords,
  textQuery,
  type ParsedSearch,
  type SearchFields,
} from '../lib/search-query';
import { joinedNameForms } from '../lib/company-name';
import { companiesNamedBy } from './company-names';
import { htmlToPlainText } from '../utils/rich-text';
import { payMidpoint, yearlyPay } from './job-pay';
import { ANONYMOUS_DOC, anonymousSafeFields } from './anonymous-search';
import {
  benefitKeysOf,
  benefitNames,
  byBenefitPriority,
  companyBenefitItems,
  isJobBenefitKey,
  jobCompanyBenefitItems,
  jobOwnBenefitItems,
} from './benefits-catalog';
import {
  atLevelClauses,
  fresherFriendlyClause,
  noticeWithinClause,
  openToClauses,
  returnerClause,
  walkInUpcomingClauses,
} from './stage-job-filters';
import { hubCoordinates, jobPlacesOf, resolveIndiaPlace } from '../ingest/geo/india-places';
import { hubSpellings } from '../ingest/geo/india-location';
import {
  districtKey,
  districtOf,
  placeLevelOf,
  placeNamesWithin,
} from '../ingest/geo/india-districts';

const tracer = trace.getTracer('search-service');
const ES_CACHE_TTL = 30; // 30 seconds
/** Longest free text indexed for searching and marking (a description's text) */
const SEARCHED_TEXT_MAX = 20_000;
/** How long a search may run on the cluster before answering with what it found */
const SEARCH_TIMEOUT = '8s';
const ES_CACHE_PREFIX = 'es:search:';

/**
 * The company fields a job's document carries. The CompanyProfile search-sync
 * trigger (migration 20261012180000_search_sync_queue) watches the same list,
 * so changing any of them refreshes the company's open jobs.
 */
const JOB_COMPANY_SELECT = {
  id: true,
  companyName: true,
  logo: true,
  industry: true,
  companyType: true,
  companySize: true,
  isVerified: true,
  claimStatus: true,
  // What the company offers, on its jobs' documents (benefitKeys) where they
  // show it (28 Nov 2026, services/benefits-catalog.ts): its list, else its
  // old chips and perks by category
  benefitItems: true,
  benefits: true,
  structuredPerks: true,
} satisfies Prisma.CompanyProfileSelect;

/**
 * Everything a job's document is built from: its company, and for an
 * external job the source policy and pin that decide where it appears and
 * how it ranks (ingest/search-profile.ts).
 */
/**
 * A job's benefit keys on its document (28 Nov 2026): its own items and, where
 * it shows them, its company's (never on a confidential or client job, never a
 * work mode), what candidates look for first leading.
 */
function jobBenefitKeys(job: any, company: any): string[] {
  return byBenefitPriority(
    benefitKeysOf([...jobOwnBenefitItems(job), ...jobCompanyBenefitItems(job, company)])
  );
}

const JOB_INDEX_INCLUDE = {
  company: { select: JOB_COMPANY_SELECT },
  source: {
    select: {
      key: true,
      displayName: true,
      category: true,
      legalBasis: true,
      policy: true,
      route: { select: { defaults: true } },
    },
  },
  externalLink: {
    select: {
      pinned: true,
      pinWeight: true,
      firstSeenAt: true,
      board: { select: { legalBasis: true } },
    },
  },
} satisfies Prisma.JobPostInclude;

/**
 * The user fields a candidate's document carries. The User search-sync
 * trigger watches all of them but lastActiveAt, which changes every few
 * minutes while someone is online; it also watches isActive, isSuspended and
 * deletionRequestedAt, which decide whether the candidate is in the index at
 * all (INDEXED_CANDIDATE).
 */
/**
 * The career stage as the candidate index keeps it (27 Nov 2026;
 * services/career-stage.ts): what employers filter and read on a card.
 */
function careerStageFields(profile: {
  experienceLevel?: string | null;
  experienceYears?: number | null;
  totalExperienceMonths?: number | null;
  workStatus?: string | null;
  hasCareerBreak?: boolean | null;
  experience?: unknown;
  education?: unknown;
  projects?: unknown;
}) {
  const view = careerStage(profile);
  return {
    careerStage: view.stage,
    careerStageDetail: view.detail,
    graduationYear: view.graduationYear,
    studying: view.studying,
    internshipCount: view.internships,
    projectCount: Array.isArray(profile.projects) ? profile.projects.length : 0,
  };
}

const CANDIDATE_USER_SELECT = {
  firstName: true,
  lastName: true,
  email: true,
  isEmailVerified: true,
  isMobileVerified: true,
  isWhatsappVerified: true,
  mobileNumber: true,
  whatsappNumber: true,
  lastActiveAt: true,
} satisfies Prisma.UserSelect;

// Which candidates and companies the indices hold: IN_DIRECTORY and
// INDEXED_CANDIDATE (search-scope.ts, shared with the suggestion lists)

// The search boxes' starter values come from the suggestion lists now
// (services/suggestions/catalog.ts); the starter data itself is data/seed-suggestions.ts.

// Levenshtein distance for fuzzy static matching
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const curr = [i];
    for (let j = 1; j <= n; j++) {
      curr[j] =
        a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1]);
    }
    prev = curr;
  }
  return prev[n];
}

// Fuzzy-aware static filter: matches substring OR Levenshtein distance ≤ 2 on any word
function filterStaticFuzzy(items: string[], query: string, limit: number): string[] {
  const lq = query.toLowerCase();
  const maxDist = lq.length <= 4 ? 1 : 2;
  return items
    .filter((item) => {
      const li = item.toLowerCase();
      // Exact substring match
      if (li.includes(lq)) return true;
      // Fuzzy match: check if any word in the item is close to the query
      return li.split(/[\s/,.-]+/).some((word) => levenshtein(lq, word) <= maxDist);
    })
    .slice(0, limit);
}

// Dates inside the candidate's education/experience/certification arrays are
// mapped as `date` (dynamically, from the first document indexed), so a single
// unparseable value such as endDate: '' for an ongoing course rejects the whole
// document and the candidate silently drops out of search. Valid ISO-style
// values pass through unchanged; other parseable ones become ISO; the rest null.
const ES_DATE_PATTERN = /^\d{4}(-\d{2}(-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?)?)?$/;

function toSearchDate(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return null;
  return ES_DATE_PATTERN.test(trimmed) ? trimmed : new Date(ms).toISOString();
}

function withSearchDates(items: unknown, keys: readonly string[]): unknown {
  if (!Array.isArray(items)) return items;
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const copy: Record<string, unknown> = { ...(item as Record<string, unknown>) };
    for (const key of keys) {
      if (key in copy) copy[key] = toSearchDate(copy[key]);
    }
    return copy;
  });
}

/**
 * A list of profile entries (jobs held, education…) as searchable text: each
 * entry's values for these keys on one line ("Senior Engineer · Infosys").
 */
function historyText(items: unknown, keys: readonly string[]): string {
  if (!Array.isArray(items)) return '';
  return items
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const entry = item as Record<string, unknown>;
      return keys
        .map((k) => entry[k])
        .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
        .map((v) => v.trim())
        .join(' · ');
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
}

/** Job fields with one value per job, whose filters take several picks (lib/filter-picks.ts). */
const ONE_VALUE_JOB_FIELDS = [
  'type',
  'workMode',
  'shiftType',
  'experienceLevel',
  'educationRequired',
  'companyType',
  'urgencyLevel',
  'functionalArea',
  'genderPreference',
] as const;

/**
 * Query clauses a service built itself, for what the flat filters can't say
 * (services/curated-filters.ts). An option, never a filter: some callers build
 * `filters` from a request's query string, which must not reach the query as raw clauses.
 */
export interface SearchScope {
  /** Nothing can match: answer empty without asking the index */
  none?: boolean;
  clauses?: Array<Record<string, unknown>>;
  mustNot?: Array<Record<string, unknown>>;
}

// ─── Advanced Index Settings ────────────────────────────────────────────────

/**
 * Code names whose symbols the standard tokenizer would drop ("c++" and "c#"
 * both became "c", ".net" became "net"), written as words before any
 * tokenizing, at index and search time alike. Case-sensitive: the common
 * spellings are listed.
 */
const TECH_SYMBOLS = [
  'C++ => cplusplus',
  'c++ => cplusplus',
  'C# => csharp',
  'c# => csharp',
  'F# => fsharp',
  'f# => fsharp',
  'ASP.NET => aspnet',
  'Asp.Net => aspnet',
  'asp.net => aspnet',
  '.NET => dotnet',
  '.Net => dotnet',
  '.net => dotnet',
  'Node.js => nodejs',
  'Node.JS => nodejs',
  'node.js => nodejs',
  'Next.js => nextjs',
  'next.js => nextjs',
  'Vue.js => vuejs',
  'vue.js => vuejs',
  'React.js => reactjs',
  'react.js => reactjs',
  'Express.js => expressjs',
  'express.js => expressjs',
  'Nest.js => nestjs',
  'nest.js => nestjs',
  'UI/UX => uiux',
  'ui/ux => uiux',
  'UX/UI => uiux',
  'ux/ui => uiux',
  'CI/CD => cicd',
  'ci/cd => cicd',
  'B.Tech => btech',
  'B.tech => btech',
  'b.tech => btech',
  'M.Tech => mtech',
  'M.tech => mtech',
  'm.tech => mtech',
  'B.Sc => bsc',
  'b.sc => bsc',
  'M.Sc => msc',
  'm.sc => msc',
  'B.Com => bcom',
  'b.com => bcom',
  'M.Com => mcom',
  'm.com => mcom',
  'Ph.D => phd',
  'ph.d => phd',
];

/**
 * Words that mean the same in a job search, applied to the query only
 * (synonym_graph): multi-word ones then match as phrases, and changing the
 * list needs no reindex of the documents' words. Lower case, before
 * stemming, with code names as TECH_SYMBOLS writes them. Kept out on purpose,
 * as Indian job posts use them otherwise: "rn" (registered nurse), "pg" (post
 * graduate), "cv" (résumé), "es", "tf".
 */
const SEARCH_SYNONYMS = [
  'javascript, js',
  'typescript, ts',
  'python, py',
  'reactjs, react js, react',
  'nodejs, node js, node',
  'vuejs, vue js, vue',
  'angularjs, angular js, angular',
  'nextjs, next js',
  'nestjs, nest js',
  'expressjs, express js',
  'mongodb, mongo',
  'postgresql, postgres',
  'mysql, my sql',
  'mssql, ms sql, sql server',
  'aws, amazon web services',
  'gcp, google cloud platform, google cloud',
  'azure, microsoft azure',
  'kubernetes, k8s',
  'ml, machine learning',
  'ai, artificial intelligence',
  'genai, gen ai, generative ai',
  'llm, large language model',
  // Not "dl": in India that's as often a driving licence
  'nlp, natural language processing',
  'devops, dev ops',
  'sre, site reliability engineering, site reliability engineer',
  'qa, quality assurance',
  'csharp, c sharp',
  'cplusplus, cpp, c plus plus',
  'dotnet, dot net',
  'springboot, spring boot',
  'reactnative, react native',
  'golang, go lang',
  'powerbi, power bi',
  'cicd, ci cd',
  'uiux, ui ux, ux ui',
  'frontend, front end',
  'backend, back end',
  'fullstack, full stack',
  'ecommerce, e commerce',
  'sde, software development engineer, software developer, software engineer',
  'hr, human resources',
  'bde, business development executive',
  'bdm, business development manager',
  'ca, chartered accountant',
  'bpo, call center, call centre',
  'customer support, customer service, customer care',
  'telecaller, tele caller, telesales, tele sales',
  'deo, data entry operator',
  'remote, wfh, work from home',
  'elasticsearch, elastic search',
  'tailwind, tailwindcss, tailwind css',
  'ms excel, microsoft excel',
  'ms office, microsoft office',
  'oop, object oriented programming',
  'dsa, data structures and algorithms',
  'saas, software as a service',
  'crm, customer relationship management',
  'erp, enterprise resource planning',
  'seo, search engine optimization, search engine optimisation',
  'sem, search engine marketing',
  'smm, social media marketing',
  'mba, master of business administration',
  'btech, b tech, bachelor of technology',
  'mtech, m tech, master of technology',
  'bsc, b sc, bachelor of science',
  'msc, m sc, master of science',
  'bcom, b com, bachelor of commerce',
  'mcom, m com, master of commerce',
  'bca, bachelor of computer applications',
  'mca, master of computer applications',
  'phd, doctorate',
  // Jobs and roles as India's job seekers write them
  'it, information technology',
  'ites, it enabled services',
  'kpo, knowledge process outsourcing',
  'internship, intern',
  'fresher, entry level',
  'part time, parttime',
  'full time, fulltime',
  'delivery boy, delivery executive, delivery partner, delivery associate, delivery agent',
  'office boy, peon, office assistant',
  'receptionist, front desk executive, front office executive',
  'security guard, security officer, watchman',
  'driver, chauffeur',
  'housekeeping, housekeeper',
  'warehouse, godown',
  'accountant, accounts executive',
  'tally, tally erp, tally prime',
  'back office, backoffice',
  'recruiter, talent acquisition',
  'mis, management information system',
  'cma, icwa, cost and management accountant',
  '10th pass, ssc, matriculation, matric',
  '12th pass, hsc, higher secondary',
  'bba, bachelor of business administration',
  'llb, bachelor of laws',
  'bpharm, b pharm, bachelor of pharmacy',
  'mpharm, m pharm, master of pharmacy',
  'dpharm, d pharm, diploma in pharmacy',
  'bds, bachelor of dental surgery',
  'gnm, general nursing and midwifery',
  'anm, auxiliary nurse midwife',
  'iti, industrial training institute',
  // Technology
  'nosql, no sql',
  'ux, user experience',
  'ui, user interface',
  'rpa, robotic process automation',
  'bi, business intelligence',
  'salesforce, sfdc',
  'servicenow, service now',
  'wordpress, word press',
  'blockchain, block chain',
  'cybersecurity, cyber security, information security, infosec',
  'pentest, penetration testing, penetration tester',
  'data scientist, data science',
  'data analyst, data analytics',
  'software tester, software testing, qa engineer, test engineer',
  'automation testing, test automation',
  'manual testing, manual tester',
  'system administrator, sysadmin, system admin',
  'mern, mern stack',
  'ror, ruby on rails',
  'html5, html',
  'css3, css',
  // Short forms people type
  'sr, senior',
  'jr, junior',
  'mgr, manager',
  'asst, assistant',
  'exec, executive',
  'engg, engr, engineer, engineering',
  'dev, developer',
  'admin, administrator',
  'mktg, marketing',
  'mgmt, management',
  'tech lead, technical lead',
  'hod, head of department',
  'vp, vice president',
  'avp, assistant vice president',
  'ceo, chief executive officer',
  'cto, chief technology officer',
  'cfo, chief financial officer',
  'coo, chief operating officer',
];

/**
 * Words kept apart from the stem they'd share with a different job
 * (stemmer_override before snowball, both sides of the search): "marketing"
 * isn't "market", "production" isn't "product", "operations" isn't "operator".
 */
const STEM_EXCEPTIONS = [
  'marketing, marketer, marketers => marketing',
  'markets, market => market',
  'production, productions => production',
  'products, product => product',
  'operations, operation => operation',
  'operators, operator => operator',
  'accounting => accounting',
  'accounts, account => account',
  'police => police',
  'policies, policy => policy',
  'physics => physics',
  'physical => physical',
  'organisation, organisations, organization, organizations => organization',
  'organic => organic',
];

/** The text chain shared by the analyzers: code names kept, lower case, accents folded. */
const TEXT_CHAIN = {
  char_filter: ['tech_symbols'],
  tokenizer: 'standard',
};

// Field layouts the indices share
/** Partial words as typed ("dev" finds "developer") */
const AUTOCOMPLETE_FIELD = {
  type: 'text',
  analyzer: 'autocomplete_analyzer',
  search_analyzer: 'autocomplete_search_analyzer',
};
/** Words as written: phrase and exact-title matches rank first */
const EXACT_FIELD = { type: 'text', analyzer: 'exact_analyzer' };
/** Word pairs and triples: what "did you mean" checks corrections against */
const TRIGRAM_FIELD = { type: 'text', analyzer: 'shingle_analyzer' };
/** Free text searched with synonyms (job descriptions, a candidate's history) */
const SEARCHED_TEXT_FIELD = {
  type: 'text',
  analyzer: 'job_analyzer',
  search_analyzer: 'synonym_search_analyzer',
};
/** A skills list: exact values to filter and count, words to search */
const SKILLS_FIELD = {
  type: 'keyword',
  fields: {
    text: {
      type: 'text',
      analyzer: 'synonym_analyzer',
      search_analyzer: 'synonym_search_analyzer',
    },
    autocomplete: AUTOCOMPLETE_FIELD,
    trigram: TRIGRAM_FIELD,
  },
};

const INDEX_SETTINGS = {
  analysis: {
    analyzer: {
      // Words stemmed, no stop words: "IT" is a field ("IT support"), not "it"
      job_analyzer: {
        type: 'custom' as const,
        ...TEXT_CHAIN,
        filter: ['lowercase', 'asciifolding', 'english_possessive', 'stem_exceptions', 'snowball'],
      },
      autocomplete_analyzer: {
        type: 'custom' as const,
        char_filter: ['tech_symbols'],
        tokenizer: 'autocomplete_tokenizer',
        filter: ['lowercase', 'asciifolding'],
      },
      autocomplete_search_analyzer: {
        type: 'custom' as const,
        ...TEXT_CHAIN,
        filter: ['lowercase', 'asciifolding'],
      },
      // The documents' side of titles and skills: as job_analyzer. Synonyms
      // are the query's side (synonym_search_analyzer), where multi-word ones
      // work; at index time they broke phrases and positions.
      synonym_analyzer: {
        type: 'custom' as const,
        ...TEXT_CHAIN,
        filter: ['lowercase', 'asciifolding', 'english_possessive', 'stem_exceptions', 'snowball'],
      },
      synonym_search_analyzer: {
        type: 'custom' as const,
        ...TEXT_CHAIN,
        filter: [
          'lowercase',
          'asciifolding',
          'english_possessive',
          'search_synonyms',
          'stem_exceptions',
          'snowball',
        ],
      },
      // Words as written (no stemming, no synonyms): exact phrase matches
      exact_analyzer: {
        type: 'custom' as const,
        ...TEXT_CHAIN,
        filter: ['lowercase', 'asciifolding'],
      },
      // Words with their neighbours: the "did you mean" phrase suggester
      shingle_analyzer: {
        type: 'custom' as const,
        ...TEXT_CHAIN,
        filter: ['lowercase', 'asciifolding', 'shingle_2_3'],
      },
    },
    char_filter: {
      tech_symbols: { type: 'mapping', mappings: TECH_SYMBOLS },
    },
    // A keyword sorted as people read it: "acme" next to "Acme", not after "Zeta"
    normalizer: {
      sort_normalizer: { type: 'custom' as const, filter: ['lowercase', 'asciifolding'] },
    },
    tokenizer: {
      autocomplete_tokenizer: {
        type: 'edge_ngram',
        min_gram: 2,
        max_gram: 20,
        token_chars: ['letter', 'digit'],
      },
    },
    filter: {
      english_possessive: { type: 'stemmer', language: 'possessive_english' },
      // Words the stemmer would merge with a different job: marketing and
      // market, production and product, operations and operator, police and
      // policy, physics and physical. Kept apart, each with its own plural.
      stem_exceptions: { type: 'stemmer_override', rules: STEM_EXCEPTIONS },
      search_synonyms: { type: 'synonym_graph', lenient: true, synonyms: SEARCH_SYNONYMS },
      shingle_2_3: {
        type: 'shingle',
        min_shingle_size: 2,
        max_shingle_size: 3,
        output_unigrams: true,
      },
    },
  },
  similarity: {
    default: { type: 'BM25', k1: 1.2, b: 0.75 },
  },
  number_of_shards: 1,
  // One replica wherever there's a second data node (task 0.12): the app
  // indices went red whenever the node holding them restarted. On a single
  // node (local dev) this stays 0, so the index stays green.
  auto_expand_replicas: '0-1',
  refresh_interval: '1s',
  max_result_window: 10000,
};

// ─── Redis Keys ─────────────────────────────────────────────────────────────

const SEARCH_HISTORY_KEY = (userId: string) => `search:history:${userId}`;
const POPULAR_SEARCHES_KEY = 'search:popular';
const SEARCH_HISTORY_MAX = 20;

const FIELD_HISTORY_KEY = (field: string, userId: string) => `field:history:${field}:${userId}`;
const FIELD_HISTORY_MAX = 10;
const FIELD_HISTORY_TTL = 90 * 24 * 60 * 60; // 90 days

// ─── Types ──────────────────────────────────────────────────────────────────

interface AutocompleteResult {
  text: string;
  type: 'job_title' | 'skill' | 'company' | 'location';
  count?: number;
  /** A company hiring (a job search box's suggestions): its id, for "Jobs at …" */
  id?: string;
  /** …and its logo */
  logo?: string | null;
}

interface FacetBucket {
  key: string;
  count: number;
}

export interface SearchFacets {
  [field: string]: FacetBucket[];
}

/**
 * Facet buckets from a search's aggregations, however many filter
 * aggregations wrap them (a facet counted without its own picks, a facet
 * scoped to known values), each under `inner`.
 */
function facetsOf(aggregations: unknown): SearchFacets {
  const facets: SearchFacets = {};
  for (const [key, agg] of Object.entries((aggregations ?? {}) as Record<string, any>)) {
    let d = agg;
    while (d && !d.buckets && d.inner) d = d.inner;
    if (d?.buckets) {
      facets[key] = d.buckets.map((b: any) => ({
        key: b.key_as_string || b.key,
        count: b.doc_count,
      }));
    }
  }
  return facets;
}

/** A job's pay as the index files it: rupees a year, and where it came from (services/job-pay.ts). */
export function jobPayFields(job: Parameters<typeof yearlyPay>[0]) {
  const pay = yearlyPay(job);
  if (!pay) return { payYearlyMin: null, payYearlyMax: null, payYearlyMid: null, payFrom: null };
  return {
    payYearlyMin: pay.min,
    payYearlyMax: pay.max,
    payYearlyMid: payMidpoint(pay),
    payFrom: pay.from,
  };
}

/** Rows after `afterId`, for id-ordered batches. */
const afterIdWhere = (afterId: string | undefined) => (afterId ? { id: { gt: afterId } } : {});

const idSet = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));

/** The place search's keyword fields on the jobs and companies indices (services/places) */
const PLACE_FIELD_MAPPINGS = {
  placeIds: { type: 'keyword' },
  placeScope: { type: 'keyword' },
  placeCountries: { type: 'keyword' },
  placeCityIds: { type: 'keyword' },
  placeStateIds: { type: 'keyword' },
} as const;

let placeFailureLoggedAt = 0;

/**
 * A record's place fields, or none when placing it fails: a document always
 * gets written, without its places at worst (logged at most once a minute).
 */
function placeFieldsSafely<T extends object>(
  kind: string,
  id: string | undefined,
  build: () => T
): T | Record<string, never> {
  try {
    return build();
  } catch (err) {
    if (Date.now() - placeFailureLoggedAt > 60_000) {
      placeFailureLoggedAt = Date.now();
      logger.warn(`Places: a ${kind}'s places could not be read (${id ?? '?'})`, err);
    }
    return {};
  }
}

/** A candidate's place fields: where they live, where they'd work, open to anywhere in India */
function candidatePlaceDocument(profile: any): Record<string, unknown> {
  return placeFieldsSafely('candidate', profile?.id, () => {
    const places = candidatePlaces(profile);
    const lives: PlaceFields = places.lives;
    return {
      livePlaceIds: lives.placeIds,
      placeScope: lives.placeScope,
      placeCountries: lives.placeCountries,
      placeCityIds: lives.placeCityIds,
      placeStateIds: lives.placeStateIds,
      preferredPlaceIds: places.prefers.placeIds,
      preferredAnywhereInIndia: places.anywhereInIndia,
    };
  });
}

/**
 * A job's places as the index files them: every Indian city its location and
 * other locations name, their districts ("Pune, Maharashtra") and states. A
 * job that names no place more precise than India has none.
 */
export function jobPlaceFields(
  location: string | null | undefined,
  others: readonly string[]
): { placeCities: string[]; placeDistricts: string[]; placeStates: string[] } {
  const cities = new Set<string>();
  const districts = new Set<string>();
  const states = new Set<string>();
  for (const place of jobPlacesOf(location, others)) {
    if (place.city) cities.add(place.city);
    // A neighbourhood ("Andheri") is in its city's results too (3 Dec 2026)
    if (place.within) cities.add(place.within);
    if (place.state) states.add(place.state);
    const district =
      districtOf(place.city, place.state) ?? districtOf(place.within ?? null, place.state);
    if (district) districts.add(districtKey(district));
  }
  return { placeCities: [...cities], placeDistricts: [...districts], placeStates: [...states] };
}

/** Most map points one job gets (its own, and the centres of the cities it names) */
const MAX_GEO_POINTS = 10;

/**
 * Where a job is on the map (11 Nov 2026), for "near me" (geo_distance) and
 * the map view: its own coordinates (an employer's office, an external job's
 * geocoded town), plus the centre of every other hub city it names; with no
 * coordinates of its own, the centres of the hub cities it names. A job
 * posted through the form has no coordinates, so before this it never
 * matched a radius search. A confidential job only ever gets city centres:
 * its own point could name the employer. `geoPrecision` says which the
 * first point is ("exact" or "city"); the results show it as
 * `locationApproximate`.
 */
export function jobGeoFields(job: {
  latitude?: number | null;
  longitude?: number | null;
  isConfidential?: boolean | null;
  location?: string | null;
  additionalLocations?: readonly string[] | null;
}): { location_geo?: Array<{ lat: number; lon: number }>; geoPrecision?: 'exact' | 'city' } {
  const points: Array<{ lat: number; lon: number }> = [];
  const seen = new Set<string>();
  const add = (lat: number, lon: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) return;
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (seen.has(key)) return;
    seen.add(key);
    points.push({ lat, lon });
  };
  if (
    !job.isConfidential &&
    job.latitude !== null &&
    job.latitude !== undefined &&
    job.longitude !== null &&
    job.longitude !== undefined
  ) {
    add(Number(job.latitude), Number(job.longitude));
  }
  const exact = points.length > 0;
  // With its own point, the city that point is in adds nothing: only the
  // job's other cities do
  const named = exact
    ? jobPlacesOf(null, job.additionalLocations ?? [])
    : jobPlacesOf(job.location, job.additionalLocations ?? []);
  for (const place of named) {
    if (points.length >= MAX_GEO_POINTS) break;
    // A neighbourhood sits at its city's centre ("Andheri": Mumbai's)
    const coords = hubCoordinates(place.city) ?? hubCoordinates(place.within ?? null);
    if (coords) add(coords[0], coords[1]);
  }
  if (points.length === 0) return {};
  return { location_geo: points, geoPrecision: exact ? 'exact' : 'city' };
}

/** A search hit's map point: the first of its `location_geo` (an object or a list). */
function firstGeoPoint(value: unknown): { lat: number; lon: number } | null {
  const point = Array.isArray(value) ? value[0] : value;
  if (!point || typeof point !== 'object') return null;
  const { lat, lon } = point as { lat?: unknown; lon?: unknown };
  return typeof lat === 'number' && typeof lon === 'number' ? { lat, lon } : null;
}

/**
 * A job hit's point for the map view and "x km away": `latitude` and
 * `longitude`, and `locationApproximate` when it's a city centre. The raw
 * `location_geo` and `geoPrecision` stay out of the answer, and a
 * confidential job's own point is never shown (an index built before
 * jobGeoFields still holds one; its points then had no precision and were
 * all a job's own).
 */
function hitPoint(source: {
  location_geo?: unknown;
  geoPrecision?: unknown;
  isConfidential?: unknown;
}): {
  location_geo: undefined;
  geoPrecision: undefined;
  latitude?: number;
  longitude?: number;
  locationApproximate?: boolean;
} {
  const point = firstGeoPoint(source.location_geo);
  const precision = source.geoPrecision === 'city' ? 'city' : point ? 'exact' : null;
  const shown = point && !(source.isConfidential === true && precision === 'exact');
  return {
    location_geo: undefined,
    geoPrecision: undefined,
    ...(shown
      ? { latitude: point.lat, longitude: point.lon, locationApproximate: precision === 'city' }
      : {}),
  };
}

/** What the landing catalogue counts in one search (searchJobs `facets`). */
export interface LandingFacetsSpec {
  /** Levels of experience by key, each as the filter its pages add */
  years: Array<{ key: string; filter: Record<string, unknown> }>;
  /** Regions that are several cities ("Delhi NCR") by key, with their cities */
  regions: Array<{ key: string; cities: string[] }>;
  /** Each company's jobs too, by company id */
  companies: boolean;
}

/** Jobs in all, and by place: "c:Pune", "d:Pune, Maharashtra", "s:Maharashtra", "r:Delhi NCR". */
export interface FacetCounts {
  total: number;
  places: Record<string, number>;
}

/** One search's counts: by place, by level of experience and by company (each by place too). */
export interface LandingFacets extends FacetCounts {
  years: Record<string, FacetCounts>;
  companies: Record<string, FacetCounts>;
}

/** Jobs by place, as a landing page of each place searches them (one shard: exact). */
function placeAggs(regions: LandingFacetsSpec['regions']): Record<string, unknown> {
  return {
    c: { terms: { field: 'placeCities', size: 10_000 } },
    d: { terms: { field: 'placeDistricts', size: 5_000 } },
    s: { terms: { field: 'placeStates', size: 100 } },
    ...(regions.length > 0
      ? {
          r: {
            filters: {
              filters: Object.fromEntries(
                regions.map((region) => [region.key, { terms: { placeCities: region.cities } }])
              ),
            },
          },
        }
      : {}),
  };
}

interface PlaceBuckets {
  c?: { buckets?: Array<{ key: string; doc_count: number }> };
  d?: { buckets?: Array<{ key: string; doc_count: number }> };
  s?: { buckets?: Array<{ key: string; doc_count: number }> };
  r?: { buckets?: Record<string, { doc_count: number }> };
}

function readPlaces(aggs: PlaceBuckets | undefined): Record<string, number> {
  const places: Record<string, number> = {};
  for (const level of ['c', 'd', 's'] as const) {
    for (const bucket of aggs?.[level]?.buckets ?? []) {
      places[`${level}:${bucket.key}`] = bucket.doc_count;
    }
  }
  for (const [key, bucket] of Object.entries(aggs?.r?.buckets ?? {})) {
    if (bucket.doc_count > 0) places[`r:${key}`] = bucket.doc_count;
  }
  return places;
}

/**
 * A company search's location as the names companies store: a state or a
 * district stands for every town in it ("Maharashtra": Pune, Mumbai, Thane…),
 * anything else for itself.
 */
function companyLocationNames(location: string): { names: string[]; state?: string } {
  const place = placeLevelOf(location);
  if (place.level === 'district') {
    return { names: [...placeNamesWithin({ district: place.district })] };
  }
  if (place.level === 'state') {
    return {
      names: [...placeNamesWithin({ state: place.state }), place.state],
      state: place.state,
    };
  }
  return { names: placeSpellings(location) };
}

/** Cities that are one region to people ("Delhi NCR") but several names in profiles. */
const REGION_PLACES: Record<string, string[]> = {
  'Delhi NCR': [
    'Delhi',
    'New Delhi',
    'Gurugram',
    'Gurgaon',
    'Noida',
    'Greater Noida',
    'Faridabad',
    'Ghaziabad',
  ],
};

/** Each city's spellings ("Bengaluru" → bengaluru, bangalore, …), from the geo module's table. */
const SPELLINGS_BY_HUB: Map<string, string[]> = (() => {
  const byHub = new Map<string, string[]>();
  for (const [spelling, hub] of hubSpellings()) {
    const list = byHub.get(hub) ?? [];
    list.push(spelling);
    byHub.set(hub, list);
  }
  return byHub;
})();

const titleCase = (text: string) => text.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/**
 * A place as people write it and as profiles and documents do: "Bangalore"
 * → Bangalore, Bengaluru, Bengaluru Urban; "Gurgaon" → Gurugram too; "Delhi
 * NCR" → its cities. The text typed comes first; nothing is dropped when the
 * place isn't known.
 */
export function placeSpellings(typed: string): string[] {
  const place = typed.trim();
  if (!place) return [];
  const names = new Set<string>([place]);
  const key = place.toLowerCase().replace(/\s+/g, ' ');
  const hub =
    hubSpellings().find(([spelling]) => spelling === key)?.[1] ??
    (/^[\p{L} .]+$/u.test(place) ? resolveIndiaPlace(place)?.city : null) ??
    null;
  if (hub) {
    names.add(hub);
    for (const spelling of SPELLINGS_BY_HUB.get(hub) ?? []) names.add(titleCase(spelling));
    for (const city of REGION_PLACES[hub] ?? []) names.add(city);
  }
  return [...names].slice(0, 20);
}

/**
 * The job search's location keys as clauses: `location` (a place's words),
 * `cities` (several, any of them, `!` for none of), and the place pages'
 * placeCity / placeCityAny / placeState / placeDistrict (jobPlaceFields).
 * The place search (filters.places) matches typed text with these too, so
 * it never finds less than they did.
 */
/**
 * A place search's clauses for the jobs index (public-jobs jobPlaceFilter):
 * any of its places, with each typed entry's old match too, the Hybrid work
 * mode, and what it leaves out. `pick` is what the Location filter's counts
 * leave out. The job search and the recommendations read places alike.
 */
export function jobPlaceClauses(spec: PlaceSearchFilter): {
  pick: any | null;
  filter: any[];
  mustNot: any[];
} {
  const should = [...spec.should];
  for (const legacy of spec.legacy ?? []) {
    const old = jobLocationClauses(legacy);
    if (old.filter.length > 0) {
      should.push(old.filter.length === 1 ? old.filter[0] : { bool: { filter: old.filter } });
    }
  }
  const pick = should.length > 0 ? { bool: { should, minimum_should_match: 1 } } : null;
  return {
    pick,
    filter: [...(pick ? [pick] : []), ...(spec.and ?? [])],
    mustNot: [...(spec.mustNot ?? [])],
  };
}

function jobLocationClauses(filters: Record<string, any>): { filter: any[]; mustNot: any[] } {
  const out: { filter: any[]; mustNot: any[] } = { filter: [], mustNot: [] };
  if (filters.location) {
    out.filter.push({
      bool: {
        should: [
          { term: { 'location.keyword': filters.location } },
          { match_phrase_prefix: { location: filters.location } },
        ],
        minimum_should_match: 1,
      },
    });
  }
  // Multi-city filter — `?cities=delhi,noida,gurgaon` (always OR
  // semantics per plan §3.3). String form (parsed) or array form
  // (already split by caller). NOT operator (`!`) excludes a city
  // even if listed in the OR set.
  if (typeof filters.cities === 'string' && filters.cities.length > 0) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { parseMultiValue } = require('../lib/operator-parser') as {
      parseMultiValue: (s: string) => {
        must: string[];
        should: string[];
        mustNot: string[];
        op: 'AND' | 'OR';
      };
    };
    const parsed = parseMultiValue(filters.cities);
    const positives = [...parsed.must, ...parsed.should];
    if (positives.length > 0) {
      out.filter.push({
        bool: {
          should: positives.flatMap((c) => [
            { term: { 'location.keyword': c } },
            { match_phrase_prefix: { location: c } },
          ]),
          minimum_should_match: 1,
        },
      });
    }
    if (parsed.mustNot.length > 0) {
      out.mustNot.push({
        terms: { 'location.keyword': parsed.mustNot },
      });
    }
  } else if (Array.isArray(filters.cities) && filters.cities.length > 0) {
    out.filter.push({ terms: { 'location.keyword': filters.cities } });
  }
  // A place's page: every job naming the place, or a place in it (jobPlaceFields).
  if (typeof filters.placeCity === 'string') {
    out.filter.push({ term: { placeCities: filters.placeCity } });
  }
  if (Array.isArray(filters.placeCityAny) && filters.placeCityAny.length > 0) {
    out.filter.push({ terms: { placeCities: filters.placeCityAny } });
  }
  if (typeof filters.placeState === 'string') {
    out.filter.push({ term: { placeStates: filters.placeState } });
  }
  if (typeof filters.placeDistrict === 'string') {
    out.filter.push({ term: { placeDistricts: filters.placeDistrict } });
  }
  return out;
}

// ─── Where each search looks for the words ──────────────────────────────────

/**
 * The job search's fields (lib/search-query.ts). Before the jobs index is
 * rebuilt with `descriptionText`, the old HTML fields are searched instead.
 * Places count a little ("web developer pune" ranks Pune's first),
 * "title:", "skill:", "company:", "location:", "description:" search one
 * field, and a company name typed apart is found written together.
 */
function jobSearchFields(indexed: Set<string>): SearchFields {
  const body = indexed.has('descriptionText')
    ? ['descriptionText']
    : ['description', 'requirements', 'keyResponsibilities'];
  // The role (28 Nov 2026) is searched as the title is, a step below it,
  // once the index has it
  const hasRole = indexed.has('role');
  const title = ['title.exact^2', 'title', ...(hasRole ? ['role.exact^1.5', 'role'] : [])];
  const skills = ['skills.text', 'skills'];
  const company = ['companyName', 'clientCompanyName'];
  const place = ['location', 'additionalLocations'];
  return {
    phrase: [
      'title.exact^3',
      'title^2',
      ...(hasRole ? ['role.exact^2'] : []),
      'companyName.exact',
      'skills.text',
    ],
    primary: [
      'title^4',
      ...(hasRole ? ['role^3'] : []),
      'skills.text^3',
      'companyName^2',
      'clientCompanyName^2',
    ],
    all: [
      'title^4',
      ...(hasRole ? ['role^3'] : []),
      'skills.text^3',
      'skills^3',
      'companyName^2',
      'clientCompanyName^1.5',
      'tags^1.5',
      'location^0.5',
      'additionalLocations^0.3',
      ...body,
    ],
    fuzzy: ['title^3', 'skills.text^2', 'companyName'],
    prefix: 'title.exact',
    partial: 'title.autocomplete',
    exactKeyword: 'title.keyword',
    scopes: {
      title,
      role: title,
      skill: skills,
      skills,
      company,
      employer: company,
      location: place,
      city: place,
      description: body,
    },
    // "JP Morgan" finds "JPMorgan Chase"
    joined: company,
  };
}

/** What the job search marks in its results (the text the cards show). */
const JOB_HIGHLIGHT_FIELDS = {
  title: { number_of_fragments: 0 },
  companyName: { number_of_fragments: 0 },
  clientCompanyName: { number_of_fragments: 0 },
  'skills.text': { number_of_fragments: 0 },
  location: { number_of_fragments: 0 },
  descriptionText: { fragment_size: 180, number_of_fragments: 1 },
};

/** "name:", "title:", "skill:", "company:", "location:", "education:", "certification:" in a CV search. */
const CANDIDATE_SCOPES: Record<string, string[]> = (() => {
  const title = ['headline', 'currentRole'];
  const skills = ['skills.text', 'skills'];
  const company = ['currentCompany', 'experienceText'];
  const place = ['currentLocation'];
  const education = ['educationText'];
  const certification = ['certificationText'];
  return {
    name: ['fullName'],
    title,
    role: title,
    designation: ['currentRole', 'headline'],
    skill: skills,
    skills,
    company,
    employer: company,
    location: place,
    city: place,
    education,
    degree: education,
    college: education,
    certification,
    cert: certification,
  };
})();

/** The CV search's fields, by the keyword's scope (searchCandidates). */
const CANDIDATE_SEARCH_FIELDS: Record<string, SearchFields> = {
  all: {
    phrase: ['fullName^3', 'headline.exact^2', 'currentRole.exact^2', 'headline', 'currentRole'],
    primary: ['fullName^4', 'headline^3', 'currentRole^3', 'skills.text^3', 'currentCompany^2'],
    all: [
      'fullName^4',
      'headline^3',
      'currentRole^3',
      'skills.text^3',
      'skills^3',
      'currentCompany^2',
      'experienceText^1.5',
      'educationText',
      'certificationText',
      'currentLocation^0.5',
      'bio',
    ],
    fuzzy: ['fullName^2', 'headline^2', 'currentRole^2', 'skills.text^2', 'currentCompany'],
    prefix: 'headline.exact',
    partial: 'currentRole.autocomplete',
    exactKeyword: 'currentRole.keyword',
    scopes: CANDIDATE_SCOPES,
  },
  title: {
    phrase: ['headline.exact^2', 'currentRole.exact^2', 'headline', 'currentRole'],
    primary: ['headline^3', 'currentRole^3'],
    all: ['headline^3', 'currentRole^3', 'experienceText'],
    fuzzy: ['headline', 'currentRole'],
    prefix: 'headline.exact',
    exactKeyword: 'currentRole.keyword',
    scopes: CANDIDATE_SCOPES,
  },
  skills: {
    phrase: ['skills.text'],
    primary: ['skills.text^3', 'skills^3'],
    all: ['skills.text^3', 'skills^3', 'certificationText'],
    fuzzy: ['skills.text'],
    scopes: CANDIDATE_SCOPES,
  },
  designation: {
    phrase: ['currentRole.exact^2', 'currentRole', 'headline'],
    primary: ['currentRole^3', 'headline^2'],
    all: ['currentRole^3', 'headline^2', 'experienceText'],
    fuzzy: ['currentRole', 'headline'],
    prefix: 'currentRole.exact',
    exactKeyword: 'currentRole.keyword',
    scopes: CANDIDATE_SCOPES,
  },
  company: {
    phrase: ['currentCompany.exact^2', 'currentCompany', 'experienceText'],
    primary: ['currentCompany^3'],
    all: ['currentCompany^3', 'experienceText^2'],
    fuzzy: ['currentCompany'],
    partial: 'currentCompany.autocomplete',
    exactKeyword: 'currentCompany.keyword',
    scopes: CANDIDATE_SCOPES,
  },
};

const CANDIDATE_HIGHLIGHT_FIELDS = {
  fullName: { number_of_fragments: 0 },
  headline: { number_of_fragments: 0 },
  currentRole: { number_of_fragments: 0 },
  currentCompany: { number_of_fragments: 0 },
  currentLocation: { number_of_fragments: 0 },
  'skills.text': { number_of_fragments: 0 },
  experienceText: { fragment_size: 140, number_of_fragments: 2 },
  educationText: { fragment_size: 140, number_of_fragments: 1 },
  certificationText: { fragment_size: 140, number_of_fragments: 1 },
  // Not the bio: a phone number or email written there would show in a
  // fragment before the contact paywall decides. It's searched, not marked.
};

/**
 * The company search's fields. Before the rebuild, the old ones. "name:",
 * "industry:", "city:", "tech:" search one field; the exact name ranks first.
 */
function companySearchFields(indexed: Set<string>): SearchFields {
  const rebuilt = indexed.has('descriptionText');
  const industry = rebuilt ? ['industry.text', 'subIndustry.text'] : ['industry'];
  const tech = rebuilt ? ['techStack.text'] : ['techStack'];
  const place = ['headquarters'];
  return {
    phrase: ['companyName^3', 'tagline'],
    primary: ['companyName^5', 'tagline^2', ...(rebuilt ? ['industry.text^2'] : ['industry^2'])],
    all: rebuilt
      ? [
          'companyName^5',
          'industry^2',
          'industry.text^2',
          'subIndustry.text',
          'tagline^2',
          'specialties.text^1.5',
          'techStack.text',
          'productsServices.text',
          'headquarters^0.5',
          'descriptionText',
        ]
      : [
          'companyName^5',
          'industry^2',
          'tagline^2',
          'techStack',
          'headquarters^0.5',
          'description',
        ],
    fuzzy: ['companyName^3', 'tagline'],
    prefix: 'companyName',
    partial: 'companyName.autocomplete',
    exactKeyword: 'companyName.keyword',
    scopes: {
      name: ['companyName'],
      company: ['companyName'],
      industry,
      city: place,
      location: place,
      tech,
      stack: tech,
      ...(rebuilt ? { specialty: ['specialties.text'], product: ['productsServices.text'] } : {}),
    },
  };
}

const COMPANY_HIGHLIGHT_FIELDS = {
  companyName: { number_of_fragments: 0 },
  tagline: { number_of_fragments: 0 },
  'industry.text': { number_of_fragments: 0 },
  'specialties.text': { number_of_fragments: 0 },
  headquarters: { number_of_fragments: 0 },
  descriptionText: { fragment_size: 160, number_of_fragments: 1 },
};

/**
 * How results are marked: the unified highlighter over the words the search
 * matched on (typos, synonyms and stems included), the text HTML-escaped so
 * only <mark> is markup (the frontend renders nothing else).
 */
function highlightFor(query: Record<string, unknown> | null, fields: Record<string, unknown>) {
  return {
    type: 'unified',
    pre_tags: ['<mark>'],
    post_tags: ['</mark>'],
    encoder: 'html',
    require_field_match: false,
    ...(query ? { highlight_query: query } : {}),
    fields,
  };
}

/** What the CV search answers. */
export interface CandidateSearchResult extends SearchCorrection {
  hits: any[];
  total: number;
  facets: SearchFacets;
  /** What the location box was read as, and the "open to anywhere in India" count */
  places?: PlaceSearchSummary;
}

/** What the company search answers. */
export interface CompanySearchResult extends SearchCorrection {
  hits: any[];
  total: number;
  facets: SearchFacets;
  /** What the location box was read as */
  places?: PlaceSearchSummary;
}

/**
 * Related searches from the `related` aggregation: titles that stand out
 * among the matches, one per name however it's written, not the words
 * searched, at most six.
 */
function relatedSearchesOf(agg: any, typed: string): string[] {
  let d = agg;
  while (d && !d.titles && d.inner) d = d.inner;
  const buckets: SuggestionBucket[] = d?.titles?.buckets ?? [];
  const typedKey = suggestionKey(typed);
  const seen = new Set<string>([typedKey]);
  const related: string[] = [];
  for (const b of buckets) {
    if (typeof b.key !== 'string') continue;
    const text = withoutQualifier(b.key).trim();
    const key = suggestionKey(text);
    if (!key || seen.has(key) || text.length > 60) continue;
    seen.add(key);
    related.push(text);
    if (related.length === 6) break;
  }
  return related;
}

/**
 * What a signed-in candidate's profile says about the jobs they want: what
 * personal ranking reads (job.service personalPrefs).
 */
export interface CandidateSearchPrefs {
  /** Their skills, as written (at most 30) */
  skills: string[];
  /** Places they want or live in, under every name they go by */
  places: string[];
  /** The same places as the jobs index files cities ("Bengaluru") */
  cities: string[];
  /** Years of experience; null when the profile doesn't say */
  experienceYears: number | null;
  jobTypes: string[];
  workModes: string[];
  functionalArea: string | null;
  industries: string[];
}

/**
 * Whether a job search is ordered by relevance (its score), the order the
 * sort falls back to, rather than by date, pay or distance (searchJobs).
 */
function ordersByScore(
  filters: { sortBy?: unknown; latitude?: unknown; longitude?: unknown } | null | undefined
): boolean {
  const sortBy = filters?.sortBy;
  if (sortBy === 'distance' && filters?.latitude && filters?.longitude) return false;
  return !(sortBy === 'date' || sortBy === 'salary' || sortBy === 'salary_asc');
}

/**
 * The ranking functions a candidate's profile adds: their skills (more for
 * three or more), their places, their experience within a year of the job's
 * range, their work modes and job types, their functional area and
 * industries. Score only: a job that fits none of it still shows.
 */
function personalFunctions(
  prefs: CandidateSearchPrefs | null | undefined,
  indexed: Set<string>
): any[] {
  if (!prefs) return [];
  const functions: any[] = [];
  const skills = prefs.skills.slice(0, 30);
  if (skills.length > 0) {
    const fitting = (count: number) => ({
      bool: {
        should: skills.map((skill) => ({ match_phrase: { 'skills.text': skill } })),
        minimum_should_match: count,
      },
    });
    functions.push({ filter: fitting(1), weight: 8 });
    if (skills.length >= 3) functions.push({ filter: fitting(3), weight: 6 });
  }
  const placeClauses = [
    ...(prefs.cities.length && indexed.has('placeCities')
      ? [{ terms: { placeCities: prefs.cities.slice(0, 20) } }]
      : []),
    ...prefs.places.slice(0, 10).map((place) => ({ match_phrase: { location: place } })),
  ];
  if (placeClauses.length > 0) {
    functions.push({
      filter: { bool: { should: placeClauses, minimum_should_match: 1 } },
      weight: 8,
    });
  }
  if (prefs.experienceYears !== null && prefs.experienceYears > 0) {
    const years = prefs.experienceYears;
    functions.push({
      filter: {
        bool: {
          filter: [{ range: { experienceMin: { lte: years + 1 } } }],
          should: [
            { range: { experienceMax: { gte: Math.max(0, years - 1) } } },
            { bool: { must_not: [{ exists: { field: 'experienceMax' } }] } },
          ],
          minimum_should_match: 1,
          must_not: [{ term: { experienceKnown: false } }],
        },
      },
      weight: 6,
    });
  }
  if (prefs.workModes.length > 0) {
    functions.push({ filter: { terms: { workMode: prefs.workModes } }, weight: 3 });
  }
  if (prefs.jobTypes.length > 0) {
    functions.push({ filter: { terms: { type: prefs.jobTypes } }, weight: 3 });
  }
  if (prefs.functionalArea) {
    functions.push({ filter: { term: { functionalArea: prefs.functionalArea } }, weight: 3 });
  }
  if (prefs.industries.length > 0) {
    functions.push({
      filter: {
        bool: {
          should: prefs.industries.slice(0, 10).map((industry) => ({
            term: { industry: { value: industry, case_insensitive: true } },
          })),
          minimum_should_match: 1,
        },
      },
      weight: 2,
    });
  }
  return functions;
}

/** Other cities where the same company posts the same role (a card's "+N more locations"). */
export interface OtherLocations {
  /** Distinct other places among the postings read */
  count: number;
  /** More postings exist than were read (show "count+") */
  more: boolean;
  items: Array<{ id: string; slug: string | null; location: string }>;
}

/** What the job search answers. */
export interface JobSearchResult extends SearchCorrection {
  hits: any[];
  total: number;
  facets: SearchFacets;
  /** Titles that stand out among the matches: "related searches" (text searches only) */
  relatedSearches?: string[];
  /** Ranked for a signed-in candidate's profile */
  personalized?: boolean;
  /** Where the next page starts (search_after), null on the last */
  nextCursor?: string | null;
  /** The landing catalogue's counts (options.facets) */
  landingFacets?: LandingFacets;
  /** Companies hiring among the matches, most jobs first (options.companies) */
  companies?: JobSearchCompany[];
  /**
   * The listed company the words name, with its open jobs (the search pages,
   * options.nameCompanies): one with none says so instead of leaving the
   * results to explain
   */
  namedCompany?: NamedCompanySummary;
}

/** A listed company a search's words name (searchJobs options.nameCompanies). */
export interface NamedCompanySummary {
  id: string;
  name: string;
  /** Its page: /companies/{slug} */
  slug: string | null;
  logo: string | null;
  /** Its jobs anyone can find, whatever else the search asks */
  openJobs: number;
}

/** The companies a search's words name, as the search ranks them (namedJobCompanies). */
interface NamedJobCompanies {
  /** Every company named: their jobs match however the name was typed */
  ids: string[];
  /** Their jobs come first (not when the name is also a skill other jobs ask for) */
  first: boolean;
  /** The listed one to name back: most open jobs first */
  company: NamedCompanySummary | null;
}

/**
 * A company's name that is also a skill on this many other open jobs
 * ("MongoDB", "Snowflake", "Redis") is searched as the skill: its jobs match
 * but don't come first.
 */
const SKILL_SEARCH_MIN_JOBS = 5;

/** Sorts the jobs of the companies in `params.ids` first (searchJobs). */
const NAMED_COMPANY_FIRST =
  "def v = doc['companyId.keyword']; return v.size() > 0 && params.ids.contains(v.value) ? 1 : 0;";

/** A company hiring on the job search, for its Company filter (searchJobs options.companies). */
export interface JobSearchCompany {
  id: string;
  name: string;
  logo: string | null;
  /** Its jobs among the search's matches */
  jobs: number;
}

/** A search that found nothing, retried: corrected or loosened (searchJobs…). */
export interface SearchCorrection {
  /** Searched instead of the words typed, which found nothing */
  correctedQuery?: string;
  /** What was typed */
  originalQuery?: string;
  /** Nothing matched every word: these match some of them */
  relaxed?: boolean;
}

/** Which "did you mean" fields each index checks a correction against. */
const DID_YOU_MEAN_FIELDS: Record<string, Array<{ field: string; match: string }>> = {
  [ELASTIC_INDICES.JOBS]: [
    { field: 'title.trigram', match: 'title' },
    { field: 'skills.trigram', match: 'skills.text' },
  ],
  [ELASTIC_INDICES.CANDIDATES]: [
    { field: 'headline.trigram', match: 'headline' },
    { field: 'currentRole.trigram', match: 'currentRole' },
    { field: 'skills.trigram', match: 'skills.text' },
  ],
  [ELASTIC_INDICES.EMPLOYERS]: [{ field: 'companyName.trigram', match: 'companyName' }],
};

/** A field each index gains in the same rebuild as its trigram fields. */
const REBUILT_WITH_TRIGRAMS: Record<string, string> = {
  [ELASTIC_INDICES.JOBS]: 'descriptionText',
  [ELASTIC_INDICES.CANDIDATES]: 'experienceText',
  [ELASTIC_INDICES.EMPLOYERS]: 'descriptionText',
};

/** Jobs anyone can find: open, public, listed and not past their deadline. */
const LISTED_JOB_FILTERS = [
  { term: { status: JOB_STATUS.OPEN } },
  { terms: { postingVisibility: ['PUBLIC', 'BOTH'] } },
  {
    bool: {
      should: [
        { term: { publicSearchable: true } },
        { bool: { must_not: [{ exists: { field: 'publicSearchable' } }] } },
      ],
      minimum_should_match: 1,
    },
  },
  {
    bool: {
      should: [
        { range: { expiresAt: { gt: 'now' } } },
        { bool: { must_not: [{ exists: { field: 'expiresAt' } }] } },
      ],
      minimum_should_match: 1,
    },
  },
];

/** Companies the public pages list (a company hidden by its owner or a hold isn't). */
const PUBLIC_COMPANY_FILTER = {
  bool: {
    should: [
      { term: { publicSearchable: true } },
      { bool: { must_not: [{ exists: { field: 'publicSearchable' } }] } },
    ],
    minimum_should_match: 1,
  },
};

// ─── Suggestions as a person types ──────────────────────────────────────────

/** A terms-aggregation bucket: a value and how many documents have it. */
interface SuggestionBucket {
  key: string;
  doc_count: number;
}

/** The same suggestion however it's written: case, spacing and punctuation aside. */
function suggestionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}#+]+/gu, ' ')
    .trim();
}

/** A value with what it says in brackets left off: "Web Developer (Remote)" → "Web Developer". */
function withoutQualifier(text: string): string {
  const bare = text
    .replace(/\s*[([{][^)\]}]*[)\]}]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return bare.length >= 2 ? bare : text.trim();
}

/**
 * How well a suggestion fits what's typed, best first: 0 starts with it,
 * 1 has it at a word's start ("Senior Web Developer" for "web dev"), 2
 * contains it, 3 doesn't contain it as typed.
 */
function suggestionRank(text: string, typed: string): number {
  const t = suggestionKey(text);
  const q = suggestionKey(typed);
  if (!q) return 3;
  if (t.startsWith(q)) return 0;
  if (t.includes(` ${q}`)) return 1;
  if (t.includes(q)) return 2;
  // Every typed word starts some word of the suggestion ("dev web" → "Web Developer")
  const words = t.split(' ');
  const typedWords = q.split(' ');
  if (typedWords.every((w) => words.some((x) => x.startsWith(w)))) return 2;
  return 3;
}

/** Whether a suggestion is a typo away from what's typed, word by word. */
function nearTyped(text: string, typed: string): boolean {
  const words = suggestionKey(text).split(' ');
  return suggestionKey(typed)
    .split(' ')
    .filter(Boolean)
    .every((w) => {
      const allowed = w.length <= 4 ? 1 : 2;
      // Against the word's start, so a typo in a half-typed word counts too
      return words.some(
        (x) => x.startsWith(w) || levenshtein(w, x.slice(0, w.length + 1)) <= allowed
      );
    });
}

/**
 * Buckets as suggestions: best fit first, then the most common; one per
 * name however it's written, a bracketed qualifier merged into the bare name
 * ("Web Developer (Remote)" counts for "Web Developer"). `matching` keeps
 * only what contains the typed words (a skills aggregation brings each job's
 * other skills along); `near` keeps only what's a typo away from them.
 */
function rankSuggestions(
  buckets: SuggestionBucket[],
  typed: string,
  type: AutocompleteResult['type'],
  max: number,
  opts: { matching?: boolean; near?: boolean } = {}
): AutocompleteResult[] {
  const merged = new Map<string, { text: string; count: number; best: number }>();
  for (const b of buckets) {
    if (typeof b.key !== 'string' || !b.key.trim()) continue;
    const text = withoutQualifier(b.key);
    const key = suggestionKey(text);
    if (!key) continue;
    const seen = merged.get(key);
    if (seen) {
      seen.count += b.doc_count;
      // The most common spelling names it
      if (b.doc_count > seen.best) {
        seen.text = text;
        seen.best = b.doc_count;
      }
    } else merged.set(key, { text, count: b.doc_count, best: b.doc_count });
  }
  return [...merged.values()]
    .map((s) => ({ ...s, rank: suggestionRank(s.text, typed) }))
    .filter((s) => (opts.matching ? s.rank < 3 : true))
    .filter((s) => (opts.near ? s.rank < 3 || nearTyped(s.text, typed) : true))
    .sort((a, b) => a.rank - b.rank || b.count - a.count || a.text.length - b.text.length)
    .slice(0, max)
    .map((s) => ({ text: s.text, type, count: s.count }));
}

// ─── Search Service ─────────────────────────────────────────────────────────

class SearchService {
  /**
   * The fields the live jobs index maps (refreshed every minute), so a query
   * never names a field the index behind the alias doesn't have yet: after a
   * layout change, search answers from the old index until the rebuilt one
   * takes over.
   */
  /** Whether the live jobs index files jobs' places yet (jobPlaceFields; a rebuild adds them). */
  async jobPlacesIndexed(): Promise<boolean> {
    return (await this.jobIndexFields()).has('placeStates');
  }

  /**
   * Whether an index files records under the place search's ids yet
   * (services/places): the deploy that adds them rebuilds the index in the
   * background, and until it switches over a place search matches as before.
   */
  async placeIdsIndexed(index: 'jobs' | 'candidates' | 'companies'): Promise<boolean> {
    const alias =
      index === 'jobs'
        ? ELASTIC_INDICES.JOBS
        : index === 'candidates'
          ? ELASTIC_INDICES.CANDIDATES
          : ELASTIC_INDICES.EMPLOYERS;
    return (await this.indexFields(alias)).has(
      index === 'candidates' ? 'livePlaceIds' : 'placeIds'
    );
  }

  /**
   * Optional caps on external jobs in the first ten results: all of them
   * (Settings → ranking; off at launch) and each source's own (its policy's
   * ranking.maxShareTop10). The excess moves below the tenth place. The
   * companies in `exempt` (the one the words name) keep their places. Also
   * applied to a candidate's results after their re-ranking (job.service).
   */
  async capExternalShare<T extends Record<string, any>>(
    hits: T[],
    exempt: ReadonlySet<string> = new Set()
  ): Promise<T[]> {
    if (!hits.some((h) => h.origin === 'EXTERNAL')) return hits;
    const ingest = await getGlobalSettings().catch(() => null);
    const cap = ingest?.ranking.maxExternalShareTop10;
    const sourceCaps = await sourceShareCaps().catch(() => new Map<string, number>());
    if ((cap === null || cap === undefined) && !sourceCaps.size) return hits;
    const allowed = cap !== null && cap !== undefined ? Math.floor((cap / 100) * 10) : 10;
    const top: T[] = [];
    const pushedDown: T[] = [];
    const perSource = new Map<string, number>();
    for (const hit of hits) {
      const external = hit.origin === 'EXTERNAL' && !exempt.has(hit.companyId);
      const sourceCap = external && hit.sourceKey ? sourceCaps.get(hit.sourceKey) : undefined;
      const overAll = external && top.filter((h) => h.origin === 'EXTERNAL').length >= allowed;
      const overSource =
        sourceCap !== undefined &&
        (perSource.get(hit.sourceKey) ?? 0) >= Math.floor((sourceCap / 100) * 10);
      if (top.length < 10 && (overAll || overSource)) {
        pushedDown.push(hit);
        continue;
      }
      if (top.length < 10 && external && hit.sourceKey) {
        perSource.set(hit.sourceKey, (perSource.get(hit.sourceKey) ?? 0) + 1);
      }
      top.push(hit);
    }
    return [...top.slice(0, 10), ...pushedDown, ...top.slice(10)];
  }

  private async jobIndexFields(): Promise<Set<string>> {
    return this.indexFields(ELASTIC_INDICES.JOBS);
  }

  private indexFieldCache = new Map<string, { at: number; fields: Set<string> }>();

  /**
   * The top-level fields an index's live layout has (kept a minute). A new
   * field exists once the index has been rebuilt with it; until then the
   * searches read the old layout's fields instead.
   */
  private async indexFields(index: string): Promise<Set<string>> {
    const held = this.indexFieldCache.get(index);
    if (held && Date.now() - held.at < 60_000) return held.fields;
    try {
      const res = (await elasticClient.indices.getMapping({ index })) as Record<
        string,
        { mappings?: { properties?: Record<string, { fields?: Record<string, unknown> }> } }
      >;
      // Top-level fields and their subfields ("companyName.sort")
      const fields = new Set<string>();
      for (const idx of Object.values(res)) {
        for (const [key, def] of Object.entries(idx.mappings?.properties ?? {})) {
          fields.add(key);
          for (const sub of Object.keys(def?.fields ?? {})) fields.add(`${key}.${sub}`);
        }
      }
      this.indexFieldCache.set(index, { at: Date.now(), fields });
      return fields;
    } catch {
      return held?.fields ?? new Set();
    }
  }

  // ─── Index Initialization ───────────────────────────────────────────

  /**
   * Settings + mappings of the jobs index. Their fingerprint names the live
   * index, so a change here rebuilds that index (and only it) on the next
   * deploy — see search-index-lifecycle.ts.
   */
  private jobIndexBody(): IndexBody {
    return {
      settings: INDEX_SETTINGS,
      mappings: {
        // The place data's version: new place data rebuilds the index, every
        // record filed afresh (services/places/model.ts placeModelVersion)
        _meta: { places: placeModelVersion() },
        properties: {
          id: { type: 'keyword' },
          title: {
            type: 'text',
            analyzer: 'synonym_analyzer',
            search_analyzer: 'synonym_search_analyzer',
            fields: {
              autocomplete: AUTOCOMPLETE_FIELD,
              keyword: { type: 'keyword' },
              // The title any case: one role posted in several cities groups by it
              lower: { type: 'keyword', normalizer: 'sort_normalizer' },
              exact: EXACT_FIELD,
              trigram: TRIGRAM_FIELD,
            },
          },
          // As written (HTML). Searched and marked through descriptionText:
          // HTML tag names ("strong", "li") were matched as words.
          description: { type: 'text', analyzer: 'job_analyzer' },
          requirements: { type: 'text', analyzer: 'job_analyzer' },
          keyResponsibilities: { type: 'text', analyzer: 'job_analyzer' },
          descriptionText: SEARCHED_TEXT_FIELD,
          // Another name for the role (28 Nov 2026, docs/benefits-and-job-fields):
          // searched as the title is
          role: {
            type: 'text',
            analyzer: 'synonym_analyzer',
            search_analyzer: 'synonym_search_analyzer',
            fields: { keyword: { type: 'keyword' }, exact: EXACT_FIELD },
          },
          // The job summary: cards show it; searched through descriptionText
          summary: { type: 'text', index: false },
          companyName: {
            type: 'text',
            fields: {
              autocomplete: AUTOCOMPLETE_FIELD,
              keyword: { type: 'keyword' },
              exact: EXACT_FIELD,
            },
          },
          location: {
            type: 'text',
            fields: {
              keyword: { type: 'keyword' },
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
            },
          },
          type: { type: 'keyword' },
          industry: { type: 'keyword' },
          department: { type: 'keyword' },
          roleCategory: { type: 'keyword' },
          salaryMin: { type: 'double' },
          salaryMax: { type: 'double' },
          salaryType: { type: 'keyword' },
          salaryDisclosed: { type: 'boolean' },
          experienceMin: { type: 'integer' },
          experienceMax: { type: 'integer' },
          experienceLevel: { type: 'keyword' },
          educationRequired: { type: 'keyword' },
          skills: SKILLS_FIELD,
          niceToHaveSkills: { type: 'keyword' },
          certificationsRequired: { type: 'keyword' },
          tags: { type: 'keyword' },
          isRemote: { type: 'boolean' },
          workMode: { type: 'keyword' },
          shiftType: { type: 'keyword' },
          numberOfOpenings: { type: 'integer' },
          urgencyLevel: { type: 'keyword' },
          isFeatured: { type: 'boolean' },
          isPremium: { type: 'boolean' },
          isWalkIn: { type: 'boolean' },
          applicationDeadline: { type: 'date' },
          travelRequired: { type: 'boolean' },
          relocationAssistance: { type: 'boolean' },
          jobPerks: { type: 'keyword' },
          // What the job offers and its company's where it shows them
          // (benefits-catalog.ts): the Benefits filter, its counts, the cards
          benefitKeys: { type: 'keyword' },
          languagesRequired: {
            type: 'nested',
            properties: { language: { type: 'keyword' }, proficiency: { type: 'keyword' } },
          },
          currency: { type: 'keyword' },
          preferredEducationField: { type: 'keyword' },
          companyType: { type: 'keyword' },
          companySize: { type: 'keyword' },
          createdAt: { type: 'date' },
          // When the job went live — what "posted", freshness and "newest"
          // mean in search (a scheduled job is new when it's published).
          publishedAt: { type: 'date' },
          status: { type: 'keyword' },
          // Its own point and the centres of the cities it names (jobGeoFields)
          location_geo: { type: 'geo_point' },
          // "exact" (its own point first) or "city" (city centres only)
          geoPrecision: { type: 'keyword' },
          // Enterprise fields
          functionalArea: { type: 'keyword' },
          ugRequired: { type: 'keyword' },
          pgRequired: { type: 'keyword' },
          specificDegrees: { type: 'keyword' },
          degreeSpecializations: { type: 'keyword' },
          // Years of passing it's open to (27 Nov 2026; employers' own, or read from imported descriptions)
          eligibleBatches: { type: 'integer' },
          // Rupees a year: its salary made yearly, else its description's pay (services/job-pay.ts)
          payYearlyMin: { type: 'double' },
          payYearlyMax: { type: 'double' },
          payYearlyMid: { type: 'double' },
          payFrom: { type: 'keyword' },
          salaryNegotiable: { type: 'boolean' },
          noticePeriodPreference: { type: 'keyword' },
          isConfidential: { type: 'boolean' },
          referenceCode: { type: 'keyword' },
          additionalLocations: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          // Every Indian place the job names, its location and its other
          // locations read by ingest/geo (city, district and state pages).
          placeCities: { type: 'keyword' },
          placeDistricts: { type: 'keyword' },
          placeStates: { type: 'keyword' },
          // The place search (services/places, 3 Dec 2026): every place the
          // job is in, from its town up to India, its regions, "remote" and
          // "abroad"; the most precise place it names; its countries; its
          // cities and states for the Location filter's counts.
          ...PLACE_FIELD_MAPPINGS,
          accommodationProvided: { type: 'boolean' },
          walkInStartDate: { type: 'date' },
          walkInEndDate: { type: 'date' },
          diversityTags: { type: 'keyword' },
          visaSponsorshipAvailable: { type: 'boolean' },
          backgroundCheckRequired: { type: 'boolean' },
          isPwdFriendly: { type: 'boolean' },
          passportRequired: { type: 'boolean' },
          drivingLicenseRequired: { type: 'keyword' },
          ageMin: { type: 'integer' },
          ageMax: { type: 'integer' },
          genderPreference: { type: 'keyword' },
          postingVisibility: { type: 'keyword' },
          applyMethod: { type: 'keyword' },
          scheduledPublishAt: { type: 'date' },
          // Display fields (already indexed but previously unmapped)
          clientCompanyName: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          companyLogo: { type: 'keyword' },
          companyIndustry: { type: 'keyword' },
          companyIsVerified: { type: 'boolean' },
          // Additional searchable fields
          benefits: { type: 'text', analyzer: 'job_analyzer' },
          interviewProcess: { type: 'text' },
          expiresAt: { type: 'date' },
          bondDetails: { type: 'text' },
          // External jobs (external-jobs-free-routes-scope.md §3.5, §3.8; task 1.9).
          // postedAt: when the job was posted (at its source for an external
          // job); publishedAt stays "listed on Hire Adda". Freshness, the
          // posted-date filter and "newest" read postedAt.
          origin: { type: 'keyword' },
          sourceKey: { type: 'keyword' },
          postedAt: { type: 'date' },
          rankWeight: { type: 'float' },
          surfaces: { type: 'keyword' },
          alertEligible: { type: 'boolean' },
          seoMode: { type: 'keyword' },
          companyClaimStatus: { type: 'keyword' },
          experienceKnown: { type: 'boolean' },
          jobTypeKnown: { type: 'boolean' },
          // Attribution shown on the card ("via TeamLease"); never searched.
          sourceName: { type: 'keyword' },
          sourceLabel: { type: 'keyword', index: false },
        },
      },
    };
  }

  /**
   * Settings + mappings of the candidates index. Their fingerprint names the live
   * index, so a change here rebuilds that index (and only it) on the next
   * deploy — see search-index-lifecycle.ts.
   */
  private candidateIndexBody(): IndexBody {
    return {
      settings: INDEX_SETTINGS,
      mappings: {
        // The place data's version: new place data rebuilds the index, every
        // record filed afresh (services/places/model.ts placeModelVersion)
        _meta: { places: placeModelVersion(), pincodes: pincodeDataVersion() },
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          // A name as written: no stemming ("Davies" isn't "davi")
          fullName: {
            type: 'text',
            analyzer: 'exact_analyzer',
            fields: { autocomplete: AUTOCOMPLETE_FIELD },
          },
          headline: {
            ...SEARCHED_TEXT_FIELD,
            fields: { exact: EXACT_FIELD, trigram: TRIGRAM_FIELD },
          },
          bio: SEARCHED_TEXT_FIELD,
          skills: SKILLS_FIELD,
          // What a candidate's history says, flattened to be searched and
          // marked (candidateDocument): past roles and companies, education,
          // certifications. "IIT Bombay" or "worked at Infosys" now match.
          experienceText: SEARCHED_TEXT_FIELD,
          educationText: SEARCHED_TEXT_FIELD,
          certificationText: SEARCHED_TEXT_FIELD,
          currentLocation: {
            type: 'text',
            fields: {
              keyword: { type: 'keyword' },
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
            },
          },
          preferredLocations: { type: 'keyword' },
          experienceYears: { type: 'float' },
          totalExperienceMonths: { type: 'integer' },
          currentRole: {
            ...SEARCHED_TEXT_FIELD,
            fields: {
              keyword: { type: 'keyword' },
              autocomplete: AUTOCOMPLETE_FIELD,
              exact: EXACT_FIELD,
              trigram: TRIGRAM_FIELD,
            },
          },
          currentCompany: {
            type: 'text',
            fields: {
              keyword: { type: 'keyword' },
              autocomplete: AUTOCOMPLETE_FIELD,
              exact: EXACT_FIELD,
            },
          },
          currentIndustry: { type: 'keyword' },
          currentDepartment: { type: 'keyword' },
          functionalArea: { type: 'keyword' },
          currSalary: { type: 'double' },
          expectedSalaryMin: { type: 'double' },
          expectedSalaryMax: { type: 'double' },
          salaryCurrency: { type: 'keyword' },
          languages: { type: 'keyword' },
          education: { type: 'nested' },
          experience: { type: 'nested' },
          gender: { type: 'keyword' },
          noticePeriod: { type: 'keyword' },
          workStatus: { type: 'keyword' },
          hasCareerBreak: { type: 'boolean' },
          willingToRelocate: { type: 'boolean' },
          preferredJobType: { type: 'keyword' },
          preferredWorkMode: { type: 'keyword' },
          preferredShift: { type: 'keyword' },
          preferredIndustries: { type: 'keyword' },
          preferredRoleCategories: { type: 'keyword' },
          disabilityType: { type: 'keyword' },
          city: { type: 'keyword' },
          state: { type: 'keyword' },
          // The place search (services/places): every place they live in (their
          // town up to India) and would work in, open to anywhere in India; their
          // home's precision, countries, cities and states (the Location counts)
          livePlaceIds: { type: 'keyword' },
          preferredPlaceIds: { type: 'keyword' },
          preferredAnywhereInIndia: { type: 'boolean' },
          placeScope: { type: 'keyword' },
          placeCountries: { type: 'keyword' },
          placeCityIds: { type: 'keyword' },
          placeStateIds: { type: 'keyword' },
          certifications: {
            type: 'nested',
            properties: { name: { type: 'keyword' }, issuingOrg: { type: 'keyword' } },
          },
          skillsWithProficiency: {
            type: 'nested',
            properties: {
              skill: { type: 'keyword' },
              proficiency: { type: 'keyword' },
              yearsOfExperience: { type: 'float' },
            },
          },
          servingNoticePeriod: { type: 'boolean' },
          dob: { type: 'date' },
          hasResume: { type: 'boolean' },
          isEmailVerified: { type: 'boolean' },
          isMobileVerified: { type: 'boolean' },
          isWhatsappVerified: { type: 'boolean' },
          dateOfAvailability: { type: 'date' },
          pronouns: { type: 'keyword' },
          category: { type: 'keyword' },
          email: { type: 'keyword' },
          phone: { type: 'keyword' },
          alternatePhone: { type: 'keyword' },
          mobileNumber: { type: 'keyword' },
          whatsappNumber: { type: 'keyword' },
          alternateEmail: { type: 'keyword' },
          openToWork: { type: 'keyword' },
          careerBreakType: { type: 'keyword' },
          isVeteran: { type: 'boolean' },
          hasDrivingLicense: { type: 'boolean' },
          blockedCompanies: { type: 'keyword' },
          // "Hide from these companies" as matched (utils/blocked-companies.ts)
          blockedCompanyKeys: { type: 'keyword' },
          // Employers may find the candidate (candidate-visibility.ts
          // DISCOVERABLE_CANDIDATE): profile not private, resume search on
          searchable: { type: 'boolean' },
          // Anonymous to employers (STAGE-FEATURES EP4): never found by name, company or history
          anonymous: { type: 'boolean' },
          interests: { type: 'keyword' },
          hobbies: { type: 'keyword' },
          publications: {
            type: 'nested',
            properties: { title: { type: 'text' }, publisher: { type: 'text' } },
          },
          patents: {
            type: 'nested',
            properties: {
              title: { type: 'text' },
              patentNumber: { type: 'keyword' },
              status: { type: 'keyword' },
            },
          },
          volunteerExperience: {
            type: 'nested',
            properties: {
              organization: { type: 'text' },
              role: { type: 'text' },
              cause: { type: 'keyword' },
            },
          },
          professionalMemberships: {
            type: 'nested',
            properties: { organization: { type: 'text' } },
          },
          courses: {
            type: 'nested',
            properties: { name: { type: 'text' }, provider: { type: 'text' } },
          },
          testScores: {
            type: 'nested',
            properties: { testName: { type: 'keyword' }, score: { type: 'keyword' } },
          },
          itSkills: {
            type: 'nested',
            properties: {
              technology: {
                type: 'keyword',
                fields: { text: { type: 'text', analyzer: 'synonym_analyzer' } },
              },
              version: { type: 'keyword' },
              experienceYears: { type: 'float' },
            },
          },
          visaStatus: { type: 'keyword' },
          workPermitStatus: { type: 'keyword' },
          profileCompleteness: { type: 'integer' },
          // The career stage (27 Nov 2026; services/career-stage.ts)
          careerStage: { type: 'keyword' },
          careerStageDetail: { type: 'keyword' },
          graduationYear: { type: 'integer' },
          studying: { type: 'boolean' },
          internshipCount: { type: 'integer' },
          projectCount: { type: 'integer' },
          lastActiveAt: { type: 'date' },
          createdAt: { type: 'date' },
          updatedAt: { type: 'date' },
          location_geo: { type: 'geo_point' },
          // New structured fields for matching
          experienceLevel: { type: 'keyword' },
          highestEducationLevel: { type: 'keyword' },
          highestDegree: { type: 'keyword' },
          drivingLicenseType: { type: 'keyword' },
          isPhysicallyChallenged: { type: 'boolean' },
          disabilityPercentage: { type: 'integer' },
          travelWillingnessPercent: { type: 'integer' },
          ownVehicle: { type: 'boolean' },
          nationality: { type: 'keyword' },
          maritalStatus: { type: 'keyword' },
          hasVideoResume: { type: 'boolean' },
          languageProficiency: {
            type: 'nested',
            properties: { language: { type: 'keyword' }, proficiency: { type: 'keyword' } },
          },
          awards: {
            type: 'nested',
            properties: { title: { type: 'text' }, issuer: { type: 'text' } },
          },
        },
      },
    };
  }

  /**
   * Settings + mappings of the employers index. Their fingerprint names the live
   * index, so a change here rebuilds that index (and only it) on the next
   * deploy — see search-index-lifecycle.ts.
   */
  private employerIndexBody(): IndexBody {
    return {
      settings: INDEX_SETTINGS,
      mappings: {
        // The place data's version: new place data rebuilds the index, every
        // record filed afresh (services/places/model.ts placeModelVersion)
        _meta: { places: placeModelVersion(), pincodes: pincodeDataVersion() },
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          accountType: { type: 'keyword' },
          hiringType: { type: 'keyword' },
          companyName: {
            type: 'text',
            analyzer: 'exact_analyzer',
            fields: {
              autocomplete: AUTOCOMPLETE_FIELD,
              keyword: { type: 'keyword' },
              sort: { type: 'keyword', normalizer: 'sort_normalizer' },
              trigram: TRIGRAM_FIELD,
            },
          },
          companyType: { type: 'keyword' },
          tagline: SEARCHED_TEXT_FIELD,
          // Exact values filter and count; their words are searched (.text)
          industry: { type: 'keyword', fields: { text: SEARCHED_TEXT_FIELD } },
          companySize: { type: 'keyword' },
          employeeCount: { type: 'integer' },
          annualRevenueRange: { type: 'keyword' },
          techStack: { type: 'keyword', fields: { text: SEARCHED_TEXT_FIELD } },
          publicSearchable: { type: 'boolean' },
          updatedAt: { type: 'date' },
          descriptionText: SEARCHED_TEXT_FIELD,
          headquarters: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          city: { type: 'keyword' },
          state: { type: 'keyword' },
          // The place search (services/places): every place its offices are in
          ...PLACE_FIELD_MAPPINGS,
          locations: { type: 'keyword' },
          description: { type: 'text' },
          isVerified: { type: 'boolean' },
          website: { type: 'keyword' },
          foundedYear: { type: 'integer' },
          subIndustry: { type: 'keyword', fields: { text: SEARCHED_TEXT_FIELD } },
          specialties: { type: 'keyword', fields: { text: SEARCHED_TEXT_FIELD } },
          fundingStage: { type: 'keyword' },
          investors: { type: 'keyword' },
          productsServices: { type: 'keyword', fields: { text: SEARCHED_TEXT_FIELD } },
          coreValues: { type: 'keyword' },
          parentCompany: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          whyWorkForUs: { type: 'text' },
          careersPageUrl: { type: 'keyword' },
          blogUrl: { type: 'keyword' },
          location_geo: { type: 'geo_point' },
          // Additional employer fields
          benefits: { type: 'keyword' },
          // What the company offers, from the catalogue (28 Nov 2026): the
          // company directory's Benefits filter
          benefitKeys: { type: 'keyword' },
          numberOfOffices: { type: 'integer' },
          totalFundingRaised: { type: 'keyword' },
          companyCulture: { type: 'text' },
          diversityStatement: { type: 'text' },
          stockTicker: { type: 'keyword' },
          missionStatement: { type: 'text' },
        },
      },
    };
  }

  /**
   * Settings + mappings of the suggestions index. Their fingerprint names the live
   * index, so a change here rebuilds that index (and only it) on the next
   * deploy — see search-index-lifecycle.ts.
   */
  private suggestionsIndexBody(): IndexBody {
    // A list entry's text, as typed (edge n-grams per word), inside a word
    // (trigrams) and as words (typos)
    const entryText = {
      type: 'text',
      analyzer: 'suggestion_analyzer',
      search_analyzer: 'suggestion_search_analyzer',
      fields: {
        keyword: { type: 'keyword' },
        raw: { type: 'text', analyzer: 'suggestion_search_analyzer' },
        infix: {
          type: 'text',
          analyzer: 'suggestion_infix_analyzer',
          search_analyzer: 'suggestion_infix_analyzer',
        },
      },
    };
    return {
      settings: {
        analysis: {
          analyzer: {
            suggestion_analyzer: {
              type: 'custom',
              tokenizer: 'suggestion_tokenizer',
              filter: ['lowercase', 'asciifolding'],
            },
            suggestion_search_analyzer: {
              type: 'custom',
              tokenizer: 'standard',
              filter: ['lowercase', 'asciifolding'],
            },
            suggestion_infix_analyzer: {
              type: 'custom',
              tokenizer: 'suggestion_infix_tokenizer',
              filter: ['lowercase', 'asciifolding'],
            },
          },
          tokenizer: {
            suggestion_tokenizer: {
              type: 'edge_ngram',
              min_gram: 1,
              max_gram: 25,
              token_chars: ['letter', 'digit', 'punctuation', 'symbol'],
            },
            suggestion_infix_tokenizer: {
              type: 'ngram',
              min_gram: 3,
              max_gram: 3,
              token_chars: ['letter', 'digit'],
            },
          },
        },
        number_of_shards: 1,
        auto_expand_replicas: '0-1',
        refresh_interval: '5s',
        max_result_window: 10000,
      },
      mappings: {
        properties: {
          // The catalogue entry (SuggestionEntry), its spelling and its
          // other spellings an admin merged into it
          entryId: { type: 'keyword' },
          text: entryText,
          spellings: {
            type: 'text',
            analyzer: 'suggestion_analyzer',
            search_analyzer: 'suggestion_search_analyzer',
          },
          category: { type: 'keyword' },
          // Records using it: people, open jobs, feed-made companies
          count: { type: 'integer' },
          pinned: { type: 'boolean' },
          // Offered to everyone; the index holds live entries only
          live: { type: 'boolean' },
          source: { type: 'keyword' },
          region: { type: 'keyword' },
          parentCategory: { type: 'keyword' },
          metadata: { type: 'object', enabled: false },
          // What the previous version read; kept for its pods during a deploy
          isActive: { type: 'boolean' },
          createdAt: { type: 'date' },
          updatedAt: { type: 'date' },
        },
      },
    };
  }

  // ─── Document Indexing ──────────────────────────────────────────────

  /** Settings → ranking → default external weight, for the documents built next. */
  private async defaultExternalWeight(): Promise<number | undefined> {
    const ingest = await getGlobalSettings().catch(() => null);
    return ingest?.ranking.defaultExternalWeight;
  }

  /** A job's search document — shared by live sync and index rebuilds. */
  private jobDocument(job: any, defaultWeight?: number) {
    // A confidential posting hides its employer, so the company never enters the
    // index: it can't be matched, highlighted, faceted (topCompanies) or returned.
    const company = job.isConfidential ? null : job.company;
    const profile = searchProfileFor({ ...job, company }, { defaultWeight });
    return {
      id: job.id,
      origin: profile.origin,
      sourceKey: profile.sourceKey,
      sourceName: profile.attribution?.sourceName ?? null,
      sourceLabel: profile.attribution?.cardLabel ?? null,
      rankWeight: profile.rankWeight,
      surfaces: profile.surfaces,
      alertEligible: profile.alertEligible,
      seoMode: job.seoMode ?? 'INDEX_MARKUP',
      companyClaimStatus: company?.claimStatus ?? null,
      experienceKnown: job.experienceKnown !== false,
      jobTypeKnown: job.jobTypeKnown !== false,
      // Posted at the source for an external job; otherwise when it went live.
      postedAt: job.sourcePostedAt ?? job.publishedAt ?? job.createdAt,
      companyId: job.isConfidential ? null : job.companyId,
      title: job.title,
      description: job.description,
      requirements: job.requirements,
      keyResponsibilities: job.keyResponsibilities,
      role: job.role || null,
      summary: job.summary || null,
      // What's searched and marked: the text of each, no HTML (the summary and
      // the two skills texts of 28 Nov 2026 too)
      descriptionText: [
        job.summary,
        job.description,
        job.requirements,
        job.keyResponsibilities,
        job.keyTechnicalSkills,
        job.preferredSkillsText,
      ]
        .map((html) => htmlToPlainText(html))
        .filter(Boolean)
        .join('\n\n')
        .slice(0, SEARCHED_TEXT_MAX),
      clientCompanyName: job.isConfidential ? null : job.clientCompanyName || null,
      companyName: company ? company.companyName || '' : null,
      companyLogo: company?.logo || null,
      companyIndustry: company?.industry || null,
      companyIsVerified: company?.isVerified || false,
      location: job.location,
      type: job.type,
      industry: job.industry,
      department: job.department,
      roleCategory: job.roleCategory,
      salaryMin:
        job.salaryMin !== null && job.salaryMin !== undefined ? Number(job.salaryMin) : null,
      salaryMax:
        job.salaryMax !== null && job.salaryMax !== undefined ? Number(job.salaryMax) : null,
      salaryType: job.salaryType,
      salaryDisclosed: job.salaryDisclosed,
      experienceMin: job.experienceMin,
      experienceMax: job.experienceMax,
      experienceLevel: job.experienceLevel,
      educationRequired: job.educationRequired,
      preferredEducationField: job.preferredEducationField,
      currency: job.currency,
      skills: job.skillsRequired,
      niceToHaveSkills: job.niceToHaveSkills,
      certificationsRequired: job.certificationsRequired,
      tags: job.tags,
      isRemote: job.isRemote,
      workMode: job.workMode,
      shiftType: job.shiftType,
      numberOfOpenings: job.numberOfOpenings,
      urgencyLevel: job.urgencyLevel,
      isFeatured: job.isFeatured,
      isPremium: job.isPremium,
      isWalkIn: job.isWalkIn,
      // Public-search SEO fields. `slug` powers the canonical
      // /jobs/{slug} detail URL; `publicSearchable` lets employers
      // opt-out per job from the public board (still indexed for
      // private searches if needed).
      slug: job.slug,
      publicSearchable: job.publicSearchable !== false,
      applicationDeadline: job.applicationDeadline,
      travelRequired: job.travelRequired,
      relocationAssistance: job.relocationAssistance,
      jobPerks: job.jobPerks,
      benefitKeys: jobBenefitKeys(job, company),
      languagesRequired: job.languagesRequired,
      companyType: company?.companyType,
      companySize: company?.companySize,
      createdAt: job.createdAt,
      // Only OPEN jobs are indexed, and those always have publishedAt; the
      // fallback just keeps a stray row from losing its date entirely.
      publishedAt: job.publishedAt ?? job.createdAt,
      status: job.status,
      // Its map points: its own, else the centres of the cities it names
      // (jobGeoFields), so "near me" and the map find form-posted jobs too
      ...jobGeoFields(job),
      // Enterprise fields
      functionalArea: job.functionalArea,
      ugRequired: job.ugRequired,
      pgRequired: job.pgRequired,
      specificDegrees: job.specificDegrees || [],
      degreeSpecializations: job.degreeSpecializations || [],
      eligibleBatches: job.eligibleBatches || [],
      ...jobPayFields(job),
      salaryNegotiable: job.salaryNegotiable,
      noticePeriodPreference: job.noticePeriodPreference || [],
      isConfidential: job.isConfidential,
      referenceCode: job.referenceCode,
      additionalLocations: job.additionalLocations || [],
      ...jobPlaceFields(job.location, job.additionalLocations || []),
      ...placeFieldsSafely('job', job.id, () => jobPlaces(job)),
      accommodationProvided: job.accommodationProvided,
      walkInStartDate: job.walkInStartDate,
      walkInEndDate: job.walkInEndDate,
      diversityTags: job.diversityTags || [],
      visaSponsorshipAvailable: job.visaSponsorshipAvailable,
      backgroundCheckRequired: job.backgroundCheckRequired,
      isPwdFriendly: job.isPwdFriendly,
      passportRequired: job.passportRequired,
      drivingLicenseRequired: job.drivingLicenseRequired,
      ageMin: job.ageMin,
      ageMax: job.ageMax,
      genderPreference: job.genderPreference,
      postingVisibility: job.postingVisibility,
      applyMethod: job.applyMethod,
      scheduledPublishAt: job.scheduledPublishAt,
      // Additional searchable fields
      benefits: job.benefits,
      interviewProcess: job.interviewProcess,
      expiresAt: job.expiresAt,
      bondDetails: job.bondDetails,
    };
  }

  /** A candidate's search document — shared by live sync and index rebuilds. */
  private candidateDocument(profile: any) {
    return {
      id: profile.id,
      userId: profile.userId,
      fullName: `${profile.user?.firstName || ''} ${profile.user?.lastName || ''}`.trim(),
      headline: profile.headline,
      bio: profile.bio,
      skills: profile.skills,
      currentLocation: profile.currentLocation,
      preferredLocations: profile.preferredLocations,
      experienceYears: profile.experienceYears,
      totalExperienceMonths: profile.totalExperienceMonths,
      currentRole: profile.currentRole,
      currentCompany: profile.currentCompany,
      currentIndustry: profile.currentIndustry,
      currentDepartment: profile.currentDepartment,
      functionalArea: profile.functionalArea,
      currSalary:
        profile.currSalary !== null && profile.currSalary !== undefined
          ? Number(profile.currSalary)
          : null,
      expectedSalaryMin:
        profile.expectedSalaryMin !== null && profile.expectedSalaryMin !== undefined
          ? Number(profile.expectedSalaryMin)
          : null,
      expectedSalaryMax:
        profile.expectedSalaryMax !== null && profile.expectedSalaryMax !== undefined
          ? Number(profile.expectedSalaryMax)
          : null,
      salaryCurrency: profile.salaryCurrency,
      languages: profile.languages,
      education: withSearchDates(profile.education, ['startDate', 'endDate']),
      experience: withSearchDates(profile.experience, ['startDate', 'endDate']),
      gender: profile.gender,
      noticePeriod: profile.noticePeriod,
      workStatus: profile.workStatus,
      hasCareerBreak: profile.hasCareerBreak,
      willingToRelocate: profile.willingToRelocate,
      preferredJobType: profile.preferredJobType,
      preferredWorkMode: profile.preferredWorkMode,
      preferredShift: profile.preferredShift,
      preferredIndustries: profile.preferredIndustries,
      preferredRoleCategories: profile.preferredRoleCategories,
      disabilityType: profile.disabilityType,
      city: profile.city,
      state: profile.state,
      ...candidatePlaceDocument(profile),
      certifications: withSearchDates(profile.certifications, ['issueDate', 'expiryDate']),
      // The history flattened, to be searched and marked: one line per entry
      experienceText: historyText(profile.experience, [
        'role',
        'title',
        'designation',
        'company',
        'industry',
        'department',
      ]),
      educationText: historyText(profile.education, [
        'degree',
        'field',
        'fieldOfStudy',
        'specialization',
        'institution',
      ]),
      certificationText: historyText(profile.certifications, ['name', 'issuer', 'issuingOrg']),
      skillsWithProficiency: profile.skillsWithProficiency,
      servingNoticePeriod: profile.servingNoticePeriod,
      dob: profile.dob,
      hasResume: !!profile.resume,
      isEmailVerified: profile.user?.isEmailVerified,
      isMobileVerified: profile.user?.isMobileVerified,
      isWhatsappVerified: profile.user?.isWhatsappVerified,
      dateOfAvailability: profile.dateOfAvailability,
      pronouns: profile.pronouns,
      category: profile.category,
      email: profile.user?.email || '',
      phone: profile.phone || '',
      alternatePhone: profile.alternatePhone || '',
      mobileNumber: profile.user?.mobileNumber || '',
      whatsappNumber: profile.user?.whatsappNumber || '',
      alternateEmail: profile.alternateEmail,
      openToWork: profile.openToWork,
      careerBreakType: profile.careerBreakType,
      isVeteran: profile.isVeteran || false,
      hasDrivingLicense: profile.hasDrivingLicense || false,
      blockedCompanies: profile.blockedCompanies || [],
      blockedCompanyKeys: blockedCompanyKeys(profile.blockedCompanies),
      searchable: profile.profileVisibility !== 'PRIVATE' && profile.resumeSearchable !== false,
      // Anonymous to employers (STAGE-FEATURES EP4): an employer's words never
      // find them by their name, current company or work history
      anonymous: profile.anonymousToEmployers === true,
      interests: profile.interests || [],
      hobbies: profile.hobbies || [],
      itSkills: profile.itSkills,
      publications: profile.publications,
      patents: profile.patents,
      volunteerExperience: profile.volunteerExperience,
      professionalMemberships: profile.professionalMemberships,
      courses: profile.courses,
      testScores: profile.testScores,
      visaStatus: profile.visaStatus,
      workPermitStatus: profile.workPermitStatus,
      profileCompleteness: profile.profileCompleteness || 0,
      // Freshers, final-year students and the year they graduate (27 Nov 2026)
      ...careerStageFields(profile),
      lastActiveAt: profile.user?.lastActiveAt,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
      location_geo:
        profile.latitude && profile.longitude
          ? { lat: profile.latitude, lon: profile.longitude }
          : undefined,
      // New structured fields for matching
      experienceLevel: profile.experienceLevel,
      highestEducationLevel: profile.highestEducationLevel,
      highestDegree: profile.highestDegree,
      drivingLicenseType: profile.drivingLicenseType,
      isPhysicallyChallenged: profile.isPhysicallyChallenged || false,
      disabilityPercentage: profile.disabilityPercentage,
      travelWillingnessPercent: profile.travelWillingnessPercent,
      ownVehicle: profile.ownVehicle || false,
      nationality: profile.nationality,
      maritalStatus: profile.maritalStatus,
      hasVideoResume: !!profile.videoResumeUrl,
      languageProficiency: profile.languageProficiency,
      awards: profile.awards,
    };
  }

  /** A company's search document — shared by live sync and index rebuilds. */
  private employerDocument(company: any) {
    return {
      id: company.id,
      userId: company.userId,
      // Public-search SEO fields — `slug` powers the canonical
      // /companies/{slug} URL; `publicSearchable` is the employer's
      // opt-out flag.
      slug: company.slug,
      publicSearchable: company.publicSearchable !== false,
      accountType: company.accountType,
      hiringType: company.hiringType,
      companyName: company.companyName,
      companyType: company.companyType,
      tagline: company.tagline,
      // Logo (+ variants) need to live in the ES document so the public
      // /companies listing can render the avatar tile. Without this, the
      // listing card falls back to the Building2 placeholder for every
      // row when the search hits ES — the Prisma fallback in
      // public-companies.service was the only path that returned `logo`,
      // which is why the listing has been logo-less on the production
      // surface. Re-indexing on the next employer-profile update fills
      // existing docs; the public-companies.controller catch-all also
      // tolerates an absent field.
      logo: company.logo,
      logoVariants: company.logoVariants,
      industry: company.industry,
      companySize: company.companySize,
      employeeCount: company.employeeCount,
      annualRevenueRange: company.annualRevenueRange,
      techStack: company.techStack,
      headquarters: company.headquarters,
      city: company.city,
      state: company.state,
      locations: company.locations,
      ...placeFieldsSafely('company', company.id, () => companyPlaces(company)),
      description: company.description,
      // What's searched and marked: the description's text, no HTML
      descriptionText: htmlToPlainText(company.description).slice(0, SEARCHED_TEXT_MAX),
      updatedAt: toSearchDate(company.updatedAt),
      isVerified: company.isVerified,
      website: company.website,
      foundedYear: company.foundedYear,
      subIndustry: company.subIndustry,
      specialties: company.specialties || [],
      fundingStage: company.fundingStage,
      investors: company.investors || [],
      productsServices: company.productsServices || [],
      coreValues: company.coreValues || [],
      parentCompany: company.parentCompany,
      whyWorkForUs: company.whyWorkForUs,
      careersPageUrl: company.careersPageUrl,
      blogUrl: company.blogUrl,
      location_geo:
        company.latitude && company.longitude
          ? { lat: company.latitude, lon: company.longitude }
          : undefined,
      // Additional employer fields. What it offers: the names of its list
      // (else its old chips and perks), and their catalogue keys.
      benefits: benefitNames(companyBenefitItems(company)),
      benefitKeys: byBenefitPriority(benefitKeysOf(companyBenefitItems(company))),
      numberOfOffices: company.numberOfOffices,
      totalFundingRaised: company.totalFundingRaised,
      companyCulture: company.companyCulture,
      diversityStatement: company.diversityStatement,
      stockTicker: company.stockTicker,
      missionStatement: company.missionStatement,
    };
  }

  // ─── Autocomplete ───────────────────────────────────────────────────

  // Build a query that matches both prefix (edge_ngram) and fuzzy (typo-tolerant) results
  private _autocompleteQuery(
    autocompleteField: string,
    fuzzyField: string,
    query: string,
    filter?: Record<string, any>
  ) {
    const should: any[] = [
      { match: { [autocompleteField]: { query, operator: 'and', boost: 2 } } },
      { match: { [fuzzyField]: { query, fuzziness: 'AUTO', prefix_length: 1 } } },
    ];
    const boolQuery: any = { should, minimum_should_match: 1 };
    if (filter) boolQuery.filter = filter;
    return { bool: boolQuery };
  }

  /**
   * Suggestions as a person types: job titles, skills, companies and places
   * (or a CV search's skills, places and roles; or company names). What
   * starts with the typed words comes first, then what has them at a word's
   * start, then the rest; near-duplicates are one suggestion ("Web
   * Developer" and "Web Developer (Remote)"). Typos are forgiven only when
   * the words as typed find little, so a typo match never pushes out an
   * exact one.
   */
  async autocomplete(
    query: string,
    type: 'jobs' | 'candidates' | 'companies' | 'all' = 'all',
    limit: number = 10
  ): Promise<AutocompleteResult[]> {
    const q = cleanSearchText(query);
    if (q.length < 2) return [];
    const results: AutocompleteResult[] = [];

    try {
      if (type === 'companies') return await this.companyAutocomplete(q, limit);

      if (type === 'jobs' || type === 'all') {
        // From jobs anyone can find, so a hidden posting's title never shows
        const listed = LISTED_JOB_FILTERS;
        const typedAs = (partial: string, phraseField?: string) => ({
          bool: {
            should: [
              { match: { [partial]: { query: q, operator: 'and' } } },
              ...(phraseField
                ? [{ match_phrase_prefix: { [phraseField]: { query: q, max_expansions: 50 } } }]
                : []),
            ],
            minimum_should_match: 1,
            filter: listed,
          },
        });
        const withTypos = (field: string) => ({
          bool: {
            must: {
              match: {
                [field]: { query: q, fuzziness: 'AUTO', prefix_length: 1, operator: 'and' },
              },
            },
            filter: listed,
          },
        });
        const bucketsOf = (searchQuery: unknown, field: string, size: number) =>
          searchAs(`Search box suggestions (${field.split('.')[0]})`)
            .search({
              index: ELASTIC_INDICES.JOBS,
              query: searchQuery,
              size: 0,
              _source: false,
              aggs: { items: { terms: { field, size } } },
            })
            .then((r: any) => (r.aggregations?.items?.buckets ?? []) as SuggestionBucket[]);

        const [titleB, skillB, companies, placeB] = await Promise.all([
          bucketsOf(typedAs('title.autocomplete', 'title.exact'), 'title.keyword', 40),
          bucketsOf(typedAs('skills.autocomplete'), 'skills', 60),
          // With their ids, for "Jobs at …" (the box's Company filter)
          this.companiesHiring(q, listed, 3),
          bucketsOf(typedAs('location.autocomplete', 'location'), 'location.keyword', 15),
        ]);
        const titles = rankSuggestions(titleB, q, 'job_title', 6);
        // A job's other skills come along in its bucket: only the matching ones
        const skills = rankSuggestions(skillB, q, 'skill', 4, { matching: true });
        const places = rankSuggestions(placeB, q, 'location', 3, { matching: true });

        if (titles.length + skills.length < 3) {
          const [typoTitles, typoSkills] = await Promise.all([
            bucketsOf(withTypos('title'), 'title.keyword', 20),
            bucketsOf(withTypos('skills.text'), 'skills', 40),
          ]);
          titles.push(...rankSuggestions(typoTitles, q, 'job_title', 4, { near: true }));
          skills.push(...rankSuggestions(typoSkills, q, 'skill', 3, { near: true }));
        }
        // As the suggestion lists allow: nothing an admin rejected
        const allowed = await Promise.all([
          this.allowedByLists('job_title', titles),
          this.allowedByLists('skill', skills),
          this.allowedByLists('company', companies),
          this.allowedByLists('location', places),
        ]);
        results.push(...allowed.flat());
      }

      if (type === 'candidates') {
        const [skillRes, locRes, roleRes] = await Promise.all([
          searchAs('Candidate search box suggestions (skills)').search({
            index: ELASTIC_INDICES.CANDIDATES,
            query: this._autocompleteQuery('skills.autocomplete', 'skills.text', q),
            _source: false,
            size: 0,
            aggs: { items: { terms: { field: 'skills', size: 60 } } },
          }),
          searchAs('Candidate search box suggestions (location)').search({
            index: ELASTIC_INDICES.CANDIDATES,
            query: this._autocompleteQuery('currentLocation.autocomplete', 'currentLocation', q),
            _source: false,
            size: 0,
            aggs: { items: { terms: { field: 'currentLocation.keyword', size: 20 } } },
          }),
          searchAs('Candidate search box suggestions (role)').search({
            index: ELASTIC_INDICES.CANDIDATES,
            query: this._autocompleteQuery('currentRole.autocomplete', 'currentRole', q),
            _source: false,
            size: 0,
            aggs: { items: { terms: { field: 'currentRole.keyword', size: 30 } } },
          }),
        ]);
        // Typos forgiven here (the queries are fuzzy), but a profile's other
        // skills or a role nowhere near the words are left out
        const bucketsIn = (r: any) => (r.aggregations?.items?.buckets ?? []) as SuggestionBucket[];
        // From people's profiles: as the lists allow, and only what 2 people
        // use or the lists offer anyway (a value one person typed stays theirs)
        const allowed = await Promise.all([
          this.allowedByLists(
            'role_category',
            rankSuggestions(bucketsIn(roleRes), q, 'job_title', 5, { near: true }),
            { people: true }
          ),
          this.allowedByLists(
            'skill',
            rankSuggestions(bucketsIn(skillRes), q, 'skill', 5, { near: true }),
            { people: true }
          ),
          this.allowedByLists(
            'location',
            rankSuggestions(bucketsIn(locRes), q, 'location', 3, { near: true }),
            { people: true }
          ),
        ]);
        results.push(...allowed.flat());
      }

      // Topped up from the suggestion lists when the jobs gave few
      if (results.length < limit && type !== 'candidates') {
        const remaining = limit - results.length;
        const perType = Math.max(2, Math.ceil(remaining / 4));
        const existingTexts = new Set(results.map((r) => suggestionKey(r.text)));
        const lists: Array<[SuggestionList, AutocompleteResult['type']]> = [
          ['job_title', 'job_title'],
          ['skill', 'skill'],
          ['company', 'company'],
          ['location', 'location'],
        ];
        const topUps = await Promise.all(lists.map(([list]) => this.listTopUp(list, q, perType)));
        lists.forEach(([, kind], i) => {
          for (const { text } of topUps[i]) {
            if (!existingTexts.has(suggestionKey(text))) {
              existingTexts.add(suggestionKey(text));
              results.push({ text, type: kind, count: 0 });
            }
          }
        });
      }

      // One of each, in the order built: titles, skills, companies, places
      const seen = new Set<string>();
      return results
        .filter((r) => {
          const k = `${r.type}:${suggestionKey(r.text)}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .slice(0, limit);
    } catch (error) {
      logger.error('Autocomplete error, falling back to Prisma', error);
      return this._autocompleteFallback(q, type, limit);
    }
  }

  /**
   * Companies hiring, for what's typed in a job search box: a word of the
   * name started ("nas" → Nasdaq), the name's words typed apart ("jp morgan"
   * → JPMorgan Chase), or the name however written ("NIVEA India Private
   * Limited", services/company-names.ts). Each with its id, logo and jobs, so
   * the box can offer "Jobs at …" (the Company filter). From jobs anyone can
   * find, so a hidden posting never names its company; one row per name, the
   * company with the most jobs.
   */
  private async companiesHiring(
    q: string,
    listed: unknown[],
    limit: number
  ): Promise<AutocompleteResult[]> {
    const named = await companiesNamedBy(q).catch(() => []);
    const namedIds = new Set(named.map((company) => company.id));
    const joined = joinedNameForms(searchWords(q))
      .filter((form) => form.rest.length === 0)
      .map((form) => form.form);
    const res = await searchAs('Search box suggestions (companies)').search({
      index: ELASTIC_INDICES.JOBS,
      size: 0,
      _source: false,
      query: {
        bool: {
          should: [
            { match: { 'companyName.autocomplete': { query: q, operator: 'and' } } },
            { match_phrase_prefix: { companyName: { query: q, max_expansions: 50 } } },
            ...joined.map((form) => ({
              match: { 'companyName.autocomplete': { query: form, operator: 'and' } },
            })),
            ...(namedIds.size > 0 ? [{ terms: { 'companyId.keyword': [...namedIds] } }] : []),
          ],
          minimum_should_match: 1,
          filter: listed,
        },
      },
      aggs: {
        companies: {
          // The field has no mapping of its own: its exact value is under .keyword
          terms: { field: 'companyId.keyword', size: 15 },
          aggs: {
            name: { terms: { field: 'companyName.keyword', size: 1 } },
            logo: { terms: { field: 'companyLogo', size: 1 } },
          },
        },
      },
    });
    type Term = { key: string; doc_count: number };
    const buckets = (res?.aggregations?.companies?.buckets ?? []) as Array<
      Term & { name?: { buckets?: Term[] }; logo?: { buckets?: Term[] } }
    >;
    const best = new Map<
      string,
      { id: string; name: string; logo: string | null; jobs: number; rank: number }
    >();
    for (const bucket of buckets) {
      const name = String(bucket.name?.buckets?.[0]?.key ?? '').trim();
      if (!name) continue;
      const id = String(bucket.key);
      const compact = suggestionKey(name).replace(/\s+/g, '');
      // Named however written, or typed apart, ranks as typed from the start
      let rank = namedIds.has(id) ? 0 : suggestionRank(name, q);
      if (rank > 0 && joined.some((form) => compact.startsWith(form))) rank = 0;
      else if (rank > 2 && joined.some((form) => compact.includes(form))) rank = 2;
      // A name without the words typed isn't offered (as before: matching only)
      if (rank > 2) continue;
      const key = suggestionKey(name);
      const seen = best.get(key);
      if (!seen || bucket.doc_count > seen.jobs) {
        best.set(key, {
          id,
          name,
          logo: bucket.logo?.buckets?.[0]?.key ? String(bucket.logo.buckets[0].key) : null,
          jobs: bucket.doc_count,
          rank,
        });
      }
    }
    return [...best.values()]
      .sort((a, b) => a.rank - b.rank || b.jobs - a.jobs || a.name.length - b.name.length)
      .slice(0, limit)
      .map((company) => ({
        text: company.name,
        type: 'company' as const,
        count: company.jobs,
        id: company.id,
        logo: company.logo,
      }));
  }

  /** Company names as typed (the companies search box): listed companies only. */
  private async companyAutocomplete(q: string, limit: number): Promise<AutocompleteResult[]> {
    const res = await searchAs('Company search box suggestions').search({
      index: ELASTIC_INDICES.EMPLOYERS,
      size: Math.max(limit * 2, 20),
      _source: ['companyName'],
      query: {
        bool: {
          should: [
            { match_phrase_prefix: { companyName: { query: q, max_expansions: 50, boost: 3 } } },
            { match: { 'companyName.autocomplete': { query: q, operator: 'and', boost: 2 } } },
            {
              match: {
                companyName: { query: q, fuzziness: 'AUTO', prefix_length: 1, operator: 'and' },
              },
            },
          ],
          minimum_should_match: 1,
          filter: [PUBLIC_COMPANY_FILTER],
        },
      },
    });
    const buckets: SuggestionBucket[] = (res.hits?.hits ?? [])
      .map((hit: any) => hit._source?.companyName)
      .filter((name: unknown): name is string => typeof name === 'string' && name.trim() !== '')
      .map((name: string) => ({ key: name, doc_count: 0 }));
    // A typo-forgiving match brings near names; one a typo away from nothing typed doesn't stay
    return rankSuggestions(buckets, q, 'company', limit, { near: true }).map((r) => ({
      ...r,
      count: undefined,
    }));
  }

  // ─── Suggest Skills ─────────────────────────────────────────────────

  async suggestSkills(
    query: string,
    limit: number = 15
  ): Promise<{ text: string; count: number }[]> {
    if (!query || query.length < 1) return [];
    try {
      const result = await searchAs('Skill suggestions').search({
        index: [ELASTIC_INDICES.JOBS, ELASTIC_INDICES.CANDIDATES],
        query: { match: { 'skills.autocomplete': { query, operator: 'and' } } },
        _source: false,
        size: 0,
        aggs: { items: { terms: { field: 'skills', size: limit * 2, order: { _count: 'desc' } } } },
      });
      const fromRecords: { text: string; count: number }[] = (
        result.aggregations?.items?.buckets || []
      )
        .filter((b: any) => b.key.toLowerCase().includes(query.toLowerCase()))
        .slice(0, limit)
        .map((b: any) => ({ text: b.key, count: b.doc_count }));
      // Jobs' and people's skills: as the Skills list allows
      const esResults = await this.allowedByLists('skill', fromRecords, { people: true });
      // Topped up from the Skills list
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r) => r.text.toLowerCase()));
        for (const s of await this.listTopUp('skill', query, limit - esResults.length)) {
          if (!existing.has(s.text.toLowerCase())) {
            existing.add(s.text.toLowerCase());
            esResults.push({ text: s.text, count: 0 });
          }
        }
      }
      return esResults.slice(0, limit);
    } catch (error) {
      logger.error('Skill suggestion error, falling back to the catalogue', error);
      return this._suggestFallback(query, 'skill', limit);
    }
  }

  // ─── Skills for a Job Title ─────────────────────────────────────────

  /**
   * The skills jobs with this title ask for most, most asked first: what a
   * job posted as "Data Analyst" should probably list, or what a candidate in
   * that role should have. Counted over the best-matching jobs (every word of
   * the title first; most of them when few jobs have all), native and
   * external alike, so no hand-made lists. Empty when nothing matches.
   */
  async skillsForTitle(
    title: string,
    limit: number = 20
  ): Promise<{ text: string; count: number }[]> {
    const q = title.trim().slice(0, 100);
    if (q.length < 2) return [];
    const topSkills = async (match: Record<string, unknown>) => {
      const result = await searchAs('Skills for a job title').search({
        index: ELASTIC_INDICES.JOBS,
        query: { match: { title: { query: q, ...match } } },
        size: 0,
        aggs: {
          best: {
            // The few hundred best-matching jobs, not every job that shares a word
            sampler: { shard_size: 300 },
            aggs: { skills: { terms: { field: 'skills', size: limit } } },
          },
        },
      });
      return this.allowedByLists<{ text: string; count: number }>(
        'skill',
        (result.aggregations?.best?.skills?.buckets || []).map(
          (b: any): { text: string; count: number } => ({
            text: b.key as string,
            count: b.doc_count as number,
          })
        )
      );
    };
    try {
      const strict = await topSkills({ operator: 'and' });
      if (strict.length >= Math.min(5, limit)) return strict;
      const loose = await topSkills({ minimum_should_match: '60%' });
      return loose.length > strict.length ? loose : strict;
    } catch (error) {
      logger.warn('Skills-for-title suggestion failed', error);
      return [];
    }
  }

  // ─── Suggest Places (the place search) ──────────────────────────────

  /**
   * The location boxes' suggestions (services/places): states, districts,
   * cities, towns, neighbourhoods, regions, India, Remote, pincodes and
   * post-office areas matching what's typed, each with how many jobs,
   * candidates or companies it holds (`scope`; "any": none counted).
   */
  async suggestPlaces(
    query: string,
    opts: { scope: PlaceIndex | 'any'; limit?: number }
  ): Promise<PlaceSuggestion[]> {
    const scope = opts.scope;
    return suggestPlaces(query, {
      limit: opts.limit,
      count: scope === 'any' ? undefined : (places) => this.countByPlace(scope, places),
    });
  }

  /** How many listed jobs, findable candidates or listed companies each place holds */
  private async countByPlace(scope: PlaceIndex, places: Place[]): Promise<Map<string, number>> {
    if (places.length === 0 || !(await this.placeIdsIndexed(scope))) return new Map();
    const index =
      scope === 'jobs'
        ? ELASTIC_INDICES.JOBS
        : scope === 'candidates'
          ? ELASTIC_INDICES.CANDIDATES
          : ELASTIC_INDICES.EMPLOYERS;
    const base =
      scope === 'jobs'
        ? LISTED_JOB_FILTERS
        : scope === 'candidates'
          ? [{ bool: { must_not: [{ term: { searchable: false } }] } }]
          : [PUBLIC_COMPANY_FILTER];
    const res = await searchAs('Place suggestion counts').search({
      index,
      size: 0,
      query: { bool: { filter: base } },
      aggs: {
        places: {
          filters: {
            filters: Object.fromEntries(places.map((p) => [p.id, placeClause(scope, p)])),
          },
        },
      },
    });
    const buckets = (res.aggregations?.places?.buckets ?? {}) as Record<
      string,
      { doc_count: number }
    >;
    return new Map(Object.entries(buckets).map(([id, b]) => [id, b.doc_count]));
  }

  // ─── Suggest Locations ──────────────────────────────────────────────

  /**
   * Places as a person types one (the location boxes): cities as the jobs
   * index files them ("Bengaluru") ahead of the address variants jobs write
   * ("Bengaluru, Karnataka, India"), a city found by any of its names ("bang",
   * "bomb", "gurg"), typos forgiven when the letters as typed find little.
   * From jobs anyone can find; common places fill in what's left.
   */
  async suggestLocations(
    query: string,
    limit: number = 10
  ): Promise<{ text: string; count: number }[]> {
    const q = cleanSearchText(query);
    if (q.length < 2) return [];
    try {
      const fields = await this.jobIndexFields();
      const byCity = fields.has('placeCities');
      const key = q.toLowerCase();
      // Cities another of whose names starts with what's typed ("bomb" → Mumbai)
      const aliasHubs = [
        ...new Set(
          hubSpellings()
            .filter(([spelling]) => spelling.startsWith(key))
            .map(([, hub]) => hub)
        ),
      ];
      const typed = { match: { 'location.autocomplete': { query: q, operator: 'and' } } };
      const cityMatch = byCity
        ? [
            { prefix: { placeCities: { value: q, case_insensitive: true } } },
            ...(aliasHubs.length ? [{ terms: { placeCities: aliasHubs } }] : []),
          ]
        : [];
      const res = await searchAs('Place suggestions').search({
        index: ELASTIC_INDICES.JOBS,
        size: 0,
        _source: false,
        query: {
          bool: {
            should: [typed, ...cityMatch],
            minimum_should_match: 1,
            filter: LISTED_JOB_FILTERS,
          },
        },
        aggs: {
          written: { terms: { field: 'location.keyword', size: 40 } },
          ...(byCity ? { cities: { terms: { field: 'placeCities', size: 40 } } } : {}),
        },
      });
      const bucketsOf = (name: string) =>
        (res.aggregations?.[name]?.buckets ?? []) as SuggestionBucket[];

      // A job's other cities come along in its bucket: only the ones asked for
      const aliasSet = new Set(aliasHubs);
      const cities = rankSuggestions(bucketsOf('cities'), q, 'location', limit, {
        matching: true,
      });
      for (const b of bucketsOf('cities')) {
        if (aliasSet.has(b.key) && !cities.some((c) => c.text === b.key)) {
          cities.push({ text: b.key, type: 'location', count: b.doc_count });
        }
      }
      // An address that only repeats a city already offered isn't another choice
      const cityKeys = new Set(cities.map((c) => suggestionKey(c.text)));
      const written = rankSuggestions(bucketsOf('written'), q, 'location', limit, {
        matching: true,
      }).filter((w) => !cityKeys.has(suggestionKey(w.text.split(',')[0] ?? '')));

      let found = [...cities, ...written];
      if (found.length < 3) {
        const near = await searchAs('Place suggestions (typos)').search({
          index: ELASTIC_INDICES.JOBS,
          size: 0,
          _source: false,
          query: {
            bool: {
              must: {
                match: {
                  location: { query: q, fuzziness: 'AUTO', prefix_length: 1, operator: 'and' },
                },
              },
              filter: LISTED_JOB_FILTERS,
            },
          },
          aggs: { written: { terms: { field: 'location.keyword', size: 20 } } },
        });
        found = found.concat(
          rankSuggestions(near.aggregations?.written?.buckets ?? [], q, 'location', limit, {
            near: true,
          })
        );
      }

      const seen = new Set<string>();
      const results: { text: string; count: number }[] = [];
      for (const s of found) {
        const k = suggestionKey(s.text);
        if (seen.has(k)) continue;
        seen.add(k);
        results.push({ text: s.text, count: s.count ?? 0 });
      }
      // As the Places list allows, then topped up from it (places records use)
      const allowed = await this.allowedByLists('location', results);
      if (allowed.length < limit) {
        for (const l of await this.listTopUp('location', q, limit - allowed.length)) {
          if (!seen.has(suggestionKey(l.text))) {
            seen.add(suggestionKey(l.text));
            allowed.push({ text: l.text, count: 0 });
          }
        }
      }
      return allowed.slice(0, limit);
    } catch (error) {
      logger.error('Location suggestion error, falling back to the catalogue', error);
      return this._suggestFallback(query, 'location', limit, 1);
    }
  }

  // ─── Suggest Companies ──────────────────────────────────────────────

  async suggestCompanies(
    query: string,
    limit: number = 10
  ): Promise<{ text: string; count: number }[]> {
    if (!query || query.length < 2) return [];
    try {
      const result = await searchAs('Company name suggestions').search({
        index: ELASTIC_INDICES.EMPLOYERS,
        query: {
          bool: {
            must: { match: { 'companyName.autocomplete': { query, operator: 'and' } } },
            filter: [PUBLIC_COMPANY_FILTER],
          },
        },
        _source: false,
        size: 0,
        aggs: {
          items: {
            terms: { field: 'companyName.keyword', size: limit, order: { _count: 'desc' } },
          },
        },
      });
      // Listed companies, as the Companies list allows
      const esResults = await this.allowedByLists<{ text: string; count: number }>(
        'company',
        (result.aggregations?.items?.buckets || []).map(
          (b: any): { text: string; count: number } => ({
            text: b.key as string,
            count: b.doc_count as number,
          })
        )
      );
      // Topped up from the Companies list
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r) => r.text.toLowerCase()));
        for (const c of await this.listTopUp('company', query, limit - esResults.length)) {
          if (!existing.has(c.text.toLowerCase())) {
            existing.add(c.text.toLowerCase());
            esResults.push({ text: c.text, count: 0 });
          }
        }
      }
      return esResults.slice(0, limit);
    } catch (error) {
      logger.error('Company suggestion error, falling back to Prisma', error);
      return this._suggestCompaniesFallback(query, limit);
    }
  }

  // ─── Suggest Job Titles ─────────────────────────────────────────────

  async suggestJobTitles(
    query: string,
    limit: number = 10
  ): Promise<{ text: string; count: number }[]> {
    if (!query || query.length < 2) return [];
    try {
      const result = await searchAs('Job title suggestions').search({
        index: ELASTIC_INDICES.JOBS,
        query: {
          bool: {
            must: { match: { 'title.autocomplete': { query, operator: 'and' } } },
            filter: { term: { status: JOB_STATUS.OPEN } },
          },
        },
        _source: false,
        size: 0,
        aggs: {
          items: { terms: { field: 'title.keyword', size: limit, order: { _count: 'desc' } } },
        },
      });
      // Open jobs' titles, as the Job titles list allows
      const esResults = await this.allowedByLists<{ text: string; count: number }>(
        'job_title',
        (result.aggregations?.items?.buckets || []).map(
          (b: any): { text: string; count: number } => ({
            text: b.key as string,
            count: b.doc_count as number,
          })
        )
      );
      // Topped up from the Job titles list
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r) => r.text.toLowerCase()));
        for (const t of await this.listTopUp('job_title', query, limit - esResults.length)) {
          if (!existing.has(t.text.toLowerCase())) {
            existing.add(t.text.toLowerCase());
            esResults.push({ text: t.text, count: 0 });
          }
        }
      }
      return esResults.slice(0, limit);
    } catch (error) {
      logger.error('Job title suggestion error, falling back to the catalogue', error);
      return this._suggestFallback(query, 'job_title', limit);
    }
  }

  // ─── Prisma Fallbacks for Suggestions ───────────────────────────────

  /**
   * When the index can't answer: the suggestion lists' catalogue (live
   * entries only, so nothing an admin rejected comes back), else the starter
   * lists; company names from the directory itself.
   */
  private async _autocompleteFallback(
    query: string,
    type: 'jobs' | 'candidates' | 'companies' | 'all',
    limit: number
  ): Promise<AutocompleteResult[]> {
    if (type === 'companies') {
      const companies = await this._suggestCompaniesFallback(query, limit);
      return companies.map((c) => ({ text: c.text, type: 'company' as const }));
    }
    const plan: Array<[SuggestionList, AutocompleteResult['type']]> =
      type === 'candidates'
        ? [
            ['role_category', 'job_title'],
            ['skill', 'skill'],
            ['location', 'location'],
          ]
        : [
            ['job_title', 'job_title'],
            ['skill', 'skill'],
            ['company', 'company'],
            ['location', 'location'],
          ];
    const per = Math.max(2, Math.ceil(limit / plan.length));
    const lists = await Promise.all(plan.map(([list]) => this._suggestFallback(query, list, per)));
    const seen = new Set<string>();
    const results: AutocompleteResult[] = [];
    plan.forEach(([, kind], i) => {
      for (const { text, count } of lists[i]) {
        const k = `${kind}:${text.toLowerCase()}`;
        if (seen.has(k)) continue;
        seen.add(k);
        results.push({ text, type: kind, count });
      }
    });
    return results.slice(0, limit);
  }

  private async _suggestCompaniesFallback(
    query: string,
    limit: number
  ): Promise<{ text: string; count: number }[]> {
    try {
      const rows = await prisma.companyProfile.groupBy({
        by: ['companyName'],
        // Listed companies only: a hidden one's name isn't offered to others
        where: { companyName: { contains: query, mode: 'insensitive' }, publicSearchable: true },
        _count: { companyName: true },
        orderBy: { _count: { companyName: 'desc' } },
        take: limit,
      });
      return rows.map((r) => ({ text: r.companyName, count: r._count.companyName }));
    } catch (err) {
      logger.error('Company suggestion Prisma fallback failed', err);
      return [];
    }
  }

  // ─── Search History (Redis) ─────────────────────────────────────────

  private async ensureSortedSet(key: string): Promise<void> {
    const keyType = await redis.type(key);
    if (keyType !== 'zset' && keyType !== 'none') {
      logger.warn(`Search history key ${key} has wrong type "${keyType}", resetting to sorted set`);
      await redis.del(key);
    }
  }

  async addToSearchHistory(
    userId: string,
    query: string,
    type: 'job' | 'candidate'
  ): Promise<void> {
    try {
      const key = SEARCH_HISTORY_KEY(userId);
      await this.ensureSortedSet(key);

      const member = `${query}\0${type}`; // Unique per query+type combo
      const score = Date.now();

      // ZADD with score=timestamp — overwrites if member exists (natural dedup)
      await (redis as any).zadd(key, score, member);
      // Trim to keep only the most recent entries
      await (redis as any).zremrangebyrank(key, 0, -(SEARCH_HISTORY_MAX + 1));
      await redis.expire(key, 90 * 24 * 60 * 60);
      await redis.zincrby(POPULAR_SEARCHES_KEY, 1, query.toLowerCase().trim());
    } catch (error) {
      logger.error('Failed to add search history', error);
    }
  }

  async getSearchHistory(
    userId: string,
    limit: number = 10
  ): Promise<{ query: string; type: string; timestamp: number }[]> {
    try {
      const key = SEARCH_HISTORY_KEY(userId);
      await this.ensureSortedSet(key);

      const results = await redis.zrevrange(key, 0, limit - 1, 'WITHSCORES');
      const parsed: { query: string; type: string; timestamp: number }[] = [];
      for (let i = 0; i < results.length; i += 2) {
        const [query, type] = results[i].split('\0');
        parsed.push({ query, type, timestamp: parseInt(results[i + 1], 10) });
      }
      return parsed;
    } catch (error) {
      logger.error('Failed to get search history', error);
      return [];
    }
  }

  async clearSearchHistory(userId: string): Promise<void> {
    try {
      await redis.del(SEARCH_HISTORY_KEY(userId));
    } catch (error) {
      logger.error('Failed to clear search history', error);
    }
  }

  // ─── Generic Field History (location, skill, company) ──────────────

  async addToFieldHistory(userId: string, field: string, value: string): Promise<void> {
    try {
      const key = FIELD_HISTORY_KEY(field, userId);
      await this.ensureSortedSet(key);
      const score = Date.now();
      await (redis as any).zadd(key, score, value);
      await (redis as any).zremrangebyrank(key, 0, -(FIELD_HISTORY_MAX + 1));
      await redis.expire(key, FIELD_HISTORY_TTL);
    } catch (error) {
      logger.error(`Failed to add field history [${field}]`, error);
    }
  }

  async getFieldHistory(
    userId: string,
    field: string,
    limit: number = 10
  ): Promise<{ value: string; timestamp: number }[]> {
    try {
      const key = FIELD_HISTORY_KEY(field, userId);
      await this.ensureSortedSet(key);
      const results = await redis.zrevrange(key, 0, limit - 1, 'WITHSCORES');
      const parsed: { value: string; timestamp: number }[] = [];
      for (let i = 0; i < results.length; i += 2) {
        parsed.push({ value: results[i], timestamp: parseInt(results[i + 1], 10) });
      }
      return parsed;
    } catch (error) {
      logger.error(`Failed to get field history [${field}]`, error);
      return [];
    }
  }

  async clearFieldHistory(userId: string, field: string): Promise<void> {
    try {
      await redis.del(FIELD_HISTORY_KEY(field, userId));
    } catch (error) {
      logger.error(`Failed to clear field history [${field}]`, error);
    }
  }

  async getPopularSearches(limit: number = 10): Promise<{ query: string; count: number }[]> {
    try {
      const results = await redis.zrevrange(POPULAR_SEARCHES_KEY, 0, limit - 1, 'WITHSCORES');
      const parsed: { query: string; count: number }[] = [];
      for (let i = 0; i < results.length; i += 2) {
        parsed.push({ query: results[i], count: parseInt(results[i + 1], 10) });
      }
      return parsed;
    } catch (error) {
      logger.error('Failed to get popular searches', error);
      return [];
    }
  }

  // ─── "Did you mean?" Spell Correction ───────────────────────────────

  /**
   * "Did you mean": a correction of the words, or null. Only words the index
   * doesn't have are corrected (suggest_mode `missing`), so a query spelled
   * right gets none — "full stack developer" no longer became "full stock
   * developer" because "stock" is a more common word. The phrase suggester
   * weighs the words with their neighbours (word pairs and triples, the
   * `trigram` fields), and a correction is offered only when it finds
   * results (collate). A query with operators gets none. Null until the
   * index has been rebuilt with the trigram fields.
   */
  async didYouMean(query: string, index: string = ELASTIC_INDICES.JOBS): Promise<string | null> {
    const typed = cleanSearchText(query);
    const parsed = parseSearch(typed);
    const text = parsed.text;
    if (text.length < 3 || text !== typed) return null;
    const checks = DID_YOU_MEAN_FIELDS[index];
    if (!checks) return null;
    try {
      // The trigram fields come with the rebuild that adds this field
      const indexed = await this.indexFields(index);
      if (!indexed.has(REBUILT_WITH_TRIGRAMS[index])) return null;
      const usable = checks;
      // Corrections are checked against what's listed: open jobs only
      const listed = index === ELASTIC_INDICES.JOBS ? { term: { status: JOB_STATUS.OPEN } } : null;
      const suggest: Record<string, unknown> = {};
      usable.forEach((c, i) => {
        suggest[`fix_${i}`] = {
          text,
          phrase: {
            field: c.field,
            size: 1,
            gram_size: 3,
            max_errors: 2,
            // Better than the words as typed, or nothing
            confidence: 1,
            direct_generator: [
              { field: c.field, suggest_mode: 'missing', min_word_length: 3, prefix_length: 1 },
            ],
            collate: {
              query: {
                source: {
                  bool: {
                    must: { match: { [c.match]: { query: '{{suggestion}}', operator: 'and' } } },
                    ...(listed ? { filter: listed } : {}),
                  },
                },
              },
              prune: false,
            },
          },
        };
      });
      const result = await searchAs('Did you mean').search({
        index,
        size: 0,
        _source: false,
        suggest,
      });
      let best: { text: string; score: number } | null = null;
      for (const entries of Object.values(result.suggest ?? {}) as any[]) {
        for (const option of entries?.[0]?.options ?? []) {
          if (typeof option?.text === 'string' && (!best || option.score > best.score)) {
            best = { text: option.text, score: option.score };
          }
        }
      }
      if (!best) return null;
      const suggestion = inTheirWords(typed, best.text);
      return suggestion.toLowerCase() === typed.toLowerCase() ? null : suggestion;
    } catch (error) {
      // A layout without the trigram fields (before its rebuild) lands here
      logger.debug(`Did you mean: no suggestion (${(error as Error).message})`);
      return null;
    }
  }

  // ─── Search Jobs (with aggregations + highlighting) ─────────────────

  /**
   * `options.track: false` skips the SEARCH_PERFORMED event, for internal
   * lookups that aren't a person's search (e.g. search-history counting a
   * recorded search's matches), so search analytics don't count them twice.
   */
  /**
   * Jobs like this one, for its page's related jobs (master §8 row 26): a
   * more_like_this on title and skills over public open jobs, external ones
   * only where their source allows "related", each scored by its weight so
   * native employers come first (D5). Null when search is off or fails, so the
   * caller falls back to the database. The similar-jobs digest asks for the
   * `matchDigest` surface instead, without the jobs the candidate applied to.
   */
  async relatedJobIds(
    job: {
      id: string;
      title: string;
      skillsRequired?: string[] | null;
      roleCategory?: string | null;
      location?: string | null;
    },
    opts: { size?: number; surface?: 'related' | 'matchDigest'; excludeIds?: string[] } = {}
  ): Promise<string[] | null> {
    const size = opts.size ?? 3;
    const surface = opts.surface ?? 'related';
    if (!(await isFeatureEnabled('enableElasticsearch'))) return null;
    try {
      const like = [job.title, ...(job.skillsRequired ?? []).slice(0, 15)].join(' ');
      const result = await searchAs(
        surface === 'matchDigest' ? 'Similar jobs digest' : 'Related jobs'
      ).search({
        index: ELASTIC_INDICES.JOBS,
        size,
        _source: ['id'],
        query: {
          function_score: {
            query: {
              bool: {
                must: [
                  {
                    more_like_this: {
                      fields: ['title', 'skills.text', 'description'],
                      like,
                      min_term_freq: 1,
                      min_doc_freq: 1,
                      max_query_terms: 25,
                      minimum_should_match: '20%',
                    },
                  },
                ],
                should: [
                  ...(job.roleCategory
                    ? [{ term: { roleCategory: { value: job.roleCategory, boost: 2 } } }]
                    : []),
                  ...(job.location
                    ? [{ term: { 'location.keyword': { value: job.location, boost: 1.5 } } }]
                    : []),
                ],
                filter: [
                  { term: { status: JOB_STATUS.OPEN } },
                  { terms: { postingVisibility: ['PUBLIC', 'BOTH'] } },
                  {
                    bool: {
                      should: [
                        { term: { publicSearchable: true } },
                        { bool: { must_not: [{ exists: { field: 'publicSearchable' } }] } },
                      ],
                      minimum_should_match: 1,
                    },
                  },
                  {
                    bool: {
                      should: [
                        { bool: { must_not: [{ term: { origin: 'EXTERNAL' } }] } },
                        { term: { surfaces: surface } },
                      ],
                      minimum_should_match: 1,
                    },
                  },
                ],
                must_not: [{ terms: { id: [job.id, ...(opts.excludeIds ?? [])] } }],
              },
            },
            functions: [{ field_value_factor: { field: 'rankWeight', missing: 1 } }],
            boost_mode: 'multiply',
          },
        },
      });
      return (result.hits?.hits ?? [])
        .map((hit: any) => hit._source?.id as string | undefined)
        .filter((id: string | undefined): id is string => Boolean(id));
    } catch (err) {
      logger.debug(`Related jobs search failed: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Open jobs anyone can find that match `filter`: how many, their most
   * asked skills and the companies with the most of them. For the
   * career-stage cards (services/stage-insights.service.ts), which open the
   * same lists through the job search's own filters.
   */
  async stageAggregates(args: {
    label: string;
    filter: unknown[];
    mustNot?: unknown[];
    skills?: number;
    /** Skill names left out of the skills' count */
    excludeSkills?: readonly string[];
    companies?: number;
  }): Promise<{
    total: number;
    skills: Array<{ key: string; count: number }>;
    companies: Array<{ id: string; count: number; name: string; logo: string | null }>;
  }> {
    const res = await searchAs(args.label).search({
      index: ELASTIC_INDICES.JOBS,
      size: 0,
      _source: false,
      track_total_hits: true,
      query: {
        bool: { filter: [...LISTED_JOB_FILTERS, ...args.filter], must_not: args.mustNot ?? [] },
      },
      aggs: {
        ...(args.skills
          ? {
              skills: {
                terms: {
                  field: 'skills',
                  size: args.skills,
                  // Names also found in ordinary words ("Move", "Later"): not skills here
                  ...(args.excludeSkills?.length ? { exclude: args.excludeSkills } : {}),
                },
              },
            }
          : {}),
        ...(args.companies
          ? {
              companies: {
                // The field has no mapping of its own: its exact value is under .keyword
                terms: { field: 'companyId.keyword', size: args.companies },
                aggs: {
                  name: { terms: { field: 'companyName.keyword', size: 1 } },
                  logo: { terms: { field: 'companyLogo', size: 1 } },
                },
              },
            }
          : {}),
      },
    });
    type Term = { key: string; doc_count: number };
    const total = Number(
      typeof res?.hits?.total === 'number' ? res.hits.total : (res?.hits?.total?.value ?? 0)
    );
    const skills = ((res?.aggregations?.skills?.buckets ?? []) as Term[]).map((b) => ({
      key: String(b.key),
      count: b.doc_count,
    }));
    const companies = (
      (res?.aggregations?.companies?.buckets ?? []) as Array<
        Term & { name?: { buckets?: Term[] }; logo?: { buckets?: Term[] } }
      >
    )
      .map((b) => ({
        id: String(b.key),
        count: b.doc_count,
        name: String(b.name?.buckets?.[0]?.key ?? '').trim(),
        logo: b.logo?.buckets?.[0]?.key ? String(b.logo.buckets[0].key) : null,
      }))
      .filter((c) => c.name);
    return { total, skills, companies };
  }

  /**
   * Open jobs anyone can find that match `filter`, nearest first when
   * `near` is given (else soonest walk-in first): their ids and how far each
   * is. For the walk-ins card (services/stage-insights.service.ts), which
   * reads their details from the database.
   */
  async stageJobIds(args: {
    label: string;
    filter: unknown[];
    near?: { lat: number; lon: number; km: number } | null;
    size: number;
  }): Promise<Array<{ id: string; distanceKm: number | null }>> {
    const near = args.near ?? null;
    const res = await searchAs(args.label).search({
      index: ELASTIC_INDICES.JOBS,
      size: args.size,
      _source: ['id'],
      query: {
        bool: {
          filter: [
            ...LISTED_JOB_FILTERS,
            ...args.filter,
            ...(near
              ? [
                  {
                    geo_distance: {
                      distance: `${near.km}km`,
                      location_geo: { lat: near.lat, lon: near.lon },
                    },
                  },
                ]
              : []),
          ],
        },
      },
      sort: near
        ? [
            {
              _geo_distance: {
                location_geo: { lat: near.lat, lon: near.lon },
                order: 'asc',
                unit: 'km',
              },
            },
          ]
        : [{ walkInStartDate: { order: 'asc', missing: '_last', unmapped_type: 'date' } }],
    });
    return ((res?.hits?.hits ?? []) as Array<{ _source?: { id?: string }; sort?: unknown[] }>)
      .map((h) => ({
        id: String(h._source?.id ?? ''),
        distanceKm:
          near && typeof h.sort?.[0] === 'number'
            ? Math.round((h.sort[0] as number) * 10) / 10
            : null,
      }))
      .filter((h) => h.id);
  }

  /**
   * The pay of open jobs anyone can find that match `filter` and state it
   * (their salary made yearly, else their description's: payYearlyMid), as
   * the middle half and the median, internships left out (a stipend isn't
   * a salary). `bySize`: the same for each company size. For the pay cards
   * (services/pay-insights.service.ts).
   */
  async stagePay(args: {
    label: string;
    filter: unknown[];
    mustNot?: unknown[];
    bySize?: boolean;
  }): Promise<{
    jobs: number;
    p25: number | null;
    p50: number | null;
    p75: number | null;
    fromDescription: number;
    bySize: Array<{
      size: string;
      jobs: number;
      p25: number | null;
      p50: number | null;
      p75: number | null;
    }>;
  }> {
    const percentiles = { percentiles: { field: 'payYearlyMid', percents: [25, 50, 75] } };
    const res = await searchAs(args.label).search({
      index: ELASTIC_INDICES.JOBS,
      size: 0,
      _source: false,
      track_total_hits: true,
      query: {
        bool: {
          filter: [...LISTED_JOB_FILTERS, ...args.filter, { exists: { field: 'payYearlyMid' } }],
          must_not: [...(args.mustNot ?? []), { term: { type: 'INTERNSHIP' } }],
        },
      },
      aggs: {
        pay: percentiles,
        from: { terms: { field: 'payFrom', size: 2 } },
        ...(args.bySize
          ? { sizes: { terms: { field: 'companySize', size: 8 }, aggs: { pay: percentiles } } }
          : {}),
      },
    });
    const pct = (agg: any, key: string): number | null => {
      const values = agg?.values ?? {};
      const v = values[key] ?? values[`${key}.0`];
      return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
    };
    const jobs = Number(
      typeof res?.hits?.total === 'number' ? res.hits.total : (res?.hits?.total?.value ?? 0)
    );
    const from = (res?.aggregations?.from?.buckets ?? []) as Array<{
      key: string;
      doc_count: number;
    }>;
    return {
      jobs,
      p25: pct(res?.aggregations?.pay, '25'),
      p50: pct(res?.aggregations?.pay, '50'),
      p75: pct(res?.aggregations?.pay, '75'),
      fromDescription: from.find((b) => b.key === 'DESCRIPTION')?.doc_count ?? 0,
      bySize: ((res?.aggregations?.sizes?.buckets ?? []) as any[]).map((b) => ({
        size: String(b.key),
        jobs: b.doc_count as number,
        p25: pct(b.pay, '25'),
        p50: pct(b.pay, '50'),
        p75: pct(b.pay, '75'),
      })),
    };
  }

  async searchJobs(
    query: any,
    filters: any = {},
    options: {
      track?: boolean;
      countOnly?: boolean;
      /** Counts by place, experience and company only (the landing catalogue) */
      facets?: LandingFacetsSpec;
      /**
       * The companies hiring among the matches instead of the matches: up to
       * `size`, most jobs first (the job search's Company filter)
       */
      companies?: { size: number };
      scope?: SearchScope;
      /** Any of the words, typos forgiven (a search that found nothing, retried) */
      relaxed?: boolean;
      /**
       * Retry a search that finds nothing: the words corrected, else any of
       * them. For the search pages people type in; never alerts, digests or
       * counts, which must say "nothing" when nothing matches.
       */
      correct?: boolean;
      /**
       * A signed-in candidate's profile: jobs that fit it rank higher (the
       * best-match order only; nothing is left out).
       */
      personalize?: CandidateSearchPrefs | null;
      /**
       * Words that name a company (services/company-names.ts): its jobs match
       * however its name was typed and come first in the best-match order,
       * and the answer names it back with its open jobs (`namedCompany`). The
       * search pages people type in; not alerts, digests or counts.
       */
      nameCompanies?: boolean;
      /**
       * Only these fields of each job, unmarked and without "+N more
       * locations": the window a candidate's results are re-ranked in by
       * their match (job.service searchJobs, 20 Nov 2026)
       */
      sourceFields?: string[];
    } = {}
  ): Promise<JobSearchResult> {
    if (!(await isFeatureEnabled('enableElasticsearch'))) {
      logger.debug('Elasticsearch disabled via feature flag — returning empty search results');
      return { hits: [], total: 0, facets: {} };
    }
    if (options.scope?.none) return { hits: [], total: 0, facets: {}, nextCursor: null };

    // Check Redis cache before hitting ES. The key carries the jobs search
    // tag's version: any applied job change bumps it (services/cache-tags.ts).
    const variant = {
      relaxed: options.relaxed,
      correct: options.correct,
      // Only an order by relevance uses it (personalFunctions, below)
      personalize: ordersByScore(filters) ? (options.personalize ?? undefined) : undefined,
      nameCompanies: options.nameCompanies || undefined,
    };
    const cacheHash = createHash('md5')
      .update(
        JSON.stringify(
          options.countOnly
            ? { query, filters, countOnly: true, scope: options.scope, ...variant }
            : {
                query,
                filters,
                scope: options.scope,
                ...variant,
                // Companies instead of jobs: never the same entry as the jobs
                ...(options.companies ? { companies: options.companies.size } : {}),
              }
        )
      )
      .digest('hex');
    const version = await tagVersions([SEARCH_TAGS.jobs]);
    // Facets are read once an hour by one build: not worth a cache entry.
    const cacheKey =
      version === null || options.facets ? null : `${ES_CACHE_PREFIX}jobs:${version}:${cacheHash}`;
    if (cacheKey) {
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          logger.debug('ES search cache hit for jobs query');
          return JSON.parse(cached);
        }
      } catch {
        // Redis unavailable — proceed to ES
      }
    }

    const must: any[] = [];
    const filter: any[] = [...(options.scope?.clauses ?? [])];
    const mustNot: any[] = [...(options.scope?.mustNot ?? [])];

    // The external-job fields (task 1.9) exist once the jobs index has been
    // rebuilt with them; until the alias switches, search reads the old layout.
    const fields = await this.jobIndexFields();
    const hasExternal = fields.has('origin');
    const dateField = fields.has('postedAt') ? 'postedAt' : 'publishedAt';
    const ingest = await getGlobalSettings().catch(() => null);
    const notExternal = { bool: { must_not: [{ term: { origin: 'EXTERNAL' } }] } };
    if (hasExternal) {
      if (filters.origin === 'NATIVE' || filters.excludeExternal === true) {
        mustNot.push({ term: { origin: 'EXTERNAL' } });
      } else if (filters.origin === 'EXTERNAL') filter.push({ term: { origin: 'EXTERNAL' } });
      // A surface (homepage, trending, related, company pages, RSS…): external
      // jobs only where their source's policy allows it.
      if (typeof filters.surface === 'string') {
        if (filters.surface === 'homepage' && ingest?.ranking.homepageMode === 'native_only') {
          mustNot.push({ term: { origin: 'EXTERNAL' } });
        } else {
          // Alerts take an external job only if it was fresh when first listed
          // (alertEligible), so a backfilled board doesn't flood them.
          const allowed =
            filters.surface === 'alerts'
              ? {
                  bool: {
                    filter: [{ term: { surfaces: 'alerts' } }, { term: { alertEligible: true } }],
                  },
                }
              : { term: { surfaces: filters.surface } };
          filter.push({
            bool: { should: [notExternal, allowed], minimum_should_match: 1 },
          });
        }
      }
    }

    // The words: ranked phrase-first, every word (or most) required, typos
    // forgiven, operators honoured (lib/search-query.ts). A stray quote or
    // bracket no longer reaches a strict query parser.
    const text = cleanSearchText(query);
    let highlightQuery: Record<string, unknown> | null = null;
    // Words that name a company: its jobs match however the name was typed
    // ("NIVEA India Private Limited" for "NIVEA India Pvt. Ltd.") and come
    // first, below (namedJobCompanies)
    let named: NamedJobCompanies | null = null;
    if (text) {
      const words = textQuery(text, jobSearchFields(fields), { relaxed: options.relaxed });
      if (
        options.nameCompanies &&
        !options.relaxed &&
        !options.countOnly &&
        !options.facets &&
        !options.companies
      ) {
        named = await this.namedJobCompanies(words.parsed).catch((err) => {
          logger.debug(`Naming companies failed: ${(err as Error).message}`);
          return null;
        });
      }
      if (words.query) {
        must.push(
          named
            ? {
                bool: {
                  should: [
                    words.query,
                    { constant_score: { filter: { terms: { 'companyId.keyword': named.ids } } } },
                  ],
                  minimum_should_match: 1,
                },
              }
            : words.query
        );
      }
      mustNot.push(...words.mustNot);
      highlightQuery = words.highlight;
    }

    // Where: a typed place as the index files it (public-jobs locationFilters)
    const where = jobLocationClauses(filters);
    filter.push(...where.filter);
    mustNot.push(...where.mustNot);
    // The place search (services/places): any of the places asked for, each
    // with the place's every town (and typed text matched as before too)
    // (a Location pick: the Location filter's counts stay whole)
    let placePick: any = null;
    if (filters.places && typeof filters.places === 'object') {
      const placed = jobPlaceClauses(filters.places as PlaceSearchFilter);
      placePick = placed.pick;
      filter.push(...placed.filter);
      mustNot.push(...placed.mustNot);
    }
    // Given jobs only: a page of the candidate's re-ranked results (job.service
    // searchJobs), read with the same words so their marks come back
    if (Array.isArray(filters.ids) && filters.ids.length > 0) {
      filter.push({ ids: { values: filters.ids.slice(0, 200) } });
    }
    // One company's jobs. The field has no mapping of its own: its exact value is under .keyword.
    if (typeof filters.companyId === 'string') {
      filter.push({ term: { 'companyId.keyword': filters.companyId } });
    }
    // Companies by the words of their name, as typed (the Company filter's suggestions)
    if (typeof filters.companyNameMatch === 'string' && filters.companyNameMatch.trim()) {
      filter.push({
        match: {
          'companyName.autocomplete': { query: filters.companyNameMatch.trim(), operator: 'and' },
        },
      });
    }
    // A sidebar's picks, by facet: each facet is counted without its own picks
    // (post_filter below), so picking "Remote" still shows On-site's count.
    const facetPicks = new Map<string, { filter: any[]; mustNot: any[] }>();
    if (placePick) facetPicks.set('topPlaces', { filter: [placePick], mustNot: [] });
    for (const field of ONE_VALUE_JOB_FIELDS) {
      const picks = anyOfClauses(field, filters[field]);
      const pickMustNot = [...picks.mustNot];
      // A job whose source states no job type isn't counted as one (master §8 row 3).
      if (field === 'type' && picks.filter.length + picks.mustNot.length > 0) {
        pickMustNot.push({ term: { jobTypeKnown: false } });
      }
      filter.push(...picks.filter);
      mustNot.push(...pickMustNot);
      if (picks.filter.length + pickMustNot.length > 0) {
        facetPicks.set(field, { filter: picks.filter, mustNot: pickMustNot });
      }
    }
    // Remote: the job's switch or its work mode. They were two controls on the
    // posting form, so a job could say Work Mode "Remote" with the switch off.
    if (filters.isRemote !== undefined) {
      const remote = [{ term: { isRemote: true } }, { term: { workMode: 'REMOTE' } }];
      filter.push(
        filters.isRemote
          ? { bool: { should: remote, minimum_should_match: 1 } }
          : { bool: { must_not: remote } }
      );
    }
    // Whole values, as the Industry filters offer them; they used to match by
    // prefix, which gave "Information Technology" the jobs of "Information
    // Technology and Services" too, more than its count said.
    const industry = textAnyOfClause('industry', filters.industry);
    if (industry) {
      filter.push(industry);
      facetPicks.set('industry', { filter: [industry], mustNot: [] });
    }
    // `prefix`, NOT `match_phrase_prefix`. The field is mapped `keyword`
    // (see the JOBS mapping above: `department: { type: 'keyword' }`), and
    // match_phrase_prefix is valid only on `text` fields — OpenSearch rejects it with
    //   "Can only use phrase prefix queries on text fields"
    // which surfaced as HTTP 500 on the PUBLIC job search for any request
    // carrying ?department=. Every other match_phrase_prefix in this file
    // targets a genuine text field (e.g. `location`).
    //
    // Caveat worth knowing: `prefix` on a keyword anchors to the START of the
    // whole term and is case-sensitive. That is a data-tagging problem, not a query bug.
    if (filters.department) {
      filter.push({
        bool: {
          should: [
            { term: { department: filters.department } },
            { prefix: { department: filters.department } },
          ],
          minimum_should_match: 1,
        },
      });
    }
    if (filters.experience) {
      // Parse range format: "3-5", "12+", or plain number
      const expStr = String(filters.experience);
      const rangeMatch = expStr.match(/^(\d+)-(\d+)$/);
      const plusMatch = expStr.match(/^(\d+)\+$/);
      if (rangeMatch) {
        filter.push({ range: { experienceMin: { lte: Number(rangeMatch[2]) } } });
        filter.push({ range: { experienceMax: { gte: Number(rangeMatch[1]) } } });
      } else if (plusMatch) {
        filter.push({ range: { experienceMax: { gte: Number(plusMatch[1]) } } });
      } else {
        const num = Number(expStr);
        if (!isNaN(num)) filter.push({ range: { experienceMin: { lte: num } } });
      }
      // A job that states no experience would match every value (stored as 0).
      mustNot.push({ term: { experienceKnown: false } });
    }
    // ── Career stage (docs/candidate-career-stage/STAGE-FEATURES.md, 27 Nov 2026) ──
    // F1: open to freshers for real (known experience from 0–1 year, or an internship)
    if (filters.fresherFriendly === true) filter.push(fresherFriendlyClause());
    // E1: at the candidate's level, a year either side
    if (typeof filters.atLevel === 'number' && Number.isFinite(filters.atLevel)) {
      const level = atLevelClauses(filters.atLevel);
      filter.push(...level.filter);
      mustNot.push(...level.mustNot);
    }
    // E5: descriptions that welcome a career break or a returnship
    if (filters.returners === true) filter.push(returnerClause());
    // H1: walk-in drives not yet over
    if (filters.walkInUpcoming === true) filter.push(...walkInUpcomingClauses());
    // H2: jobs that accept this notice period (it, a longer one, or negotiable)
    if (filters.noticeWithin) {
      const notice = noticeWithinClause(filters.noticeWithin);
      if (notice) filter.push(notice);
    }
    // H3: jobs open to the candidate's batch, degree and field (where they state them)
    if (filters.openTo) filter.push(...openToClauses(filters.openTo));
    if (filters.salaryMin) filter.push({ range: { salaryMax: { gte: filters.salaryMin } } });
    if (filters.salaryMax) filter.push({ range: { salaryMin: { lte: filters.salaryMax } } });
    // Skills — operator-aware. Three shapes accepted:
    //   1. Array (legacy): `filters.skills = ['react', 'node']` → ES `terms`
    //      query (any-of). Backwards-compatible.
    //   2. String with operators: `filters.skills = 'react|node,!php'` →
    //      caller has not parsed yet; parse now using operator-parser.
    //   3. Structured: `filters.skillsBool = { must, should, mustNot, op }`
    //      → caller has already parsed. Honour AND/OR/NOT directly.
    if (
      filters.skillsBool &&
      typeof filters.skillsBool === 'object' &&
      !Array.isArray(filters.skillsBool)
    ) {
      const sb = filters.skillsBool as {
        must?: string[];
        should?: string[];
        mustNot?: string[];
        op?: 'AND' | 'OR';
      };
      if (sb.op === 'AND' && sb.must?.length) {
        for (const s of sb.must) filter.push({ term: { skills: s } });
      } else if (sb.should?.length) {
        filter.push({ terms: { skills: sb.should } });
      } else if (sb.must?.length) {
        filter.push({ terms: { skills: sb.must } });
      }
      if (sb.mustNot?.length) {
        mustNot.push({ terms: { skills: sb.mustNot } });
      }
    } else if (typeof filters.skills === 'string' && filters.skills.length > 0) {
      // Inline parse — used when the public route hands us a raw URL string.
      // Lazy require avoids a top-of-file cyclic import path.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { parseMultiValue } = require('../lib/operator-parser') as {
        parseMultiValue: (s: string) => {
          must: string[];
          should: string[];
          mustNot: string[];
          op: 'AND' | 'OR';
        };
      };
      const parsed = parseMultiValue(filters.skills);
      if (parsed.op === 'AND' && parsed.must.length) {
        for (const s of parsed.must) filter.push({ term: { skills: s } });
      } else if (parsed.should.length) {
        filter.push({ terms: { skills: parsed.should } });
      }
      if (parsed.mustNot.length) {
        mustNot.push({ terms: { skills: parsed.mustNot } });
      }
    } else if (Array.isArray(filters.skills) && filters.skills.length > 0) {
      // Legacy array path — existing callers (candidate.controller) pass an
      // array. Treat as OR (any-of) which mirrors the historical behaviour.
      filter.push({ terms: { skills: filters.skills } });
    }
    if (Array.isArray(filters.skillsExclude) && filters.skillsExclude.length > 0) {
      mustNot.push({ terms: { skills: filters.skillsExclude } });
    }
    if (filters.companySize) filter.push({ term: { companySize: filters.companySize } });
    if (filters.postedAfter || filters.postedBefore) {
      const range: any = {};
      if (filters.postedAfter) range.gte = filters.postedAfter;
      if (filters.postedBefore) range.lte = filters.postedBefore;
      filter.push({ range: { [dateField]: range } });
    }
    // Listed on Hire Adda in a window (job alerts, saved-search counts): an
    // external job posted at its source earlier is still new here.
    if (filters.listedAfter || filters.listedBefore) {
      const range: any = {};
      if (filters.listedAfter) range.gte = filters.listedAfter;
      if (filters.listedBefore) range.lte = filters.listedBefore;
      filter.push({ range: { publishedAt: range } });
    }
    if (filters.tags?.length > 0) filter.push({ terms: { tags: filters.tags } });
    // Benefits (28 Nov 2026, D6): jobs that offer any of the picks, the job's
    // own or its company's where it shows them. A sidebar pick, so each
    // benefit keeps its count.
    // A saved alert may keep the picks as the address had them ("pf|esi")
    const benefitKeys = picksOf(filters.benefits).picked.filter(isJobBenefitKey);
    if (benefitKeys.length > 0) {
      const benefits = { terms: { benefitKeys } };
      filter.push(benefits);
      facetPicks.set('benefitKeys', { filter: [benefits], mustNot: [] });
    }
    if (filters.isFeatured !== undefined) filter.push({ term: { isFeatured: filters.isFeatured } });
    if (filters.isWalkIn !== undefined) filter.push({ term: { isWalkIn: filters.isWalkIn } });
    // "Easy apply on Hire Adda" (task 2.8): jobs that take applications here.
    if (filters.easyApply === true || filters.easyApply === 'true') {
      filter.push({ term: { applyMethod: 'IN_PLATFORM' } });
    }
    if (filters.roleCategory) filter.push({ term: { roleCategory: filters.roleCategory } });
    if (filters.salaryType) filter.push({ term: { salaryType: filters.salaryType } });
    if (filters.expiresWithinDays) {
      filter.push({
        range: { expiresAt: { gte: 'now', lte: `now+${filters.expiresWithinDays}d` } },
      });
    }
    if (filters.latitude && filters.longitude && filters.radiusKm) {
      filter.push({
        geo_distance: {
          distance: `${filters.radiusKm}km`,
          location_geo: { lat: filters.latitude, lon: filters.longitude },
        },
      });
    }
    // Enterprise filters
    if (filters.noticePeriodPreference?.length > 0) {
      filter.push({ terms: { noticePeriodPreference: filters.noticePeriodPreference } });
    }
    if (filters.isPwdFriendly !== undefined) {
      filter.push({ term: { isPwdFriendly: filters.isPwdFriendly } });
    }
    if (filters.visaSponsorshipAvailable !== undefined) {
      filter.push({ term: { visaSponsorshipAvailable: filters.visaSponsorshipAvailable } });
    }
    if (filters.diversityTags?.length > 0) {
      filter.push({ terms: { diversityTags: filters.diversityTags } });
    }
    // Filter out INTERNAL-only postings for candidate searches (default to PUBLIC + BOTH)
    if (filters.postingVisibility) {
      filter.push({ term: { postingVisibility: filters.postingVisibility } });
    } else {
      filter.push({ terms: { postingVisibility: ['PUBLIC', 'BOTH'] } });
    }
    // Honour the per-job `publicSearchable` opt-out — employers can mark
    // individual postings as private (no public-board listing). Public
    // routes pass `filters.publicSearchable = true` to enforce this.
    // Treat `false` (excluded from public) and absent fields as also
    // matching when filtering for public to avoid stranding rows that
    // were indexed before the field existed.
    if (filters.publicSearchable === true) {
      filter.push({
        bool: {
          should: [
            { term: { publicSearchable: true } },
            // Backwards-compat: rows indexed before the field existed
            // are absent rather than `true`. Treat absent as "yes".
            { bool: { must_not: [{ exists: { field: 'publicSearchable' } }] } },
          ],
          minimum_should_match: 1,
        },
      });
    }
    filter.push({ term: { status: JOB_STATUS.OPEN } });
    // Expiry backstop (task 0.4): a job past its deadline leaves search at
    // once, before the 15-minute sweep closes it. Jobs without a deadline stay
    // — native jobs a super-admin creates can have none.
    filter.push({
      bool: {
        should: [
          { range: { expiresAt: { gt: 'now' } } },
          { bool: { must_not: [{ exists: { field: 'expiresAt' } }] } },
        ],
        minimum_should_match: 1,
      },
    });

    // Keyword-less browse (task 0.11): a bool with only filters scores every
    // job 0, and `boost_mode: multiply` keeps it 0, so freshness, featured and
    // premium boosts did nothing and the order was arbitrary. `match_all`
    // scores 1, which the functions below then scale.
    if (must.length === 0) must.push({ match_all: {} });

    // A count only (the sitemap's thin-landing check): the same filters,
    // without scoring, aggregations or hits.
    if (options.countOnly) {
      const counted = await searchAs('Job count').count({
        index: ELASTIC_INDICES.JOBS,
        query: { bool: { must, filter, ...(mustNot.length > 0 ? { must_not: mustNot } : {}) } },
      });
      const countResult = { hits: [], total: Number(counted?.count ?? 0), facets: {} };
      if (cacheKey) {
        redis.set(cacheKey, JSON.stringify(countResult), 'EX', ES_CACHE_TTL).catch(() => {});
      }
      return countResult;
    }

    // Facets: the same filters, no scoring or documents, counted by place,
    // by level of experience and by company (each by place too).
    if (options.facets) {
      const spec = options.facets;
      const places = placeAggs(spec.regions);
      const found = await searchAs('Landing catalogue counts').search({
        index: ELASTIC_INDICES.JOBS,
        query: {
          bool: {
            filter: [...filter, ...must.filter((m) => !m.match_all)],
            ...(mustNot.length > 0 ? { must_not: mustNot } : {}),
          },
        },
        size: 0,
        track_total_hits: true,
        aggs: {
          ...places,
          ...(spec.years.length > 0
            ? {
                years: {
                  filters: {
                    filters: Object.fromEntries(spec.years.map((y) => [y.key, y.filter])),
                  },
                  aggs: places,
                },
              }
            : {}),
          ...(spec.companies
            ? {
                companies: {
                  terms: { field: 'companyId.keyword', size: 20_000 },
                  aggs: places,
                },
              }
            : {}),
        },
      });
      const aggs = (found?.aggregations ?? {}) as PlaceBuckets & {
        years?: { buckets?: Record<string, PlaceBuckets & { doc_count: number }> };
        companies?: { buckets?: Array<PlaceBuckets & { key: string; doc_count: number }> };
      };
      const total = found?.hits?.total;
      const landingFacets: LandingFacets = {
        total: typeof total === 'number' ? total : Number(total?.value ?? 0),
        places: readPlaces(aggs),
        years: Object.fromEntries(
          Object.entries(aggs.years?.buckets ?? {}).map(([key, bucket]) => [
            key,
            { total: bucket.doc_count, places: readPlaces(bucket) },
          ])
        ),
        companies: Object.fromEntries(
          (aggs.companies?.buckets ?? []).map((bucket) => [
            String(bucket.key),
            { total: bucket.doc_count, places: readPlaces(bucket) },
          ])
        ),
      };
      return { hits: [], total: landingFacets.total, facets: {}, landingFacets };
    }

    // The companies hiring among the matches: the same filters, no scoring or
    // documents, by company with its name and logo. A confidential job isn't
    // filed under its company (jobDocument), so it never names one here.
    if (options.companies) {
      const size = Math.min(Math.max(Math.trunc(options.companies.size) || 1, 1), 50);
      const found = await searchAs('Company filter list').search({
        index: ELASTIC_INDICES.JOBS,
        query: {
          bool: {
            filter: [...filter, ...must.filter((m) => !m.match_all)],
            ...(mustNot.length > 0 ? { must_not: mustNot } : {}),
          },
        },
        size: 0,
        track_total_hits: true,
        aggs: {
          companies: {
            // The field has no mapping of its own: its exact value is under .keyword.
            terms: { field: 'companyId.keyword', size },
            aggs: {
              name: { terms: { field: 'companyName.keyword', size: 1 } },
              logo: { terms: { field: 'companyLogo', size: 1 } },
            },
          },
        },
      });
      type Term = { key: string; doc_count: number };
      const buckets = (found?.aggregations?.companies?.buckets ?? []) as Array<
        Term & { name?: { buckets?: Term[] }; logo?: { buckets?: Term[] } }
      >;
      const companies: JobSearchCompany[] = buckets
        .map((bucket) => ({
          id: String(bucket.key),
          name: String(bucket.name?.buckets?.[0]?.key ?? ''),
          logo: bucket.logo?.buckets?.[0]?.key ? String(bucket.logo.buckets[0].key) : null,
          jobs: bucket.doc_count,
        }))
        .filter((company) => company.name !== '');
      const total = found?.hits?.total;
      const companiesResult = {
        hits: [],
        total: typeof total === 'number' ? total : Number(total?.value ?? 0),
        facets: {},
        companies,
      };
      if (cacheKey) {
        redis.set(cacheKey, JSON.stringify(companiesResult), 'EX', ES_CACHE_TTL).catch(() => {});
      }
      return companiesResult;
    }

    const functions: any[] = [
      { gauss: { [dateField]: { origin: 'now', scale: '7d', decay: 0.5 } }, weight: 10 },
      { filter: { term: { isFeatured: true } }, weight: 15 },
      { filter: { term: { isPremium: true } }, weight: 20 },
    ];
    // Native jobs first (free-routes §3.8): a boost of their own, and every
    // external job's score scaled by its source's weight (0.6 by default),
    // below. "mixed" on the homepage turns the boost off there.
    const nativeBoost = ingest?.ranking.nativeBoost ?? 12;
    if (
      hasExternal &&
      nativeBoost > 0 &&
      !(filters.surface === 'homepage' && ingest?.ranking.homepageMode === 'mixed')
    ) {
      functions.push({ filter: notExternal, weight: nativeBoost });
    }
    if (filters.salaryMin || filters.salaryMax) {
      functions.push({
        filter: { range: { salaryMax: { gte: filters.salaryMin || 0 } } },
        weight: 5,
      });
    }
    // Array.isArray, NOT `.length > 0`. On the public route `filters.skills`
    // arrives as a bare STRING when it carries no operator characters
    // (public-jobs.service.ts routes operator-bearing input to `skillsBool`
    // instead). `"React".length > 0` passes a truthiness check, and
    // `terms: { skills: "React" }` is invalid — `terms` requires an array — so
    // OpenSearch rejected the whole query and /public/jobs?skills=React 500'd.
    if (Array.isArray(filters.skills) && filters.skills.length > 0) {
      functions.push({ filter: { terms: { skills: filters.skills } }, weight: 8 });
    }
    if (filters.latitude && filters.longitude) {
      functions.push({
        gauss: {
          location_geo: {
            origin: { lat: filters.latitude, lon: filters.longitude },
            scale: '50km',
            offset: '10km',
            decay: 0.5,
          },
        },
        weight: 10,
      });
    }
    // A signed-in candidate's profile: what fits it ranks higher. Weights add
    // to the paid ones (premium 20, featured 15, native 12), never replace
    // them, and nothing is filtered out. Only when the order is by relevance:
    // by date, pay or distance the score doesn't order anything, and the
    // search isn't reported as ranked for them.
    const personal = ordersByScore(filters) ? personalFunctions(options.personalize, fields) : [];
    functions.push(...personal);

    // Every order ends on `id`, so it is total: page boundaries stay put
    // between requests and a `search_after` cursor resumes exactly (task 0.9).
    const sort: any[] = [];
    // The company the words name, its jobs first in the best-match order. A
    // cursor resumes in the order it was made in: [first?, score, id].
    let cursor: unknown[] | null =
      Array.isArray(filters.searchAfter) && filters.searchAfter.length > 0
        ? filters.searchAfter
        : null;
    const companyFirst =
      named !== null && named.first && ordersByScore(filters) && (!cursor || cursor.length === 3);
    if (companyFirst && named) {
      sort.push({
        _script: {
          type: 'number',
          order: 'desc',
          script: { source: NAMED_COMPANY_FIRST, params: { ids: named.ids } },
        },
      });
    } else if (cursor?.length === 3 && ordersByScore(filters)) {
      cursor = cursor.slice(1);
    }
    if (filters.sortBy === 'distance' && filters.latitude && filters.longitude) {
      sort.push({
        _geo_distance: {
          location_geo: { lat: filters.latitude, lon: filters.longitude },
          order: 'asc',
          unit: 'km',
        },
      });
    } else if (filters.sortBy === 'date') {
      sort.push({ [dateField]: { order: 'desc', unmapped_type: 'date' } });
    } else if (filters.sortBy === 'salary') sort.push({ salaryMax: 'desc' });
    else if (filters.sortBy === 'salary_asc') sort.push({ salaryMin: 'asc' });
    else sort.push({ _score: 'desc' });
    sort.push({ id: 'asc' });

    const aggs: any = {
      workMode: { terms: { field: 'workMode', size: 10 } },
      // Only jobs whose job type and experience are stated count in these two.
      type: {
        filter: { bool: { must_not: [{ term: { jobTypeKnown: false } }] } },
        aggs: { inner: { terms: { field: 'type', size: 10 } } },
      },
      experienceLevel: { terms: { field: 'experienceLevel', size: 10 } },
      shiftType: { terms: { field: 'shiftType', size: 10 } },
      industry: { terms: { field: 'industry', size: 20 } },
      department: { terms: { field: 'department', size: 20 } },
      companyType: { terms: { field: 'companyType', size: 10 } },
      urgencyLevel: { terms: { field: 'urgencyLevel', size: 5 } },
      educationRequired: { terms: { field: 'educationRequired', size: 10 } },
      topSkills: { terms: { field: 'skills', size: 30 } },
      topLocations: { terms: { field: 'location.keyword', size: 20 } },
      // The Location filter by place: one "Bengaluru" for every spelling (services/places)
      topPlaces: { terms: { field: 'placeCityIds', size: 60 } },
      // …grouped under their states in the sidebar
      topPlaceStates: { terms: { field: 'placeStateIds', size: 40 } },
      topCompanies: { terms: { field: 'companyName.keyword', size: 20 } },
      salaryRange: {
        range: {
          field: 'salaryMax',
          ranges: [
            { key: '0-3L', to: 300000 },
            { key: '3-6L', from: 300000, to: 600000 },
            { key: '6-10L', from: 600000, to: 1000000 },
            { key: '10-15L', from: 1000000, to: 1500000 },
            { key: '15-25L', from: 1500000, to: 2500000 },
            { key: '25-50L', from: 2500000, to: 5000000 },
            { key: '50L+', from: 5000000 },
          ],
        },
      },
      experienceRange: {
        filter: { bool: { must_not: [{ term: { experienceKnown: false } }] } },
        aggs: {
          inner: {
            range: {
              field: 'experienceMin',
              ranges: [
                { key: 'Fresher', to: 1 },
                { key: '1-3 years', from: 1, to: 3 },
                { key: '3-5 years', from: 3, to: 5 },
                { key: '5-8 years', from: 5, to: 8 },
                { key: '8-12 years', from: 8, to: 12 },
                { key: '12+ years', from: 12 },
              ],
            },
          },
        },
      },
      postedDate: {
        date_range: {
          // Same field as the postedAfter filter, so a bucket's count matches
          // what selecting it returns.
          field: dateField,
          ranges: [
            { key: 'Last 24 hours', from: 'now-1d/d' },
            { key: 'Last 3 days', from: 'now-3d/d' },
            { key: 'Last 7 days', from: 'now-7d/d' },
            { key: 'Last 14 days', from: 'now-14d/d' },
            { key: 'Last 30 days', from: 'now-30d/d' },
          ],
        },
      },
      // Enterprise aggregations
      functionalArea: { terms: { field: 'functionalArea', size: 25 } },
      noticePeriodPreference: { terms: { field: 'noticePeriodPreference', size: 10 } },
      diversityTags: { terms: { field: 'diversityTags', size: 20 } },
      postingVisibility: { terms: { field: 'postingVisibility', size: 5 } },
      // What jobs offer (the Benefits filter's counts): every catalogue item
      benefitKeys: { terms: { field: 'benefitKeys', size: 160 } },
    };
    // Related searches: the titles that stand out among the best matches
    // compared with all jobs ("react" → React JS Developer, Frontend
    // Developer), not merely the most common ones
    if (text && !options.relaxed) {
      aggs.related = {
        sampler: { shard_size: 300 },
        aggs: {
          titles: { significant_terms: { field: 'title.keyword', size: 15, min_doc_count: 3 } },
        },
      };
    }

    // A sidebar's picks filter the hits after scoring (post_filter), and each
    // facet is counted with every pick but its own: picking "Remote" leaves
    // On-site and Hybrid with their counts, as enterprise faceting does. The
    // hits and total are the same as filtering in the query.
    const pickClauses = new Set<unknown>();
    for (const group of facetPicks.values()) {
      for (const c of [...group.filter, ...group.mustNot]) pickClauses.add(c);
    }
    const queryFilter = filter.filter((c) => !pickClauses.has(c));
    const queryMustNot = mustNot.filter((c) => !pickClauses.has(c));
    const picksExcept = (facet: string | null) => {
      const groups = [...facetPicks.entries()].filter(([f]) => f !== facet).map(([, g]) => g);
      const f = groups.flatMap((g) => g.filter);
      const n = groups.flatMap((g) => g.mustNot);
      return f.length + n.length > 0
        ? { bool: { ...(f.length ? { filter: f } : {}), ...(n.length ? { must_not: n } : {}) } }
        : null;
    };
    const postFilter = picksExcept(null);
    for (const key of Object.keys(aggs)) {
      // The states' counts belong to the Location pick, as the cities' do
      const group = key === 'topPlaceStates' ? 'topPlaces' : key;
      const scope = picksExcept(facetPicks.has(group) ? group : null);
      if (scope) aggs[key] = { filter: scope, aggs: { inner: aggs[key] } };
    }

    const scored = {
      function_score: {
        query: {
          bool: {
            must,
            filter: queryFilter,
            ...(queryMustNot.length > 0 ? { must_not: queryMustNot } : {}),
          },
        },
        functions,
        score_mode: 'sum',
        boost_mode: 'multiply',
      },
    };
    const searchParams: any = {
      index: ELASTIC_INDICES.JOBS,
      // An external job's whole score is scaled by its weight; native jobs are 1.
      query: hasExternal
        ? {
            function_score: {
              query: scored,
              functions: [{ field_value_factor: { field: 'rankWeight', missing: 1 } }],
              boost_mode: 'multiply',
            },
          }
        : scored,
      ...(postFilter ? { post_filter: postFilter } : {}),
      aggs,
      // The plain-text description is for searching and marking; cards have
      // the description as written. A re-ranking window reads only the fields
      // it scores (sourceFields), unmarked.
      _source: options.sourceFields
        ? { includes: options.sourceFields }
        : { excludes: ['descriptionText'] },
      ...(highlightQuery && !options.sourceFields
        ? { highlight: highlightFor(highlightQuery, JOB_HIGHLIGHT_FIELDS) }
        : {}),
      size: filters.size || 20,
      sort,
      // Exact totals: page counts and sitemap shards need the real number,
      // not OpenSearch's default "10,000 or more".
      track_total_hits: true,
      // A query that runs long answers with what it found instead of holding
      // the cluster (a pathological wildcard, a node under load)
      timeout: SEARCH_TIMEOUT,
    };
    // Deep pages resume after the previous page's last hit; otherwise from/size.
    if (cursor) {
      searchParams.search_after = cursor;
    } else {
      searchParams.from = filters.from || 0;
    }

    const result = await tracer.startActiveSpan('elasticsearch.searchJobs', async (span) => {
      span.setAttribute('db.system', 'elasticsearch');
      span.setAttribute('db.operation', 'search');
      span.setAttribute('db.elasticsearch.index', ELASTIC_INDICES.JOBS);
      try {
        const res = await searchAs(
          options.relaxed ? 'Job results (any word)' : 'Job results'
        ).search(searchParams);
        span.setAttribute('db.elasticsearch.hits', res.hits.total.value);
        span.setStatus({ code: SpanStatusCode.OK });
        return res;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
        throw error;
      } finally {
        span.end();
      }
    });

    const facets = facetsOf(result.aggregations);
    if (facets.topPlaces) {
      facets.topPlaces = labelledPlaceBuckets(facets.topPlaces as any) as any;
    }
    if (facets.topPlaceStates) {
      facets.topPlaceStates = labelledPlaceBuckets(facets.topPlaceStates as any) as any;
    }

    // The logo a source's licence requires on every advert ("Jobs by Adzuna").
    const logos = hasExternal ? await sourceLogos().catch(() => null) : null;
    const searchResult: JobSearchResult = {
      hits: result.hits.hits.map((hit: any) => {
        const s = hit._source;
        return {
          ...s,
          ...(s.origin === 'EXTERNAL' && s.sourceKey && logos?.get(s.sourceKey)
            ? { sourceLogo: logos.get(s.sourceKey) }
            : {}),
          // Map ES flat fields back to frontend Job shape
          skillsRequired: s.skills || [],
          niceToHaveSkills: s.niceToHaveSkills || [],
          certificationsRequired: s.certificationsRequired || [],
          tags: s.tags || [],
          jobPerks: s.jobPerks || [],
          company: {
            id: s.companyId || s.id,
            companyName: s.companyName || '',
            logo: s.companyLogo || null,
            industry: s.companyIndustry || s.industry || null,
            companyType: s.companyType || null,
            companySize: s.companySize || null,
            isVerified: s.companyIsVerified || false,
            claimStatus: s.companyClaimStatus || null,
          },
          _score: hit._score,
          _highlight: hit.highlight || {},
          // Its point on the map, for the map view and "x km away"
          ...hitPoint(s),
        };
      }),
      total: result.hits.total.value,
      facets,
      // Where the next page starts, when this one was full (null on the last).
      nextCursor:
        result.hits.hits.length === searchParams.size && result.hits.hits.at(-1)?.sort
          ? encodeSearchCursor(result.hits.hits.at(-1).sort)
          : null,
      relatedSearches: relatedSearchesOf(result.aggregations?.related, text),
      ...(personal.length > 0 ? { personalized: true } : {}),
    };

    // The same role from the same company in other cities: each card can say
    // "+N more locations" (every one of those jobs still shows on its own)
    // (Not for a re-ranking window: only its page, read again, shows cards.)
    const elsewhere = options.sourceFields
      ? null
      : await this.sameRoleElsewhere(searchResult.hits, fields, dateField).catch((err) => {
          logger.debug(`Same-role lookup failed: ${(err as Error).message}`);
          return null;
        });
    if (elsewhere) {
      for (const hit of searchResult.hits) {
        const other = elsewhere.get(hit.id);
        if (other) hit.otherLocations = other;
      }
    }

    // Optional caps on external jobs in the first ten results (capExternalShare)
    const firstPage = !searchParams.search_after && !searchParams.from;
    const byRelevance = !filters.sortBy || filters.sortBy === 'relevance';
    if (firstPage && byRelevance && hasExternal) {
      // The company the words name keeps its jobs first, wherever they come from
      searchResult.hits = await this.capExternalShare(
        searchResult.hits,
        new Set(companyFirst && named ? named.ids : [])
      );
    }

    // Nothing found: the words corrected ("Showing results for…"), else any
    // of them. Counted in analytics as what was typed, found nothing.
    const foundTotal = searchResult.total;
    let answer: JobSearchResult = searchResult;
    if (foundTotal === 0 && text && options.correct && !options.countOnly && !options.facets) {
      const retried = await this.retryEmptySearch(
        text,
        ELASTIC_INDICES.JOBS,
        (q, retry) =>
          this.searchJobs(q, filters, { ...options, ...retry, correct: false, track: false }),
        // A company's name is spelt as it should be ("ARJ Associate" isn't "art associate")
        { correct: named === null }
      );
      if (retried) answer = retried;
    }
    // The company the words name, said back: "ARJ ASSOCIATE has no open jobs right now"
    if (named?.company) answer = { ...answer, namedCompany: named.company };

    // Cache result in Redis (fire-and-forget)
    if (cacheKey) {
      redis.set(cacheKey, JSON.stringify(answer), 'EX', ES_CACHE_TTL).catch(() => {});
    }

    // Track search event (fire-and-forget)
    if (options.track !== false) {
      publishEvent(KafkaTopics.SEARCH_PERFORMED, query || 'browse', {
        searchType: 'jobs' as const,
        query: query || null,
        resultCount: foundTotal,
      }).catch(() => {});
    }

    return answer;
  }

  /**
   * A search that found nothing, run again: with the words corrected when a
   * correction finds results ("Showing results for…"), else with any of the
   * words (two or more), typos forgiven. Null when neither finds anything.
   */
  private async retryEmptySearch<T extends { total: number }>(
    text: string,
    index: string,
    run: (query: string, retry: { relaxed?: boolean }) => Promise<T>,
    /** `correct: false`: only any of the words, never a corrected spelling */
    opts: { correct?: boolean } = {}
  ): Promise<(T & SearchCorrection) | null> {
    try {
      const corrected = opts.correct === false ? null : await this.didYouMean(text, index);
      if (corrected) {
        const found = await run(corrected, {});
        if (found.total > 0) return { ...found, correctedQuery: corrected, originalQuery: text };
      }
      if (searchWords(parseSearch(text).text).length >= 2) {
        const loosened = await run(text, { relaxed: true });
        if (loosened.total > 0) return { ...loosened, relaxed: true, originalQuery: text };
      }
    } catch (error) {
      logger.debug(`Retrying an empty search failed: ${(error as Error).message}`);
    }
    return null;
  }

  /**
   * The companies a job search's words name (services/company-names.ts),
   * when the words are only a name (no operator but "-word"): their jobs
   * match however the name was typed and come first, and the listed one is
   * named back with its open jobs. One request counts what's needed: each
   * company's jobs anyone can find, and the other jobs that have the words
   * as a skill. A name that is also a skill on SKILL_SEARCH_MIN_JOBS of them
   * ("MongoDB") is a skill search too: its company's jobs don't jump it.
   */
  private async namedJobCompanies(parsed: ParsedSearch): Promise<NamedJobCompanies | null> {
    const operators =
      parsed.required.length + parsed.phrases.length + parsed.anyOf.length + parsed.fielded.length;
    if (!parsed.text || operators > 0) return null;
    const companies = await companiesNamedBy(parsed.text);
    if (companies.length === 0) return null;
    const ids = companies.map((company) => company.id);
    const res = await searchAs('Company named in the search').search({
      index: ELASTIC_INDICES.JOBS,
      size: 0,
      timeout: SEARCH_TIMEOUT,
      query: { bool: { filter: LISTED_JOB_FILTERS } },
      aggs: {
        open: {
          filter: { terms: { 'companyId.keyword': ids } },
          aggs: { company: { terms: { field: 'companyId.keyword', size: ids.length } } },
        },
        asSkill: {
          filter: {
            bool: {
              filter: [{ term: { skills: { value: parsed.text, case_insensitive: true } } }],
              must_not: [{ terms: { 'companyId.keyword': ids } }],
            },
          },
        },
      },
    });
    const open = new Map<string, number>();
    for (const bucket of res?.aggregations?.open?.company?.buckets ?? []) {
      open.set(String(bucket.key), Number(bucket.doc_count) || 0);
    }
    const asSkill = Number(res?.aggregations?.asSkill?.doc_count ?? 0);
    // Its page is linked, so only a listed company is named back
    const shown = companies
      .filter((company) => company.listed)
      .map((company) => ({ ...company, openJobs: open.get(company.id) ?? 0 }))
      .sort((a, b) => b.openJobs - a.openJobs || Number(b.whole) - Number(a.whole))[0];
    return {
      ids,
      first: asSkill < SKILL_SEARCH_MIN_JOBS,
      company: shown
        ? {
            id: shown.id,
            name: shown.name,
            slug: shown.slug,
            logo: shown.logo,
            openJobs: shown.openJobs,
          }
        : null,
    };
  }

  /**
   * For each job on a page, the other cities where its company posts the
   * same role (same company, same title in any case) among jobs anyone can
   * find: what a card's "+N more locations" lists. Only adds information;
   * every one of those jobs still shows in the results on its own.
   * Confidential jobs are left out on both sides, so no card can name the
   * company behind one.
   */
  private async sameRoleElsewhere(
    hits: any[],
    indexed: Set<string>,
    dateField: string
  ): Promise<Map<string, OtherLocations>> {
    const found = new Map<string, OtherLocations>();
    const byName = indexed.has('title.lower');
    const titleField = byName ? 'title.lower' : 'title.keyword';
    // As the field files it: lower case and no accents (sort_normalizer), or as written
    const titleKey = (title: string) =>
      byName ? title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() : title;
    const placeKey = (place: string) => place.trim().toLowerCase();
    const jobs = hits.filter(
      (h) =>
        h &&
        !h.isConfidential &&
        typeof h.id === 'string' &&
        typeof h.companyId === 'string' &&
        typeof h.title === 'string' &&
        h.title.trim()
    );
    if (jobs.length === 0) return found;
    const companyIds = [...new Set(jobs.map((h) => h.companyId as string))];
    const titles = [...new Set(jobs.map((h) => titleKey(h.title)))];

    const READ_PER_ROLE = 25;
    const res = await searchAs('+N more locations').search({
      index: ELASTIC_INDICES.JOBS,
      size: 0,
      _source: false,
      timeout: SEARCH_TIMEOUT,
      query: {
        bool: {
          filter: [
            ...LISTED_JOB_FILTERS,
            { terms: { 'companyId.keyword': companyIds } },
            { terms: { [titleField]: titles } },
          ],
          must_not: [{ term: { isConfidential: true } }],
        },
      },
      aggs: {
        company: {
          terms: { field: 'companyId.keyword', size: companyIds.length },
          aggs: {
            title: {
              terms: { field: titleField, size: 50 },
              aggs: {
                jobs: {
                  top_hits: {
                    size: READ_PER_ROLE,
                    _source: ['id', 'slug', 'location'],
                    sort: [{ [dateField]: { order: 'desc', unmapped_type: 'date' } }],
                  },
                },
              },
            },
          },
        },
      },
    });

    // company id → title → the role's postings
    const roles = new Map<string, { total: number; docs: any[] }>();
    for (const company of res.aggregations?.company?.buckets ?? []) {
      for (const title of company.title?.buckets ?? []) {
        roles.set(`${company.key}\u0000${title.key}`, {
          total: Number(title.doc_count ?? 0),
          docs: (title.jobs?.hits?.hits ?? []).map((h: any) => h._source).filter(Boolean),
        });
      }
    }
    for (const job of jobs) {
      const role = roles.get(`${job.companyId}\u0000${titleKey(job.title)}`);
      if (!role) continue;
      const own = placeKey(String(job.location ?? ''));
      const seen = new Set<string>([own]);
      const items: OtherLocations['items'] = [];
      for (const doc of role.docs) {
        if (!doc?.id || doc.id === job.id || typeof doc.location !== 'string') continue;
        const key = placeKey(doc.location);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        items.push({ id: doc.id, slug: doc.slug ?? null, location: doc.location });
      }
      if (items.length === 0) continue;
      found.set(job.id, {
        count: items.length,
        more: role.total > role.docs.length,
        items: items.slice(0, 12),
      });
    }
    return found;
  }

  /**
   * Turns on OpenSearch Query Insights (the bundled query-insights plugin):
   * the slowest and heaviest searches of the last hour, grouped by their
   * shape, for /super-admin/search-insights. Idempotent; a cluster without
   * the plugin, or that refuses the grouping setting, is left as it was.
   */
  async ensureQueryInsights(): Promise<boolean> {
    const base: Record<string, unknown> = {};
    for (const metric of ['latency', 'cpu', 'memory']) {
      base[`search.insights.top_queries.${metric}.enabled`] = true;
      base[`search.insights.top_queries.${metric}.top_n_size`] = 20;
      base[`search.insights.top_queries.${metric}.window_size`] = '1h';
    }
    try {
      const current = await elasticClient.cluster.getSettings({ flat_settings: true });
      const persistent = (current?.persistent ?? {}) as Record<string, unknown>;
      if (
        String(persistent['search.insights.top_queries.latency.enabled']) === 'true' &&
        String(persistent['search.insights.top_queries.cpu.enabled']) === 'true' &&
        String(persistent['search.insights.top_queries.memory.enabled']) === 'true'
      ) {
        return true;
      }
      try {
        await elasticClient.cluster.putSettings({
          body: {
            persistent: { ...base, 'search.insights.top_queries.group_by': 'similarity' },
          },
        });
      } catch {
        // An older plugin without grouping: the top queries one by one
        await elasticClient.cluster.putSettings({ body: { persistent: base } });
      }
      logger.info('Search: Query Insights turned on (top queries by latency, CPU and memory)');
      return true;
    } catch (error) {
      logger.warn(`Search: Query Insights not available (${(error as Error).message})`);
      return false;
    }
  }

  /**
   * The engine's own view (Query Insights): the slowest, most CPU- and
   * memory-hungry searches of the last hour, each with how often its shape
   * ran. `enabled: false` when the plugin is missing or switched off.
   */
  async engineInsights(): Promise<EngineInsights> {
    const empty: EngineInsights = { enabled: false, latency: [], cpu: [], memory: [] };
    const read = async (type: 'latency' | 'cpu' | 'memory') => {
      const res = await elasticClient.transport.request({
        method: 'GET',
        path: '/_insights/top_queries',
        querystring: { type },
        body: undefined,
      });
      const list = Array.isArray(res?.top_queries) ? res.top_queries : [];
      return list.slice(0, 20).map((q: any) => engineQueryOf(q, type));
    };
    try {
      const [latency, cpu, memory] = await Promise.all([
        read('latency'),
        read('cpu'),
        read('memory'),
      ]);
      return { enabled: true, latency, cpu, memory };
    } catch (error) {
      logger.debug(`Query Insights unavailable: ${(error as Error).message}`);
      return empty;
    }
  }

  // ─── Search Candidates (with aggregations + highlighting) ───────────

  async searchCandidates(
    query: any,
    filters: any = {},
    options: {
      track?: boolean;
      /** Any of the words, typos forgiven (a search that found nothing, retried) */
      relaxed?: boolean;
      /**
       * Retry a search that finds nothing: the words corrected, else any of
       * them. For the search pages people type in; never alerts, digests or
       * counts, which must say "nothing" when nothing matches.
       */
      correct?: boolean;
    } = {}
  ): Promise<CandidateSearchResult> {
    if (!(await isFeatureEnabled('enableElasticsearch'))) {
      logger.debug('Elasticsearch disabled via feature flag — returning empty search results');
      return { hits: [], total: 0, facets: {} };
    }

    // Check Redis cache before hitting ES
    const variant = { relaxed: options.relaxed, correct: options.correct };
    const candidateCacheHash = createHash('md5')
      .update(JSON.stringify({ type: 'candidates', query, filters, ...variant }))
      .digest('hex');
    const candidateVersion = await tagVersions([SEARCH_TAGS.candidates]);
    const candidateCacheKey =
      candidateVersion === null
        ? null
        : `${ES_CACHE_PREFIX}candidates:${candidateVersion}:${candidateCacheHash}`;
    if (candidateCacheKey) {
      try {
        const cached = await redis.get(candidateCacheKey);
        if (cached) {
          logger.debug('ES search cache hit for candidates query');
          return JSON.parse(cached);
        }
      } catch {
        // Redis unavailable — proceed to ES
      }
    }

    const must: any[] = [];
    const filter: any[] = [];
    const mustNot: any[] = [];
    // A sidebar pick, by the facet that counts it: it filters the hits after
    // scoring, and every facet but its own (as the job search does)
    const facetPicks = new Map<string, any[]>();
    const pick = (facet: string, clause: any) => {
      filter.push(clause);
      facetPicks.set(facet, [...(facetPicks.get(facet) ?? []), clause]);
    };

    // The words (lib/search-query.ts): ranked phrase-first, most of them
    // required (all with keywordOperator 'and'), typos forgiven, and the
    // operators honoured: -word and NOT word leave out, "quotes" keep a
    // phrase, OR takes either. The old split on spaces never saw "NOT x".
    const text = cleanSearchText(query);
    let highlightQuery: Record<string, unknown> | null = null;
    if (text) {
      const fields = CANDIDATE_SEARCH_FIELDS[filters.keywordScope] ?? CANDIDATE_SEARCH_FIELDS.all;
      const opts = { requireAll: filters.keywordOperator === 'and', relaxed: options.relaxed };
      const words = textQuery(text, fields, opts);
      if (filters.discoverableOnly) {
        // An employer's search (staff's isn't): a named candidate by every
        // field; an anonymous one only by the fields that can't say who they
        // are, exclusions included (anonymousSafeFields)
        const safe = textQuery(text, anonymousSafeFields(fields), opts);
        must.push({
          bool: {
            should: [
              {
                bool: {
                  must: [words.query ?? { match_all: {} }],
                  must_not: [ANONYMOUS_DOC, ...words.mustNot],
                },
              },
              {
                bool: {
                  filter: [ANONYMOUS_DOC],
                  must: [safe.query ?? { match_all: {} }],
                  must_not: safe.mustNot,
                },
              },
            ],
            minimum_should_match: 1,
          },
        });
      } else {
        if (words.query) must.push(words.query);
        mustNot.push(...words.mustNot);
      }
      highlightQuery = words.highlight;
    }
    // No words: every candidate scores 1 (not 0), so the Premium and boost
    // weights below order them; multiplied by 0 they did nothing.
    if (must.length === 0) must.push({ match_all: {} });

    // Skills — operator-aware (mirror of searchJobs handling).
    if (
      filters.skillsBool &&
      typeof filters.skillsBool === 'object' &&
      !Array.isArray(filters.skillsBool)
    ) {
      const sb = filters.skillsBool as {
        must?: string[];
        should?: string[];
        mustNot?: string[];
        op?: 'AND' | 'OR';
      };
      if (sb.op === 'AND' && sb.must?.length) {
        for (const s of sb.must) filter.push({ term: { skills: s } });
      } else if (sb.should?.length) {
        filter.push({ terms: { skills: sb.should } });
      } else if (sb.must?.length) {
        filter.push({ terms: { skills: sb.must } });
      }
      if (sb.mustNot?.length) {
        filter.push({ bool: { must_not: [{ terms: { skills: sb.mustNot } }] } });
      }
    } else if (typeof filters.skills === 'string' && filters.skills.length > 0) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { parseMultiValue } = require('../lib/operator-parser') as {
        parseMultiValue: (s: string) => {
          must: string[];
          should: string[];
          mustNot: string[];
          op: 'AND' | 'OR';
        };
      };
      const parsed = parseMultiValue(filters.skills);
      if (parsed.op === 'AND' && parsed.must.length) {
        for (const s of parsed.must) filter.push({ term: { skills: s } });
      } else if (parsed.should.length) {
        filter.push({ terms: { skills: parsed.should } });
      }
      if (parsed.mustNot.length) {
        filter.push({ bool: { must_not: [{ terms: { skills: parsed.mustNot } }] } });
      }
    } else if (Array.isArray(filters.skills) && filters.skills.length > 0) {
      filter.push({ terms: { skills: filters.skills } });
    }
    if (Array.isArray(filters.skillsExclude) && filters.skillsExclude.length > 0) {
      filter.push({ bool: { must_not: [{ terms: { skills: filters.skillsExclude } }] } });
    }
    // A place under every name it goes by ("Bangalore" finds profiles saying
    // Bengaluru; "Delhi NCR" finds Gurugram and Noida), any case.
    // `currentLocation` is mapped `text`, so match_phrase_prefix is valid
    // there. `preferredLocations` and `city` are `keyword` and must use
    // `prefix` — same defect that made the public job search 500 on
    // ?industry=/?department=.
    const placeClauses = (names: string[], withPreferred: boolean) =>
      names.flatMap((name) => [
        { term: { 'currentLocation.keyword': { value: name, case_insensitive: true } } },
        { match_phrase_prefix: { currentLocation: name } },
        ...(withPreferred
          ? [
              { term: { preferredLocations: { value: name, case_insensitive: true } } },
              { prefix: { preferredLocations: { value: name, case_insensitive: true } } },
            ]
          : []),
        { term: { city: { value: name, case_insensitive: true } } },
        { prefix: { city: { value: name, case_insensitive: true } } },
      ]);
    // Where they live or would work (services/places, 3 Dec 2026): any of
    // the places asked, each as everyone filed under it ("Maharashtra":
    // every town in it), each typed entry also matched by its spellings as
    // before. A Location pick, so the Location counts stay whole and the
    // "open to anywhere in India" count comes from the same request.
    let placesAsked: {
      resolution: PlaceResolution;
      idsIndexed: boolean;
      placeOnly: any;
    } | null = null;
    const candidatePlacesIndexed = await this.placeIdsIndexed('candidates');
    if (filters.location || filters.place) {
      // Staff's merges in the Places list: other names for places
      await placeListDecisions();
      const resolution = resolvePlaceRequest(
        {
          location: filters.location ? String(filters.location) : undefined,
          place: filters.place ? String(filters.place) : undefined,
        },
        { correct: options.correct }
      );
      const should: any[] = candidatePlacesIndexed ? placeShould('candidates', resolution) : [];
      const legacyNames = [
        ...resolution.typed,
        // A pick before the index has place ids: its name, as before
        ...(candidatePlacesIndexed
          ? []
          : resolution.places
              .filter((p) => p.picked)
              .map(({ place }) => (placeById(filterIdOf(place)) ?? place).name)),
      ];
      for (const name of legacyNames) should.push(...placeClauses(placeSpellings(name), true));
      if (should.length > 0) {
        const placeOnly = { bool: { should, minimum_should_match: 1 } };
        const anywhere =
          (filters.panIndia === true || filters.panIndia === 'true') &&
          candidatePlacesIndexed &&
          panIndiaApplies(resolution);
        pick(
          'topPlaces',
          anywhere
            ? {
                bool: {
                  should: [placeOnly, ANYWHERE_IN_INDIA_CANDIDATES],
                  minimum_should_match: 1,
                },
              }
            : placeOnly
        );
        placesAsked = { resolution, idsIndexed: candidatePlacesIndexed, placeOnly };
      }
    }
    if (filters.excludeLocation?.length > 0) {
      // Each place left out ("|"-separated where they come as one text)
      const excluded: string[] = (
        Array.isArray(filters.excludeLocation) ? filters.excludeLocation : [filters.excludeLocation]
      )
        .flatMap((loc: unknown) => String(loc ?? '').split('|'))
        .map((loc: string) => loc.trim())
        .filter(Boolean);
      for (const loc of excluded) {
        filter.push({
          bool: { must_not: placeClauses(placeSpellings(String(loc)), false) },
        });
        // …and everyone living anywhere in the place ("Maharashtra": every
        // town in it), once the index files where people live (services/places)
        if (candidatePlacesIndexed) {
          for (const { place } of resolvePlaceRequest({ location: String(loc) }).places) {
            mustNot.push({ term: { livePlaceIds: filterIdOf(place) } });
          }
        }
      }
    }
    if (filters.experienceMin) {
      pick('experienceRange', { range: { experienceYears: { gte: filters.experienceMin } } });
    }
    if (filters.experienceMax) {
      // A range ending at a year or less (the "Fresher" bucket) also takes the
      // candidates who say they're freshers, whatever their years say (27 Nov 2026)
      const upToAYear = Number(filters.experienceMax) <= 1 && !filters.experienceMin;
      pick(
        'experienceRange',
        upToAYear
          ? {
              bool: {
                should: [
                  { range: { experienceYears: { lte: filters.experienceMax } } },
                  { term: { careerStage: 'FRESHER' } },
                ],
                minimum_should_match: 1,
              },
            }
          : { range: { experienceYears: { lte: filters.experienceMax } } }
      );
    }
    if (filters.salaryMin) {
      pick(
        'salaryRange',
        filters.includeSalaryNotDisclosed
          ? {
              bool: {
                should: [
                  { range: { expectedSalaryMax: { gte: filters.salaryMin } } },
                  { bool: { must_not: { exists: { field: 'expectedSalaryMin' } } } },
                ],
              },
            }
          : { range: { expectedSalaryMax: { gte: filters.salaryMin } } }
      );
    }
    if (filters.salaryMax) {
      pick(
        'salaryRange',
        filters.includeSalaryNotDisclosed
          ? {
              bool: {
                should: [
                  { range: { expectedSalaryMin: { lte: filters.salaryMax } } },
                  { bool: { must_not: { exists: { field: 'expectedSalaryMin' } } } },
                ],
              },
            }
          : { range: { expectedSalaryMin: { lte: filters.salaryMax } } }
      );
    }
    if (filters.salaryCurrency) filter.push({ term: { salaryCurrency: filters.salaryCurrency } });
    if (filters.noticePeriod) {
      pick('noticePeriod', { term: { noticePeriod: filters.noticePeriod } });
    }
    if (filters.workStatus) pick('workStatus', { term: { workStatus: filters.workStatus } });
    if (filters.gender) pick('gender', { term: { gender: filters.gender } });
    if (filters.willingToRelocate !== undefined) {
      filter.push({ term: { willingToRelocate: filters.willingToRelocate } });
    }
    if (filters.preferredWorkMode) {
      pick('preferredWorkMode', { term: { preferredWorkMode: filters.preferredWorkMode } });
    }
    if (filters.lastActiveWithin) {
      const m = filters.lastActiveWithin.match(/^(\d+)d$/);
      if (m) pick('lastActive', { range: { lastActiveAt: { gte: `now-${m[1]}d` } } });
    }
    if (filters.currentIndustry) {
      pick('currentIndustry', { term: { currentIndustry: filters.currentIndustry } });
    }
    if (filters.hasCareerBreak !== undefined) {
      filter.push({ term: { hasCareerBreak: filters.hasCareerBreak } });
    }
    if (filters.disabilityType) filter.push({ term: { disabilityType: filters.disabilityType } });
    if (filters.certifications) {
      filter.push({
        nested: {
          path: 'certifications',
          query: { match: { 'certifications.name': filters.certifications } },
        },
      });
    }
    if (filters.education) {
      filter.push({
        nested: { path: 'education', query: { match: { 'education.degree': filters.education } } },
      });
    }
    if (filters.excludeKeywords?.length > 0) {
      for (const t of Array.isArray(filters.excludeKeywords)
        ? filters.excludeKeywords
        : [filters.excludeKeywords]) {
        const anyField = {
          multi_match: {
            query: t,
            fields: ['fullName', 'headline', 'skills', 'currentRole', 'bio'],
          },
        };
        filter.push({
          bool: {
            must_not: filters.discoverableOnly
              ? {
                  // An anonymous candidate: only their role and skills count
                  bool: {
                    should: [
                      { bool: { must: [anyField], must_not: [ANONYMOUS_DOC] } },
                      {
                        bool: {
                          filter: [ANONYMOUS_DOC],
                          must: [{ multi_match: { query: t, fields: ['skills', 'currentRole'] } }],
                        },
                      },
                    ],
                    minimum_should_match: 1,
                  },
                }
              : anyField,
          },
        });
      }
    }
    if (filters.currentCompany) {
      filter.push({ match: { currentCompany: filters.currentCompany } });
      // An employer's search: an anonymous candidate's current company is
      // theirs to keep, so it never places them (anonymous-profile.service.ts)
      if (filters.discoverableOnly) filter.push({ bool: { must_not: [ANONYMOUS_DOC] } });
    }
    if (filters.excludeCompany?.length > 0) {
      for (const c of Array.isArray(filters.excludeCompany)
        ? filters.excludeCompany
        : [filters.excludeCompany]) {
        const atCompany = { match: { currentCompany: c } };
        filter.push({
          bool: {
            // ... nor leaves them out (which would say where they work)
            must_not: filters.discoverableOnly
              ? { bool: { must: [atCompany], must_not: [ANONYMOUS_DOC] } }
              : atCompany,
          },
        });
      }
    }
    if (filters.designation) filter.push({ match: { currentRole: filters.designation } });
    if (filters.department) {
      pick('currentDepartment', { term: { currentDepartment: filters.department } });
    }
    if (filters.ageMin || filters.ageMax) {
      const dobRange: any = {};
      if (filters.ageMax) dobRange.gte = `now-${filters.ageMax}y/d`;
      if (filters.ageMin) dobRange.lte = `now-${filters.ageMin}y/d`;
      filter.push({ range: { dob: dobRange } });
    }
    if (filters.preferredJobType) {
      filter.push({ term: { preferredJobType: filters.preferredJobType } });
    }
    if (filters.servingNoticePeriod !== undefined) {
      filter.push({ term: { servingNoticePeriod: filters.servingNoticePeriod } });
    }
    if (filters.hasResume !== undefined) filter.push({ term: { hasResume: filters.hasResume } });
    if (filters.verifiedMobile !== undefined) {
      filter.push({ term: { isMobileVerified: filters.verifiedMobile } });
    }
    if (filters.verifiedEmail !== undefined) {
      filter.push({ term: { isEmailVerified: filters.verifiedEmail } });
    }
    // "ID-verified only": the candidates the caller read from the requests
    // (candidate-trust.ts idVerifiedCandidateIds), not an index field
    if (Array.isArray(filters.onlyUserIds)) {
      filter.push({ terms: { userId: filters.onlyUserIds } });
    }
    if (filters.registeredAfter) {
      filter.push({ range: { createdAt: { gte: filters.registeredAfter } } });
    }
    if (filters.modifiedAfter) {
      filter.push({ range: { updatedAt: { gte: filters.modifiedAfter } } });
    }
    if (filters.latitude && filters.longitude && filters.radiusKm) {
      filter.push({
        geo_distance: {
          distance: `${filters.radiusKm}km`,
          location_geo: { lat: filters.latitude, lon: filters.longitude },
        },
      });
    }
    if (filters.openToWork) pick('openToWork', { term: { openToWork: filters.openToWork } });
    if (filters.category) pick('category', { term: { category: filters.category } });
    if (filters.isVeteran === 'true') filter.push({ term: { isVeteran: true } });
    if (filters.careerBreakType) {
      filter.push({ term: { careerBreakType: filters.careerBreakType } });
    }
    if (filters.experienceLevel) {
      pick('experienceLevel', { term: { experienceLevel: filters.experienceLevel } });
    }
    // Career stage (27 Nov 2026): freshers or experienced; final-year students;
    // the year they graduate (or are expected to)
    if (filters.careerStage === 'FRESHER' || filters.careerStage === 'EXPERIENCED') {
      filter.push({ term: { careerStage: filters.careerStage } });
    }
    if (filters.studying === true) filter.push({ term: { studying: true } });
    if (filters.graduationYearFrom || filters.graduationYearTo) {
      filter.push({
        range: {
          graduationYear: {
            ...(filters.graduationYearFrom ? { gte: filters.graduationYearFrom } : {}),
            ...(filters.graduationYearTo ? { lte: filters.graduationYearTo } : {}),
          },
        },
      });
    }
    if (filters.highestEducationLevel) {
      pick('highestEducationLevel', {
        term: { highestEducationLevel: filters.highestEducationLevel },
      });
    }
    if (filters.highestDegree) filter.push({ term: { highestDegree: filters.highestDegree } });
    if (filters.functionalArea) {
      pick('functionalArea', { term: { functionalArea: filters.functionalArea } });
    }
    if (filters.drivingLicenseType) {
      pick('drivingLicenseType', { term: { drivingLicenseType: filters.drivingLicenseType } });
    }
    if (filters.isPhysicallyChallenged !== undefined) {
      filter.push({ term: { isPhysicallyChallenged: filters.isPhysicallyChallenged } });
    }
    if (filters.nationality) filter.push({ term: { nationality: filters.nationality } });
    if (filters.travelWillingnessMin) {
      filter.push({ range: { travelWillingnessPercent: { gte: filters.travelWillingnessMin } } });
    }
    if (filters.itSkill) {
      filter.push({
        nested: {
          path: 'itSkills',
          query: {
            bool: {
              should: [
                { term: { 'itSkills.technology': filters.itSkill } },
                { match: { 'itSkills.technology.text': filters.itSkill } },
              ],
            },
          },
        },
      });
    }
    if (filters.workPermit) {
      filter.push({
        bool: {
          should: [
            {
              wildcard: {
                visaStatus: { value: `*${filters.workPermit}*`, case_insensitive: true },
              },
            },
            {
              wildcard: {
                workPermitStatus: { value: `*${filters.workPermit}*`, case_insensitive: true },
              },
            },
          ],
        },
      });
    }
    if (filters.educationLevel) {
      const levelPatterns: Record<string, string[]> = {
        UG: ['B.Tech', 'B.E', 'B.Sc', 'B.Com', 'B.A', 'BBA', 'BCA', 'Bachelor'],
        PG: ['M.Tech', 'M.E', 'M.Sc', 'M.Com', 'M.A', 'MBA', 'MCA', 'Master', 'MSW', 'MPhil'],
        DOCTORATE: ['Ph.D', 'PhD', 'Doctorate', 'D.Sc', 'D.Phil'],
      };
      const patterns = levelPatterns[filters.educationLevel];
      if (patterns) {
        filter.push({
          nested: {
            path: 'education',
            query: {
              bool: {
                should: patterns.map((p) => ({ match_phrase_prefix: { 'education.degree': p } })),
              },
            },
          },
        });
      }
    }

    // Candidates keeping away from the searching company ("Hide from these
    // companies"; services/candidate-visibility.ts). The caller filters the
    // page again from the database, so a document not yet re-indexed with
    // its keys is still left out.
    if (filters.hiddenFromCompany) {
      const keptAway = blocksCompanyQuery(filters.hiddenFromCompany);
      if (keptAway) filter.push({ bool: { must_not: [keptAway] } });
    }
    // Employers find only the candidates who let them: profile not private,
    // resume search on (candidate-visibility.ts). A document from before the
    // field existed has none and stays in; the caller filters the page again
    // from the database.
    if (filters.discoverableOnly) {
      filter.push({ bool: { must_not: [{ term: { searchable: false } }] } });
      // (An anonymous candidate's words: matched only by the fields that
      // can't say who they are, in the words clause above.)
    }

    const functions: any[] = [];

    // Plan-promise: Candidate Premium = "Top Visibility" + "7 Days Profile Boost".
    // Add scoring functions that bump Premium / boosted candidates to
    // the top of the result set. We resolve userIds at query-time (one
    // indexed Entitlement lookup per feature) — fast enough for ES
    // searches that already touch Redis + ES.
    //
    // The boost (weight 12) requires BOTH the feature flag AND an active
    // `profileBoostActiveUntil > now()`. The Premium plan grants a 7-day
    // BOOST_DAYS pool the candidate spends ONE day at a time (Option B
    // — see candidate.service.activateProfileBoost), so the boost should
    // only apply during the activated window, not the whole 30-day plan
    // lifetime.
    try {
      const { getUsersWithFeatureAll } = await import('./entitlement.service');
      const now = new Date();
      const [premiumIds, boostFeatureIds, activeBoostRows] = await Promise.all([
        getUsersWithFeatureAll('feature.candidate_top_visibility'),
        getUsersWithFeatureAll('feature.candidate_profile_boost'),
        prisma.candidateProfile.findMany({
          where: { profileBoostActiveUntil: { gt: now } },
          select: { userId: true },
        }),
      ]);
      if (premiumIds.length > 0) {
        // Highest weight in the candidate scoring graph — effectively "top" per the plan.
        functions.push({ filter: { terms: { userId: premiumIds } }, weight: 25 });
      }
      // Intersect the feature holders with the actively-boosted set so a
      // user who never clicked "Activate Boost" doesn't get the weight.
      const boostFeatureSet = new Set(boostFeatureIds);
      const boostedIds = activeBoostRows
        .map((r) => r.userId)
        .filter((uid) => boostFeatureSet.has(uid));
      if (boostedIds.length > 0) {
        functions.push({ filter: { terms: { userId: boostedIds } }, weight: 12 });
      }
    } catch (err) {
      // Non-fatal — search still runs without the boost ranking if the
      // entitlement lookup blows up. Logs for ops to investigate.
      logger.warn('candidate search — premium/boost scoring skipped', {
        err: err instanceof Error ? err.message : err,
      });
    }

    if (filters.skills?.length > 0) {
      functions.push({ filter: { terms: { skills: filters.skills } }, weight: 10 });
    }
    if (filters.experienceMin || filters.experienceMax) {
      functions.push({
        filter: {
          range: {
            experienceYears: {
              ...(filters.experienceMin ? { gte: filters.experienceMin } : {}),
              ...(filters.experienceMax ? { lte: filters.experienceMax } : {}),
            },
          },
        },
        weight: 5,
      });
    }
    if (filters.location) {
      // Each entry of the location box ("Pune|Remote"), by its spellings
      const entries = String(filters.location)
        .split('|')
        .map((e) => e.trim())
        .filter(Boolean);
      functions.push({
        filter: {
          bool: {
            should: entries.flatMap((entry) =>
              placeSpellings(entry).flatMap((name) => [
                { term: { 'currentLocation.keyword': { value: name, case_insensitive: true } } },
                { term: { preferredLocations: { value: name, case_insensitive: true } } },
              ])
            ),
          },
        },
        weight: 3,
      });
    }
    if (filters.latitude && filters.longitude) {
      functions.push({
        gauss: {
          location_geo: {
            origin: { lat: filters.latitude, lon: filters.longitude },
            scale: '50km',
            offset: '10km',
            decay: 0.5,
          },
        },
        weight: 10,
      });
    }

    const pickClauses = new Set<unknown>([...facetPicks.values()].flat());
    const queryFilter = filter.filter((c) => !pickClauses.has(c));
    const boolQuery = {
      bool: {
        must,
        filter: queryFilter,
        ...(mustNot.length > 0 ? { must_not: mustNot } : {}),
      },
    };
    const searchQuery: any =
      functions.length > 0
        ? {
            function_score: {
              query: boolQuery,
              functions,
              score_mode: 'sum',
              boost_mode: 'multiply',
            },
          }
        : boolQuery;

    const candidateSort: any[] = [];

    // Sorting support
    switch (filters.sortBy) {
      case 'experience':
        candidateSort.push({ experienceYears: { order: 'desc' } });
        break;
      case 'experience_asc':
        candidateSort.push({ experienceYears: { order: 'asc' } });
        break;
      case 'salary':
        candidateSort.push({ expectedSalaryMax: { order: 'desc', missing: '_last' } });
        break;
      case 'salary_asc':
        candidateSort.push({ expectedSalaryMin: { order: 'asc', missing: '_last' } });
        break;
      case 'profileUpdated':
        candidateSort.push({ updatedAt: { order: 'desc' } });
        break;
      case 'lastActive':
        candidateSort.push({ lastActiveAt: { order: 'desc', missing: '_last' } });
        break;
      case 'distance':
        if (filters.latitude && filters.longitude) {
          candidateSort.push({
            _geo_distance: {
              location_geo: { lat: filters.latitude, lon: filters.longitude },
              order: 'asc',
              unit: 'km',
            },
          });
        }
        break;
      case 'relevance':
      default:
        break;
    }
    // Most relevant first, then a fixed order: equal scores no longer swap
    // places between pages, so a candidate isn't shown twice or skipped.
    candidateSort.push({ _score: 'desc' }, { id: 'asc' });

    const aggs: any = {
      workStatus: { terms: { field: 'workStatus', size: 10 } },
      noticePeriod: { terms: { field: 'noticePeriod', size: 10 } },
      gender: { terms: { field: 'gender', size: 10 } },
      preferredWorkMode: { terms: { field: 'preferredWorkMode', size: 5 } },
      currentIndustry: { terms: { field: 'currentIndustry', size: 20 } },
      currentDepartment: { terms: { field: 'currentDepartment', size: 20 } },
      topSkills: { terms: { field: 'skills', size: 30 } },
      topLocations: { terms: { field: 'currentLocation.keyword', size: 20 } },
      // The Location filter by place: the cities people live in (services/places)
      ...(candidatePlacesIndexed
        ? {
            topPlaces: { terms: { field: 'placeCityIds', size: 60 } },
            topPlaceStates: { terms: { field: 'placeStateIds', size: 40 } },
          }
        : {}),
      topCompanies: { terms: { field: 'currentCompany.keyword', size: 20 } },
      experienceRange: {
        range: {
          field: 'experienceYears',
          ranges: [
            { key: 'Fresher', to: 1 },
            { key: '1-3 years', from: 1, to: 3 },
            { key: '3-5 years', from: 3, to: 5 },
            { key: '5-8 years', from: 5, to: 8 },
            { key: '8-12 years', from: 8, to: 12 },
            { key: '12+ years', from: 12 },
          ],
        },
      },
      salaryRange: {
        range: {
          field: 'expectedSalaryMax',
          ranges: [
            { key: '0-3L', to: 300000 },
            { key: '3-6L', from: 300000, to: 600000 },
            { key: '6-10L', from: 600000, to: 1000000 },
            { key: '10-15L', from: 1000000, to: 1500000 },
            { key: '15-25L', from: 1500000, to: 2500000 },
            { key: '25L+', from: 2500000 },
          ],
        },
      },
      lastActive: {
        date_range: {
          field: 'lastActiveAt',
          ranges: [
            { key: 'Last 7 days', from: 'now-7d/d' },
            { key: 'Last 14 days', from: 'now-14d/d' },
            { key: 'Last 30 days', from: 'now-30d/d' },
            { key: 'Last 90 days', from: 'now-90d/d' },
          ],
        },
      },
      openToWork: { terms: { field: 'openToWork', size: 5 } },
      category: { terms: { field: 'category', size: 10 } },
      experienceLevel: { terms: { field: 'experienceLevel', size: 10 } },
      highestEducationLevel: { terms: { field: 'highestEducationLevel', size: 10 } },
      functionalArea: { terms: { field: 'functionalArea', size: 25 } },
      drivingLicenseType: { terms: { field: 'drivingLicenseType', size: 10 } },
    };

    // An employer's search: the companies facet never counts an anonymous
    // candidate (a result set of one would name their employer)
    if (filters.discoverableOnly) {
      aggs.topCompanies = {
        filter: { bool: { must_not: [ANONYMOUS_DOC] } },
        aggs: { inner: aggs.topCompanies },
      };
    }

    // Each facet counted with every pick but its own: picking "Immediate"
    // leaves the other notice periods with their counts. Hits and total are
    // the same as filtering in the query.
    const picksExcept = (facet: string | null) => {
      const clauses = [...facetPicks.entries()].filter(([f]) => f !== facet).flatMap(([, c]) => c);
      return clauses.length ? { bool: { filter: clauses } } : null;
    };
    const postFilter = picksExcept(null);
    for (const key of Object.keys(aggs)) {
      // The states' counts belong to the Location pick, as the cities' do
      const group = key === 'topPlaceStates' ? 'topPlaces' : key;
      const scope = picksExcept(facetPicks.has(group) ? group : null);
      if (scope) aggs[key] = { filter: scope, aggs: { inner: aggs[key] } };
    }
    // Candidates open to anywhere in India the places asked leave out: the
    // chip's count, with every pick but the place
    const countAnywhere =
      placesAsked?.idsIndexed &&
      panIndiaApplies(placesAsked.resolution) &&
      !(filters.panIndia === true || filters.panIndia === 'true');
    if (countAnywhere && placesAsked) {
      const others = picksExcept('topPlaces');
      aggs.anywhereInIndia = {
        filter: {
          bool: {
            filter: [ANYWHERE_IN_INDIA_CANDIDATES, ...(others ? [others] : [])],
            must_not: [placesAsked.placeOnly],
          },
        },
      };
    }

    const params: any = {
      index: ELASTIC_INDICES.CANDIDATES,
      query: searchQuery,
      ...(postFilter ? { post_filter: postFilter } : {}),
      aggs,
      // The flattened history is for searching and marking, not for cards
      _source: { excludes: ['experienceText', 'educationText', 'certificationText'] },
      ...(highlightQuery
        ? { highlight: highlightFor(highlightQuery, CANDIDATE_HIGHLIGHT_FIELDS) }
        : {}),
      from: filters.from || 0,
      size: filters.size || 20,
      sort: candidateSort,
      track_total_hits: true,
      timeout: SEARCH_TIMEOUT,
    };

    const result = await tracer.startActiveSpan('elasticsearch.searchCandidates', async (span) => {
      span.setAttribute('db.system', 'elasticsearch');
      span.setAttribute('db.operation', 'search');
      span.setAttribute('db.elasticsearch.index', ELASTIC_INDICES.CANDIDATES);
      try {
        const res = await searchAs(
          options.relaxed ? 'Candidate results (any word)' : 'Candidate results'
        ).search(params);
        span.setAttribute('db.elasticsearch.hits', res.hits.total.value);
        span.setStatus({ code: SpanStatusCode.OK });
        return res;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
        throw error;
      } finally {
        span.end();
      }
    });

    const anywhereCount: number | undefined = result.aggregations?.anywhereInIndia?.doc_count;
    if (result.aggregations?.anywhereInIndia) delete result.aggregations.anywhereInIndia;
    const facets = facetsOf(result.aggregations);
    if (facets.topPlaces) {
      facets.topPlaces = labelledPlaceBuckets(facets.topPlaces as any) as any;
    }
    if (facets.topPlaceStates) {
      facets.topPlaceStates = labelledPlaceBuckets(facets.topPlaceStates as any) as any;
    }

    const candidateResult: CandidateSearchResult = {
      hits: result.hits.hits.map((hit: any) => {
        const s = hit._source;
        const nameParts = (s.fullName || '').split(' ');
        return {
          ...s,
          // Map ES flat fields back to frontend CandidateProfile shape
          skills: s.skills || [],
          preferredLocations: s.preferredLocations || [],
          preferredJobType: s.preferredJobType || [],
          preferredWorkMode: s.preferredWorkMode || [],
          preferredIndustries: s.preferredIndustries || [],
          preferredRoleCategories: s.preferredRoleCategories || [],
          blockedCompanies: s.blockedCompanies || [],
          interests: s.interests || [],
          hobbies: s.hobbies || [],
          phone: s.phone || null,
          alternatePhone: s.alternatePhone || null,
          user: {
            id: s.userId || '',
            firstName: nameParts[0] || null,
            lastName: nameParts.slice(1).join(' ') || null,
            email: s.email || '',
            avatar: null,
            isEmailVerified: s.isEmailVerified || false,
            isMobileVerified: s.isMobileVerified || false,
            isWhatsappVerified: s.isWhatsappVerified || false,
            mobileNumber: s.mobileNumber || null,
            whatsappNumber: s.whatsappNumber || null,
            lastActiveAt: s.lastActiveAt || null,
          },
          _score: hit._score,
          _highlight: hit.highlight || {},
        };
      }),
      total: result.hits.total.value,
      facets,
      ...(placesAsked
        ? {
            places: {
              ...placeSummaryOf(placesAsked.resolution),
              // The places inside its one place, from this search's Location counts
              ...(placesAsked.idsIndexed
                ? { narrow: narrowerPlaces(placesAsked.resolution, facets) }
                : {}),
              ...(anywhereCount !== undefined
                ? { panIndia: { count: anywhereCount, included: false } }
                : placesAsked.idsIndexed &&
                    panIndiaApplies(placesAsked.resolution) &&
                    (filters.panIndia === true || filters.panIndia === 'true')
                  ? { panIndia: { count: 0, included: true } }
                  : {}),
            },
          }
        : {}),
    };

    // Nothing found: the words corrected, else any of them (as for jobs)
    const foundTotal = candidateResult.total;
    let answer: CandidateSearchResult = candidateResult;
    if (foundTotal === 0 && text && options.correct) {
      const retried = await this.retryEmptySearch(text, ELASTIC_INDICES.CANDIDATES, (q, retry) =>
        this.searchCandidates(q, filters, { ...options, ...retry, correct: false, track: false })
      );
      if (retried) answer = retried;
    }

    // Cache result in Redis (fire-and-forget)
    if (candidateCacheKey) {
      redis.set(candidateCacheKey, JSON.stringify(answer), 'EX', ES_CACHE_TTL).catch(() => {});
    }

    // Track search event (fire-and-forget)
    if (options.track !== false) {
      publishEvent(KafkaTopics.SEARCH_PERFORMED, query || 'browse', {
        searchType: 'candidates' as const,
        query: query || null,
        resultCount: foundTotal,
      }).catch(() => {});
    }

    return answer;
  }

  // ─── Search Employers ───────────────────────────────────────────────

  /**
   * Public companies-search: searchEmployers over listed companies only,
   * with the public API's filters (cities, hasOpenJobs → ids, sortBy,
   * page/limit). Used by the `/api/v1/public/companies` endpoint.
   */
  async searchCompanies(
    query: any,
    filters: any = {},
    /** `track: false`: not counted as a search (a count made for another search) */
    options: { correct?: boolean; track?: boolean } = {}
  ): Promise<CompanySearchResult> {
    // Translate public-API filter shape to searchEmployers internals.
    const internalFilters: Record<string, unknown> = {
      from: ((filters.page ?? 1) - 1) * (filters.limit ?? 20),
      size: Math.min(filters.limit ?? 20, 30),
      // In the query, so totals and pages count listed companies only
      publicOnly: true,
      sortBy: filters.sortBy,
    };
    if (filters.industry) internalFilters.industry = filters.industry;
    // A place however it came (location, city, several cities): any of them
    const places = [
      filters.city,
      ...(typeof filters.cities === 'string' ? filters.cities.split(',') : []),
    ]
      .map((place) => (typeof place === 'string' ? place.trim() : ''))
      .filter(Boolean);
    if (places.length > 0) internalFilters.places = [...new Set(places)];
    // The location box: its entries and the picked ones' place ids, aligned
    if (typeof filters.location === 'string' && filters.location.trim()) {
      internalFilters.location = filters.location;
    }
    if (typeof filters.place === 'string' && filters.place.trim()) {
      internalFilters.place = filters.place;
    }
    if (filters.companySize) internalFilters.companySize = filters.companySize;
    if (filters.companyType) internalFilters.companyType = filters.companyType;
    if (filters.isVerified) internalFilters.isVerified = true;
    if (Array.isArray(filters.ids)) internalFilters.ids = filters.ids;
    if (Array.isArray(filters.benefits)) internalFilters.benefits = filters.benefits;

    const result = await this.searchEmployers(query, internalFilters, options);
    // Belt-and-braces: a document written before the field existed
    return { ...result, hits: result.hits.filter((c) => c.publicSearchable !== false) };
  }

  /**
   * The company search: the words ranked as the job search ranks them
   * (lib/search-query.ts), marked in the results, a typo-only search
   * corrected and an empty one retried. Without words, verified companies
   * first, then the most recently updated. `sortBy`: relevance (default),
   * alphabetical or recency; openJobsCount isn't in the index and ranks by
   * relevance.
   */
  async searchEmployers(
    query: any,
    filters: any = {},
    options: {
      track?: boolean;
      /** Any of the words, typos forgiven (a search that found nothing, retried) */
      relaxed?: boolean;
      /** Retry a search that finds nothing (the companies page; see searchJobs) */
      correct?: boolean;
    } = {}
  ): Promise<CompanySearchResult> {
    const must: any[] = [];
    const filter: any[] = [];
    const mustNot: any[] = [];

    const fields = await this.indexFields(ELASTIC_INDICES.EMPLOYERS);
    const text = cleanSearchText(query);
    let highlightQuery: Record<string, unknown> | null = null;
    if (text) {
      const words = textQuery(text, companySearchFields(fields), { relaxed: options.relaxed });
      if (words.query) must.push(words.query);
      mustNot.push(...words.mustNot);
      highlightQuery = words.highlight;
    }
    // No words: every company scores 1, which the verified weight then orders
    if (must.length === 0) must.push({ match_all: {} });

    if (filters.publicOnly) filter.push(PUBLIC_COMPANY_FILTER);
    // A company holds one of each: several picks mean any of them (lib/filter-picks.ts).
    const industry = textAnyOfClause('industry', filters.industry);
    if (industry) filter.push(industry);
    for (const field of ['companySize', 'companyType'] as const) {
      const picks = anyOfClauses(field, filters[field]);
      filter.push(...picks.filter);
      mustNot.push(...picks.mustNot);
    }
    if (Array.isArray(filters.ids)) filter.push({ terms: { id: filters.ids } });
    if (filters.isVerified !== undefined) filter.push({ term: { isVerified: filters.isVerified } });
    // Benefits (28 Nov 2026, D6): companies offering any of the picks
    if (Array.isArray(filters.benefits) && filters.benefits.length > 0) {
      filter.push({ terms: { benefitKeys: filters.benefits } });
    }
    // The location box ("Pune|Remote", with the picked ones' place ids) and
    // a page's own places (a city, several cities)
    const otherPlaces: string[] = (Array.isArray(filters.places) ? filters.places : [])
      .flatMap((p: unknown) => String(p).split('|'))
      .map((p: string) => p.trim())
      .filter(Boolean);
    const box = typeof filters.location === 'string' ? filters.location : '';
    // The place search (services/places, 3 Dec 2026): any of the places
    // asked, each as every company filed under it ("Maharashtra": an office
    // in any town in it); each typed entry also matched by name as before
    let companyPlaces: PlaceResolution | null = null;
    const placeShouldClauses: any[] = [];
    let places: string[] = [];
    if (box.trim() || filters.place || otherPlaces.length > 0) {
      const [indexed] = await Promise.all([
        this.placeIdsIndexed('companies'),
        // Staff's merges in the Places list: other names for places
        placeListDecisions(),
      ]);
      const fromBox = resolvePlaceRequest(
        { location: box, place: filters.place ? String(filters.place) : undefined },
        { correct: options.correct }
      );
      const fromPage = resolvePlaceRequest({ location: otherPlaces.join('|') });
      companyPlaces = {
        places: [
          ...fromBox.places,
          ...fromPage.places.filter((p) => !fromBox.places.some((q) => q.place.id === p.place.id)),
        ],
        unresolved: [...fromBox.unresolved, ...fromPage.unresolved],
        hybrid: fromBox.hybrid,
        typed: [...fromBox.typed, ...fromPage.typed],
      };
      if (indexed) placeShouldClauses.push(...placeShould('companies', companyPlaces));
      places = [
        ...companyPlaces.typed,
        // A pick before the index has place ids: its name, as before
        ...(indexed
          ? []
          : companyPlaces.places
              .filter((p) => p.picked)
              .map(({ place }) => (placeById(filterIdOf(place)) ?? place).name)),
      ];
    }
    if (places.length > 0 || placeShouldClauses.length > 0) {
      // A state or a district: any company in one of its towns.
      const should: any[] = [...placeShouldClauses];
      for (const place of places) {
        const { names, state } = companyLocationNames(place);
        should.push(
          { terms: { 'headquarters.keyword': names } },
          { terms: { locations: names } },
          { terms: { city: names } },
          ...(state ? [{ term: { state } }] : []),
          // A city's few spellings, any case ("bangalore" finds "Bengaluru, Karnataka")
          ...(names.length <= 20
            ? names.flatMap((name) => [
                { match_phrase_prefix: { headquarters: name } },
                { term: { city: { value: name, case_insensitive: true } } },
              ])
            : [])
        );
      }
      filter.push({ bool: { should, minimum_should_match: 1 } });
    }
    if (filters.fundingStage) filter.push({ term: { fundingStage: filters.fundingStage } });
    if (filters.subIndustry) filter.push({ term: { subIndustry: filters.subIndustry } });
    if (filters.latitude && filters.longitude && filters.radiusKm) {
      filter.push({
        geo_distance: {
          distance: `${filters.radiusKm}km`,
          location_geo: { lat: filters.latitude, lon: filters.longitude },
        },
      });
    }

    const aggs: any = {
      industry: { terms: { field: 'industry', size: 20 } },
      companyType: { terms: { field: 'companyType', size: 10 } },
      companySize: { terms: { field: 'companySize', size: 10 } },
      fundingStage: { terms: { field: 'fundingStage', size: 10 } },
      subIndustry: { terms: { field: 'subIndustry', size: 20 } },
      topLocations: { terms: { field: 'city', size: 20 } },
    };

    // Verified companies a little ahead when searching, first when browsing
    const ranked = {
      function_score: {
        query: { bool: { must, filter, ...(mustNot.length > 0 ? { must_not: mustNot } : {}) } },
        functions: [{ filter: { term: { isVerified: true } }, weight: text ? 1.25 : 2 }],
        boost_mode: 'multiply',
      },
    };
    const updated = { updatedAt: { order: 'desc', unmapped_type: 'date' } };
    const byName = fields.has('companyName.sort') ? 'companyName.sort' : 'companyName.keyword';
    const sort: any[] =
      filters.sortBy === 'alphabetical'
        ? [{ [byName]: 'asc' }]
        : filters.sortBy === 'recency'
          ? [updated]
          : [{ _score: 'desc' }, updated];
    // A fixed order for equal places, so pages don't repeat or skip a company
    sort.push({ id: 'asc' });

    const result = await tracer.startActiveSpan('elasticsearch.searchEmployers', async (span) => {
      span.setAttribute('db.system', 'elasticsearch');
      span.setAttribute('db.operation', 'search');
      span.setAttribute('db.elasticsearch.index', ELASTIC_INDICES.EMPLOYERS);
      try {
        const res = await searchAs('Company results').search({
          index: ELASTIC_INDICES.EMPLOYERS,
          query: ranked,
          aggs,
          // The flattened description is for searching and marking, not for cards
          _source: { excludes: ['descriptionText'] },
          ...(highlightQuery
            ? { highlight: highlightFor(highlightQuery, COMPANY_HIGHLIGHT_FIELDS) }
            : {}),
          sort,
          from: filters.from || 0,
          size: filters.size || 20,
          track_total_hits: true,
          timeout: SEARCH_TIMEOUT,
        });
        span.setAttribute('db.elasticsearch.hits', res.hits.total.value);
        span.setStatus({ code: SpanStatusCode.OK });
        return res;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
        throw error;
      } finally {
        span.end();
      }
    });

    const found: CompanySearchResult = {
      hits: result.hits.hits.map((hit: any) => ({
        ...hit._source,
        _score: hit._score,
        _highlight: hit.highlight || {},
      })),
      total: result.hits.total.value,
      facets: facetsOf(result.aggregations),
      // What the location box was read as
      ...(companyPlaces ? { places: placeSummaryOf(companyPlaces) } : {}),
    };

    // Nothing found: the words corrected, else any of them (as for jobs)
    let answer = found;
    if (found.total === 0 && text && options.correct) {
      const retried = await this.retryEmptySearch(text, ELASTIC_INDICES.EMPLOYERS, (q, retry) =>
        this.searchEmployers(q, filters, { ...options, ...retry, correct: false, track: false })
      );
      if (retried) answer = retried;
    }

    if (options.track !== false && text) {
      publishEvent(KafkaTopics.SEARCH_PERFORMED, text, {
        searchType: 'companies' as const,
        query: text,
        resultCount: found.total,
      }).catch(() => {});
    }
    return answer;
  }

  // ─── Unified Suggestions (suggestions index) ───────────────────────

  /**
   * A list's suggestions for what's typed (GET /search/suggest): its live
   * entries (services/suggestions/catalog.ts), the best fits first, an
   * admin's pinned ones ahead of equal fits and the most used next. A value
   * typed in another spelling of an entry ("reactjs") finds the entry. With
   * nothing typed, the pinned and most used first. `minUses` keeps to the
   * entries records use (the search boxes' top-ups), pinned ones aside.
   *
   * Until the rebuilt index takes over after a deploy, the previous layout
   * answers with its own fields (no `live`).
   */
  async suggest(
    query: string,
    category: string,
    limit: number = 15,
    region?: string,
    opts: { minUses?: number } = {}
  ): Promise<{ text: string; count: number }[]> {
    return tracer.startActiveSpan('search.suggest', async (span) => {
      try {
        span.setAttribute('suggestion.category', category);
        span.setAttribute('suggestion.query', query);
        const typed = query.trim();
        const fields = await this.indexFields(ELASTIC_INDICES.SUGGESTIONS);
        const current = fields.has('live');

        const filters: any[] = [
          { term: { category } },
          current ? { term: { live: true } } : { term: { isActive: true } },
        ];
        if (region) filters.push({ term: { region } });
        if (opts.minUses && current) {
          filters.push({
            bool: {
              should: [{ range: { count: { gte: opts.minUses } } }, { term: { pinned: true } }],
              minimum_should_match: 1,
            },
          });
        }

        let esQuery: Record<string, unknown>;
        if (!typed) {
          esQuery = { bool: { filter: filters } };
        } else if (!current) {
          esQuery = {
            bool: {
              must: { match: { text: { query: typed, analyzer: 'suggestion_search_analyzer' } } },
              filter: filters,
            },
          };
        } else {
          const should: any[] = [
            { match: { text: { query: typed, operator: 'and', boost: 3 } } },
            { match: { spellings: { query: typed, operator: 'and', boost: 2 } } },
          ];
          // Inside a word ("script" → JavaScript)
          if (typed.length >= 3) {
            should.push({ match: { 'text.infix': { query: typed, operator: 'and' } } });
          }
          // A typo away, only when there's enough to go on
          if (typed.length >= 4) {
            should.push({
              match: {
                'text.raw': {
                  query: typed,
                  fuzziness: 'AUTO',
                  prefix_length: 1,
                  operator: 'and',
                  boost: 0.5,
                },
              },
            });
          }
          esQuery = {
            function_score: {
              query: { bool: { filter: filters, should, minimum_should_match: 1 } },
              functions: [
                { filter: { term: { pinned: true } }, weight: 3 },
                {
                  field_value_factor: {
                    field: 'count',
                    modifier: 'log1p',
                    factor: 0.5,
                    missing: 0,
                  },
                },
              ],
              score_mode: 'sum',
              boost_mode: 'sum',
            },
          };
        }

        const sort = typed
          ? ['_score', { count: 'desc' }, { 'text.keyword': 'asc' }]
          : current
            ? [{ pinned: 'desc' }, { count: 'desc' }, { 'text.keyword': 'asc' }]
            : [{ count: 'desc' }, { 'text.keyword': 'asc' }];

        const result = await searchAs('Suggestion list').search({
          index: ELASTIC_INDICES.SUGGESTIONS,
          query: esQuery,
          size: limit,
          sort,
          _source: ['text', 'count'],
        });

        const seen = new Set<string>();
        const hits: { text: string; count: number }[] = [];
        for (const h of result.hits?.hits ?? []) {
          const text = h._source?.text;
          if (typeof text !== 'string') continue;
          const k = text.toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          hits.push({ text, count: h._source.count || 0 });
        }

        span.setStatus({ code: SpanStatusCode.OK });
        span.end();
        return hits;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.end();
        logger.error(`Suggestion error for category=${category}`, error);
        return this._suggestFallback(query, category, limit, opts.minUses);
      }
    });
  }

  /**
   * When the index can't answer: the catalogue itself (a slower match on
   * the text), else the starter lists.
   */
  private async _suggestFallback(
    query: string,
    category: string,
    limit: number,
    minUses?: number
  ): Promise<{ text: string; count: number }[]> {
    const typed = query.trim();
    try {
      const rows = await prisma.suggestionEntry.findMany({
        where: {
          ...LIVE_ENTRY,
          category,
          ...(minUses ? { OR: [{ useCount: { gte: minUses } }, { pinned: true }] } : {}),
          ...(typed
            ? {
                AND: [
                  {
                    OR: [
                      { text: { contains: typed, mode: 'insensitive' } },
                      {
                        spellings: {
                          some: { text: { contains: typed, mode: 'insensitive' } },
                        },
                      },
                    ],
                  },
                ],
              }
            : {}),
        },
        orderBy: [{ pinned: 'desc' }, { useCount: 'desc' }, { text: 'asc' }],
        take: limit,
        select: { text: true, useCount: true },
      });
      if (rows.length > 0) return rows.map((r) => ({ text: r.text, count: r.useCount }));
      // A list never brought in (no search engine to build it yet): the starter
      // list. One that exists answers for itself, rejections and all.
      const exists = await prisma.suggestionEntry.findFirst({
        where: { category },
        select: { id: true },
      });
      return exists ? [] : this._suggestFallbackStatic(typed, category, limit);
    } catch (err) {
      logger.warn('Suggestion catalogue fallback failed; using the starter lists', err);
      return this._suggestFallbackStatic(typed, category, limit);
    }
  }

  /**
   * Last resort: the starter lists, as written in code.
   */
  private _suggestFallbackStatic(
    query: string,
    category: string,
    limit: number
  ): { text: string; count: number }[] {
    const items: readonly string[] = SEED_SUGGESTIONS[category] || [];
    if (items.length === 0) return [];
    const filtered =
      query.length > 0 ? filterStaticFuzzy([...items], query, limit) : items.slice(0, limit);
    return filtered.map((text) => ({ text, count: 0 }));
  }

  /**
   * Values read from what records hold (the search boxes' aggregations), as
   * the suggestion lists allow: a rejected value is left out; another
   * spelling an admin merged is left out when the value it belongs to is
   * listed too (or that one's rejected). Values from people's profiles
   * (`people`) show only when their entry is live or, for one the lists
   * haven't counted yet, at least 2 people's documents have it. Never fails
   * a suggestion: if the lists can't be read, the values as they were.
   */
  private async allowedByLists<T extends { text: string; count?: number }>(
    list: SuggestionList,
    items: T[],
    opts: { people?: boolean } = {}
  ): Promise<T[]> {
    if (items.length === 0) return items;
    let standings: Map<string, ValueStanding>;
    try {
      standings = await standingsOf(
        list,
        items.map((i) => i.text)
      );
    } catch (err) {
      logger.debug(`Suggestion lists unread for ${list}`, err);
      return items;
    }
    const listed = new Set(items.map((i) => suggestionKeyOf(i.text)));
    return items.filter((item) => {
      const standing = standings.get(suggestionKeyOf(item.text));
      if (!standing) return !opts.people || (item.count ?? 0) >= LIVE_PEOPLE;
      if (standing.status === 'REJECTED') return false;
      if (standing.status === 'MERGED') {
        return standing.live && !listed.has(suggestionKeyOf(standing.text));
      }
      return opts.people ? standing.live || (item.count ?? 0) >= LIVE_PEOPLE : true;
    });
  }

  /** A search box's top-up from its list: live entries records use, for what's typed. */
  private async listTopUp(
    list: SuggestionList,
    query: string,
    limit: number
  ): Promise<{ text: string; count: number }[]> {
    if (limit <= 0) return [];
    return this.suggest(query, list, limit, undefined, { minUses: 1 });
  }

  /** The contextual lists the forms show first (GET /search/suggest/groups). */
  suggestionGroups(): Promise<Record<string, string[]>> {
    return contextualLists();
  }

  /** The approved roles a job title names (GET /search/suggest/roles-for-title). */
  rolesForTitle(title: string, limit?: number): Promise<string[]> {
    return approvedRolesForTitle(title, limit);
  }

  // ─── Index lifecycle ────────────────────────────────────────────────

  /**
   * Bring every search index up to date (see search-index-lifecycle.ts). Runs
   * in the background at startup and does nothing unless an index's layout
   * changed, so a restart no longer empties search.
   */
  syncIndices(opts: SyncOptions = {}): Promise<void> {
    return syncSearchIndices(this.indexKinds(), opts);
  }

  /** Rebuild every index from the database with no search downtime (scripts/reindex-all.ts). */
  reindexAll(): Promise<void> {
    return this.syncIndices({ force: true });
  }

  /**
   * The suggestion lists made whole again (nightly, and when an admin asks):
   * any new starter data brought in, every record's values counted afresh
   * (services/suggestions/catalog.ts reconcileAll), then the suggestions
   * index rebuilt from the catalogue with no downtime.
   */
  async backfillSuggestions(): Promise<ReconcileResult> {
    await importStarterData();
    const result = await reconcileAll();
    await this.syncIndices({ force: [ELASTIC_INDICES.SUGGESTIONS] });
    return result;
  }

  /**
   * Apply the changes the database has noted to the live indices
   * (search-sync.ts); returns how many. The worker leader runs it every couple
   * of seconds (jobs/search-sync.poller.ts).
   */
  drainSync(): Promise<number> {
    return drainSearchSync(this.indexKinds());
  }

  /** Compare every index with the database and queue repairs (hourly). */
  checkIntegrity(): Promise<void> {
    return checkSearchIntegrity(this.indexKinds());
  }

  private indexKinds(): IndexKind[] {
    return [
      {
        alias: ELASTIC_INDICES.JOBS,
        body: this.jobIndexBody(),
        // Only open jobs are searchable; a job's document also carries its
        // company's details, so a company edit counts as a change to its jobs.
        backfill: (index) => this.writeJobs(index, { status: JobStatus.OPEN }),
        catchUp: async (index, since) => {
          const changed: Prisma.JobPostWhereInput = {
            OR: [{ updatedAt: { gte: since } }, { company: { updatedAt: { gte: since } } }],
          };
          await this.writeJobs(index, { AND: [changed, { status: JobStatus.OPEN }] });
          // Closed, expired or pulled back to draft since: out of the index.
          await writeInBatches(
            (afterId) =>
              prisma.jobPost.findMany({
                where: {
                  AND: [changed, { status: { not: JobStatus.OPEN } }, afterIdWhere(afterId)],
                },
                select: { id: true },
                orderBy: { id: 'asc' },
                take: INDEX_BATCH_SIZE,
              }),
            (rows) => rows.map((r) => ({ delete: { _index: index, _id: r.id } })),
            `${index} closed jobs`
          );
        },
        keepIds: async (ids) =>
          idSet(
            await prisma.jobPost.findMany({
              where: { id: { in: ids }, status: JobStatus.OPEN },
              select: { id: true },
            })
          ),
        sync: {
          kind: 'job',
          write: (index, ids) => this.syncJobs(index, ids),
          forget: (ids) => this.forgetListUses('JOB', ids),
          ids: async (afterId, take) =>
            (
              await prisma.jobPost.findMany({
                where: { AND: [{ status: JobStatus.OPEN }, afterIdWhere(afterId)] },
                select: { id: true },
                orderBy: { id: 'asc' },
                take,
              })
            ).map((row) => row.id),
          tags: (ids) => this.jobCacheTags(ids),
        },
      },
      {
        alias: ELASTIC_INDICES.CANDIDATES,
        body: this.candidateIndexBody(),
        // Live accounts only: a deactivated or suspended one is out
        backfill: (index) => this.writeCandidates(index, INDEXED_CANDIDATE),
        catchUp: async (index, since) => {
          // Name, verification flags and whether the account is live are on
          // the user row.
          const changed: Prisma.CandidateProfileWhereInput = {
            OR: [{ updatedAt: { gte: since } }, { user: { updatedAt: { gte: since } } }],
          };
          await this.writeCandidates(index, { AND: [changed, INDEXED_CANDIDATE] });
          // Deactivated or suspended since: out of the index.
          await writeInBatches(
            (afterId) =>
              prisma.candidateProfile.findMany({
                where: { AND: [changed, { NOT: INDEXED_CANDIDATE }, afterIdWhere(afterId)] },
                select: { id: true },
                orderBy: { id: 'asc' },
                take: INDEX_BATCH_SIZE,
              }),
            (rows) => rows.map((r) => ({ delete: { _index: index, _id: r.id } })),
            `${index} closed accounts`
          );
        },
        keepIds: async (ids) =>
          idSet(
            await prisma.candidateProfile.findMany({
              where: { id: { in: ids }, ...INDEXED_CANDIDATE },
              select: { id: true },
            })
          ),
        sync: {
          kind: 'candidate',
          write: (index, ids) => this.syncCandidates(index, ids),
          forget: (ids) => this.forgetListUses('CANDIDATE', ids),
          ids: async (afterId, take) =>
            (
              await prisma.candidateProfile.findMany({
                where: { AND: [INDEXED_CANDIDATE, afterIdWhere(afterId)] },
                select: { id: true },
                orderBy: { id: 'asc' },
                take,
              })
            ).map((row) => row.id),
          tags: async () => [SEARCH_TAGS.candidates],
        },
      },
      {
        alias: ELASTIC_INDICES.EMPLOYERS,
        body: this.employerIndexBody(),
        // Company profiles the external jobs engine created (unclaimed) are in
        // the directory until the employer opts out, which hides them
        // (external-jobs-free-routes-scope.md §3.18).
        backfill: (index) => this.writeEmployers(index, IN_DIRECTORY),
        catchUp: async (index, since) => {
          await this.writeEmployers(index, { ...IN_DIRECTORY, updatedAt: { gte: since } });
        },
        keepIds: async (ids) =>
          idSet(
            await prisma.companyProfile.findMany({
              where: { id: { in: ids }, ...IN_DIRECTORY },
              select: { id: true },
            })
          ),
        sync: {
          kind: 'employer',
          write: (index, ids) => this.syncEmployers(index, ids),
          forget: (ids) => this.forgetListUses('COMPANY', ids),
          ids: async (afterId, take) =>
            (
              await prisma.companyProfile.findMany({
                where: { AND: [afterIdWhere(afterId), IN_DIRECTORY] },
                select: { id: true },
                orderBy: { id: 'asc' },
                take,
              })
            ).map((row) => row.id),
          tags: async (ids) => {
            const rows = await prisma.companyProfile.findMany({
              where: { id: { in: ids } },
              select: { slug: true },
            });
            return [
              SEARCH_TAGS.employers,
              ...rows.flatMap((r) => (r.slug ? [companySlugTag(r.slug)] : [])),
            ];
          },
        },
      },
      {
        // The place search's places (services/places): built from the code's
        // data, never from rows, so there's nothing to catch up or sync
        alias: ELASTIC_INDICES.PLACES,
        body: placesIndexBody(),
        backfill: (index) => writePlaceDocuments(index),
        catchUp: async () => {},
      },
      {
        alias: ELASTIC_INDICES.SUGGESTIONS,
        body: this.suggestionsIndexBody(),
        // The live entries of the suggestion lists' catalogue
        // (services/suggestions/catalog.ts), which an admin's change or a
        // recount keeps in step through the SuggestionEntry trigger. The
        // catalogue is made ready first: on the very first start that brings
        // in the starter data and counts every record's values, while the
        // previous index keeps answering.
        backfill: async (index) => {
          await ensureCatalogReady();
          const written = await this.writeSuggestions(index, {});
          // An empty catalogue would leave every list empty: keep the current index
          if (written.written === 0) {
            throw new Error('the suggestion catalogue has no live entries');
          }
          return written;
        },
        catchUp: async (index, since) => {
          await this.writeSuggestions(index, { updatedAt: { gte: since } });
          // Rejected, merged or no longer used enough since: out of the index
          await writeInBatches(
            (afterId) =>
              prisma.suggestionEntry.findMany({
                where: {
                  AND: [{ updatedAt: { gte: since } }, { NOT: LIVE_ENTRY }, afterIdWhere(afterId)],
                },
                select: { id: true },
                orderBy: { id: 'asc' },
                take: INDEX_BATCH_SIZE,
              }),
            (rows) => rows.map((r) => ({ delete: { _index: index, _id: r.id } })),
            `${index} withdrawn suggestions`
          );
        },
        keepIds: async (ids) =>
          idSet(
            await prisma.suggestionEntry.findMany({
              where: { id: { in: ids }, ...LIVE_ENTRY },
              select: { id: true },
            })
          ),
        sync: {
          kind: 'suggestion',
          write: (index, ids) => this.writeSuggestions(index, { id: { in: ids } }),
          ids: async (afterId, take) =>
            (
              await prisma.suggestionEntry.findMany({
                where: { AND: [LIVE_ENTRY, afterIdWhere(afterId)] },
                select: { id: true },
                orderBy: { id: 'asc' },
                take,
              })
            ).map((row) => row.id),
          tags: async () => [SUGGESTIONS_TAG],
        },
      },
    ];
  }

  /** Write the documents of the live entries matching `where` into `index`, in batches. */
  private writeSuggestions(
    index: string,
    where: Prisma.SuggestionEntryWhereInput
  ): Promise<WriteResult> {
    return writeInBatches(
      (afterId) => liveEntriesPage(where, afterId, INDEX_BATCH_SIZE),
      (rows) =>
        rows.flatMap((row) => [{ index: { _index: index, _id: row.id } }, suggestionDocument(row)]),
      `${index} suggestions`
    );
  }

  /**
   * What these records use, counted again for the suggestion lists (the live
   * sync, after writing their documents). A failure is logged, never thrown:
   * the nightly reconcile catches it up.
   */
  private async recordListUses(kind: OwnerKind, rows: OwnerRow[]): Promise<void> {
    try {
      await recordOwners(kind, rows);
    } catch (err) {
      logger.warn(`Suggestion lists: ${kind} values not counted`, {
        rows: rows.length,
        err: err instanceof Error ? err.message : err,
      });
    }
  }

  /** Records the sync dropped: their values no longer count (never throws). */
  private async forgetListUses(kind: OwnerKind, ids: string[]): Promise<void> {
    try {
      await forgetOwners(kind, ids);
    } catch (err) {
      logger.warn(`Suggestion lists: ${kind} uses not forgotten`, {
        ids: ids.length,
        err: err instanceof Error ? err.message : err,
      });
    }
  }

  /**
   * Cache tags a batch of changed jobs makes stale: the jobs search, each
   * job's detail (by id and by slug) and its company's page and job list. A
   * deleted row has no slug left to look up; its id tag still goes.
   */
  private async jobCacheTags(ids: string[]): Promise<string[]> {
    const rows = await prisma.jobPost.findMany({
      where: { id: { in: ids } },
      select: { slug: true, company: { select: { slug: true } } },
    });
    return [
      SEARCH_TAGS.jobs,
      ...ids.map(jobTag),
      ...rows.flatMap((r) => [
        ...(r.slug ? [jobSlugTag(r.slug)] : []),
        ...(r.company?.slug ? [companySlugTag(r.company.slug)] : []),
      ]),
    ];
  }

  /** Index the jobs matching `where` into `index`, in batches. */
  private async writeJobs(index: string, where: Prisma.JobPostWhereInput): Promise<WriteResult> {
    const defaultWeight = await this.defaultExternalWeight();
    return writeInBatches(
      (afterId) =>
        prisma.jobPost.findMany({
          where: { AND: [where, afterIdWhere(afterId)] },
          // Same shape as live sync (syncJobs).
          include: JOB_INDEX_INCLUDE,
          orderBy: { id: 'asc' },
          take: INDEX_BATCH_SIZE,
        }),
      (rows) =>
        rows.flatMap((job) => [
          { index: { _index: index, _id: job.id } },
          this.jobDocument(job, defaultWeight),
        ]),
      `${index} jobs`
    );
  }

  /** Index the candidates matching `where` into `index`, in batches. */
  private writeCandidates(
    index: string,
    where: Prisma.CandidateProfileWhereInput
  ): Promise<WriteResult> {
    return writeInBatches(
      (afterId) =>
        prisma.candidateProfile.findMany({
          where: { AND: [where, afterIdWhere(afterId)] },
          // Same shape as live sync (syncCandidates).
          include: { user: { select: CANDIDATE_USER_SELECT } },
          orderBy: { id: 'asc' },
          take: INDEX_BATCH_SIZE,
        }),
      (rows) =>
        rows.flatMap((profile) => [
          { index: { _index: index, _id: profile.id } },
          this.candidateDocument(profile),
        ]),
      `${index} candidates`
    );
  }

  /** Index the companies matching `where` into `index`, in batches. */
  private writeEmployers(
    index: string,
    where: Prisma.CompanyProfileWhereInput
  ): Promise<WriteResult> {
    return writeInBatches(
      (afterId) =>
        prisma.companyProfile.findMany({
          where: { AND: [where, afterIdWhere(afterId)] },
          orderBy: { id: 'asc' },
          take: INDEX_BATCH_SIZE,
        }),
      (rows) =>
        rows.flatMap((company) => [
          { index: { _index: index, _id: company.id } },
          this.employerDocument(company),
        ]),
      `${index} employers`
    );
  }

  // Live sync (search-sync.ts): the current documents of these rows, in one
  // bulk request. The suggestion lists then count what each record uses
  // (services/suggestions/catalog.ts), people and jobs rather than saves.

  private async syncJobs(index: string, ids: string[]): Promise<WriteResult> {
    const jobs = await prisma.jobPost.findMany({
      where: { id: { in: ids }, status: JobStatus.OPEN },
      include: JOB_INDEX_INCLUDE,
    });
    const defaultWeight = await this.defaultExternalWeight();
    const result = await bulkWrite(
      jobs.flatMap((job) => [
        { index: { _index: index, _id: job.id } },
        this.jobDocument(job, defaultWeight),
      ]),
      `${index} sync`
    );
    await this.recordListUses('JOB', jobs as unknown as OwnerRow[]);
    return result;
  }

  private async syncCandidates(index: string, ids: string[]): Promise<WriteResult> {
    const profiles = await prisma.candidateProfile.findMany({
      where: { id: { in: ids }, ...INDEXED_CANDIDATE },
      include: { user: { select: CANDIDATE_USER_SELECT } },
    });
    const result = await bulkWrite(
      profiles.flatMap((profile) => [
        { index: { _index: index, _id: profile.id } },
        this.candidateDocument(profile),
      ]),
      `${index} sync`
    );
    await this.recordListUses('CANDIDATE', profiles as unknown as OwnerRow[]);
    return result;
  }

  private async syncEmployers(index: string, ids: string[]): Promise<WriteResult> {
    const companies = await prisma.companyProfile.findMany({
      where: { id: { in: ids }, ...IN_DIRECTORY },
    });
    const result = await bulkWrite(
      companies.flatMap((company) => [
        { index: { _index: index, _id: company.id } },
        this.employerDocument(company),
      ]),
      `${index} sync`
    );
    await this.recordListUses('COMPANY', companies as unknown as OwnerRow[]);
    return result;
  }
}

export const searchService = new SearchService();
