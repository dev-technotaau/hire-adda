/**
 * The partner push API described for machines (9 Dec 2026): an OpenAPI 3.1
 * document at GET /api/v1/partner/openapi.json, which the website's API
 * catalog (frontend lib/api-catalog.ts, RFC 9727) names as this API's
 * service-desc. People read /employers/feeds.
 *
 * The request body is the zod schema the route validates with
 * (inbound-schema.ts pushBatchSchema), so the description takes exactly the
 * fields the API takes. The answers follow push.ts and items.ts.
 */
import { pushBatchSchema } from './inbound-schema';
import { apiUrl, siteUrl } from '../services/webhooks/links';
import {
  ERROR_SCHEMA,
  KEY_SECURITY,
  OPENAPI_VERSION,
  errorResponse,
  jsonSchemaOf,
  keySecuritySchemes,
  type JsonSchema,
} from '../utils/openapi';

/** The most jobs and close ids a batch takes, and the most ids a state check reads */
export const PUSH_LIMITS = { jobs: 500, close: 5000, ids: 500, bodyBytes: '5 MB' } as const;

/** A job's state on Hire Adda (Prisma ExternalJobState) */
const JOB_STATES = [
  'STAGED',
  'QUARANTINED',
  'HELD',
  'REJECTED',
  'ACTIVE',
  'HIDDEN_TEMP',
  'DUPLICATE',
  'SUPPRESSED',
  'CLOSED',
  'PURGED',
];

/** A run's status (Prisma IngestRunStatus) */
const RUN_STATUSES = [
  'QUEUED',
  'RUNNING',
  'SUCCEEDED',
  'PARTIAL',
  'SUSPECT',
  'FAILED',
  'CANCELLED',
  'ABORTED',
];

const ok = (data: JsonSchema): JsonSchema => ({
  type: 'object',
  required: ['success', 'data'],
  properties: { success: { const: true }, data },
});

/** What every operation may answer besides its own */
const KEY_ERRORS = {
  '401': errorResponse('PUSH_KEY_INVALID: no key, or not one of ours'),
  '403': errorResponse(
    "PUSH_KEY_INVALID: not a push key; PUSH_SOURCE_INACTIVE: the feed isn't switched on; PUSH_IP_DENIED: this address isn't on the feed's allow-list"
  ),
  '429': errorResponse(
    "PUSH_RATE_LIMIT: past the feed's requests a minute (60 unless agreed otherwise); or too many failed keys from your address"
  ),
};

/** The OpenAPI 3.1 description of /api/v1/partner */
export function partnerOpenApi(): JsonSchema {
  const docs = siteUrl('/employers/feeds');
  return {
    openapi: OPENAPI_VERSION,
    info: {
      title: 'Hire Adda partner push API',
      version: '1.0.0',
      summary: 'Send your open jobs to Hire Adda, and see what became of them',
      description: [
        "Partners (an employer's applicant tracking system, a job board or an agency) push jobs to Hire Adda in batches: add or update jobs, close them, or send every open job in a full sync.",
        `A key is set up with us (it starts with "ha_push_"); a feed may also be limited to a list of addresses. The same job id updates the same job. Each job's field names follow schema.org JobPosting where one exists. The documentation: ${docs}`,
        'Send an Idempotency-Key with a batch to retry it safely: a retry within a day gets the first answer again.',
      ].join('\n\n'),
      contact: {
        name: 'Hire Adda support',
        email: 'support@hireadda.in',
        url: siteUrl('/contact'),
      },
      termsOfService: siteUrl('/terms'),
    },
    externalDocs: { description: 'Job feeds and the push API', url: docs },
    servers: [{ url: apiUrl('/api/v1/partner') }],
    security: KEY_SECURITY,
    paths: {
      '/ping': {
        get: {
          operationId: 'ping',
          summary: 'Check a key: nothing else happens',
          responses: {
            '200': {
              description: 'The key works',
              content: {
                'application/json': {
                  schema: ok({
                    type: 'object',
                    properties: {
                      source: { type: 'string', description: 'Your feed on Hire Adda' },
                      time: { type: 'string', format: 'date-time' },
                    },
                  }),
                },
              },
            },
            ...KEY_ERRORS,
          },
        },
      },
      '/jobs': {
        post: {
          operationId: 'pushJobs',
          summary: 'Add, update and close jobs',
          description: `mode "upsert" adds or updates the jobs sent; "full-sync" says they are every open job, and the rest close. Up to ${PUSH_LIMITS.jobs} jobs and ${PUSH_LIMITS.close} close ids a batch, ${PUSH_LIMITS.bodyBytes} at most. A batch must send jobs, close ids, or both (a full sync may send none). A full sync that would close more than half of your live jobs is refused unless confirmMassClose is true.`,
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              description:
                'Any unique string (up to 200 characters): a retry with it gets the first answer',
              schema: { type: 'string', maxLength: 200 },
            },
          ],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/PushBatch' } } },
          },
          responses: {
            '200': {
              description: 'The batch was read: what was accepted, rejected and closed',
              headers: {
                'Idempotent-Replayed': {
                  description:
                    'true when this is the stored answer to an earlier request with the same Idempotency-Key',
                  schema: { type: 'string', enum: ['true'] },
                },
              },
              content: {
                'application/json': { schema: ok({ $ref: '#/components/schemas/PushResult' }) },
              },
            },
            '400': errorResponse(
              'VALIDATION_ERROR: the batch breaks the schema (details names each field, at most 100)'
            ),
            ...KEY_ERRORS,
            '409': errorResponse(
              'PUSH_IN_PROGRESS: a request with this Idempotency-Key is still being processed'
            ),
            '413': errorResponse(`The body is larger than ${PUSH_LIMITS.bodyBytes}`),
            '422': errorResponse(
              'PUSH_MASS_CLOSE: a full sync that would close more than half of your live jobs'
            ),
            '503': errorResponse(
              'INGEST_OFF: taking jobs is paused just now; retry later (Retry-After)'
            ),
          },
        },
        get: {
          operationId: 'getJobStates',
          summary: 'Your jobs and their state on Hire Adda',
          parameters: [
            {
              name: 'ids',
              in: 'query',
              required: true,
              description: `Your job ids, comma-separated (up to ${PUSH_LIMITS.ids} are read)`,
              schema: { type: 'string' },
              example: 'job-1,job-2',
            },
          ],
          responses: {
            '200': {
              description: 'The jobs found (an id never sent is left out)',
              content: {
                'application/json': {
                  schema: ok({ type: 'array', items: { $ref: '#/components/schemas/JobState' } }),
                },
              },
            },
            '400': errorResponse('VALIDATION_ERROR: no ids'),
            ...KEY_ERRORS,
          },
        },
      },
      '/jobs/runs/{runId}': {
        get: {
          operationId: 'getRun',
          summary: "A batch's outcome, for polling after a large one",
          parameters: [
            {
              name: 'runId',
              in: 'path',
              required: true,
              description: "runId from the batch's answer",
              schema: { type: 'string', format: 'uuid' },
            },
          ],
          responses: {
            '200': {
              description: 'The run, its counts and its issues',
              content: { 'application/json': { schema: ok({ $ref: '#/components/schemas/Run' }) } },
            },
            '400': errorResponse('VALIDATION_ERROR: not a run id'),
            ...KEY_ERRORS,
            '404': errorResponse('NOT_FOUND: no such run of your feed'),
          },
        },
      },
      '/openapi.json': {
        get: {
          operationId: 'getOpenApi',
          summary: 'This description (no key)',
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
        'ha_push_',
        'We set it up with you: see the documentation.'
      ),
      schemas: {
        Error: ERROR_SCHEMA,
        PushBatch: jsonSchemaOf(pushBatchSchema),
        PushResult: {
          type: 'object',
          required: ['runId', 'accepted', 'rejected', 'closed'],
          properties: {
            runId: {
              type: 'string',
              format: 'uuid',
              description: 'Poll /jobs/runs/{runId} for the outcome',
            },
            accepted: { type: 'integer', description: 'Jobs taken in' },
            rejected: {
              type: 'array',
              description: 'Jobs left out, each with why',
              items: {
                type: 'object',
                properties: {
                  externalId: { type: 'string', description: 'Your job id' },
                  code: { type: 'string' },
                  message: { type: 'string' },
                },
              },
            },
            closed: { type: 'integer', description: 'Jobs closed' },
          },
        },
        JobState: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Your job id' },
            state: { type: 'string', enum: JOB_STATES, description: 'ACTIVE: live on Hire Adda' },
            rejectCode: { type: ['string', 'null'], description: 'Why it was left out, if it was' },
            lastSeenAt: {
              type: 'string',
              format: 'date-time',
              description: 'When a batch last named it',
            },
            url: {
              type: ['string', 'null'],
              description: 'Its path on hireadda.in while it is live, e.g. /jobs/…; else null',
            },
          },
        },
        Run: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            status: { type: 'string', enum: RUN_STATUSES },
            startedAt: { type: 'string', format: 'date-time' },
            finishedAt: { type: ['string', 'null'], format: 'date-time' },
            fetched: { type: 'integer' },
            created: { type: 'integer' },
            updated: { type: 'integer' },
            unchanged: { type: 'integer' },
            published: { type: 'integer' },
            staged: { type: 'integer' },
            rejected: { type: 'integer' },
            closed: { type: 'integer' },
            rejectCounts: {
              type: ['object', 'null'],
              additionalProperties: { type: 'integer' },
              description: 'Every reason a job was left out, counted',
            },
            issues: {
              type: 'array',
              maxItems: 1000,
              items: {
                type: 'object',
                properties: {
                  externalId: { type: ['string', 'null'] },
                  code: { type: 'string' },
                  message: { type: 'string' },
                  severity: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  };
}
