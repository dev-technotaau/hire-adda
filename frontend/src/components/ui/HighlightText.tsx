'use client';

import SearchHighlight from './SearchHighlight';

interface HighlightTextProps {
  text: string;
  /** The words searched for: each marked where a word starts with it */
  highlight?: string;
  /** What the search itself marked in this field, when the result came with it */
  marked?: string[] | string | null;
  className?: string;
}

/**
 * Text with the searched words marked. Operators and excluded words aren't
 * marked ("-php" doesn't light up PHP), and a word is marked where it
 * starts, not inside another ("java" in "JavaScript" is, in "Kajava" isn't).
 */
export default function HighlightText({
  text,
  highlight,
  marked,
  className = '',
}: HighlightTextProps) {
  return <SearchHighlight text={text} marked={marked} query={highlight} className={className} />;
}
