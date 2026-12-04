import type { CommunityImportSource } from '@prisma/client';
import { z } from 'zod';
import { COLUMN_KEYS, columnOf, suggestColumns, type Remembered, type TableSetup } from './columns';
import type { Draft, DraftContext, PostsKind } from './drafts';
import { pictureDraft, textDraft } from './drafts';
import { countRows, tableDrafts } from './rows';
import {
  IMPORT_LIMITS,
  type ChatData,
  type PicturesData,
  type TableData,
  type TextData,
} from './sources';
import { partsOf, suggestMessages, suggestStarts } from './split';

/**
 * How staff want each file or text turned into posts (PLAN.md 6.7): a
 * sheet's columns, where a text is split, which chat messages are posts,
 * and what the pictures are for.
 */

const posts = z.enum(['AUTO', 'REQUIREMENT', 'SOCIAL']).default('AUTO');
const places = z.number().int().min(0);
/** Where a text can be split: some of its parts can be left out, so it's more than a batch has */
const MOST_STARTS = IMPORT_LIMITS.posts * 2;

const tableSetup = z
  .object({
    header: z.number().int().min(-1).max(IMPORT_LIMITS.rows),
    columns: z.array(z.enum(COLUMN_KEYS).nullable()).max(IMPORT_LIMITS.columns),
    posts,
  })
  .refine(
    ({ columns }) => {
      const once = columns.filter((key) => key && !columnOf(key).joins);
      return new Set(once).size === once.length;
    },
    { message: 'Two columns are matched to the same thing. Change one of them.' }
  );
const textSetup = z.object({
  /** The line each post starts on, from 0 */
  starts: z.array(places).max(MOST_STARTS),
  /** The ones of those to leave out */
  skip: z.array(places).max(MOST_STARTS).default([]),
  posts,
});
const chatSetup = z.object({
  /** The messages that are posts, by their place in the chat, from 0 */
  chosen: z.array(places).max(IMPORT_LIMITS.messages),
  posts,
});
const picturesSetup = z.object({
  /** A post for each picture, or only for the rows that name them */
  use: z.enum(['EACH', 'MATCH']),
});

export type TextSetup = z.infer<typeof textSetup>;
export type ChatSetup = z.infer<typeof chatSetup>;
export type PicturesSetup = z.infer<typeof picturesSetup>;

/** A source, with what was read and how it's set up, by its kind */
export type Source = { id: string; name: string; position: number } & (
  | { kind: 'TABLE'; data: TableData; setup: TableSetup }
  | { kind: 'TEXT'; data: TextData; setup: TextSetup }
  | { kind: 'CHAT'; data: ChatData; setup: ChatSetup }
  | { kind: 'PICTURES'; data: PicturesData; setup: PicturesSetup }
);

const SETUPS = {
  TABLE: tableSetup,
  TEXT: textSetup,
  CHAT: chatSetup,
  PICTURES: picturesSetup,
} as const;

export const isKind = (kind: string): kind is Source['kind'] => Object.hasOwn(SETUPS, kind);

/** Check a setup the page sent. */
export const readSetup = (kind: Source['kind'], setup: unknown): Source['setup'] =>
  SETUPS[kind].parse(setup);

/** How each kind would be set up. Staff check it first. */
export function suggestSetup(
  source: Pick<Source, 'kind' | 'data'>,
  remembered: Remembered
): Source['setup'] {
  switch (source.kind) {
    case 'TABLE':
      return suggestColumns(source.data as TableData, remembered);
    case 'TEXT':
      return {
        starts: suggestStarts(source.data as TextData).slice(0, MOST_STARTS),
        skip: [],
        posts: 'AUTO',
      };
    case 'CHAT':
      return {
        chosen: suggestMessages((source.data as ChatData).messages, IMPORT_LIMITS.posts),
        posts: 'AUTO',
      };
    case 'PICTURES':
      return { use: 'EACH' };
  }
}

const info = z.object({
  /** Its rows, characters, messages or pictures */
  amount: z.number().catch(0).default(0),
  /** About how many posts it makes */
  posts: z.number().catch(0).default(0),
  /** What staff should know, such as pages that weren't read */
  notes: z.array(z.string()).catch([]).default([]),
});

/**
 * What the batch's page shows of a source. It's kept with its setup, so the
 * page doesn't open everything that was read (up to 15 MB) just to say how
 * much there is.
 */
export type SourceInfo = z.infer<typeof info>;

export const readInfo = (setup: unknown): SourceInfo =>
  info.safeParse((setup as { info?: unknown } | null)?.info).data ?? info.parse({});

function amountIn(source: Source): number {
  switch (source.kind) {
    case 'TABLE':
      return Math.max(0, source.data.rows.length - (source.setup.header + 1));
    case 'TEXT':
      return source.data.text.length;
    case 'CHAT':
      return source.data.messages.length;
    case 'PICTURES':
      return source.data.pictures.length;
  }
}

/** A setup as it's stored, with what its source makes */
export const storedSetup = (source: Source, notes: string[]) => ({
  ...source.setup,
  info: { amount: amountIn(source), posts: countPosts(source), notes } satisfies SourceInfo,
});

/** A stored source. Null when this version doesn't know its kind, or can't read it. */
export function readSource(row: CommunityImportSource): Source | null {
  if (!isKind(row.kind) || !row.data) return null;
  const setup = SETUPS[row.kind].safeParse(row.setup);
  if (!setup.success) return null;
  return {
    id: row.id,
    name: row.name,
    position: row.position,
    kind: row.kind,
    data: row.data,
    setup: setup.data,
  } as unknown as Source;
}

/** The parts of a text that will be posts */
export const textParts = ({ text }: Pick<TextData, 'text'>, setup: TextSetup) =>
  partsOf(text, setup.starts).filter((part) => !setup.skip.includes(part.start));

const chosenIn = ({ messages }: ChatData, { chosen }: ChatSetup): number[] =>
  [...new Set(chosen)].filter((i) => i < messages.length).sort((a, b) => a - b);

/** About how many posts a source makes. One with more roles than a post can have makes more. */
export function countPosts(source: Source): number {
  switch (source.kind) {
    case 'TABLE':
      return countRows(source.data, source.setup);
    case 'TEXT':
      return textParts(source.data, source.setup).length;
    case 'CHAT':
      return chosenIn(source.data, source.setup).length;
    case 'PICTURES':
      return source.setup.use === 'EACH' ? source.data.pictures.length : 0;
  }
}

const chatTime = (at: string): string =>
  new Date(`${at}:00Z`).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });

/**
 * Most messages don't name a company. Their posts say it's hidden, so they
 * don't each need fixing. Staff can still add it.
 */
function withCompany(draft: Draft): Draft {
  const { requirement } = draft.content;
  if (!requirement || requirement.companyName || requirement.companyHidden) return draft;
  return {
    ...draft,
    content: { ...draft.content, requirement: { ...requirement, companyHidden: true } },
  };
}

/** A source's posts, a few at a time */
export function* draftsFrom(source: Source, ctx: DraftContext): Generator<Draft[]> {
  for (const drafts of readDrafts(source, ctx)) yield drafts.map(withCompany);
}

function* readDrafts(source: Source, ctx: DraftContext): Generator<Draft[]> {
  const kind: PostsKind = 'posts' in source.setup ? source.setup.posts : 'AUTO';
  switch (source.kind) {
    case 'TABLE':
      yield* tableDrafts(source.data, source.setup, ctx);
      return;
    case 'TEXT': {
      const parts = textParts(source.data, source.setup);
      for (const [i, part] of parts.entries()) {
        yield [textDraft(parts.length > 1 ? `Post ${i + 1}` : '', part.text, kind, ctx)];
      }
      return;
    }
    case 'CHAT':
      for (const i of chosenIn(source.data, source.setup)) {
        const { at, text } = source.data.messages[i];
        yield [textDraft(`Message from ${chatTime(at)}`, text, kind, ctx)];
      }
      return;
    case 'PICTURES':
      if (source.setup.use === 'EACH') {
        for (const picture of source.data.pictures) yield [pictureDraft(picture)];
      }
  }
}
