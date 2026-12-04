import { useId } from 'react';

/**
 * A form field's id, which its label points to (30 Nov 2026).
 *
 * It's the id the page gives the field, else one of its own. It used to be
 * the label's words ("Start Date" → `start-date`), so with two such fields on
 * a page (a second job, question or role) every label went to the first. A
 * checkbox or switch is part of its label, so clicking the second one changed
 * the first: "Deal Breaker" on a job's second screening question was set on
 * its first.
 *
 * Give a field an `id` only when something has to find it, such as a link
 * that jumps to it (the candidate profile's ?focus=). It must be the only one
 * on its page.
 *
 * `fieldName` is the label's words, for the field's `data-field`. Own ids
 * change with the page, so the form reports and the heatmap know a field by
 * this, as they did before (lib/analytics/stable-id.ts). A field with the
 * page's own id has none: they know it by that id.
 */
export function useFieldId(
  id: string | undefined,
  label: string | null | undefined,
): { fieldId: string | undefined; fieldName: string | undefined } {
  // React's id has characters a CSS selector would have to escape
  const own = useId().replace(/[^a-zA-Z0-9]/g, '');
  const words = label?.toLowerCase().replace(/\s+/g, '-');
  if (id || !words) return { fieldId: id || undefined, fieldName: undefined };
  return { fieldId: `${words}-${own}`, fieldName: words };
}
