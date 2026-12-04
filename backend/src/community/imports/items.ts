import type { CommunityImportItemStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { savableJson } from '../../utils/savable';
import { contactValuesOf } from '../blocked';
import { checkPost, type Issue } from '../check';
import { mediaIdsOf, richTexts, type CommunityContent } from '../content';
import type { CommunitySettings } from '../settings';
import { searchable, textOf } from '../text';
import type { Draft } from './drafts';

/** A batch's posts while staff check them (PLAN.md 6.7): what's wrong with each, and repeats. */

/** Not allowed, whoever posts it: only a single post can be published past the first two (D9) */
const NOT_ALLOWED = new Set(['ASKS_FOR_MONEY', 'ASKS_FOR_ID', 'BLOCKED_CONTACT']);
/** Asked for once, for the whole batch (D10) */
const ASKED_LATER = new Set(['CONSENT']);

const issue = z.object({
  code: z.string(),
  field: z.string(),
  message: z.string(),
  overridable: z.boolean().optional(),
});

const itemIssues = z.object({
  errors: z.array(issue).catch([]).default([]),
  warnings: z.array(issue).catch([]).default([]),
  /** What was found as it was read, such as a cell that couldn't be */
  notes: z.array(z.string()).catch([]).default([]),
  /** Staff have changed it since, so it isn't what's in the file */
  edited: z.boolean().catch(false).default(false),
});
export type ItemIssues = z.infer<typeof itemIssues>;

/** What's stored; an item that has been cleared has none. */
export const readIssues = (value: unknown): ItemIssues =>
  itemIssues.safeParse(value).data ?? { errors: [], warnings: [], notes: [], edited: false };

/**
 * The posts an item may repeat. Only their ids are kept, and the rest is
 * looked up each time: details removed from a post aren't left here.
 */
const itemDuplicates = z.object({
  posts: z.array(z.string()).catch([]).default([]),
  /** Earlier posts in the same batch, by their position */
  items: z.array(z.number()).catch([]).default([]),
});
export type ItemDuplicates = z.infer<typeof itemDuplicates>;

export const readDuplicates = (value: unknown): ItemDuplicates =>
  itemDuplicates.safeParse(value).data ?? { posts: [], items: [] };

/** What an item is, from what's wrong with it */
export function statusFor(
  errors: readonly Issue[],
  duplicates: ItemDuplicates
): CommunityImportItemStatus {
  if (errors.some((e) => NOT_ALLOWED.has(e.code))) return 'BLOCKED';
  if (errors.length > 0) return 'NEEDS_FIX';
  return duplicates.posts.length + duplicates.items.length > 0 ? 'DUPLICATE' : 'READY';
}

/** Possible repeats start unticked, and one that isn't allowed can't be ticked */
export const startsTicked = (status: CommunityImportItemStatus): boolean =>
  status === 'READY' || status === 'NEEDS_FIX';

export interface CheckedItem {
  errors: Issue[];
  warnings: Issue[];
  /** The ids of the posts it may repeat */
  posts: string[];
}

/** The same checks as every other post, apart from the batch's own tick for contact details. */
export async function checkItem(
  content: CommunityContent,
  opts: { settings: CommunitySettings; now: Date }
): Promise<CheckedItem> {
  const { errors, warnings, duplicates } = await checkPost(content, {
    settings: opts.settings,
    postId: null,
    now: opts.now,
  });
  return {
    errors: errors.filter((e) => !ASKED_LATER.has(e.code)),
    // Said beside each repeat instead
    warnings: warnings.filter((w) => w.code !== 'DUPLICATE'),
    posts: duplicates.map((post) => post.id),
  };
}

/**
 * What makes two posts in a batch likely repeats: the same number or email
 * for the same role, or the same text (a sentence of it at least).
 */
export function repeatKeys(content: CommunityContent): string[] {
  const titles = (content.requirement?.roles ?? [])
    .map((role) => searchable(role.title))
    .filter(Boolean);
  const places = [
    ...new Set(
      (content.requirement?.roles ?? []).flatMap((r) => r.places.map((p) => searchable(p)))
    ),
  ].sort();
  const values = contactValuesOf(content).map((v) =>
    v.kind === 'PHONE' ? v.value.replace(/^\+(?:91)?/, '') : v.value
  );
  const words = searchable(...richTexts(content).map(textOf));
  return [
    ...values.flatMap((value) => titles.map((title) => `${value}|${title}|${places.join(',')}`)),
    ...(words.length >= 60 ? [words.slice(0, 2_000)] : []),
  ];
}

/** Which earlier posts in the batch each may repeat, by position: the first with a key of its */
export class Repeats {
  private readonly first = new Map<string, number>();

  /** The ones this may repeat. Those after it are then compared with it too. */
  add(position: number, content: CommunityContent): number[] {
    const keys = repeatKeys(content);
    const repeats = new Set(keys.flatMap((key) => this.first.get(key) ?? []));
    for (const key of keys) if (!this.first.has(key)) this.first.set(key, position);
    return [...repeats].sort((a, b) => a - b);
  }
}

/** A post's content, problems and repeats, as they're saved */
export const itemState = (
  content: CommunityContent,
  issues: ItemIssues,
  duplicates: ItemDuplicates
) => {
  const status = statusFor(issues.errors, duplicates);
  return {
    content: content as unknown as Prisma.InputJsonValue,
    issues: savableJson(issues) as unknown as Prisma.InputJsonValue,
    duplicateOf: duplicates as unknown as Prisma.InputJsonValue,
    mediaIds: mediaIdsOf(content),
    status,
  };
};

/** An item as it's saved, from a post that was read and then checked */
export function itemRow(
  draft: Draft,
  checked: CheckedItem,
  repeats: number[],
  at: { importId: string; position: number; source: string }
): Prisma.CommunityImportItemCreateManyInput {
  const state = itemState(
    draft.content,
    {
      errors: [...draft.errors, ...checked.errors],
      warnings: checked.warnings,
      notes: draft.notes,
      edited: false,
    },
    { posts: checked.posts, items: repeats }
  );
  return {
    ...at,
    ...state,
    sourceRef: draft.ref,
    rawText: JSON.stringify(draft.original),
    selected: startsTicked(state.status),
  };
}
