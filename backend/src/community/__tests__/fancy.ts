/** Letters and digits in a "fancy font" (mathematical bold), as many pasted posts have them */
export const fancy = (text: string): string =>
  [...text]
    .map((ch) => {
      const code = ch.charCodeAt(0);
      if (/[A-Z]/.test(ch)) return String.fromCodePoint(0x1d5d4 + code - 65);
      if (/[a-z]/.test(ch)) return String.fromCodePoint(0x1d5ee + code - 97);
      return /\d/.test(ch) ? String.fromCodePoint(0x1d7ec + Number(ch)) : ch;
    })
    .join('');

/** Characters that can't be seen, or are easy to mistake, by their codes */
export const char = (...codes: number[]): string => String.fromCodePoint(...codes);

/** Digits as keycap emoji */
export const keycaps = (digits: string): string =>
  [...digits].map((digit) => digit + char(0xfe0f, 0x20e3)).join('');
