import { Fragment } from 'react';
import {
  highlightParts,
  snippetParts,
  type MarkedPart,
  type SearchHighlights,
} from '@/lib/search-highlight';

/**
 * Which way text reads. `'auto'` takes it from the text's first letter, the
 * right answer for something a person wrote in a language we can't know:
 * Arabic or Urdu in a container that declares nothing renders left to right,
 * punctuation on the wrong end.
 */
export type TextDirection = 'auto' | 'ltr' | 'rtl';

/** How a matched word looks wherever results are marked. */
export const MARK_CLASS =
  'rounded-[3px] bg-amber-200/60 px-0.5 -mx-0.5 font-semibold text-inherit [box-decoration-break:clone] [-webkit-box-decoration-break:clone]';

/** Parts of text, the marked ones in <mark>. Text only: nothing is set as HTML. */
export function MarkedText({
  parts,
  className,
  dir,
}: {
  parts: MarkedPart[];
  className?: string;
  dir?: TextDirection;
}) {
  return (
    <span className={className} dir={dir}>
      {parts.map((part, i) =>
        part.marked ? (
          <mark key={i} className={MARK_CLASS}>
            {part.text}
          </mark>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </span>
  );
}

interface SearchHighlightProps {
  /** The text as shown */
  text: string;
  /** What the search marked in this field (a result's `_highlight[field]`) */
  marked?: string[] | string | null;
  /** The words searched for, marked at word starts where the search marked nothing */
  query?: string | null;
  className?: string;
  /** `'auto'` for text someone else wrote (a customer's name or message) */
  dir?: TextDirection;
}

/**
 * A field of a search result with the words it matched marked: the
 * server's marks (typos, synonyms and stems included) when they fit the
 * text shown, else the typed words where a word starts with them
 * (lib/search-highlight.ts).
 */
export default function SearchHighlight({
  text,
  marked,
  query,
  className,
  dir,
}: SearchHighlightProps) {
  const parts = highlightParts(text, marked, query);
  if (!parts)
    return (
      <span className={className} dir={dir}>
        {text}
      </span>
    );
  return <MarkedText parts={parts} className={className} dir={dir} />;
}

/**
 * A long field's best passage with its matches marked ("…REST APIs in
 * Node.js…"), or nothing when the search matched elsewhere.
 */
export function SearchSnippet({
  marked,
  className,
}: {
  marked?: string[] | null;
  className?: string;
}) {
  const parts = snippetParts(marked);
  if (!parts) return null;
  return <MarkedText parts={parts} className={className} />;
}

/** The first of several fields that has a passage, for a "matched in" line. */
export function firstSnippetField(
  highlight: SearchHighlights | null | undefined,
  fields: string[],
): { field: string; marked: string[] } | null {
  for (const field of fields) {
    const marked = highlight?.[field];
    if (marked?.some((f) => /<mark>/i.test(f))) return { field, marked };
  }
  return null;
}
