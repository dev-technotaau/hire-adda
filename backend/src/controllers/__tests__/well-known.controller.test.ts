/**
 * The API host's /.well-known/api-catalog (controllers/well-known.controller.ts,
 * 8 Dec 2026): it sends a client to the website's API catalog (RFC 9727
 * section 5.1), for GET and HEAD, readable by anyone's tools.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../config/env', () => ({
  env: { NEXT_PUBLIC_APP_URL: 'https://hireadda.in/' },
}));

import { apiCatalogRedirect } from '../well-known.controller';

const app = express();
app.get('/.well-known/api-catalog', apiCatalogRedirect);

it.each(['get', 'head'] as const)('sends a %s to the website’s catalog', async (method) => {
  const res = await request(app)[method]('/.well-known/api-catalog');
  expect(res.status).toBe(308);
  expect(res.headers.location).toBe('https://hireadda.in/.well-known/api-catalog');
  expect(res.headers['access-control-allow-origin']).toBe('*');
  expect(res.headers['cache-control']).toBe('public, max-age=3600');
});
