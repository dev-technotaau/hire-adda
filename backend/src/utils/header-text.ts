/**
 * A request header's text as its sender wrote it.
 *
 * Node reads header values as Latin-1, one character per byte, but Cloudflare
 * sends the place names in its visitor location headers (cf-ipcity, cf-region)
 * as UTF-8. "Jhānsi" arrived as "JhÄ\u0081nsi", and every accented place
 * (São Paulo, Île-de-France, Bogotá) showed as gibberish (16 Nov 2026).
 *
 * The characters are read back as the bytes they were and decoded as UTF-8,
 * when they are valid UTF-8. Anything else is kept as it came: plain ASCII, a
 * value already decoded, or a real Latin-1 one. Control characters (C0 and C1)
 * are dropped either way.
 */
export function headerText(value: string): string {
  let text = value;
  // Only a value made of single-byte characters, some above ASCII, can be a misread
  if (/[\u0080-ÿ]/.test(text) && !/[Ā-￿]/.test(text)) {
    const utf8 = Buffer.from(text, 'latin1').toString('utf8');
    if (!utf8.includes('�')) text = utf8;
  }
  // eslint-disable-next-line no-control-regex -- control characters are what it removes
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '');
}
