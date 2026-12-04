import {
  contactsInHtml,
  findContacts,
  isContactLink,
  maskHtml,
  maskText,
  type FoundContact,
} from './contact-text';
import type { CommunityContent } from './content';
import { textOf } from './text';

/**
 * Every text in a post, for what must reach all of them: hiding contact
 * details, removing them for good, and looking for blocked ones (PLAN.md D2,
 * 8).
 *
 * It goes through the whole post, so a field added later is covered without
 * being listed. Only ids, choices and dates are left out, by name: their
 * values are never words. The contact fields are handled on their own.
 */

/** The editor's fields, as cleaned HTML (content.ts, RICH_TEXT_FIELDS) */
const HTML = new Set(['body', 'applyNote', 'responsibilities', 'requirements', 'benefits']);

const LINKS = new Set(['url', 'video', 'website', 'mapUrl', 'applyUrl']);

/** Ids, choices and dates */
const FIXED = new Set([
  'id',
  'coverId',
  'pictureId',
  'key',
  'group',
  'type',
  'kind',
  'background',
  'results',
  'closesAt',
  'endsOn',
  'from',
  'to',
  'timeFrom',
  'timeTo',
  'applyBy',
  'jobType',
  'workMode',
  'shift',
  'education',
  'degrees',
  'licence',
  'gender',
  'currency',
  'payPeriod',
]);

export interface TextEdit {
  plain: (text: string) => string;
  html: (html: string) => string;
  link: (url: string) => string;
}

function walk(value: unknown, key: string, edit: TextEdit): unknown {
  if (typeof value === 'string') {
    if (!value || FIXED.has(key)) return value;
    if (HTML.has(key)) return edit.html(value);
    if (LINKS.has(key)) return edit.link(value);
    return edit.plain(value);
  }
  // A list's items are its field's: `skills`, `places`…
  if (Array.isArray(value)) return value.map((item) => walk(item, key, edit));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k, edit)]));
  }
  return value;
}

/** A post with each of its texts and links changed, apart from its contact fields. */
export function editTexts(content: CommunityContent, edit: TextEdit): CommunityContent {
  const { contacts, ...rest } = content;
  return { ...(walk(rest, '', edit) as Omit<CommunityContent, 'contacts'>), contacts };
}

export interface VisibleText {
  /** Its path in the content ("requirement.roles.0.title") */
  field: string;
  /** In plain words; a link's is its address */
  text: string;
  isLink: boolean;
}

/**
 * Every text in a post that visitors could read, apart from its contact
 * fields. Like the rest here, it goes through the whole post.
 */
export function visibleTexts(content: CommunityContent): VisibleText[] {
  const out: VisibleText[] = [];
  const go = (value: unknown, key: string, field: string): void => {
    if (typeof value === 'string') {
      if (!value || FIXED.has(key)) return;
      out.push({ field, text: HTML.has(key) ? textOf(value) : value, isLink: LINKS.has(key) });
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => go(item, key, `${field}.${i}`));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) go(v, k, field ? `${field}.${k}` : k);
    }
  };
  go({ ...content, source: '', notes: '', contacts: [] }, '', '');
  return out;
}

/**
 * The words in a post's contacts: names, job titles and the best times to
 * call. People see them after the tap, and a number can be typed in one.
 */
export const contactWords = (content: CommunityContent): string[] =>
  content.contacts.flatMap((c) => [c.name, c.title, c.bestTime]).filter(Boolean);

/** A post as it's shown before the tap: every contact detail in its texts and links hidden. */
export const maskContent = (content: CommunityContent): CommunityContent =>
  editTexts(content, {
    plain: maskText,
    html: maskHtml,
    link: (url) => (isContactLink(url) ? '' : url),
  });

/** The contact details typed outside the contact fields, where visitors could read them. */
export function typedContacts(content: CommunityContent): FoundContact[] {
  const found: FoundContact[] = [];
  editTexts(
    { ...content, source: '', notes: '' },
    {
      plain: (text) => {
        found.push(...findContacts(text));
        return text;
      },
      html: (html) => {
        found.push(...contactsInHtml(html));
        return html;
      },
      link: (url) => {
        if (isContactLink(url)) found.push({ kind: 'PHONE', text: url, index: -1, end: -1 });
        return url;
      },
    }
  );
  return found;
}
