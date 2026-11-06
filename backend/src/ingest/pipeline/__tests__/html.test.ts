/**
 * Descriptions sent as entity-encoded HTML (6 Nov 2026): careers sites'
 * JSON-LD gave `&lt;p&gt;&lt;b&gt;Meet the Team…`, which was kept encoded, so
 * 1,387 job pages showed "<p>", "<ul>" and "<li>" as text. Decoded when the
 * encoded tags are the description's markup; a mention of a tag stays text.
 */
const sanitize = jest.fn((dirty: string) => dirty);

// The real sanitiser loads jsdom, which needs an ES module Jest can't load
// (@exodus/bytes): what reaches it is what these tests check. DOMPurify's own
// allow-list is unchanged, and still runs on the decoded markup.
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (dirty: string) => sanitize(dirty) },
  clearWindow: () => undefined,
}));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { decodeEncodedHtml, sanitiseDescription } from '../html';

beforeEach(() => {
  sanitize.mockClear();
});

describe('sanitiseDescription: encoded HTML', () => {
  it("decodes a careers site's encoded description into its markup (Cisco, 6 Nov)", () => {
    const encoded =
      '&lt;p&gt;&lt;b&gt;Meet the Team:&lt;/b&gt; Cisco Jasper builds IoT platforms.&lt;/p&gt;' +
      '&lt;ul&gt;&lt;li&gt;Design services&lt;/li&gt;&lt;li&gt;Review code&lt;/li&gt;&lt;/ul&gt;';
    expect(sanitiseDescription(encoded, true)).toBe(
      '<p><b>Meet the Team:</b> Cisco Jasper builds IoT platforms.</p>' +
        '<ul><li>Design services</li><li>Review code</li></ul>'
    );
  });

  it('decodes HTML encoded twice', () => {
    expect(sanitiseDescription('&amp;lt;p&amp;gt;Hello&amp;lt;/p&amp;gt;', true)).toBe(
      '<p>Hello</p>'
    );
  });

  it('decodes numeric entities, and line breaks alone', () => {
    expect(sanitiseDescription('&#60;p&#62;Hi&#60;/p&#62;', true)).toBe('<p>Hi</p>');
    const out = sanitiseDescription('Line one&lt;br&gt;Line two&lt;br /&gt;Line three', true);
    expect(out).toBe('Line one<br>Line two<br />Line three');
  });

  it('keeps encoded text inside the decoded markup as text', () => {
    expect(
      sanitiseDescription('&lt;p&gt;Salary 5 &amp;lt; 10 LPA &amp;amp; more&lt;/p&gt;', true)
    ).toBe('<p>Salary 5 &lt; 10 LPA &amp; more</p>');
  });

  it('applies the usual rules to the decoded markup: headings under the page’s own', () => {
    expect(sanitiseDescription('&lt;h1&gt;About us&lt;/h1&gt;&lt;p&gt;x&lt;/p&gt;', true)).toBe(
      '<h3>About us</h3><p>x</p>'
    );
  });

  it('runs the allow-list on the decoded markup, not before it', () => {
    sanitiseDescription('&lt;p&gt;Hi&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;', true);
    // DOMPurify sees a real <script> (and drops it), not text it would keep.
    expect(sanitize).toHaveBeenCalledWith('<p>Hi</p><script>alert(1)</script>');
  });

  it('reads a plain-text field that carries HTML, encoded or written, as HTML', () => {
    expect(sanitiseDescription('&lt;p&gt;Hello&lt;/p&gt;', false)).toBe('<p>Hello</p>');
    expect(sanitiseDescription('<p>Hello</p><ul><li>One</li></ul>', false)).toBe(
      '<p>Hello</p><ul><li>One</li></ul>'
    );
  });
});

describe('sanitiseDescription: tags mentioned, not markup', () => {
  it('keeps an HTML description’s mention of tags as text', () => {
    const html = '<p>Know &lt;div&gt;, &lt;span&gt; and &lt;table&gt; layouts well.</p>';
    expect(sanitiseDescription(html, true)).toBe(html);
  });

  it('keeps a mention outnumbered by the real markup', () => {
    const html = '<p>Use semantic tags.</p><ul><li>Not &lt;div&gt; for &lt;/p&gt;</li></ul>';
    expect(sanitiseDescription(html, true)).toBe(html);
  });

  it('keeps plain text that mentions tags as plain text', () => {
    expect(sanitiseDescription('Know <div>, <span> and <table> well.', false)).toBe(
      '<p>Know &lt;div&gt;, &lt;span&gt; and &lt;table&gt; well.</p>'
    );
  });

  it('leaves plain text with no tags as paragraphs', () => {
    expect(sanitiseDescription('One.\n\nTwo\nlines.', false)).toBe(
      '<p>One.</p><p>Two<br>lines.</p>'
    );
  });
});

describe('decodeEncodedHtml', () => {
  it('returns the text unchanged when nothing is encoded', () => {
    expect(decodeEncodedHtml('<p>Hello &amp; welcome</p>')).toBe('<p>Hello &amp; welcome</p>');
  });

  it('leaves an encoded tag that never closes as text', () => {
    const text = 'Pay &lt;b 5 LPA. '.repeat(3);
    expect(decodeEncodedHtml(text)).toBe(text);
  });
});
