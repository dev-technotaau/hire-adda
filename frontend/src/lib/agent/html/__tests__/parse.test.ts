/** @jest-environment node */
/**
 * The HTML reader behind pages as Markdown (lib/agent/html/parse.ts): what a
 * browser would build from our pages' HTML, close enough for reading them.
 */
import { decodeEntities } from '../entities';
import {
  findAll,
  findElement,
  MAX_DEPTH,
  parseHtml,
  resolveStreamed,
  textOf,
  type HtmlElement,
  type HtmlNode,
} from '../parse';

/** The tree as compact text: tag(children) and "text" */
function shape(node: HtmlNode): string {
  if (node.type === 'text') return JSON.stringify(node.text);
  if (node.type === 'marker') return `<!--${node.marker}-->`;
  const kids = node.children.map(shape).join(' ');
  return kids ? `${node.tag}(${kids})` : node.tag;
}
const parsed = (html: string) => parseHtml(html).children.map(shape).join(' ');

describe('decodeEntities', () => {
  it('reads named, decimal and hex references', () => {
    expect(
      decodeEntities('a &amp; b &lt;c&gt; &quot;d&quot; &#x27;e&#39; &copy;&nbsp;&rupee;'),
    ).toBe(`a & b <c> "d" 'e' ©${String.fromCharCode(0xa0)}&rupee;`);
    expect(decodeEntities('&#8377; &#x20B9; &hellip; &mdash; &rsquo;')).toBe('₹ ₹ … — ’');
  });

  it('turns impossible numbers into the replacement character', () => {
    const fffd = String.fromCharCode(0xfffd);
    expect(decodeEntities('&#0;&#xD800;&#x110000;')).toBe(`${fffd}${fffd}${fffd}`);
  });

  it('reads the common names without a semicolon, the rest only with one', () => {
    expect(decodeEntities('AT&amp T &copy 2026 &hellip')).toBe('AT& T © 2026 &hellip');
  });
});

describe('parseHtml', () => {
  it('reads tags, attributes and text', () => {
    const root = parseHtml(
      `<p class="x" data-a='1' hidden data-b=two title="a &amp; b">Hi <b>there</b></p>`,
    );
    const p = findElement(root, 'p') as HtmlElement;
    expect(Object.fromEntries(p.attrs)).toEqual({
      class: 'x',
      'data-a': '1',
      hidden: '',
      'data-b': 'two',
      title: 'a & b',
    });
    expect(shape(p)).toBe('p("Hi " b("there"))');
  });

  it('keeps the first of a repeated attribute, and lower-cases names', () => {
    const el = findElement(parseHtml('<A HREF="/a" href="/b">x</A>'), 'a') as HtmlElement;
    expect(el.attrs.get('href')).toBe('/a');
  });

  it('knows void elements and self-closing syntax', () => {
    expect(parsed('<p>a<br>b<img src=x />c<hr></p>')).toBe('p("a" br "b" img "c") hr');
  });

  it('closes what HTML lets a page leave open', () => {
    expect(parsed('<ul><li>a<li>b</ul>')).toBe('ul(li("a") li("b"))');
    expect(parsed('<p>one<p>two<div>three</div>')).toBe('p("one") p("two") div("three")');
    expect(parsed('<dl><dt>a<dd>b<dt>c<dd>d</dl>')).toBe('dl(dt("a") dd("b") dt("c") dd("d"))');
    expect(parsed('<table><tr><td>a<td>b<tr><td>c</table>')).toBe(
      'table(tr(td("a") td("b")) tr(td("c")))',
    );
  });

  it('reads scripts and styles as they are, to their own end tag', () => {
    const root = parseHtml(
      '<script>if (a < b && c) { x = "</div>"; }</script><style>p>b{}</style><title>A &amp; B</title><p>after</p>',
    );
    expect(textOf(findElement(root, 'script'))).toBe('if (a < b && c) { x = "</div>"; }');
    expect(textOf(findElement(root, 'style'))).toBe('p>b{}');
    expect(textOf(findElement(root, 'title'))).toBe('A & B');
    expect(textOf(findElement(root, 'p'))).toBe('after');
  });

  it('drops comments and doctypes, keeping only React’s Suspense markers', () => {
    expect(parsed('<!DOCTYPE html><!-- note --><div><!--$?-->a<!--/$--><![CDATA[x]]></div>')).toBe(
      'div(<!--$?--> "a" <!--/$-->)',
    );
  });

  it('never lets a stray end tag close the structure around it', () => {
    expect(parsed('<div><p>a</span>b</p></div>')).toBe('div(p("ab"))');
    expect(parsed('<div>a</p>b</div>')).toBe('div("ab")');
    expect(parsed('<section><div>x</section>y')).toBe('section(div("x")) "y"');
  });

  it('treats a lone < as text, and a tag that never closes as the rest of the text', () => {
    expect(parsed('<p>1 < 2 and 3<4</p>')).toBe('p("1 < 2 and 3<4")');
    expect(parsed('<p>ok</p><a href="x')).toBe('p("ok") "<a href=\\"x"');
  });

  it('reads very deep nesting flat past its limit', () => {
    const deep = '<div>'.repeat(MAX_DEPTH + 50) + 'bottom' + '</div>'.repeat(MAX_DEPTH + 50);
    const root = parseHtml(deep);
    expect(textOf(root)).toBe('bottom');
    let depth = 0;
    let el: HtmlElement | undefined = root;
    while (el) {
      depth += 1;
      el = el.children.find((c): c is HtmlElement => c.type === 'element');
    }
    expect(depth).toBeLessThanOrEqual(MAX_DEPTH + 1);
  });

  it('finds elements in document order', () => {
    const root = parseHtml('<div><p id="1"><p id="2"></div><section><p id="3"></section>');
    expect(findAll(root, 'p').map((p) => p.attrs.get('id'))).toEqual(['1', '2', '3']);
    expect(findElement(root, 'p')?.attrs.get('id')).toBe('1');
    expect(findElement(root, 'table')).toBeNull();
  });
});

describe('resolveStreamed', () => {
  it('puts streamed content where its boundary was, as React’s script would', () => {
    const root = parseHtml(
      '<main><h1>Jobs</h1><!--$?--><template id="B:0"></template><p>Loading…</p><!--/$--><p>end</p></main>' +
        '<div hidden id="S:0"><ul><li>Python Developer</li></ul></div>' +
        '<script>$RC=function(){};$RC("B:0","S:0")</script>',
    );
    resolveStreamed(root);
    expect(shape(findElement(root, 'main') as HtmlElement)).toBe(
      'main(h1("Jobs") ul(li("Python Developer")) p("end"))',
    );
    // Moved, not copied
    expect(
      textOf(root.children.find((c) => c.type === 'element' && c.tag === 'div') as HtmlElement),
    ).toBe('');
  });

  it('fills a placeholder ($RS), and boundaries inside streamed content', () => {
    const root = parseHtml(
      '<main><template id="P:0"></template></main>' +
        '<div hidden id="S:1"><section><!--$?--><template id="B:1"></template>wait<!--/$--></section></div>' +
        '<div hidden id="S:2"><p>inner</p></div>' +
        '<script>$RS("S:1","P:0");$RR("B:1","S:2",[])</script>',
    );
    resolveStreamed(root);
    expect(shape(findElement(root, 'main') as HtmlElement)).toBe('main(section(p("inner")))');
  });

  it('keeps the fallback of a boundary never revealed, and leaves its hidden copy hidden', () => {
    const html =
      '<main><!--$?--><template id="B:0"></template><p>Loading</p><!--/$--></main><div hidden id="S:0"><p>never</p></div>';
    const root = parseHtml(html);
    resolveStreamed(root);
    expect(shape(findElement(root, 'main') as HtmlElement)).toBe(
      'main(<!--$?--> template p("Loading") <!--/$-->)',
    );
  });
});
