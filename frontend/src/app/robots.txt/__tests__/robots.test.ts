/** @jest-environment node */
/**
 * robots.txt (app/robots.txt/route.ts) as production serves it: the search
 * for AI agents and its docs page are named in every group that lets a
 * crawler in, and the file tells agents where to search (8 Dec 2026). Since
 * 9 Dec 2026: Content-Usage beside Content-Signal, the MCP server, and the
 * pages' Markdown copies kept from search engines but open to AI tools.
 */

import { AI_TRAINING_ALLOWED, CONTENT_SIGNAL, CONTENT_USAGE } from '@/lib/agent/site';
import { PRIVATE_DISALLOW_PATHS, PUBLIC_ALLOW_PATHS } from '@/lib/crawl-policy';

// The file names the sitemap index's parts, read from the backend's counts
// (10 Dec 2026; tested with the parts in lib/__tests__/sitemap-index-parts.test.ts).
// Here a fixed list: these tests are about the rules, and read no backend.
jest.mock('@/lib/sitemap-shards', () => ({
  INDEX_PART_LISTS: ['core'],
  indexPartPath: (list: string) => `/sitemap-index-${list}.xml`,
  getIndexParts: async () => [
    { list: 'core', part: 1, path: '/sitemap-index-core.xml', ids: [0], standalone: [] },
  ],
}));

const env = process.env as Record<string, string | undefined>;
const saved = { NODE_ENV: env.NODE_ENV, NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL };

/** The file as production renders it */
async function productionRobots(): Promise<string> {
  env.NODE_ENV = 'production';
  env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
  let text = '';
  await jest.isolateModulesAsync(async () => {
    const { GET } = await import('../route');
    text = await (await GET()).text();
  });
  return text;
}

afterAll(() => {
  env.NODE_ENV = saved.NODE_ENV;
  env.NEXT_PUBLIC_APP_URL = saved.NEXT_PUBLIC_APP_URL;
});

interface Group {
  agents: string[];
  rules: string[];
  /** Its Content-Signal lines */
  signals: string[];
  /** Its Content-Usage lines */
  usages: string[];
}

/** The file's groups: each one's user-agents, rules, Content-Signal and Content-Usage lines */
function groups(text: string): Group[] {
  const out: Group[] = [];
  let current: Group | null = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('User-agent:')) {
      if (!current || current.rules.length > 0 || current.signals.length > 0) {
        current = { agents: [], rules: [], signals: [], usages: [] };
        out.push(current);
      }
      current.agents.push(line.slice('User-agent:'.length).trim());
    } else if (current && line.startsWith('Content-Signal:')) {
      current.signals.push(line);
    } else if (current && line.startsWith('Content-Usage:')) {
      current.usages.push(line);
    } else if (current && /^(Allow|Disallow|Crawl-delay|Clean-param):/.test(line)) {
      current.rules.push(line);
    }
  }
  return out;
}

/**
 * Whether a group lets a crawler fetch a path, as RFC 9309 and Google read
 * it: the longest matching rule wins, Allow on a tie; * is any run of
 * characters, a final $ the end of the path.
 */
function allows(group: Group, path: string): boolean {
  let best = { length: -1, allow: true };
  for (const rule of group.rules) {
    const m = rule.match(/^(Allow|Disallow): (.*)$/);
    if (!m) continue;
    const pattern = m[2];
    const anchored = pattern.endsWith('$');
    const body = anchored ? pattern.slice(0, -1) : pattern;
    const regex = new RegExp(
      `^${body
        .split('*')
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')}${anchored ? '$' : ''}`,
    );
    if (!regex.test(path)) continue;
    const allow = m[1] === 'Allow';
    if (pattern.length > best.length || (pattern.length === best.length && allow)) {
      best = { length: pattern.length, allow };
    }
  }
  return best.allow;
}

it('tells AI agents where to search, over MCP too, and where the docs are', async () => {
  const text = await productionRobots();
  expect(text).toContain(
    '#   GET https://hireadda.in/.well-known/search?q={query}  (docs: https://hireadda.in/developers/agents)',
  );
  expect(text).toContain(
    '#   or over MCP: https://hireadda.in/mcp (its card: https://hireadda.in/mcp/server-card)',
  );
  expect(text).toContain(
    '# Every page is also served as Markdown: send Accept: text/markdown, or add\n' +
      '# .md to its address (https://hireadda.in/about.md; the home page: https://hireadda.in/index.html.md).',
  );
  expect(text).toContain(
    '# Our APIs, for machines (RFC 9727): https://hireadda.in/.well-known/api-catalog',
  );
});

it('names the search and its docs in every group that lets crawlers in, and blocks them nowhere', async () => {
  const all = groups(await productionRobots());
  const letIn = all.filter((g) => g.rules.includes('Allow: /'));
  // Search engines, link previews, Google's ads crawlers, the rest, AI search, AI training, archives
  expect(letIn).toHaveLength(9);
  for (const group of letIn) {
    expect(group.rules).toContain('Allow: /.well-known/search');
    expect(group.rules).toContain('Allow: /.well-known/api-catalog');
    expect(group.rules).toContain('Allow: /developers/agents');
    expect(group.rules).toContain('Allow: /developers');
    expect(group.rules).toContain('Allow: /mcp');
    for (const path of [
      '/.well-known/search',
      '/.well-known/api-catalog',
      '/developers/agents',
      '/mcp',
      '/mcp/server-card',
    ]) {
      expect([group.agents[0], path, allows(group, path)]).toEqual([group.agents[0], path, true]);
    }
  }
  // The scrapers' group still lets them in nowhere
  const shut = all.filter((g) => g.rules.includes('Disallow: /'));
  expect(shut).toHaveLength(1);
  expect(shut[0].rules).not.toContain('Allow: /.well-known/search');
});

it('says what the content may be used for in every group that lets crawlers in, in both vocabularies', async () => {
  const all = groups(await productionRobots());
  for (const group of all) {
    const letsIn = group.rules.includes('Allow: /');
    // Right after the user-agents, once each, with the headers' values
    expect([group.agents[0], group.signals, group.usages]).toEqual([
      group.agents[0],
      letsIn ? [`Content-Signal: ${CONTENT_SIGNAL}`] : [],
      letsIn ? [`Content-Usage: ${CONTENT_USAGE}`] : [],
    ]);
  }
  const text = await productionRobots();
  expect(text).toContain(`#   Content-Signal: ${CONTENT_SIGNAL} (contentsignals.org)`);
  expect(text).toContain(`#   Content-Usage: ${CONTENT_USAGE} (IETF AI preferences, a draft)`);
  expect(text).toContain(
    '# A guide to Hire Adda for AI assistants: https://hireadda.in/llms.txt (in full: https://hireadda.in/llms-full.txt)',
  );
  expect(text).toContain('# What our content may be used for: https://hireadda.in/ai.txt.');
  // The lines sit inside their group, not after it: no blank line between
  expect(text).toMatch(
    /User-agent: GPTBot\n(User-agent: .+\n)+Content-Signal: .+\nContent-Usage: /,
  );
});

it('keeps search engines, link previews, ads crawlers and archives off the Markdown copies, and not AI tools', async () => {
  const all = groups(await productionRobots());
  const group = (agent: string) => all.find((g) => g.agents.includes(agent)) as Group;
  const pages = [
    '/',
    '/about',
    '/jobs/python-developer-jobs-in-pune',
    '/companies/acme',
    '/developers/agents',
    '/billing/quote',
  ];
  const copies = [
    '/index.html.md',
    '/about.md',
    '/jobs/python-developer-jobs-in-pune.md',
    '/jobs/index.html.md',
    '/companies/acme.md',
    '/developers/agents.md',
    '/billing/quote.md',
    '/sustainability.md',
  ];
  for (const agent of [
    'Googlebot',
    'Bingbot',
    'YandexBot',
    'facebookexternalhit',
    'AdsBot-Google',
    'archive.org_bot',
  ]) {
    for (const path of pages)
      expect([agent, path, allows(group(agent), path)]).toEqual([agent, path, true]);
    for (const path of copies)
      expect([agent, path, allows(group(agent), path)]).toEqual([agent, path, false]);
  }
  for (const agent of ['*', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot']) {
    const g = group(agent);
    if (agent === 'ClaudeBot' && !AI_TRAINING_ALLOWED) continue;
    for (const path of [...pages, ...copies])
      expect([agent, path, allows(g, path)]).toEqual([agent, path, true]);
    expect(g.rules.some((r) => r.endsWith('.md$'))).toBe(false);
  }
  // Private areas stay closed, as pages and as copies
  for (const path of ['/candidate/profile', '/candidate/profile.md', '/billing/plans.md']) {
    expect(allows(group('Googlebot'), path)).toBe(false);
    expect(allows(group('OAI-SearchBot'), path)).toBe(false);
  }
});

it('lets every group that lets crawlers in open the same public pages, the catch-all too', async () => {
  const all = groups(await productionRobots());
  const allowed = (g: Group) => g.rules.filter((r) => r.startsWith('Allow: '));
  const expected = PUBLIC_ALLOW_PATHS.map((p) => `Allow: ${p}`);
  const letIn = all.filter((g) => g.rules.includes('Allow: /'));
  for (const group of letIn) expect(allowed(group)).toEqual(expected);
  expect(PUBLIC_ALLOW_PATHS).toContain('/sustainability');
  // The catch-all had its own shorter list, without /jobs or /companies, until 9 Dec 2026
  const catchAll = all.find((g) => g.agents.includes('*'));
  expect(catchAll?.rules).toEqual(
    expect.arrayContaining(['Allow: /jobs', 'Allow: /companies', 'Crawl-delay: 2']),
  );
  for (const group of letIn) {
    expect(group.rules).toEqual(
      expect.arrayContaining(PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`)),
    );
  }
});

it('lets training crawlers in as AI_TRAINING_ALLOWED says', async () => {
  const training = groups(await productionRobots()).find((g) => g.agents.includes('GPTBot'));
  expect(training?.rules.includes('Allow: /')).toBe(AI_TRAINING_ALLOWED);
  expect(training?.rules.includes('Disallow: /')).toBe(!AI_TRAINING_ALLOWED);
});

it('names each user-agent once', async () => {
  const agents = groups(await productionRobots()).flatMap((g) =>
    g.agents.map((a) => a.toLowerCase()),
  );
  expect(new Set(agents).size).toBe(agents.length);
});
