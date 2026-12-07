/** @jest-environment node */
import {
  freshNonce,
  NONCE_LENGTH,
  PLACEHOLDER_NONCE,
  prepareBody,
  withNonce,
  withoutTraceContext,
} from '../nonce';

const P = PLACEHOLDER_NONCE;

describe('nonce placeholder', () => {
  it('has the same shape as a real nonce', () => {
    expect(NONCE_LENGTH).toBe(48);
    for (let i = 0; i < 20; i++) expect(freshNonce()).toMatch(/^[A-Za-z0-9+/]{48}$/);
    expect(P).toMatch(/^[A-Za-z0-9+/]{48}$/);
  });

  it('replaces every placeholder, in attributes and the RSC payload, keeping the length', () => {
    const html = `<html><head><script nonce="${P}">a</script></head><body>é<script nonce="${P}">self.__next_f.push([1,"{\\"nonce\\":\\"${P}\\"}"])</script></body></html>`;
    const prepared = prepareBody(html);
    expect(prepared?.offsets).toHaveLength(3);
    const nonce = freshNonce();
    const out = Buffer.from(withNonce(prepared!, nonce)).toString('utf8');
    expect(out).not.toContain(P);
    expect(out.split(nonce)).toHaveLength(4);
    expect(Buffer.byteLength(out)).toBe(prepared!.body.length);
    // The stored copy is untouched.
    expect(prepared!.body.toString('utf8')).toContain(P);
  });

  it('gives each visitor a different nonce', () => {
    const prepared = prepareBody(`<script nonce="${P}"></script>`)!;
    const a = Buffer.from(withNonce(prepared, freshNonce())).toString();
    const b = Buffer.from(withNonce(prepared, freshNonce())).toString();
    expect(a).not.toBe(b);
  });

  it('refuses a page without the placeholder', () => {
    expect(prepareBody('<html><script nonce="abc"></script></html>')).toBeNull();
  });

  it('refuses a malformed nonce', () => {
    const prepared = prepareBody(`<script nonce="${P}"></script>`)!;
    expect(() => withNonce(prepared, 'short')).toThrow();
    expect(() => withNonce(prepared, `"${'a'.repeat(46)}"`)).toThrow();
  });
});

describe('Sentry trace values', () => {
  it('are emptied everywhere they appear', () => {
    const trace = '0123456789abcdef0123456789abcdef-0123456789abcdef-1';
    const baggage =
      'sentry-environment=production,sentry-trace_id=0123456789abcdef0123456789abcdef,sentry-sampled=true';
    const html = `<head><meta name="sentry-trace" content="${trace}"/><meta name="baggage" content="${baggage}"/></head><script>self.__next_f.push([1,"[\\"$\\",\\"meta\\",null,{\\"name\\":\\"sentry-trace\\",\\"content\\":\\"${trace}\\"}]"])</script>`;
    const out = withoutTraceContext(html);
    expect(out).not.toContain(trace);
    expect(out).not.toContain(baggage);
    expect(out).toContain('<meta name="sentry-trace" content=""/>');
    expect(out).toContain('<meta name="baggage" content=""/>');
  });

  it('leaves pages without them alone', () => {
    expect(withoutTraceContext('<head></head>')).toBe('<head></head>');
  });
});
