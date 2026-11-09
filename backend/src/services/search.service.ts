import { createHash } from 'crypto';
import elasticClient from '../config/elasticsearch';
import logger from '../config/logger';
import { ELASTIC_INDICES, JOB_STATUS, SUGGESTION_CATEGORIES } from '../constants';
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
import { blockedCompanyKeys, blocksCompanyQuery } from '../utils/blocked-companies';
import { SEARCH_TAGS, companySlugTag, jobSlugTag, jobTag, tagVersions } from './cache-tags';
import { encodeSearchCursor } from '../utils/search-cursor';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import { isFeatureEnabled } from '../config/feature-flags';
import {} from '../kafka/producer';
import { publishEvent } from '../kafka/producer';
import { KafkaTopics } from '../kafka/topics';
import { searchProfileFor } from '../ingest/search-profile';
import { getGlobalSettings } from '../ingest/policy/global-settings';
import { sourceLogos, sourceShareCaps } from '../ingest/surface-scope';
import { anyOfClauses, textAnyOfClause } from '../lib/filter-picks';
import { jobPlacesOf } from '../ingest/geo/india-places';
import {
  districtKey,
  districtOf,
  placeLevelOf,
  placeNamesWithin,
} from '../ingest/geo/india-districts';

const tracer = trace.getTracer('search-service');
const ES_CACHE_TTL = 30; // 30 seconds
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
} satisfies Prisma.CompanyProfileSelect;

/**
 * Everything a job's document is built from: its company, and for an
 * external job the source policy and pin that decide where it appears and
 * how it ranks (ingest/search-profile.ts).
 */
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

/** Companies the directory lists: unclaimed profiles too, until the employer opts out. */
const IN_DIRECTORY = {
  OR: [{ claimStatus: { not: 'UNCLAIMED' } }, { seoIndexable: true }],
} satisfies Prisma.CompanyProfileWhereInput;

/**
 * The user fields a candidate's document carries. The User search-sync
 * trigger watches all of them but lastActiveAt, which changes every few
 * minutes while someone is online; it also watches isActive and isSuspended,
 * which decide whether the candidate is in the index at all
 * (INDEXED_CANDIDATE).
 */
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

/**
 * The candidates the index holds: live accounts only (9 Nov 2026). A
 * deactivated or suspended account is out of the CV database, as in
 * services/candidate-visibility.ts (LIVE_CANDIDATE, kept in step; not
 * imported, to keep this file's imports free of the services above it).
 */
const INDEXED_CANDIDATE = {
  user: { isActive: true, isSuspended: false },
} satisfies Prisma.CandidateProfileWhereInput;

// ─── Static Suggestion Data (used when ES has few or no matches) ────────────

const COMMON_JOB_TITLES = [
  'Software Engineer',
  'Senior Software Engineer',
  'Full Stack Developer',
  'Frontend Developer',
  'Backend Developer',
  'DevOps Engineer',
  'Data Scientist',
  'Data Analyst',
  'Data Engineer',
  'Machine Learning Engineer',
  'Product Manager',
  'Project Manager',
  'Business Analyst',
  'UI/UX Designer',
  'QA Engineer',
  'Test Engineer',
  'Mobile Developer',
  'Android Developer',
  'iOS Developer',
  'Cloud Engineer',
  'System Administrator',
  'Network Engineer',
  'Cybersecurity Analyst',
  'Technical Lead',
  'Engineering Manager',
  'Architect',
  'Solutions Architect',
  'Scrum Master',
  'Technical Writer',
  'HR Manager',
  'Marketing Manager',
  'Sales Executive',
  'Account Manager',
  'Operations Manager',
  'Finance Manager',
  'Content Writer',
  'Graphic Designer',
  'Digital Marketing Executive',
  'Customer Support Executive',
  'Recruiter',
  'Consultant',
  'Research Analyst',
];

const COMMON_SKILLS = [
  'JavaScript',
  'TypeScript',
  'Python',
  'Java',
  'React',
  'Node.js',
  'Angular',
  'Vue.js',
  'Next.js',
  'Express.js',
  'Django',
  'Flask',
  'Spring Boot',
  'AWS',
  'Azure',
  'GCP',
  'Docker',
  'Kubernetes',
  'MongoDB',
  'PostgreSQL',
  'MySQL',
  'Redis',
  'Elasticsearch',
  'Git',
  'CI/CD',
  'Agile',
  'Scrum',
  'REST API',
  'GraphQL',
  'Microservices',
  'HTML',
  'CSS',
  'Tailwind CSS',
  'SASS',
  'Redux',
  'SQL',
  'NoSQL',
  'Linux',
  'Terraform',
  'Jenkins',
  'Kafka',
  'RabbitMQ',
  'TensorFlow',
  'PyTorch',
  'Pandas',
  'Power BI',
  'Tableau',
  'Excel',
  'Figma',
  'Adobe Photoshop',
  'SEO',
  'SEM',
  'Communication',
  'Leadership',
  'Problem Solving',
  'Team Management',
  'Critical Thinking',
  'Machine Learning',
  'Deep Learning',
  'NLP',
  'Computer Vision',
  'Blockchain',
  'Swift',
  'Kotlin',
  'Flutter',
  'React Native',
  'Dart',
  'Go',
  'Rust',
  'C++',
  'C#',
  '.NET',
];

const COMMON_LOCATIONS = [
  'Mumbai, Maharashtra',
  'Delhi, NCR',
  'Bangalore, Karnataka',
  'Hyderabad, Telangana',
  'Chennai, Tamil Nadu',
  'Pune, Maharashtra',
  'Kolkata, West Bengal',
  'Ahmedabad, Gujarat',
  'Gurugram, Haryana',
  'Noida, Uttar Pradesh',
  'Jaipur, Rajasthan',
  'Lucknow, Uttar Pradesh',
  'Chandigarh',
  'Indore, Madhya Pradesh',
  'Kochi, Kerala',
  'Coimbatore, Tamil Nadu',
  'Thiruvananthapuram, Kerala',
  'Nagpur, Maharashtra',
  'Visakhapatnam, Andhra Pradesh',
  'Bhubaneswar, Odisha',
  'Mysore, Karnataka',
  'Vadodara, Gujarat',
  'Surat, Gujarat',
  'Goa',
  'Remote',
  'Work From Home',
  'Hybrid',
];

const COMMON_COMPANIES = [
  'TCS',
  'Infosys',
  'Wipro',
  'HCL Technologies',
  'Tech Mahindra',
  'Cognizant',
  'Accenture',
  'Capgemini',
  'IBM',
  'Google',
  'Microsoft',
  'Amazon',
  'Meta',
  'Apple',
  'Flipkart',
  'Paytm',
  'Zomato',
  'Swiggy',
  'Ola',
  "BYJU'S",
  'Freshworks',
  'Zoho',
  'Razorpay',
  'PhonePe',
  'CRED',
  'Dream11',
  'Reliance',
  'Tata Group',
  'L&T',
  'Mahindra',
  'Deloitte',
  'EY',
  'PwC',
  'KPMG',
  'McKinsey',
];

function filterStatic(items: string[], query: string, limit: number): string[] {
  const lq = query.toLowerCase();
  return items.filter((item) => item.toLowerCase().includes(lq)).slice(0, limit);
}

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

const INDEX_SETTINGS = {
  analysis: {
    analyzer: {
      job_analyzer: {
        type: 'custom' as const,
        tokenizer: 'standard',
        filter: ['lowercase', 'stop', 'snowball'],
      },
      autocomplete_analyzer: {
        type: 'custom' as const,
        tokenizer: 'autocomplete_tokenizer',
        filter: ['lowercase'],
      },
      autocomplete_search_analyzer: {
        type: 'custom' as const,
        tokenizer: 'standard',
        filter: ['lowercase'],
      },
      synonym_analyzer: {
        type: 'custom' as const,
        tokenizer: 'standard',
        filter: ['lowercase', 'tech_synonyms', 'snowball'],
      },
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
      tech_synonyms: {
        type: 'synonym',
        lenient: true,
        synonyms: [
          'js, javascript',
          'ts, typescript',
          'py, python',
          'react, reactjs, react.js',
          'node, nodejs, node.js',
          'vue, vuejs, vue.js',
          'angular, angularjs',
          'next, nextjs, next.js',
          'express, expressjs, express.js',
          'mongo, mongodb',
          'postgres, postgresql, pg',
          'aws, amazon web services',
          'gcp, google cloud platform, google cloud',
          'k8s, kubernetes',
          'docker, containerization',
          'ml, machine learning',
          'ai, artificial intelligence',
          'dl, deep learning',
          'nlp, natural language processing',
          'devops, dev ops',
          'sre, site reliability engineering',
          'qa, quality assurance',
          'c#, csharp, c sharp',
          'c++, cpp, cplusplus',
          '.net, dotnet',
          'spring, spring boot, springboot',
          'django, drf',
          'rn, react native',
          'tf, terraform',
          'kafka, event streaming',
          'redis, in memory cache',
          'elasticsearch, elastic, es',
          'tailwind, tailwindcss, tailwind css',
        ],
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
}

interface FacetBucket {
  key: string;
  count: number;
}

export interface SearchFacets {
  [field: string]: FacetBucket[];
}

/** Rows after `afterId`, for id-ordered batches. */
const afterIdWhere = (afterId: string | undefined) => (afterId ? { id: { gt: afterId } } : {});

const idSet = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));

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
    if (place.state) states.add(place.state);
    const district = districtOf(place.city, place.state);
    if (district) districts.add(districtKey(district));
  }
  return { placeCities: [...cities], placeDistricts: [...districts], placeStates: [...states] };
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
  return { names: [location] };
}

// ─── Search Service ─────────────────────────────────────────────────────────

class SearchService {
  private jobFields: { at: number; fields: Set<string> } | null = null;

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

  private async jobIndexFields(): Promise<Set<string>> {
    if (this.jobFields && Date.now() - this.jobFields.at < 60_000) return this.jobFields.fields;
    try {
      const res = (await elasticClient.indices.getMapping({
        index: ELASTIC_INDICES.JOBS,
      })) as Record<string, { mappings?: { properties?: Record<string, unknown> } }>;
      const fields = new Set<string>();
      for (const idx of Object.values(res)) {
        for (const key of Object.keys(idx.mappings?.properties ?? {})) fields.add(key);
      }
      this.jobFields = { at: Date.now(), fields };
      return fields;
    } catch {
      return this.jobFields?.fields ?? new Set();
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
        properties: {
          id: { type: 'keyword' },
          title: {
            type: 'text',
            analyzer: 'synonym_analyzer',
            fields: {
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
              keyword: { type: 'keyword' },
            },
          },
          description: { type: 'text', analyzer: 'job_analyzer' },
          requirements: { type: 'text', analyzer: 'job_analyzer' },
          keyResponsibilities: { type: 'text', analyzer: 'job_analyzer' },
          companyName: {
            type: 'text',
            fields: {
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
              keyword: { type: 'keyword' },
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
          skills: {
            type: 'keyword',
            fields: {
              text: { type: 'text', analyzer: 'synonym_analyzer' },
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
            },
          },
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
          location_geo: { type: 'geo_point' },
          // Enterprise fields
          functionalArea: { type: 'keyword' },
          ugRequired: { type: 'keyword' },
          pgRequired: { type: 'keyword' },
          specificDegrees: { type: 'keyword' },
          degreeSpecializations: { type: 'keyword' },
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
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          fullName: {
            type: 'text',
            analyzer: 'job_analyzer',
            fields: {
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
            },
          },
          headline: { type: 'text', analyzer: 'job_analyzer' },
          bio: { type: 'text' },
          skills: {
            type: 'keyword',
            fields: {
              text: { type: 'text', analyzer: 'synonym_analyzer' },
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
            },
          },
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
          currentCompany: {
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
        properties: {
          id: { type: 'keyword' },
          userId: { type: 'keyword' },
          accountType: { type: 'keyword' },
          hiringType: { type: 'keyword' },
          companyName: {
            type: 'text',
            fields: {
              autocomplete: {
                type: 'text',
                analyzer: 'autocomplete_analyzer',
                search_analyzer: 'autocomplete_search_analyzer',
              },
              keyword: { type: 'keyword' },
            },
          },
          companyType: { type: 'keyword' },
          tagline: { type: 'text' },
          industry: { type: 'keyword' },
          companySize: { type: 'keyword' },
          employeeCount: { type: 'integer' },
          annualRevenueRange: { type: 'keyword' },
          techStack: { type: 'keyword' },
          headquarters: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          city: { type: 'keyword' },
          state: { type: 'keyword' },
          locations: { type: 'keyword' },
          description: { type: 'text' },
          isVerified: { type: 'boolean' },
          website: { type: 'keyword' },
          foundedYear: { type: 'integer' },
          subIndustry: { type: 'keyword' },
          specialties: { type: 'keyword' },
          fundingStage: { type: 'keyword' },
          investors: { type: 'keyword' },
          productsServices: { type: 'keyword' },
          coreValues: { type: 'keyword' },
          parentCompany: { type: 'text', fields: { keyword: { type: 'keyword' } } },
          whyWorkForUs: { type: 'text' },
          careersPageUrl: { type: 'keyword' },
          blogUrl: { type: 'keyword' },
          location_geo: { type: 'geo_point' },
          // Additional employer fields
          benefits: { type: 'keyword' },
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
    return {
      settings: {
        analysis: {
          analyzer: {
            suggestion_analyzer: {
              type: 'custom',
              tokenizer: 'suggestion_tokenizer',
              filter: ['lowercase'],
            },
            suggestion_search_analyzer: {
              type: 'custom',
              tokenizer: 'standard',
              filter: ['lowercase'],
            },
          },
          tokenizer: {
            suggestion_tokenizer: {
              type: 'edge_ngram',
              min_gram: 1,
              max_gram: 25,
              token_chars: ['letter', 'digit', 'punctuation', 'symbol'],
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
          text: {
            type: 'text',
            analyzer: 'suggestion_analyzer',
            search_analyzer: 'suggestion_search_analyzer',
            fields: {
              keyword: { type: 'keyword' },
              raw: { type: 'text' },
            },
          },
          category: { type: 'keyword' },
          count: { type: 'integer' },
          source: { type: 'keyword' },
          region: { type: 'keyword' },
          parentCategory: { type: 'keyword' },
          metadata: { type: 'object', enabled: false },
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
      languagesRequired: job.languagesRequired,
      companyType: company?.companyType,
      companySize: company?.companySize,
      createdAt: job.createdAt,
      // Only OPEN jobs are indexed, and those always have publishedAt; the
      // fallback just keeps a stray row from losing its date entirely.
      publishedAt: job.publishedAt ?? job.createdAt,
      status: job.status,
      location_geo:
        job.latitude && job.longitude ? { lat: job.latitude, lon: job.longitude } : undefined,
      // Enterprise fields
      functionalArea: job.functionalArea,
      ugRequired: job.ugRequired,
      pgRequired: job.pgRequired,
      specificDegrees: job.specificDegrees || [],
      degreeSpecializations: job.degreeSpecializations || [],
      salaryNegotiable: job.salaryNegotiable,
      noticePeriodPreference: job.noticePeriodPreference || [],
      isConfidential: job.isConfidential,
      referenceCode: job.referenceCode,
      additionalLocations: job.additionalLocations || [],
      ...jobPlaceFields(job.location, job.additionalLocations || []),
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
      certifications: withSearchDates(profile.certifications, ['issueDate', 'expiryDate']),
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
      description: company.description,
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
      // Additional employer fields
      benefits: company.benefits || [],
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

  async autocomplete(
    query: string,
    type: 'jobs' | 'candidates' | 'all' = 'all',
    limit: number = 10
  ): Promise<AutocompleteResult[]> {
    if (!query || query.length < 2) return [];
    const results: AutocompleteResult[] = [];
    const openFilter = { term: { status: JOB_STATUS.OPEN } };

    try {
      if (type === 'jobs' || type === 'all') {
        const [titleRes, skillRes, companyRes, locationRes] = await Promise.all([
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.JOBS,
            query: this._autocompleteQuery('title.autocomplete', 'title', query, openFilter),
            _source: false,
            size: 0,
            aggs: {
              items: { terms: { field: 'title.keyword', size: limit, order: { _count: 'desc' } } },
            },
          }),
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.JOBS,
            query: this._autocompleteQuery('skills.autocomplete', 'skills.text', query, openFilter),
            _source: false,
            size: 0,
            aggs: { items: { terms: { field: 'skills', size: limit, order: { _count: 'desc' } } } },
          }),
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.JOBS,
            query: this._autocompleteQuery(
              'companyName.autocomplete',
              'companyName',
              query,
              openFilter
            ),
            _source: false,
            size: 0,
            aggs: {
              items: {
                terms: { field: 'companyName.keyword', size: limit, order: { _count: 'desc' } },
              },
            },
          }),
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.JOBS,
            query: this._autocompleteQuery('location.autocomplete', 'location', query, openFilter),
            _source: false,
            size: 0,
            aggs: {
              items: {
                terms: { field: 'location.keyword', size: limit, order: { _count: 'desc' } },
              },
            },
          }),
        ]);

        for (const b of titleRes.aggregations?.items?.buckets || []) {
          results.push({ text: b.key, type: 'job_title', count: b.doc_count });
        }
        for (const b of skillRes.aggregations?.items?.buckets || []) {
          if (b.key.toLowerCase().includes(query.toLowerCase())) {
            results.push({ text: b.key, type: 'skill', count: b.doc_count });
          }
        }
        for (const b of companyRes.aggregations?.items?.buckets || []) {
          results.push({ text: b.key, type: 'company', count: b.doc_count });
        }
        for (const b of locationRes.aggregations?.items?.buckets || []) {
          results.push({ text: b.key, type: 'location', count: b.doc_count });
        }
      }

      if (type === 'candidates') {
        const [skillRes, locRes, roleRes] = await Promise.all([
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.CANDIDATES,
            query: this._autocompleteQuery('skills.autocomplete', 'skills.text', query),
            _source: false,
            size: 0,
            aggs: { items: { terms: { field: 'skills', size: limit, order: { _count: 'desc' } } } },
          }),
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.CANDIDATES,
            query: this._autocompleteQuery(
              'currentLocation.autocomplete',
              'currentLocation',
              query
            ),
            _source: false,
            size: 0,
            aggs: {
              items: {
                terms: { field: 'currentLocation.keyword', size: limit, order: { _count: 'desc' } },
              },
            },
          }),
          (elasticClient.search as any)({
            index: ELASTIC_INDICES.CANDIDATES,
            query: this._autocompleteQuery('currentRole.autocomplete', 'currentRole', query),
            _source: false,
            size: 0,
            aggs: {
              items: {
                terms: { field: 'currentRole.keyword', size: limit, order: { _count: 'desc' } },
              },
            },
          }),
        ]);

        for (const b of skillRes.aggregations?.items?.buckets || []) {
          if (b.key.toLowerCase().includes(query.toLowerCase())) {
            results.push({ text: b.key, type: 'skill', count: b.doc_count });
          }
        }
        for (const b of locRes.aggregations?.items?.buckets || []) {
          results.push({ text: b.key, type: 'location', count: b.doc_count });
        }
        for (const b of roleRes.aggregations?.items?.buckets || []) {
          results.push({ text: b.key, type: 'job_title', count: b.doc_count });
        }
      }

      // Supplement with generic/static suggestions if ES returned few results
      if (results.length < limit) {
        const remaining = limit - results.length;
        const perType = Math.max(2, Math.ceil(remaining / 4));
        const existingTexts = new Set(results.map((r) => r.text.toLowerCase()));

        for (const t of filterStaticFuzzy(COMMON_JOB_TITLES, query, perType)) {
          if (!existingTexts.has(t.toLowerCase())) {
            results.push({ text: t, type: 'job_title', count: 0 });
          }
        }
        for (const s of filterStaticFuzzy(COMMON_SKILLS, query, perType)) {
          if (!existingTexts.has(s.toLowerCase())) {
            results.push({ text: s, type: 'skill', count: 0 });
          }
        }
        for (const c of filterStaticFuzzy(COMMON_COMPANIES, query, perType)) {
          if (!existingTexts.has(c.toLowerCase())) {
            results.push({ text: c, type: 'company', count: 0 });
          }
        }
        for (const l of filterStaticFuzzy(COMMON_LOCATIONS, query, perType)) {
          if (!existingTexts.has(l.toLowerCase())) {
            results.push({ text: l, type: 'location', count: 0 });
          }
        }
      }

      const seen = new Set<string>();
      return results
        .filter((r) => {
          const k = `${r.type}:${r.text.toLowerCase()}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .sort((a, b) => (b.count || 0) - (a.count || 0))
        .slice(0, limit);
    } catch (error) {
      logger.error('Autocomplete error, falling back to Prisma', error);
      return this._autocompleteFallback(query, type, limit);
    }
  }

  // ─── Suggest Skills ─────────────────────────────────────────────────

  async suggestSkills(
    query: string,
    limit: number = 15
  ): Promise<{ text: string; count: number }[]> {
    if (!query || query.length < 1) return [];
    try {
      const result = await (elasticClient.search as any)({
        index: [ELASTIC_INDICES.JOBS, ELASTIC_INDICES.CANDIDATES],
        query: { match: { 'skills.autocomplete': { query, operator: 'and' } } },
        _source: false,
        size: 0,
        aggs: { items: { terms: { field: 'skills', size: limit * 2, order: { _count: 'desc' } } } },
      });
      const esResults = (result.aggregations?.items?.buckets || [])
        .filter((b: any) => b.key.toLowerCase().includes(query.toLowerCase()))
        .slice(0, limit)
        .map((b: any) => ({ text: b.key, count: b.doc_count }));
      // Supplement with common skills
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r: any) => r.text.toLowerCase()));
        for (const s of filterStatic(COMMON_SKILLS, query, limit - esResults.length)) {
          if (!existing.has(s.toLowerCase())) esResults.push({ text: s, count: 0 });
        }
      }
      return esResults.slice(0, limit);
    } catch (error) {
      logger.error('Skill suggestion error, falling back to Prisma', error);
      return this._suggestSkillsFallback(query, limit);
    }
  }

  // ─── Suggest Locations ──────────────────────────────────────────────

  async suggestLocations(
    query: string,
    limit: number = 10
  ): Promise<{ text: string; count: number }[]> {
    if (!query || query.length < 2) return [];
    try {
      const result = await (elasticClient.search as any)({
        index: ELASTIC_INDICES.JOBS,
        query: {
          bool: {
            must: { match: { 'location.autocomplete': { query, operator: 'and' } } },
            filter: { term: { status: JOB_STATUS.OPEN } },
          },
        },
        _source: false,
        size: 0,
        aggs: {
          items: { terms: { field: 'location.keyword', size: limit, order: { _count: 'desc' } } },
        },
      });
      const esResults = (result.aggregations?.items?.buckets || []).map((b: any) => ({
        text: b.key,
        count: b.doc_count,
      }));
      // Supplement with common locations
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r: any) => r.text.toLowerCase()));
        for (const l of filterStatic(COMMON_LOCATIONS, query, limit - esResults.length)) {
          if (!existing.has(l.toLowerCase())) esResults.push({ text: l, count: 0 });
        }
      }
      return esResults.slice(0, limit);
    } catch (error) {
      logger.error('Location suggestion error, falling back to Prisma', error);
      return this._suggestLocationsFallback(query, limit);
    }
  }

  // ─── Suggest Companies ──────────────────────────────────────────────

  async suggestCompanies(
    query: string,
    limit: number = 10
  ): Promise<{ text: string; count: number }[]> {
    if (!query || query.length < 2) return [];
    try {
      const result = await (elasticClient.search as any)({
        index: ELASTIC_INDICES.EMPLOYERS,
        query: { match: { 'companyName.autocomplete': { query, operator: 'and' } } },
        _source: false,
        size: 0,
        aggs: {
          items: {
            terms: { field: 'companyName.keyword', size: limit, order: { _count: 'desc' } },
          },
        },
      });
      const esResults = (result.aggregations?.items?.buckets || []).map((b: any) => ({
        text: b.key,
        count: b.doc_count,
      }));
      // Supplement with common companies
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r: any) => r.text.toLowerCase()));
        for (const c of filterStatic(COMMON_COMPANIES, query, limit - esResults.length)) {
          if (!existing.has(c.toLowerCase())) esResults.push({ text: c, count: 0 });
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
      const result = await (elasticClient.search as any)({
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
      const esResults = (result.aggregations?.items?.buckets || []).map((b: any) => ({
        text: b.key,
        count: b.doc_count,
      }));
      // Supplement with common job titles
      if (esResults.length < limit) {
        const existing = new Set(esResults.map((r: any) => r.text.toLowerCase()));
        for (const t of filterStatic(COMMON_JOB_TITLES, query, limit - esResults.length)) {
          if (!existing.has(t.toLowerCase())) esResults.push({ text: t, count: 0 });
        }
      }
      return esResults.slice(0, limit);
    } catch (error) {
      logger.error('Job title suggestion error, falling back to Prisma', error);
      return this._suggestJobTitlesFallback(query, limit);
    }
  }

  // ─── Prisma Fallbacks for Suggestions ───────────────────────────────

  private async _autocompleteFallback(
    query: string,
    type: 'jobs' | 'candidates' | 'all',
    limit: number
  ): Promise<AutocompleteResult[]> {
    try {
      const results: AutocompleteResult[] = [];

      if (type === 'jobs' || type === 'all') {
        const [titles, locations, companies, skills] = await Promise.all([
          this._suggestJobTitlesFallback(query, Math.ceil(limit / 4)),
          this._suggestLocationsFallback(query, Math.ceil(limit / 4)),
          this._suggestCompaniesFallback(query, Math.ceil(limit / 4)),
          this._suggestSkillsFallback(query, Math.ceil(limit / 4)),
        ]);
        titles.forEach((t) => results.push({ text: t.text, type: 'job_title', count: t.count }));
        skills.forEach((s) => results.push({ text: s.text, type: 'skill', count: s.count }));
        companies.forEach((c) => results.push({ text: c.text, type: 'company', count: c.count }));
        locations.forEach((l) => results.push({ text: l.text, type: 'location', count: l.count }));
      }

      if (type === 'candidates') {
        const [skills, roles] = await Promise.all([
          this._suggestSkillsFallback(query, Math.ceil(limit / 2)),
          prisma.candidateProfile.groupBy({
            by: ['currentRole'],
            where: { currentRole: { contains: query, mode: 'insensitive' } },
            _count: { currentRole: true },
            orderBy: { _count: { currentRole: 'desc' } },
            take: Math.ceil(limit / 2),
          }),
        ]);
        skills.forEach((s) => results.push({ text: s.text, type: 'skill', count: s.count }));
        roles.forEach((r) => {
          if (r.currentRole) {
            results.push({ text: r.currentRole, type: 'job_title', count: r._count.currentRole });
          }
        });
      }

      // Supplement with static suggestions
      if (results.length < limit) {
        const existing = new Set(results.map((r) => r.text.toLowerCase()));
        const perType = Math.max(2, Math.ceil((limit - results.length) / 4));
        for (const t of filterStatic(COMMON_JOB_TITLES, query, perType)) {
          if (!existing.has(t.toLowerCase())) {
            results.push({ text: t, type: 'job_title', count: 0 });
          }
        }
        for (const s of filterStatic(COMMON_SKILLS, query, perType)) {
          if (!existing.has(s.toLowerCase())) results.push({ text: s, type: 'skill', count: 0 });
        }
        for (const c of filterStatic(COMMON_COMPANIES, query, perType)) {
          if (!existing.has(c.toLowerCase())) results.push({ text: c, type: 'company', count: 0 });
        }
        for (const l of filterStatic(COMMON_LOCATIONS, query, perType)) {
          if (!existing.has(l.toLowerCase())) results.push({ text: l, type: 'location', count: 0 });
        }
      }

      const seen = new Set<string>();
      return results
        .filter((r) => {
          const k = `${r.type}:${r.text.toLowerCase()}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .sort((a, b) => (b.count || 0) - (a.count || 0))
        .slice(0, limit);
    } catch (err) {
      logger.error('Autocomplete Prisma fallback failed', err);
      // Last resort — return purely static suggestions
      const results: AutocompleteResult[] = [];
      const perType = Math.max(2, Math.ceil(limit / 4));
      for (const t of filterStatic(COMMON_JOB_TITLES, query, perType)) {
        results.push({ text: t, type: 'job_title', count: 0 });
      }
      for (const s of filterStatic(COMMON_SKILLS, query, perType)) {
        results.push({ text: s, type: 'skill', count: 0 });
      }
      for (const c of filterStatic(COMMON_COMPANIES, query, perType)) {
        results.push({ text: c, type: 'company', count: 0 });
      }
      for (const l of filterStatic(COMMON_LOCATIONS, query, perType)) {
        results.push({ text: l, type: 'location', count: 0 });
      }
      return results.slice(0, limit);
    }
  }

  private async _suggestSkillsFallback(
    query: string,
    limit: number
  ): Promise<{ text: string; count: number }[]> {
    try {
      const rows = await prisma.$queryRawUnsafe<{ skill: string; cnt: bigint }[]>(
        `SELECT skill, COUNT(*) as cnt
         FROM (
           SELECT unnest("skillsRequired") as skill FROM "JobPost" WHERE status = 'OPEN'
           UNION ALL
           SELECT unnest("skills") as skill FROM "CandidateProfile"
         ) sub
         WHERE skill ILIKE $1
         GROUP BY skill
         ORDER BY cnt DESC
         LIMIT $2`,
        `%${query}%`,
        limit
      );
      return rows.map((r) => ({ text: r.skill, count: Number(r.cnt) }));
    } catch (err) {
      logger.error('Skill suggestion Prisma fallback failed', err);
      return [];
    }
  }

  private async _suggestLocationsFallback(
    query: string,
    limit: number
  ): Promise<{ text: string; count: number }[]> {
    try {
      const rows = await prisma.jobPost.groupBy({
        by: ['location'],
        where: { status: JobStatus.OPEN, location: { contains: query, mode: 'insensitive' } },
        _count: { location: true },
        orderBy: { _count: { location: 'desc' } },
        take: limit,
      });
      return rows.map((r) => ({ text: r.location, count: r._count.location }));
    } catch (err) {
      logger.error('Location suggestion Prisma fallback failed', err);
      return [];
    }
  }

  private async _suggestCompaniesFallback(
    query: string,
    limit: number
  ): Promise<{ text: string; count: number }[]> {
    try {
      const rows = await prisma.companyProfile.groupBy({
        by: ['companyName'],
        where: { companyName: { contains: query, mode: 'insensitive' } },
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

  private async _suggestJobTitlesFallback(
    query: string,
    limit: number
  ): Promise<{ text: string; count: number }[]> {
    try {
      const rows = await prisma.jobPost.groupBy({
        by: ['title'],
        where: { status: JobStatus.OPEN, title: { contains: query, mode: 'insensitive' } },
        _count: { title: true },
        orderBy: { _count: { title: 'desc' } },
        take: limit,
      });
      return rows.map((r) => ({ text: r.title, count: r._count.title }));
    } catch (err) {
      logger.error('Job title suggestion Prisma fallback failed', err);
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

  async didYouMean(query: string, index: string = ELASTIC_INDICES.JOBS): Promise<string | null> {
    if (!query || query.length < 3) return null;
    try {
      const fields =
        index === ELASTIC_INDICES.JOBS
          ? ['title', 'skills.text', 'companyName']
          : ['skills.text', 'currentRole', 'headline'];
      const suggestBody: any = {};
      fields.forEach((field, i) => {
        suggestBody[`s_${i}`] = {
          text: query,
          term: { field, suggest_mode: 'popular', min_word_length: 3, max_edits: 2 },
        };
      });

      const result = await (elasticClient.search as any)({
        index,
        suggest: suggestBody,
        _source: false,
        size: 0,
      });

      const words = query.split(/\s+/);
      const corrected = [...words];
      let changed = false;

      for (const key of Object.keys(result.suggest || {})) {
        for (const entry of result.suggest[key]) {
          if (entry.options.length > 0) {
            const idx = words.findIndex(
              (w: string) => w.toLowerCase() === entry.text.toLowerCase()
            );
            if (idx >= 0 && entry.options[0].score > 0.6) {
              corrected[idx] = entry.options[0].text;
              changed = true;
            }
          }
        }
      }
      return changed ? corrected.join(' ') : null;
    } catch (error) {
      logger.error('Did you mean error', error);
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
      const result = await (elasticClient.search as any)({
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

  async searchJobs(
    query: any,
    filters: any = {},
    options: {
      track?: boolean;
      countOnly?: boolean;
      /** Counts by place, experience and company only (the landing catalogue) */
      facets?: LandingFacetsSpec;
      scope?: SearchScope;
    } = {}
  ) {
    if (!(await isFeatureEnabled('enableElasticsearch'))) {
      logger.debug('Elasticsearch disabled via feature flag — returning empty search results');
      return { hits: [], total: 0, facets: {} };
    }
    if (options.scope?.none) return { hits: [], total: 0, facets: {}, nextCursor: null };

    // Check Redis cache before hitting ES. The key carries the jobs search
    // tag's version: any applied job change bumps it (services/cache-tags.ts).
    const cacheHash = createHash('md5')
      .update(
        JSON.stringify(
          options.countOnly
            ? { query, filters, countOnly: true, scope: options.scope }
            : { query, filters, scope: options.scope }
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

    if (query) {
      const BOOLEAN_OPS_RE = /\b(AND|OR|NOT)\b|[+\-"()]/;
      if (BOOLEAN_OPS_RE.test(query)) {
        must.push({
          simple_query_string: {
            query,
            fields: [
              'title^3',
              'title.autocomplete',
              'description',
              'requirements',
              'keyResponsibilities',
              'companyName^2',
              'skills^2',
              'skills.text^2',
              'tags',
            ],
            default_operator: 'AND',
          },
        });
      } else {
        must.push({
          multi_match: {
            query,
            fields: [
              'title^3',
              'title.autocomplete',
              'description',
              'requirements',
              'keyResponsibilities',
              'companyName^2',
              'skills^2',
              'skills.text^2',
              'tags',
            ],
            fuzziness: 'AUTO',
            prefix_length: 1,
            max_expansions: 50,
            type: 'best_fields',
          },
        });
      }
    }

    if (filters.location) {
      filter.push({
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
        filter.push({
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
        mustNot.push({
          terms: { 'location.keyword': parsed.mustNot },
        });
      }
    } else if (Array.isArray(filters.cities) && filters.cities.length > 0) {
      filter.push({ terms: { 'location.keyword': filters.cities } });
    }
    // A place's page: every job naming the place, or a place in it (jobPlaceFields).
    if (typeof filters.placeCity === 'string') {
      filter.push({ term: { placeCities: filters.placeCity } });
    }
    if (Array.isArray(filters.placeCityAny) && filters.placeCityAny.length > 0) {
      filter.push({ terms: { placeCities: filters.placeCityAny } });
    }
    if (typeof filters.placeState === 'string') {
      filter.push({ term: { placeStates: filters.placeState } });
    }
    if (typeof filters.placeDistrict === 'string') {
      filter.push({ term: { placeDistricts: filters.placeDistrict } });
    }
    // One company's jobs. The field has no mapping of its own: its exact value is under .keyword.
    if (typeof filters.companyId === 'string') {
      filter.push({ term: { 'companyId.keyword': filters.companyId } });
    }
    for (const field of ONE_VALUE_JOB_FIELDS) {
      const picks = anyOfClauses(field, filters[field]);
      filter.push(...picks.filter);
      mustNot.push(...picks.mustNot);
      // A job whose source states no job type isn't counted as one (master §8 row 3).
      if (field === 'type' && picks.filter.length + picks.mustNot.length > 0) {
        mustNot.push({ term: { jobTypeKnown: false } });
      }
    }
    if (filters.isRemote !== undefined) filter.push({ term: { isRemote: filters.isRemote } });
    // Whole values, as the Industry filters offer them; they used to match by
    // prefix, which gave "Information Technology" the jobs of "Information
    // Technology and Services" too, more than its count said.
    const industry = textAnyOfClause('industry', filters.industry);
    if (industry) filter.push(industry);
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
      const counted = await (elasticClient.count as any)({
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
      const found = await (elasticClient.search as any)({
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

    // Every order ends on `id`, so it is total: page boundaries stay put
    // between requests and a `search_after` cursor resumes exactly (task 0.9).
    const sort: any[] = [];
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
    };

    const scored = {
      function_score: {
        query: {
          bool: {
            must,
            filter,
            ...(mustNot.length > 0 ? { must_not: mustNot } : {}),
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
      aggs,
      highlight: {
        pre_tags: ['<mark>'],
        post_tags: ['</mark>'],
        fields: {
          title: { number_of_fragments: 0 },
          description: { number_of_fragments: 2, fragment_size: 150 },
          'skills.text': { number_of_fragments: 0 },
        },
      },
      size: filters.size || 20,
      sort,
      // Exact totals: page counts and sitemap shards need the real number,
      // not OpenSearch's default "10,000 or more".
      track_total_hits: true,
    };
    // Deep pages resume after the previous page's last hit; otherwise from/size.
    if (Array.isArray(filters.searchAfter) && filters.searchAfter.length > 0) {
      searchParams.search_after = filters.searchAfter;
    } else {
      searchParams.from = filters.from || 0;
    }

    const result = await tracer.startActiveSpan('elasticsearch.searchJobs', async (span) => {
      span.setAttribute('db.system', 'elasticsearch');
      span.setAttribute('db.operation', 'search');
      span.setAttribute('db.elasticsearch.index', ELASTIC_INDICES.JOBS);
      try {
        const res = await (elasticClient.search as any)(searchParams);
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

    const facets: SearchFacets = {};
    for (const [key, agg] of Object.entries(result.aggregations || {})) {
      // A facet scoped by a filter aggregation keeps its buckets one level down.
      const d = ((agg as any).inner ?? agg) as any;
      if (d.buckets) {
        facets[key] = d.buckets.map((b: any) => ({
          key: b.key_as_string || b.key,
          count: b.doc_count,
        }));
      }
    }

    // The logo a source's licence requires on every advert ("Jobs by Adzuna").
    const logos = hasExternal ? await sourceLogos().catch(() => null) : null;
    const searchResult = {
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
        };
      }),
      total: result.hits.total.value,
      facets,
      // Where the next page starts, when this one was full (null on the last).
      nextCursor:
        result.hits.hits.length === searchParams.size && result.hits.hits.at(-1)?.sort
          ? encodeSearchCursor(result.hits.hits.at(-1).sort)
          : null,
    };

    // Optional caps on external jobs in the first ten results: all of them
    // (Settings → ranking; off at launch) and each source's own (its policy's
    // ranking.maxShareTop10). The excess moves below the tenth place.
    const cap = ingest?.ranking.maxExternalShareTop10;
    const firstPage = !searchParams.search_after && !searchParams.from;
    const byRelevance = !filters.sortBy || filters.sortBy === 'relevance';
    const sourceCaps =
      firstPage && byRelevance && hasExternal
        ? await sourceShareCaps().catch(() => new Map<string, number>())
        : new Map<string, number>();
    if (firstPage && byRelevance && ((cap !== null && cap !== undefined) || sourceCaps.size)) {
      const allowed = cap !== null && cap !== undefined ? Math.floor((cap / 100) * 10) : 10;
      const top: any[] = [];
      const pushedDown: any[] = [];
      const perSource = new Map<string, number>();
      for (const hit of searchResult.hits) {
        const external = hit.origin === 'EXTERNAL';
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
      searchResult.hits = [...top.slice(0, 10), ...pushedDown, ...top.slice(10)];
    }

    // Cache result in Redis (fire-and-forget)
    if (cacheKey) {
      redis.set(cacheKey, JSON.stringify(searchResult), 'EX', ES_CACHE_TTL).catch(() => {});
    }

    // Track search event (fire-and-forget)
    if (options.track !== false) {
      publishEvent(KafkaTopics.SEARCH_PERFORMED, query || 'browse', {
        searchType: 'jobs' as const,
        query: query || null,
        resultCount: searchResult.total,
      }).catch(() => {});
    }

    return searchResult;
  }

  // ─── Search Candidates (with aggregations + highlighting) ───────────

  async searchCandidates(query: any, filters: any = {}) {
    if (!(await isFeatureEnabled('enableElasticsearch'))) {
      logger.debug('Elasticsearch disabled via feature flag — returning empty search results');
      return { hits: [], total: 0, facets: {} };
    }

    // Check Redis cache before hitting ES
    const candidateCacheHash = createHash('md5')
      .update(JSON.stringify({ type: 'candidates', query, filters }))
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

    if (query) {
      const scopeFieldMap: Record<string, string[]> = {
        all: [
          'fullName^2',
          'headline^2',
          'skills^3',
          'skills.text^2',
          'currentRole^2',
          'bio',
          'currentCompany',
        ],
        title: ['headline^3', 'currentRole^2'],
        skills: ['skills^3', 'skills.text^3'],
        designation: ['currentRole^3', 'headline^2'],
        company: ['currentCompany^3'],
      };

      // Parse query for NOT operators
      const terms = query.split(/\s+/);
      const mustTerms: string[] = [];
      const mustNotTerms: string[] = [];

      for (const term of terms) {
        if (term.startsWith('NOT ') || term.startsWith('-')) {
          // Extract the actual term (remove NOT or -)
          const negTerm = term.replace(/^(NOT |-)/i, '').trim();
          if (negTerm) mustNotTerms.push(negTerm);
        } else if (term.trim()) {
          mustTerms.push(term);
        }
      }

      const fields = scopeFieldMap[filters.keywordScope] || scopeFieldMap.all;

      // Add positive terms to must clause
      if (mustTerms.length > 0) {
        must.push({
          multi_match: {
            query: mustTerms.join(' '),
            fields,
            fuzziness: 'AUTO',
            prefix_length: 1,
            max_expansions: 50,
            type: 'best_fields',
            operator: filters.keywordOperator === 'and' ? 'and' : 'or',
          },
        });
      }

      // Add negative terms to must_not clause
      if (mustNotTerms.length > 0) {
        filter.push({
          bool: {
            must_not: mustNotTerms.map((term) => ({ multi_match: { query: term, fields } })),
          },
        });
      }
    }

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
    if (filters.location) {
      filter.push({
        bool: {
          should: [
            // `currentLocation` is mapped `text`, so match_phrase_prefix is
            // valid there. `preferredLocations` and `city` are `keyword`
            // (mapping lines 559 and 605) and must use `prefix` — same defect
            // that made the public job search 500 on ?industry=/?department=.
            { term: { 'currentLocation.keyword': filters.location } },
            { match_phrase_prefix: { currentLocation: filters.location } },
            { term: { preferredLocations: filters.location } },
            { prefix: { preferredLocations: filters.location } },
            { term: { city: filters.location } },
            { prefix: { city: filters.location } },
          ],
          minimum_should_match: 1,
        },
      });
    }
    if (filters.excludeLocation?.length > 0) {
      for (const loc of Array.isArray(filters.excludeLocation)
        ? filters.excludeLocation
        : [filters.excludeLocation]) {
        filter.push({
          bool: {
            must_not: [
              { term: { 'currentLocation.keyword': loc } },
              { match_phrase_prefix: { currentLocation: loc } },
              { term: { city: loc } },
              // `city` is keyword — see the note in the location filter above.
              { prefix: { city: loc } },
            ],
          },
        });
      }
    }
    if (filters.experienceMin) {
      filter.push({ range: { experienceYears: { gte: filters.experienceMin } } });
    }
    if (filters.experienceMax) {
      filter.push({ range: { experienceYears: { lte: filters.experienceMax } } });
    }
    if (filters.salaryMin) {
      filter.push(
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
      filter.push(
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
    if (filters.noticePeriod) filter.push({ term: { noticePeriod: filters.noticePeriod } });
    if (filters.workStatus) filter.push({ term: { workStatus: filters.workStatus } });
    if (filters.gender) filter.push({ term: { gender: filters.gender } });
    if (filters.willingToRelocate !== undefined) {
      filter.push({ term: { willingToRelocate: filters.willingToRelocate } });
    }
    if (filters.preferredWorkMode) {
      filter.push({ term: { preferredWorkMode: filters.preferredWorkMode } });
    }
    if (filters.lastActiveWithin) {
      const m = filters.lastActiveWithin.match(/^(\d+)d$/);
      if (m) filter.push({ range: { lastActiveAt: { gte: `now-${m[1]}d` } } });
    }
    if (filters.currentIndustry) {
      filter.push({ term: { currentIndustry: filters.currentIndustry } });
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
        filter.push({
          bool: {
            must_not: {
              multi_match: {
                query: t,
                fields: ['fullName', 'headline', 'skills', 'currentRole', 'bio'],
              },
            },
          },
        });
      }
    }
    if (filters.currentCompany) filter.push({ match: { currentCompany: filters.currentCompany } });
    if (filters.excludeCompany?.length > 0) {
      for (const c of Array.isArray(filters.excludeCompany)
        ? filters.excludeCompany
        : [filters.excludeCompany]) {
        filter.push({ bool: { must_not: { match: { currentCompany: c } } } });
      }
    }
    if (filters.designation) filter.push({ match: { currentRole: filters.designation } });
    if (filters.department) filter.push({ term: { currentDepartment: filters.department } });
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
    if (filters.openToWork) filter.push({ term: { openToWork: filters.openToWork } });
    if (filters.category) filter.push({ term: { category: filters.category } });
    if (filters.isVeteran === 'true') filter.push({ term: { isVeteran: true } });
    if (filters.careerBreakType) {
      filter.push({ term: { careerBreakType: filters.careerBreakType } });
    }
    if (filters.experienceLevel) {
      filter.push({ term: { experienceLevel: filters.experienceLevel } });
    }
    if (filters.highestEducationLevel) {
      filter.push({ term: { highestEducationLevel: filters.highestEducationLevel } });
    }
    if (filters.highestDegree) filter.push({ term: { highestDegree: filters.highestDegree } });
    if (filters.functionalArea) filter.push({ term: { functionalArea: filters.functionalArea } });
    if (filters.drivingLicenseType) {
      filter.push({ term: { drivingLicenseType: filters.drivingLicenseType } });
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
      functions.push({
        filter: {
          bool: {
            should: [
              { term: { 'currentLocation.keyword': filters.location } },
              { term: { preferredLocations: filters.location } },
            ],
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

    const searchQuery: any =
      functions.length > 0
        ? {
            function_score: {
              query: { bool: { must, filter } },
              functions,
              score_mode: 'sum',
              boost_mode: 'multiply',
            },
          }
        : { bool: { must, filter } };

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
        // ES default _score sorting (most relevant first)
        break;
    }

    const aggs: any = {
      workStatus: { terms: { field: 'workStatus', size: 10 } },
      noticePeriod: { terms: { field: 'noticePeriod', size: 10 } },
      gender: { terms: { field: 'gender', size: 10 } },
      preferredWorkMode: { terms: { field: 'preferredWorkMode', size: 5 } },
      currentIndustry: { terms: { field: 'currentIndustry', size: 20 } },
      currentDepartment: { terms: { field: 'currentDepartment', size: 20 } },
      topSkills: { terms: { field: 'skills', size: 30 } },
      topLocations: { terms: { field: 'currentLocation.keyword', size: 20 } },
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

    const params: any = {
      index: ELASTIC_INDICES.CANDIDATES,
      query: searchQuery,
      aggs,
      highlight: {
        pre_tags: ['<mark>'],
        post_tags: ['</mark>'],
        fields: {
          headline: { number_of_fragments: 0 },
          'skills.text': { number_of_fragments: 0 },
          currentRole: { number_of_fragments: 0 },
          currentCompany: { number_of_fragments: 0 },
        },
      },
      from: filters.from || 0,
      size: filters.size || 20,
    };
    if (candidateSort.length > 0) params.sort = candidateSort;

    const result = await tracer.startActiveSpan('elasticsearch.searchCandidates', async (span) => {
      span.setAttribute('db.system', 'elasticsearch');
      span.setAttribute('db.operation', 'search');
      span.setAttribute('db.elasticsearch.index', ELASTIC_INDICES.CANDIDATES);
      try {
        const res = await (elasticClient.search as any)(params);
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

    const facets: SearchFacets = {};
    for (const [key, agg] of Object.entries(result.aggregations || {})) {
      const d = agg as any;
      if (d.buckets) {
        facets[key] = d.buckets.map((b: any) => ({
          key: b.key_as_string || b.key,
          count: b.doc_count,
        }));
      }
    }

    const candidateResult = {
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
    };

    // Cache result in Redis (fire-and-forget)
    if (candidateCacheKey) {
      redis
        .set(candidateCacheKey, JSON.stringify(candidateResult), 'EX', ES_CACHE_TTL)
        .catch(() => {});
    }

    // Track search event (fire-and-forget)
    publishEvent(KafkaTopics.SEARCH_PERFORMED, query || 'browse', {
      searchType: 'candidates' as const,
      query: query || null,
      resultCount: candidateResult.total,
    }).catch(() => {});

    return candidateResult;
  }

  // ─── Search Employers ───────────────────────────────────────────────

  /**
   * Public companies-search — alias of searchEmployers that always
   * forces `publicSearchable: true` and supports the public-API filter
   * shape (cities, hasOpenJobs, sortBy, page/limit). Used by the
   * `/api/v1/public/companies` endpoint.
   */
  async searchCompanies(query: any, filters: any = {}) {
    // Translate public-API filter shape to searchEmployers internals.
    const internalFilters: Record<string, unknown> = {
      from: ((filters.page ?? 1) - 1) * (filters.limit ?? 20),
      size: Math.min(filters.limit ?? 20, 30),
    };
    if (filters.industry) internalFilters.industry = filters.industry;
    if (filters.location || filters.city) {
      internalFilters.location = filters.location || filters.city;
    }
    if (filters.companySize) internalFilters.companySize = filters.companySize;
    if (filters.companyType) internalFilters.companyType = filters.companyType;
    if (filters.isVerified) internalFilters.isVerified = true;
    if (Array.isArray(filters.ids)) internalFilters.ids = filters.ids;

    const result = await this.searchEmployers(query, internalFilters);
    // Public-search filter — applied client-side because the ES schema
    // already excludes opted-out companies. Belt-and-braces: filter
    // again here in case any indexed docs predate the field.
    const hits = (result.hits as any[]).filter((c) => c.publicSearchable !== false);
    return {
      hits,
      total: result.total,
      facets: result.facets,
    };
  }

  async searchEmployers(query: any, filters: any = {}) {
    const must: any[] = [];
    const filter: any[] = [];
    const mustNot: any[] = [];

    if (query) {
      must.push({
        multi_match: {
          query,
          fields: [
            'companyName^3',
            'companyName.autocomplete',
            'description',
            'industry^2',
            'tagline',
            'techStack',
          ],
          fuzziness: 'AUTO',
        },
      });
    }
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
    if (filters.location) {
      // A state or a district: any company in one of its towns.
      const { names, state } = companyLocationNames(String(filters.location));
      filter.push({
        bool: {
          should: [
            { terms: { 'headquarters.keyword': names } },
            { terms: { locations: names } },
            { terms: { city: names } },
            ...(state ? [{ term: { state } }] : []),
          ],
          minimum_should_match: 1,
        },
      });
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

    const result = await (elasticClient.search as any)({
      index: ELASTIC_INDICES.EMPLOYERS,
      query: { bool: { must, filter, ...(mustNot.length > 0 ? { must_not: mustNot } : {}) } },
      aggs,
      from: filters.from || 0,
      size: filters.size || 20,
    });

    const facets: SearchFacets = {};
    for (const [key, agg] of Object.entries(result.aggregations || {})) {
      const d = agg as any;
      if (d.buckets) {
        facets[key] = d.buckets.map((b: any) => ({
          key: b.key_as_string || b.key,
          count: b.doc_count,
        }));
      }
    }

    return {
      hits: result.hits.hits.map((hit: any) => ({ ...hit._source, _score: hit._score })),
      total: result.hits.total.value,
      facets,
    };
  }

  // ─── Unified Suggestions (suggestions index) ───────────────────────

  /**
   * Query the suggestions index for a given category.
   * Falls back to static seed data if ES is unavailable.
   */
  async suggest(
    query: string,
    category: string,
    limit: number = 15,
    region?: string
  ): Promise<{ text: string; count: number }[]> {
    return tracer.startActiveSpan('search.suggest', async (span) => {
      try {
        span.setAttribute('suggestion.category', category);
        span.setAttribute('suggestion.query', query);

        const filters: any[] = [{ term: { category } }, { term: { isActive: true } }];
        if (region) {
          filters.push({ term: { region } });
        }

        const esQuery =
          query.length > 0
            ? {
                bool: {
                  must: {
                    match: {
                      text: { query, analyzer: 'suggestion_search_analyzer' },
                    },
                  },
                  filter: filters,
                },
              }
            : { bool: { filter: filters } };

        const result = await (elasticClient.search as any)({
          index: ELASTIC_INDICES.SUGGESTIONS,
          query: esQuery,
          size: limit,
          sort:
            query.length > 0
              ? ['_score', { count: 'desc' }]
              : [{ count: 'desc' }, { 'text.keyword': 'asc' }],
          _source: ['text', 'count'],
        });

        const hits = (result.hits?.hits || []).map((h: any) => ({
          text: h._source.text,
          count: h._source.count || 0,
        }));

        span.setStatus({ code: SpanStatusCode.OK });
        span.end();
        return hits;
      } catch (error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.end();
        logger.error(`Suggestion error for category=${category}`, error);
        return this._suggestFallbackStatic(query, category, limit);
      }
    });
  }

  /**
   * Fallback: filter static seed data when ES is unavailable.
   */
  private _suggestFallbackStatic(
    query: string,
    category: string,
    limit: number
  ): { text: string; count: number }[] {
    try {
      // Dynamic import would be async; use require for sync fallback
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { SEED_SUGGESTIONS } = require('../data/seed-suggestions');
      const items: string[] = SEED_SUGGESTIONS[category] || [];
      if (items.length === 0) return [];
      const filtered =
        query.length > 0 ? filterStaticFuzzy(items, query, limit) : items.slice(0, limit);
      return filtered.map((text) => ({ text, count: 0 }));
    } catch {
      return [];
    }
  }

  /**
   * Bulk-upsert multiple suggestions for a given category.
   * Used by self-population hooks after indexing jobs/candidates/employers.
   */
  private async bulkUpsertSuggestions(
    items: { category: string; text: string; region?: string; parentCategory?: string }[],
    index: string = ELASTIC_INDICES.SUGGESTIONS
  ): Promise<void> {
    const validItems = items.filter((i) => i.text && i.text.trim().length >= 2);
    if (validItems.length === 0) return;

    const now = new Date().toISOString();
    const operations: any[] = [];
    for (const item of validItems) {
      const cleanText = item.text.trim();
      const id = `${item.category}:${cleanText.toLowerCase().replace(/[\s,]+/g, '_')}`;
      operations.push({
        update: { _index: index, _id: id },
      });
      operations.push({
        script: {
          source: 'ctx._source.count += 1; ctx._source.updatedAt = params.now',
          params: { now },
        },
        upsert: {
          text: cleanText,
          category: item.category,
          count: 1,
          source: 'user',
          isActive: true,
          region: item.region || null,
          parentCategory: item.parentCategory || null,
          createdAt: now,
          updatedAt: now,
        },
      });
    }

    // Bulk in chunks of 500 operations (250 items)
    for (let i = 0; i < operations.length; i += 500) {
      const chunk = operations.slice(i, i + 500);
      await (elasticClient.bulk as any)({ operations: chunk }).catch((err: any) =>
        logger.warn('Bulk suggestion upsert partial failure', err?.message)
      );
    }
  }

  /**
   * Extract suggestion-worthy values from a job document and upsert into suggestions index.
   */
  private extractSuggestionsFromJob(job: any): { category: string; text: string }[] {
    const items: { category: string; text: string }[] = [];
    const C = SUGGESTION_CATEGORIES;

    if (job.title) items.push({ category: C.JOB_TITLE, text: job.title });
    if (job.location) items.push({ category: C.LOCATION, text: job.location });
    if (job.industry) items.push({ category: C.INDUSTRY, text: job.industry });
    if (job.department) items.push({ category: C.DEPARTMENT, text: job.department });
    if (job.roleCategory) items.push({ category: C.ROLE_CATEGORY, text: job.roleCategory });

    for (const skill of job.skillsRequired || []) {
      items.push({ category: C.SKILL, text: skill });
    }
    for (const skill of job.niceToHaveSkills || []) {
      items.push({ category: C.SKILL, text: skill });
    }
    for (const cert of job.certificationsRequired || []) {
      items.push({ category: C.CERTIFICATION, text: cert });
    }
    for (const lang of job.languagesRequired || []) {
      const langText = typeof lang === 'string' ? lang : lang?.language;
      if (langText) items.push({ category: C.LANGUAGE, text: langText });
    }
    for (const perk of job.jobPerks || []) {
      items.push({ category: C.BENEFIT, text: perk });
    }
    for (const spec of job.degreeSpecializations || []) {
      items.push({ category: C.FIELD_OF_STUDY, text: spec });
    }
    for (const loc of job.additionalLocations || []) {
      items.push({ category: C.LOCATION, text: loc });
    }

    return items;
  }

  /**
   * Extract suggestion-worthy values from a candidate profile and upsert into suggestions index.
   */
  private extractSuggestionsFromCandidate(profile: any): { category: string; text: string }[] {
    const items: { category: string; text: string }[] = [];
    const C = SUGGESTION_CATEGORIES;

    if (profile.currentRole) items.push({ category: C.ROLE_CATEGORY, text: profile.currentRole });
    if (profile.currentCompany) items.push({ category: C.COMPANY, text: profile.currentCompany });
    if (profile.currentLocation) {
      items.push({ category: C.LOCATION, text: profile.currentLocation });
    }
    if (profile.currentIndustry) {
      items.push({ category: C.INDUSTRY, text: profile.currentIndustry });
    }
    if (profile.currentDepartment) {
      items.push({ category: C.DEPARTMENT, text: profile.currentDepartment });
    }
    if (profile.nationality) items.push({ category: C.NATIONALITY, text: profile.nationality });

    for (const skill of profile.skills || []) {
      items.push({ category: C.SKILL, text: skill });
    }
    for (const lang of profile.languages || []) {
      items.push({ category: C.LANGUAGE, text: lang });
    }
    for (const hobby of profile.hobbies || []) {
      items.push({ category: C.HOBBY, text: hobby });
    }
    for (const interest of profile.interests || []) {
      items.push({ category: C.INTEREST, text: interest });
    }

    // Nested structures
    for (const edu of (profile.education as any[]) || []) {
      if (edu?.institution) {
        const isSchool = edu.educationLevel === 'TENTH' || edu.educationLevel === 'TWELFTH';
        items.push({ category: isSchool ? 'school' : C.INSTITUTION, text: edu.institution });
      }
      if (edu?.degree) items.push({ category: C.DEGREE, text: edu.degree });
      if (edu?.fieldOfStudy) items.push({ category: C.FIELD_OF_STUDY, text: edu.fieldOfStudy });
      if (edu?.specialization) items.push({ category: C.FIELD_OF_STUDY, text: edu.specialization });
    }
    for (const cert of (profile.certifications as any[]) || []) {
      if (cert?.name) items.push({ category: C.CERTIFICATION, text: cert.name });
    }
    for (const ts of (profile.testScores as any[]) || []) {
      if (ts?.testName) items.push({ category: C.TEST_SCORE, text: ts.testName });
    }
    for (const pub of (profile.publications as any[]) || []) {
      if (pub?.publisher) items.push({ category: C.PUBLISHER, text: pub.publisher });
    }
    for (const vol of (profile.volunteerExperience as any[]) || []) {
      if (vol?.cause) items.push({ category: C.VOLUNTEER_CAUSE, text: vol.cause });
    }
    for (const mem of (profile.professionalMemberships as any[]) || []) {
      if (mem?.organization) items.push({ category: C.PROFESSIONAL_ORG, text: mem.organization });
    }

    return items;
  }

  /**
   * Extract suggestion-worthy values from an employer profile and upsert into suggestions index.
   */
  private extractSuggestionsFromEmployer(company: any): { category: string; text: string }[] {
    const items: { category: string; text: string }[] = [];
    const C = SUGGESTION_CATEGORIES;

    if (company.companyName) items.push({ category: C.COMPANY, text: company.companyName });
    if (company.industry) items.push({ category: C.INDUSTRY, text: company.industry });
    if (company.subIndustry) items.push({ category: C.SUB_INDUSTRY, text: company.subIndustry });
    if (company.headquarters) items.push({ category: C.LOCATION, text: company.headquarters });

    for (const skill of company.techStack || []) {
      items.push({ category: C.SKILL, text: skill });
    }
    for (const benefit of company.benefits || []) {
      items.push({ category: C.BENEFIT, text: benefit });
    }
    for (const value of company.coreValues || []) {
      items.push({ category: C.CORE_VALUE, text: value });
    }
    for (const investor of company.investors || []) {
      items.push({ category: C.INVESTOR, text: investor });
    }
    for (const product of company.productsServices || []) {
      items.push({ category: C.PRODUCT_SERVICE, text: product });
    }

    return items;
  }

  /**
   * Seed the suggestions index from static seed data + world cities. Returns
   * the writes that succeeded and failed, so a rebuild can tell a failed seed
   * from a finished one.
   */
  async seedSuggestions(index: string = ELASTIC_INDICES.SUGGESTIONS): Promise<WriteResult> {
    return tracer.startActiveSpan('search.seedSuggestions', async (span) => {
      try {
        logger.info('Seeding suggestions index...');

        // Import seed data
        const { SEED_SUGGESTIONS } = await import('../data/seed-suggestions');

        const operations: any[] = [];
        const now = new Date().toISOString();

        // Seed all categories from static data
        for (const [category, items] of Object.entries(SEED_SUGGESTIONS)) {
          for (const text of items as string[]) {
            const cleanText = (text as string).trim();
            if (cleanText.length < 1) continue;
            const id = `${category}:${cleanText.toLowerCase().replace(/[\s,]+/g, '_')}`;
            operations.push({ index: { _index: index, _id: id } });
            operations.push({
              text: cleanText,
              category,
              count: 0,
              source: 'seed',
              isActive: true,
              region: category === 'location' ? 'IN' : null,
              createdAt: now,
              updatedAt: now,
            });
          }
        }

        // Seed Indian cities from local data copy
        try {
          const { INDIAN_CITIES } = await import('../data/indian-cities');
          for (const text of INDIAN_CITIES as string[]) {
            const cleanText = (text as string).trim();
            if (cleanText.length < 1) continue;
            const id = `location:${cleanText.toLowerCase().replace(/[\s,]+/g, '_')}`;
            operations.push({ index: { _index: index, _id: id } });
            operations.push({
              text: cleanText,
              category: 'location',
              count: 0,
              source: 'seed',
              isActive: true,
              region: 'IN',
              createdAt: now,
              updatedAt: now,
            });
          }
          logger.info(
            `Added ${(INDIAN_CITIES as string[]).length} Indian cities from frontend data`
          );
        } catch {
          logger.warn('Frontend Indian cities data not found, using inline seed locations');
        }

        // Seed world cities
        try {
          const { WORLD_CITIES } = await import('../data/world-cities');
          for (const city of WORLD_CITIES) {
            const cleanText = city.text.trim();
            if (cleanText.length < 1) continue;
            const id = `location:${cleanText.toLowerCase().replace(/[\s,]+/g, '_')}`;
            operations.push({ index: { _index: index, _id: id } });
            operations.push({
              text: cleanText,
              category: 'location',
              count: 0,
              source: 'seed',
              isActive: true,
              region: city.region,
              parentCategory: city.state || null,
              createdAt: now,
              updatedAt: now,
            });
          }
        } catch {
          logger.warn('World cities data not found, skipping international cities');
        }

        // Bulk index in chunks of 2000 (1000 items). Per-item errors count as
        // failures too: a bulk request succeeds even when its items don't.
        const result: WriteResult = { written: 0, failed: 0 };
        for (let i = 0; i < operations.length; i += 2000) {
          const chunk = operations.slice(i, i + 2000);
          try {
            const r = await bulkWrite(chunk, `${index} seed`);
            result.written += r.written;
            result.failed += r.failed;
          } catch (err) {
            result.failed += chunk.length / 2;
            logger.warn('Seed suggestions bulk chunk failed', err);
          }
        }

        logger.info(
          `Seeded ${result.written} suggestions into ES` +
            (result.failed ? ` (${result.failed} failed)` : '')
        );
        span.setAttribute('suggestions.seeded', result.written);
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (error) {
        logger.error('Failed to seed suggestions', error);
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    });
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

  /** Rebuild the suggestions index (re-seed and recount) with no downtime. */
  backfillSuggestions(): Promise<void> {
    return this.syncIndices({ force: [ELASTIC_INDICES.SUGGESTIONS] });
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
        alias: ELASTIC_INDICES.SUGGESTIONS,
        body: this.suggestionsIndexBody(),
        // The seed terms, then one count per open job, candidate and company:
        // what live indexing accumulates, rebuilt from scratch.
        backfill: async (index) => {
          const seeded = await this.seedSuggestions(index);
          // Without the seed the new index would hold only the live terms:
          // keep the current one serving instead.
          if (seeded.written === 0 && seeded.failed > 0) {
            throw new Error(`the suggestion seed failed (${seeded.failed} writes)`);
          }
          const counted = await this.countSuggestions(index);
          return {
            written: seeded.written + counted.written,
            failed: seeded.failed + counted.failed,
          };
        },
        catchUp: async (index, since) => {
          await this.countSuggestions(index, since);
        },
      },
    ];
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
  // bulk request. Autocomplete picks up their terms, as live indexing always has.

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
    await this.bulkUpsertSuggestions(jobs.flatMap((job) => this.extractSuggestionsFromJob(job)));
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
    await this.bulkUpsertSuggestions(
      profiles.flatMap((profile) => this.extractSuggestionsFromCandidate(profile))
    );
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
    await this.bulkUpsertSuggestions(
      companies.flatMap((company) => this.extractSuggestionsFromEmployer(company))
    );
    return result;
  }

  /**
   * Count the suggestion terms of open jobs, candidates and companies into
   * `index` — all of them, or only rows changed since `since`.
   */
  private async countSuggestions(index: string, since?: Date): Promise<WriteResult> {
    const changed = since ? { updatedAt: { gte: since } } : {};
    let items = 0;
    const each = async <T extends { id: string }>(
      load: (afterId: string | undefined) => Promise<T[]>,
      extract: (row: T) => { category: string; text: string }[]
    ) => {
      let afterId: string | undefined;
      for (;;) {
        const rows = await load(afterId);
        if (rows.length === 0) break;
        const batch = rows.flatMap(extract);
        await this.bulkUpsertSuggestions(batch, index);
        items += batch.length;
        if (rows.length < INDEX_BATCH_SIZE) break;
        afterId = rows[rows.length - 1].id;
      }
    };
    const page = { orderBy: { id: 'asc' as const }, take: INDEX_BATCH_SIZE };

    await each(
      (afterId) =>
        prisma.jobPost.findMany({
          where: { AND: [changed, { status: JobStatus.OPEN }, afterIdWhere(afterId)] },
          ...page,
        }),
      (job) => this.extractSuggestionsFromJob(job)
    );
    await each(
      (afterId) =>
        prisma.candidateProfile.findMany({
          where: { AND: [changed, afterIdWhere(afterId)] },
          ...page,
        }),
      (profile) => this.extractSuggestionsFromCandidate(profile)
    );
    await each(
      (afterId) =>
        prisma.companyProfile.findMany({
          where: { AND: [changed, afterIdWhere(afterId)] },
          ...page,
        }),
      (company) => this.extractSuggestionsFromEmployer(company)
    );
    return { written: items, failed: 0 };
  }
}

export const searchService = new SearchService();
