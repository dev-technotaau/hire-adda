/** @jest-environment node */
/**
 * /ai.txt (app/ai.txt/route.ts, lib/ai-txt.ts) as production serves it: the
 * same open and closed paths as robots.txt, the quote forms open, and the
 * training stance and Content-Signal of the one switch (9 Dec 2026: it was a
 * hand copy that had drifted from robots.txt).
 */
import {
  AI_TRAINING_ALLOWED,
  CONTENT_SIGNAL,
  CONTENT_SIGNAL_NOINDEX,
  CONTENT_USAGE,
  CONTENT_USAGE_NOINDEX,
} from '@/lib/agent/site';
import { PRIVATE_DISALLOW_PATHS, PUBLIC_ALLOW_PATHS } from '@/lib/crawl-policy';

// robots.txt names the sitemap index's parts, read from the backend's counts
// (10 Dec 2026; tested in lib/__tests__/sitemap-index-parts.test.ts). Here a
// fixed list: these tests compare rules, and read no backend.
jest.mock('@/lib/sitemap-shards', () => ({
  INDEX_PART_LISTS: ['core'],
  indexPartPath: (list: string) => `/sitemap-index-${list}.xml`,
  getIndexParts: async () => [
    { list: 'core', part: 1, path: '/sitemap-index-core.xml', ids: [0], standalone: [] },
  ],
}));

const env = process.env as Record<string, string | undefined>;
const saved = { NODE_ENV: env.NODE_ENV, NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL };

afterEach(() => {
  env.NODE_ENV = saved.NODE_ENV;
  env.NEXT_PUBLIC_APP_URL = saved.NEXT_PUBLIC_APP_URL;
});

/** A file as a site at this address serves it */
async function served(
  file: 'ai.txt' | 'robots.txt',
  url = 'https://hireadda.in',
): Promise<Response> {
  env.NODE_ENV = 'production';
  env.NEXT_PUBLIC_APP_URL = url;
  let response: Response | undefined;
  await jest.isolateModulesAsync(async () => {
    const { GET } =
      file === 'ai.txt' ? await import('../route') : await import('../../robots.txt/route');
    response = await GET();
  });
  return response!;
}

/** Each rule line of a group of robots.txt, by its user-agent */
function robotsGroup(text: string, agent: string): string[] {
  const lines = text.split('\n');
  const start = lines.indexOf(`User-agent: ${agent}`);
  const rules: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line === '' || (line.startsWith('User-agent:') && rules.length > 0)) break;
    if (/^(Allow|Disallow):/.test(line)) rules.push(line);
  }
  return rules;
}

it('answers as plain text, kept an hour', async () => {
  const response = await served('ai.txt');
  expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  expect(response.headers.get('Cache-Control')).toBe(
    'public, max-age=3600, stale-while-revalidate=86400',
  );
});

it('opens and closes exactly what robots.txt does for the AI crawlers', async () => {
  const ai = await (await served('ai.txt')).text();
  const rules = ai.split('\n').filter((l) => /^(Allow|Disallow):/.test(l));
  if (!AI_TRAINING_ALLOWED) {
    expect(rules).toEqual(['Disallow: /']);
    return;
  }
  expect(rules).toEqual([
    ...PUBLIC_ALLOW_PATHS.map((p) => `Allow: ${p}`),
    ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
  ]);
  // The same as robots.txt's training crawlers, but for the tracking-parameter rules
  const robots = await (await served('robots.txt')).text();
  const training = robotsGroup(robots, 'GPTBot').filter((l) => !l.includes('?'));
  expect(rules).toEqual(training);
});

it('lets AI use the two quote forms robots.txt opens, and none of the private prefixes', async () => {
  const ai = await (await served('ai.txt')).text();
  for (const open of ['/billing/quote', '/billing/quote/assisted-hiring']) {
    expect(ai).toContain(`\nAllow: ${open}\n`);
  }
  for (const closed of [
    '/vendor/',
    '/support/',
    '/go/',
    '/employers/notice/',
    '/employers/opt-out/',
    '/share',
    '/offline',
  ]) {
    expect(ai).toContain(`\nDisallow: ${closed}\n`);
  }
});

it('says what the Content-Signal says, and where the guide and the search are', async () => {
  const ai = await (await served('ai.txt')).text();
  expect(ai).toContain(`Content-Signal: ${CONTENT_SIGNAL}`);
  expect(ai).toContain(`Content-Signal: ${CONTENT_SIGNAL_NOINDEX}`);
  expect(ai).toContain('https://hireadda.in/llms.txt');
  expect(ai).toContain('GET https://hireadda.in/.well-known/search?q={query}');
  expect(ai).toContain('https://hireadda.in/developers/agents');
  expect(ai).toContain('https://hireadda.in/.well-known/api-catalog');
  expect(ai).toContain(
    AI_TRAINING_ALLOWED
      ? 'AI TRAINING (foundation and fine-tuned models):\n#       ALLOWED'
      : 'NOT ALLOWED',
  );
});

it('names the MCP server, the .md addresses, Content-Usage and tdmrep.json (9 Dec 2026)', async () => {
  const ai = await (await served('ai.txt')).text();
  expect(ai).toContain('Or over MCP (Model Context Protocol): https://hireadda.in/mcp');
  expect(ai).toContain('(its card: https://hireadda.in/mcp/server-card)');
  expect(ai).toContain('add .md to its');
  expect(ai).toContain('https://hireadda.in/index.html.md');
  expect(ai).toContain(`Content-Usage: ${CONTENT_USAGE}`);
  expect(ai).toContain(`Content-Usage: ${CONTENT_USAGE_NOINDEX}`);
  expect(ai).toContain(
    'Text and data mining (W3C TDMRep): https://hireadda.in/.well-known/tdmrep.json',
  );
});

it('lets no AI use a staging or local copy', async () => {
  for (const url of ['http://localhost:3000', 'https://hire-adda.vercel.app']) {
    const text = await (await served('ai.txt', url)).text();
    expect(text.split('\n').filter((l) => /^(Allow|Disallow):/.test(l))).toEqual(['Disallow: /']);
  }
});
