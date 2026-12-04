/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A Bulk Post batch from start to finish (PLAN.md 6.7): what's added, its
 * posts to check, posting them once each, and cancelling, carrying on with
 * and undoing it. Its posts go through the same code as any other.
 */
import { countGroups, fakeDb } from '../../__tests__/fake-db';

const db = fakeDb();
const audited: Array<{ action: string; entityId: string; details?: any }> = [];
const notices: Array<{ userId: string | null; title: string; message: string; type: string }> = [];
const grants = new Map<string, string[]>();

jest.mock('../../../config/prisma', () => ({
  __esModule: true,
  default: db.prisma,
  prisma: db.prisma,
}));
jest.mock('../../../config/redis', () => ({ __esModule: true, redis: { status: 'end' } }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../../config/env', () => ({
  env: {
    NODE_ENV: 'test',
    JWT_SECRET: 'a-test-secret-that-is-long-enough-to-use',
    NEXT_PUBLIC_APP_URL: 'https://hireadda.in',
  },
}));
jest.mock('../../../services/audit.service', () => ({
  AuditService: {
    log: jest.fn(async (entry: any) => {
      audited.push(entry);
    }),
  },
}));
jest.mock('../../../services/cache-tags', () => ({
  COMMUNITY_TAG: 'community',
  COMMUNITY_SETTINGS_TAG: 'community-settings',
  communityPostTag: (slug: string) => `community-post:${slug}`,
  tagVersions: jest.fn(async () => null),
  bumpTags: jest.fn(async () => undefined),
}));
jest.mock('../../../ingest/seo/ramp', () => ({ queueIndexNow: jest.fn(async () => undefined) }));
jest.mock('../../../services/storage.service', () => ({
  copyR2Object: jest.fn(async () => undefined),
  deleteFileFromR2: jest.fn(async () => undefined),
  getFileUrl: (key: string) => `https://assets.hireadda.in/${key}`,
}));
jest.mock('../../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [] }) },
}));
jest.mock('../../../services/permission.service', () => ({
  getEffectivePermissions: jest.fn(async (id: string) => ({ grants: grants.get(id) ?? [] })),
  resolve: (given: string[], key: string) => given.includes(key),
}));
jest.mock('../../../services/staff-work-items', () => ({
  workItem: (kind: string, id: string) => ({ workItem: `${kind}:${id}` }),
}));
jest.mock('../../../ingest/pipeline/skills', () => ({
  getSkillsDictionary: jest.fn(async () => null),
  extractSkills: () => [],
}));
jest.mock('../../notify', () => ({
  tellPerson: jest.fn(async (userId: string | null, _key: string, notice: any) => {
    notices.push({ userId, ...notice });
  }),
}));
jest.mock('../../queue', () => ({
  queueShareImages: jest.fn(),
  queueImportRead: jest.fn(async () => undefined),
  queueImportRun: jest.fn(async () => undefined),
  queueImportUndo: jest.fn(async () => undefined),
}));
jest.mock('../../clean-up', () => ({ cleanUploads: jest.fn() }));
// In this process, not one of its own
jest.mock('../read-file', () => {
  const { AppError } = jest.requireActual('../../../middleware/error');
  const cantRead = (message: string) => new AppError(message, 400, 'COMMUNITY_FILE_UNREADABLE');
  return {
    cantRead,
    readFile: jest.fn(async (name: string, bytes: Buffer) => {
      const { readDocument } = jest.requireActual('../read-document');
      try {
        return await readDocument(name, bytes);
      } catch (err) {
        throw cantRead((err as Error).message);
      }
    }),
  };
});

import { Workbook } from 'exceljs';
import { role, social, staff, uuid } from '../../__tests__/fixtures';
import { restorePost } from '../../actions';
import { contentSchema } from '../../content';
import { queueImportRead, queueImportRun, queueImportUndo } from '../../queue';
import { DEFAULT_SETTINGS } from '../../settings';
import { itemDetail, listItems, saveItem, selectItems } from '../batch-items';
import {
  addFile,
  addText,
  changePictures,
  previewSource,
  removeSource,
  saveSetup,
  sourcesOf,
} from '../batch-sources';
import {
  backToAdding,
  batchView,
  cancelBatch,
  listBatches,
  openAgain,
  planRun,
  startBatch,
  startReading,
  startRun,
  undoBatch,
} from '../batches';
import { failedRows } from '../downloads';
import { giveUpReading, readImport } from '../read';
import { finishUndo, resumeBatches, runImport, skipAfterErrors, undoImport } from '../run';
import { IMPORT_LIMITS } from '../sources';

const owner = staff(uuid(1));
const queued = {
  read: queueImportRead as jest.Mock,
  run: queueImportRun as jest.Mock,
  undo: queueImportUndo as jest.Mock,
};
const PREVIEW = { page: 1 };
const DAY = 24 * 60 * 60_000;

const rows = (name: 'communityPost' | 'communityImportItem') => db.tables[name].rows() as any[];
const batchRow = (id: string) => db.tables.communityImport.rows().find((b) => b.id === id) as any;
const items = (id: string) =>
  rows('communityImportItem')
    .filter((item) => item.importId === id)
    .sort((a, b) => a.position - b.position);
const posts = (id: string) => rows('communityPost').filter((post) => post.importId === id);
const csv = (...lines: string[]) => ({
  originalname: 'list.csv',
  buffer: Buffer.from(lines.join('\n')),
});
const forAll = (over: object = {}) => ({
  publisher: null,
  labels: [],
  hashtags: [],
  source: '',
  endsOn: null,
  contactConsent: false,
  ...over,
});
const addPictures = (id: string, add: string[], actor = owner) =>
  changePictures(id, { add, remove: [] }, actor);
const picture = async (n: number, over: object = {}) => {
  await db.prisma.communityMedia.create({
    data: {
      id: uuid(n),
      kind: 'IMAGE',
      files: { main: `community/2026-12/${n}.webp` },
      mimeType: 'image/webp',
      size: 100,
      width: 100,
      height: 100,
      fileName: `poster-${n}`,
      createdById: owner.id,
      ...over,
    },
  });
  return uuid(n);
};

/** A batch with some texts, each a post, ready to check */
async function checking(...texts: string[]): Promise<string> {
  const { id } = await startBatch(owner);
  await addText(id, { name: '', text: texts.join('\n\n-----\n\n') });
  await startReading(id);
  await readImport(id);
  return id;
}
const run = async (id: string, mode: 'DRAFTS' | 'PUBLISH' = 'PUBLISH', over: object = {}) => {
  const { toPost } = await batchView(id);
  await startRun(
    id,
    {
      forAll: forAll({ contactConsent: true, ...over }),
      action: { mode },
      posts: mode === 'DRAFTS' ? toPost.drafts : toPost.publish,
    },
    owner
  );
};
/** Each job a batch's posting takes, as the worker would */
async function finish(id: string): Promise<void> {
  for (let jobs = 0; jobs < 60 && batchRow(id).status === 'RUNNING'; jobs += 1) await runImport(id);
}

// No commas, so it can be a cell in a CSV file
const tip = (n: number) =>
  `Tip ${n}: carry two printed copies of your resume to interview number ${n} and reach early.`;

beforeEach(async () => {
  db.reset();
  audited.length = 0;
  notices.length = 0;
  grants.clear();
  jest.clearAllMocks();
  db.prisma.communityPost.groupBy = jest.fn(async (args: any) =>
    countGroups(rows('communityPost'), args)
  );
  await db.prisma.user.create({
    data: {
      id: owner.id,
      role: 'SUPER_ADMIN',
      isActive: true,
      isSuspended: false,
      firstName: 'Asha',
    },
  });
});

describe('starting a batch', () => {
  it('carries on with your last one if it’s still empty, and lists only ones with something in', async () => {
    const { id } = await startBatch(owner);
    expect(await startBatch(owner)).toEqual({ id });
    expect((await startBatch(staff(uuid(2)))).id).not.toBe(id);
    expect((await listBatches({ page: 1, pageSize: 10 })).rows).toEqual([]);

    await addText(id, { name: '', text: tip(1) });
    expect((await startBatch(owner)).id).not.toBe(id);
    const { rows: listed } = await listBatches({ page: 1, pageSize: 10 });
    expect(listed).toEqual([
      expect.objectContaining({ id, status: 'ADDING', createdBy: { id: owner.id, name: 'Asha' } }),
    ]);
  });
});

describe('what’s added', () => {
  it('is set up as it would be split or matched, ready for staff to check', async () => {
    const { id } = await startBatch(owner);
    await addText(id, { name: 'Monday', text: [tip(1), tip(2)].join('\r\n-----\r\n') });
    await addText(id, {
      name: '',
      text: '01/12/2026, 10:15 am - A: Position: Sales\nLocation: Noida\nSalary: 20k to 25k\n01/12/2026, 10:16 am - B: Ok',
    });
    await addFile(id, csv('Role,Place', 'Sales,Noida', 'Driver,Pune'));
    expect((await sourcesOf(id)).map(({ id: _, ...source }) => source)).toEqual([
      { name: 'Monday', kind: 'TEXT', amount: expect.any(Number), posts: 2, notes: [] },
      { name: 'Pasted text', kind: 'CHAT', amount: 2, posts: 1, notes: [] },
      { name: 'list.csv', kind: 'TABLE', amount: 2, posts: 2, notes: [] },
    ]);
    const kept = JSON.stringify(db.tables.communityImportSource.rows());
    expect(kept).not.toContain('\\r');
    expect(kept).not.toMatch(/"[AB]: /);
  });

  it('can’t be a file with nothing to read, and nothing is added then', async () => {
    const { id } = await startBatch(owner);
    await expect(addFile(id, undefined)).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      addFile(id, { originalname: 'list.xls', buffer: Buffer.from('x') })
    ).rejects.toMatchObject({ code: 'COMMUNITY_FILE_UNREADABLE' });
    await expect(addText(id, { name: '', text: ' --- ' })).rejects.toThrow('no text');
    expect(await sourcesOf(id)).toEqual([]);
  });

  it('is up to 10 files, however many sheets each has', async () => {
    const { id } = await startBatch(owner);
    const book = new Workbook();
    for (const name of ['One', 'Two', 'Three']) book.addWorksheet(name).addRow(['Role', name]);
    const buffer = Buffer.from(await book.xlsx.writeBuffer());
    await addFile(id, { originalname: 'list.xlsx', buffer });
    expect(await sourcesOf(id)).toHaveLength(3);
    for (let i = 1; i < IMPORT_LIMITS.files; i += 1) await addText(id, { name: '', text: tip(i) });
    await expect(addText(id, { name: '', text: tip(99) })).rejects.toMatchObject({
      code: 'COMMUNITY_BATCH_FULL',
    });
    // Its other sheets still count as one file
    const [first, second] = await sourcesOf(id);
    await removeSource(id, first.id);
    await expect(addText(id, { name: '', text: tip(99) })).rejects.toThrow('up to 10 files');
    await removeSource(id, second.id);
    await removeSource(id, (await sourcesOf(id))[0].id);
    await addText(id, { name: '', text: tip(99) });
  });

  it('never has characters the database can’t save', async () => {
    const { id } = await startBatch(owner);
    const half = String.fromCodePoint(0x1f600)[0];
    await addText(id, { name: `A${half}`, text: `${tip(1)}${String.fromCharCode(0)}${half}` });
    expect(JSON.stringify(db.tables.communityImportSource.rows())).not.toMatch(/\\u0000|\\ud83d/);
  });

  it('can only change while the batch is being set up', async () => {
    const id = await checking(tip(1));
    const [source] = await sourcesOf(id);
    for (const change of [
      addText(id, { name: '', text: tip(2) }),
      addFile(id, csv('a,b')),
      addPictures(id, []),
      removeSource(id, source.id),
      saveSetup(id, source.id, { starts: [0] }, PREVIEW),
    ]) {
      await expect(change).rejects.toMatchObject({
        statusCode: 409,
        code: 'COMMUNITY_BATCH_MOVED_ON',
      });
    }
    await expect(addText(uuid(99), { name: '', text: tip(1) })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('pictures', () => {
  it('are your own uploads that aren’t in a post, in the order they’re added', async () => {
    const { id } = await startBatch(owner);
    const [a, b] = [await picture(10), await picture(11)];
    await addPictures(id, [b, b]);
    await addPictures(id, [a, b]);
    const [source] = await sourcesOf(id);
    expect(source).toMatchObject({ kind: 'PICTURES', amount: 2, posts: 2 });
    const preview = await previewSource(id, source.id, PREVIEW);
    if (preview.kind !== 'PICTURES') throw new Error('Not pictures');
    expect(preview.pictures.map((p) => [p.id, p.name])).toEqual([
      [b, 'poster-11'],
      [a, 'poster-10'],
    ]);

    for (const bad of [
      await picture(12, { createdById: uuid(2) }),
      await picture(13, { postId: uuid(50) }),
      await picture(14, { kind: 'VIDEO' }),
      await picture(15, { status: 'PROCESSING' }),
      uuid(98),
    ]) {
      await expect(addPictures(id, [bad])).rejects.toMatchObject({
        code: 'COMMUNITY_MEDIA_GONE',
      });
    }
    // Someone else in the team can take one out, and add their own
    const theirs = await picture(16, { createdById: uuid(2) });
    await changePictures(id, { add: [theirs], remove: [b] }, staff(uuid(2)));
    const [{ amount }] = await sourcesOf(id);
    expect(amount).toBe(2);
    await changePictures(id, { add: [], remove: [a, theirs] }, owner);
    expect(await sourcesOf(id)).toEqual([]);

    const many = await Promise.all(
      Array.from({ length: IMPORT_LIMITS.pictures }, (_, i) => picture(200 + i))
    );
    await addPictures(id, many);
    await expect(addPictures(id, [a])).rejects.toThrow('up to 100 pictures');
  });

  it('are matched to rows that name them, and never posted twice', async () => {
    const { id } = await startBatch(owner);
    await addPictures(id, [await picture(10), await picture(11)]);
    await addFile(id, csv('Text,Picture', `${tip(1)},poster-10`));
    const [pictures] = await sourcesOf(id);
    expect(pictures).toMatchObject({ kind: 'PICTURES', posts: 0 });
    await startReading(id);
    await readImport(id);
    expect(items(id).map((item) => item.mediaIds)).toEqual([[uuid(10)]]);
    expect((await batchView(id)).unused).toEqual(['poster-11']);

    // Or each other one is a post of its own
    await backToAdding(id);
    await saveSetup(id, pictures.id, { use: 'EACH' }, PREVIEW);
    await startReading(id);
    await readImport(id);
    expect(items(id).map((item) => item.mediaIds)).toEqual([[uuid(10)], [uuid(11)]]);
  });
});

describe('setting each one up', () => {
  it('matches a sheet’s columns, or suggests them for another row of headings', async () => {
    const { id } = await startBatch(owner);
    await addFile(id, csv('December list,,', 'Role,Place,Boss', 'Sales,Noida,Ravi'));
    const [source] = await sourcesOf(id);
    const preview = await previewSource(id, source.id, PREVIEW);
    if (preview.kind !== 'TABLE') throw new Error('Not a sheet');
    expect(preview.setup).toMatchObject({ header: 1, columns: ['title', 'places', null] });
    expect(preview.names).toEqual(['Role', 'Place', 'Boss']);

    const matched = await saveSetup(
      id,
      source.id,
      { header: 1, columns: ['title', 'places', 'contactName'], posts: 'REQUIREMENT' },
      PREVIEW
    );
    expect(matched).toMatchObject({
      posts: 1,
      setup: { columns: ['title', 'places', 'contactName'] },
    });
    expect(await saveSetup(id, source.id, { header: 0, columns: null }, PREVIEW)).toMatchObject({
      // Nothing is matched, so there's nothing to make posts from
      posts: 0,
      setup: { header: 0, columns: [null, null, null] },
    });
    await expect(
      saveSetup(id, source.id, { header: 1, columns: ['title', 'title'] }, PREVIEW)
    ).rejects.toThrow('Two columns are matched to the same thing');
    await expect(
      saveSetup(id, source.id, { header: 1, columns: ['nonsense'] }, PREVIEW)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('splits a text, and leaves parts out', async () => {
    const { id } = await startBatch(owner);
    await addText(id, { name: '', text: `${tip(1)}\n${tip(2)}\n${tip(3)}` });
    const [source] = await sourcesOf(id);
    expect(source.posts).toBe(1);
    const split = await saveSetup(id, source.id, { starts: [0, 1, 2], skip: [1] }, PREVIEW);
    expect(split.posts).toBe(2);
    await startReading(id);
    await readImport(id);
    expect(items(id).map((item) => item.sourceRef)).toEqual(['Post 1', 'Post 2']);
  });

  it('finds a chat’s messages by date, words, or what looks like a post', async () => {
    const { id } = await startBatch(owner);
    const job = 'Position: Sales\nLocation: Noida\nSalary: 20k to 25k';
    await addText(id, {
      name: '',
      text: `01/12/2026, 10:15 am - A: ${job}\n02/12/2026, 9:00 am - B: Ok\n13/12/2026, 9:00 am - A: ${job}\nUrgent`,
    });
    const [source] = await sourcesOf(id);
    const find = async (query: object) => {
      const preview = await previewSource(id, source.id, { ...PREVIEW, ...query });
      if (preview.kind !== 'CHAT') throw new Error('Not a chat');
      return preview;
    };
    const all = await find({});
    expect(all).toMatchObject({ from: '2026-12-01', to: '2026-12-13', matching: [2, 1, 0] });
    expect(all.setup).toMatchObject({ chosen: [0, 2] });
    expect(all.messages.map((m) => m.likely)).toEqual([true, false, true]);
    expect((await find({ from: '2026-12-02' })).matching).toEqual([2, 1]);
    expect((await find({ to: '2026-12-02', likely: 'true' })).matching).toEqual([0]);
    expect((await find({ q: 'URGENT' })).matching).toEqual([2]);
    // Messages that aren't there are left out
    expect((await saveSetup(id, source.id, { chosen: [2, 2, 9] }, PREVIEW)).posts).toBe(1);
  });
});

describe('making the posts to check', () => {
  it('needs something that makes a post, and not too many', async () => {
    const { id } = await startBatch(owner);
    await expect(startReading(id)).rejects.toThrow('Add a file');
    await addText(id, { name: '', text: tip(1) });
    const [source] = await sourcesOf(id);
    await saveSetup(id, source.id, { starts: [0], skip: [0] }, PREVIEW);
    await expect(startReading(id)).rejects.toThrow('no posts');
    await addFile(id, csv('Text', ...Array.from({ length: 501 }, (_, i) => `Post ${i}`)));
    await expect(startReading(id)).rejects.toThrow('501 posts');
    expect(batchRow(id).status).toBe('ADDING');
    expect(queued.read).not.toHaveBeenCalled();
  });

  it('marks each one: ready, needs a fix, a possible repeat, or not allowed', async () => {
    const id = await checking(
      tip(1),
      'Position: Sales Executive\nLocation: Noida\nCall 98765 43210',
      'Position: Sales Executive\nLocation: Noida\nCall +91 98765 43210',
      'Position: Driver',
      'Position: Telecaller\nCall 90000 11111\nRegistration fee of Rs 500 to be paid before the interview'
    );
    expect(items(id).map((item) => [item.status, item.selected])).toEqual([
      ['READY', true],
      // Contact permission is asked for once, for the whole batch
      ['READY', true],
      ['DUPLICATE', false],
      ['NEEDS_FIX', true],
      ['BLOCKED', false],
    ]);
    expect(batchRow(id)).toMatchObject({ status: 'REVIEW', error: null });
    expect(await batchView(id)).toMatchObject({
      counts: { READY: 2, DUPLICATE: 1, NEEDS_FIX: 1, BLOCKED: 1 },
      toPost: { publish: 2, drafts: 3 },
    });
    const { rows: shown, total } = await listItems(id, { page: 1, pageSize: 20 });
    expect(total).toBe(5);
    expect(shown[2]).toMatchObject({ repeatsInBatch: [2], repeats: [] });
    expect(shown[1].post?.contacts).toBeNull();
    expect((await listItems(id, { status: 'BLOCKED', page: 9, pageSize: 20 })).rows).toHaveLength(
      1
    );
  });

  it('says the company is hidden when a message doesn’t name one', async () => {
    const id = await checking(
      'Position: Driver\nLocation: Pune\nCall 98765 43210',
      'Company: ABC Foods\nPosition: Cook\nLocation: Pune\nCall 90000 11111'
    );
    expect(items(id).map((item) => item.status)).toEqual(['READY', 'READY']);
    expect(
      items(id).map(({ content: { requirement } }) => [
        requirement.companyName,
        requirement.companyHidden,
      ])
    ).toEqual([
      ['', true],
      ['ABC Foods', false],
    ]);
  });

  it('finds posts already on the page, and looks their headlines up each time', async () => {
    await db.prisma.communityPost.create({
      data: {
        id: uuid(70),
        type: 'REQUIREMENT',
        status: 'PUBLISHED',
        headline: 'ABC is hiring',
        staffSearchText: 'sales executive 9876543210',
        publishedAt: new Date(),
      },
    });
    const id = await checking('Position: Sales Executive\nLocation: Noida\nCall 98765 43210');
    expect(items(id)[0]).toMatchObject({
      status: 'DUPLICATE',
      duplicateOf: { posts: [uuid(70)], items: [] },
    });
    const [shown] = (await listItems(id, { page: 1, pageSize: 20 })).rows;
    expect(shown.repeats).toEqual([
      expect.objectContaining({ id: uuid(70), headline: 'ABC is hiring', status: 'PUBLISHED' }),
    ]);
  });

  it('stops when it’s cancelled, and a start that’s been replaced changes nothing', async () => {
    const { id } = await startBatch(owner);
    await addText(id, { name: '', text: tip(1) });
    await startReading(id);
    await cancelBatch(id, owner);
    expect(await readImport(id)).toEqual({ posts: 0 });
    expect(items(id)).toEqual([]);

    await openAgain(id);
    await startReading(id);
    const create = db.prisma.communityImportItem.createMany;
    // Staff cancel it, open it and start again just before the posts are saved
    db.prisma.communityImportItem.deleteMany.mockImplementationOnce(async () => {
      batchRow(id).startedAt = new Date(Date.now() + 1_000);
      return { count: 0 };
    });
    await readImport(id);
    expect(create).not.toHaveBeenCalled();
    expect(batchRow(id).status).toBe('READING');
    await readImport(id);
    expect(batchRow(id).status).toBe('REVIEW');
    expect(items(id)).toHaveLength(1);
  });

  it('goes back to adding if it can’t be started, or fails for good', async () => {
    const { id } = await startBatch(owner);
    await addText(id, { name: '', text: tip(1) });
    queued.read.mockRejectedValueOnce(new Error('no queue'));
    await expect(startReading(id)).rejects.toMatchObject({ statusCode: 503 });
    expect(batchRow(id).status).toBe('ADDING');
    await startReading(id);
    await giveUpReading(id);
    expect(batchRow(id)).toMatchObject({
      status: 'ADDING',
      error: expect.stringContaining('on our side'),
    });
  });
});

describe('changing and ticking a post', () => {
  it('checks it again, and says it isn’t what’s in the file any more', async () => {
    const id = await checking('Position: Driver');
    const [item] = items(id);
    expect(item.status).toBe('NEEDS_FIX');
    const { content, updatedAt, original } = await itemDetail(id, item.id);
    expect(original).toEqual([[{ name: 'Whole message', value: 'Position: Driver' }]]);

    const fixed = contentSchema.parse({
      ...content,
      contacts: [{ name: 'Ravi', phone: '98765 43210' }],
      requirement: { ...content?.requirement, roles: [role({ title: 'Driver' })] },
    });
    const saved = await saveItem(id, item.id, { content: fixed, updatedAt });
    expect(saved).toMatchObject({ status: 'READY', selected: true, edited: true, errors: [] });

    await expect(saveItem(id, item.id, { content: fixed, updatedAt })).rejects.toMatchObject({
      code: 'COMMUNITY_BATCH_ITEM_STALE',
    });
  });

  it('ticks one that wasn’t allowed once it’s fixed, and never before', async () => {
    const id = await checking(
      tip(1),
      'Pay a registration fee of Rs 500 to join our training programme before your interview.'
    );
    const blocked = items(id)[1];
    expect(blocked.status).toBe('BLOCKED');
    expect(await selectItems(id, { selected: true, ids: [blocked.id], status: null })).toEqual({
      changed: 0,
    });
    const { updatedAt } = await itemDetail(id, blocked.id);
    const saved = await saveItem(id, blocked.id, { content: social(), updatedAt });
    expect(saved).toMatchObject({ status: 'READY', selected: true });
  });

  it('can be done for every post, or every one of a kind', async () => {
    const id = await checking(tip(1), tip(2), 'Position: Driver');
    await selectItems(id, { selected: false, ids: null, status: null });
    expect((await batchView(id)).toPost).toEqual({ publish: 0, drafts: 0 });
    expect(await selectItems(id, { selected: true, ids: null, status: 'READY' })).toEqual({
      changed: 2,
    });
    expect((await batchView(id)).toPost).toEqual({ publish: 2, drafts: 2 });
  });
});

describe('posting', () => {
  it('publishes the ticked ones that are ready, once each, however often its job runs', async () => {
    const id = await checking(tip(1), tip(2), 'Position: Driver');
    await run(id);
    expect(queued.run).toHaveBeenCalledWith(id);
    await Promise.all([runImport(id), runImport(id)]);
    await finish(id);
    expect(posts(id).map((post) => post.status)).toEqual(['PUBLISHED', 'PUBLISHED']);
    expect(items(id).map((item) => [item.status, item.postId === item.id])).toEqual([
      ['CREATED', true],
      ['CREATED', true],
      ['NEEDS_FIX', false],
    ]);
    expect(batchRow(id).status).toBe('DONE');
    expect(notices).toEqual([
      expect.objectContaining({
        userId: owner.id,
        type: 'SUCCESS',
        message: '2 posts published.',
      }),
    ]);
    expect((await batchView(id)).posts).toEqual({ PUBLISHED: 2 });
    const started = audited.filter((a) => a.action.startsWith('COMMUNITY_BATCH'));
    expect(started.map((a) => a.action)).toEqual([
      'COMMUNITY_BATCH_STARTED',
      'COMMUNITY_BATCH_FINISHED',
    ]);
    // Never a post's words
    expect(JSON.stringify(audited)).not.toMatch(/carry two printed/i);
  });

  it('saves ones that need a fix only as drafts', async () => {
    const id = await checking(tip(1), 'Position: Driver');
    await run(id, 'DRAFTS');
    await finish(id);
    expect(posts(id).map((post) => post.status)).toEqual(['DRAFT', 'DRAFT']);
    expect(notices[0].message).toBe('2 posts saved as drafts.');
  });

  it('spreads them out, or sends them all at once, in order', async () => {
    const id = await checking(tip(1), tip(2), tip(3));
    const start = new Date(Date.now() + 2 * DAY);
    start.setUTCHours(6, 0, 0, 0);
    const spread = { mode: 'SPREAD' as const, start, gapMinutes: 30, from: '09:00', to: '20:00' };
    const plan = await planRun(id, spread, owner);
    expect(plan).toEqual({
      posts: 3,
      first: start.toISOString(),
      last: new Date(start.getTime() + 60 * 60_000).toISOString(),
    });
    await startRun(id, { forAll: forAll(), action: spread, posts: 3 }, owner);
    await finish(id);
    const times = items(id).map((item) =>
      posts(id)
        .find((post) => post.id === item.id)
        ?.scheduledAt.toISOString()
    );
    expect(times).toEqual([
      plan.first,
      new Date(start.getTime() + 30 * 60_000).toISOString(),
      plan.last,
    ]);
    expect(posts(id).every((post) => post.status === 'SCHEDULED')).toBe(true);
    expect((await batchView(id)).choices?.action).toMatchObject({ mode: 'SPREAD', gapMinutes: 30 });
  });

  it('adds what was chosen for all of them, and keeps each post’s own', async () => {
    const { id } = await startBatch(owner);
    await addFile(
      id,
      csv('Text,Publisher,Labels,Source', `${tip(1)},Priya Sharma,Urgent,Monday`, `${tip(2)},,,`)
    );
    await startReading(id);
    await readImport(id);
    const publisher = { name: 'Amit Rao', line: '', kind: 'PERSON' as const };
    await run(id, 'PUBLISH', { publisher, labels: ['urgent', 'Freshers'], source: 'Group' });
    await finish(id);
    const made = items(id).map((item) => posts(id).find((post) => post.id === item.id));
    expect(made.map((post) => [post.publisherName, post.labels, post.source])).toEqual([
      ['Priya Sharma', ['Urgent', 'Freshers'], 'Monday'],
      ['Amit Rao', ['urgent', 'Freshers'], 'Group'],
    ]);
  });

  it('needs contact permission for the batch, unless they’re drafts', async () => {
    const id = await checking('Position: Driver\nLocation: Pune\nCall 98765 43210');
    const start = (mode: 'DRAFTS' | 'PUBLISH', contactConsent: boolean) =>
      startRun(id, { forAll: forAll({ contactConsent }), action: { mode }, posts: 1 }, owner);
    await expect(start('PUBLISH', false)).rejects.toMatchObject({
      code: 'COMMUNITY_BATCH_CONSENT',
      message: expect.stringContaining('One of these posts has contact details'),
    });
    await start('PUBLISH', true);
    await finish(id);
    expect(posts(id)[0]).toMatchObject({ status: 'PUBLISHED', contactConsentById: owner.id });
    // It's asked for again next time
    expect((await batchView(id)).choices?.forAll.contactConsent).toBe(false);
  });

  it('is refused when what’s ticked has changed, or it isn’t allowed', async () => {
    const id = await checking(tip(1), tip(2));
    const start = (over: object, actor = owner) =>
      startRun(
        id,
        { forAll: forAll(), action: { mode: 'PUBLISH' }, posts: 2, ...over } as any,
        actor
      );
    await expect(start({ posts: 1 })).rejects.toMatchObject({ code: 'COMMUNITY_BATCH_MOVED_ON' });
    await expect(start({}, staff(uuid(2), ['community.bulk']))).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(start({ forAll: forAll({ endsOn: '2020-01-01' }) })).rejects.toThrow(
      'already passed'
    );
    const us = { name: 'Hire Adda Official', line: '', kind: 'COMPANY' };
    await expect(start({ forAll: forAll({ publisher: us }) })).rejects.toThrow('mistaken for');
    await expect(
      start({ action: { mode: 'SAME', at: new Date(Date.now() - DAY) } })
    ).rejects.toMatchObject({ statusCode: 400 });
    queued.run.mockRejectedValueOnce(new Error('no queue'));
    await expect(start({})).rejects.toMatchObject({ statusCode: 503 });
    expect(batchRow(id).status).toBe('REVIEW');
    expect(posts(id)).toEqual([]);
    expect(audited.filter((a) => a.action === 'COMMUNITY_BATCH_STARTED')).toEqual([]);
  });

  it('carries on past one that can’t be posted, and says why', async () => {
    const id = await checking(tip(1), tip(2));
    await run(id);
    // It has changed since it was checked
    items(id)[0].content = {
      ...items(id)[0].content,
      body: '<p>Pay a registration fee of Rs 500 to join before your interview.</p>',
    };
    await finish(id);
    const [first, second] = items(id);
    expect(first).toMatchObject({ status: 'FAILED', selected: false, postId: null });
    expect(first.error).toBeTruthy();
    expect(second.status).toBe('CREATED');
    expect(posts(id)).toHaveLength(1);
    expect(notices[0]).toMatchObject({ type: 'WARNING' });
    expect(notices[0].message).toContain('1 post couldn’t be');
  });

  it('tries again after a problem on our side, then leaves that one out', async () => {
    const id = await checking(tip(1), tip(2));
    await run(id);
    const create = db.prisma.communityPost.create;
    create.mockRejectedValueOnce(new Error('the database is away'));
    await expect(runImport(id)).rejects.toThrow('away');
    expect(items(id)[0].status).toBe('READY');
    // The worker does this after the job's last try
    await skipAfterErrors(id);
    expect(items(id)[0]).toMatchObject({ status: 'FAILED', selected: false });
    expect(queued.run).toHaveBeenLastCalledWith(id);
    await finish(id);
    expect(items(id)[1].status).toBe('CREATED');
  });

  it('stops if whoever started it can’t do it any more', async () => {
    const id = await checking(tip(1));
    await run(id);
    await db.prisma.user.update({ where: { id: owner.id }, data: { isActive: false } });
    await runImport(id);
    expect(batchRow(id)).toMatchObject({
      status: 'FAILED',
      error: expect.stringContaining('permission'),
    });
    expect(posts(id)).toEqual([]);
    expect(notices[0].type).toBe('ERROR');
  });

  it('goes through a long batch a few posts at a time', async () => {
    const id = await checking(...Array.from({ length: 23 }, (_, i) => tip(i + 1)));
    await run(id, 'DRAFTS');
    queued.run.mockClear();
    await runImport(id);
    expect(posts(id)).toHaveLength(10);
    expect(queued.run).toHaveBeenCalledTimes(1);
    await finish(id);
    expect(posts(id)).toHaveLength(23);
    expect(batchRow(id).status).toBe('DONE');
  });
});

describe('cancelling, carrying on and undoing', () => {
  it('keeps what’s already posted when it’s cancelled, and can go on with the rest', async () => {
    const id = await checking(...Array.from({ length: 12 }, (_, i) => tip(i + 1)));
    await run(id);
    await runImport(id);
    await cancelBatch(id, owner);
    await runImport(id);
    expect(posts(id)).toHaveLength(10);
    await expect(cancelBatch(id, owner)).rejects.toMatchObject({ statusCode: 409 });

    await openAgain(id);
    expect(batchRow(id).status).toBe('REVIEW');
    expect((await batchView(id)).toPost.publish).toBe(2);
    await expect(backToAdding(id)).rejects.toThrow('already been posted');
    const posted = items(id)[0];
    const { updatedAt } = await itemDetail(id, posted.id);
    await expect(saveItem(id, posted.id, { content: social(), updatedAt })).rejects.toMatchObject({
      statusCode: 409,
    });
    await run(id);
    await finish(id);
    expect(posts(id)).toHaveLength(12);
    await expect(openAgain(id)).rejects.toThrow('nothing left');
  });

  it('ticks the ones that couldn’t be posted when it’s opened again', async () => {
    const id = await checking(tip(1), tip(2));
    await run(id);
    const good = items(id)[0].content;
    items(id)[0].content = { ...good, body: '' };
    await finish(id);
    expect(items(id)[0]).toMatchObject({ status: 'FAILED', selected: false });
    expect((await batchView(id)).handled).toBe(2);
    await openAgain(id);
    expect(items(id)[0].selected).toBe(true);
    expect(await batchView(id)).toMatchObject({ handled: 1, toPost: { publish: 1 } });
    items(id)[0].content = good;
    await run(id);
    await finish(id);
    expect(posts(id)).toHaveLength(2);
    expect(items(id)[0]).toMatchObject({ status: 'CREATED', error: null });
  });

  it('can’t be opened again once what was read for it is cleared', async () => {
    const id = await checking(tip(1));
    await cancelBatch(id, owner);
    batchRow(id).clearedAt = new Date();
    await expect(openAgain(id)).rejects.toThrow('cleared');
  });

  it('moves every post to Trash when it’s undone, and any that are restored stay', async () => {
    const id = await checking(...Array.from({ length: 23 }, (_, i) => tip(i + 1)));
    await run(id);
    await finish(id);
    await expect(
      undoBatch(id, staff(uuid(2), ['community.bulk', 'community.posts.publish']))
    ).rejects.toMatchObject({ statusCode: 403 });

    await undoBatch(id, owner);
    expect(batchRow(id).status).toBe('UNDONE');
    expect((await batchView(id)).undo).toEqual({ by: { id: owner.id, name: 'Asha' }, done: false });
    await undoImport(id);
    const [[, after]] = queued.undo.mock.calls.slice(-1);
    expect(posts(id).filter((post) => post.status === 'TRASHED')).toHaveLength(20);
    await undoImport(id, after);
    expect(posts(id).every((post) => post.status === 'TRASHED')).toBe(true);
    expect((await batchView(id)).undo?.done).toBe(true);
    expect(audited.find((a) => a.action === 'COMMUNITY_BATCH_UNDONE')?.details).toEqual({
      posts: 23,
    });

    const [kept] = posts(id);
    await restorePost(kept.id, owner);
    // A job that was queued twice, or the hourly check
    await undoImport(id);
    await finishUndo(id);
    await resumeBatches(new Date(Date.now() + DAY));
    expect(posts(id).find((post) => post.id === kept.id)?.status).not.toBe('TRASHED');
    await expect(undoBatch(id, owner)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('has nothing to undo when it made no posts', async () => {
    const id = await checking(tip(1));
    await cancelBatch(id, owner);
    await expect(undoBatch(id, owner)).rejects.toThrow('no posts');
    expect(batchRow(id).status).toBe('CANCELLED');
  });

  it('carries on by itself when its job is lost', async () => {
    const reading = await checking(tip(1));
    batchRow(reading).status = 'READING';
    const running = await checking(tip(2));
    await run(running);
    queued.read.mockClear();
    queued.run.mockClear();
    expect(await resumeBatches(new Date())).toBe(0);
    expect(await resumeBatches(new Date(Date.now() + 30 * 60_000))).toBe(2);
    expect(queued.read).toHaveBeenCalledWith(reading);
    expect(queued.run).toHaveBeenCalledWith(running);
  });
});

describe('the rows to fix', () => {
  it('have each row or text that has a problem, and why', async () => {
    const id = await checking(tip(1), 'Position: Driver', 'Position: Telecaller');
    const changed = items(id)[2];
    const { content, updatedAt } = await itemDetail(id, changed.id);
    await saveItem(id, changed.id, { content: content!, updatedAt });
    const { file, rows: count } = await failedRows(id, owner);
    expect(count).toBe(2);
    const book = new Workbook();
    await book.xlsx.load(file as any);
    const cells = book.worksheets[0]
      .getSheetValues()
      .slice(1)
      .map((row) => (row as unknown as any[]).slice(1));
    expect(cells[0]).toEqual(['Whole message', 'What went wrong']);
    expect(cells[1][0]).toBe('Position: Driver');
    expect(cells[1][1]).toBe(
      items(id)[1]
        .issues.errors.map((e: any) => e.message)
        .join(' ')
    );
    expect(cells[2][1]).toContain('changed on the page');
    expect(audited.slice(-1)[0]).toMatchObject({
      action: 'COMMUNITY_BATCH_FAILED_ROWS_DOWNLOADED',
      details: { rows: 2 },
    });
  });

  it('are only there while something needs fixing', async () => {
    const id = await checking(tip(1));
    await expect(failedRows(id, owner)).rejects.toMatchObject({ statusCode: 404 });
  });
});

it('asks for contact permission by default', () => {
  expect(DEFAULT_SETTINGS.safety.contactConsent).toBe(true);
});
