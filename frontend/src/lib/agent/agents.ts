/**
 * Who an AI agent is, from its user agent (11 Dec 2026), for the AI agents
 * dashboard (lib/agent/traffic.ts records it with every event): a name and a
 * kind. Every crawler robots.txt names (app/robots.txt/route.ts) is known
 * here by name, and a test holds the two together. Close variants share a
 * name (Googlebot-Image is Googlebot). Others are named by their own first
 * word: a bot, a tool or library, a browser, or unknown.
 *
 * The kinds match the backend's (src/agent-traffic/catalog.ts AGENT_KINDS).
 */

export const AGENT_KINDS = [
  'ai_assistant',
  'ai_search',
  'ai_training',
  'search_engine',
  'social',
  'archive',
  'seo',
  'tool',
  'monitor',
  'browser',
  'other_bot',
  'unknown',
] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

export interface AgentId {
  name: string;
  kind: AgentKind;
}

type Known = readonly [token: string, name: string, kind: AgentKind];

/** [the word in the user agent, the agent's name, its kind] */
const KNOWN: readonly Known[] = [
  // Fetches on a person's request: what an assistant reads while it answers
  ['ChatGPT-User', 'ChatGPT-User', 'ai_assistant'],
  ['Claude-User', 'Claude-User', 'ai_assistant'],
  ['ClaudeBot-User', 'Claude-User', 'ai_assistant'],
  ['Perplexity-User', 'Perplexity-User', 'ai_assistant'],
  ['MistralAI-User', 'MistralAI-User', 'ai_assistant'],
  ['Meta-ExternalFetcher', 'Meta-ExternalFetcher', 'ai_assistant'],
  ['DuckAssistBot', 'DuckAssistBot', 'ai_assistant'],
  ['Manus Bot', 'Manus', 'ai_assistant'],
  ['Anchor Browser', 'Anchor Browser', 'ai_assistant'],
  ['NovaAct', 'NovaAct', 'ai_assistant'],
  ['openai-mcp', 'OpenAI MCP', 'ai_assistant'],
  // AI search indexes and answer engines
  ['OAI-SearchBot', 'OAI-SearchBot', 'ai_search'],
  ['Claude-SearchBot', 'Claude-SearchBot', 'ai_search'],
  ['PerplexityBot', 'PerplexityBot', 'ai_search'],
  ['YouBot', 'YouBot', 'ai_search'],
  ['PhindBot', 'PhindBot', 'ai_search'],
  ['xAI-Bot', 'xAI-Bot', 'ai_search'],
  ['GrokBot', 'GrokBot', 'ai_search'],
  ['Novellum AI Crawl', 'Novellum', 'ai_search'],
  ['ProRataInc', 'ProRata', 'ai_search'],
  ['Terracotta', 'Terracotta', 'ai_search'],
  // Model-training crawlers
  ['GPTBot', 'GPTBot', 'ai_training'],
  ['ClaudeBot', 'ClaudeBot', 'ai_training'],
  ['Claude-Web', 'Claude-Web', 'ai_training'],
  ['anthropic-ai', 'anthropic-ai', 'ai_training'],
  ['Google-Extended', 'Google-Extended', 'ai_training'],
  ['GoogleOther', 'GoogleOther', 'ai_training'],
  ['Google-CloudVertexBot', 'Google-CloudVertexBot', 'ai_training'],
  ['Meta-ExternalAgent', 'Meta-ExternalAgent', 'ai_training'],
  ['FacebookBot', 'FacebookBot', 'ai_training'],
  ['Applebot-Extended', 'Applebot-Extended', 'ai_training'],
  ['Amazonbot', 'Amazonbot', 'ai_training'],
  ['cohere-training-data-crawler', 'cohere-ai', 'ai_training'],
  ['cohere-ai', 'cohere-ai', 'ai_training'],
  ['CCBot', 'CCBot', 'ai_training'],
  ['Bytespider', 'Bytespider', 'ai_training'],
  ['TikTok Spider', 'TikTok Spider', 'ai_training'],
  ['PetalBot', 'PetalBot', 'ai_training'],
  ['PanguBot', 'PanguBot', 'ai_training'],
  ['iaskspider', 'iaskspider', 'ai_training'],
  ['AI2Bot', 'AI2Bot', 'ai_training'],
  ['ImagesiftBot', 'ImagesiftBot', 'ai_training'],
  ['Omgilibot', 'Omgili', 'ai_training'],
  ['omgili', 'Omgili', 'ai_training'],
  ['Webzio-Extended', 'Webzio', 'ai_training'],
  ['Timpibot', 'Timpibot', 'ai_training'],
  ['ICC-Crawler', 'ICC-Crawler', 'ai_training'],
  ['ISSCyberRiskCrawler', 'ISSCyberRiskCrawler', 'ai_training'],
  ['Kangaroo Bot', 'Kangaroo Bot', 'ai_training'],
  ['FriendlyCrawler', 'FriendlyCrawler', 'ai_training'],
  ['VelenPublicWebCrawler', 'VelenPublicWebCrawler', 'ai_training'],
  ['Crawlspace', 'Crawlspace', 'ai_training'],
  ['IntelliSeek.ai', 'IntelliSeek', 'ai_training'],
  ['BrightBot', 'BrightBot', 'ai_training'],
  ['Cloudflare Crawler', 'Cloudflare Crawler', 'ai_training'],
  ['Sogou', 'Sogou', 'ai_training'],
  ['Yeti', 'Yeti', 'ai_training'],
  // Search engines (and their ad and API crawlers)
  ['Googlebot', 'Googlebot', 'search_engine'],
  ['AdsBot-Google', 'AdsBot-Google', 'search_engine'],
  ['Mediapartners-Google', 'Mediapartners-Google', 'search_engine'],
  ['APIs-Google', 'APIs-Google', 'search_engine'],
  ['bingbot', 'Bingbot', 'search_engine'],
  ['Applebot', 'Applebot', 'search_engine'],
  ['DuckDuckBot', 'DuckDuckBot', 'search_engine'],
  ['YandexBot', 'Yandex', 'search_engine'],
  ['Yandex', 'Yandex', 'search_engine'],
  ['Baiduspider', 'Baiduspider', 'search_engine'],
  ['Slurp', 'Yahoo Slurp', 'search_engine'],
  // Link previews
  ['facebookexternalhit', 'facebookexternalhit', 'social'],
  ['Facebot', 'Facebot', 'social'],
  ['Twitterbot', 'Twitterbot', 'social'],
  ['LinkedInBot', 'LinkedInBot', 'social'],
  ['WhatsApp', 'WhatsApp', 'social'],
  ['TelegramBot', 'TelegramBot', 'social'],
  ['Slackbot', 'Slackbot', 'social'],
  ['Discordbot', 'Discordbot', 'social'],
  ['SkypeUriPreview', 'SkypeUriPreview', 'social'],
  ['Pinterest', 'Pinterest', 'social'],
  ['redditbot', 'redditbot', 'social'],
  // Archives
  ['archive.org_bot', 'Internet Archive', 'archive'],
  ['ia_archiver', 'Internet Archive', 'archive'],
  ['Wayback', 'Internet Archive', 'archive'],
  ['Arquivo-web-crawler', 'Arquivo', 'archive'],
  // SEO tools and commercial scrapers
  ['AhrefsBot', 'AhrefsBot', 'seo'],
  ['SemrushBot', 'SemrushBot', 'seo'],
  ['MJ12bot', 'MJ12bot', 'seo'],
  ['DataForSeoBot', 'DataForSeoBot', 'seo'],
  ['Diffbot', 'Diffbot', 'seo'],
  ['Scrapy', 'Scrapy', 'seo'],
  // Uptime checks, our own first
  ['hireadda-', 'Hire Adda checks', 'monitor'],
  ['hire-adda-', 'Hire Adda checks', 'monitor'],
  ['UptimeRobot', 'UptimeRobot', 'monitor'],
  ['Pingdom', 'Pingdom', 'monitor'],
  ['StatusCake', 'StatusCake', 'monitor'],
  ['Better Uptime', 'Better Uptime', 'monitor'],
  ['Site24x7', 'Site24x7', 'monitor'],
  ['Uptime-Kuma', 'Uptime Kuma', 'monitor'],
  ['Blackbox Exporter', 'Blackbox Exporter', 'monitor'],
  // Tools and libraries
  ['curl/', 'curl', 'tool'],
  ['Wget', 'Wget', 'tool'],
  ['python-requests', 'python-requests', 'tool'],
  ['python-httpx', 'python-httpx', 'tool'],
  ['aiohttp', 'aiohttp', 'tool'],
  ['Python-urllib', 'Python-urllib', 'tool'],
  ['axios', 'axios', 'tool'],
  ['node-fetch', 'node-fetch', 'tool'],
  ['undici', 'undici', 'tool'],
  ['Go-http-client', 'Go-http-client', 'tool'],
  ['okhttp', 'okhttp', 'tool'],
  ['Apache-HttpClient', 'Apache-HttpClient', 'tool'],
  ['PostmanRuntime', 'Postman', 'tool'],
  ['insomnia', 'Insomnia', 'tool'],
  ['HTTPie', 'HTTPie', 'tool'],
  ['Deno/', 'Deno', 'tool'],
  ['Bun/', 'Bun', 'tool'],
  ['libwww-perl', 'libwww-perl', 'tool'],
  ['GuzzleHttp', 'Guzzle', 'tool'],
  ['reqwest', 'reqwest', 'tool'],
  ['Java/', 'Java', 'tool'],
];

/** Longest word first, so "ClaudeBot-User" is found before "ClaudeBot" */
const BY_LENGTH = [...KNOWN]
  .map(([token, name, kind]) => [token.toLowerCase(), name, kind] as const)
  .sort((a, b) => b[0].length - a[0].length);

/** Every name a known agent can have (for the dashboard's filter) */
export const KNOWN_AGENT_NAMES = [...new Set(KNOWN.map(([, name]) => name))].sort();

/** The words robots.txt groups crawlers by: every one names a known agent */
export function knowsToken(token: string): boolean {
  const lower = token.toLowerCase();
  return BY_LENGTH.some(([known]) => lower.includes(known) || known.includes(lower));
}

const BOTLIKE = /(bot|crawl|spider|slurp|fetch|scrap|scan|preview|agent)/i;
const BROWSER = /Mozilla\/5\.0.*(Chrome|Firefox|Safari|Edg|OPR)\//;

/** The agent's first word: "SomeBot/2.1 (+https://…)" is SomeBot */
function firstWord(ua: string): string {
  const bot = /([A-Za-z][\w.-]{0,40}?(?:bot|crawler|spider))\b/i.exec(ua);
  const word = bot?.[1] ?? /^[\s(]*([A-Za-z][\w.-]{0,40})/.exec(ua)?.[1] ?? 'Unknown';
  return word.slice(0, 40);
}

/** Who the user agent says it is */
export function agentOf(userAgent: string | null | undefined): AgentId {
  const ua = (userAgent ?? '').trim();
  if (!ua) return { name: 'Unknown', kind: 'unknown' };
  const lower = ua.toLowerCase();
  for (const [token, name, kind] of BY_LENGTH) {
    if (lower.includes(token)) return { name, kind };
  }
  // A plain "node" is Node's own fetch (undici)
  if (/^node$/i.test(ua)) return { name: 'node', kind: 'tool' };
  if (BOTLIKE.test(ua)) return { name: firstWord(ua), kind: 'other_bot' };
  if (BROWSER.test(ua)) return { name: 'Browser', kind: 'browser' };
  return { name: firstWord(ua), kind: 'tool' };
}
