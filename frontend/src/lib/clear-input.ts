/**
 * Empty an input the way typing would, so its React `onChange` runs with ''
 * and whatever the page does on a change (a debounced search, going back to
 * page 1) happens too. The value is set through the native setter, which
 * React's change tracking notices, then an `input` event is sent. The input
 * keeps the focus, ready for the next search.
 */
export function clearInput(input: HTMLInputElement | null): void {
  if (!input) return;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (setValue) setValue.call(input, '');
  else input.value = '';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}
