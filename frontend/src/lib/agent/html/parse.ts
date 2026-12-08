/**
 * A small, forgiving HTML reader for the page-to-Markdown conversion
 * (lib/agent/html/to-markdown.ts). It reads what our own server renders
 * (React's output, user text already escaped or sanitised), so it follows
 * the HTML parsing rules a page like that needs rather than all of them:
 *
 * - tags, attributes (quoted, unquoted, bare), character references;
 * - void elements, and the end tags HTML lets a page leave out (p, li, dt/dd,
 *   table rows and cells, options);
 * - raw text (script, style, …) read up to its own end tag, unparsed;
 * - comments and doctypes dropped, except React's Suspense markers, which
 *   resolveStreamed() needs to put streamed content where it belongs;
 * - an end tag closes only what a browser would close with it, and nesting
 *   past MAX_DEPTH is read flat.
 *
 * Linear in the length of the page; nothing here runs or fetches anything.
 */
import { decodeEntities } from './entities';

export interface HtmlElement {
  type: 'element';
  /** Lower case */
  tag: string;
  /** Lower-case names; the first of a repeated attribute wins */
  attrs: Map<string, string>;
  children: HtmlNode[];
}

export interface HtmlText {
  type: 'text';
  text: string;
}

/** React's Suspense boundary markers (<!--$?-->, <!--$-->, <!--$!-->, <!--/$-->) */
export interface HtmlMarker {
  type: 'marker';
  marker: '$?' | '$' | '$!' | '/$';
}

export type HtmlNode = HtmlElement | HtmlText | HtmlMarker;

const set = (...items: string[]) => new Set(items);

const VOID = set(
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'keygen',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
);

/** Read up to their end tag as they are */
const RAW_TEXT = set('script', 'style', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript');
/** Read up to their end tag, character references decoded */
const ESCAPABLE_RAW_TEXT = set('textarea', 'title');

/** A new one of these ends an open <p> */
const CLOSES_P = set(
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'dialog',
  'div',
  'dl',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'main',
  'menu',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
);

/** Structural elements: an end tag for anything else never closes past them */
const SPECIAL = new Set([
  ...CLOSES_P,
  'body',
  'caption',
  'dd',
  'dt',
  'html',
  'li',
  'td',
  'template',
  'th',
  'tr',
  'tbody',
  'thead',
  'tfoot',
]);

/** Where looking for an open element to close stops (HTML's "in scope") */
const SCOPE = set(
  'html',
  'table',
  'td',
  'th',
  'caption',
  'template',
  'object',
  'marquee',
  'applet',
);

const HEADINGS = set('h1', 'h2', 'h3', 'h4', 'h5', 'h6');

/** Deeper than this, elements are read into their parent (real pages stay far below it) */
export const MAX_DEPTH = 200;
/** Attributes kept per element */
const MAX_ATTRS = 64;

const MARKERS = set('$?', '$', '$!', '/$');

const P = set('p');
const P_SCOPE = set('button', 'table', 'td', 'th', 'caption', 'html', 'template', 'object');
const LI = set('li');
const LIST = set('ul', 'ol', 'menu', 'table', 'template');
const DT_DD = set('dt', 'dd');
const DL = set('dl', 'table', 'template');
const TR = set('tr');
const TR_SCOPE = set('thead', 'tbody', 'tfoot', 'table', 'template');
const CELLS = set('td', 'th');
const CELL_SCOPE = set('tr', 'table', 'template');
const SECTIONS = set('thead', 'tbody', 'tfoot');
const SECTION_SCOPE = set('table', 'template');
const OPTION = set('option');
const OPTION_SCOPE = set('select', 'datalist', 'optgroup', 'template');

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 12 || c === 13;
const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

interface StartTag {
  tag: string;
  attrs: Map<string, string>;
  end: number;
}

/** The start tag at `at` (which holds "<" and a letter), or null when it never closes. */
function readStartTag(html: string, at: number): StartTag | null {
  const n = html.length;
  let j = at + 1;
  while (j < n) {
    const c = html.charCodeAt(j);
    if (isSpace(c) || c === 47 || c === 62) break;
    j += 1;
  }
  const tag = html.slice(at + 1, j).toLowerCase();
  const attrs = new Map<string, string>();
  while (j < n) {
    while (j < n && isSpace(html.charCodeAt(j))) j += 1;
    if (j >= n) return null;
    const c = html.charCodeAt(j);
    if (c === 62) return { tag, attrs, end: j + 1 };
    if (c === 47) {
      j += 1;
      continue;
    }
    const nameStart = j;
    j += 1;
    while (j < n) {
      const d = html.charCodeAt(j);
      if (isSpace(d) || d === 47 || d === 62 || d === 61) break;
      j += 1;
    }
    const name = html.slice(nameStart, j).toLowerCase();
    while (j < n && isSpace(html.charCodeAt(j))) j += 1;
    let value = '';
    if (html.charCodeAt(j) === 61) {
      j += 1;
      while (j < n && isSpace(html.charCodeAt(j))) j += 1;
      const quote = html.charCodeAt(j);
      if (quote === 34 || quote === 39) {
        const close = html.indexOf(quote === 34 ? '"' : "'", j + 1);
        if (close === -1) return null;
        value = decodeEntities(html.slice(j + 1, close));
        j = close + 1;
      } else {
        const valueStart = j;
        while (j < n && !isSpace(html.charCodeAt(j)) && html.charCodeAt(j) !== 62) j += 1;
        value = decodeEntities(html.slice(valueStart, j));
      }
    }
    if (!attrs.has(name) && attrs.size < MAX_ATTRS) attrs.set(name, value);
  }
  return null;
}

/** Read a page into a tree. The root is a `#root` element holding the document. */
export function parseHtml(html: string): HtmlElement {
  const root: HtmlElement = { type: 'element', tag: '#root', attrs: new Map(), children: [] };
  const stack: HtmlElement[] = [root];
  const current = () => stack[stack.length - 1];
  const n = html.length;

  const addText = (text: string) => {
    if (!text) return;
    const parent = current();
    const last = parent.children[parent.children.length - 1];
    if (last && last.type === 'text') last.text += text;
    else parent.children.push({ type: 'text', text });
  };

  /** Pop up to and including the nearest open `tags`, unless a `stops` element comes first. */
  const closeOpen = (tags: ReadonlySet<string>, stops: ReadonlySet<string>) => {
    for (let k = stack.length - 1; k > 0; k -= 1) {
      const tag = stack[k].tag;
      if (tags.has(tag)) {
        stack.length = k;
        return;
      }
      if (stops.has(tag)) return;
    }
  };

  /** The end tags HTML implies when this one starts */
  const closeImplied = (tag: string) => {
    if (CLOSES_P.has(tag)) closeOpen(P, P_SCOPE);
    if (HEADINGS.has(tag) && HEADINGS.has(current().tag)) stack.length -= 1;
    if (tag === 'li') closeOpen(LI, LIST);
    else if (tag === 'dt' || tag === 'dd') closeOpen(DT_DD, DL);
    else if (tag === 'tr') closeOpen(TR, TR_SCOPE);
    else if (tag === 'td' || tag === 'th') closeOpen(CELLS, CELL_SCOPE);
    else if (SECTIONS.has(tag)) closeOpen(SECTIONS, SECTION_SCOPE);
    else if (tag === 'option') closeOpen(OPTION, OPTION_SCOPE);
  };

  /**
   * An end tag: a structural one closes its element if one is open in scope
   * (and whatever is open inside it); any other closes its element unless a
   * structural element is in the way, as browsers do.
   */
  const closeTag = (tag: string) => {
    const structural = SPECIAL.has(tag);
    for (let k = stack.length - 1; k > 0; k -= 1) {
      const open = stack[k].tag;
      if (open === tag) {
        stack.length = k;
        return;
      }
      if (structural ? SCOPE.has(open) : SPECIAL.has(open)) return;
    }
  };

  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      addText(decodeEntities(html.slice(i)));
      break;
    }
    if (lt > i) addText(decodeEntities(html.slice(i, lt)));
    i = lt;
    const next = html.charCodeAt(i + 1);

    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      const body = end === -1 ? '' : html.slice(i + 4, end);
      if (MARKERS.has(body)) {
        current().children.push({ type: 'marker', marker: body as HtmlMarker['marker'] });
      }
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (next === 33 || next === 63) {
      // <!DOCTYPE …>, <![CDATA[…]]>, <?…>: nothing a reader needs
      const end = html.indexOf('>', i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    if (next === 47) {
      const end = html.indexOf('>', i + 2);
      if (end === -1) break;
      const name = /^[A-Za-z][^\t\n\f\r />]*/.exec(html.slice(i + 2, Math.min(end, i + 66)));
      if (name) closeTag(name[0].toLowerCase());
      i = end + 1;
      continue;
    }
    if (!isLetter(next)) {
      addText('<');
      i += 1;
      continue;
    }

    const start = readStartTag(html, i);
    if (!start) {
      // A tag that never closes: the rest is text, as a browser shows it
      addText(html.slice(i));
      break;
    }
    i = start.end;
    const { tag, attrs } = start;
    closeImplied(tag);
    const element: HtmlElement = { type: 'element', tag, attrs, children: [] };
    current().children.push(element);

    if (RAW_TEXT.has(tag) || ESCAPABLE_RAW_TEXT.has(tag)) {
      const close = new RegExp(`</${tag}(?=[\\t\\n\\f\\r />])`, 'ig');
      close.lastIndex = i;
      const m = close.exec(html);
      const contentEnd = m ? m.index : n;
      const content = html.slice(i, contentEnd);
      if (content) {
        element.children.push({
          type: 'text',
          text: ESCAPABLE_RAW_TEXT.has(tag) ? decodeEntities(content) : content,
        });
      }
      const endOfTag = m ? html.indexOf('>', contentEnd) : -1;
      i = endOfTag === -1 ? n : endOfTag + 1;
      continue;
    }
    if (!VOID.has(tag) && stack.length < MAX_DEPTH) stack.push(element);
  }
  return root;
}

/** The first element with this tag inside `from`, in document order. */
export function findElement(from: HtmlElement, tag: string): HtmlElement | null {
  const todo: HtmlElement[] = [];
  const push = (el: HtmlElement) => {
    for (let k = el.children.length - 1; k >= 0; k -= 1) {
      const child = el.children[k];
      if (child.type === 'element') todo.push(child);
    }
  };
  push(from);
  while (todo.length > 0) {
    const el = todo.pop() as HtmlElement;
    if (el.tag === tag) return el;
    push(el);
  }
  return null;
}

/** Every element with this tag inside `from`, in document order. */
export function findAll(from: HtmlElement, tag: string): HtmlElement[] {
  const out: HtmlElement[] = [];
  const walk = (el: HtmlElement) => {
    for (const child of el.children) {
      if (child.type !== 'element') continue;
      if (child.tag === tag) out.push(child);
      walk(child);
    }
  };
  walk(from);
  return out;
}

/** The text an element holds, nothing left out (script and title contents too). */
export function textOf(el: HtmlElement | null): string {
  if (!el) return '';
  let out = '';
  for (const child of el.children) {
    if (child.type === 'text') out += child.text;
    else if (child.type === 'element') out += textOf(child);
  }
  return out;
}

/**
 * React's calls that put streamed content in its place: $RC and $RR (a
 * boundary, then its content: "B:0","S:0") and $RS (content, then the
 * placeholder it fills: "S:1","P:0").
 */
const REVEAL = /\$R[CRS]\(\s*"([BSP]:[0-9A-Za-z]+)"\s*,\s*"([BSP]:[0-9A-Za-z]+)"/g;

/**
 * Streamed content where the page shows it (React's Suspense): a boundary
 * that wasn't ready when the top of the page was sent is a fallback
 * (<!--$?--><template id="B:0"></template>…<!--/$-->), and its content comes
 * later, hidden, at the end of the body (<div hidden id="S:0">) with a script
 * that moves it. Scripts don't run here, so this moves it the same way.
 * Content never revealed keeps its fallback, and its hidden copy stays hidden.
 */
export function resolveStreamed(root: HtmlElement): void {
  const pairs: Array<[string, string]> = [];
  for (const script of findAll(root, 'script')) {
    const text = textOf(script);
    if (!text.includes('$R')) continue;
    for (const m of text.matchAll(REVEAL)) pairs.push([m[1], m[2]]);
  }
  if (pairs.length === 0) return;

  const byId = new Map<string, { el: HtmlElement; parent: HtmlElement }>();
  const index = (parent: HtmlElement) => {
    for (const child of parent.children) {
      if (child.type !== 'element') continue;
      const id = child.attrs.get('id');
      if (id && /^[BSP]:/.test(id) && !byId.has(id)) byId.set(id, { el: child, parent });
      index(child);
    }
  };
  index(root);

  for (const [first, second] of pairs.slice(0, 2000)) {
    const isBoundary = first.startsWith('B:');
    const segmentId = isBoundary ? second : first;
    const segment = byId.get(segmentId);
    const target = byId.get(isBoundary ? first : second);
    if (!segment || !target || segment.el === target.el) continue;
    const siblings = target.parent.children;
    const at = siblings.indexOf(target.el);
    if (at === -1) continue;
    const content = segment.el.children;
    let begin = at;
    let end = at + 1;
    if (isBoundary) {
      // The fallback runs from the <!--$?--> just before the template to its <!--/$-->
      const before = siblings[at - 1];
      if (before && before.type === 'marker' && before.marker === '$?') begin = at - 1;
      let depth = 0;
      let k = at + 1;
      for (; k < siblings.length; k += 1) {
        const node = siblings[k];
        if (node.type !== 'marker') continue;
        if (node.marker !== '/$') depth += 1;
        else if (depth === 0) break;
        else depth -= 1;
      }
      if (k < siblings.length) end = k + 1;
    }
    siblings.splice(begin, end - begin, ...content);
    // Moved, not copied: the hidden copy is left empty
    segment.el.children = [];
    byId.delete(segmentId);
    for (const child of content) {
      if (child.type !== 'element') continue;
      const id = child.attrs.get('id');
      if (id && byId.get(id)?.el === child) byId.set(id, { el: child, parent: target.parent });
    }
  }
}
