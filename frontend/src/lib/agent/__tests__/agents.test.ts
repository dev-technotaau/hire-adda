/** @jest-environment node */
/**
 * Who an AI agent is (lib/agent/agents.ts, 11 Dec 2026): a name and a kind
 * from its user agent, the longest known word first. Every crawler robots.txt
 * names is known here (the two are held together below).
 */
import { agentOf, knowsToken } from '../agents';

// robots.txt names the sitemap index's parts from the backend: a fixed list here
jest.mock('@/lib/sitemap-shards', () => ({
  INDEX_PART_LISTS: ['core'],
  indexPartPath: (list: string) => `/sitemap-index-${list}.xml`,
  getIndexParts: async () => [
    { list: 'core', part: 1, path: '/sitemap-index-core.xml', ids: [0], standalone: [] },
  ],
}));

describe('agentOf', () => {
  it.each([
    [
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)',
      'ChatGPT-User',
      'ai_assistant',
    ],
    [
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.1; +https://openai.com/gptbot',
      'GPTBot',
      'ai_training',
    ],
    [
      'Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)',
      'OAI-SearchBot',
      'ai_search',
    ],
    [
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
      'ClaudeBot',
      'ai_training',
    ],
    ['Claude-User/1.0 (+https://www.anthropic.com)', 'Claude-User', 'ai_assistant'],
    ['ClaudeBot-User/1.0', 'Claude-User', 'ai_assistant'],
    ['Mozilla/5.0 (compatible; Claude-SearchBot/1.0)', 'Claude-SearchBot', 'ai_search'],
    [
      'Mozilla/5.0 (compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
      'PerplexityBot',
      'ai_search',
    ],
    ['Mozilla/5.0 (compatible; Perplexity-User/1.0)', 'Perplexity-User', 'ai_assistant'],
    [
      'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
      'Googlebot',
      'search_engine',
    ],
    ['Googlebot-Image/1.0', 'Googlebot', 'search_engine'],
    [
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Bingbot',
      'search_engine',
    ],
    [
      'Mozilla/5.0 (Macintosh) AppleWebKit (KHTML, like Gecko) Applebot-Extended/0.1',
      'Applebot-Extended',
      'ai_training',
    ],
    [
      'Mozilla/5.0 (Macintosh) Version/17.4 Safari/605.1.15 (Applebot/0.1)',
      'Applebot',
      'search_engine',
    ],
    ['WhatsApp/2.23.20.0 A', 'WhatsApp', 'social'],
    [
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'facebookexternalhit',
      'social',
    ],
    ['curl/8.5.0', 'curl', 'tool'],
    ['python-requests/2.32.3', 'python-requests', 'tool'],
    ['node', 'node', 'tool'],
    ['hireadda-postdeploy-check/1', 'Hire Adda checks', 'monitor'],
    ['hire-adda-sitemap-refresh', 'Hire Adda checks', 'monitor'],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Browser',
      'browser',
    ],
    [
      'Mozilla/5.0 (compatible; ShinyNewBot/3.2; +https://example.com/bot)',
      'ShinyNewBot',
      'other_bot',
    ],
    ['SomeApp/4.0 (Linux)', 'SomeApp', 'tool'],
  ])('%s → %s (%s)', (ua, name, kind) => {
    expect(agentOf(ua)).toEqual({ name, kind });
  });

  it('names no user agent "Unknown"', () => {
    expect(agentOf(null)).toEqual({ name: 'Unknown', kind: 'unknown' });
    expect(agentOf('   ')).toEqual({ name: 'Unknown', kind: 'unknown' });
  });

  it('keeps a name short', () => {
    expect(agentOf(`${'A'.repeat(200)}bot/1.0`).name.length).toBeLessThanOrEqual(40);
  });
});

describe('every crawler robots.txt names is known by name', () => {
  it('in the file as production serves it', async () => {
    const env = process.env as Record<string, string | undefined>;
    const saved = { NODE_ENV: env.NODE_ENV, NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL };
    env.NODE_ENV = 'production';
    env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
    let text = '';
    try {
      await jest.isolateModulesAsync(async () => {
        const { GET } = await import('@/app/robots.txt/route');
        text = await (await GET()).text();
      });
    } finally {
      env.NODE_ENV = saved.NODE_ENV;
      env.NEXT_PUBLIC_APP_URL = saved.NEXT_PUBLIC_APP_URL;
    }
    const agents = [
      ...new Set(
        text
          .split('\n')
          .filter((l) => l.startsWith('User-agent:'))
          .map((l) => l.slice('User-agent:'.length).trim())
          .filter((a) => a !== '*'),
      ),
    ];
    expect(agents.length).toBeGreaterThan(50);
    expect(agents.filter((a) => !knowsToken(a))).toEqual([]);
  });
});
