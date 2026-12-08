/** @jest-environment node */
/**
 * Every page the agent search can answer with is a real page (lib/agent/search/pages.ts):
 * a page.tsx in src/app at that path, no duplicates, nothing private.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AGENT_PAGES } from '../pages';

const APP = path.join(__dirname, '..', '..', '..', '..', 'app');

describe('AGENT_PAGES', () => {
  it.each(AGENT_PAGES.map((p) => [p.path]))('%s is a page', (pagePath) => {
    expect(fs.existsSync(path.join(APP, ...pagePath.split('/').filter(Boolean), 'page.tsx'))).toBe(
      true,
    );
  });

  it('holds every page of the sitemap’s own list, so the search can offer any of them (8 Dec 2026)', () => {
    const sitemap = fs.readFileSync(path.join(APP, 'sitemap.ts'), 'utf8');
    const list = /const STATIC_ENTRIES[^=]*=\s*\[([\s\S]*?)\n\];/.exec(sitemap)?.[1] ?? '';
    const listed = [...list.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]);
    expect(listed.length).toBeGreaterThan(20);
    const ours = new Set(AGENT_PAGES.map((p) => p.path));
    expect(listed.filter((p) => !ours.has(p))).toEqual([]);
  });

  it('lists each page once, with words to find it by, and no dashboard', () => {
    const paths = AGENT_PAGES.map((p) => p.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const page of AGENT_PAGES) {
      expect(page.title.trim()).not.toBe('');
      expect(page.description.trim()).not.toBe('');
      expect(page.keywords.length).toBeGreaterThan(0);
      expect(page.path).not.toMatch(
        /^\/(candidate|employer|admin|super-admin|auth|portal|api)(\/|$)/,
      );
    }
  });
});
