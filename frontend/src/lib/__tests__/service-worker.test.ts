/**
 * @jest-environment node
 */
/** The real service worker (public/sw.js) in a stand-in browser: the page someone gets without a connection */
import { readFileSync } from 'fs';
import { join } from 'path';

const SITE = 'https://hireadda.in';
const CODE = readFileSync(join(process.cwd(), 'public/sw.js'), 'utf8');
const DAY = 24 * 3_600_000;

type Key = string | { url: string };
const href = (key: Key) => new URL(typeof key === 'string' ? key : key.url, SITE).href;

/** Keeps its entries in the order they came, as a browser's does */
class MockCache {
  kept = new Map<string, Response>();
  async put(key: Key, res: Response) {
    this.kept.delete(href(key));
    this.kept.set(href(key), res);
  }
  match = async (key: Key) => this.kept.get(href(key))?.clone();
  delete = async (key: Key) => this.kept.delete(href(key));
  keys = async () => [...this.kept.keys()].map((url) => ({ url }));
}

function browser() {
  const stores = new Map<string, MockCache>();
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new MockCache());
      return stores.get(name)!;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (key: Key) => {
      for (const cache of stores.values()) {
        const found = await cache.match(key);
        if (found) return found;
      }
      return undefined;
    },
  };
  const site = { release: 1, online: true, asked: [] as string[] };
  const fetch = async (key: Key) => {
    const { pathname } = new URL(href(key));
    site.asked.push(pathname);
    if (!site.online) throw new TypeError('Failed to fetch');
    const style = `/_next/static/css/r${site.release}.css`;
    const body =
      pathname === '/offline'
        ? `<link rel="stylesheet" href="${style}"/>You're Offline, release ${site.release}`
        : `page ${pathname}`;
    return new Response(body, { headers: { date: new Date().toUTCString() } });
  };
  const listeners: Record<string, (event: unknown) => void> = {};
  const self = {
    location: { origin: SITE },
    addEventListener: (type: string, on: (event: unknown) => void) => {
      listeners[type] = on;
    },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
    registration: {},
  };
  new Function('self', 'caches', 'fetch', CODE)(self, caches, fetch);

  const fire = async (type: string, event: object = {}) => {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    listeners[type]({
      preloadResponse: Promise.resolve(undefined),
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      respondWith: (p: Promise<Response>) => {
        answer = p;
      },
      ...event,
    });
    const res = await answer;
    await Promise.all(waits);
    // What it does after it has answered
    for (let i = 0; i < 5; i++) await new Promise(setImmediate);
    return res;
  };
  const get = (path: string, over: object) =>
    fire('fetch', {
      request: { method: 'GET', url: SITE + path, headers: new Headers(), ...over },
    });
  return {
    site,
    stores,
    install: () => fire('install'),
    visit: (path: string) => get(path, { mode: 'navigate', destination: 'document' }),
    style: (path: string) => get(path, { mode: 'no-cors', destination: 'style' }),
    pages: () => [...stores.get('ha-pages-v8')!.kept.keys()].map((url) => url.replace(SITE, '')),
  };
}

afterEach(() => jest.restoreAllMocks());

it('shows our offline page to someone who has read a lot of pages before', async () => {
  const { site, install, visit, pages } = browser();
  await install();
  for (let i = 0; i < 45; i++) await visit(`/jobs/job-${i}`);
  // Thirty pages are kept, the last ones, and the essentials beside them
  expect(pages().filter((path) => path.startsWith('/jobs/'))).toHaveLength(30);
  expect(pages()).toContain('/jobs/job-44');
  expect(pages()).not.toContain('/jobs/job-0');
  site.online = false;
  expect(await (await visit('/companies'))!.text()).toContain("You're Offline");
  expect(await (await visit('/jobs/job-44'))!.text()).toBe('page /jobs/job-44');
});

it('keeps the offline page’s styles with it, whatever the static cache drops', async () => {
  const { site, install, style, stores } = browser();
  await install();
  for (let i = 0; i < 90; i++) await style(`/_next/static/chunks/${i}.css`);
  expect(stores.get('ha-static-v8')!.kept.has(`${SITE}/_next/static/css/r1.css`)).toBe(false);
  site.online = false;
  expect((await style('/_next/static/css/r1.css'))!.ok).toBe(true);
  // A file nobody kept is an error, not nothing
  expect((await style('/_next/static/css/unknown.css'))!.type).toBe('error');
});

it('renews the offline page once a week, and drops the styles of the old one', async () => {
  const { site, install, visit, pages } = browser();
  await install();
  const now = Date.now();
  site.release = 2;
  site.asked.length = 0;
  jest.spyOn(Date, 'now').mockReturnValue(now + 6 * DAY);
  await visit('/jobs');
  expect(site.asked).not.toContain('/offline');
  jest.spyOn(Date, 'now').mockReturnValue(now + 8 * DAY);
  await visit('/about');
  expect(site.asked).toContain('/offline');
  expect(pages().filter((path) => path.endsWith('.css'))).toEqual(['/_next/static/css/r2.css']);
  site.online = false;
  expect(await (await visit('/pricing'))!.text()).toContain('release 2');
});
