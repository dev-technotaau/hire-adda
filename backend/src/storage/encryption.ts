import crypto from 'crypto';
import { fieldKeysById } from '../utils/encryption';

/**
 * Envelope encryption for identity documents (R-D7, docs/r2-storage/PLAN.md).
 *
 * Each file gets its own random 256-bit data key and is sealed with
 * AES-256-GCM; the object's key in the bucket is the additional data, so a
 * ciphertext copied under another key won't open. The data key is itself
 * sealed with a key-encryption key (KEK), and everything needed to open the
 * file travels in the object's metadata (`ha-enc`, `ha-kid`, `ha-iv`,
 * `ha-tag`, `ha-dek`, `ha-size`): no database column changes. R2 also
 * encrypts at rest; this layer means a file that leaks from the bucket is
 * useless without the key, which lives only in the sealed secret.
 *
 * The KEK is derived (HKDF-SHA256, a label of its own) from the field
 * encryption key (FIELD_ENCRYPTION_KEY, required in production), so there is
 * no second secret to keep, and the field keys' rotation covers files too:
 * `ha-kid` names the field key id, and a retired key in FIELD_ENCRYPTION_KEYS
 * still opens what it sealed. Retire a field key only once no row and no
 * sealed file is left on it. Without a field key (a dev machine), files are
 * stored as before.
 */

export const ENCRYPTION_VERSION = 'v1';

/** What the derived key is for: never the same bytes as a field key. */
const KEK_LABEL = 'hire-adda/storage-kek/v1';

function kekFrom(fieldKey: Buffer): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', fieldKey, Buffer.alloc(0), KEK_LABEL, 32));
}

export function isEncryptionConfigured(): boolean {
  return fieldKeysById().current !== null;
}

/** Whether an object's metadata says it was sealed here. */
export function isSealed(metadata: Record<string, string> | undefined): boolean {
  return metadata?.['ha-enc'] === ENCRYPTION_VERSION;
}

function seal(key: Buffer, plain: Buffer, aad: Buffer): { iv: Buffer; tag: Buffer; data: Buffer } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data };
}

function open(key: Buffer, iv: Buffer, tag: Buffer, data: Buffer, aad: Buffer): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

/**
 * Seal a file for storage under `objectKey`. Returns the ciphertext and the
 * metadata to store with it.
 */
export function sealForStorage(
  plain: Buffer,
  objectKey: string
): { body: Buffer; metadata: Record<string, string> } {
  const current = fieldKeysById().current;
  if (!current) throw new Error('Storage encryption is not configured');
  const dataKey = crypto.randomBytes(32);
  const file = seal(dataKey, plain, Buffer.from(objectKey, 'utf8'));
  // The data key is sealed with the KEK, bound to the same object key
  const wrapped = seal(kekFrom(current.key), dataKey, Buffer.from(`dek:${objectKey}`, 'utf8'));
  return {
    body: file.data,
    metadata: {
      'ha-enc': ENCRYPTION_VERSION,
      'ha-kid': current.id,
      'ha-iv': file.iv.toString('base64'),
      'ha-tag': file.tag.toString('base64'),
      'ha-dek': Buffer.concat([wrapped.iv, wrapped.tag, wrapped.data]).toString('base64'),
      'ha-size': String(plain.length),
    },
  };
}

/**
 * Open a file sealed by `sealForStorage` under the same `objectKey`. A file
 * that was never sealed comes back as it is.
 */
export function openFromStorage(
  body: Buffer,
  metadata: Record<string, string>,
  objectKey: string
): Buffer {
  if (!isSealed(metadata)) return body;
  const kid = metadata['ha-kid'] ?? '';
  const fieldKey = fieldKeysById().byId.get(kid);
  if (!fieldKey) {
    throw new Error(`A stored file was sealed with key "${kid}", which is not configured`);
  }
  const packed = Buffer.from(metadata['ha-dek'] ?? '', 'base64');
  const dataKey = open(
    kekFrom(fieldKey),
    packed.subarray(0, 12),
    packed.subarray(12, 28),
    packed.subarray(28),
    Buffer.from(`dek:${objectKey}`, 'utf8')
  );
  return open(
    dataKey,
    Buffer.from(metadata['ha-iv'] ?? '', 'base64'),
    Buffer.from(metadata['ha-tag'] ?? '', 'base64'),
    body,
    Buffer.from(objectKey, 'utf8')
  );
}
