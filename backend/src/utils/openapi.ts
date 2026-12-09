/**
 * What the OpenAPI 3.1 descriptions of our keyed APIs share (9 Dec 2026): the
 * integrations API (services/webhooks/openapi.ts) and the partner push API
 * (ingest/push-openapi.ts). Request bodies come straight from the zod schemas
 * the routes validate with (`jsonSchemaOf`), so a description can't accept
 * what the API refuses or miss a field it takes. The website's API catalog
 * (RFC 9727) names both as service-desc.
 */
import { z } from 'zod';

export const OPENAPI_VERSION = '3.1.0';

/** Where the two descriptions are served (no key needed) */
export const INTEGRATIONS_OPENAPI_PATH = '/api/v1/integrations/openapi.json';
export const PARTNER_OPENAPI_PATH = '/api/v1/partner/openapi.json';

/** The media type RFC 9727's examples give an OpenAPI 3.1 description */
export const OPENAPI_MEDIA_TYPE = 'application/vnd.oai.openapi+json;version=3.1';

export type JsonSchema = Record<string, unknown>;

/**
 * A zod schema as JSON Schema 2020-12 (OpenAPI 3.1's dialect), as a client
 * sends it: fields with a default are optional. Without its own `$schema`, as
 * the document states the dialect once. Refinements a schema can't express
 * (a cross-field rule) are left to the description's prose.
 */
export function jsonSchemaOf(schema: z.ZodType): JsonSchema {
  const out = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io: 'input',
    unrepresentable: 'any',
  }) as JsonSchema;
  delete out.$schema;
  return out;
}

/** How our error answers look (middleware/error.ts, production) */
export const ERROR_SCHEMA: JsonSchema = {
  type: 'object',
  required: ['success', 'error'],
  properties: {
    success: { const: false },
    error: {
      type: 'object',
      required: ['message'],
      properties: {
        message: { type: 'string', description: 'What went wrong, for a person to read' },
        code: { type: 'string', description: 'A stable code to act on, e.g. VALIDATION_ERROR' },
        details: { description: 'Field problems, for a validation error' },
        requestId: { type: 'string', description: 'Quote it when asking us about a request' },
      },
    },
  },
};

/** An error answer, its codes named */
export function errorResponse(description: string): JsonSchema {
  return {
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  };
}

/** The two ways a key may be sent (Authorization: Bearer, or X-API-Key) */
export function keySecuritySchemes(prefix: string, where: string): JsonSchema {
  return {
    bearerKey: {
      type: 'http',
      scheme: 'bearer',
      description: `The key (it starts with "${prefix}") as "Authorization: Bearer ${prefix}…". ${where}`,
    },
    apiKeyHeader: {
      type: 'apiKey',
      in: 'header',
      name: 'X-API-Key',
      description: `The same key in an X-API-Key header, for a client that can't set Authorization. ${where}`,
    },
  };
}

/** Either scheme works */
export const KEY_SECURITY = [{ bearerKey: [] }, { apiKeyHeader: [] }];

/**
 * The answer to GET …/openapi.json: readable by anyone's tools, kept an hour.
 * The type exactly as RFC 9727 gives it (JSON is UTF-8 by definition): the
 * body goes out as bytes, so Express doesn't add a charset of its own.
 */
export const OPENAPI_HEADERS: Record<string, string> = {
  'Content-Type': OPENAPI_MEDIA_TYPE,
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=3600',
  'X-Content-Type-Options': 'nosniff',
};
