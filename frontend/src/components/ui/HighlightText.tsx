'use client';

import SearchHighlight from './SearchHighlight';

interface HighlightTextProps {
  text: string;
  /** The words searched for: each marked where a word starts with it */
  highlight?: string;
  /** What the search itself marked in this field, when the result came with it */
  marked?: string[] | string | null;
  className?: string;
  /**
   * Text direction. Pass `'auto'` for anything a CUSTOMER wrote.
   *
   * Arabic, Hebrew, Urdu and Farsi render left-to-right in a container that
   * declares nothing, which puts the punctuation on the wrong end and reverses
   * the reading order of mixed content — a phone number quoted inside an Arabic
   * sentence comes out backwards. `auto` resolves from the first strong
   * character in the string, which is the right answer for user content whose
   * language we cannot know.
   */
  dir?: 'auto' | 'ltr' | 'rtl';
}

/**
 * The WhatsApp inbox's search words, escaped for use inside a RegExp.
 *
 * The inbox thread renders message bodies through MessageText, which parses
 * WhatsApp formatting into nested nodes and so cannot be handed a plain string:
 * it marks these itself, anywhere in a word, because the message search matches
 * anywhere in a body (unlike the site search this component marks for, which
 * matches at word starts).
 */
export function highlightTerms(highlight: string | undefined): string[] {
  if (!highlight || !highlight.trim()) return [];
  return highlight
    .split(/[\s,]+/)
    .filter((t) => t.length > 1)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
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
  dir,
}: HighlightTextProps) {
  return (
    <SearchHighlight
      text={text}
      marked={marked}
      query={highlight}
      className={className}
      dir={dir}
    />
  );
}
