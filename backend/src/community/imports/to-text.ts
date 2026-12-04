import { FIELDS, labelKey } from '../message-labels';
import type { TextData } from './sources';

/**
 * Word documents, web pages and Markdown as the kind of text people send on
 * WhatsApp (PLAN.md 6.7): *bold*, _italic_, "• " points and "Label: value"
 * lines. Smart fill and the posts' formatting both read that.
 *
 * It's only ever text: nothing here is stored or shown as a web page.
 */

/** Text being written, a line at a time, with the lines that are headings */
class Lines {
  private lines: string[] = [];
  private marks: Array<{ line: number; level: number }> = [];
  private now = '';

  add(text: string): void {
    this.now += text;
  }

  /** End the line, if there's anything on it. */
  end(level?: number): void {
    const line = this.now.replace(/[^\S\n]+/g, ' ').trim();
    this.now = '';
    if (!line) return;
    if (level) this.marks.push({ line: this.lines.length, level });
    this.lines.push(line);
  }

  /** An empty line between two parts, never two. */
  gap(): void {
    this.end();
    if (this.lines.length > 0 && this.lines.at(-1) !== '') this.lines.push('');
  }

  raw(line: string): void {
    this.end();
    this.lines.push(line);
  }

  /** The headings of the highest level there are at least two of are where posts are likely to start */
  finish(): TextData {
    this.end();
    while (this.lines.at(-1) === '') this.lines.pop();
    const levels = [...new Set(this.marks.map((m) => m.level))].sort();
    const level = levels.find((l) => this.marks.filter((m) => m.level === l).length > 1);
    return {
      text: this.lines.join('\n'),
      headings: this.marks.filter((m) => m.level === level).map((m) => m.line),
    };
  }
}

// ── Tables in a document ──────────────────────────────────────────────

const isLabel = (text: string): boolean => FIELDS.has(labelKey(text));

/**
 * A table as lines smart fill can read. With headings along the top, each
 * row becomes a group of "Heading: value" lines. With labels down the side,
 * each row is one such line.
 */
function tableLines(out: Lines, rows: string[][], headed: boolean): void {
  const full = rows
    .map((cells) => cells.map((c) => c.replace(/\s+/g, ' ').trim()))
    .filter((cells) => cells.some(Boolean));
  if (full.length === 0) return;
  out.gap();
  const [first, ...rest] = full;
  const names = first.filter(Boolean);
  const labels = names.filter(isLabel).length;
  const pairs = full.every((cells) => cells.length === 2);
  const side = full.filter((cells) => isLabel(cells[0])).length;
  const alongTop =
    rest.length > 0 &&
    names.length > 1 &&
    (headed || labels === names.length || (!pairs && labels >= names.length / 2));
  if (alongTop) {
    rest.forEach((cells, i) => {
      if (i > 0) out.gap();
      cells.forEach((value, n) => {
        if (value) out.raw(first[n] ? `${first[n]}: ${value}` : value);
      });
    });
  } else if (pairs && side >= Math.max(2, full.length / 2)) {
    full.forEach(([label, value]) => out.raw(value ? `${label}: ${value}` : label));
  } else {
    full.forEach((cells) => out.raw(cells.filter(Boolean).join(' | ')));
  }
  out.gap();
}

// ── Web pages, and Word documents read as them ────────────────────────

const SKIPPED = new Set(
  'head script style noscript template svg math iframe object embed canvas audio video button input select textarea nav'.split(
    ' '
  )
);
const PARTS = new Set(
  'p div section article header footer main aside ul ol dl blockquote pre figure form address'.split(
    ' '
  )
);
const MARKS: Record<string, string> = {
  strong: '*',
  b: '*',
  em: '_',
  i: '_',
  s: '~',
  del: '~',
  strike: '~',
};

/** Only what's read here of cheerio's nodes */
interface Node {
  type: string;
  name?: string;
  data?: string;
  attribs?: Record<string, string>;
  children?: Node[];
}

const textIn = (node: Node): string =>
  node.type === 'text'
    ? (node.data ?? '')
    : SKIPPED.has(node.name ?? '')
      ? ''
      : (node.children ?? []).map(textIn).join(node.name === 'td' || node.name === 'th' ? ' ' : '');

function rowsIn(table: Node): { rows: string[][]; headed: boolean } {
  const rows: string[][] = [];
  let headed = false;
  const visit = (node: Node) => {
    for (const child of node.children ?? []) {
      if (child.name === 'tr') {
        const cells = (child.children ?? []).filter((c) => c.name === 'td' || c.name === 'th');
        if (rows.length === 0 && cells.length > 0) headed = cells.every((c) => c.name === 'th');
        rows.push(cells.map(textIn));
      } else if (child.name !== 'table') visit(child);
    }
  };
  visit(table);
  return { rows, headed };
}

/** A web page's text. It only goes so deep into a page, since some nest without end. */
export async function htmlText(html: string): Promise<TextData> {
  const { load } = await import('cheerio');
  const $ = load(html);
  const out = new Lines();

  const inline = (node: Node, depth: number): string => {
    if (depth > 200) return '';
    if (node.type === 'text') return (node.data ?? '').replace(/\s+/g, ' ');
    const name = node.name ?? '';
    if (SKIPPED.has(name)) return '';
    if (name === 'br') return '\n';
    const inner = (node.children ?? []).map((c) => inline(c, depth + 1)).join('');
    const mark = MARKS[name];
    const words = inner.trim();
    if (mark && words && !words.includes('\n') && !words.includes(mark)) {
      return inner.replace(words, () => `${mark}${words}${mark}`);
    }
    if (name === 'a' && words) {
      // Where a link goes isn't in its words: "Click here"
      const to = (node.attribs?.href ?? '').replace(/^(?:mailto|tel):/i, '').trim();
      const useful = /^(?:https?:\/\/\S+|[^\s@]+@[^\s@]+|\+?[\d\s()-]{8,})$/i.test(to);
      const bare = (s: string) => s.replace(/^https?:\/\/(?:www\.)?|[\s/()-]+/gi, '').toLowerCase();
      if (useful && !bare(words).includes(bare(to))) return `${inner} ${to}`;
    }
    return inner;
  };
  const write = (text: string) => {
    text.split('\n').forEach((line, i) => {
      if (i > 0) out.end();
      out.add(line);
    });
  };

  /** `list` is for a list's own points, and `point` for what's inside one */
  const visit = (
    node: Node,
    depth: number,
    { list, point = false }: { list?: { number: number | null }; point?: boolean } = {}
  ) => {
    if (depth > 200) return;
    const name = node.name ?? '';
    const children = node.children ?? [];
    if (SKIPPED.has(name)) return;
    const heading = /^h([1-6])$/.exec(name);
    if (heading) {
      out.gap();
      out.add(
        children
          .map((c) => inline(c, depth + 1))
          .join('')
          .replace(/\s+/g, ' ')
      );
      out.end(Number(heading[1]));
    } else if (name === 'table') {
      const { rows, headed } = rowsIn(node);
      tableLines(out, rows, headed);
    } else if (name === 'hr') {
      out.gap();
      out.raw('---');
    } else if (name === 'li') {
      out.end();
      out.add(list?.number ? `${list.number}. ` : '• ');
      if (list?.number) list.number += 1;
      children.forEach((c) => visit(c, depth + 1, { point: true }));
      out.end();
    } else if (name === 'ul' || name === 'ol') {
      out.end();
      const counted = { list: { number: name === 'ol' ? 1 : null } };
      children.forEach((c) => visit(c, depth + 1, counted));
      out.end();
    } else if (name === 'pre') {
      out.gap();
      textIn(node)
        .split('\n')
        .forEach((line) => {
          out.add(line);
          out.end();
        });
      out.gap();
    } else if (PARTS.has(name)) {
      // A paragraph inside a point starts on the point's own line
      const apart = name === 'p' && !point;
      if (apart) out.gap();
      else if (!point) out.end();
      children.forEach((c) => visit(c, depth + 1, { point }));
      if (apart) out.gap();
      else out.end();
    } else if (node.type === 'text' || name in MARKS || name === 'a' || name === 'br') {
      write(inline(node, depth));
    } else if (node.type === 'tag' || node.type === 'root') {
      children.forEach((c) => visit(c, depth + 1, { point }));
    }
  };
  for (const node of $.root().contents().toArray()) visit(node as unknown as Node, 0);
  return out.finish();
}

/** A Word document's text, through its simplest web page form. Its pictures are left out. */
export async function wordText(bytes: Buffer): Promise<TextData> {
  const { convertToHtml, images } = await import('mammoth');
  const { value } = await convertToHtml(
    { buffer: bytes },
    { convertImage: images.imgElement(async () => ({ src: '' })) }
  );
  return htmlText(value);
}

// ── Markdown ──────────────────────────────────────────────────────────

const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** Markdown's marks within a line, as WhatsApp's */
function lineMarks(text: string): string {
  return (
    text
      .replace(/!\[([^\]\n]{0,300})\]\([^)\n]{0,2000}\)/g, '$1')
      .replace(
        /\[([^\]\n]{1,300})\]\(\s*<?([^)\s>]{1,2000})>?[^)\n]{0,300}\)/g,
        (_all, words: string, to: string) => {
          const address = to.replace(/^(?:mailto|tel):/i, '');
          return words.includes(address) ? words : `${words} ${address}`;
        }
      )
      .replace(/<((?:https?:\/\/|mailto:)[^>\s]{1,2000})>/g, '$1')
      .replace(/~~(?=\S)([^~\n]{1,2000}?)(?<=\S)~~/g, '~$1~')
      // One * is italic in Markdown and bold in WhatsApp, so italic is done first
      .replace(/(^|[^\w*\\])\*(?=[^\s*])([^*\n]{1,2000}?)(?<=[^\s\\])\*(?![\w*])/g, '$1_$2_')
      .replace(/(\*\*|__)(?=\S)([^\n]{1,2000}?)(?<=\S)\1/g, '*$2*')
      .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
  );
}

export function markdownText(source: string): TextData {
  const out = new Lines();
  const lines = source.split('\n');
  let code = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^ {0,3}(?:```|~~~)/.test(line)) {
      code = !code;
      continue;
    }
    if (code) {
      out.raw(line.trim());
      continue;
    }
    if (!line.trim()) {
      // Kept as they are: two empty lines can be where the next post starts
      out.raw('');
      continue;
    }
    const heading = HEADING.exec(line);
    const under = /^ {0,3}(=+|-{3,})\s*$/.exec(lines[i + 1] ?? '');
    if (heading) {
      out.add(lineMarks(heading[2]));
      out.end(heading[1].length);
    } else if (TABLE_ROW.test(line) && TABLE_RULE.test(lines[i + 1] ?? '')) {
      const rows: string[][] = [];
      for (; i < lines.length && TABLE_ROW.test(lines[i]); i += 1) {
        if (TABLE_RULE.test(lines[i])) continue;
        rows.push(
          lines[i]
            .trim()
            .slice(1, -1)
            .split(/(?<!\\)\|/)
            .map((cell) => lineMarks(cell.trim()))
        );
      }
      i -= 1;
      tableLines(out, rows, true);
    } else if (RULE.test(line)) {
      out.raw('---');
    } else if (under && !/^\s*(?:[-*+•>]|\d+[.)])\s/.test(line)) {
      out.add(lineMarks(line));
      out.end(under[1][0] === '=' ? 1 : 2);
      i += 1;
    } else {
      out.raw(lineMarks(line.trim().replace(/^[-*+]\s+(?:\[[ xX]\]\s+)?/, '• ')));
    }
  }
  return out.finish();
}
