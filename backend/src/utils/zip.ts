/**
 * A small ZIP reader and writer (26 Nov 2026), for changing a few parts of
 * an Office file (a .docx is a ZIP of XML parts) without a dependency.
 *
 * It reads what Office, Google Docs and LibreOffice write: stored or
 * deflated entries, found through the central directory. Anything else (an
 * encrypted entry, ZIP64, another compression method) reads as null, and the
 * caller leaves the file as it was. It writes deflated entries in the order
 * given, UTF-8 names flagged.
 */
import zlib from 'zlib';

export interface ZipEntry {
  name: string;
  data: Buffer;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** A ZIP larger than this isn't a resume */
const MAX_TOTAL = 50 * 1024 * 1024;

/** The entries of a ZIP, in their order; null when it isn't one this can read. */
export function readZip(buf: Buffer): ZipEntry[] | null {
  try {
    if (buf.length < 22) return null;
    // The end of central directory record: within the last 64 KB (its comment)
    let eocd = -1;
    for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
      if (buf.readUInt32LE(i) === EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return null;
    const count = buf.readUInt16LE(eocd + 10);
    const cdSize = buf.readUInt32LE(eocd + 12);
    const cdOffset = buf.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return null; // ZIP64
    if (cdOffset + cdSize > buf.length) return null;

    const entries: ZipEntry[] = [];
    let total = 0;
    let p = cdOffset;
    for (let n = 0; n < count; n++) {
      if (buf.readUInt32LE(p) !== CENTRAL) return null;
      const flags = buf.readUInt16LE(p + 8);
      const method = buf.readUInt16LE(p + 10);
      const compSize = buf.readUInt32LE(p + 20);
      const size = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const commentLen = buf.readUInt16LE(p + 32);
      const local = buf.readUInt32LE(p + 42);
      const name = buf.toString(flags & 0x0800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
      p += 46 + nameLen + extraLen + commentLen;
      if (flags & 0x0001) return null; // encrypted
      if (compSize === 0xffffffff || size === 0xffffffff || local === 0xffffffff) return null;
      total += size;
      if (total > MAX_TOTAL) return null;
      if (buf.readUInt32LE(local) !== LOCAL) return null;
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.subarray(start, start + compSize);
      if (raw.length !== compSize) return null;
      let data: Buffer;
      if (method === 0) data = Buffer.from(raw);
      else if (method === 8) data = zlib.inflateRawSync(raw);
      else return null;
      if (data.length !== size) return null;
      entries.push({ name, data });
    }
    return entries;
  } catch {
    return null;
  }
}

/** A ZIP of these entries, deflated, in this order. */
export function writeZip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  // 1 Jan 2020, 00:00 (DOS date and time): a fixed stamp, so equal input gives equal output
  const dosTime = 0;
  const dosDate = ((2020 - 1980) << 9) | (1 << 5) | 1;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const utf8 = /[^\x20-\x7e]/.test(entry.name);
    const flags = utf8 ? 0x0800 : 0;
    const crc = zlib.crc32(entry.data);
    const compressed = zlib.deflateRawSync(entry.data, { level: 6 });
    const header = Buffer.alloc(30);
    header.writeUInt32LE(LOCAL, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(flags, 6);
    header.writeUInt16LE(8, 8);
    header.writeUInt16LE(dosTime, 10);
    header.writeUInt16LE(dosDate, 12);
    header.writeUInt32LE(crc >>> 0, 14);
    header.writeUInt32LE(compressed.length, 18);
    header.writeUInt32LE(entry.data.length, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28);
    parts.push(header, name, compressed);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(CENTRAL, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(flags, 8);
    record.writeUInt16LE(8, 10);
    record.writeUInt16LE(dosTime, 12);
    record.writeUInt16LE(dosDate, 14);
    record.writeUInt32LE(crc >>> 0, 16);
    record.writeUInt32LE(compressed.length, 20);
    record.writeUInt32LE(entry.data.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt32LE(offset, 42);
    central.push(record, name);
    offset += header.length + name.length + compressed.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(EOCD, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
