/**
 * A page as Markdown for AI agents (lib/agent/markdown-page.ts, 8 Dec 2026),
 * in the shape Cloudflare's "Markdown for Agents" gives:
 *
 *   ---                      YAML front matter: title, description, image,
 *   title: "…"               the page's address, its language, its robots
 *   agent:                   rules when it keeps search engines out, and the
 *     endpoint: "…"          agent: block that points to /.well-known/search
 *   ---
 *   # The page's heading    The page's own content (its <main>), without
 *   …                        navigation, buttons, forms, scripts or anything
 *                            hidden
 *   ```json                  Its JSON-LD, one block a line (the home page's
 *   {"@context":…}           copy has the site's own, from the head, first)
 *   ```
 *
 * Links and images are absolute. Text is escaped so it reads as the words it
 * is: a heading, list or link comes only from the page's own markup.
 */
import type { AgentInfo } from '../site';
import { escapeInline, escapeLineStarts, frontMatter, linkTarget } from '../markdown';
import { mergeRobots, type RobotsRules } from '../robots';
import {
  findAll,
  findElement,
  parseHtml,
  resolveStreamed,
  textOf,
  type HtmlElement,
  type HtmlNode,
} from './parse';

export interface PageMarkdown {
  markdown: string;
  title: string | null;
  description: string | null;
  image: string | null;
  /** The page's canonical address, else the one it was asked at */
  url: string;
  /** The canonical address the page itself names, or null when it names none */
  canonical: string | null;
  /**
   * The page's indexing rules: its robots meta tags and the X-Robots-Tag
   * values it came with (`robotsHeaders`), merged (lib/agent/robots.ts)
   */
  robots: RobotsRules;
}

export interface ConvertOptions {
  /** The address the page was asked at: links are read against it */
  url: string;
  /** The front matter's agent: block */
  agent?: AgentInfo;
  /** The X-Robots-Tag values the page's response had */
  robotsHeaders?: readonly string[];
  /**
   * The head's JSON-LD too, before the page's own (11 Dec 2026): the site's
   * Organization, WebSite and WebApplication, which every page carries in its
   * head. Only for the home page's copy, where an agent looks for who runs
   * the site; on every page they would nearly double a copy (about 1,260
   * tokens). Cloudflare's conversion keeps them everywhere.
   */
  headJsonLd?: boolean;
}

/** Meta tags that carry indexing rules: for every crawler, and for the two biggest */
const ROBOTS_META = new Set(['robots', 'googlebot', 'bingbot']);

/**
 * Every robots meta tag in the page, the body's too: where the framework puts
 * them may change (streamed metadata), and one found anywhere can only make
 * the rules stricter.
 */
function robotsMeta(root: HtmlElement): string[] {
  return findAll(root, 'meta')
    .filter((m) => ROBOTS_META.has((m.attrs.get('name') ?? '').trim().toLowerCase()))
    .map((m) => m.attrs.get('content') ?? '')
    .filter(Boolean);
}

/** Never part of the content */
const SKIP = new Set([
  'head',
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'math',
  'canvas',
  'iframe',
  'object',
  'embed',
  'video',
  'audio',
  'map',
  'button',
  'select',
  'datalist',
  'option',
  'optgroup',
  'input',
  'textarea',
  'form',
  'nav',
  'dialog',
  'meta',
  'link',
  'title',
  'base',
  'source',
  'track',
  'slot',
]);

/** Roles of page furniture, and of what isn't shown until someone opens it */
const SKIP_ROLES = new Set([
  'navigation',
  'banner',
  'contentinfo',
  'search',
  'dialog',
  'alertdialog',
  'menu',
  'menubar',
  'toolbar',
  'tablist',
  'tooltip',
]);

const BLOCK = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'body',
  'caption',
  'center',
  'dd',
  'details',
  'dir',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'html',
  'legend',
  'li',
  'main',
  'menu',
  'ol',
  'p',
  'pre',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
  '#root',
]);

const HIDDEN_STYLE =
  /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important\s*)?(?:;|$)/i;

const CONTROLS = ['input', 'select', 'textarea'];

/**
 * A button that opens part of the page (an FAQ's question above its answer,
 * aria-expanded + aria-controls): its text is a heading of what it opens,
 * which is in the page already. A menu or list's button (aria-haspopup) isn't.
 */
function isDisclosure(el: HtmlElement): boolean {
  const a = el.attrs;
  return (
    el.tag === 'button' &&
    a.has('aria-expanded') &&
    a.has('aria-controls') &&
    !a.has('aria-haspopup')
  );
}

/**
 * Whether an element (and all it holds) is left out of the content: page
 * furniture, controls and their labels (a filter's checkboxes), what isn't
 * shown, and what a component marks `data-agent-skip`.
 */
function skipped(el: HtmlElement): boolean {
  if (SKIP.has(el.tag) && !isDisclosure(el)) return true;
  const a = el.attrs;
  if (el.tag === 'label' && (a.has('for') || CONTROLS.some((tag) => findElement(el, tag)))) {
    return true;
  }
  if (a.size === 0) return false;
  if (a.has('hidden') || a.has('data-agent-skip') || a.get('aria-hidden') === 'true') return true;
  const role = a.get('role');
  if (role && SKIP_ROLES.has(role.trim().toLowerCase())) return true;
  const style = a.get('style');
  return Boolean(style && HIDDEN_STYLE.test(style));
}

/** Two pieces of a line, a space between when they'd otherwise run two words together */
function glue(a: string, b: string): string {
  return /[\p{L}\p{N})\]*_`]$/u.test(a) && /^[\p{L}\p{N}[!*_`]/u.test(b) ? `${a} ${b}` : a + b;
}

interface Ctx {
  base: URL;
  /** Inside a link: links inside it are plain text, images are dropped */
  inLink: boolean;
  /** One line only: breaks are spaces (headings, table cells, terms) */
  flat: boolean;
  strong: boolean;
  em: boolean;
}

/** An element is laid out as blocks: a block tag, or one holding a block (a link round a card). */
function makeHasBlock() {
  const memo = new WeakMap<HtmlElement, boolean>();
  const hasBlock = (el: HtmlElement): boolean => {
    const known = memo.get(el);
    if (known !== undefined) return known;
    let found = false;
    for (const child of el.children) {
      if (child.type !== 'element' || skipped(child)) continue;
      if (BLOCK.has(child.tag) || hasBlock(child)) {
        found = true;
        break;
      }
    }
    memo.set(el, found);
    return found;
  };
  return hasBlock;
}

const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/** A link's absolute address, or null for one an agent can't follow (scripts, this page's own anchors). */
function hrefOf(raw: string | undefined, base: URL): string | null {
  const href = raw?.trim();
  if (!href || href.startsWith('#')) return null;
  try {
    const url = new URL(href, base);
    return SAFE_PROTOCOLS.has(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

/** An image's address: the original behind Next's image optimiser, never data: or blob: */
function imageOf(el: HtmlElement, base: URL): string | null {
  const src = el.attrs.get('src') || el.attrs.get('srcset')?.split(',')[0]?.trim().split(/\s+/)[0];
  const url = hrefOf(src, base);
  if (!url || !/^https?:/.test(url)) return null;
  try {
    const parsed = new URL(url);
    if (parsed.pathname === '/_next/image') {
      const original = parsed.searchParams.get('url');
      const resolved = original ? hrefOf(original, parsed) : null;
      return resolved && /^https?:/.test(resolved) ? resolved : null;
    }
  } catch {
    return null;
  }
  return url;
}

/** Inline code: as many backticks round it as it needs */
function codeSpan(text: string): string {
  const code = text.replace(/[\t\n\f\r ]+/g, ' ');
  if (!code.trim()) return '';
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = code.startsWith('`') || code.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${code}${pad}${fence}`;
}

/** `**x**` round a text, its spaces kept outside */
function wrap(inner: string, mark: string): string {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  if (!m || !m[2]) return inner;
  return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
}

/** Text as it reads: runs of white space one space, a no-break space a space */
function plain(text: string): string {
  return text.replace(/[\t\n\f\r \xa0]+/g, ' ');
}

/** The text of an element as it would be written in code (a <pre>) */
function rawText(node: HtmlNode): string {
  if (node.type === 'text') return node.text;
  if (node.type !== 'element' || skipped(node)) return '';
  if (node.tag === 'br') return '\n';
  return node.children.map(rawText).join('');
}

function createConverter(base: URL) {
  const hasBlock = makeHasBlock();
  const isBlockish = (el: HtmlElement) => BLOCK.has(el.tag) || isDisclosure(el) || hasBlock(el);

  /**
   * A line's pieces. Elements with nothing at all between them are laid out
   * apart by the page's styles (chips, tags, a card's facts): three or more
   * are written "a · b · c", and two get a space if they'd run together.
   */
  const inline = (nodes: HtmlNode[], ctx: Ctx): string => {
    let out = '';
    let side: string[] = [];
    const flushSide = () => {
      if (side.length === 0) return;
      if (side.length >= 3 && !ctx.flat) {
        const lead = /^\s*/.exec(side[0])?.[0] ?? '';
        const trail = /\s*$/.exec(side[side.length - 1])?.[0] ?? '';
        out += `${lead}${side.map((s) => s.trim()).join(' · ')}${trail}`;
      } else {
        out += side.slice(1).reduce((joined, piece) => glue(joined, piece), side[0]);
      }
      side = [];
    };
    for (const node of nodes) {
      if (node.type === 'marker') continue;
      if (node.type === 'element') {
        if (skipped(node)) continue;
        const piece = inlineNode(node, ctx);
        if (piece.trim()) side.push(piece);
        continue;
      }
      flushSide();
      out += inlineNode(node, ctx);
    }
    flushSide();
    return out;
  };

  function inlineNode(node: HtmlNode, ctx: Ctx): string {
    if (node.type === 'text') return escapeInline(plain(node.text));
    if (node.type !== 'element' || skipped(node)) return '';
    const el = node;
    switch (el.tag) {
      case 'br':
        return ctx.flat ? ' ' : '\\\n';
      case 'wbr':
        return '';
      case 'img': {
        if (ctx.inLink) return '';
        const alt = plain(el.attrs.get('alt') ?? '').trim();
        const src = imageOf(el, base);
        const tiny = ['width', 'height'].some((k) => {
          const v = Number(el.attrs.get(k));
          return Number.isFinite(v) && v > 0 && v <= 2;
        });
        if (!alt || !src || tiny) return '';
        return `![${escapeInline(alt)}](${linkTarget(src)})`;
      }
      case 'a': {
        const href = ctx.inLink ? null : hrefOf(el.attrs.get('href'), base);
        const text = inline(el.children, { ...ctx, inLink: true }).trim();
        if (!href) return inline(el.children, ctx);
        if (!text) {
          const label = plain(
            el.attrs.get('aria-label') ||
              findAll(el, 'img')
                .map((img) => img.attrs.get('alt') ?? '')
                .find(Boolean) ||
              '',
          ).trim();
          return label ? `[${escapeInline(label)}](${linkTarget(href)})` : '';
        }
        return `[${text}](${linkTarget(href)})`;
      }
      case 'strong':
      case 'b':
        return ctx.strong
          ? inline(el.children, ctx)
          : wrap(inline(el.children, { ...ctx, strong: true }), '**');
      case 'em':
      case 'i':
      case 'cite':
      case 'dfn':
        return ctx.em
          ? inline(el.children, ctx)
          : wrap(inline(el.children, { ...ctx, em: true }), '*');
      case 'del':
      case 's':
      case 'strike':
        return wrap(inline(el.children, ctx), '~~');
      case 'code':
      case 'kbd':
      case 'samp':
      case 'tt':
        return codeSpan(el.children.map(rawText).join(''));
      case 'q':
        return `"${inline(el.children, ctx)}"`;
      default:
        // An inline element, or a block one met inside a line (a heading's <div>)
        return BLOCK.has(el.tag) ? ` ${inline(el.children, ctx)} ` : inline(el.children, ctx);
    }
  }

  /** One line of inline content: a heading's, a cell's, a term's */
  const line = (el: HtmlElement, ctx: Ctx): string =>
    inline(el.children, { ...ctx, flat: true })
      .replace(/\s+/g, ' ')
      .trim();

  /** Inline content as a paragraph: tidy spaces, lines that can't start a block by accident */
  function paragraph(text: string): string {
    const tidy = text
      .replace(/[ ]{2,}/g, ' ')
      .replace(/ *\\\n */g, '\\\n')
      .replace(/^(?:\\\n)+|(?:\\\n)+$/g, '')
      .trim();
    return tidy ? escapeLineStarts(tidy) : '';
  }

  function blocks(el: HtmlElement, ctx: Ctx): string[] {
    const out: string[] = [];
    let run: HtmlNode[] = [];
    const flush = () => {
      if (run.length === 0) return;
      const text = paragraph(inline(run, ctx));
      if (text) out.push(text);
      run = [];
    };
    for (const child of el.children) {
      if (child.type === 'marker') continue;
      if (child.type === 'text') {
        run.push(child);
        continue;
      }
      if (skipped(child)) continue;
      if (isBlockish(child)) {
        flush();
        out.push(...block(child, ctx));
      } else {
        run.push(child);
      }
    }
    flush();
    return out;
  }

  function block(el: HtmlElement, ctx: Ctx): string[] {
    switch (el.tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6': {
        const text = line(el, ctx);
        return text ? [`${'#'.repeat(Number(el.tag[1]))} ${text}`] : [];
      }
      case 'hr':
        return ['---'];
      case 'pre':
        return pre(el);
      case 'blockquote': {
        const inner = blocks(el, ctx).join('\n\n');
        return inner
          ? [
              inner
                .split('\n')
                .map((l) => (l ? `> ${l}` : '>'))
                .join('\n'),
            ]
          : [];
      }
      case 'ul':
      case 'ol':
      case 'menu':
        return list(el, ctx);
      case 'dl':
        return definitions(el, ctx);
      case 'table':
        return table(el, ctx);
      case 'details': {
        const summary = el.children.find(
          (c): c is HtmlElement => c.type === 'element' && c.tag === 'summary',
        );
        const rest: HtmlElement = { ...el, children: el.children.filter((c) => c !== summary) };
        const title = summary ? line(summary, ctx) : '';
        return [...(title ? [`**${title}**`] : []), ...blocks(rest, ctx)];
      }
      case 'summary': {
        const text = line(el, ctx);
        return text ? [`**${text}**`] : [];
      }
      case 'a':
        return linkedBlocks(el, ctx);
      case 'button': {
        // A disclosure's button (skipped() lets no other through): a bold line
        const parts = blocks(el, ctx)
          .map((p) =>
            p
              .replace(/^#{1,6} /, '')
              .replace(/\\?\n/g, ' ')
              .trim(),
          )
          .filter(Boolean);
        return parts.length > 0 ? [wrap(parts.join(' · '), '**')] : [];
      }
      default:
        return blocks(el, ctx);
    }
  }

  /** A link round blocks (a card): the first block becomes the link */
  function linkedBlocks(el: HtmlElement, ctx: Ctx): string[] {
    const href = ctx.inLink ? null : hrefOf(el.attrs.get('href'), base);
    const inner = blocks(el, { ...ctx, inLink: true });
    if (!href || inner.length === 0) return inner;
    const target = linkTarget(href);
    const [first, ...rest] = inner;
    const heading = /^(#{1,6}) (.+)$/.exec(first);
    if (heading && !first.includes('\n'))
      return [`${heading[1]} [${heading[2]}](${target})`, ...rest];
    if (!first.includes('\n') && !/^(?:[-*+] |\d+[.)] |> |```|\||\*\*.*\*\*$)/.test(first)) {
      return [`[${first}](${target})`, ...rest];
    }
    const label = plain(el.attrs.get('aria-label') ?? '').trim();
    return [...inner, `[${label ? escapeInline(label) : 'Open'}](${target})`];
  }

  function pre(el: HtmlElement): string[] {
    const code = el.children.find(
      (c): c is HtmlElement => c.type === 'element' && c.tag === 'code',
    );
    const text = rawText(el).replace(/^\n/, '').replace(/\s+$/, '');
    if (!text.trim()) return [];
    const classes = `${el.attrs.get('class') ?? ''} ${code?.attrs.get('class') ?? ''}`;
    const language = /(?:^|\s)(?:language|lang)-([\w+#.-]{1,30})/.exec(classes)?.[1] ?? '';
    const longest = Math.max(0, ...(text.match(/`{3,}/g) ?? []).map((run) => run.length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return [`${fence}${language}\n${text}\n${fence}`];
  }

  function list(el: HtmlElement, ctx: Ctx): string[] {
    const ordered = el.tag === 'ol';
    const start = Number.parseInt(el.attrs.get('start') ?? '1', 10);
    let number = Number.isFinite(start) && start >= 0 && start < 1e9 ? start : 1;
    const items: string[] = [];
    let loose = false;
    for (const child of el.children) {
      if (child.type !== 'element' || skipped(child)) continue;
      const parts = child.tag === 'li' ? blocks(child, ctx) : block(child, ctx);
      if (parts.length === 0) continue;
      if (parts.length > 1) loose = true;
      const marker = ordered ? `${number}.` : '-';
      number += 1;
      const indent = ' '.repeat(marker.length + 1);
      const [firstLine, ...more] = parts.join('\n\n').split('\n');
      items.push(
        [`${marker} ${firstLine}`, ...more.map((l) => (l ? `${indent}${l}` : ''))].join('\n'),
      );
    }
    return items.length > 0 ? [items.join(loose ? '\n\n' : '\n')] : [];
  }

  function definitions(el: HtmlElement, ctx: Ctx): string[] {
    const out: string[] = [];
    let term: string | null = null;
    const flushTerm = () => {
      if (term) out.push(`**${term}**`);
      term = null;
    };
    const visit = (parent: HtmlElement) => {
      for (const child of parent.children) {
        if (child.type !== 'element' || skipped(child)) continue;
        if (child.tag === 'dt') {
          flushTerm();
          term = line(child, ctx).replace(/\s*:$/, '') || null;
        } else if (child.tag === 'dd') {
          const parts = blocks(child, ctx);
          if (term && parts.length === 1 && !parts[0].includes('\n')) {
            out.push(`**${term}:** ${parts[0]}`);
            term = null;
          } else {
            flushTerm();
            out.push(...parts);
          }
        } else if (child.tag === 'div') {
          visit(child);
        } else {
          flushTerm();
          out.push(...block(child, ctx));
        }
      }
    };
    visit(el);
    flushTerm();
    return out;
  }

  function table(el: HtmlElement, ctx: Ctx): string[] {
    const rows: HtmlElement[] = [];
    let caption = '';
    let nested = false;
    const collect = (parent: HtmlElement) => {
      for (const child of parent.children) {
        if (child.type !== 'element' || skipped(child)) continue;
        if (child.tag === 'tr') rows.push(child);
        else if (child.tag === 'caption') caption = line(child, ctx);
        else if (child.tag === 'thead' || child.tag === 'tbody' || child.tag === 'tfoot')
          collect(child);
      }
    };
    collect(el);
    const cells = rows.map((tr) =>
      tr.children.filter(
        (c): c is HtmlElement =>
          c.type === 'element' && (c.tag === 'td' || c.tag === 'th') && !skipped(c),
      ),
    );
    for (const row of cells) for (const cell of row) if (findElement(cell, 'table')) nested = true;
    const width = Math.max(0, ...cells.map((row) => row.length));
    if (nested || width === 0 || rows.length === 0) return blocks(el, ctx);
    const head = caption ? [caption] : [];
    if (width === 1 || rows.length === 1) {
      // Not really a table: its cells, one a line
      return [...head, ...cells.flat().flatMap((cell) => blocks(cell, ctx))];
    }
    // escapeInline has escaped any "|" a cell's text holds
    const text = (cell: HtmlElement | undefined) => (cell ? line(cell, ctx) || ' ' : ' ');
    const row = (r: HtmlElement[]) =>
      `| ${Array.from({ length: width }, (_v, k) => text(r[k])).join(' | ')} |`;
    const lines = [row(cells[0]), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`];
    for (const r of cells.slice(1)) lines.push(row(r));
    return [...head, lines.join('\n')];
  }

  return { blocks };
}

/** What the page's head says about it */
function headFacts(head: HtmlElement | null, root: HtmlElement) {
  const from = head ?? root;
  const meta = new Map<string, string>();
  for (const m of findAll(from, 'meta')) {
    const key = (m.attrs.get('name') ?? m.attrs.get('property') ?? '').trim().toLowerCase();
    const content = m.attrs.get('content')?.trim();
    if (key && content && !meta.has(key)) meta.set(key, content);
  }
  const canonical = findAll(from, 'link').find((l) =>
    (l.attrs.get('rel') ?? '').toLowerCase().split(/\s+/).includes('canonical'),
  );
  const title = plain(textOf(findElement(from, 'title'))).trim();
  return {
    title: title || meta.get('title') || meta.get('og:title') || null,
    description: meta.get('description') || meta.get('og:description') || null,
    image: meta.get('og:image') || meta.get('twitter:image') || null,
    canonical: canonical?.attrs.get('href') ?? null,
  };
}

/** JSON-LD under an element, each one compact on its own line; what doesn't parse is left out */
function jsonLd(within: HtmlElement): string[] {
  const out: string[] = [];
  for (const script of findAll(within, 'script')) {
    if ((script.attrs.get('type') ?? '').trim().toLowerCase() !== 'application/ld+json') continue;
    try {
      out.push(JSON.stringify(JSON.parse(textOf(script))));
    } catch {
      // Not JSON: nothing an agent could read either
    }
  }
  return out;
}

const absolute = (raw: string | null, base: URL): string | null => {
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
};

/** A page's HTML as Markdown with front matter. */
export function htmlToMarkdown(html: string, opts: ConvertOptions): PageMarkdown {
  const base = new URL(opts.url);
  const root = parseHtml(html);
  resolveStreamed(root);
  const htmlEl = findElement(root, 'html');
  const head = findElement(root, 'head');
  const body = findElement(root, 'body') ?? root;
  const facts = headFacts(head, root);
  const canonical = absolute(facts.canonical, base);
  const url = canonical ?? base.toString();
  const image = absolute(facts.image, base);
  const robots = mergeRobots([...(opts.robotsHeaders ?? []), ...robotsMeta(root)]);
  const content = findElement(body, 'main') ?? body;

  const ctx: Ctx = { base, inLink: false, flat: false, strong: false, em: false };
  const text = createConverter(base)
    .blocks(content, ctx)
    .filter(Boolean)
    .join('\n\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // The page's own JSON-LD; the home page's copy has the head's (the site's) first.
  // Each block once: a body without its own <body> element is the whole document.
  const ld = [
    ...new Set([
      ...(opts.headJsonLd && head && head !== body ? jsonLd(head) : []),
      ...jsonLd(body),
    ]),
  ];
  const longestRun = Math.max(0, ...ld.flatMap((l) => (l.match(/`+/g) ?? []).map((r) => r.length)));
  const ldFence = '`'.repeat(Math.max(3, longestRun + 1));
  const matter = frontMatter({
    title: facts.title,
    description: facts.description,
    image,
    url,
    language: htmlEl?.attrs.get('lang') || null,
    // Said in the copy itself only when the page keeps search engines out (or
    // from its links), so a copy saved without its headers still says so
    robots: robots.noindex || robots.nofollow ? robots.header : null,
    ...(opts.agent ? { agent: { ...opts.agent } } : {}),
  });
  const parts = [
    matter.trimEnd(),
    text,
    ld.length > 0 ? `${ldFence}json\n${ld.join('\n')}\n${ldFence}` : '',
  ].filter(Boolean);
  return {
    markdown: `${parts.join('\n\n')}\n`,
    title: facts.title,
    description: facts.description,
    image,
    url,
    canonical,
    robots,
  };
}
