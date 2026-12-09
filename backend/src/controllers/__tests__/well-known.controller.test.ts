/**
 * The API host's machine files (controllers/well-known.controller.ts):
 * - /.well-known/api-catalog sends a client to the website's API catalog
 *   (RFC 9727 section 5.1), for GET and HEAD, readable by anyone's tools;
 * - /.well-known/security.txt and /security.txt send it to the website's one
 *   security.txt, which lists this host among its Canonical URIs (9 Dec 2026);
 * - /robots.txt keeps crawlers off but for the machine files (9 Dec 2026);
 * - the two OpenAPI descriptions, readable by anyone's tools.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../config/env', () => ({
  env: { NEXT_PUBLIC_APP_URL: 'https://hireadda.in/' },
}));
jest.mock('../../services/webhooks/openapi', () => ({
  integrationsOpenApi: () => ({ openapi: '3.1.0', info: { title: 'integrations' } }),
}));
jest.mock('../../ingest/push-openapi', () => ({
  partnerOpenApi: () => ({ openapi: '3.1.0', info: { title: 'partner' } }),
}));

import {
  apiCatalogRedirect,
  integrationsOpenApiDoc,
  partnerOpenApiDoc,
  robotsTxt,
  securityTxtRedirect,
} from '../well-known.controller';

const app = express();
app.get('/.well-known/api-catalog', apiCatalogRedirect);
app.get(['/.well-known/security.txt', '/security.txt'], securityTxtRedirect);
app.get('/robots.txt', robotsTxt);
app.get('/api/v1/integrations/openapi.json', integrationsOpenApiDoc);
app.get('/api/v1/partner/openapi.json', partnerOpenApiDoc);

it.each(['get', 'head'] as const)('sends a %s to the website’s catalog', async (method) => {
  const res = await request(app)[method]('/.well-known/api-catalog');
  expect(res.status).toBe(308);
  expect(res.headers.location).toBe('https://hireadda.in/.well-known/api-catalog');
  expect(res.headers['access-control-allow-origin']).toBe('*');
  expect(res.headers['cache-control']).toBe('public, max-age=3600');
});

it.each(['/.well-known/security.txt', '/security.txt'])(
  'sends %s to the website’s security.txt',
  async (path) => {
    const res = await request(app).get(path);
    expect(res.status).toBe(308);
    expect(res.headers.location).toBe('https://hireadda.in/.well-known/security.txt');
  }
);

it('keeps crawlers off the API but for its machine files', async () => {
  const res = await request(app).get('/robots.txt');
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
  const rules = res.text.split('\n').filter((l) => /^(User-agent|Allow|Disallow):/.test(l));
  expect(rules).toEqual([
    'User-agent: *',
    'Allow: /.well-known/',
    'Allow: /api/v1/integrations/openapi.json',
    'Allow: /api/v1/partner/openapi.json',
    'Disallow: /',
  ]);
  expect(res.text).toContain('https://hireadda.in/.well-known/api-catalog');
});

it.each([
  ['/api/v1/integrations/openapi.json', 'integrations'],
  ['/api/v1/partner/openapi.json', 'partner'],
])('serves %s as OpenAPI 3.1, readable by anyone', async (path, title) => {
  const res = await request(app).get(path);
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toBe('application/vnd.oai.openapi+json;version=3.1');
  expect(res.headers['access-control-allow-origin']).toBe('*');
  expect(res.headers['cache-control']).toBe('public, max-age=3600');
  expect(JSON.parse(res.text)).toEqual({ openapi: '3.1.0', info: { title } });
});
