import { POST_HIGHLIGHTS, POST_TEXT_COLOURS } from './palette';

/**
 * A post's text, read into pieces a page can draw (PLAN.md 5.4, 8).
 *
 * The API has already cleaned it (backend/src/community/text.ts). This keeps
 * only what posts can have, by name, so nothing else can ever reach a page,
 * and the text itself is never put in as HTML. It's also what lets a hashtag
 * or a hidden contact detail be a real link or button. It runs the same on
 * the server and in the browser.
 */

export type PostTag =
  | 'p'
  | 'strong'
  | 'em'
  | 'u'
  | 's'
  | 'h3'
  | 'h4'
  | 'ul'
  | 'ol'
  | 'li'
  | 'blockquote'
  | 'code'
  | 'mark'
  | 'span';

export type PostNode =
  | { kind: 'text'; text: string }
  | { kind: 'break' }
  | { kind: 'rule' }
  /** A phone number or email, hidden until it's tapped */
  | { kind: 'contact' }
  | { kind: 'hashtag'; tag: string; children: PostNode[] }
  | { kind: 'link'; href: string; children: PostNode[] }
  | {
      kind: 'element';
      tag: PostTag;
      align?: 'center' | 'right';
      colour?: string;
      highlight?: string;
      children: PostNode[];
    };

const TAGS: Record<string, PostTag> = {
  p: 'p',
  strong: 'strong',
  b: 'strong',
  em: 'em',
  i: 'em',
  u: 'u',
  s: 's',
  h3: 'h3',
  h4: 'h4',
  ul: 'ul',
  ol: 'ol',
  li: 'li',
  blockquote: 'blockquote',
  code: 'code',
  mark: 'mark',
  span: 'span',
};

const COLOURS = new Set(POST_TEXT_COLOURS.map((c) => c.value));
const HIGHLIGHTS = new Set(POST_HIGHLIGHTS.map((c) => c.value));

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: String.fromCharCode(160),
};

/** "&amp;" as "&"; anything that isn't a known one stays as it is. */
export function decodeText(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const n =
      code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole;
  });
}

const TOKEN = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9]*)((?:[^"'>]|"[^"]*"|'[^']*')*)>|[^<]+|</gi;
const ATTRIBUTE = /([a-z-]+)\s*=\s*"([^"]*)"/gi;

function attributesOf(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name, value] of text.matchAll(ATTRIBUTE)) {
    found.set(name.toLowerCase(), decodeText(value));
  }
  return found;
}

function styleOf(
  style: string | undefined,
): Pick<Extract<PostNode, { kind: 'element' }>, 'align' | 'colour' | 'highlight'> {
  const found: ReturnType<typeof styleOf> = {};
  for (const part of (style ?? '').split(';')) {
    const [name, value] = part.split(':').map((s) => s?.trim().toLowerCase());
    if (name === 'text-align' && (value === 'center' || value === 'right')) found.align = value;
    if (name === 'color' && value && COLOURS.has(value)) found.colour = value;
    if (name === 'background-color' && value && HIGHLIGHTS.has(value)) found.highlight = value;
  }
  return found;
}

const isSafe = (href: string): boolean => /^(?:https?:\/\/|mailto:|tel:)/i.test(href);

/** The pieces of a post's text. Anything posts can't have is just its words. */
export function parsePostHtml(html: string): PostNode[] {
  const root: PostNode[] = [];
  // What's open now, and where its pieces go. A tag posts can't have passes
  // its pieces on to whatever it's in.
  const open: Array<{ name: string; into: PostNode[] }> = [{ name: '', into: root }];
  const into = () => open[open.length - 1].into;

  for (const match of html.matchAll(TOKEN)) {
    const [whole, closing, rawName, rest = ''] = match;
    const name = rawName?.toLowerCase();
    if (!name) {
      if (!whole.startsWith('<!--')) into().push({ kind: 'text', text: decodeText(whole) });
      continue;
    }
    if (closing) {
      const at = open.map((o) => o.name).lastIndexOf(name);
      if (at > 0) open.length = at;
      continue;
    }
    if (name === 'br') {
      into().push({ kind: 'break' });
      continue;
    }
    if (name === 'hr') {
      into().push({ kind: 'rule' });
      continue;
    }
    if (rest.trimEnd().endsWith('/')) continue;

    const attributes = attributesOf(rest);
    if (attributes.has('data-contact-hidden')) {
      into().push({ kind: 'contact' });
      // Its words ("Show contact") are the button's
      open.push({ name, into: [] });
      continue;
    }
    const children: PostNode[] = [];
    if (name === 'a') {
      const tag = attributes.get('data-hashtag');
      const href = attributes.get('href') ?? '';
      if (tag) into().push({ kind: 'hashtag', tag, children });
      else if (isSafe(href)) into().push({ kind: 'link', href, children });
      else {
        open.push({ name, into: into() });
        continue;
      }
    } else if (name === 'script' || name === 'style') {
      open.push({ name, into: [] });
      continue;
    } else if (TAGS[name]) {
      into().push({
        kind: 'element',
        tag: TAGS[name],
        ...styleOf(attributes.get('style')),
        children,
      });
    } else {
      open.push({ name, into: into() });
      continue;
    }
    open.push({ name, into: children });
  }
  return root;
}

/** Its words only, for how long it is and for screen readers. */
export function postText(nodes: PostNode[]): string {
  return nodes
    .map((node) => {
      switch (node.kind) {
        case 'text':
          return node.text;
        case 'break':
          return '\n';
        case 'rule':
        case 'contact':
          return ' ';
        case 'element': {
          const inner = postText(node.children);
          return ['p', 'li', 'h3', 'h4', 'blockquote'].includes(node.tag) ? `${inner}\n` : inner;
        }
        default:
          return postText(node.children);
      }
    })
    .join('');
}

/** Whether there's anything to see in a piece of a post's text (a hidden contact counts). */
export const hasText = (html: string | null | undefined): boolean =>
  Boolean(html) &&
  ((html as string).includes('data-contact-hidden') ||
    postText(parsePostHtml(html as string)).trim() !== '');
