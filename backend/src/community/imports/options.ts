import { z } from 'zod';
import { CONTENT_LIMITS, contentSchema, isDay, typedText, type CommunityContent } from '../content';
import { publisherInput } from '../publishers';

/**
 * What staff choose for a whole batch, and what happens to its posts
 * (PLAN.md 6.7). A post's own values win: these only fill in what it left
 * empty, and add to its labels and hashtags.
 */

const words = (max: number) => typedText.pipe(z.string().max(max)).default('');

const forAll = z.object({
  /** Null: the default publisher */
  publisher: publisherInput.nullable().default(null),
  labels: z.array(words(CONTENT_LIMITS.label)).max(CONTENT_LIMITS.labels).default([]),
  hashtags: z.array(words(40)).max(CONTENT_LIMITS.hashtags).default([]),
  source: words(CONTENT_LIMITS.source),
  endsOn: z.string().refine(isDay, 'Choose a day').nullable().default(null),
  /** One tick for every post with contact details (D10) */
  contactConsent: z.boolean().default(false),
});

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time');

/** What happens to the posts */
const action = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('DRAFTS') }),
  z.object({ mode: z.literal('PUBLISH') }),
  z.object({ mode: z.literal('SAME'), at: z.coerce.date() }),
  z.object({
    mode: z.literal('SPREAD'),
    start: z.coerce.date(),
    gapMinutes: z.number().int().min(1).max(720),
    from: clock,
    to: clock,
  }),
]);

export const runInput = z.object({ forAll, action });
export type RunInput = z.infer<typeof runInput>;

/** Kept on the batch while it runs (`CommunityImport.options`) */
const stored = runInput.extend({
  /** Who started it. Its posts are theirs, and it can only do what they may. */
  actorId: z.string(),
  /** When each post goes out, by its item, if they're scheduled */
  times: z.record(z.string(), z.coerce.date()).default({}),
});
export type StoredOptions = z.infer<typeof stored>;

/** A batch's options; null before it has been run. */
export function readOptions(value: unknown): StoredOptions | null {
  const parsed = stored.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/**
 * What was chosen last time, for the page to start with. Never who started
 * it or when each one went out, and contact permission is given each time.
 */
export const shownOptions = (value: unknown): RunInput | null => {
  const options = readOptions(value);
  return (
    options && {
      forAll: { ...options.forAll, contactConsent: false },
      action: options.action,
    }
  );
};

const together = (own: string[], more: string[], most: number): string[] => {
  const seen = new Set<string>();
  return [...own, ...more]
    .filter((item) => {
      const key = item.toLowerCase();
      return item && !seen.has(key) && Boolean(seen.add(key));
    })
    .slice(0, most);
};

/** A post with what was chosen for the whole batch. */
export function withForAll(content: CommunityContent, all: RunInput['forAll']): CommunityContent {
  return contentSchema.parse({
    ...content,
    publisher: content.publisher ?? all.publisher,
    labels: together(content.labels, all.labels, CONTENT_LIMITS.labels),
    hashtags: together(content.hashtags, all.hashtags, CONTENT_LIMITS.hashtags),
    source: content.source || all.source,
    endsOn: content.endsOn ?? all.endsOn,
    contactConsent: content.contactConsent || all.contactConsent,
  });
}
