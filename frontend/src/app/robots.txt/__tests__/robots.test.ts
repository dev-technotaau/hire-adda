/** @jest-environment node */
/**
 * robots.txt (app/robots.txt/route.ts) as production serves it: the search
 * for AI agents and its docs page are named in every group that lets a
 * crawler in, and the file tells agents where to search (8 Dec 2026).
 */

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

/** The file's groups: each one's user-agents and rules */
function groups(text: string): Array<{ agents: string[]; rules: string[] }> {
  const out: Array<{ agents: string[]; rules: string[] }> = [];
  let current: { agents: string[]; rules: string[] } | null = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('User-agent:')) {
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        out.push(current);
      }
      current.agents.push(line.slice('User-agent:'.length).trim());
    } else if (current && /^(Allow|Disallow|Crawl-delay|Clean-param):/.test(line)) {
      current.rules.push(line);
    }
  }
  return out;
}

it('tells AI agents where to search and where the docs are', async () => {
  const text = await productionRobots();
  expect(text).toContain(
    '#   GET https://hireadda.in/.well-known/search?q={query}  (docs: https://hireadda.in/developers/agents)',
  );
  expect(text).toContain('# Every page is also served as Markdown: send Accept: text/markdown.');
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
    expect(group.rules.some((r) => /^Disallow: \/(\.well-known|developers)/.test(r))).toBe(false);
  }
  // The scrapers' group still lets them in nowhere
  const shut = all.filter((g) => g.rules.includes('Disallow: /'));
  expect(shut).toHaveLength(1);
  expect(shut[0].rules).not.toContain('Allow: /.well-known/search');
});

it('names each user-agent once', async () => {
  const agents = groups(await productionRobots()).flatMap((g) =>
    g.agents.map((a) => a.toLowerCase()),
  );
  expect(new Set(agents).size).toBe(agents.length);
});
