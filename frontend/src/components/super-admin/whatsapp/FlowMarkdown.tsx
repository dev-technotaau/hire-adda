import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Meta's markdown for Flows, drawn for the builder's preview roughly as the
 * customer's phone shows it: **bold**, *italic*, ~~strikethrough~~, lists and
 * links; in a rich text block also # and ## headings, tables and images (other
 * heading levels show as plain text, as Meta draws them). A guide while
 * building, not Meta's own preview.
 */

/** The marks inside a line, in the order they are looked for */
const INLINE =
  /!\[([^\]]*)\]\((data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|\*\*\*([^*\n]+?)\*\*\*|\*\*([^*\n]+?)\*\*|~~([^~\n]+?)~~|\*([^*\s][^*\n]*?)\*/;

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const k = `${key}-${n}`;
    n += 1;
    if (m[2]) {
      out.push(
        // eslint-disable-next-line @next/next/no-img-element -- a base64 image inside the design itself
        <img
          key={k}
          src={m[2]}
          alt={m[1]}
          className="inline-block max-h-40 max-w-full rounded align-middle"
        />,
      );
    } else if (m[4]) {
      out.push(
        <span key={k} className="text-emerald-700 underline">
          {inline(m[3], k)}
        </span>,
      );
    } else if (m[5]) {
      out.push(
        <strong key={k}>
          <em>{inline(m[5], k)}</em>
        </strong>,
      );
    } else if (m[6]) {
      out.push(<strong key={k}>{inline(m[6], k)}</strong>);
    } else if (m[7]) {
      out.push(<s key={k}>{inline(m[7], k)}</s>);
    } else if (m[8]) {
      out.push(<em key={k}>{inline(m[8], k)}</em>);
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const BULLET = /^[+-]\s+/;
const NUMBER = /^\d+\.\s+/;
const ROW = /^\s*\|/;

/** A table row's cells, without the outer pipes */
const cells = (row: string): string[] =>
  row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export default function FlowMarkdown({
  text,
  rich = false,
  className,
}: {
  text: string;
  /** A rich text block: headings, tables and images too */
  rich?: boolean;
  className?: string;
}) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (rich && /^##\s+/.test(line)) {
      blocks.push(
        <p key={key} className="font-semibold break-words">
          {inline(line.replace(/^##\s+/, ''), key)}
        </p>,
      );
      i += 1;
      continue;
    }
    if (rich && /^#\s+/.test(line)) {
      blocks.push(
        <p key={key} className="text-lg leading-snug font-bold break-words">
          {inline(line.replace(/^#\s+/, ''), key)}
        </p>,
      );
      i += 1;
      continue;
    }
    if (rich && ROW.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && ROW.test(lines[i])) {
        // The --- row under the header only marks it as the header
        if (!/^\s*\|?\s*:?-{3,}/.test(lines[i].replace(/^\s*\|/, ''))) rows.push(cells(lines[i]));
        i += 1;
      }
      const [head, ...body] = rows;
      blocks.push(
        <table key={key} className="w-full border-collapse text-xs">
          {head && (
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j} className="border border-[var(--border)] px-1.5 py-1 text-left">
                    {inline(c, `${key}h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {body.map((row, r) => (
              <tr key={r}>
                {row.map((c, j) => (
                  <td key={j} className="border border-[var(--border)] px-1.5 py-1">
                    {inline(c, `${key}r${r}c${j}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }
    if (BULLET.test(line) || NUMBER.test(line)) {
      const numbered = NUMBER.test(line);
      const mark = numbered ? NUMBER : BULLET;
      const items: string[] = [];
      while (i < lines.length && mark.test(lines[i])) {
        items.push(lines[i].replace(mark, ''));
        i += 1;
      }
      const List = numbered ? 'ol' : 'ul';
      blocks.push(
        <List
          key={key}
          className={cn('space-y-0.5 pl-5 break-words', numbered ? 'list-decimal' : 'list-disc')}
        >
          {items.map((item, j) => (
            <li key={j}>{inline(item, `${key}-${j}`)}</li>
          ))}
        </List>,
      );
      continue;
    }
    // A paragraph: the lines up to a blank one or the next block
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !BULLET.test(lines[i]) &&
      !NUMBER.test(lines[i]) &&
      !(rich && (/^#{1,2}\s+/.test(lines[i]) || ROW.test(lines[i])))
    ) {
      // Deeper headings show as plain text, as Meta draws them
      para.push(rich ? lines[i].replace(/^#{3,}\s+/, '') : lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key} className="break-words whitespace-pre-wrap">
        {inline(para.join('\n'), key)}
      </p>,
    );
  }
  return <div className={cn('space-y-2', className)}>{blocks}</div>;
}
