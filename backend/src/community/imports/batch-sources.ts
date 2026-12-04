import { Prisma, type CommunityImportSource } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';
import { savable, savableJson } from '../../utils/savable';
import type { Actor } from '../access';
import { typedText } from '../content';
import { mediaView, type MediaView } from '../media';
import { searchable, shorten } from '../text';
import { movedOn, noBatch, withBatch } from './batch-state';
import { COLUMN_KEYS, matchHeadings, rememberedColumns, type TableSetup } from './columns';
import { readText } from './read-document';
import { cantRead, readFile } from './read-file';
import { headingsOf } from './rows';
import {
  isKind,
  readInfo,
  readSetup,
  readSource,
  storedSetup,
  suggestSetup,
  type ChatSetup,
  type PicturesSetup,
  type Source,
  type SourceInfo,
  type TextSetup,
} from './setup';
import { IMPORT_LIMITS, UnreadableFile, type ReadResult, type RowProblem } from './sources';
import { isTooLong, looksLikePost } from './split';

/**
 * What's in a Bulk Post batch, and how each file, text or picture becomes
 * posts (PLAN.md 6.7). It can only change while the batch is being set up.
 */

/**
 * Each file gets a block of positions: its first sheet or text is at the
 * start, and any other sheets follow. The pictures come before every file.
 */
const PER_FILE = 100;
const PICTURES_AT = 0;
const fileOf = (position: number): number => Math.floor(position / PER_FILE);

export interface SourceRow extends SourceInfo {
  id: string;
  name: string;
  kind: Source['kind'];
}

/** Everything in a batch, without opening what was read */
export async function sourcesOf(importId: string): Promise<SourceRow[]> {
  const rows = await prisma.communityImportSource.findMany({
    where: { importId },
    select: { id: true, name: true, kind: true, setup: true },
    orderBy: { position: 'asc' },
  });
  return rows.flatMap(({ setup, kind, ...row }) =>
    isKind(kind) ? [{ ...row, kind, ...readInfo(setup) }] : []
  );
}

// ── Adding ────────────────────────────────────────────────────────────

const full = () =>
  new AppError(
    `A batch can have up to ${IMPORT_LIMITS.files} files and texts. Start another batch for the rest.`,
    400,
    'COMMUNITY_BATCH_FULL'
  );

const filesIn = (positions: readonly number[]): number[] => [
  ...new Set(positions.map(fileOf).filter((file) => file > 0)),
];

/** Before a file is read, which can take a while */
async function assertRoom(importId: string): Promise<void> {
  const batch = await prisma.communityImport.findUnique({
    where: { id: importId },
    select: { status: true, sources: { select: { position: true } } },
  });
  if (!batch) throw noBatch();
  if (batch.status !== 'ADDING') throw movedOn();
  if (filesIn(batch.sources.map((s) => s.position)).length >= IMPORT_LIMITS.files) throw full();
}

const asJson = (value: object): Prisma.InputJsonObject =>
  savableJson(value) as unknown as Prisma.InputJsonObject;

async function add(importId: string, size: number, read: ReadResult): Promise<void> {
  const remembered = await rememberedColumns();
  const found = read.sources.map(({ kind, name, ...data }) => ({
    name: shorten(savable(name), 150),
    source: {
      kind,
      data,
      setup: suggestSetup({ kind, data } as Pick<Source, 'kind' | 'data'>, remembered),
    } as Source,
  }));
  const namesPictures = found.some(
    ({ source }) => source.kind === 'TABLE' && source.setup.columns.includes('pictures')
  );
  await withBatch(importId, ['ADDING'], async (tx) => {
    const before = await tx.communityImportSource.findMany({
      where: { importId },
      select: { position: true },
    });
    const files = filesIn(before.map((s) => s.position));
    // Two files added at once can't go over it either
    if (files.length >= IMPORT_LIMITS.files) throw full();
    const start = (Math.max(0, ...files) + 1) * PER_FILE;
    await tx.communityImportSource.createMany({
      data: found.map(({ name, source }, i) => ({
        importId,
        position: start + i,
        name,
        kind: source.kind,
        size,
        data: asJson(source.data),
        setup: asJson(storedSetup(source, i === 0 ? read.notes : [])),
      })),
    });
    // A sheet that names pictures is why they were added
    if (namesPictures) await setUpPictures(tx, importId, { use: 'MATCH' });
    await tx.communityImport.update({ where: { id: importId }, data: { error: null } });
  });
}

async function setUpPictures(
  tx: Prisma.TransactionClient,
  importId: string,
  setup: PicturesSetup
): Promise<void> {
  const row = await tx.communityImportSource.findFirst({ where: { importId, kind: 'PICTURES' } });
  const source = row && readSource(row);
  if (source?.kind !== 'PICTURES') return;
  await tx.communityImportSource.update({
    where: { id: source.id },
    data: { setup: asJson(storedSetup({ ...source, setup }, [])) },
  });
}

/** Read a file and add what's in it. The file itself isn't kept. */
export async function addFile(
  importId: string,
  file: { buffer: Buffer; originalname: string } | undefined
): Promise<void> {
  if (!file?.buffer.length) throw cantRead('Choose a file that has something in it.');
  await assertRoom(importId);
  const name = file.originalname.split(/[\\/]/).pop()?.normalize('NFC').trim() || 'File';
  await add(importId, file.buffer.length, await readFile(name, file.buffer));
}

export const textInput = z.object({
  name: z
    .string()
    .transform((v) => shorten(savable(v), 80))
    .default(''),
  text: z
    .string()
    .max(
      IMPORT_LIMITS.text,
      `Paste up to ${IMPORT_LIMITS.text.toLocaleString('en-IN')} characters at a time.`
    ),
});

/** Add pasted text: one message, or many. */
export async function addText(importId: string, input: z.infer<typeof textInput>): Promise<void> {
  await assertRoom(importId);
  const text = savable(input.text).replace(/\r\n?/g, '\n');
  let read: ReadResult;
  try {
    read = readText(input.name || 'Pasted text', { text, headings: [] });
  } catch (err) {
    if (err instanceof UnreadableFile) throw cantRead(err.message);
    throw err;
  }
  await add(importId, text.length, read);
}

const pictureIds = z.array(z.string().uuid()).max(IMPORT_LIMITS.pictures).default([]);
export const picturesInput = z.object({ add: pictureIds, remove: pictureIds });

/**
 * Add pictures to a batch, or take some out. Only what changes is sent, so
 * two people adding some at once both keep theirs. Ones being added must be
 * this person's own uploads, and not in a post.
 */
export async function changePictures(
  importId: string,
  input: z.infer<typeof picturesInput>,
  actor: Actor
): Promise<void> {
  await withBatch(importId, ['ADDING'], async (tx) => {
    const row = await tx.communityImportSource.findFirst({ where: { importId, kind: 'PICTURES' } });
    const before = row && readSource(row);
    const all = before?.kind === 'PICTURES' ? before.data.pictures : [];
    const kept = all.filter((p) => !input.remove.includes(p.id));
    const wanted = [...new Set(input.add)].filter((id) => !kept.some((p) => p.id === id));
    if (kept.length + wanted.length > IMPORT_LIMITS.pictures) {
      throw new AppError(
        `A batch can have up to ${IMPORT_LIMITS.pictures} pictures.`,
        400,
        'COMMUNITY_BATCH_FULL'
      );
    }
    if (kept.length + wanted.length === 0) {
      await tx.communityImportSource.deleteMany({ where: { importId, kind: 'PICTURES' } });
      return;
    }

    const media = await tx.communityMedia.findMany({
      where: {
        id: { in: wanted },
        kind: { in: ['IMAGE', 'GIF'] },
        status: 'READY',
        postId: null,
        createdById: actor.id,
        deleteAfter: null,
      },
      select: { id: true, fileName: true },
    });
    if (media.length < wanted.length) {
      throw new AppError(
        'One of the pictures isn’t available any more. Add it again.',
        409,
        'COMMUNITY_MEDIA_GONE'
      );
    }
    const names = new Map(media.map((m) => [m.id, m.fileName]));
    const data = {
      pictures: [
        ...kept,
        ...wanted.map((id, i) => ({
          id,
          name: names.get(id) || `Picture ${kept.length + i + 1}`,
        })),
      ],
    };
    const sheets = await tx.communityImportSource.findMany({
      where: { importId, kind: 'TABLE' },
      select: { setup: true },
    });
    const named = sheets.some(({ setup }) =>
      ((setup as { columns?: unknown } | null)?.columns as unknown[] | undefined)?.includes(
        'pictures'
      )
    );
    const setup: PicturesSetup =
      before?.kind === 'PICTURES' ? before.setup : { use: named ? 'MATCH' : 'EACH' };
    const source = { kind: 'PICTURES', data, setup } as Source;
    const stored = { data: asJson(data), setup: asJson(storedSetup(source, [])) };
    if (row) {
      await tx.communityImportSource.update({ where: { id: row.id }, data: stored });
    } else {
      await tx.communityImportSource.create({
        data: { importId, position: PICTURES_AT, name: 'Pictures', kind: 'PICTURES', ...stored },
      });
    }
    await tx.communityImport.update({ where: { id: importId }, data: { error: null } });
  });
}

export async function removeSource(importId: string, sourceId: string): Promise<void> {
  await withBatch(importId, ['ADDING'], async (tx) => {
    await tx.communityImportSource.deleteMany({ where: { id: sourceId, importId } });
    await tx.communityImport.update({ where: { id: importId }, data: { error: null } });
  });
}

// ── Setting each one up ───────────────────────────────────────────────

const noSource = () =>
  new AppError('This isn’t in the batch any more.', 404, 'COMMUNITY_BATCH_SOURCE_NOT_FOUND');

async function sourceIn(
  importId: string,
  sourceId: string
): Promise<[CommunityImportSource, Source]> {
  const row = await prisma.communityImportSource.findFirst({ where: { id: sourceId, importId } });
  const source = row && readSource(row);
  if (!source) throw noSource();
  return [row, source];
}

const PREVIEW_ROWS = 12;
const PREVIEW_CELL = 200;
const PREVIEW_PROBLEMS = 50;
const MESSAGES_PER_PAGE = 30;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();
const yes = z.enum(['true', 'false']).optional();

export const previewQuery = z.object({
  // For a chat's messages
  page: z.coerce.number().int().min(1).max(1_000).default(1),
  from: day,
  to: day,
  q: typedText.transform((v) => savable(v).slice(0, 200)).optional(),
  /** Only the messages that look like posts */
  likely: yes,
});
export type PreviewQuery = z.infer<typeof previewQuery>;

export type SourcePreview = SourceRow &
  (
    | {
        kind: 'TABLE';
        setup: TableSetup;
        rows: Array<{ number: number; cells: string[] }>;
        /** Each column's heading, or its letter when there's none */
        names: string[];
        problems: RowProblem[];
        problemCount: number;
      }
    | { kind: 'TEXT'; setup: TextSetup; text: string }
    | {
        kind: 'CHAT';
        setup: ChatSetup;
        messages: Array<{
          index: number;
          at: string;
          text: string;
          likely: boolean;
          tooLong: boolean;
        }>;
        /** Every message that matches, newest first */
        matching: number[];
        page: number;
        pageSize: number;
        /** The days it covers */
        from: string;
        to: string;
      }
    | {
        kind: 'PICTURES';
        setup: PicturesSetup;
        pictures: Array<{ id: string; name: string; media: MediaView | null }>;
      }
  );

async function shown(
  row: CommunityImportSource,
  source: Source,
  query: PreviewQuery
): Promise<SourcePreview> {
  const base = { id: source.id, name: source.name, ...readInfo(row.setup) };
  switch (source.kind) {
    case 'TABLE': {
      const { data, setup, kind } = source;
      return {
        ...base,
        kind,
        setup,
        // The headings can be a few rows down
        rows: data.rows.slice(0, Math.max(0, setup.header) + 1 + PREVIEW_ROWS).map((cells, i) => ({
          number: data.numbers[i],
          cells: cells.map((cell) => shorten(cell, PREVIEW_CELL)),
        })),
        names: headingsOf(data, setup),
        problems: data.problems.slice(0, PREVIEW_PROBLEMS),
        problemCount: data.problems.length,
      };
    }
    case 'TEXT':
      return { ...base, kind: source.kind, setup: source.setup, text: source.data.text };
    case 'CHAT': {
      const { messages } = source.data;
      const words = searchable(query.q ?? '');
      const matching = messages
        .flatMap(({ at, text }, i) => {
          const on = at.slice(0, 10);
          return (!query.from || on >= query.from) &&
            (!query.to || on <= query.to) &&
            (query.likely !== 'true' || looksLikePost(text)) &&
            (!words || searchable(text).includes(words))
            ? [i]
            : [];
        })
        .reverse();
      const pages = Math.max(1, Math.ceil(matching.length / MESSAGES_PER_PAGE));
      const page = Math.min(query.page, pages);
      const days = messages.map((m) => m.at.slice(0, 10)).sort();
      return {
        ...base,
        kind: source.kind,
        setup: source.setup,
        messages: matching
          .slice((page - 1) * MESSAGES_PER_PAGE, page * MESSAGES_PER_PAGE)
          .map((index) => {
            const { at, text } = messages[index];
            const tooLong = isTooLong(text);
            return { index, at, text, likely: !tooLong && looksLikePost(text), tooLong };
          }),
        matching,
        page,
        pageSize: MESSAGES_PER_PAGE,
        from: days[0],
        to: days[days.length - 1],
      };
    }
    case 'PICTURES': {
      const { pictures } = source.data;
      const media = await prisma.communityMedia.findMany({
        where: { id: { in: pictures.map((p) => p.id) }, deleteAfter: null },
      });
      const views = new Map(media.map((m) => [m.id, mediaView(m)]));
      return {
        ...base,
        kind: source.kind,
        setup: source.setup,
        pictures: pictures.map((p) => ({ ...p, media: views.get(p.id) ?? null })),
      };
    }
  }
}

/** One source, for staff to set up */
export async function previewSource(
  importId: string,
  sourceId: string,
  query: PreviewQuery
): Promise<SourcePreview> {
  const [row, source] = await sourceIn(importId, sourceId);
  return shown(row, source, query);
}

const tableInput = z.object({
  header: z.number().int().min(-1),
  /** Null: suggest them again, for another row of headings */
  columns: z.array(z.enum(COLUMN_KEYS).nullable()).nullable(),
  posts: z.enum(['AUTO', 'REQUIREMENT', 'SOCIAL']).default('AUTO'),
});
export const setupInput = z.object({ setup: z.record(z.string(), z.unknown()) });

/** A setup the page sent, for what's in this source */
async function setupFor(source: Source, input: unknown): Promise<Source['setup']> {
  if (source.kind !== 'TABLE') return readSetup(source.kind, input);
  const { rows } = source.data;
  const { header, columns, posts } = tableInput.parse(input);
  const width = rows[0]?.length ?? 0;
  const matched =
    columns ?? (header < 0 ? [] : matchHeadings(rows[header] ?? [], await rememberedColumns()));
  return readSetup('TABLE', {
    header: Math.min(header, rows.length - 1),
    columns: Array.from({ length: width }, (_, i) => matched[i] ?? null),
    posts,
  });
}

/** Save how a source becomes posts. */
export async function saveSetup(
  importId: string,
  sourceId: string,
  input: unknown,
  query: PreviewQuery
): Promise<SourcePreview> {
  const [row, source] = await sourceIn(importId, sourceId);
  let setup: Source['setup'];
  try {
    setup = await setupFor(source, input);
  } catch (err) {
    if (!(err instanceof z.ZodError)) throw err;
    throw new AppError(err.issues[0].message, 400, 'COMMUNITY_BATCH_SETUP');
  }
  const next = { ...source, setup } as Source;
  const stored = storedSetup(next, readInfo(row.setup).notes);
  await withBatch(importId, ['ADDING'], async (tx) => {
    const { count } = await tx.communityImportSource.updateMany({
      where: { id: sourceId, importId },
      data: { setup: asJson(stored) },
    });
    if (count === 0) throw noSource();
    await tx.communityImport.update({ where: { id: importId }, data: { error: null } });
  });
  return shown({ ...row, setup: stored as unknown as Prisma.JsonValue }, next, query);
}
