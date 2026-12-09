/**
 * The integrations API's OpenAPI description (services/webhooks/openapi.ts,
 * 9 Dec 2026): a valid 3.1 document for every route, its lists and statuses
 * from the API's own, and response schemas that name exactly what the
 * serializers write (payloads.ts), so the two can't drift apart.
 */
jest.mock('../../../config/env', () => ({
  env: {
    FRONTEND_URL: 'https://hireadda.in',
    EMAIL_TRACKING_BASE_URL: 'https://api.hireadda.in',
    NEXT_PUBLIC_APP_URL: 'https://hireadda.in',
    JWT_SECRET: 'test-secret-for-links',
  },
}));
jest.mock('../../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../../../config/redis', () => ({ __esModule: true, default: {}, redis: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { APPLICATION_SCHEMA, CANDIDATE_SCHEMA, integrationsOpenApi, JOB_SCHEMA } from '../openapi';
import { serializeApplication, serializeCandidate, serializeJob, type JobRow } from '../payloads';
import {
  APPLICATION_STATUSES,
  JOB_STATUSES,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
} from '../public-api';
import { API_KEY_SCOPES } from '../api-keys';

type Doc = {
  openapi: string;
  servers: Array<{ url: string }>;
  paths: Record<
    string,
    Record<
      string,
      {
        operationId: string;
        responses: Record<string, unknown>;
        security?: unknown[];
        parameters?: Array<{ name: string; schema: Record<string, unknown>; description?: string }>;
      }
    >
  >;
  components: { securitySchemes: Record<string, unknown>; schemas: Record<string, unknown> };
};

const doc = integrationsOpenApi() as unknown as Doc;
const keys = (schema: Record<string, unknown>) =>
  Object.keys(schema.properties as Record<string, unknown>).sort();

const JOB: JobRow = {
  id: 'job-1',
  companyId: 'co-1',
  title: 'Sales Executive',
  status: 'OPEN',
  type: 'FULL_TIME',
  workMode: 'ON_SITE',
  location: 'Pune',
  additionalLocations: ['Mumbai'],
  experienceMin: 1,
  experienceMax: 3,
  salaryMin: null,
  salaryMax: null,
  currency: 'INR',
  salaryType: 'ANNUAL',
  salaryDisclosed: true,
  numberOfOpenings: 2,
  referenceCode: null,
  isConfidential: false,
  publishedAt: new Date('2026-12-01T00:00:00Z'),
  expiresAt: null,
  applicationDeadline: null,
  closedAt: null,
  closedReason: null,
  slug: 'sales-executive-acme-pune-abcd1234',
  publicSearchable: true,
  origin: 'NATIVE',
  createdAt: new Date('2026-11-30T00:00:00Z'),
  updatedAt: new Date('2026-12-02T00:00:00Z'),
  role: null,
  summary: null,
  keyTechnicalSkills: null,
  preferredSkillsText: null,
  benefitItems: [],
  jobPerks: [],
  accommodationProvided: null,
  relocationAssistance: null,
} as unknown as JobRow;

it('is an OpenAPI 3.1 document of the API on its own host', () => {
  expect(doc.openapi).toBe('3.1.0');
  expect(doc.servers).toEqual([{ url: 'https://api.hireadda.in/api/v1/integrations' }]);
  expect(Object.keys(doc.components.securitySchemes).sort()).toEqual(['apiKeyHeader', 'bearerKey']);
});

it('describes every route, each with an operation id and a 200', () => {
  expect(Object.keys(doc.paths).sort()).toEqual(
    [
      '/applications',
      '/applications/{id}',
      '/applications/{id}/cv',
      '/catalog',
      '/cv/{token}',
      '/jobs',
      '/jobs/{id}',
      '/me',
      '/openapi.json',
    ].sort()
  );
  const ids = new Set<string>();
  for (const ops of Object.values(doc.paths)) {
    for (const op of Object.values(ops)) {
      expect(op.operationId).toBeTruthy();
      ids.add(op.operationId);
      expect(op.responses['200']).toBeDefined();
    }
  }
  expect(ids.size).toBe(9);
  // The routes that need no key say so
  for (const path of ['/catalog', '/cv/{token}', '/openapi.json']) {
    expect(doc.paths[path].get.security).toEqual([]);
  }
});

it('filters and pages as the API does', () => {
  const jobsParams = doc.paths['/jobs'].get.parameters ?? [];
  const status = jobsParams.find((p) => p.name === 'status');
  for (const s of JOB_STATUSES) expect(status?.description).toContain(s);
  const limit = jobsParams.find((p) => p.name === 'limit');
  expect(limit?.schema).toMatchObject({ maximum: LIST_LIMIT_MAX, default: LIST_LIMIT_DEFAULT });
  const appStatus = (doc.paths['/applications'].get.parameters ?? []).find(
    (p) => p.name === 'status'
  );
  for (const s of APPLICATION_STATUSES) expect(appStatus?.description).toContain(s);
  expect(JSON.stringify(doc)).toContain(API_KEY_SCOPES.join(', '));
});

it('names exactly the fields a job, an application and a candidate are written with', () => {
  expect(keys(JOB_SCHEMA)).toEqual(Object.keys(serializeJob(JOB)).sort());
  const app = serializeApplication({
    id: 'app-1',
    status: 'APPLIED',
    source: null,
    appliedAt: new Date(),
    updatedAt: new Date(),
    rejectionReason: null,
  } as never);
  expect(keys(APPLICATION_SCHEMA)).toEqual(Object.keys(app).sort());

  const candidate = {
    id: 'cand-1',
    userId: 'user-1',
    headline: null,
    currentRole: null,
    currentCompany: null,
    currentLocation: null,
    experienceYears: 2,
    skills: ['Sales'],
    phone: null,
    resume: null,
    user: { firstName: 'A', lastName: 'B', email: 'a@example.com', mobileNumber: null },
  };
  const open = { open: new Set(['user-1']), contact: new Set(['user-1']) };
  const seen = serializeCandidate(candidate as never, open, null) as Record<string, unknown>;
  const anonymous = serializeCandidate(
    candidate as never,
    { ...open, anonymous: new Map([['user-1', 'Candidate 1']]) },
    null
  ) as Record<string, unknown>;
  const written = new Set([...Object.keys(seen), ...Object.keys(anonymous)]);
  expect(keys(CANDIDATE_SCHEMA)).toEqual([...written].sort());
});
