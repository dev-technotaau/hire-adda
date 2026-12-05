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
import {
  HEADING_LEVELS,
  richTextExtensions,
  toggleListByLines,
  type RichTextKind,
} from '../rich-text-extensions';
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

/**
 * The list buttons (4 Dec 2026): each line becomes an item of its own. A
 * pasted message keeps its lines in one paragraph, joined by line breaks, and
 * a list made of it used to have every line in one item.
 */
describe('making a list', () => {
  const mounted: Editor[] = [];
  /** On the page, as in the app: the list buttons put the cursor back in it */
  const editorWith = (content: string, kind: RichTextKind = 'post'): Editor => {
    const element = document.createElement('div');
    document.body.append(element);
    const editor = new Editor({ element, extensions: richTextExtensions(kind), content });
    mounted.push(editor);
    return editor;
  };
  afterEach(() => {
    for (const editor of mounted.splice(0)) editor.destroy();
    document.body.replaceChildren();
  });

  /**
   * Its HTML, less the empty paragraph the editor keeps after a list that
   * ends it, to type on after (StarterKit's TrailingNode, as it always was)
   */
  const htmlOf = (editor: Editor): string => editor.getHTML().replace(/<p><\/p>$/, '');

  /** The place `offset` letters into the first `text` */
  const placeOf = (editor: Editor, text: string, offset = 0): number => {
    let place = -1;
    editor.state.doc.descendants((node, pos) => {
      if (place < 0 && node.isText && node.text?.includes(text)) {
        place = pos + node.text.indexOf(text) + offset;
      }
      return place < 0;
    });
    if (place < 0) throw new Error(`No "${text}" in the editor`);
    return place;
  };

  it('makes each line of a pasted message an item, and the cursor stays where it was', () => {
    const message = chatTextHtml('Role: Sales\nPlace: Delhi\nPay: 3 LPA');
    expect(message).toBe('<p>Role: Sales<br>Place: Delhi<br>Pay: 3 LPA</p>');
    for (const [list, tag] of [
      ['bulletList', 'ul'],
      ['orderedList', 'ol'],
    ] as const) {
      const editor = editorWith(message as string);
      editor.commands.setTextSelection(placeOf(editor, 'Place', 3));
      expect(toggleListByLines(editor, list)).toBe(true);
      expect(htmlOf(editor)).toBe(
        `<${tag}><li><p>Role: Sales</p></li><li><p>Place: Delhi</p></li><li><p>Pay: 3 LPA</p></li></${tag}>`,
      );
      const { $from, empty } = editor.state.selection;
      expect(empty).toBe(true);
      expect($from.parent.textContent).toBe('Place: Delhi');
      expect($from.parentOffset).toBe(3);
    }
  });

  it('makes items only of the lines a selection reaches; the others stay as they were', () => {
    const editor = editorWith('<p>One<br>Two<br>Three<br>Four<br>Five</p>');
    editor.commands.setTextSelection({
      from: placeOf(editor, 'Two', 1),
      to: placeOf(editor, 'Three', 3),
    });
    toggleListByLines(editor, 'bulletList');
    expect(htmlOf(editor)).toBe(
      '<p>One</p><ul><li><p>Two</p></li><li><p>Three</p></li></ul><p>Four<br>Five</p>',
    );
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to, '|')).toBe('wo|Thr');
  });

  it('leaves out empty lines and breaks at either end, and keeps each line’s marks', () => {
    const editor = editorWith(
      '<p><br><strong>One</strong><br><br><em>Two</em> and <u>three</u><br><br></p>',
    );
    const lines = editor.state.doc.firstChild;
    expect(lines?.firstChild?.type.name).toBe('hardBreak');
    expect(lines?.lastChild?.type.name).toBe('hardBreak');
    editor.commands.setTextSelection(placeOf(editor, 'Two'));
    toggleListByLines(editor, 'bulletList');
    expect(htmlOf(editor)).toBe(
      '<ul><li><p><strong>One</strong></p></li><li><p><em>Two</em> and <u>three</u></p></li></ul>',
    );
  });

  it('keeps how the lines were aligned, and works inside a quote', () => {
    const aligned = editorWith('<p style="text-align: center;">One<br>Two</p>');
    aligned.commands.setTextSelection(placeOf(aligned, 'One'));
    toggleListByLines(aligned, 'orderedList');
    expect(htmlOf(aligned)).toBe(
      '<ol><li><p style="text-align: center;">One</p></li><li><p style="text-align: center;">Two</p></li></ol>',
    );
    const quote = editorWith('<p>Before</p><blockquote><p>One<br>Two</p></blockquote>');
    quote.commands.setTextSelection(placeOf(quote, 'Two'));
    toggleListByLines(quote, 'bulletList');
    expect(htmlOf(quote)).toBe(
      '<p>Before</p><blockquote><ul><li><p>One</p></li><li><p>Two</p></li></ul></blockquote>',
    );
  });

  it('takes in every block when everything is selected, and keeps everything selected', () => {
    const editor = editorWith('<p>Intro</p><p>One<br>Two</p>');
    editor.commands.selectAll();
    toggleListByLines(editor, 'bulletList');
    expect(htmlOf(editor)).toBe(
      '<ul><li><p>Intro</p></li><li><p>One</p></li><li><p>Two</p></li></ul>',
    );
    const { from, to } = editor.state.selection;
    expect([from, to]).toEqual([0, editor.state.doc.content.size]);
  });

  it('never splits an item that’s already in a list: off, or to the other kind', () => {
    const editor = editorWith('<ul><li><p>One<br>Two</p></li></ul>');
    editor.commands.setTextSelection(placeOf(editor, 'One'));
    toggleListByLines(editor, 'orderedList');
    expect(htmlOf(editor)).toBe('<ol><li><p>One<br>Two</p></li></ol>');
    toggleListByLines(editor, 'orderedList');
    expect(htmlOf(editor)).toBe('<p>One<br>Two</p>');
  });

  it('is undone in one go', () => {
    const editor = editorWith('<p>One<br>Two</p>');
    editor.commands.setTextSelection(placeOf(editor, 'Two'));
    toggleListByLines(editor, 'bulletList');
    editor.commands.undo();
    expect(htmlOf(editor)).toBe('<p>One<br>Two</p>');
  });

  it('does the same from the keyboard (Ctrl+Shift+8 and Ctrl+Shift+7)', () => {
    const editor = editorWith('<p>One<br>Two</p>');
    editor.commands.setTextSelection(placeOf(editor, 'One'));
    const press = (key: string, keyCode: number) => {
      const event = new KeyboardEvent('keydown', {
        key,
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      // What the shortcut is matched on with Shift held
      Object.defineProperty(event, 'keyCode', { value: keyCode });
      editor.view.dom.dispatchEvent(event);
    };
    press('*', 56);
    expect(htmlOf(editor)).toBe('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    press('&', 55);
    expect(htmlOf(editor)).toBe('<ol><li><p>One</p></li><li><p>Two</p></li></ol>');
  });

  it.each(['page', 'email', 'post'] as const)(
    'is exactly the old toggle where there are no line breaks (%s)',
    (kind) => {
      const content = '<p>Intro</p><p>Second</p><blockquote><p>Quote</p></blockquote>';
      for (const list of ['bulletList', 'orderedList'] as const) {
        const ours = editorWith(content, kind);
        const old = editorWith(content, kind);
        for (const editor of [ours, old]) {
          editor.commands.setTextSelection({
            from: placeOf(editor, 'Intro', 2),
            to: placeOf(editor, 'Second', 3),
          });
        }
        toggleListByLines(ours, list);
        const chain = old.chain().focus();
        (list === 'bulletList' ? chain.toggleBulletList() : chain.toggleOrderedList()).run();
        expect(ours.getHTML()).toBe(old.getHTML());
        expect(ours.state.selection.eq(old.state.selection)).toBe(true);
      }
    },
  );
});
