/**
 * A post's text as pieces to draw (PLAN.md 5.4, 8): only what posts can
 * have, whatever the HTML says.
 */
import { decodeText, hasText, parsePostHtml, postText, type PostNode } from '../post-html';

/** Every link, tag and style in some pieces */
function found(nodes: PostNode[]): { links: string[]; tags: string[]; styles: string[] } {
  const all = { links: [] as string[], tags: [] as string[], styles: [] as string[] };
  const visit = (list: PostNode[]) => {
    for (const node of list) {
      if (node.kind === 'link') all.links.push(node.href);
      if (node.kind === 'element') {
        all.tags.push(node.tag);
        all.styles.push(
          ...[node.align, node.colour, node.highlight].filter((s) => s !== undefined),
        );
      }
      if ('children' in node) visit(node.children);
    }
  };
  visit(nodes);
  return all;
}

describe('reading a post’s text', () => {
  it('keeps its formatting', () => {
    expect(
      parsePostHtml('<h3 style="text-align: center">Hi</h3><p>a <strong>b</strong><br>c</p><hr>'),
    ).toEqual([
      {
        kind: 'element',
        tag: 'h3',
        align: 'center',
        children: [{ kind: 'text', text: 'Hi' }],
      },
      {
        kind: 'element',
        tag: 'p',
        children: [
          { kind: 'text', text: 'a ' },
          { kind: 'element', tag: 'strong', children: [{ kind: 'text', text: 'b' }] },
          { kind: 'break' },
          { kind: 'text', text: 'c' },
        ],
      },
      { kind: 'rule' },
    ]);
  });

  it('makes hashtags and hidden contacts pieces of their own', () => {
    const nodes = parsePostHtml(
      '<p>Call <span data-contact-hidden="">Show contact</span> ' +
        '<a href="/community?tag=noida" data-hashtag="noida">#Noida</a></p>',
    );
    const [paragraph] = nodes as Array<Extract<PostNode, { kind: 'element' }>>;
    expect(paragraph.children).toEqual([
      { kind: 'text', text: 'Call ' },
      { kind: 'contact' },
      { kind: 'text', text: ' ' },
      { kind: 'hashtag', tag: 'noida', children: [{ kind: 'text', text: '#Noida' }] },
    ]);
    expect(postText(nodes)).not.toContain('Show contact');
  });

  it('keeps only the feed’s colours', () => {
    const nodes = parsePostHtml(
      '<p><span style="color: #1e40af">Blue</span><span style="color: red">Red</span>' +
        '<mark style="background-color: #fef9c3; position: fixed">Note</mark></p>',
    );
    expect(found(nodes).styles).toEqual(['#1e40af', '#fef9c3']);
  });

  it('never makes anything that could run, load or cover the page', () => {
    const nodes = parsePostHtml(
      '<script>alert(1)</script><style>p{display:none}</style>' +
        '<img src=x onerror="alert(1)"><iframe src="https://evil.example"></iframe>' +
        '<a href="javascript:alert(1)">bad</a><a href=" javascript:alert(1)">worse</a>' +
        '<a href="data:text/html,x">data</a><a href="https://abc.in">good</a>' +
        '<svg><a href="https://x.in">in svg</a></svg><p onclick="x()">text</p>' +
        '<!-- <p>comment</p> --><p title="a > b">after</p>',
    );
    expect(found(nodes).links).toEqual(['https://abc.in', 'https://x.in']);
    expect(found(nodes).tags).toEqual(['p', 'p']);
    const words = postText(nodes);
    expect(words).not.toMatch(/alert|display:none|comment/);
    expect(words).toContain('bad');
    expect(words).toContain('after');
  });

  it('reads text as text, however it’s written', () => {
    expect(decodeText('&lt;b&gt; &amp;amp; &#8377;5 &#x20B9;5 &unknown; &nbsp;')).toBe(
      `<b> &amp; ₹5 ₹5 &unknown; ${String.fromCharCode(160)}`,
    );
    const nodes = parsePostHtml('<p>&lt;script&gt;alert(1)&lt;/script&gt; 5 < 6</p>');
    expect(found(nodes).tags).toEqual(['p']);
    expect(postText(nodes).trim()).toBe('<script>alert(1)</script> 5 < 6');
  });

  it('copes with tags that are never closed, or closed twice', () => {
    expect(postText(parsePostHtml('<p>One<p>Two</strong></p></p>Three'))).toContain('Three');
    expect(postText(parsePostHtml('<ul><li>One<li>Two'))).toMatch(/One\s+Two|Two\s*\n/);
    expect(parsePostHtml('')).toEqual([]);
    expect(postText(parsePostHtml('<'))).toBe('<');
  });

  it('knows whether there’s anything to read', () => {
    expect(hasText('<p></p>')).toBe(false);
    expect(hasText('<p>&nbsp;<br></p>')).toBe(false);
    expect(hasText(null)).toBe(false);
    expect(hasText('<p>Hi</p>')).toBe(true);
  });
});
