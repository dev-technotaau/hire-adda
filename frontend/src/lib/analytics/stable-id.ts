/**
 * An element's id as the reports keep it: the same on every visit (the form
 * reports' fields, the heatmap's elements).
 *
 * A form field without an id from its page gets one of its own, which changes
 * with the page, so it also says its label's words in `data-field`
 * (hooks/use-field-id.ts). Those were its id until 30 Nov 2026, so reports
 * from before and after match.
 */
export const stableIdOf = (el: Element): string | null =>
  el.getAttribute('data-field') || el.getAttribute('id');
