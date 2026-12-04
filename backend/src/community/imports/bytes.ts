import { IMPORT_LIMITS, UnreadableFile } from './sources';

/** What a file's bytes are: text in some encoding, or a compressed file (PLAN.md 6.7). */

const starts = (bytes: Buffer, ...with_: number[]): boolean =>
  with_.every((b, i) => bytes[i] === b);

export const isZip = (bytes: Buffer): boolean => starts(bytes, 0x50, 0x4b, 0x03, 0x04);
export const isPdf = (bytes: Buffer): boolean =>
  bytes.subarray(0, 1024).includes(Buffer.from('%PDF-'));
/** An older Office file, or a newer one with a password */
export const isOldOffice = (bytes: Buffer): boolean => starts(bytes, 0xd0, 0xcf, 0x11, 0xe0);

/**
 * A text file's text. Most are UTF-8. Excel also saves UTF-16 ("Unicode
 * Text") and the older Windows encoding, where anything goes.
 */
export function decodeText(bytes: Buffer): string {
  const text = (encoding: string, from = 0) =>
    new TextDecoder(encoding).decode(bytes.subarray(from));
  let found: string;
  if (starts(bytes, 0xef, 0xbb, 0xbf)) found = text('utf-8', 3);
  else if (starts(bytes, 0xff, 0xfe)) found = text('utf-16le', 2);
  else if (starts(bytes, 0xfe, 0xff)) found = text('utf-16be', 2);
  else {
    // UTF-16 without its mark: in plain letters, every second byte is 0
    const sample = bytes.subarray(0, 1000);
    let even = 0;
    let odd = 0;
    sample.forEach((b, i) => {
      if (b !== 0) return;
      if (i % 2 === 0) even += 1;
      else odd += 1;
    });
    const many = sample.length / 4;
    if (odd > many && even < many / 4) found = text('utf-16le');
    else if (even > many && odd < many / 4) found = text('utf-16be');
    else {
      try {
        found = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        found = text('windows-1252');
      }
    }
  }
  if (found.includes(String.fromCharCode(0))) {
    throw new UnreadableFile('This isn’t a text file. Check it opens, then save it again.');
  }
  return found.replace(/\r\n?/g, '\n');
}

const END = 0x06054b50;
const ENTRY = 0x02014b50;
const END_SIZE = 22;
const LONGEST_COMMENT = 0xffff;

/**
 * Stop at a compressed file that would open into something huge: a small
 * one can be made to fill a server's memory. This reads its list of parts,
 * and opens nothing.
 */
export function assertOpens(zip: Buffer): void {
  const broken = () =>
    new UnreadableFile('This file is damaged. Open it, save it again, then add the new copy.');
  let end = -1;
  const last = Math.max(0, zip.length - END_SIZE - LONGEST_COMMENT);
  for (let at = zip.length - END_SIZE; at >= last; at -= 1) {
    if (zip.readUInt32LE(at) === END) {
      end = at;
      break;
    }
  }
  if (end === -1) throw broken();

  const parts = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  let opened = 0;
  for (let i = 0; i < parts; i += 1) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== ENTRY) throw broken();
    opened += zip.readUInt32LE(at + 24);
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  if (parts > IMPORT_LIMITS.openedParts || opened > IMPORT_LIMITS.openedBytes) {
    throw new UnreadableFile(
      'This file is too large once it’s opened. Split it into smaller files, and add each one.'
    );
  }
}
