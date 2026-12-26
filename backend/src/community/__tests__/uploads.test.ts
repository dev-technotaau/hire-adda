/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Uploading (PLAN.md 7.4): photos are cleaned and resized, larger files are
 * checked before a post can use them, and the clean-up never touches one
 * that's in use. Link previews too (D13).
 */
import { EventEmitter } from 'events';
import { Readable } from 'stream';
import zlib from 'zlib';
import sharp from 'sharp';
import { fakeDb } from './fake-db';

const db = fakeDb();
const storage = new Map<string, { data: Buffer; type: string; served: any }>();
const notices: Array<{ userId: string | null; message: string }> = [];
const queued: string[] = [];
let failing: string | null = null;

const fail = (what: string) => {
  if (failing === what) throw new Error('storage is down');
};

jest.mock('../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../config/redis', () => ({
  __esModule: true,
  redis: {
    status: 'end',
    get: async () => null,
    set: async () => 'OK',
    del: async () => 1,
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../services/cache-tags', () => ({
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  tagVersions: async () => null,
  bumpTags: async () => undefined,
}));
jest.mock('../../services/permission.service', () => ({
  getEffectivePermissions: async () => ({ grants: [] }),
  resolve: () => false,
}));
jest.mock('../audit', () => ({ communityAudit: jest.fn(async () => undefined) }));
jest.mock('../notify', () => ({
  tellPerson: jest.fn(async (userId: string | null, _key: string, notice: any) => {
    notices.push({ userId, message: notice.message });
  }),
}));
jest.mock('../queue', () => ({
  queueMediaCheck: jest.fn(async (id: string) => {
    queued.push(id);
  }),
}));
jest.mock('../../services/storage.service', () => ({
  isR2Configured: () => true,
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
  getSignedUploadUrl: async (key: string) => `https://storage.example/${key}?signed`,
  putBufferToR2: jest.fn(async (data: Buffer, key: string, type: string, served: any) => {
    fail('put');
    storage.set(key, { data, type, served });
  }),
  copyR2Object: jest.fn(async (from: string, to: string, served: any) => {
    fail('copy');
    const file = storage.get(from);
    if (!file) throw new Error('missing');
    storage.set(to, { ...file, type: served?.contentType ?? file.type, served });
  }),
  deleteFileFromR2: jest.fn(async (key: string) => {
    fail('delete');
    storage.delete(key);
  }),
  readR2ObjectHead: jest.fn(async (key: string, bytes: number) => {
    fail('read');
    const file = storage.get(key);
    if (!file) throw new Error('missing');
    return { head: file.data.subarray(0, bytes), size: file.data.length };
  }),
  getObjectStream: jest.fn(async (key: string, range?: string) => {
    fail('read');
    const file = storage.get(key);
    if (!file) throw new Error('missing');
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(range ?? '') ?? [];
    const part = range ? file.data.subarray(Number(from), Number(to) + 1) : file.data;
    return { body: Readable.from([part]), status: 200 };
  }),
}));

// Link previews: each page is an answer by its address, and some names are private
const pages = new Map<string, { status?: number; headers?: any; body?: Buffer | string }>();
const opened: string[] = [];
const sent: any[] = [];
/** How each was opened: by the crawler's proxy, or straight to the address that was checked */
const ways: Array<{ agent: any; pinned: boolean }> = [];
/** What was opened besides robots.txt */
const pagesOpened = () => opened.filter((address) => !address.endsWith('/robots.txt'));
jest.mock('https', () => ({
  __esModule: true,
  default: {
    request: (options: any, onAnswer: (res: any) => void) => {
      const req: any = new EventEmitter();
      const address = `https://${options.hostname}${options.path}`;
      req.destroy = () => undefined;
      req.end = () => {
        opened.push(address);
        sent.push(options.headers);
        ways.push({ agent: options.agent, pinned: typeof options.lookup === 'function' });
        const page = pages.get(address);
        if (!page) return setImmediate(() => req.emit('error', new Error('refused')));
        const res: any = new EventEmitter();
        res.statusCode = page.status ?? 200;
        res.headers = { 'content-type': 'text/html; charset=utf-8', ...page.headers };
        setImmediate(() => {
          onAnswer(res);
          if (page.body !== undefined) res.emit('data', Buffer.from(page.body as any));
          res.emit('end');
        });
        return undefined;
      };
      return req;
    },
  },
}));
jest.mock('../../services/webhooks/url-safety', () => ({
  ...jest.requireActual('../../services/webhooks/url-safety'),
  resolvePublicAddress: jest.fn(async (host: string) =>
    /private|internal/.test(host)
      ? { ok: false, reason: 'private' }
      : { ok: true, address: '93.184.216.34', family: 4 }
  ),
}));
// Turns with each site, as the job crawler keeps them
const turns = { wait: 0, cooldown: false, blocked: false, taken: [] as number[] };
const cooled: Array<{ site: string; ms: number }> = [];
jest.mock('../../ingest/http/pacing', () => ({
  bucketFor: (host: string) => ({ key: host, intervalMs: 1_000 }),
  getCooldown: async () => (turns.cooldown ? { until: Date.now() + 1, reason: '' } : null),
  reserveSlot: async (_site: string, interval: number) => {
    turns.taken.push(interval);
    return turns.wait;
  },
  setCooldown: async (site: string, until: number) => {
    cooled.push({ site, ms: until - Date.now() });
  },
  sleep: async () => undefined,
}));
jest.mock('../../ingest/http/circuit', () => ({
  circuitOpenUntil: async () => (turns.blocked ? Date.now() + 1 : null),
}));
// The crawler's way out, its daily limits and its log, which previews share
const crawler = { proxy: false, held: false };
const PROXY_AGENT = { proxy: 'the crawler' };
jest.mock('../../utils/egress-proxy', () => ({
  egressState: () => ({ mode: crawler.proxy ? 'proxy' : 'direct' }),
  egressAgent: () => PROXY_AGENT,
}));
const counted = jest.fn(async (_host: string, _context: unknown) => {
  if (crawler.held) throw new Error("Today's new websites are used up");
});
jest.mock('../../ingest/http/guard', () => ({
  mayAsk: (host: string, context: unknown) => counted(host, context),
}));
const written: Array<{ url: string; status: number }> = [];
jest.mock('../../ingest/http/request-log', () => ({
  logRequest: (line: { url: string; status: number }) => {
    written.push({ url: line.url, status: line.status });
  },
}));
let locked = false;
jest.mock('../../utils/distributed-lock', () => ({
  acquireLock: jest.fn(async () => (locked ? null : 'token')),
  releaseLock: jest.fn(async () => true),
}));

import { cleanUploads, CLEAN_UP_KEY } from '../clean-up';
import { forgetRobots } from '../../ingest/http/robots';
import { previewLink, readPage, retryAfterMs, unpack } from '../link-preview';
import { dropFiles, finishDeleting, keysOf, noteFiles, removeFiles } from '../media';
import { DEFAULT_SETTINGS } from '../settings';
import {
  checkUpload,
  finishUpload,
  giveUpUpload,
  INCOMING,
  safeName,
  startUpload,
  storePhoto,
} from '../uploads';
import { staff, uuid } from './fixtures';

const actor = staff(uuid(1));
const media = () => db.tables.communityMedia.rows() as any[];

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#1e5caf' } });

beforeEach(() => {
  db.reset();
  storage.clear();
  pages.clear();
  notices.length = 0;
  queued.length = 0;
  opened.length = 0;
  ways.length = 0;
  written.length = 0;
  counted.mockClear();
  Object.assign(crawler, { proxy: false, held: false });
  failing = null;
  locked = false;
});

describe('photos', () => {
  it('lose their location and camera details, and are turned upright', async () => {
    const photo = await picture(1200, 800)
      .withExif({
        IFD0: { Make: 'SecretCamera' },
        IFD3: { GPSLatitude: '28/1 37/1 0/1', GPSLongitude: '77/1 22/1 0/1' },
      })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(photo).metadata()).orientation).toBe(6);
    expect(photo.includes('SecretCamera')).toBe(true);

    const view = await storePhoto({ buffer: photo, originalname: 'noida.jpg' }, 'IMAGE', actor);
    expect(view).toMatchObject({ kind: 'IMAGE', status: 'READY', mimeType: 'image/webp' });
    expect(storage.size).toBeGreaterThan(0);
    for (const [key, file] of storage) {
      expect(key).toMatch(/^community\/\d{4}-\d{2}\/[0-9a-f-]{36}\.webp$/);
      const meta = await sharp(file.data).metadata();
      expect(meta.exif).toBeUndefined();
      expect(file.data.includes('SecretCamera')).toBe(false);
      // Filmed on its side: taller than it's wide once it's upright
      expect(meta.height as number).toBeGreaterThan(meta.width as number);
      expect(file.served.cacheControl).toBe('public, max-age=86400');
    }
  });

  it('are kept at 480, 960 and 1600 pixels, and never made larger', async () => {
    const big = await picture(3000, 1500).png().toBuffer();
    const view = await storePhoto({ buffer: big }, 'IMAGE', actor);
    expect(view).toMatchObject({ width: 1600, height: 800 });
    expect(view.sizes.map((s) => s.width)).toEqual([480, 960, 1600]);
    expect(view.url).toBe(view.sizes[2].url);

    const small = await picture(700, 400).png().toBuffer();
    const smallView = await storePhoto({ buffer: small }, 'IMAGE', actor);
    expect(smallView).toMatchObject({ width: 700, height: 400 });
    expect(smallView.sizes.map((s) => s.width)).toEqual([480, 700]);
    expect(smallView.blur).toMatch(/^data:image\/webp;base64,/);
  });

  it('are refused, with what to do, when they can’t be used', async () => {
    const refused = (buffer: Buffer) =>
      storePhoto({ buffer }, 'IMAGE', actor).then(
        () => 'accepted',
        (err) => err.message
      );
    const heic = Buffer.concat([
      Buffer.from([0, 0, 0, 20]),
      Buffer.from('ftypheic\0\0\0\0mif1'),
      Buffer.alloc(50),
    ]);
    expect(await refused(heic)).toMatch(/HEIC.*Most Compatible/);
    expect(await refused(Buffer.from('<svg onload="x()"></svg>'))).toMatch(/Add the photo as/);
    expect(await refused(Buffer.alloc(10 * 1024 * 1024 + 1))).toMatch(/up to 10 MB/);
    expect(await refused(await picture(20, 20).png().toBuffer())).toMatch(/too small/);
    const cut = (await picture(800, 800).jpeg().toBuffer()).subarray(0, 900);
    expect(await refused(cut)).toMatch(/couldn’t be read/);
    expect(media()).toEqual([]);
  });

  it('say so when storage fails, and leave what was stored for the clean-up', async () => {
    failing = 'put';
    const photo = await picture(500, 500).png().toBuffer();
    await expect(storePhoto({ buffer: photo }, 'IMAGE', actor)).rejects.toMatchObject({
      statusCode: 503,
      code: 'COMMUNITY_STORAGE_UNAVAILABLE',
    });
    expect(media()[0]).toMatchObject({ status: 'FAILED' });
    expect(media()[0].deleteAfter).not.toBeNull();
    expect(keysOf(media()[0]).length).toBeGreaterThan(0);
  });

  it('can be switched off in Settings', async () => {
    await db.prisma.systemConfig.create({
      data: { key: 'community.settings', value: { posting: { photos: false } } },
    });
    const photo = await picture(500, 500).png().toBuffer();
    await expect(storePhoto({ buffer: photo }, 'IMAGE', actor)).rejects.toMatchObject({
      code: 'COMMUNITY_UPLOAD_OFF',
    });
    // The publisher's logo and covers still work
    await expect(storePhoto({ buffer: photo }, 'PICTURE', actor)).resolves.toBeDefined();
  });
});

describe('videos, audio and files', () => {
  const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF');

  async function send(fileName: string, data: Buffer, kind: 'FILE' | 'AUDIO' | 'VIDEO' = 'FILE') {
    const upload = await startUpload({ kind, fileName, size: data.length }, actor);
    const key = (media().find((m) => m.id === upload.id) as any).files.incoming;
    storage.set(key, { data, type: upload.contentType, served: {} });
    return { ...upload, key };
  }

  it('go to a temporary place, and are kept only once they’re checked', async () => {
    const { id, key } = await send('Job details 98765 43210.pdf', PDF);
    expect(key.startsWith(INCOMING)).toBe(true);
    expect(await finishUpload(id, {}, actor)).toMatchObject({ status: 'PROCESSING', url: null });
    expect(queued).toEqual([id]);

    await checkUpload(id);
    const [row] = media();
    expect(row).toMatchObject({ status: 'READY', mimeType: 'application/pdf', pages: 1 });
    expect(row.files.incoming).toBeUndefined();
    expect(row.files.main).toMatch(/^community\/\d{4}-\d{2}\//);
    expect([...storage.keys()]).toEqual([row.files.main]);
    expect(storage.get(row.files.main)?.served).toMatchObject({
      contentType: 'application/pdf',
      contentDisposition: 'inline',
    });
  });

  it('download under their own name, without any number in it', async () => {
    const { id } = await send('रवि 98765 43210.txt', Buffer.from('Details'));
    await finishUpload(id, {}, actor);
    await checkUpload(id);
    const { served } = storage.get(media()[0].files.main) as any;
    expect(served.contentDisposition).toMatch(/^attachment; filename="[\x20-\x7e]+"/);
    expect(served.contentDisposition).toContain(`filename*=UTF-8''${encodeURIComponent('रवि')}`);
    expect(decodeURIComponent(served.contentDisposition)).not.toMatch(/98765|43210/);
  });

  it('that fail their check never reach a post, and the uploader is told why', async () => {
    const { id, key } = await send(
      'offer.pdf',
      Buffer.from('%PDF-1.7\n1 0 obj << /S /JavaScript >> endobj')
    );
    await finishUpload(id, {}, actor);
    await checkUpload(id);
    await checkUpload(id);
    expect(media()[0]).toMatchObject({ status: 'FAILED' });
    expect(media()[0].error).toMatch(/scripts/);
    expect(storage.has(key)).toBe(false);
    expect(notices).toEqual([
      { userId: actor.id, message: expect.stringMatching(/offer\.pdf.*scripts/) },
    ]);
  });

  it('are judged by their bytes, whatever they’re called', async () => {
    const { id } = await send('song.mp3', Buffer.from('<script>alert(1)</script>'), 'AUDIO');
    await finishUpload(id, {}, actor);
    await checkUpload(id);
    expect(media()[0].status).toBe('FAILED');
  });

  it('are tried again when storage fails, then given up with a notice', async () => {
    const { id, key } = await send('jobs.pdf', PDF);
    await finishUpload(id, {}, actor);
    failing = 'copy';
    await expect(checkUpload(id)).rejects.toThrow();
    const place = media()[0].files.main;
    expect(media()[0].status).toBe('PROCESSING');
    failing = null;
    await checkUpload(id);
    // Copied to the same place it was going to, so nothing is left behind
    expect(media()[0]).toMatchObject({ status: 'READY', files: { main: place } });

    const second = await send('more.pdf', PDF);
    await finishUpload(second.id, {}, actor);
    await giveUpUpload(second.id);
    expect(media()[1]).toMatchObject({ status: 'FAILED' });
    expect(notices).toHaveLength(1);
    expect(storage.has(key)).toBe(false);
  });

  it('are refused before they’re sent when they can’t be used', async () => {
    const why = (kind: 'FILE' | 'AUDIO' | 'VIDEO', fileName: string, size = 100) =>
      startUpload({ kind, fileName, size }, actor).then(
        () => 'accepted',
        (err) => err.message
      );
    expect(await why('FILE', 'old.doc')).toMatch(/Save it as \.docx/);
    expect(await why('FILE', 'sheet.xlsm')).toMatch(/macros/);
    expect(await why('FILE', 'page.html')).toMatch(/Add a PDF/);
    expect(await why('FILE', 'drawing.svg')).toMatch(/Add a PDF/);
    expect(await why('FILE', 'big.pdf', 21 * 1024 * 1024)).toMatch(/up to 20 MB/);
    expect(await why('VIDEO', 'big.mp4', 101 * 1024 * 1024)).toMatch(/up to 100 MB/);
    expect(await why('VIDEO', 'film.avi')).toMatch(/MP4 or WebM/);
    expect(media()).toEqual([]);
  });

  it('can only be finished by whoever started them, once they’ve arrived', async () => {
    const upload = await startUpload({ kind: 'FILE', fileName: 'a.pdf', size: 10 }, actor);
    await expect(finishUpload(upload.id, {}, actor)).rejects.toMatchObject({
      code: 'COMMUNITY_UPLOAD_INCOMPLETE',
    });
    await expect(finishUpload(upload.id, {}, staff(uuid(2)))).rejects.toMatchObject({
      code: 'COMMUNITY_MEDIA_GONE',
    });
  });

  it('have safe names', () => {
    expect(safeName('../../etc/passwd', '.txt')).toBe('passwd.txt');
    expect(safeName('a"b;c.pdf', '.pdf')).toBe('a_b_c.pdf');
    expect(safeName('नौकरी की जानकारी.pdf', '.pdf')).toBe('नौकरी की जानकारी.pdf');
    expect(safeName('', '.pdf')).toBe('file.pdf');
  });
});

describe('the nightly clean-up', () => {
  const now = new Date('2026-12-10T21:00:00Z');

  it('counts only uploads that no post, edit, version, batch or setting uses', async () => {
    const unused = [
      { id: uuid(5), kind: 'IMAGE', fileName: 'a', storedBytes: 100, createdAt: new Date(0) },
    ];
    db.onQuery.answer = (sql) => (sql.includes('FROM "CommunityMedia" m') ? unused : undefined);
    await db.prisma.systemConfig.create({
      data: {
        key: 'community.settings',
        value: { storage: { deleteUnused: true }, publisher: { logoId: uuid(9) } },
      },
    });
    const report = await cleanUploads(now);
    expect(report).toMatchObject({ deleting: true, unused: 1, unusedBytes: 100 });

    const finding = db.executed.find((q) => q.sql.startsWith('SELECT m."id"'));
    const marking = db.executed.find((q) => q.sql.startsWith('UPDATE "CommunityMedia"'));
    // Marking checks everything that finding does, so one used since then is left alone
    const conditions = (sql = '') => sql.slice(sql.indexOf('m."deleteAfter" IS NULL'));
    expect(conditions(marking?.sql)).toBe(conditions(finding?.sql).replace(/ ORDER BY.*$/, ''));
    for (const used of ['CommunityPost" p', 'CommunityPostVersion" v', 'CommunityImportItem" i']) {
      expect(finding?.sql).toMatch(
        new RegExp(`NOT EXISTS \\( SELECT 1 FROM "${used} WHERE \\w\\."mediaIds" @> ARRAY`)
      );
    }
    expect(finding?.values).toContain(uuid(9));
    const twoDaysAgo = new Date('2026-12-08T21:00:00Z');
    expect(finding?.values.filter((v) => v instanceof Date)).toEqual([twoDaysAgo, twoDaysAgo]);
  });

  it('only lists what it would delete until it’s switched on', async () => {
    await dropFiles(['community/2026-11/deleted-post.webp']);
    storage.set('community/2026-11/deleted-post.webp', {
      data: Buffer.from('x'),
      type: 'image/webp',
      served: {},
    });
    expect(DEFAULT_SETTINGS.storage.deleteUnused).toBe(false);
    const later = new Date(Date.now() + 60_000);
    const report = await cleanUploads(later);
    expect(report).toMatchObject({ deleting: false, marked: 1, deleted: 0 });
    expect(storage.size).toBe(1);
    expect(db.executed.some((q) => q.sql.startsWith('UPDATE'))).toBe(false);
    expect(db.tables.systemConfig.rows().find((r) => r.key === CLEAN_UP_KEY)?.value).toMatchObject({
      deleting: false,
    });

    await db.prisma.systemConfig.create({
      data: { key: 'community.settings', value: { storage: { deleteUnused: true } } },
    });
    expect(await cleanUploads(later)).toMatchObject({ deleting: true, deleted: 1 });
    expect(storage.size).toBe(0);
  });

  it('never deletes anything outside the feed’s own folder', async () => {
    for (const key of ['resumes/cv.pdf', 'communityx/a.webp', '../community/a', '']) {
      storage.set(key, { data: Buffer.from('x'), type: 'x', served: {} });
    }
    await removeFiles(['resumes/cv.pdf', 'communityx/a.webp', '../community/a', '']);
    await db.prisma.communityMedia.create({
      data: {
        kind: 'FILE',
        files: { main: 'resumes/cv.pdf' },
        deleteAfter: new Date(0),
      },
    });
    await finishDeleting(10, now);
    expect(storage.size).toBe(4);
  });

  it('keeps a row until every one of its files is gone', async () => {
    storage.set('community/a', { data: Buffer.from('x'), type: 'x', served: {} });
    await dropFiles(['community/a']);
    failing = 'delete';
    expect(await finishDeleting(10, new Date(Date.now() + 1_000))).toEqual({ deleted: 0, left: 1 });
    expect(media()).toHaveLength(1);
    failing = null;
    expect(await finishDeleting(10, new Date(Date.now() + 1_000))).toEqual({ deleted: 1, left: 0 });
    expect(media()).toHaveLength(0);
  });

  it('leaves files that are still being stored for a day', async () => {
    await noteFiles(['community/new']);
    expect((await cleanUploads(new Date())).marked).toBe(0);
    expect((await cleanUploads(new Date(Date.now() + 25 * 60 * 60_000))).marked).toBe(1);
  });

  it('gives up uploads that never finished', async () => {
    await startUpload({ kind: 'FILE', fileName: 'a.pdf', size: 10 }, actor);
    await cleanUploads(new Date(Date.now() + 25 * 60 * 60_000));
    expect(media()[0]).toMatchObject({ status: 'FAILED' });
  });
});

describe('link previews (D13)', () => {
  const page = (head: string) => `<html><head>${head}</head><body></body></html>`;
  const ROBOTS = 'https://abc.in/robots.txt';

  beforeEach(async () => {
    sent.length = 0;
    cooled.length = 0;
    Object.assign(turns, { wait: 0, cooldown: false, blocked: false, taken: [] });
    await forgetRobots('https://abc.in');
    pages.set(ROBOTS, { status: 404 });
  });

  it('read a page’s title, description and picture, once each', async () => {
    const image = await picture(800, 400).jpeg().toBuffer();
    pages.set('https://abc.in/jobs', {
      body: page(
        '<title>Ignored</title><meta property="og:title" content="Jobs &amp; careers">' +
          '<meta name="description" content="Work with us"><meta property="og:image" content="/p.jpg">' +
          '<meta property="og:site_name" content="ABC Foods">'
      ),
    });
    pages.set('https://abc.in/p.jpg', { headers: { 'content-type': 'image/jpeg' }, body: image });
    const preview = await previewLink('https://abc.in/jobs', actor);
    expect(preview).toMatchObject({
      found: true,
      title: 'Jobs & careers',
      description: 'Work with us',
      site: 'ABC Foods',
    });
    expect(preview.picture?.mimeType).toBe('image/webp');
    expect(opened).toEqual([ROBOTS, 'https://abc.in/jobs', 'https://abc.in/p.jpg']);
    // Who we are, as the /bot page says
    for (const headers of sent) {
      expect(headers).toMatchObject({
        'User-Agent': 'HireAddaBot/1.0 (+https://hireadda.in/bot)',
        From: 'bot@hireadda.in',
      });
    }
  });

  it('leave by the crawler’s own server, never from ours, once it is set up', async () => {
    await forgetRobots('https://acme.in');
    pages.set('https://acme.in/robots.txt', { status: 404 });
    pages.set('https://acme.in/', { body: '<title>Acme</title>' });
    crawler.proxy = true;
    expect(await previewLink('https://acme.in/', actor)).toMatchObject({ found: true });
    expect(ways.length).toBeGreaterThan(0);
    // The proxy looks the name up itself, and refuses an address that isn't public
    for (const way of ways) expect(way).toEqual({ agent: PROXY_AGENT, pinned: false });

    // A development machine without it: straight to the address that was checked
    ways.length = 0;
    crawler.proxy = false;
    await forgetRobots('https://acme.in');
    await previewLink('https://acme.in/', actor);
    for (const way of ways) expect(way).toEqual({ agent: false, pinned: true });
  });

  it('count among the crawler’s websites of the day, and are in its log', async () => {
    await forgetRobots('https://acme.in');
    pages.set('https://acme.in/robots.txt', { status: 404 });
    pages.set('https://acme.in/', { body: '<title>Acme</title>' });
    await previewLink('https://acme.in/', actor);
    expect(counted).toHaveBeenCalledWith('acme.in', { purpose: 'preview', person: true });
    expect(written).toEqual([
      { url: 'https://acme.in/robots.txt', status: 404 },
      { url: 'https://acme.in/', status: 200 },
    ]);

    // The day's new websites are used up: nothing is asked, and staff write the title
    opened.length = 0;
    crawler.held = true;
    await forgetRobots('https://acme.in');
    expect(await previewLink('https://acme.in/', actor)).toMatchObject({ found: false });
    expect(opened).toEqual([]);
  });

  it('follow robots.txt for the page and its picture, and wait between requests', async () => {
    pages.set(ROBOTS, {
      headers: { 'content-type': 'text/plain' },
      body: 'User-agent: HireAddaBot\nDisallow: /private\nCrawl-delay: 3\n',
    });
    pages.set('https://abc.in/private/jobs', { body: page('<title>No</title>') });
    expect((await previewLink('https://abc.in/private/jobs', actor)).found).toBe(false);
    expect(pagesOpened()).toEqual([]);

    pages.set('https://abc.in/jobs', {
      body: page('<title>Jobs</title><meta property="og:image" content="/private/p.jpg">'),
    });
    expect(await previewLink('https://abc.in/jobs', actor)).toMatchObject({
      title: 'Jobs',
      picture: null,
    });
    expect(pagesOpened()).toEqual(['https://abc.in/jobs']);
    // robots.txt itself is read once, at the usual pace, and the page at its Crawl-delay
    expect(opened.filter((address) => address === ROBOTS)).toHaveLength(1);
    expect(turns.taken).toEqual([1_000, 3_000]);
  });

  it('follow a redirect only where that site’s robots.txt allows', async () => {
    await forgetRobots('https://other.example');
    pages.set('https://abc.in/go', {
      status: 302,
      headers: { location: 'https://other.example/page' },
    });
    pages.set('https://other.example/robots.txt', { body: 'User-agent: *\nDisallow: /' });
    expect((await previewLink('https://abc.in/go', actor)).found).toBe(false);
    expect(pagesOpened()).toEqual(['https://abc.in/go']);
  });

  it('stay away when robots.txt can’t be read', async () => {
    pages.set('https://abc.in/', { body: page('<title>Hi</title>') });
    pages.set(ROBOTS, { status: 500 });
    expect((await previewLink('https://abc.in/', actor)).found).toBe(false);
    await forgetRobots('https://abc.in');
    // No answer at all isn't kept as the site's own, so the next one asks again
    pages.delete(ROBOTS);
    expect((await previewLink('https://abc.in/', actor)).found).toBe(false);
    pages.set(ROBOTS, { status: 404 });
    expect((await previewLink('https://abc.in/', actor)).title).toBe('Hi');
  });

  it('leave a site alone when it’s blocked us, asked us to wait, or our turn is far off', async () => {
    pages.set('https://abc.in/', { body: page('<title>Hi</title>') });
    for (const why of [{ cooldown: true }, { blocked: true }, { wait: 5_001 }]) {
      Object.assign(turns, { wait: 0, cooldown: false, blocked: false }, why);
      expect((await previewLink('https://abc.in/', actor)).found).toBe(false);
    }
    expect(opened).toEqual([]);
  });

  it('wait as long as a site asks, up to an hour', async () => {
    pages.set('https://abc.in/', { status: 429, headers: { 'retry-after': '120' } });
    expect((await previewLink('https://abc.in/', actor)).found).toBe(false);
    expect(cooled).toEqual([{ site: 'abc.in', ms: expect.closeTo(120_000, -3) }]);

    const now = Date.parse('2026-12-01T10:00:00Z');
    expect(retryAfterMs('Tue, 01 Dec 2026 10:05:00 GMT', now)).toBe(300_000);
    expect(retryAfterMs('999999', now)).toBe(3_600_000);
    for (const none of [null, '', '0', 'soon', 'Tue, 01 Dec 2026 09:00:00 GMT']) {
      expect(retryAfterMs(none, now)).toBeNull();
    }
  });

  it('never open a private address, straight away or through a redirect', async () => {
    await expect(previewLink('https://127.0.0.1/admin', actor)).rejects.toMatchObject({
      code: 'COMMUNITY_BAD_LINK',
    });
    expect((await previewLink('https://private.example.com/', actor)).found).toBe(false);
    expect(opened).toEqual([]);

    for (const location of [
      'https://internal.example.com/',
      'http://169.254.169.254/latest/meta-data/',
      'https://[::1]/',
      'file:///etc/passwd',
      'https://user:pass@abc.in/',
      'https://abc.in:8080/',
    ]) {
      opened.length = 0;
      pages.set('https://abc.in/go', { status: 302, headers: { location } });
      expect((await previewLink('https://abc.in/go', actor)).found).toBe(false);
      expect(pagesOpened()).toEqual(['https://abc.in/go']);
    }
  });

  it('follow up to 3 redirects, and no more', async () => {
    const hop = (n: number) => `https://abc.in/${n}`;
    for (let n = 0; n < 5; n++) {
      pages.set(hop(n), { status: 301, headers: { location: `/${n + 1}` } });
    }
    pages.set(hop(3), { body: page('<title>Found it</title>') });
    expect((await previewLink(hop(0), actor)).title).toBe('Found it');
    pages.set(hop(3), { status: 301, headers: { location: '/4' } });
    opened.length = 0;
    expect((await previewLink(hop(0), actor)).found).toBe(false);
    expect(pagesOpened()).toHaveLength(4);
  });

  it('don’t try again when a site refuses, or isn’t a page', async () => {
    for (const answer of [
      { status: 403 },
      { status: 429 },
      { headers: { 'content-type': 'application/pdf' }, body: '%PDF' },
    ]) {
      opened.length = 0;
      pages.set('https://abc.in/', answer);
      expect(await previewLink('abc.in', actor)).toMatchObject({ found: false, site: 'abc.in' });
      expect(pagesOpened()).toHaveLength(1);
    }
  });

  it('run one at a time, and never for a link that is someone’s number', async () => {
    await expect(previewLink('https://wa.me/919876543210', actor)).rejects.toMatchObject({
      code: 'COMMUNITY_CONTACT_LINK',
    });
    expect(opened).toEqual([]);
  });

  it('can’t be made to open something huge', () => {
    const bomb = zlib.gzipSync(Buffer.alloc(5_000_000));
    expect(unpack(bomb, 'gzip', 1_000_000)).toBeNull();
    expect(unpack(zlib.gzipSync('hello'), 'gzip', 100)?.toString()).toBe('hello');
    expect(unpack(zlib.brotliCompressSync('hello'), 'br', 100)?.toString()).toBe('hello');
    expect(unpack(Buffer.from('x'), 'zstd', 100)).toBeNull();
  });

  it('keep text as text', () => {
    const details = readPage(
      page('<title>  A   &lt;script&gt; title </title>'),
      new URL('https://www.abc.in/x')
    );
    expect(details).toEqual({
      title: 'A <script> title',
      description: '',
      site: 'abc.in',
      picture: null,
    });
  });
});
