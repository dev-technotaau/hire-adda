import { cutText, savable, savableJson } from '../savable';

const smile = String.fromCodePoint(0x1f600);
const empty = String.fromCharCode(0);

describe('text that can be saved', () => {
  it('keeps whole emoji, and text in any script', () => {
    for (const text of [`Hiring ${smile}${smile} now`, 'नोएडा में भर्ती', '👩🏽‍💻 🇮🇳', 'a\n\tb']) {
      expect(savable(text)).toBe(text);
    }
  });

  it('takes out half an emoji and the null character', () => {
    expect(savable(smile[0])).toBe('');
    expect(savable(`a${smile[1]}b${empty}c`)).toBe('abc');
  });

  it('never cuts a text in the middle of an emoji', () => {
    const text = `ab${smile}cd`;
    expect(cutText(text, 3)).toBe('ab');
    expect(cutText(text, 4)).toBe(`ab${smile}`);
    expect(cutText(text, 100)).toBe(text);
  });

  it('cleans every text in a value, however deep, and nothing else', () => {
    expect(
      savableJson({ rows: [[`a${empty}`, smile[0], smile]], count: 2, on: true, none: null })
    ).toEqual({ rows: [['a', '', smile]], count: 2, on: true, none: null });
  });
});
