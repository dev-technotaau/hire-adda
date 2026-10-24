import { z } from 'zod';
import type { FetchContext } from '../connectors/types';
import { FetchError } from '../connectors/types';

/**
 * Authentication for generic mediums: none, a header, a bearer token, basic
 * auth, a query parameter, or OAuth 2.0 client credentials. The kind and the
 * non-secret names live in the source's config; the secrets live encrypted
 * in its credentials and reach the connector decrypted for the run only.
 */

export const authConfigSchema = z
  .object({
    type: z.enum(['none', 'header', 'bearer', 'basic', 'query', 'oauth2']).default('none'),
    headerName: z.string().trim().max(100).optional(),
    queryParam: z.string().trim().max(100).optional(),
    tokenUrl: z.string().url().optional(),
    scope: z.string().max(500).optional(),
  })
  .default({ type: 'none' });

export type AuthConfig = z.infer<typeof authConfigSchema>;

/** The credential fields each auth type needs, for the console. */
export const AUTH_CREDENTIAL_FIELDS = [
  { key: 'headerValue', label: 'Header value', secret: true },
  { key: 'token', label: 'Bearer token', secret: true },
  { key: 'username', label: 'Username', secret: false },
  { key: 'password', label: 'Password', secret: true },
  { key: 'apiKey', label: 'API key (query parameter)', secret: true },
  { key: 'clientId', label: 'OAuth client id', secret: false },
  { key: 'clientSecret', label: 'OAuth client secret', secret: true },
];

const tokenCache = new Map<string, { token: string; until: number }>();

export interface AuthParts {
  headers: Record<string, string>;
  query: Record<string, string>;
}

/** Headers and query parameters for one request under the source's auth. */
export async function authParts(
  ctx: FetchContext,
  auth: AuthConfig | undefined
): Promise<AuthParts> {
  const creds = ctx.info.credentials ?? {};
  const out: AuthParts = { headers: {}, query: {} };
  switch (auth?.type ?? 'none') {
    case 'header':
      if (!auth?.headerName || !creds.headerValue) {
        throw new FetchError('Header auth needs a header name and value', 'config');
      }
      out.headers[auth.headerName] = creds.headerValue;
      break;
    case 'bearer':
      if (!creds.token) throw new FetchError('Bearer auth needs a token', 'config');
      out.headers.Authorization = `Bearer ${creds.token}`;
      break;
    case 'basic':
      if (!creds.username) throw new FetchError('Basic auth needs a username', 'config');
      out.headers.Authorization = `Basic ${Buffer.from(`${creds.username}:${creds.password ?? ''}`).toString('base64')}`;
      break;
    case 'query':
      if (!auth?.queryParam || !creds.apiKey) {
        throw new FetchError('Query auth needs a parameter name and key', 'config');
      }
      out.query[auth.queryParam] = creds.apiKey;
      break;
    case 'oauth2': {
      if (!auth?.tokenUrl || !creds.clientId || !creds.clientSecret) {
        throw new FetchError('OAuth needs a token URL, client id and secret', 'config');
      }
      const cacheKey = `${ctx.info.sourceId}:${auth.tokenUrl}`;
      const cached = tokenCache.get(cacheKey);
      if (cached && cached.until > Date.now() + 60_000) {
        out.headers.Authorization = `Bearer ${cached.token}`;
        break;
      }
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        ...(auth.scope ? { scope: auth.scope } : {}),
      }).toString();
      const res = await ctx.http.request(auth.tokenUrl, {
        method: 'POST',
        accept: 'application/json',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        retries: 1,
      });
      if (res.outcome !== 'ok') {
        throw new FetchError(
          `OAuth token request failed (${res.status || res.outcome})`,
          res.outcome,
          res.status
        );
      }
      let parsed: { access_token?: string; expires_in?: number } = {};
      try {
        parsed = JSON.parse(res.body);
      } catch {
        throw new FetchError('OAuth token response is not JSON', 'parse_error');
      }
      if (!parsed.access_token) {
        throw new FetchError('OAuth token response has no access_token', 'parse_error');
      }
      tokenCache.set(cacheKey, {
        token: parsed.access_token,
        until: Date.now() + Math.max(60, parsed.expires_in ?? 3600) * 1000,
      });
      out.headers.Authorization = `Bearer ${parsed.access_token}`;
      break;
    }
    default:
      break;
  }
  return out;
}

/** Add query parameters to a URL. */
export function withQuery(url: string, query: Record<string, string>): string {
  if (Object.keys(query).length === 0) return url;
  const u = new URL(url);
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return u.toString();
}
