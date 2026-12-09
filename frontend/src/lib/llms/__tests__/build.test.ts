/** @jest-environment node */
/**
 * /llms.txt and /llms-full.txt (lib/llms/build.ts): the standard's shape,
 * every plan from the catalogue, what's free and what's paid, links that
 * open, and none of the claims the hand-written files got wrong (9 Dec 2026).
 */
import { AI_TRAINING_ALLOWED, AGENT_DOCS_PATH, AGENT_SEARCH_PATH } from '@/lib/agent/site';
import { API_CATALOG_PATH, SEARCH_OPENAPI_PATH } from '@/lib/api-catalog';
import { COMMUNITY_FEEDS } from '@/lib/community/feed-files';
import { PRIVATE_DISALLOW_PATHS, PUBLIC_ALLOW_PATHS } from '@/lib/crawl-policy';
import { PREMIUM_COMPARISON } from '@/components/billing/candidate-premium/catalog';
import { EMPLOYER_COMPARISONS } from '@/components/billing/employer-premium/catalog';
import { llmsFullTxt, llmsTxt, type SiteGuideInput } from '../build';
import { planPriceLine } from '../plans';
import { CANDIDATE_PREMIUM, PLANS, VENDOR_CONNECT } from './plan-fixtures';

const ORIGIN = 'https://hireadda.in';

const input = (over: Partial<SiteGuideInput> = {}): SiteGuideInput => ({
  origin: ORIGIN,
  plans: PLANS,
  counts: { activeJobs: 40_312, companies: 768, cities: 905, roles: 4912 },
  communityOn: true,
  ...over,
});

/** Every `[name](url)` in the text: its url */
const linksOf = (text: string) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);

/** As robots.txt reads a path: the longest matching rule wins, an Allow on a tie */
function openToCrawlers(path: string): boolean {
  const longest = (rules: string[]) =>
    Math.max(-1, ...rules.filter((rule) => path.startsWith(rule)).map((rule) => rule.length));
  return longest(PUBLIC_ALLOW_PATHS) >= longest(PRIVATE_DISALLOW_PATHS);
}

describe('llms.txt follows llmstxt.org', () => {
  const text = llmsTxt(input());
  const lines = text.split('\n');

  it('opens with one # title and a > summary', () => {
    expect(lines[0]).toBe('# Hire Adda');
    expect(lines[1]).toBe('');
    expect(lines[2]).toMatch(/^> Hire Adda is an Indian job site\./);
    expect(lines.filter((l) => /^# /.test(l))).toHaveLength(1);
  });

  it('lists links as `- [name](url): notes` under ## sections, Optional last', () => {
    const sections = lines.filter((l) => /^## /.test(l));
    expect(sections[sections.length - 1]).toBe('## Optional');
    for (const line of lines.filter((l) => l.startsWith('- '))) {
      expect(line).toMatch(/^- \[[^\]]+\]\([^)\s]+\)(: .+)?$/);
    }
    // No deeper headings in the short file
    expect(lines.some((l) => /^###/.test(l))).toBe(false);
  });

  it('links only real addresses (patterns are in the notes), never one robots.txt closes', () => {
    for (const text of [llmsTxt(input()), llmsFullTxt(input())]) {
      for (const url of linksOf(text)) {
        expect(url).not.toMatch(/[{}]/);
        expect(url.startsWith(`${ORIGIN}/`)).toBe(true);
        expect([url, openToCrawlers(new URL(url).pathname)]).toEqual([url, true]);
      }
    }
    // The quote forms are open: a longer Allow beats `Disallow: /billing/`
    expect(openToCrawlers('/billing/quote/assisted-hiring')).toBe(true);
    expect(openToCrawlers('/billing/orders')).toBe(false);
  });

  it('keeps the extra kinds of page for the full file', () => {
    expect(llmsFullTxt(input())).toContain('[Experience in a place]');
    expect(llmsTxt(input())).not.toContain('[Experience in a place]');
  });
});

describe('what Hire Adda offers', () => {
  it('lists every plan with its live price and page', () => {
    const text = llmsTxt(input());
    for (const plan of PLANS) {
      expect(text).toContain(
        `[${plan.name}](${ORIGIN}/pricing/${plan.slug}): ${planPriceLine(plan)}.`,
      );
    }
    expect(text).toContain('₹199, paid once, for 30 days');
    expect(text).toContain('₹499 every 15 days, renewing automatically');
  });

  it('says what job seekers get free, beside the paid plan, never "free for candidates"', () => {
    const text = llmsTxt(input());
    expect(text).toContain('Job seekers use Hire Adda free: a match score');
    expect(text).toContain('can buy Candidate Premium');
    expect(text).not.toMatch(/free for candidates/i);
  });

  it('gives every feature of every plan in full, and the pricing pages’ comparisons', () => {
    const full = llmsFullTxt(input());
    expect(full).toContain('- Match Coach on every job: On every job: each requirement checked.');
    expect(full).not.toContain('A retired perk');
    expect(full).toContain('| Feature | Free | Candidate Premium |');
    for (const { rows } of PREMIUM_COMPARISON) {
      for (const row of rows) expect(full).toContain(`| ${row.label} |`);
    }
    for (const table of EMPLOYER_COMPARISONS) {
      expect(full).toContain(`| Feature | ${table.columns.join(' | ')} |`);
    }
    // Every row of a table has as many cells as its header: 3 (Free, Premium) or 4 (three plans)
    for (const line of full.split('\n').filter((l) => l.startsWith('| '))) {
      const cells = line.split(/(?<!\\)\|/).length - 2;
      expect([line, [3, 4].includes(cells)]).toEqual([line, true]);
    }
  });

  it('says from the catalogue which plans carry webhooks, team accounts and renewals', () => {
    const full = llmsFullTxt(input());
    expect(full).toContain('Standard and CV Enterprise include webhooks and the integrations API');
    expect(full).toContain('come with CV Enterprise. Every other plan is for the account');
    expect(full).toContain('- Hire Adda Vendor Connect renews automatically');
    expect(full).toContain('- Post a job free, with the Free Job Post plan (below)');
    expect(full).toContain('Prices include 18% GST.');
  });

  it('heads a plan line of one plan once', () => {
    const full = llmsFullTxt(input());
    expect(full).toContain('### Candidate Premium\n\n- Price: ₹199, paid once, for 30 days');
    expect(full).toContain(
      '### Vendor Connect, for recruitment agencies\n\n#### Hire Adda Vendor Connect',
    );
  });

  it('still says what is sold when the catalogue can’t be read, without a price', () => {
    for (const text of [llmsTxt(input({ plans: [] })), llmsFullTxt(input({ plans: [] }))]) {
      expect(text).toContain(`${ORIGIN}/pricing`);
      expect(text).not.toContain('₹');
    }
    expect(llmsTxt(input({ plans: [] }))).toContain('The prices are on the pricing pages.');
    expect(llmsFullTxt(input({ plans: [] }))).toContain(
      "The live plan list couldn't be read just now",
    );
  });
});

describe('the site’s facts', () => {
  it('gives the live counts as the pages print them, and leaves them out when unknown', () => {
    expect(llmsTxt(input())).toContain(
      'Live counts: 40k+ active jobs, 768+ companies, 905+ cities and 4.9k+ job roles.',
    );
    expect(llmsTxt(input({ counts: null }))).not.toContain('Live counts');
  });

  it('has none of the claims the hand-written files got wrong', () => {
    for (const text of [llmsTxt(input()), llmsFullTxt(input())]) {
      expect(text).toContain('Founded in 2026');
      expect(text).toContain('operated by Opportunity Makers Group');
      for (const wrong of [
        'Founded 2024',
        'TechnoTaau',
        'Elasticsearch',
        'auto-FX',
        '/logo.svg',
        '50,000',
        '-jobs-5-years',
        'it-software',
        '/account',
        'remote-india-jobs',
        'HowTo',
        'QAPage',
        'Quiz',
      ]) {
        expect(text).not.toContain(wrong);
      }
    }
    // JobPosting only as it is: not on every job page
    expect(llmsFullTxt(input())).toContain(
      'JobPosting only for jobs posted on Hire Adda and jobs whose source has agreed to it',
    );
  });

  it('states the training stance the switch sets', () => {
    expect(llmsTxt(input())).toContain(
      AI_TRAINING_ALLOWED
        ? 'and AI models may be trained on them'
        : 'AI models may not be trained on them',
    );
  });

  it('points agents to the search, its docs, its OpenAPI and the API catalog', () => {
    for (const text of [llmsTxt(input()), llmsFullTxt(input())]) {
      for (const path of [
        AGENT_SEARCH_PATH,
        AGENT_DOCS_PATH,
        SEARCH_OPENAPI_PATH,
        API_CATALOG_PATH,
      ]) {
        expect(text).toContain(`](${ORIGIN}${path})`);
      }
    }
  });

  it('names the MCP server, the .md addresses and the APIs’ OpenAPI (9 Dec 2026)', () => {
    for (const text of [llmsTxt(input()), llmsFullTxt(input())]) {
      expect(text).toContain(
        `- [MCP server](${ORIGIN}/developers/agents#mcp): \`POST ${ORIGIN}/mcp\``,
      );
      expect(text).toContain(`add \`.md\` to any page's address (\`${ORIGIN}/about.md\``);
      expect(text).toContain('https://api.hireadda.in/api/v1/integrations/openapi.json');
      expect(text).toContain('https://api.hireadda.in/api/v1/partner/openapi.json');
      expect(text).toContain('Content-Usage');
    }
    const full = llmsFullTxt(input());
    for (const path of [
      '/.well-known/tdmrep.json',
      '/mcp/server-card',
      '/.well-known/ai-catalog.json',
      '/.well-known/passkey-endpoints',
      '/ads.txt',
      '/sustainability',
    ]) {
      expect(full).toContain(`](${ORIGIN}${path})`);
    }
  });
});

describe('the community feed', () => {
  it('is listed, with its feeds, only while it’s on', () => {
    const on = llmsFullTxt(input());
    for (const feed of Object.values(COMMUNITY_FEEDS))
      expect(on).toContain(`](${ORIGIN}${feed.path})`);
    expect(llmsTxt(input())).toContain(`[Community Feed](${ORIGIN}/community)`);
    const off = [
      llmsTxt(input({ communityOn: false })),
      llmsFullTxt(input({ communityOn: false })),
    ];
    for (const text of off) {
      expect(text).not.toContain(`](${ORIGIN}/community)`);
      expect(text).not.toContain(`${ORIGIN}${COMMUNITY_FEEDS.rss.path}`);
      expect(text).not.toContain('Community Feed posts');
      // The guidelines are always there
      expect(text).toContain(`](${ORIGIN}/community-guidelines)`);
    }
  });
});

it('prices Vendor Connect as the plan cards do', () => {
  expect(planPriceLine(VENDOR_CONNECT)).toBe('₹499 every 15 days, renewing automatically');
  expect(planPriceLine(CANDIDATE_PREMIUM)).toBe('₹199, paid once, for 30 days');
});
