/**
 * Text as people read it (docs/community-feed/PLAN.md D2, D9).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Text pasted from other apps often draws its letters and digits with other
 * characters ("𝗖𝗮𝗹𝗹 𝟵𝟴𝟳𝟲𝟱 𝟰𝟯𝟮𝟭𝟬", "⑨⑧⑦", "ᴘᴀʏ ₹500", keycap emoji), or has
 * invisible ones inside a number. People read it as usual, but a pattern
 * doesn't. So whatever looks for contact details, fees or ID requests reads
 * it through here first (`asRead`).
 *
 * Screen readers and search can't read fancy letters either, so plain fields,
 * titles, hashtags and search words get ordinary ones (`plainLetters`). A
 * post's formatted text still shows them as they were pasted.
 */

type Range = readonly [from: number, to: number];

/** Ranges of characters, for inside a pattern's [ ] */
const inClass = (ranges: readonly Range[]): string =>
  ranges.map(([from, to]) => `\\u{${from.toString(16)}}-\\u{${to.toString(16)}}`).join('');

/** Small capitals, and the letters they stand for: Unicode doesn't say */
const SMALL_CAPS = 'ᴀʙᴄᴅᴇꜰғɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ';
const SMALL_CAPS_ARE = 'abcdeffghijklmnopqrstuvwyz';

/** Where letters in dark circles and dark boxes start, A to Z: it doesn't say for these either */
const DARK_LETTERS = [0x1f150, 0x1f170];

const FANCY = `[${SMALL_CAPS}${inClass([
  // The mathematical letters and digits, then the few of them that are elsewhere
  [0x1d400, 0x1d7ff],
  [0x2102, 0x2102],
  [0x210a, 0x2113],
  [0x2115, 0x2115],
  [0x2119, 0x211d],
  [0x2124, 0x2124],
  [0x2128, 0x2128],
  [0x212c, 0x212d],
  [0x212f, 0x2131],
  [0x2133, 0x2134],
  // In circles and boxes
  [0x24b6, 0x24e9],
  [0x1f130, 0x1f149],
  ...DARK_LETTERS.map((start): Range => [start, start + 25]),
  // Small and full-width
  [0xfe50, 0xfe6b],
  [0xff01, 0xff5e],
])}]`;

/** A letter drawn as an emoji, such as the parking sign, stays one */
const FANCY_LETTERS = new RegExp(`${FANCY}(?!\\u{fe0f})`, 'gu');

function plainLetter(ch: string): string {
  const small = SMALL_CAPS.indexOf(ch);
  if (small !== -1) return SMALL_CAPS_ARE[small];
  const plain = ch.normalize('NFKC');
  if (plain !== ch) return plain;
  const code = ch.codePointAt(0) ?? 0;
  const start = DARK_LETTERS.find((s) => code >= s && code < s + 26);
  return start === undefined ? ch : String.fromCharCode(65 + code - start);
}

/** "Fancy" letters and digits as ordinary ones; everything else stays. */
export const plainLetters = (text: string): string => text.replace(FANCY_LETTERS, plainLetter);

/** Digits that follow on from each other: where they start, what the first is, and how many */
const DIGITS: ReadonlyArray<readonly [start: number, first: number, count: number]> = [
  // Arabic, Persian and Urdu, Devanagari, Bengali, Gurmukhi, Gujarati, Odia,
  // Tamil, Telugu, Kannada and Malayalam
  ...[0x0660, 0x06f0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66].map(
    (start) => [start, 0, 10] as const
  ),
  // In dark and double circles
  [0x24eb, 11, 10],
  [0x24f5, 1, 10],
  [0x24ff, 0, 1],
  [0x2776, 1, 10],
  [0x2780, 1, 10],
  [0x278a, 1, 10],
];

const UNUSUAL = new RegExp(
  [
    // Every dash but "-", and the minus sign
    '(?<dash>(?!-)\\p{Pd}|\\u{2212})',
    // What can't be seen, and marks on the character before (a keycap, or a line through it)
    '(?<mark>\\p{Cf}|[\\u{300}-\\u{36f}\\u{20dd}-\\u{20e3}\\u{fe00}-\\u{fe0f}])',
    `(?<digit>[${inClass(DIGITS.map(([start, , count]): Range => [start, start + count - 1]))}])`,
    // Numbers in circles and brackets too
    `(?<fancy>${FANCY}|[${inClass([
      [0x2460, 0x24b5],
      [0x24ea, 0x24ea],
    ])}])`,
  ].join('|'),
  'gu'
);

function readsAs(ch: string, kind: Partial<Record<string, string>>): string {
  if (kind.mark) return '';
  if (kind.dash) return '-';
  if (kind.fancy) return plainLetter(ch);
  const code = ch.codePointAt(0) ?? 0;
  const run = DIGITS.find(([start, , count]) => code >= start && code < start + count);
  return run ? String(run[1] + code - run[0]) : ch;
}

export interface AsRead {
  text: string;
  /** Where part of it is in the original. A character that reads as several counts whole. */
  place: (from: number, to: number) => { index: number; end: number };
}

/**
 * A text as people read it: plain letters and digits, "-" for every dash,
 * and nothing that can't be seen.
 */
export function asRead(original: string): AsRead {
  let text = '';
  /** Where each of its characters starts in the original */
  const starts: number[] = [];
  let done = 0;
  const keepTo = (end: number) => {
    text += original.slice(done, end);
    for (; done < end; done += 1) starts.push(done);
  };
  for (const { 0: ch, index, groups } of original.matchAll(UNUSUAL)) {
    keepTo(index);
    const plain = readsAs(ch, groups ?? {});
    text += plain;
    for (let i = 0; i < plain.length; i += 1) starts.push(index);
    done = index + ch.length;
  }
  if (done === 0) return { text: original, place: (index, end) => ({ index, end }) };
  keepTo(original.length);
  return {
    text,
    place: (from, to) => {
      let next = to;
      while (next < starts.length && starts[next] === starts[to - 1]) next += 1;
      return { index: starts[from], end: starts[next] ?? original.length };
    },
  };
}

/** `asRead`, when only the text is needed */
export const plainText = (text: string): string => asRead(text).text;
