/**
 * The cluster's own rule on what the ingest worker may reach (26 Dec 2026): the
 * crawler's proxy, our mail server and Google, and nothing else outside. It is
 * the last lock: the engine's code, its settings and its switches could all be
 * wrong, and crawling from this server would still be impossible. Crawling from
 * it got it suspended twice in November 2026, and a third time is for good.
 */
import fs from 'fs';
import net from 'net';
import path from 'path';

const REPO = path.join(__dirname, '..', '..', '..', '..');
const read = (file: string) => fs.readFileSync(path.join(REPO, file), 'utf8');

interface WayOut {
  /** Addresses outside the cluster */
  cidrs: string[];
  /** Pods inside it */
  inside: boolean;
  ports: number[];
}

/** Each rule under `egress:` of a network policy: whom it lets the pod reach, and on which ports. */
function waysOut(file: string): WayOut[] {
  const text = read(`infra/k8s/security/network-policies/${file}`).replace(/\r/g, '');
  const egress = text.slice(text.indexOf('\n  egress:\n'));
  return egress
    .split(/\n {4}- to:/)
    .slice(1)
    .map((rule) => ({
      cidrs: [...rule.matchAll(/^\s+cidr: (\S+)/gm)].map((m) => m[1]!),
      inside: /podSelector|namespaceSelector/.test(rule),
      ports: [...rule.matchAll(/^\s+- port: (\d+)/gm)].map((m) => Number(m[1])),
    }));
}

const outside = (file: string) => waysOut(file).filter((way) => way.cidrs.length > 0);
const to = (file: string, port: number) =>
  outside(file)
    .filter((way) => way.ports.includes(port))
    .flatMap((way) => way.cidrs);

const WORKER = 'ingest-worker-policy.yaml';
const API = 'backend-policy.yaml';
const PROXY_PORT = 3129;

/** Google's own front ends: www.gstatic.com/ipranges/goog.json less cloud.json (26 Dec 2026) */
const GOOGLE = new net.BlockList();
for (const range of [
  '64.233.160.0/19',
  '66.102.0.0/20',
  '66.249.64.0/19',
  '72.14.192.0/18',
  '74.125.0.0/16',
  '108.177.0.0/17',
  '142.250.0.0/15',
  '172.217.0.0/16',
  '172.253.0.0/16',
  '173.194.0.0/16',
  '192.178.0.0/15',
  '209.85.128.0/17',
  '216.58.192.0/19',
  '216.239.32.0/19',
]) {
  const [address, bits] = range.split('/') as [string, string];
  GOOGLE.addSubnet(address, Number(bits));
}

describe('the ingest worker', () => {
  it('reads the rules', () => {
    // Its database, queues, search, events and telemetry, inside the cluster
    expect(waysOut(WORKER).filter((way) => way.inside).length).toBeGreaterThanOrEqual(6);
  });

  it('reaches three things outside, each on one port, and the open internet on none', () => {
    expect(outside(WORKER).map((way) => way.ports)).toEqual([[PROXY_PORT], [465], [443]]);
    for (const { cidrs } of outside(WORKER)) {
      for (const cidr of cidrs) expect(Number(cidr.split('/')[1])).toBeGreaterThanOrEqual(15);
    }
    // One rule names nobody, which means anybody: the DNS one
    const anybody = waysOut(WORKER).filter((way) => !way.inside && way.cidrs.length === 0);
    expect(anybody.map((way) => way.ports)).toEqual([[53, 53]]);
  });

  it('reaches only Google over https, never a customer of a cloud', () => {
    for (const cidr of to(WORKER, 443)) {
      expect({ cidr, google: GOOGLE.check(cidr.split('/')[0]!) }).toEqual({ cidr, google: true });
    }
  });

  it('reaches our own mail server for the employer notices', () => {
    const mail = read('infra/k8s/apps/roundcube/mailserver-external.yaml');
    const [address] = to(WORKER, 465);
    expect(mail).toContain(address!.replace('/32', ''));
  });
});

describe("the crawler's proxy", () => {
  const published = () => {
    const list = /CRAWLER_ADDRESSES: readonly string\[\] = \[([^\]]*)\]/.exec(
      read('frontend/src/lib/crawler-addresses.ts')
    );
    return [...(list?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => `${m[1]}/32`);
  };

  it('is one address, the same in both rules and on the /bot page', () => {
    expect(to(WORKER, PROXY_PORT)).toEqual(published());
    expect(to(API, PROXY_PORT)).toEqual(published());
  });

  it('is a real one: the rules were written before the server was made', () => {
    for (const cidr of [...published(), ...to(WORKER, PROXY_PORT)]) {
      expect(cidr).not.toMatch(/^192\.0\.2\./);
    }
    expect(published().length).toBeGreaterThan(0);
  });
});
