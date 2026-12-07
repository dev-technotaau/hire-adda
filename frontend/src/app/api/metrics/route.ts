/**
 * /api/metrics — Prometheus metrics for this Next.js server process: Node's
 * defaults (CPU, memory, heap, GC, event-loop lag), the V8 heap limit, which
 * "JavaScript heap out of memory" is measured against, the server's own request
 * rates and latencies (lib/request-metrics.ts) and the page cache's counters
 * (lib/server-metrics.ts). Scraped per pod by
 * infra/k8s/monitoring/servicemonitors/frontend-monitor.yaml and, for every pod
 * including canaries, frontend-pods-monitor.yaml.
 *
 * Only Prometheus may read it, and it calls the pod directly: by IP, with no
 * proxy headers. Anything that came through Envoy (the front door), the nginx
 * pod or Cloudflare is addressed to a hostname and carries the client's
 * address, so it gets a 404. (Next.js itself fills in x-forwarded-for with
 * the socket's address on direct requests, so that header alone can't tell
 * them apart.)
 */
import { type NextRequest, NextResponse } from 'next/server';
import { metricsRegistry } from '@/lib/server-metrics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

function isPrivateAddress(raw: string): boolean {
  const ip = raw.trim().replace(/^::ffff:/i, '');
  if (ip === '::1' || /^f[cd][0-9a-f]{2}:/i.test(ip)) return true;
  if (!IPV4.test(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isDirectInClusterRequest(req: NextRequest): boolean {
  if (req.headers.has('x-real-ip') || req.headers.has('cf-connecting-ip')) return false;
  const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '');
  if (host !== 'localhost' && !(IPV4.test(host) && isPrivateAddress(host))) return false;
  const forwardedFor = req.headers.get('x-forwarded-for');
  return !forwardedFor || forwardedFor.split(',').every(isPrivateAddress);
}

export async function GET(req: NextRequest) {
  if (!isDirectInClusterRequest(req)) {
    return new NextResponse(null, { status: 404 });
  }
  const register = metricsRegistry();
  return new NextResponse(await register.metrics(), {
    headers: { 'Content-Type': register.contentType, 'Cache-Control': 'no-store' },
  });
}
