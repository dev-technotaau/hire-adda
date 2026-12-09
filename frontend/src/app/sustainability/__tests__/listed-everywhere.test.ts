/**
 * /sustainability (9 Dec 2026) is in every list a public page belongs in:
 * the public routes, the proxy's public pages, robots.txt and ai.txt, the
 * sitemap, the site map page, /legal, llms.txt, the agent search's pages and
 * the structured-data check. carbon.txt names it as our disclosure.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PUBLIC_ROUTES, ROUTES } from '@/constants/routes';
import { PUBLIC_ALLOW_PATHS } from '@/lib/crawl-policy';
import { llmsFullTxt } from '@/lib/llms/build';
import { carbonTxt, SUSTAINABILITY_PATH } from '@/lib/sustainability';

const ROOT = path.resolve(__dirname, '../../../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

it('is one path everywhere', () => {
  expect(ROUTES.PUBLIC.SUSTAINABILITY).toBe(SUSTAINABILITY_PATH);
  expect(SUSTAINABILITY_PATH).toBe('/sustainability');
});

it('is a public page that opens without signing in, crawlers welcome', () => {
  expect(PUBLIC_ROUTES).toContain(SUSTAINABILITY_PATH);
  expect(read('src/proxy.ts')).toContain(`'${SUSTAINABILITY_PATH}'`);
  expect(PUBLIC_ALLOW_PATHS).toContain(SUSTAINABILITY_PATH);
});

it.each([
  ['the sitemap', 'src/app/sitemap.ts', `path: '${SUSTAINABILITY_PATH}'`],
  ['the site map page', 'src/app/site-map/page.tsx', `href: '${SUSTAINABILITY_PATH}'`],
  ['/legal', 'src/app/legal/page.tsx', 'ROUTES.PUBLIC.SUSTAINABILITY'],
  ['the agent search', 'src/lib/agent/search/pages.ts', `path: '${SUSTAINABILITY_PATH}'`],
  ['the structured-data check', 'scripts/validate-structured-data.mjs', `'${SUSTAINABILITY_PATH}'`],
])('is listed in %s', (_name, file, needle) => {
  expect(read(file)).toContain(needle);
});

it('is in llms-full.txt, and carbon.txt names it as our disclosure', () => {
  const full = llmsFullTxt({
    origin: 'https://hireadda.in',
    plans: [],
    counts: null,
    communityOn: false,
  });
  expect(full).toContain('](https://hireadda.in/sustainability)');
  expect(carbonTxt('https://hireadda.in')).toContain(
    'doc_type = "sustainability-page", url = "https://hireadda.in/sustainability"',
  );
});
