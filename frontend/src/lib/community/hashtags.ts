import type { PostContent } from '@/types/community-admin';

/**
 * Hashtags in the post editor (docs/community-feed/PLAN.md 6.2, 6.3). The
 * API finds and stores them when a post is saved; `hashtagsIn` is its same
 * rule (backend/src/community/text.ts), for showing them while typing.
 */

const HASHTAG = /(^|[^\p{L}\p{N}_&#/])#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_]{1,39})/gu;

function keyOf(raw: string): string | null {
  const tag = raw
    // Fancy letters as plain ones
    .normalize('NFKC')
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, '')
    .toLowerCase()
    .slice(0, 40);
  // A number alone ("#1") isn't a hashtag, and nor is anything with a phone number in it
  return tag.length >= 2 && /\p{L}/u.test(tag) && !/\p{Nd}{7}/u.test(tag) ? tag : null;
}

/** The hashtags in a text, each once, in order. */
export function hashtagsIn(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(HASHTAG)) {
    const key = keyOf(match[2]);
    if (key) found.add(key);
  }
  return [...found];
}

/** "Field sales executive" as "FieldSalesExecutive"; '' when it isn't a hashtag */
function tagFrom(words: string): string {
  const tag = words
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => word.charAt(0).toLocaleUpperCase('en-IN') + word.slice(1))
    .join('');
  return tag.length <= 40 && keyOf(tag) ? tag : '';
}

/** Hashtags that fit a post, from its fields: its roles, places, industry and labels. */
export function suggestedHashtags(content: PostContent): string[] {
  const { requirement } = content;
  const roles = requirement?.roles ?? [];
  // A place's first part: "Indore" for "Indore, Madhya Pradesh"
  const places = [...roles.flatMap((role) => role.places), content.place].map(
    (place) => place.split(',')[0],
  );
  const cities = [...new Set(places.map(tagFrom).filter(Boolean))];
  const words = [
    ...roles.map((role) => tagFrom(role.title)),
    ...cities.flatMap((city) => [city, `${city}Jobs`]),
    tagFrom(requirement?.industry ?? ''),
    requirement?.walkIn.on ? 'WalkIn' : '',
    roles.some((role) => role.freshers) ? 'FresherJobs' : '',
    roles.some((role) => role.workMode === 'REMOTE') ? 'WorkFromHome' : '',
    ...content.labels.map(tagFrom),
  ];
  const seen = new Set<string>();
  return words
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 15);
}
