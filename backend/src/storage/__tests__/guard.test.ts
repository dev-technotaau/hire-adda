/**
 * One door to the file buckets (docs/r2-storage/PLAN.md §2.3, 21 Dec 2026).
 * services/storage.service.ts picks the bucket from each file's folder, so a
 * private file can only land in, and be read from, the private bucket. Code
 * that names a bucket itself, or builds a public address for a file, would
 * step around that. This fails when a file outside the lists below does.
 */
import fs from 'fs';
import path from 'path';
import {
  ENCRYPTED_PREFIXES,
  PRIVATE_PREFIXES,
  PUBLIC_PREFIXES,
  folderLabel,
  isEncryptedKey,
  visibilityOf,
} from '../kinds';

const SRC = path.join(__dirname, '..', '..');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['__tests__', '__mocks__'].includes(entry.name) ? [] : sources(full);
    }
    return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [full] : [];
  });
}

const files = sources(SRC).map((full) => ({
  file: path.relative(SRC, full).split(path.sep).join('/'),
  text: fs.readFileSync(full, 'utf8'),
}));

const using = (word: RegExp) =>
  files
    .filter((f) => word.test(f.text))
    .map((f) => f.file)
    .sort();

describe('the storage module is the only door to the buckets', () => {
  it('reads the source tree', () => {
    expect(files.some((f) => f.file === 'services/storage.service.ts')).toBe(true);
  });

  it('names the app’s buckets only in their config, the storage module and the move', () => {
    expect(using(/\bR2_(?:PRIVATE_)?BUCKET_NAME\b/)).toEqual([
      'config/env.ts',
      'config/r2.ts',
      'scripts/storage-migrate-private.ts',
      'services/storage.service.ts',
    ]);
  });

  it('uses the R2 client directly only where a list says why', () => {
    const allowed: Record<string, string> = {
      'config/r2.ts': 'makes it',
      'services/storage.service.ts': 'the door',
      'scripts/storage-migrate-private.ts': 'copies between the buckets',
      'audit/archive.ts': 'the audit archive bucket, its own',
      'audit/export.ts': 'the audit archive bucket, its own',
      'audit/storage.ts': 'the audit archive bucket, its own',
      // These only ask whether storage is set up at all
      'controllers/whatsapp-inbox.controller.ts': 'is R2 set up',
      'controllers/whatsapp-reply-content.controller.ts': 'is R2 set up',
      'controllers/whatsapp-scheduled-message.controller.ts': 'is R2 set up',
      'jobs/whatsapp-media.queue.ts': 'is R2 set up',
      'services/whatsapp-media.service.ts': 'is R2 set up',
    };
    expect(using(/\br2Client\b/)).toEqual(Object.keys(allowed).sort());
  });

  it('builds a public address only for community media', () => {
    expect(using(/\bgetFileUrl\b/)).toEqual([
      'community/media.ts',
      'community/share-images.ts',
      'services/storage.service.ts',
    ]);
  });
});

describe('which folders are public', () => {
  it('only community media and the images inside emails', () => {
    expect([...PUBLIC_PREFIXES]).toEqual(['community/', 'email-assets/']);
    for (const p of PUBLIC_PREFIXES) expect(visibilityOf(`${p}x`)).toBe('public');
  });

  it('every listed private folder is private, and no folder is listed twice', () => {
    for (const p of PRIVATE_PREFIXES) expect(visibilityOf(`${p}x`)).toBe('private');
    const all = [...PUBLIC_PREFIXES, ...PRIVATE_PREFIXES];
    expect(new Set(all).size).toBe(all.length);
  });

  it('a folder nobody listed is private', () => {
    expect(visibilityOf('uploads/x.pdf')).toBe('private');
    expect(visibilityOf('communityx/a.jpg')).toBe('private');
    expect(folderLabel('uploads/x.pdf')).toBe('other');
  });

  it('identity documents are private and sealed', () => {
    for (const p of ENCRYPTED_PREFIXES) {
      expect(PRIVATE_PREFIXES).toContain(p);
      expect(isEncryptedKey(`${p}a.pdf`)).toBe(true);
    }
    expect(isEncryptedKey('resumes/a.pdf')).toBe(false);
  });
});
