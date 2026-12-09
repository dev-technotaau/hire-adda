/**
 * The partner push API's OpenAPI description (ingest/push-openapi.ts, 9 Dec
 * 2026): its request body is the zod schema the route validates with, so its
 * limits and required fields are the API's own.
 */
jest.mock('../../config/env', () => ({
  env: {
    FRONTEND_URL: 'https://hireadda.in',
    EMAIL_TRACKING_BASE_URL: 'https://api.hireadda.in',
    NEXT_PUBLIC_APP_URL: 'https://hireadda.in',
    JWT_SECRET: 'test-secret-for-links',
  },
}));

import { partnerOpenApi, PUSH_LIMITS } from '../push-openapi';

type Schema = Record<string, unknown> & {
  properties?: Record<string, Schema>;
  items?: Schema;
  required?: string[];
};

const doc = partnerOpenApi() as unknown as {
  openapi: string;
  servers: Array<{ url: string }>;
  paths: Record<
    string,
    Record<
      string,
      { operationId: string; responses: Record<string, unknown>; security?: unknown[] }
    >
  >;
  components: { schemas: Record<string, Schema> };
};

it('is an OpenAPI 3.1 document of the API on its own host', () => {
  expect(doc.openapi).toBe('3.1.0');
  expect(doc.servers).toEqual([{ url: 'https://api.hireadda.in/api/v1/partner' }]);
  expect(Object.keys(doc.paths).sort()).toEqual(
    ['/jobs', '/jobs/runs/{runId}', '/openapi.json', '/ping'].sort()
  );
  expect(Object.keys(doc.paths['/jobs']).sort()).toEqual(['get', 'post']);
  expect(doc.paths['/openapi.json'].get.security).toEqual([]);
  for (const ops of Object.values(doc.paths)) {
    for (const op of Object.values(ops)) expect(op.responses['200']).toBeDefined();
  }
});

it('takes the batch the route validates: its fields, limits and defaults', () => {
  const batch = doc.components.schemas.PushBatch;
  expect(batch.$schema).toBeUndefined();
  expect(batch.additionalProperties).toBe(false);
  const props = batch.properties as Record<string, Schema>;
  expect(Object.keys(props).sort()).toEqual(['close', 'confirmMassClose', 'jobs', 'mode']);
  expect(props.mode.enum).toEqual(['upsert', 'full-sync']);
  expect(props.jobs.maxItems).toBe(PUSH_LIMITS.jobs);
  expect(props.close.maxItems).toBe(PUSH_LIMITS.close);
  // Fields with a default are optional for a client
  expect(batch.required ?? []).toEqual([]);

  const job = props.jobs.items as Schema;
  expect(job.additionalProperties).toBe(false);
  expect([...(job.required ?? [])].sort()).toEqual(
    ['applyUrl', 'company', 'description', 'id', 'title'].sort()
  );
  expect((job.properties as Record<string, Schema>).applyUrl).toMatchObject({ format: 'uri' });
});
