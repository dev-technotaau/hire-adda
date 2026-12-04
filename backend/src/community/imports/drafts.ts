import type { SkillsDictionary } from '../../ingest/pipeline/skills';
import { chatHtml, plainHtml, tidyMessage } from '../chat-text';
import type { Issue } from '../check';
import { CONTENT_LIMITS, contentSchema, type CommunityContent } from '../content';
import { MESSAGE_MAX, readMessage } from '../smart-fill';
import type { ColumnKey } from './columns';

/** A sheet's cells, by what their columns are */
export type Cells = Partial<Record<ColumnKey, string>>;

/** A post read from a file or text, before it's checked (PLAN.md 6.7). */
export interface Draft {
  /** Where in its source it came from: "Row 12", "Part 3" */
  ref: string;
  content: CommunityContent;
  /** What stops it until staff fix it */
  errors: Issue[];
  /** What to look at, such as a cell that couldn't be read */
  notes: string[];
  /** What it was read from, so it can be downloaded again if it can't be posted */
  original: Cells[];
}

/** What kind of posts a file or text is for. AUTO: a requirement when it names a role. */
export type PostsKind = 'AUTO' | 'REQUIREMENT' | 'SOCIAL';

export interface DraftContext {
  now: Date;
  skills: SkillsDictionary | null;
  /** The labels in Settings */
  labels: readonly string[];
  /** The default publisher's name */
  publisher: string;
  /** Saved publishers, by their name in lower case */
  publishers: ReadonlyMap<string, NonNullable<CommunityContent['publisher']>>;
  /** The batch's pictures, by `pictureKey` */
  pictures: ReadonlyMap<string, string>;
}

/** A picture's name, for matching: without its folder or case */
export const pictureKey = (name: string): string =>
  (name.split(/[\\/]/).pop() ?? '').normalize('NFC').trim().toLowerCase();

/** A text as a field's HTML. One that's too long with its formatting goes in without it. */
export function textHtml(text: string, max: number = CONTENT_LIMITS.bodyHtml): string {
  const html = chatHtml(text);
  return html.length <= max ? html : plainHtml(text, max);
}

/** A whole text as a requirement, with smart fill */
export const readWhole = (text: string, ctx: DraftContext): CommunityContent =>
  readMessage(text, { now: ctx.now, skills: ctx.skills, labels: ctx.labels });

export const namesRole = (content: CommunityContent): boolean =>
  Boolean(content.requirement?.roles.some((role) => role.title));

export const tooLongToRead = (length: number): Issue => ({
  code: 'TEXT_TOO_LONG',
  field: 'body',
  message: `This has ${length.toLocaleString('en-IN')} characters, but one post can be read from up to ${MESSAGE_MAX.toLocaleString('en-IN')}. Go back and split it, so only its start is here.`,
});

/** One text as one post. */
export function textDraft(ref: string, raw: string, kind: PostsKind, ctx: DraftContext): Draft {
  const text = tidyMessage(raw);
  const draft = (content: CommunityContent, errors: Issue[] = []): Draft => ({
    ref,
    content,
    errors,
    notes: [],
    original: [{ message: text }],
  });
  if (text.length > MESSAGE_MAX) {
    const body = plainHtml(text.slice(0, 2_000), CONTENT_LIMITS.bodyHtml);
    return draft(contentSchema.parse({ type: 'SOCIAL', body }), [tooLongToRead(text.length)]);
  }
  if (kind !== 'SOCIAL') {
    const content = readWhole(text, ctx);
    if (kind === 'REQUIREMENT' || namesRole(content)) return draft(content);
  }
  return draft(contentSchema.parse({ type: 'SOCIAL', body: textHtml(text) }));
}

/** One picture as one post. */
export const pictureDraft = (picture: { id: string; name: string }): Draft => ({
  ref: picture.name,
  content: contentSchema.parse({ type: 'SOCIAL', media: [{ id: picture.id }] }),
  errors: [],
  notes: [],
  original: [{ pictures: picture.name }],
});
