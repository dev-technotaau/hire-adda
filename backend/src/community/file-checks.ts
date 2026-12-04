import zlib from 'zlib';
import { promisify } from 'util';
import { decodeEntities } from '../ingest/pipeline/text';

/**
 * What an uploaded file really is, read from its bytes, and whether it's
 * safe to pass on (PLAN.md 7.4, 8).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The browser's file type and the file's name are never trusted. This isn't
 * a virus scan. It makes sure a file is what it claims to be and works on
 * people's phones, and refuses the features that make files dangerous:
 * macros, scripts in PDFs, files inside files, and password protection
 * (which nothing here could look inside).
 *
 * Large files are read a piece at a time (`RangeReader`), never whole.
 */

export type FileCheck =
  | {
      ok: true;
      mimeType: string;
      ext: string;
      width?: number;
      height?: number;
      durationMs?: number;
      pages?: number;
    }
  | { ok: false; message: string };

const refuse = (message: string): FileCheck => ({ ok: false, message });

/** Reads a stored file a piece at a time. */
export interface RangeReader {
  size: number;
  read(start: number, length: number): Promise<Buffer>;
}

const startsWith = (buf: Buffer, bytes: number[], offset = 0): boolean =>
  buf.length >= offset + bytes.length && bytes.every((b, i) => buf[offset + i] === b);

const ascii = (buf: Buffer, start: number, end: number): string =>
  buf.toString('latin1', start, Math.min(end, buf.length));

// ── Pictures ──────────────────────────────────────────────────────────

export type ImageType = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif' | 'heic';

const AVIF_BRANDS = new Set(['avif', 'avis']);
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/** What a picture is, or null when it isn't one of these. */
export function imageType(buf: Buffer): ImageType | null {
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a$/.test(ascii(buf, 0, 6))) return 'gif';
  if (ascii(buf, 4, 8) === 'ftyp') {
    // The main brand, then the others it's compatible with
    const end = Math.min(buf.length >= 4 ? buf.readUInt32BE(0) : 0, 64);
    const brands = [ascii(buf, 8, 12)];
    for (let at = 16; at + 4 <= end; at += 4) brands.push(ascii(buf, at, at + 4));
    if (brands.some((b) => AVIF_BRANDS.has(b))) return 'avif';
    if (brands.some((b) => HEIC_BRANDS.has(b))) return 'heic';
  }
  return null;
}

export interface CleanGif {
  data: Buffer;
  width: number;
  height: number;
  frames: number;
  durationMs: number;
}

/** The extensions that make a GIF repeat; everything else in one is dropped */
const LOOPING = new Set(['NETSCAPE2.0', 'ANIMEXTS1.0']);

/**
 * A GIF with only its picture: its comments, hidden details and anything
 * added after its end are left out. Null when it isn't a complete GIF. The
 * frames aren't decoded, so this is quick however large they are.
 */
export function cleanGif(buf: Buffer): CleanGif | null {
  try {
    if (imageType(buf) !== 'gif' || buf.length < 14) return null;
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    if (width === 0 || height === 0) return null;
    const colours = (packed: number) => (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
    let at = 13 + colours(buf[10]);
    const kept: Buffer[] = [buf.subarray(0, at)];
    let frames = 0;
    let hundredths = 0;

    /** Past a chain of data blocks, each with its length first */
    const pastBlocks = (from: number): number => {
      let i = from;
      for (;;) {
        if (i >= buf.length) throw new RangeError('cut short');
        const length = buf[i];
        i += 1 + length;
        if (length === 0) return i;
      }
    };

    while (at < buf.length) {
      const kind = buf[at];
      if (kind === 0x3b) {
        if (frames === 0) return null;
        kept.push(Buffer.from([0x3b]));
        return { data: Buffer.concat(kept), width, height, frames, durationMs: hundredths * 10 };
      }
      if (kind === 0x2c) {
        // A frame: its place and size, its colours, then its data
        if (at + 10 > buf.length) return null;
        const end = pastBlocks(at + 10 + colours(buf[at + 9]) + 1);
        if (end > buf.length) return null;
        kept.push(buf.subarray(at, end));
        frames += 1;
        at = end;
      } else if (kind === 0x21) {
        const label = buf[at + 1];
        const end = pastBlocks(at + 2);
        if (end > buf.length) return null;
        const timing = label === 0xf9;
        if (timing) hundredths += buf.readUInt16LE(at + 4);
        if (timing || (label === 0xff && LOOPING.has(ascii(buf, at + 3, at + 14)))) {
          kept.push(buf.subarray(at, end));
        }
        at = end;
      } else {
        return null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

// ── MP4 and M4A ───────────────────────────────────────────────────────

interface Box {
  type: string;
  /** Where its contents start and end */
  start: number;
  end: number;
}

/** The boxes inside part of a buffer. */
function boxes(buf: Buffer, start: number, end: number): Box[] {
  const found: Box[] = [];
  let at = start;
  while (at + 8 <= end && found.length < 500) {
    let size = buf.readUInt32BE(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) break;
      size = Number(buf.readBigUInt64BE(at + 8));
      header = 16;
    } else if (size === 0) size = end - at;
    if (size < header || at + size > end) break;
    found.push({ type: ascii(buf, at + 4, at + 8), start: at + header, end: at + size });
    at += size;
  }
  return found;
}

const inside = (buf: Buffer, parent: Box | undefined, type: string): Box | undefined =>
  parent && boxes(buf, parent.start, parent.end).find((b) => b.type === type);

interface Track {
  kind: 'video' | 'audio' | 'other';
  codec: string;
  width: number;
  height: number;
}

interface Mp4 {
  tracks: Track[];
  durationMs: number | null;
}

const MAX_MOOV = 12 * 1024 * 1024;

/** An MP4's tracks and length: its description can be at the start or the end of the file. */
export async function readMp4(file: RangeReader): Promise<Mp4 | null> {
  let at = 0;
  for (let i = 0; i < 100 && at + 8 <= file.size; i++) {
    const head = await file.read(at, 16);
    if (head.length < 8) return null;
    let size = head.readUInt32BE(0);
    let header = 8;
    if (size === 1 && head.length === 16) {
      size = Number(head.readBigUInt64BE(8));
      header = 16;
    } else if (size === 0) size = file.size - at;
    if (size < header) return null;
    if (ascii(head, 4, 8) === 'moov') {
      if (size > MAX_MOOV || at + size > file.size) return null;
      return describeMp4(await file.read(at + header, size - header));
    }
    at += size;
  }
  return null;
}

function describeMp4(buf: Buffer): Mp4 | null {
  try {
    const top = boxes(buf, 0, buf.length);
    const header = top.find((b) => b.type === 'mvhd');
    let durationMs: number | null = null;
    if (header) {
      const long = buf[header.start] === 1;
      const scale = buf.readUInt32BE(header.start + (long ? 20 : 12));
      const length = long
        ? Number(buf.readBigUInt64BE(header.start + 24))
        : buf.readUInt32BE(header.start + 16);
      // A file that was being streamed doesn't say how long it is
      const unknown = !long && length === 0xffffffff;
      if (scale > 0 && length > 0 && !unknown) durationMs = Math.round((length / scale) * 1000);
    }

    const tracks = top
      .filter((b) => b.type === 'trak')
      .map((trak): Track => {
        const media = inside(buf, trak, 'mdia');
        const handler = inside(buf, media, 'hdlr');
        const type = handler ? ascii(buf, handler.start + 8, handler.start + 12) : '';
        const samples = inside(buf, inside(buf, inside(buf, media, 'minf'), 'stbl'), 'stsd');
        const codec = samples ? ascii(buf, samples.start + 12, samples.start + 16) : '';
        const about = inside(buf, trak, 'tkhd');
        let width = 0;
        let height = 0;
        if (about && about.end - about.start >= 84) {
          width = buf.readUInt32BE(about.end - 8) / 65536;
          height = buf.readUInt32BE(about.end - 4) / 65536;
          // Filmed on its side: shown turned, so its sides swap
          const matrix = about.end - 44;
          if (buf.readInt32BE(matrix) === 0 && buf.readInt32BE(matrix + 16) === 0) {
            [width, height] = [height, width];
          }
        }
        return {
          kind: type === 'vide' ? 'video' : type === 'soun' ? 'audio' : 'other',
          codec,
          width: Math.round(width),
          height: Math.round(height),
        };
      });
    return { tracks, durationMs };
  } catch {
    return null;
  }
}

const CONVERT =
  'Open it in any free video editor, such as HandBrake, save it as an MP4 (H.264), and add it again.';

const MP4_SOUND = new Set(['mp4a', '.mp3']);

/** A video people's phones can play: an MP4 (H.264) or a WebM (VP8 or VP9). */
export async function checkVideo(file: RangeReader): Promise<FileCheck> {
  const head = await file.read(0, 65_536);
  if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) {
    const text = head.toString('latin1');
    if (!text.includes('webm')) {
      return refuse(`This video is an MKV, which phones can’t play. ${CONVERT}`);
    }
    if (text.includes('V_AV1')) return refuse(`Many phones can’t play this video. ${CONVERT}`);
    if (!/V_VP[89]/.test(text)) return refuse(`This video couldn’t be read. ${CONVERT}`);
    return { ok: true, mimeType: 'video/webm', ext: '.webm' };
  }
  if (ascii(head, 4, 8) !== 'ftyp') return refuse('Add the video as an MP4 or WebM file.');
  const info = await readMp4(file);
  const video = info?.tracks.find((t) => t.kind === 'video');
  if (!info || !video) return refuse(`This video couldn’t be read. ${CONVERT}`);
  if (video.codec !== 'avc1' && video.codec !== 'avc3') {
    const iphone = video.codec === 'hvc1' || video.codec === 'hev1';
    return refuse(
      iphone
        ? `Many phones can’t play this video (it’s HEVC, which iPhones use). ${CONVERT} On an iPhone, Settings › Camera › Formats › Most Compatible films in the right format from then on.`
        : `Many phones can’t play this video. ${CONVERT}`
    );
  }
  if (info.tracks.some((t) => t.kind === 'audio' && !MP4_SOUND.has(t.codec))) {
    return refuse(`Many phones can’t play this video’s sound. ${CONVERT}`);
  }
  return {
    ok: true,
    mimeType: 'video/mp4',
    ext: '.mp4',
    ...(video.width > 0 && video.height > 0 ? { width: video.width, height: video.height } : {}),
    ...(info.durationMs ? { durationMs: info.durationMs } : {}),
  };
}

/** Where an MP3's sound starts: after its tags, which can hold a large picture. */
async function mp3Start(file: RangeReader, head: Buffer): Promise<number> {
  if (ascii(head, 0, 3) !== 'ID3' || head.length < 10) return 0;
  const size = [6, 7, 8, 9].reduce((sum, i) => (sum << 7) | (head[i] & 0x7f), 0);
  return Math.min(10 + size, file.size);
}

/** An MP3 or M4A. The page turns other kinds into MP3 before they're uploaded. */
export async function checkAudio(file: RangeReader): Promise<FileCheck> {
  const other = refuse('Add the audio as an MP3 or M4A file.');
  const head = await file.read(0, 4_096);
  if (ascii(head, 4, 8) === 'ftyp') {
    const info = await readMp4(file);
    const sounds = info?.tracks.filter((t) => t.kind === 'audio') ?? [];
    if (!info || sounds.length === 0 || sounds.some((t) => !MP4_SOUND.has(t.codec))) return other;
    // An audio file can carry its cover as a still picture, but not a film
    if (info.tracks.some((t) => t.kind === 'video' && !/^(?:jpeg|png )$/.test(t.codec))) {
      return refuse('This is a video. Add it under Photos and videos.');
    }
    return {
      ok: true,
      mimeType: 'audio/mp4',
      ext: '.m4a',
      ...(info.durationMs ? { durationMs: info.durationMs } : {}),
    };
  }
  const start = await mp3Start(file, head);
  const sound = start === 0 ? head : await file.read(start, 4_096);
  // Some encoders leave empty space between the tags and the sound
  const at = sound.findIndex((b) => b !== 0);
  const [a, b, c] = at === -1 ? [0, 0, 0] : [sound[at], sound[at + 1], sound[at + 2]];
  const isMp3 =
    a === 0xff &&
    (b & 0xe0) === 0xe0 && // the start of a frame
    (b & 0x18) !== 0x08 && // a real MPEG version
    (b & 0x06) === 0x02 && // layer 3
    (c & 0xf0) !== 0xf0 &&
    (c & 0x0c) !== 0x0c;
  return isMp3 ? { ok: true, mimeType: 'audio/mpeg', ext: '.mp3' } : other;
}

// ── Documents ─────────────────────────────────────────────────────────

const inflate = promisify(zlib.inflate) as (buf: Buffer, opts: zlib.ZlibOptions) => Promise<Buffer>;

const MAX_OBJECT_STREAM = 20 * 1024 * 1024;
const MAX_OBJECT_STREAMS = 100 * 1024 * 1024;

/**
 * A PDF's structure as text, without its pictures, fonts and page contents.
 * Newer PDFs keep much of it compressed ("object streams"), so those are
 * opened: that's where scripts are usually hidden. `complete` is false when
 * one couldn't be.
 */
async function pdfStructure(buf: Buffer): Promise<{ text: string; complete: boolean }> {
  const text = buf.toString('latin1');
  const parts: string[] = [];
  let complete = true;
  let opened = 0;
  let at = 0;
  for (;;) {
    const mark = text.indexOf('stream', at);
    if (mark === -1) break;
    const after = text[mark + 6];
    const isStart = (after === '\r' || after === '\n') && text.slice(mark - 3, mark) !== 'end';
    if (!isStart) {
      parts.push(text.slice(at, mark + 6));
      at = mark + 6;
      continue;
    }
    const before = text.slice(Math.max(at, mark - 2_000), mark);
    const about = readable(before.slice(before.lastIndexOf(' obj') + 1));
    parts.push(text.slice(at, mark));
    const start = mark + (text.startsWith('\r\n', mark + 6) ? 8 : 7);
    // Readers go by its stated length, so a false "endstream" in the data hides nothing
    const stated = start + Number(/\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(about)?.[1] ?? NaN);
    const end = /^\s*endstream/.test(text.slice(stated || 0, (stated || 0) + 20))
      ? stated
      : text.indexOf('endstream', start);
    if (end === -1) break;
    if (/\/ObjStm\b/.test(about)) {
      try {
        const inner = await inflate(buf.subarray(start, end), {
          maxOutputLength: MAX_OBJECT_STREAM,
          // The line break before "endstream" isn't part of the data
          finishFlush: zlib.constants.Z_SYNC_FLUSH,
        });
        opened += inner.length;
        if (opened > MAX_OBJECT_STREAMS) return { text: parts.join('\n'), complete: false };
        parts.push(inner.toString('latin1'));
      } catch {
        // Compressed another way, encrypted, damaged or far too big
        complete = false;
      }
    }
    at = end;
  }
  parts.push(text.slice(at));
  return { text: parts.join('\n'), complete };
}

/** PDF names can spell letters as codes ("/J#61vaScript"). */
const readable = (text: string): string =>
  text.replace(/#([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** A PDF with nothing in it that runs, opens other programs, or can't be checked. */
export async function checkPdf(buf: Buffer): Promise<FileCheck> {
  if (!buf.subarray(0, 1_024).includes('%PDF-')) return refuse('This isn’t a PDF.');
  const structure = await pdfStructure(buf);
  const text = readable(structure.text);
  if (/\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(text)) {
    return refuse(
      'This PDF is password-protected. Save a copy without the password, and add that.'
    );
  }
  if (!structure.complete) {
    return refuse('This PDF couldn’t be checked. Open it, print it to a new PDF, and add that.');
  }
  if (/\/(?:JavaScript|JS|XFA)(?![A-Za-z])/.test(text)) {
    return refuse('This PDF has scripts in it. Open it, print it to a new PDF, and add that.');
  }
  if (/\/(?:Launch|EmbeddedFiles?|RichMedia)(?![A-Za-z])/.test(text)) {
    return refuse(
      'This PDF has other files in it, or opens other programs. Open it, print it to a new PDF, and add that.'
    );
  }
  const pages = text.match(/\/Type\s*\/Page(?![A-Za-z])/g)?.length ?? 0;
  return {
    ok: true,
    mimeType: 'application/pdf',
    ext: '.pdf',
    ...(pages > 0 ? { pages } : {}),
  };
}

export interface ZipItem {
  name: string;
  size: number;
  packed: number;
  method: number;
  offset: number;
  encrypted: boolean;
}

/** What a ZIP says it holds, without opening any of it. Null when it can't be read. */
export function listZip(buf: Buffer): ZipItem[] | null {
  try {
    let end = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
      if (buf.readUInt32LE(i) === 0x06054b50) {
        end = i;
        break;
      }
    }
    if (end === -1) return null;
    const count = buf.readUInt16LE(end + 10);
    let at = buf.readUInt32LE(end + 16);
    if (count === 0xffff || at === 0xffffffff) return null;
    const items: ZipItem[] = [];
    for (let i = 0; i < count; i++) {
      if (buf.readUInt32LE(at) !== 0x02014b50) return null;
      const nameLength = buf.readUInt16LE(at + 28);
      items.push({
        name: buf.toString('utf8', at + 46, at + 46 + nameLength),
        encrypted: (buf.readUInt16LE(at + 8) & 1) === 1,
        method: buf.readUInt16LE(at + 10),
        packed: buf.readUInt32LE(at + 20),
        size: buf.readUInt32LE(at + 24),
        offset: buf.readUInt32LE(at + 42),
      });
      at += 46 + nameLength + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    }
    return items;
  } catch {
    return null;
  }
}

/** One file from a ZIP, if it opens to no more than `max` bytes. */
export function readZipItem(buf: Buffer, item: ZipItem, max: number): Buffer | null {
  try {
    if (item.encrypted || item.size > max) return null;
    if (buf.readUInt32LE(item.offset) !== 0x04034b50) return null;
    const start =
      item.offset + 30 + buf.readUInt16LE(item.offset + 26) + buf.readUInt16LE(item.offset + 28);
    const data = buf.subarray(start, start + item.packed);
    // What the ZIP says can be false. A part that opens to more than that
    // isn't read, so thousands of them can't keep the server busy.
    if (item.method === 0) return data.length <= item.size ? data : null;
    return item.method === 8
      ? zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, item.size) })
      : null;
  } catch {
    return null;
  }
}

const OFFICE = {
  '.docx': {
    folder: 'word/',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.xlsx': {
    folder: 'xl/',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  '.pptx': {
    folder: 'ppt/',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
} as const;

/** What an Office file may open to in all, and how many parts it may have */
export const MAX_OFFICE_BYTES = 300 * 1024 * 1024;
const MAX_OFFICE_PARTS = 10_000;
const MAX_RELATIONS = 2 * 1024 * 1024;
/** One of Word's own texts, or one of Excel's links to other files */
const MAX_PART = 30 * 1024 * 1024;

/**
 * A part's XML as Office reads it. It can be in UTF-16, and comments and
 * the like can split its text up. Letters written as codes stay as they are.
 */
function partXml(data: Buffer): string {
  const [a, b] = data;
  const wide = (a === 0xff && b === 0xfe) || (a !== 0 && b === 0);
  const swapped = (a === 0xfe && b === 0xff) || (a === 0 && b !== 0);
  return new TextDecoder(wide ? 'utf-16le' : swapped ? 'utf-16be' : 'utf-8')
    .decode(data)
    .replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, text: string) =>
      text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    );
}

const FIELDS = /<(?:\w+:)?instrText\b[^>]*>([^<]*)|\b(?:\w+:)?instr\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * Whether any of Word's fields starts another program ("DDE"). Word puts
 * the pieces of a field back together, so they're joined here too.
 */
const startsProgram = (xml: string): boolean =>
  /DDE(?:AUTO)?[\s"]/i.test(
    [...xml.matchAll(FIELDS)]
      .map(([, piece, double, single]) => decodeEntities(piece ?? double ?? single ?? ''))
      .join('')
  );

/**
 * A Word, Excel or PowerPoint file with no macros, no password, no other
 * files inside, and nothing that loads from elsewhere or starts a program.
 */
export function checkOffice(buf: Buffer, ext: keyof typeof OFFICE): FileCheck {
  const { folder, mimeType } = OFFICE[ext];
  const damaged = refuse(
    'This file is damaged, or isn’t what its name says. Save it again, then add it.'
  );
  const items = listZip(buf);
  if (!items) return damaged;
  if (items.some((i) => i.encrypted)) {
    return refuse(
      'This file is password-protected. Save a copy without the password, and add that.'
    );
  }
  const tooLarge = refuse(
    'This file is too large once it’s opened. Save it with smaller pictures.'
  );
  const total = items.reduce((sum, i) => sum + i.size, 0);
  if (items.length > MAX_OFFICE_PARTS || total > MAX_OFFICE_BYTES) return tooLarge;
  const names = items.map((i) => i.name.toLowerCase());
  if (!names.includes('[content_types].xml') || !names.some((n) => n.startsWith(folder))) {
    return damaged;
  }
  const read = (item: ZipItem, max: number): string | null => {
    const data = readZipItem(buf, item, max);
    return data && partXml(data);
  };
  const types = items.find((i) => i.name.toLowerCase() === '[content_types].xml');
  const typesXml = types ? read(types, MAX_RELATIONS) : null;
  if (typesXml === null) return damaged;
  const typesText = decodeEntities(typesXml);
  if (
    names.some((n) => /vbaproject\.bin$|\/activex\/|\/macrosheets\//.test(n)) ||
    /macroEnabled|vbaProject/i.test(typesText)
  ) {
    return refuse(
      'This file has macros. Save a copy without them (as a normal file), and add that.'
    );
  }
  // An embedded object can be any file, even a program behind an icon that
  // people double-click. A chart's data is a normal Office file.
  if (names.some((n) => /\/embeddings\/[^/]+$/.test(n) && !/\.(?:docx|xlsx|pptx)$/.test(n))) {
    return refuse(
      'This file has another file inside it. Take that out, or save this one as a PDF, and add that.'
    );
  }
  const outside = refuse(
    'This file loads something from another place, or starts another program, when it’s opened. Save a copy without it, and add that.'
  );
  if (names.includes('xl/connections.xml')) return outside;
  for (const item of items) {
    const name = item.name.toLowerCase();
    const links = /^xl\/externallinks\/[^/]+\.xml$/.test(name);
    const words = /^word\/[^/]+\.xml$/.test(name);
    if (!links && !words) continue;
    if (item.size > MAX_PART) return tooLarge;
    const part = read(item, MAX_PART);
    if (part === null) return damaged;
    if (links ? /<(?:\w+:)?(?:ddeLink|oleLink)\b/i.test(part) : startsProgram(part)) return outside;
  }
  for (const item of items.filter((i) => i.name.toLowerCase().endsWith('.rels'))) {
    const relations = read(item, MAX_RELATIONS);
    if (relations === null) return damaged;
    const fetched = decodeEntities(relations)
      .split(/<(?:\w+:)?Relationship\s/)
      .some(
        (r) =>
          /TargetMode\s*=\s*["']External["']/i.test(r) &&
          /Type\s*=\s*["'][^"']*\/(?:attachedTemplate|oleObject|frame|externalLink(?:Path)?)["']/i.test(
            r
          )
      );
    if (fetched) return outside;
  }
  return { ok: true, mimeType, ext };
}

/** Whether bytes are text: UTF-8, UTF-16 with its mark, or an older Windows file. */
export function isText(buf: Buffer): boolean {
  if (startsWith(buf, [0xff, 0xfe]) || startsWith(buf, [0xfe, 0xff])) return true;
  const sample = buf.subarray(0, 65_536);
  let odd = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 0x20 && byte !== 0x09 && !(byte >= 0x0a && byte <= 0x0d)) odd += 1;
  }
  return odd <= sample.length / 1_000;
}

export const FILE_KINDS = ['.pdf', '.docx', '.xlsx', '.pptx', '.csv', '.txt'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

const OLD_OFFICE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** A document people can download: what its bytes say it is, which must match its name. */
export async function checkDocument(buf: Buffer, ext: string): Promise<FileCheck> {
  if (buf.length === 0) return refuse('This file is empty.');
  if (startsWith(buf, OLD_OFFICE)) {
    return refuse(
      'This file is password-protected, or in an older Office format. Save it as .docx, .xlsx or .pptx without a password, and add that.'
    );
  }
  switch (ext) {
    case '.pdf':
      return checkPdf(buf);
    case '.docx':
    case '.xlsx':
    case '.pptx':
      return checkOffice(buf, ext);
    case '.csv':
    case '.txt':
      if (!isText(buf)) return refuse('This isn’t a text file.');
      // A web page renamed as text
      if (/<(?:script|iframe|html|svg)[\s>]/i.test(buf.toString('latin1', 0, 100_000))) {
        return refuse('This is a web page, not a text file.');
      }
      return { ok: true, mimeType: ext === '.csv' ? 'text/csv' : 'text/plain', ext };
    default:
      return refuse('Add a PDF, DOCX, XLSX, PPTX, CSV or TXT file.');
  }
}
