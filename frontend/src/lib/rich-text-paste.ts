/**
 * What a paste brings into the rich text editor (ui/RichTextEditor)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The editor keeps whatever its extensions recognise in pasted HTML, which
 * let through what nobody meant to bring (18 Nov 2026):
 *  - colours: the colour button's extension also kept every pasted colour.
 *    Google Docs stamps black on all text, websites grey, and a site in dark
 *    mode white: invisible on our white job page. Pasted text takes the
 *    page's own colour now; the toolbar still colours text. A highlight from
 *    another page (a search term) goes too.
 *  - Word's lists: Word writes a bullet or a number as text before each
 *    paragraph, so they arrived as "·      Item" lines. They become real
 *    lists, nested as Word nested them.
 *  - headings a page doesn't keep: pages keep levels 2–4 (backend
 *    utils/rich-text turns h1 into h2, and h5–h6 into plain text), so on a
 *    page field a pasted h1 becomes h2 and h5–h6 become h4.
 *  - a list pasted as plain text (WhatsApp, Notepad, an email): runs of lines
 *    that start with "•", "-" or "1." become a list. In a community post,
 *    WhatsApp's own formatting does too (`chatTextHtml`, 30 Nov 2026).
 * A copy from the editor itself (ProseMirror marks it data-pm-slice) is the
 * author's own formatting, and stays as it is.
 */

type Parse = (html: string) => Document;
const parseHtml: Parse = (html) => new DOMParser().parseFromString(html, 'text/html');

export interface PasteOptions {
  /** A page field: headings to the levels a page keeps (2–4). Emails keep every level. */
  pageHeadings: boolean;
  /** A community post: headings to the levels under its own (3–4) */
  postHeadings?: boolean;
}

/** Word's list paragraph: its list and its level ("mso-list:l0 level2 lfo1") */
const WORD_LIST = /mso-list:\s*(l\d+)\s+level(\d+)/i;
/** The span holding Word's bullet or number */
const WORD_MARKER = /mso-list:\s*ignore/i;
/** A numbered marker: "1.", "2)", "(3)", "a.", "iv." */
const ORDERED_MARKER = /^\(?(\d{1,3}|[a-z]|[ivxlc]{1,6})[.)]$/i;
/** A bullet or number written into the text itself, when Word left no marker span */
const TEXT_MARKER = /^[\s ]*([·•o§▪\-–*]|\(?\d{1,3}[.)])[\s ]+/;

function unwrap(el: Element): void {
  el.replaceWith(...Array.from(el.childNodes));
}

function rename(doc: Document, el: Element, tag: string): void {
  const next = doc.createElement(tag);
  for (const attr of Array.from(el.attributes)) next.setAttribute(attr.name, attr.value);
  while (el.firstChild) next.appendChild(el.firstChild);
  el.replaceWith(next);
}

function firstText(node: Node): Text | null {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      if ((child as Text).data.trim()) return child as Text;
      continue;
    }
    const found = firstText(child);
    if (found) return found;
  }
  return null;
}

/** Takes Word's bullet or number out of a list paragraph; returns it. */
function takeWordMarker(p: Element): string {
  const spans = Array.from(p.querySelectorAll('span')).filter((s) =>
    WORD_MARKER.test(s.getAttribute('style') ?? ''),
  );
  if (spans.length > 0) {
    const marker = (spans[0].textContent ?? '').replace(/ /g, ' ').trim();
    for (const span of spans) span.remove();
    return marker;
  }
  const text = firstText(p);
  const found = text ? TEXT_MARKER.exec(text.data) : null;
  if (!text || !found) return '';
  text.data = text.data.slice(found[0].length);
  return found[1];
}

/** The next element after `el`, unless text with content comes between them. */
function nextElement(el: Element): Element | null {
  let node = el.nextSibling;
  while (node && node.nodeType !== 1) {
    if (node.nodeType === 3 && (node as Text).data.trim()) return null;
    node = node.nextSibling;
  }
  return node as Element | null;
}

/** One run of Word list paragraphs, as lists nested by their level. */
function buildWordList(doc: Document, run: Element[]): void {
  const stack: Array<{ level: number; list: Element }> = [];
  for (const p of run) {
    const level = Number(WORD_LIST.exec(p.getAttribute('style') ?? '')?.[2] ?? 1);
    const ordered = ORDERED_MARKER.test(takeWordMarker(p));
    while (stack.length > 0 && stack[stack.length - 1].level > level) stack.pop();
    let top = stack[stack.length - 1];
    if (!top || top.level < level) {
      const list = doc.createElement(ordered ? 'ol' : 'ul');
      if (top) (top.list.lastElementChild ?? top.list).appendChild(list);
      else p.before(list);
      top = { level, list };
      stack.push(top);
    }
    const item = doc.createElement('li');
    while (p.firstChild) item.appendChild(p.firstChild);
    top.list.appendChild(item);
    p.remove();
  }
}

/** Word's list paragraphs (consecutive ones form one list) as real lists. */
function wordListsToLists(doc: Document): void {
  const paragraphs = Array.from(doc.body.querySelectorAll('p')).filter((p) =>
    WORD_LIST.test(p.getAttribute('style') ?? ''),
  );
  let run: Element[] = [];
  for (const p of paragraphs) {
    const last = run[run.length - 1];
    if (last && nextElement(last) !== p) {
      buildWordList(doc, run);
      run = [];
    }
    run.push(p);
  }
  if (run.length > 0) buildWordList(doc, run);
}

/** Pasted HTML with only what the author meant to bring (see the top of this file). */
export function cleanPastedHtml(
  html: string,
  opts: PasteOptions,
  parse: Parse = parseHtml,
): string {
  if (/data-pm-slice/.test(html)) return html;
  if (parse === parseHtml && typeof DOMParser === 'undefined') return html;
  const doc = parse(html);
  // Before the styles below are touched: Word's lists live in them
  wordListsToLists(doc);
  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    if (!el.isConnected) continue;
    const tag = el.tagName;
    if (tag === 'MARK') {
      unwrap(el);
      continue;
    }
    // (A parsed document has no window, so no instanceof HTMLElement here.)
    const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined;
    if (style && el.hasAttribute('style')) {
      style.removeProperty('color');
      style.removeProperty('background-color');
      style.removeProperty('background');
      if (!el.getAttribute('style')?.trim()) el.removeAttribute('style');
    }
    if (opts.pageHeadings) {
      if (tag === 'H1') rename(doc, el, 'h2');
      else if (tag === 'H5' || tag === 'H6') rename(doc, el, 'h4');
    } else if (opts.postHeadings) {
      if (tag === 'H1' || tag === 'H2') rename(doc, el, 'h3');
      else if (tag === 'H5' || tag === 'H6') rename(doc, el, 'h4');
    }
  }
  return doc.body.innerHTML;
}

/** Stored or loaded HTML with headings at the levels a page keeps (2–4). */
export function normalisePageHeadings(html: string): string {
  return html.replace(/<(\/?)h1(?=[\s>])/gi, '<$1h2').replace(/<(\/?)h[56](?=[\s>])/gi, '<$1h4');
}

const BULLET_LINE = /^\s*[•·▪●◦‣\-–*]\s+(.+)$/;
const NUMBER_LINE = /^\s*\d{1,3}[.)]\s+(.+)$/;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Plain text as HTML with its lists made lists: a run of two or more lines
 * starting "•", "-" or "1." becomes one; every other line is a paragraph, as
 * the editor makes them. Null when the text holds no such run, so the editor
 * pastes it its usual way.
 */
export function plainTextListsHtml(text: string): string | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const parts: string[] = [];
  let found = false;
  let i = 0;
  while (i < lines.length) {
    const pattern = BULLET_LINE.test(lines[i])
      ? BULLET_LINE
      : NUMBER_LINE.test(lines[i])
        ? NUMBER_LINE
        : null;
    if (!pattern) {
      if (lines[i].trim()) parts.push(`<p>${escapeHtml(lines[i].trim())}</p>`);
      i++;
      continue;
    }
    const items: string[] = [];
    const start = i;
    while (i < lines.length && pattern.test(lines[i])) {
      items.push(pattern.exec(lines[i])![1].trim());
      i++;
    }
    if (items.length < 2) {
      // One line alone is a sentence that happens to start so
      parts.push(`<p>${escapeHtml(lines[start].trim())}</p>`);
      continue;
    }
    found = true;
    const tag = pattern === BULLET_LINE ? 'ul' : 'ol';
    parts.push(`<${tag}>${items.map((t) => `<li><p>${escapeHtml(t)}</p></li>`).join('')}</${tag}>`);
  }
  return found ? parts.join('') : null;
}

// ── WhatsApp's formatting (community posts) ───────────────────────────

/** Marks in these are part of them: web addresses, emails (within their limits) and hashtags */
const WHOLE =
  /(?:https?:\/\/|www\.)[^\s*~`]+|[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})+|#[\p{L}\p{M}\p{N}_]+/gu;
const WORD = /[\p{L}\p{M}\p{N}]/u;
const CHAT_MARKS: Record<string, string> = { '*': 'strong', _: 'em', '~': 's', '`': 'code' };

/**
 * One line of a WhatsApp message as HTML. As in WhatsApp, a mark counts
 * only around words: "2 * 3 * 4" and "a_b_c" stay as they are.
 */
function chatLineHtml(line: string): string {
  const whole = [...line.matchAll(WHOLE)].map((m) => [m.index, m.index + m[0].length]);
  const inWhole = (i: number) => whole.some(([from, to]) => i >= from && i < to);
  const wordAt = (i: number) => i >= 0 && i < line.length && WORD.test(line[i]);
  const spaceAt = (i: number) => i < 0 || i >= line.length || /\s/.test(line[i]);
  let html = '';
  let from = 0;
  for (let i = 0; i < line.length; i++) {
    // WhatsApp's ```code``` is the same as `code`
    const mark = line.startsWith('```', i) ? '```' : line[i];
    const tag = CHAT_MARKS[mark[0]];
    if (!tag || inWhole(i) || wordAt(i - 1) || spaceAt(i + mark.length)) continue;
    let end = line.indexOf(mark, i + mark.length + 1);
    while (end !== -1 && (inWhole(end) || spaceAt(end - 1) || wordAt(end + mark.length))) {
      end = line.indexOf(mark, end + 1);
    }
    if (end === -1) continue;
    const inner = line.slice(i + mark.length, end);
    html += escapeHtml(line.slice(from, i));
    html += `<${tag}>${tag === 'code' ? escapeHtml(inner) : chatLineHtml(inner)}</${tag}>`;
    from = end + mark.length;
    i = from - 1;
  }
  return html + escapeHtml(line.slice(from));
}

const QUOTE_LINE = /^\s*>\s?(.+)$/;

/**
 * A message copied from WhatsApp (or any plain text) as HTML for a post: its
 * *bold*, _italic_, ~strikethrough~ and `code` as formatting, its lists and
 * quotes as theirs, and its lines kept together as they were. Null when
 * it's one plain line, which the editor pastes its usual way.
 */
export function chatTextHtml(text: string): string | null {
  const lines = text.replace(/\r\n?/g, '\n').trim().split('\n');
  if (lines.length === 1 && chatLineHtml(lines[0]) === escapeHtml(lines[0])) {
    if (!QUOTE_LINE.test(lines[0])) return null;
  }
  const parts: string[] = [];
  let paragraph: string[] = [];
  const close = () => {
    if (paragraph.length > 0) parts.push(`<p>${paragraph.join('<br>')}</p>`);
    paragraph = [];
  };
  /** The lines from here that all match, as what's in them */
  const run = (from: number, pattern: RegExp): string[] => {
    const items: string[] = [];
    for (let i = from; i < lines.length; i++) {
      const found = pattern.exec(lines[i]);
      if (!found) break;
      items.push(chatLineHtml(found[1].trim()));
    }
    return items;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      close();
      continue;
    }
    const quoted = run(i, QUOTE_LINE);
    if (quoted.length > 0) {
      close();
      parts.push(`<blockquote><p>${quoted.join('<br>')}</p></blockquote>`);
      i += quoted.length - 1;
      continue;
    }
    const bullets = run(i, BULLET_LINE);
    const numbers = run(i, NUMBER_LINE);
    const items = bullets.length > 1 ? bullets : numbers;
    if (items.length > 1) {
      close();
      const tag = items === bullets ? 'ul' : 'ol';
      parts.push(`<${tag}>${items.map((t) => `<li><p>${t}</p></li>`).join('')}</${tag}>`);
      i += items.length - 1;
      continue;
    }
    paragraph.push(chatLineHtml(line));
  }
  close();
  return parts.length > 0 ? parts.join('') : null;
}
