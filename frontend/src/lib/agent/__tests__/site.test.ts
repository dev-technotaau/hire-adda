/** @jest-environment node */
/**
 * The agent features' shared values (lib/agent/site.ts) and every place that
 * repeats them: the meta tags in the root layout, llms.txt, ai.txt and
 * robots.txt's training stance. A change to one without the others fails here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import AgentMetaTags from '@/components/seo/AgentMetaTags';
import {
  AGENT_DOCS_PATH,
  AGENT_SEARCH_PATH,
  agentInfo,
  CONTENT_SIGNAL,
  CONTENT_SIGNAL_NOINDEX,
  siteOrigin,
} from '../site';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('agentInfo', () => {
  it('names the search, its method and its docs, as Cloudflare’s agent: tags do', () => {
    const info = agentInfo('https://hireadda.in');
    expect(info).toMatchObject({
      endpoint: 'https://hireadda.in/.well-known/search?q={query}',
      method: 'GET',
      documentation: 'https://hireadda.in/developers/agents',
    });
    expect(info.instructions).toContain('https://hireadda.in/.well-known/search?q={query}');
    expect(info.instructions).toContain('Accept: text/markdown');
  });

  it('reads the site’s own address, and never a bad one', () => {
    const before = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in/';
    expect(siteOrigin()).toBe('https://hireadda.in');
    process.env.NEXT_PUBLIC_APP_URL = 'not a url';
    expect(siteOrigin()).toBe('http://localhost:3000');
    process.env.NEXT_PUBLIC_APP_URL = before;
  });
});

describe('where the values are repeated', () => {
  it('renders the four agent: meta tags with the shared values', () => {
    const before = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'https://hireadda.in';
    const html = renderToStaticMarkup(createElement(AgentMetaTags));
    const info = agentInfo('https://hireadda.in');
    // As React escapes an attribute's value
    const attr = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#x27;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    for (const name of ['instructions', 'endpoint', 'method', 'documentation'] as const) {
      expect(html).toContain(`<meta name="agent:${name}" content="${attr(info[name])}"/>`);
    }
    // And our API catalog (RFC 9727)
    expect(html).toContain(
      '<link rel="api-catalog" href="https://hireadda.in/.well-known/api-catalog"/>',
    );
    process.env.NEXT_PUBLIC_APP_URL = before;
  });

  it('puts them in every page: the root layout’s head, and the crash page that replaces it', () => {
    for (const file of ['src/app/layout.tsx', 'src/app/global-error.tsx']) {
      expect(read(file)).toContain('<AgentMetaTags />');
    }
    // The only other page shell must not be missed (any new one belongs in this list)
    const shells = fs
      .readdirSync(path.join(ROOT, 'src/app'), { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx$/.test(f) && !f.includes('__tests__'))
      .filter((f) => /<html[\s>]/.test(read(path.join('src/app', f))))
      .map((f) => f.replace(/\\/g, '/'))
      .sort();
    expect(shells).toEqual(['global-error.tsx', 'layout.tsx']);
  });

  it('tells agents a noindex page’s copy is for nothing: not search, AI answers or training', () => {
    expect(CONTENT_SIGNAL_NOINDEX).toBe('ai-train=no, search=no, ai-input=no');
  });

  it('points AI tools to the search in llms.txt, llms-full.txt and ai.txt', () => {
    for (const file of ['public/llms.txt', 'public/llms-full.txt', 'public/ai.txt']) {
      const text = read(file);
      expect(text).toContain(AGENT_SEARCH_PATH);
      expect(text).toContain(AGENT_DOCS_PATH);
    }
  });

  it('says the same about training in Content-Signal as robots.txt and ai.txt', () => {
    // robots.txt's Tier 6 lets training crawlers read every public page, and ai.txt says so
    expect(CONTENT_SIGNAL).toContain('ai-train=yes');
    expect(read('public/ai.txt')).toContain(`(${CONTENT_SIGNAL})`);
    expect(read('src/app/robots.txt/route.ts')).toMatch(
      /Tier 6: AI training crawlers — public surfaces/,
    );
  });
});
