/**
 * Text as people read it (PLAN.md D2, D9): fancy letters, digits in any
 * script and invisible characters can't hide anything from the checks.
 */
import { asRead, plainLetters, plainText } from '../plain-text';
import { char, fancy, keycaps } from './fancy';

describe('text as it’s read', () => {
  it.each([
    ['a fancy font', fancy('Call 98765 Now'), 'Call 98765 Now'],
    // Its "h" is kept somewhere else in Unicode
    ['mathematical italics', char(0x210e, 0x1d456), 'hi'],
    ['small capitals', 'ᴘᴀʏ ғᴇᴇ', 'pay fee'],
    ['full-width', char(0xff21, 0xff20, 0xff11), 'A@1'],
    ['circles', char(0x24bd, 0x24d8, 0x2460, 0x2469, 0x24ea), 'Hi1100'],
    ['dark circles and boxes', char(0x1f157, 0x1f178, 0x2778, 0x24ff), 'HI30'],
    ['keycap emoji', keycaps('907'), '907'],
    ['Hindi, Tamil and Urdu digits', '९८ ௭ ۵', '98 7 5'],
    ['dashes', char(0x2010, 0x2011, 0x2013, 0x2014, 0x2212, 0xff0d), '------'],
    ['invisible characters', `a${char(0x200b)}b${char(0x00ad)}c${char(0x202a)}d`, 'abcd'],
    ['a line through it', `5${char(0x336)}0${char(0x336)}`, '50'],
  ])('reads %s', (_name, typed, plain) => {
    expect(plainText(typed)).toBe(plain);
  });

  it('leaves everything else as it is', () => {
    const text = 'सेल्स के लिए 5 लोग, ₹25,000 – no: ₹25,000! 📢 C++ & .NET';
    expect(plainText(text)).toBe(text.replace('–', '-'));
    expect(plainText('')).toBe('');
  });

  it('knows where each part was', () => {
    const typed = `a${char(0x200b)}b${char(0x2469)}c`;
    const { text, place } = asRead(typed);
    expect(text).toBe('ab10c');
    const at = (from: number, to: number) => {
      const { index, end } = place(from, to);
      return typed.slice(index, end);
    };
    expect(at(1, 2)).toBe('b');
    // "⑩" reads as two characters, and neither half stays behind
    expect(at(2, 3)).toBe(char(0x2469));
    expect(at(3, 4)).toBe(char(0x2469));
    expect(at(4, 5)).toBe('c');
    expect(at(0, 5)).toBe(typed);
    // With nothing to change, they're the same places
    expect(asRead('abc').place(1, 2)).toEqual({ index: 1, end: 2 });
  });
});

describe('plain letters for fields, titles and search', () => {
  it('changes only fancy letters and digits', () => {
    expect(plainLetters(`${fancy('Sales')} ʜɪʀɪɴɢ ${char(0x1f177)}iring`)).toBe(
      'Sales hiring Hiring'
    );
    const kept = `९ – ${char(0x2460)} क्ष${char(0x200d)} ${keycaps('1')}`;
    expect(plainLetters(kept)).toBe(kept);
  });

  it('leaves emoji made from letters', () => {
    const parking = char(0x1f17f, 0xfe0f);
    expect(plainLetters(`${parking} Parking`)).toBe(`${parking} Parking`);
  });
});
