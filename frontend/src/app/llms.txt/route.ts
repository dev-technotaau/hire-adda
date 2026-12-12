import { recordDiscovery } from '@/lib/agent/traffic';
import { llmsResponse } from '@/lib/llms/serve';

/** /llms.txt (llmstxt.org): the short guide to Hire Adda for AI assistants (lib/llms) */
export async function GET(request?: Request) {
  const started = Date.now();
  const res = await llmsResponse('llms.txt');
  // Counted for the AI agents dashboard (lib/agent/traffic.ts, 11 Dec 2026)
  recordDiscovery(request?.headers ?? new Headers(), 'llms.txt', 'GET', res.status, started);
  return res;
}

// Made per request from the live plans, counts and community switch, each cached on its own
// (lib/llms/serve.ts): a build has no API to read them from
export const dynamic = 'force-dynamic';
