/**
 * Where HireAddaBot's requests come from: the fixed address of the crawler's own
 * server (infra/crawler-proxy). The /bot page and /bot/ips.json publish it, so a
 * site can check that a request is really ours.
 *
 * When the server or its address changes, change it here in the same release as
 * the network rules (infra/k8s/security/network-policies/ingest-worker-policy.yaml
 * and backend-policy.yaml) and the sealed proxy address. A test keeps this list
 * and those rules the same (backend/src/ingest/__tests__/network-rules.test.ts).
 */
export const CRAWLER_ADDRESSES: readonly string[] = ['13.234.174.166'];

/** When the list last changed (UTC) */
export const CRAWLER_ADDRESSES_CHANGED = '2026-12-27T00:00:00Z';

/** The list as machines read it: the format Google and Common Crawl publish theirs in. */
export function crawlerAddressList(): {
  creationTime: string;
  prefixes: Array<{ ipv4Prefix: string }>;
} {
  return {
    creationTime: CRAWLER_ADDRESSES_CHANGED,
    prefixes: CRAWLER_ADDRESSES.map((address) => ({ ipv4Prefix: `${address}/32` })),
  };
}
