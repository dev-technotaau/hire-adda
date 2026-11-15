/**
 * Tests for formatting inside WhatsApp Flows (src/lib/flow-markdown.ts): Meta's
 * markdown for Flows, where * is italic and ** bold, so neither may undo the
 * other, and lists and headings are set line by line.
 */

import {
  TABLE_TEMPLATE,
  hasFlowMarkdown,
  insertBlock,
  insertLink,
  toggleEmphasis,
  toggleLines,
  toggleStrike,
  versionAtLeast,
} from './flow-markdown';

describe('toggleEmphasis', () => {
  it('makes a selection bold, then bold and italic', () => {
    const bold = toggleEmphasis('a word here', 2, 6, 'bold');
    expect(bold.value).toBe('a **word** here');
    expect(bold.value.slice(bold.selectionStart, bold.selectionEnd)).toBe('word');
    const both = toggleEmphasis(bold.value, bold.selectionStart, bold.selectionEnd, 'italic');
    expect(both.value).toBe('a ***word*** here');
  });

  it('takes one off and leaves the other', () => {
    const v = 'a ***word*** here';
    const s = v.indexOf('word');
    expect(toggleEmphasis(v, s, s + 4, 'bold').value).toBe('a *word* here');
    expect(toggleEmphasis(v, s, s + 4, 'italic').value).toBe('a **word** here');
    expect(toggleEmphasis('a *word* here', 3, 7, 'italic').value).toBe('a word here');
  });

  it('reads a selection that takes in its own stars', () => {
    expect(toggleEmphasis('a **word** here', 2, 10, 'bold').value).toBe('a word here');
  });
});

describe('toggleStrike', () => {
  it('puts ~~ round the selection and takes it off again', () => {
    const on = toggleStrike('old price', 0, 3);
    expect(on.value).toBe('~~old~~ price');
    expect(toggleStrike(on.value, on.selectionStart, on.selectionEnd).value).toBe('old price');
  });
});

describe('toggleLines', () => {
  it('bullets every line, turns the bullets into numbers, and takes them off', () => {
    const text = 'Apples\nPears';
    const bullets = toggleLines(text, 0, text.length, 'bullet');
    expect(bullets.value).toBe('+ Apples\n+ Pears');
    const numbers = toggleLines(bullets.value, 0, bullets.value.length, 'number');
    expect(numbers.value).toBe('1. Apples\n2. Pears');
    expect(toggleLines(numbers.value, 0, numbers.value.length, 'number').value).toBe(
      'Apples\nPears',
    );
  });

  it('starts a list in an empty box, and sets headings in a rich text block', () => {
    expect(toggleLines('', 0, 0, 'bullet')).toEqual({
      value: '+ ',
      selectionStart: 2,
      selectionEnd: 2,
    });
    expect(toggleLines('Terms', 0, 0, 'heading').value).toBe('# Terms');
    expect(toggleLines('# Terms', 0, 0, 'subheading').value).toBe('## Terms');
  });
});

describe('insertLink and insertBlock', () => {
  it('links the selection to the address given', () => {
    expect(insertLink('Read the terms', 9, 14, 'https://ex.com/terms').value).toBe(
      'Read the [terms](https://ex.com/terms)',
    );
  });

  it('puts a table on lines of its own, selected', () => {
    const r = insertBlock('Prices', 6, 6, TABLE_TEMPLATE);
    expect(r.value).toBe(`Prices\n\n${TABLE_TEMPLATE}`);
    expect(r.value.slice(r.selectionStart, r.selectionEnd)).toBe(TABLE_TEMPLATE);
  });
});

describe('hasFlowMarkdown and versionAtLeast', () => {
  it('tells formatted text from plain text with stars in it', () => {
    expect(hasFlowMarkdown('A **bold** claim')).toBe(true);
    expect(hasFlowMarkdown('+ one\n+ two')).toBe(true);
    expect(hasFlowMarkdown('[terms](https://ex.com)')).toBe(true);
    expect(hasFlowMarkdown('5 * 3 = 15')).toBe(false);
  });

  it('compares Flow JSON versions by number', () => {
    expect(versionAtLeast('7.0', 6, 3)).toBe(true);
    expect(versionAtLeast('6.2', 6, 3)).toBe(false);
    expect(versionAtLeast('5.1', 5, 1)).toBe(true);
    expect(versionAtLeast('x', 5, 1)).toBe(false);
  });
});
