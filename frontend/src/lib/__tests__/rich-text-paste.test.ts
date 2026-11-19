/**
 * @jest-environment node
 *
 * The test parses with its own JSDOM, which needs Node's TextEncoder: the
 * jsdom environment has none ("TextEncoder is not defined", CI 18 Nov 2026).
 *
 * A paste into the rich text editor keeps the author's structure and loses
 * what came along with it (18 Nov 2026): other sources' colours, Word's
 * text bullets, heading levels a page doesn't keep.
 */
import { JSDOM } from 'jsdom';
import { cleanPastedHtml, normalisePageHeadings, plainTextListsHtml } from '../rich-text-paste';

const parse = (html: string) => new JSDOM(html).window.document;
const page = { pageHeadings: true };
const clean = (html: string, opts = page) => cleanPastedHtml(html, opts, parse);

describe('cleanPastedHtml', () => {
  it("drops pasted colours, keeping the text's other formatting", () => {
    expect(
      clean(
        '<p><span style="color: rgb(255, 255, 255); font-weight: 700">Apply now</span> <span style="color:#000000">today</span></p>',
      ),
    ).toBe('<p><span style="font-weight: 700;">Apply now</span> <span>today</span></p>');
    expect(clean('<p style="text-align: center; background-color: yellow">Hi</p>')).toBe(
      '<p style="text-align: center;">Hi</p>',
    );
  });

  it("unwraps another page's highlight", () => {
    expect(clean('<p>Find <mark>React</mark> jobs</p>')).toBe('<p>Find React jobs</p>');
  });

  it("leaves a copy from the editor itself as it is, the author's own colours too", () => {
    const own =
      '<p data-pm-slice="1 1 []"><span style="color: #dc2626">Urgent</span> <mark data-color="#fef08a">role</mark></p>';
    expect(clean(own)).toBe(own);
  });

  it("turns Word's bullet paragraphs into a list, nested by Word's level", () => {
    const word = [
      `<p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span>Sales targets<o:p></o:p></p>`,
      `<p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><span style='font-family:"Courier New"'><span style='mso-list:Ignore'>o<span>&nbsp;&nbsp; </span></span></span>Monthly</p>`,
      `<p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span>&nbsp; </span></span></span>Dealer visits</p>`,
      `<p class=MsoNormal>Apply by Friday</p>`,
    ].join('\n');
    const out = clean(word).replace(/<span[^>]*><\/span>|<o:p><\/o:p>/g, '');
    expect(out).toContain(
      '<ul><li>Sales targets<ul><li>Monthly</li></ul></li><li>Dealer visits</li></ul>',
    );
    expect(out).toContain('<p class="MsoNormal">Apply by Friday</p>');
    expect(out).not.toContain('·');
  });

  it("turns Word's numbered paragraphs into a numbered list", () => {
    const word = [
      `<p style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.<span>&nbsp; </span></span>Graduate</p>`,
      `<p style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>2.<span>&nbsp; </span></span>Two years in sales</p>`,
    ].join('');
    expect(clean(word)).toBe('<ol><li>Graduate</li><li>Two years in sales</li></ol>');
  });

  it("brings headings to a page's levels, but not an email's", () => {
    expect(clean('<h1>About us</h1><h5>Perks</h5><h6>Note</h6><h3>Role</h3>')).toBe(
      '<h2>About us</h2><h4>Perks</h4><h4>Note</h4><h3>Role</h3>',
    );
    expect(clean('<h1>Welcome</h1>', { pageHeadings: false })).toBe('<h1>Welcome</h1>');
  });
});

describe('normalisePageHeadings', () => {
  it('maps h1 to h2 and h5–h6 to h4, attributes kept', () => {
    expect(normalisePageHeadings('<h1 style="text-align: center">A</h1><h6>B</h6><hr>')).toBe(
      '<h2 style="text-align: center">A</h2><h4>B</h4><hr>',
    );
  });
});

describe('plainTextListsHtml', () => {
  it('makes a run of bullet or numbered lines a list', () => {
    expect(
      plainTextListsHtml('Duties:\n• Visit dealers\n• Hit targets\n\n1. Graduate\n2) Hindi'),
    ).toBe(
      '<p>Duties:</p><ul><li><p>Visit dealers</p></li><li><p>Hit targets</p></li></ul>' +
        '<ol><li><p>Graduate</p></li><li><p>Hindi</p></li></ol>',
    );
  });

  it('leaves a single such line a paragraph, and text with no list to the editor', () => {
    expect(plainTextListsHtml('- just one\nthen text')).toBeNull();
    expect(plainTextListsHtml('Plain text\nover two lines')).toBeNull();
    expect(plainTextListsHtml('* a <b>\n* b & c')).toBe(
      '<ul><li><p>a &lt;b&gt;</p></li><li><p>b &amp; c</p></li></ul>',
    );
  });
});
