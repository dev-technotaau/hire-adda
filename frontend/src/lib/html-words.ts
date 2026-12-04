/**
 * Whether a rich-text value has words in it: an emptied editor still holds
 * "<p></p>" (or a line of &nbsp;), which a page shouldn't head with a title.
 */
export function htmlHasWords(html: string | null | undefined): boolean {
  return Boolean(html && html.replace(/<[^>]*>|&nbsp;|\s/g, ''));
}
