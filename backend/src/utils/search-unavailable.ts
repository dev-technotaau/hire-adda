/**
 * OpenSearch that can't be reached or can't answer for a while: a node
 * restarting (opensearch-0 holds the only vote of the two-node cluster, so its
 * restart leaves no manager for ~40 seconds), or the cluster still starting
 * after a reboot. On 17 Nov 2026 that was about 130 public requests answered
 * 500 in under a minute during a deploy (`node_not_connected_exception`), and
 * 60 `ConnectionError`s at the VPS reboot. Such requests are answered 503 with
 * a Retry-After instead (middleware/error.ts), and Sentry gets one grouped
 * warning a minute rather than an unhandled error each (instrument.ts).
 *
 * No imports: instrument.ts reads this before Sentry.init, so the OpenSearch
 * client's errors are told apart by their name and the response they carry.
 * A query OpenSearch refuses (a parse error, too many clauses) is not this:
 * it stays an error.
 */

/** The client could not get an answer from any node */
const TRANSPORT_FAILURES = new Set(['ConnectionError', 'NoLivingConnectionsError']);

/** Node- and cluster-level failures, never the query's own fault */
const UNAVAILABLE_TYPES = new Set([
  'node_not_connected_exception',
  'node_disconnected_exception',
  'connect_transport_exception',
  'no_shard_available_action_exception',
  'unavailable_shards_exception',
  'cluster_block_exception',
  'master_not_discovered_exception',
  'cluster_manager_not_discovered_exception',
]);

interface OpenSearchErrorBody {
  error?: { type?: unknown; root_cause?: unknown };
}

/** Whether `err` is the OpenSearch client failing to reach or use the cluster (not a bad query). */
export function isSearchUnavailable(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const { name, meta } = err as { name?: unknown; meta?: unknown };
  // The client's transport errors all carry the request's `meta`
  if (typeof name !== 'string' || !meta || typeof meta !== 'object') return false;
  if (TRANSPORT_FAILURES.has(name)) return true;
  if (name !== 'ResponseError') return false;

  const { body, statusCode } = meta as { body?: OpenSearchErrorBody; statusCode?: unknown };
  const error = body && typeof body === 'object' ? body.error : undefined;
  if (!error || typeof error !== 'object') return false;
  const causes = Array.isArray(error.root_cause) ? error.root_cause : [];
  const types = [error.type, ...causes.map((c) => (c as { type?: unknown } | null)?.type)];
  if (types.some((t) => typeof t === 'string' && UNAVAILABLE_TYPES.has(t))) return true;
  // "All shards failed" with no cause to name: the 503 a cluster still
  // allocating its shards answers (seen at the 17 Nov 2026 reboot)
  return (
    error.type === 'search_phase_execution_exception' &&
    causes.length === 0 &&
    Number(statusCode) === 503
  );
}
