/**
 * The integrations API described for machines (9 Dec 2026): an OpenAPI 3.1
 * document at GET /api/v1/integrations/openapi.json, which the website's API
 * catalog (frontend lib/api-catalog.ts, RFC 9727) names as this API's
 * service-desc. People read /developers/api.
 *
 * Built from what the routes use (routes/integrations.routes.ts): the status
 * lists and page sizes of public-api.ts, the key headers of api-keys.ts, and
 * the shapes payloads.ts writes (a test holds the schemas to serializeJob's
 * and serializeApplication's own keys).
 */
import { siteUrl, apiUrl } from './links';
import { API_KEY_SCOPES } from './api-keys';
import {
  APPLICATION_STATUSES,
  JOB_STATUSES,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
} from './public-api';
import {
  ERROR_SCHEMA,
  KEY_SECURITY,
  OPENAPI_VERSION,
  errorResponse,
  keySecuritySchemes,
  type JsonSchema,
} from '../../utils/openapi';

/** Every job status an answer may carry (a list filters by JOB_STATUSES) */
const JOB_STATUS_VALUES = [...JOB_STATUSES];
/** Every application status an answer may carry (Prisma ApplicationStatus) */
const APPLICATION_STATUS_VALUES = [
  ...APPLICATION_STATUSES,
  // An application moved before the interview step was retired (it can't be set now)
  'INTERVIEW_SCHEDULED',
];

const dateTime = (description: string, canBeNull = true): JsonSchema =>
  canBeNull
    ? { type: ['string', 'null'], format: 'date-time', description }
    : { type: 'string', format: 'date-time', description };

/** A job as serializeJob writes it (payloads.ts) */
export const JOB_SCHEMA: JsonSchema = {
  type: 'object',
  description:
    'A job of your company, as your dashboard shows it (the salary too, shown publicly or not).',
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    status: { type: 'string', enum: JOB_STATUS_VALUES },
    type: {
      type: 'string',
      enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE'],
    },
    workMode: { type: ['string', 'null'], enum: ['ON_SITE', 'REMOTE', 'HYBRID', null] },
    location: { type: 'string', description: 'The main place' },
    locations: {
      type: 'array',
      items: { type: 'string' },
      description: 'Every place, the main one first',
    },
    experience: {
      type: 'object',
      properties: {
        min: { type: 'integer', description: 'Years' },
        max: { type: ['integer', 'null'], description: 'Years; null for no upper bound' },
      },
    },
    salary: {
      type: 'object',
      properties: {
        min: { type: ['number', 'null'] },
        max: { type: ['number', 'null'] },
        currency: { type: 'string', description: 'ISO 4217, e.g. INR' },
        period: { type: ['string', 'null'], enum: ['ANNUAL', 'MONTHLY', 'HOURLY', null] },
        disclosed: { type: 'boolean', description: 'Whether the job page shows it' },
      },
    },
    openings: { type: ['integer', 'null'] },
    reference: { type: ['string', 'null'], description: 'Your own reference code' },
    role: { type: ['string', 'null'] },
    summary: { type: ['string', 'null'] },
    keyTechnicalSkills: { type: ['string', 'null'], description: 'HTML, as the job page shows it' },
    preferredSkillsText: {
      type: ['string', 'null'],
      description: 'HTML, as the job page shows it',
    },
    benefits: {
      type: 'array',
      description: "What the job offers: catalogue items by key, the company's own as custom",
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' },
          name: { type: 'string' },
          group: { type: ['string', 'null'] },
          note: { type: ['string', 'null'] },
        },
      },
    },
    confidential: { type: 'boolean' },
    origin: {
      type: 'string',
      enum: ['NATIVE', 'EXTERNAL'],
      description: 'NATIVE: posted on Hire Adda; EXTERNAL: listed from your careers site or ATS',
    },
    postedAt: dateTime('When it went live; null for a draft or one waiting for review'),
    expiresAt: dateTime('When it stops being live'),
    applicationDeadline: dateTime('The last day to apply'),
    closedAt: dateTime('When it was closed'),
    closedReason: { type: ['string', 'null'] },
    createdAt: dateTime('', false),
    updatedAt: dateTime('Lists are ordered by this, newest first', false),
    url: {
      type: ['string', 'null'],
      format: 'uri',
      description: 'Its public page, while it is open and listed; else null',
    },
    dashboardUrl: { type: 'string', format: 'uri', description: 'The job in your dashboard' },
  },
};

/** An application without its job and candidate (serializeApplication) */
export const APPLICATION_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    status: { type: 'string', enum: APPLICATION_STATUS_VALUES },
    previousStatus: {
      type: ['string', 'null'],
      description: 'Only in a webhook message about a status change; null here',
    },
    source: {
      type: 'string',
      description:
        'CANDIDATE when the candidate applied; else where it came from (e.g. the CV database)',
    },
    appliedAt: dateTime('', false),
    updatedAt: dateTime('', false),
    rejectionReason: { type: ['string', 'null'] },
    dashboardUrl: { type: 'string', format: 'uri' },
  },
};

/** A candidate as the company may see them (serializeCandidate) */
export const CANDIDATE_SCHEMA: JsonSchema = {
  type: ['object', 'null'],
  description:
    'Null while your company may not open this candidate. Contact details and the CV only once you may see them (they applied to your job, you unlocked them, Assisted Hiring delivered them, or your plan includes them); an anonymous candidate shows a stand-in name and no company, contact or CV.',
  properties: {
    id: { type: 'string' },
    name: { type: ['string', 'null'] },
    anonymous: { type: 'boolean', description: 'Present (true) only for an anonymous candidate' },
    headline: { type: ['string', 'null'] },
    currentRole: { type: ['string', 'null'] },
    currentCompany: { type: ['string', 'null'] },
    location: { type: ['string', 'null'] },
    experienceYears: { type: ['number', 'null'] },
    skills: { type: 'array', items: { type: 'string' }, maxItems: 30 },
    contact: {
      type: ['object', 'null'],
      properties: {
        email: { type: ['string', 'null'] },
        phone: { type: ['string', 'null'] },
      },
    },
    cv: { oneOf: [{ $ref: '#/components/schemas/CvLink' }, { type: 'null' }] },
    profileUrl: { type: 'string', format: 'uri', description: 'The candidate in your dashboard' },
  },
};

const CV_LINK_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['url', 'expiresAt'],
  properties: {
    url: {
      type: 'string',
      format: 'uri',
      description:
        'GET it for the CV, with your company footer on it. No key needed until it expires.',
    },
    expiresAt: { type: 'string', format: 'date-time' },
  },
};

const ME_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    company: {
      type: ['object', 'null'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        slug: { type: ['string', 'null'] },
        isVerified: { type: 'boolean' },
      },
    },
    key: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        prefix: {
          type: 'string',
          description: 'The first characters of the key, to tell keys apart',
        },
        scopes: { type: 'array', items: { type: 'string', enum: [...API_KEY_SCOPES] } },
        usableScopes: {
          type: 'array',
          items: { type: 'string', enum: [...API_KEY_SCOPES] },
          description: "The scopes it can use now: those its maker's role still covers",
        },
        createdAt: { type: 'string', format: 'date-time' },
        expiresAt: { type: ['string', 'null'], format: 'date-time' },
      },
    },
  },
};

const ok = (data: JsonSchema, list = false): JsonSchema => ({
  type: 'object',
  required: list ? ['success', 'data', 'nextCursor'] : ['success', 'data'],
  properties: {
    success: { const: true },
    data,
    ...(list
      ? {
          nextCursor: {
            type: ['string', 'null'],
            description: 'Send it as cursor for the next page; null on the last',
          },
        }
      : {}),
  },
});

const rateHeaders = {
  'X-RateLimit-Limit': {
    description:
      "Requests a minute this key may make (set by Hire Adda; 60 unless we've changed it)",
    schema: { type: 'integer' },
  },
  'X-RateLimit-Remaining': {
    description: 'Requests left this minute',
    schema: { type: 'integer' },
  },
};

const answer = (description: string, schema: JsonSchema) => ({
  description,
  headers: rateHeaders,
  content: { 'application/json': { schema } },
});

/** What every keyed operation may answer besides its own 200 */
const KEYED_ERRORS = {
  '400': errorResponse('VALIDATION_ERROR: a parameter or the cursor is not valid'),
  '401': errorResponse('API_KEY_INVALID, API_KEY_REVOKED or API_KEY_EXPIRED: no usable key'),
  '402': errorResponse("PLAN_REQUIRED: the company's plan doesn't include Webhooks & API"),
  '403': errorResponse(
    "API_KEY_SCOPE: the key lacks the scope; API_KEY_MAKER_ACCESS: the person who made it can't read this any more; COMPANY_RESTRICTED or COMPANY_UNAVAILABLE: the company can't use the API now"
  ),
  '429': errorResponse(
    "RATE_LIMITED: past the key's requests a minute, or too many failed keys from your address"
  ),
};

const statusParam = (values: readonly string[]) => ({
  name: 'status',
  in: 'query',
  description: `Only these statuses, comma-separated (any case): ${values.join(', ')}`,
  schema: { type: 'string', maxLength: 500 },
  example: values.slice(0, 2).join(','),
});

const PAGE_PARAMS = [
  {
    name: 'updatedSince',
    in: 'query',
    description: 'Only rows changed at or after this time (ISO 8601), to fetch only what changed',
    schema: { type: 'string', format: 'date-time' },
  },
  {
    name: 'limit',
    in: 'query',
    description: `Rows a page (default ${LIST_LIMIT_DEFAULT})`,
    schema: { type: 'integer', minimum: 1, maximum: LIST_LIMIT_MAX, default: LIST_LIMIT_DEFAULT },
  },
  {
    name: 'cursor',
    in: 'query',
    description: "The last answer's nextCursor, for the next page",
    schema: { type: 'string', maxLength: 200 },
  },
];

const idParam = (what: string) => ({
  name: 'id',
  in: 'path',
  required: true,
  description: `The ${what}'s id`,
  schema: { type: 'string' },
});

/** The OpenAPI 3.1 description of /api/v1/integrations */
export function integrationsOpenApi(): JsonSchema {
  const docs = siteUrl('/developers/api');
  const notFound = errorResponse('NOT_FOUND: no such row in your company');
  return {
    openapi: OPENAPI_VERSION,
    info: {
      title: 'Hire Adda integrations API',
      version: '1.0.0',
      summary: "Read your company's jobs and applications on Hire Adda from your own systems",
      description: [
        "A read-only API for an employer's own systems: its jobs and applications, as its dashboard shows them, in the shape webhook messages use.",
        `Create a key in your dashboard (Settings, Webhooks & API); your plan must include Webhooks & API. Scopes: ${API_KEY_SCOPES.join(', ')}.`,
        `Lists page with a cursor, newest change first; send updatedSince to fetch only what changed. The documentation: ${docs}`,
      ].join('\n\n'),
      contact: {
        name: 'Hire Adda support',
        email: 'support@hireadda.in',
        url: siteUrl('/contact'),
      },
      termsOfService: siteUrl('/terms'),
    },
    externalDocs: { description: 'Integrations API documentation', url: docs },
    servers: [{ url: apiUrl('/api/v1/integrations') }],
    security: KEY_SECURITY,
    tags: [
      { name: 'Key', description: 'The key and its company' },
      { name: 'Jobs', description: 'Scope jobs:read' },
      { name: 'Applications', description: 'Scope applications:read' },
      { name: 'Public', description: 'No key' },
    ],
    paths: {
      '/me': {
        get: {
          operationId: 'getMe',
          tags: ['Key'],
          summary: 'The key, its scopes and its company',
          responses: {
            '200': answer('The key and its company', ok({ $ref: '#/components/schemas/Me' })),
            ...KEYED_ERRORS,
          },
        },
      },
      '/jobs': {
        get: {
          operationId: 'listJobs',
          tags: ['Jobs'],
          summary: "Your company's jobs, newest change first",
          parameters: [statusParam(JOB_STATUSES), ...PAGE_PARAMS],
          responses: {
            '200': answer(
              'A page of jobs',
              ok({ type: 'array', items: { $ref: '#/components/schemas/Job' } }, true)
            ),
            ...KEYED_ERRORS,
          },
        },
      },
      '/jobs/{id}': {
        get: {
          operationId: 'getJob',
          tags: ['Jobs'],
          summary: 'One job',
          parameters: [idParam('job')],
          responses: {
            '200': answer('The job', ok({ $ref: '#/components/schemas/Job' })),
            ...KEYED_ERRORS,
            '404': notFound,
          },
        },
      },
      '/applications': {
        get: {
          operationId: 'listApplications',
          tags: ['Applications'],
          summary: "Applications to your company's jobs, newest change first",
          parameters: [
            {
              name: 'jobId',
              in: 'query',
              description: 'Only applications to this job',
              schema: { type: 'string', maxLength: 64 },
            },
            statusParam(APPLICATION_STATUSES),
            ...PAGE_PARAMS,
          ],
          responses: {
            '200': answer(
              'A page of applications, each with its job and candidate',
              ok({ type: 'array', items: { $ref: '#/components/schemas/ApplicationItem' } }, true)
            ),
            ...KEYED_ERRORS,
          },
        },
      },
      '/applications/{id}': {
        get: {
          operationId: 'getApplication',
          tags: ['Applications'],
          summary: 'One application, with its job and candidate',
          parameters: [idParam('application')],
          responses: {
            '200': answer('The application', ok({ $ref: '#/components/schemas/ApplicationItem' })),
            ...KEYED_ERRORS,
            '404': notFound,
          },
        },
      },
      '/applications/{id}/cv': {
        get: {
          operationId: 'getApplicationCv',
          tags: ['Applications'],
          summary: "A 5-minute download link to the application's CV",
          description:
            "The link leads to our API, which sends the CV with your company footer and reference on it. Only once your company may see the candidate's contact details.",
          parameters: [idParam('application')],
          responses: {
            '200': answer('The link', ok({ $ref: '#/components/schemas/CvLink' })),
            ...KEYED_ERRORS,
            '403': errorResponse('CV_LOCKED: unlock this candidate first; or another 403 above'),
            '404': errorResponse('NOT_FOUND or NO_CV: no such application, or no CV'),
          },
        },
      },
      '/cv/{token}': {
        get: {
          operationId: 'downloadCv',
          tags: ['Public'],
          summary: 'The CV behind a link from a webhook message or /applications/{id}/cv',
          security: [],
          parameters: [
            {
              name: 'token',
              in: 'path',
              required: true,
              description: 'The signed token in the link (use the link as given)',
              schema: { type: 'string' },
            },
          ],
          responses: {
            '200': {
              description: 'The CV file, with your company footer and reference on it',
              headers: {
                'X-CV-Reference': {
                  description: 'The reference stamped on this copy',
                  schema: { type: 'string' },
                },
              },
              content: {
                'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
              },
            },
            '402': errorResponse(
              "PLAN_REQUIRED: the company's plan no longer includes Webhooks & API"
            ),
            '404': errorResponse(
              'NOT_FOUND: not a link of ours, or the candidate is no longer available'
            ),
            '410': errorResponse('LINK_EXPIRED: fetch the application again for a new link'),
            '429': errorResponse('Too many downloads from your address'),
          },
        },
      },
      '/catalog': {
        get: {
          operationId: 'getWebhookCatalog',
          tags: ['Public'],
          summary: 'Every webhook event, with a sample message each',
          security: [],
          responses: {
            '200': {
              description: 'The events',
              content: {
                'application/json': {
                  schema: ok({ description: 'The webhook events and their sample messages' }),
                },
              },
            },
          },
        },
      },
      '/openapi.json': {
        get: {
          operationId: 'getOpenApi',
          tags: ['Public'],
          summary: 'This description',
          security: [],
          responses: {
            '200': {
              description: 'OpenAPI 3.1',
              content: {
                'application/vnd.oai.openapi+json;version=3.1': { schema: { type: 'object' } },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: keySecuritySchemes(
        'ha_live_',
        'Make one in your dashboard: Settings, Webhooks & API.'
      ),
      schemas: {
        Error: ERROR_SCHEMA,
        Me: ME_SCHEMA,
        Job: JOB_SCHEMA,
        Application: APPLICATION_SCHEMA,
        Candidate: CANDIDATE_SCHEMA,
        CvLink: CV_LINK_SCHEMA,
        ApplicationItem: {
          type: 'object',
          required: ['application', 'job', 'candidate'],
          properties: {
            application: { $ref: '#/components/schemas/Application' },
            job: { $ref: '#/components/schemas/Job' },
            candidate: { $ref: '#/components/schemas/Candidate' },
          },
        },
      },
    },
  };
}
