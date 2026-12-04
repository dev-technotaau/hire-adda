/**
 * The rich text editor's modes (30 Nov 2026): the new one for community
 * posts, and the others, which must give exactly what they gave before it.
 */
import { Editor, type Extensions } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, Color } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import { HEADING_LEVELS, richTextExtensions } from '../rich-text-extensions';
import { chatTextHtml, cleanPastedHtml, plainTextListsHtml } from '../rich-text-paste';

const output = (extensions: Extensions, content: string): string => {
  const editor = new Editor({ extensions, content });
  const html = editor.getHTML();
  editor.destroy();
  return html;
};

/** Exactly what the editor was made with before the post mode */
const original = (kind: 'page' | 'email'): Extensions => [
  StarterKit.configure({
    link: false,
    heading: { levels: kind === 'page' ? [2, 3, 4] : [1, 2, 3, 4, 5, 6] },
  }),
  Link.configure({ openOnClick: false, HTMLAttributes: { class: 'text-primary underline' } }),
  Placeholder.configure({ placeholder: 'Start writing...' }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TextStyle,
  Color,
  Highlight.configure({ multicolor: true }),
];

const SAMPLES = [
  '<p>Plain</p><p></p><p>Text</p>',
  '<h1>One</h1><h2>Two</h2><h3>Three</h3><h4>Four</h4><h5>Five</h5><h6>Six</h6>',
  '<p><strong>Bold</strong> <em>italic</em> <u>under</u> <s>struck</s> <code>code</code></p>',
  '<ul><li><p>One</p><ul><li><p>Nested</p></li></ul></li></ul><ol><li><p>Two</p></li></ol>',
  '<blockquote><p>Quote</p></blockquote><hr><pre><code>const a = 1;</code></pre>',
  '<p style="text-align: center">Centre</p><h2 style="text-align: right">Right</h2>',
  '<p><span style="color: #dc2626">Red</span> <mark data-color="#fef08a" style="background-color: #fef08a">Marked</mark></p>',
  '<p><a href="https://abc.in" target="_blank">Link</a><br>Next line</p>',
  '<p>a &lt; b &amp; c</p>',
];

describe('every other editor', () => {
  it.each(['page', 'email'] as const)('gives exactly the same %s text as before', (kind) => {
    for (const sample of SAMPLES) {
      expect(output(richTextExtensions(kind), sample)).toBe(output(original(kind), sample));
    }
  });

  it('keeps its heading levels', () => {
    expect(HEADING_LEVELS.page).toEqual([2, 3, 4]);
    expect(HEADING_LEVELS.email).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('pastes as before: WhatsApp’s marks are left alone, and headings go where they did', () => {
    expect(plainTextListsHtml('*Bold* and _italic_')).toBeNull();
    expect(plainTextListsHtml('- *One*\n- Two')).toBe(
      '<ul><li><p>*One*</p></li><li><p>Two</p></li></ul>',
    );
    const headings = '<h1>A</h1><h2>B</h2><h5>C</h5>';
    expect(cleanPastedHtml(headings, { pageHeadings: true })).toBe(
      '<h2>A</h2><h2>B</h2><h4>C</h4>',
    );
    expect(cleanPastedHtml(headings, { pageHeadings: false })).toBe(headings);
  });
});

describe('a community post', () => {
  it('has headings under its own, and no code blocks', () => {
    const extensions = richTextExtensions('post');
    expect(output(extensions, '<h3>Three</h3><h4>Four</h4>')).toBe('<h3>Three</h3><h4>Four</h4>');
    expect(output(extensions, '<h2>Two</h2>')).toBe('<p>Two</p>');
    expect(output(extensions, '<pre><code>x</code></pre>')).not.toContain('<pre>');
    expect(
      cleanPastedHtml('<h1>A</h1><h2>B</h2><h3>C</h3><h6>D</h6>', {
        pageHeadings: false,
        postHeadings: true,
      }),
    ).toBe('<h3>A</h3><h3>B</h3><h3>C</h3><h4>D</h4>');
  });
});

describe('a message pasted from WhatsApp', () => {
  // The same examples as the API's copy, so the two stay in step
  // (backend/src/community/__tests__/smart-fill.test.ts)
  it.each([
    ['*Bold* and _italic_ and ~gone~', '<strong>Bold</strong> and <em>italic</em> and <s>gone</s>'],
    ['*Urgent* hiring', '<strong>Urgent</strong> hiring'],
    ['_Noida_ only', '<em>Noida</em> only'],
    ['~Closed~ Open', '<s>Closed</s> Open'],
    ['`REF-1` and ```REF-2```', '<code>REF-1</code> and <code>REF-2</code>'],
    ['*_Both_* here', '<strong><em>Both</em></strong> here'],
    ['📍*Location:* Noida', '📍<strong>Location:</strong> Noida'],
    ['*पद:* सेल्स', '<strong>पद:</strong> सेल्स'],
    ['*A* and *B*', '<strong>A</strong> and <strong>B</strong>'],
    ['(*Immediate*), *now*!', '(<strong>Immediate</strong>), <strong>now</strong>!'],
  ])('“%s” keeps its formatting', (text, html) => {
    expect(chatTextHtml(text)).toBe(`<p>${html}</p>`);
  });

  it.each([
    '2 * 3 * 4',
    '2 * 3 * 4 and a_b_c',
    'snake_case_name',
    '* not bold*',
    '*not bold *',
    '*half',
    '#work_from_home_jobs',
    'https://abc.in/a_b_c/_next_/x*y',
    'ravi_kumar_hr@abc.in',
    '5*4*3',
  ])('“%s” stays as it is', (text) => {
    expect(chatTextHtml(text)).toBeNull();
  });

  it('keeps its lines, lists and quotes together', () => {
    const message = [
      '*Hiring: Sales Executive*',
      '📍 Noida',
      '',
      '- Field sales',
      '- *Two-wheeler* needed',
      '',
      '1. Call us',
      '2) Come for an interview',
      '> Never pay money to get a job',
      'Thanks',
    ].join('\r\n');
    expect(chatTextHtml(message)).toBe(
      '<p><strong>Hiring: Sales Executive</strong><br>📍 Noida</p>' +
        '<ul><li><p>Field sales</p></li><li><p><strong>Two-wheeler</strong> needed</p></li></ul>' +
        '<ol><li><p>Call us</p></li><li><p>Come for an interview</p></li></ol>' +
        '<blockquote><p>Never pay money to get a job</p></blockquote>' +
        '<p>Thanks</p>',
    );
    expect(chatTextHtml('• One\n• Two')).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
  });

  it('is only ever text: nothing typed becomes HTML', () => {
    expect(chatTextHtml('*Job* <b>Not HTML</b>')).toBe(
      '<p><strong>Job</strong> &lt;b&gt;Not HTML&lt;/b&gt;</p>',
    );
    expect(chatTextHtml('*<img src=x onerror=alert(1)>*\n<b>hi</b> & bye')).toBe(
      '<p><strong>&lt;img src=x onerror=alert(1)&gt;</strong><br>&lt;b&gt;hi&lt;/b&gt; &amp; bye</p>',
    );
  });

  it('leaves one plain line to the editor', () => {
    expect(chatTextHtml('Just a line')).toBeNull();
    expect(chatTextHtml('  ')).toBeNull();
    expect(chatTextHtml('')).toBeNull();
  });
});
