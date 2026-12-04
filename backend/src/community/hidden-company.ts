import type { CommunityPost } from '@prisma/client';
import { kebabize } from '../lib/slugs';
import { registeredEntitySuffix } from '../utils/legal-identity';
import { maskText } from './contact-text';
import type { CommunityContent } from './content';
import { nameKey, wordsPattern } from './text';
import { visibleTexts } from './texts';

/**
 * A company whose name is hidden (docs/community-feed/PLAN.md 6.3).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Its name, About and website are left out wherever visitors could see or
 * search them. The rest of the post is the staff's own words, so they're
 * warned when the name is still in them. If it's in the post's address, the
 * post gets a new one.
 */

/** A company's name as people usually write it: "ABC Foods" for "ABC Foods Pvt. Ltd." */
function usualName(name: string): string {
  const ending = registeredEntitySuffix(name);
  const usual = ending ? name.slice(0, name.lastIndexOf(ending)) : name;
  return usual.replace(/[\s,(.]+$/, '').trim() || name.trim();
}

/** Never shown while the name is hidden */
const HIDDEN_WITH_IT = /^requirement\.(?:companyName|about|website)$/;

/** Where a text is, in words. The first one that fits is used. */
const WHERE: ReadonlyArray<readonly [field: string, words: string]> = [
  ['headline', 'the headline'],
  ['body', 'the introduction'],
  ['publisher', 'who it’s from'],
  ['media', 'a picture’s caption or description'],
  ['files', 'a file’s name'],
  ['hashtags', 'the hashtags'],
  ['labels', 'a label'],
  ['requirement.agencyName', 'the agency’s name'],
  ['requirement.walkIn', 'the walk-in details'],
  ['requirement.apply', 'how to apply'],
  ['requirement.roles', 'a role'],
];

/** Where people can still read a hidden company's name; null when they can't. */
export function hiddenNameIn(content: CommunityContent): { field: string; where: string } | null {
  const req = content.requirement;
  if (!req?.companyHidden || !req.companyName) return null;
  const name = usualName(req.companyName);
  const words = wordsPattern([name]);
  // "abcfoods.in" and "#ABCFoods". A short name, or one word, is in too many others.
  const joined = nameKey(name);
  const severalWords = /\S\s+\S/.test(name);
  const found = visibleTexts(content).find(({ field, text, isLink }) => {
    if (HIDDEN_WITH_IT.test(field)) return false;
    // An email with the company's name in it is only shown after the tap
    const shown = maskText(text);
    if (words && shown.search(words) !== -1) return true;
    return (
      joined.length >= 5 &&
      (isLink || severalWords) &&
      shown.split(/\s+/).some((word) => nameKey(word).includes(joined))
    );
  });
  if (!found) return null;
  const [, where = 'the post'] = WHERE.find(([field]) => found.field.startsWith(field)) ?? [];
  return { field: found.field, where };
}

/**
 * Whether saving this gives the post a new address, because its address
 * names a company that's hidden now. Addresses come from the headline
 * ("…-at-abc-foods-x7k2") and otherwise never change, so this only happens
 * when the name is hidden after the post has one.
 */
export function needsNewAddress(
  post: Pick<CommunityPost, 'slug' | 'content'>,
  next: CommunityContent
): boolean {
  if (!post.slug || !next.requirement?.companyHidden) return false;
  const before = post.content as { requirement?: { companyName?: unknown } | null } | null;
  // It may have been cleared as it was hidden
  const names = [next.requirement.companyName, before?.requirement?.companyName];
  const address = `-${post.slug}-`;
  return names.some((name) => {
    if (typeof name !== 'string') return false;
    const part = kebabize(usualName(name));
    // A long headline's address can stop partway through the name
    const [start] = part.split('-');
    return (
      part !== '' &&
      (address.includes(`-${part}-`) || (start.length >= 3 && address.includes(`-at-${start}-`)))
    );
  });
}
