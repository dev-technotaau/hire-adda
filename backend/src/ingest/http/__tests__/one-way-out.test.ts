/**
 * One way out for the crawler (26 Dec 2026): whatever asks other sites under
 * HireAddaBot's name goes by its proxy, and nothing in the engine asks a site by
 * itself. New code that forgets fails here, before it can crawl from the VPS.
 */
import fs from 'fs';
import path from 'path';

const SRC = path.join(__dirname, '..', '..', '..');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['__tests__', '__mocks__'].includes(entry.name) ? [] : sources(full);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}
const files = sources(SRC).map((full) => ({
  file: path.relative(SRC, full).split(path.sep).join('/'),
  text: fs.readFileSync(full, 'utf8'),
}));
const using = (word: RegExp, inside = '') =>
  files.filter((f) => f.file.startsWith(inside) && word.test(f.text)).map((f) => f.file);

it('uses its name only in code that goes by the proxy', () => {
  const named = using(/['`]HireAddaBot\/|\bBOT_USER_AGENT\b/).filter(
    // The name itself; a sentence about it in the census's report
    (file) => !['ingest/http/identity.ts', 'scripts/census/report.ts'].includes(file)
  );
  expect(named.sort()).toEqual([
    'community/link-preview.ts',
    'ingest/http/client.ts',
    'ingest/http/proxy-watch.ts',
    'scripts/census/http.ts',
  ]);
  for (const file of named) {
    expect({ file, byProxy: using(/\begress(Fetch|Agent)\b/).includes(file) }).toEqual({
      file,
      byProxy: true,
    });
  }
});

it('asks no site by itself anywhere in the engine: only Google, for its Indexing API', () => {
  // `ctx.http.request(…)` is the engine's own client; Node's and libraries' come by an import
  const direct = using(
    /(await|return|=|\()\s*fetch\(|from '(node:)?https?'|from '(undici|axios|got|node-fetch)'/,
    'ingest/'
  );
  expect(direct).toEqual(['ingest/seo/ramp.ts']);
  const ramp = files.find((f) => f.file === 'ingest/seo/ramp.ts')!.text;
  for (const [, host] of ramp.matchAll(/fetch\(\s*['`]https:\/\/([^/'`]+)/g)) {
    expect(host).toMatch(/\.googleapis\.com$/);
  }
});
