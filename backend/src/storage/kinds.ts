/**
 * Which bucket a stored file belongs in (docs/r2-storage/PLAN.md, 21 Dec 2026).
 *
 * A key's first folder decides it. Only what the site shows to anyone is
 * public: community posts' media and the images inside our emails. Every
 * other folder is private, and so is any folder not named here: a new kind
 * of file is kept private until someone decides otherwise, so it can never
 * be served from assets.hireadda.in by accident. The public host's edge rule
 * allows the same two folders and refuses the rest.
 */
export const PUBLIC_PREFIXES = ['community/', 'email-assets/'] as const;

/**
 * The private folders the code writes today. Not needed to decide
 * (anything unlisted is private anyway): it is the list the migration copies
 * and the tests check against the code.
 */
export const PRIVATE_PREFIXES = [
  'resumes/',
  'generated-resumes/',
  'off-platform-resumes/',
  'assisted-hiring-cvs/',
  'verification-docs/',
  'company-claim-docs/',
  'support-attachments/',
  'invoices/',
  'email-inbound/',
  'email-outbound/',
  'whatsapp-media/',
  'wa-uploads/',
  'whatsapp-scheduled/',
  'whatsapp-auto-media/',
  'exports/',
  'resume-exports/',
  'account-exports/',
  'ingest/',
  // Every request of the crawler, kept 180 days (ingest/http/request-log.ts)
  'crawler-log/',
  'backups/',
] as const;

/**
 * Identity documents, also encrypted by the app (R-D7): a leaked key or a
 * misplaced copy gives ciphertext only (storage/encryption.ts).
 */
export const ENCRYPTED_PREFIXES = ['verification-docs/', 'company-claim-docs/'] as const;

export type Visibility = 'public' | 'private';

/** Public only for the listed public folders; private otherwise. */
export function visibilityOf(key: string): Visibility {
  const clean = key.replace(/^\/+/, '');
  return PUBLIC_PREFIXES.some((p) => clean.startsWith(p)) ? 'public' : 'private';
}

export function isEncryptedKey(key: string): boolean {
  const clean = key.replace(/^\/+/, '');
  return ENCRYPTED_PREFIXES.some((p) => clean.startsWith(p));
}

/**
 * A staged outbound email attachment, as the upload routes make its key:
 * `email-outbound/<uuid>/<name>`. A send (a reply, a campaign, the staff
 * mailbox) may name only such a key, never another stored file: otherwise
 * anyone who can send mail could attach a résumé, an invoice or an identity
 * document to it by typing its key (found 21 Dec 2026).
 */
export const OUTBOUND_ATTACHMENT_KEY =
  /^email-outbound\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/]+$/i;

export function isOutboundAttachmentKey(key: string): boolean {
  return OUTBOUND_ATTACHMENT_KEY.test(key);
}

/** The first folder, for metric labels (bounded: one of the prefixes above or "other"). */
export function folderLabel(key: string): string {
  const clean = key.replace(/^\/+/, '');
  const known = [...PUBLIC_PREFIXES, ...PRIVATE_PREFIXES].find((p) => clean.startsWith(p));
  return known ? known.slice(0, -1) : 'other';
}
