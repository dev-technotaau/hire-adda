import { Client } from '@opensearch-project/opensearch';
import { currentCaller } from '../audit/context';
import { searchLabel } from '../services/query-insights';
import { env } from './env';
import logger from './logger';

// OpenSearch Client (drop-in replacement for Elasticsearch)
const rawClient = new Client({
  node: env.ELASTICSEARCH_URL,
  auth: env.ELASTICSEARCH_USERNAME
    ? {
        username: env.ELASTICSEARCH_USERNAME,
        password: env.ELASTICSEARCH_PASSWORD || '',
      }
    : undefined,
  ssl: env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : { rejectUnauthorized: false },
});

// ─── ES v8+ → OpenSearch request param adapter ─────────────────────────
// ES v8+ flattened body params to top-level: { index, query, size, ... }
// OpenSearch client expects them inside body: { index, body: { query, size, ... } }
// This adapter auto-wraps non-meta params into body so existing code works as-is.

const META_PARAMS = new Set([
  'index',
  'id',
  'type',
  'routing',
  'refresh',
  'timeout',
  'pipeline',
  'scroll',
  'preference',
  'wait_for_active_shards',
  '_source_includes',
  '_source_excludes',
  'scroll_id',
  'expand_wildcards',
  'ignore_unavailable',
  'allow_no_indices',
  'master_timeout',
  'cluster_manager_timeout',
  'wait_for_completion',
  'slices',
  'conflicts',
  'requests_per_second',
  'max_num_segments',
  'only_expunge_deletes',
  'require_alias',
  'if_seq_no',
  'if_primary_term',
  'version',
  'version_type',
  'op_type',
  'format',
  'pretty',
  'human',
  'error_trace',
  'filter_path',
  'flat_settings',
  'include_defaults',
  'body',
]);

function wrapBodyParams(args: any[]): any[] {
  if (!args.length || typeof args[0] !== 'object' || args[0] === null) return args;
  const params = args[0];

  // Already has body — no wrapping needed
  if ('body' in params) return args;

  const meta: Record<string, any> = {};
  const body: Record<string, any> = {};

  for (const [key, value] of Object.entries(params)) {
    if (META_PARAMS.has(key)) {
      meta[key] = value;
    } else {
      body[key] = value;
    }
  }

  // ES v8 .index() uses { document }, OpenSearch uses { body: <doc> }
  if ('document' in body) {
    const doc = body.document;
    return [{ ...meta, body: doc }, ...args.slice(1)];
  }

  // ES v8 .bulk() uses { operations }, OpenSearch uses { body: [...] }
  if ('operations' in body) {
    const ops = body.operations;
    return [{ ...meta, body: ops }, ...args.slice(1)];
  }

  // No body params extracted — pass through unchanged
  if (Object.keys(body).length === 0) return args;

  return [{ ...meta, body }, ...args.slice(1)];
}

// ─── Response unwrapper ─────────────────────────────────────────────────
// The OpenSearch client wraps all responses in { body, statusCode, headers }.
// The Elasticsearch v8+ client returns the body directly.
// This proxy auto-unwraps .body so existing code works without modification.

function unwrapNamespace(ns: any): any {
  return new Proxy(ns, {
    get(target: any, prop: string | symbol) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      return async (...args: any[]) => {
        const res = await val.apply(target, wrapBodyParams(args));
        return res?.body !== undefined ? res.body : res;
      };
    },
  });
}

// ─── Searches named for the Engine tab ─────────────────────────────────
// OpenSearch Query Insights keeps a search's X-Opaque-Id with it (`labels`),
// so /super-admin/search-insights can say what each slow or heavy search was
// and what ran it (16 Nov 2026). Every call below goes out named
// (services/query-insights.ts searchLabel): what from searchAs() (empty for a
// call it doesn't name), who from the audit context (currentCaller: a route,
// job, consumer or "system").

/** The calls that run searches in the engine. */
const SEARCH_METHODS = new Set([
  'search',
  'msearch',
  'count',
  'searchTemplate',
  'msearchTemplate',
  'deleteByQuery',
  'updateByQuery',
]);

/** A call's options with its search named (what it is from searchAs, who ran it from here). */
function namedSearchOptions(options: unknown): Record<string, unknown> {
  const given = options && typeof options === 'object' ? (options as Record<string, unknown>) : {};
  const what = typeof given.opaqueId === 'string' ? given.opaqueId : '';
  let who = 'system';
  try {
    who = currentCaller();
  } catch {
    // A search is never refused over its name
  }
  return { ...given, opaqueId: searchLabel(what, who) };
}

const elasticClient: any = new Proxy(rawClient, {
  get(target: any, prop: string | symbol) {
    const value = target[prop];
    if (value === null || value === undefined) return value;
    if (typeof value === 'function') {
      const names = typeof prop === 'string' && SEARCH_METHODS.has(prop);
      return async (...args: any[]) => {
        let callArgs = wrapBodyParams(args);
        // (params, options): never a callback's place
        if (names && typeof callArgs[1] !== 'function') {
          callArgs = [callArgs[0] ?? {}, namedSearchOptions(callArgs[1]), ...callArgs.slice(2)];
        }
        const res = await value.apply(target, callArgs);
        return res?.body !== undefined ? res.body : res;
      };
    }
    if (typeof value === 'object') {
      return unwrapNamespace(value);
    }
    return value;
  },
});

export const checkElasticConnection = async () => {
  try {
    const health = await elasticClient.cluster.health();
    logger.info(`✅ Elasticsearch connected: ${health.status}`);
  } catch (error) {
    logger.error('❌ Elasticsearch connection failed:', error as Error);
    // Don't crash app if search is optional, but log it
  }
};

/**
 * The client for one kind of search, named for the Engine tab of
 * /super-admin/search-insights: `searchAs('Job results').search({...})`. What
 * ran it (a route, a job) is added on the way out; a call made without this
 * still goes out with that much.
 */
export function searchAs(what: string) {
  const named = (options?: object) => ({ ...options, opaqueId: what });
  return {
    search: (params: Record<string, unknown>, options?: object) =>
      elasticClient.search(params, named(options)),
    count: (params: Record<string, unknown>, options?: object) =>
      elasticClient.count(params, named(options)),
  };
}

export default elasticClient;
