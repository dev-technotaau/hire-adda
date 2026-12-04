import type { Accept, FileRejection } from 'react-dropzone';
import { formatFileSize } from '@/lib/utils';

/**
 * What the upload areas (components/ui/FileUpload) take, by kind of file, and why one was turned
 * away (16 Nov 2026). A file gets in on its type or its extension, so a CSV that Windows labels
 * as Excel still does; the reader behind each area still checks what it can read.
 */

/**
 * Why a dropped or chosen file was turned away, in words. Without this a file of the wrong kind
 * or size dropped with no sign at all.
 */
export function rejectionMessage(rejections: FileRejection[], maxSize?: number): string | null {
  const first = rejections[0];
  if (!first) return null;
  const name = `“${first.file.name}”`;
  const more = rejections.length > 1 ? ` (and ${rejections.length - 1} more)` : '';
  switch (first.errors[0]?.code) {
    case 'too-many-files':
      return 'Choose one file at a time.';
    case 'file-too-large':
      return `${name} is larger than ${maxSize ? formatFileSize(maxSize) : 'allowed'}${more}.`;
    case 'file-invalid-type':
      return `${name} isn’t a kind of file this takes${more}.`;
    default:
      return `${name} can’t be used${more}.`;
  }
}
const CSV: Accept = { 'text/csv': ['.csv'] };
const XLSX: Accept = {
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
};
const XLS: Accept = { 'application/vnd.ms-excel': ['.xls'] };
const JSON_FILE: Accept = { 'application/json': ['.json'] };
const VCARD: Accept = { 'text/vcard': ['.vcf'], 'text/x-vcard': ['.vcf'] };

/** A list of employers: CSV, TSV or Excel. An old .xls gets in to be told to save it as .xlsx. */
export const SHEET_ACCEPT: Accept = {
  ...CSV,
  'text/tab-separated-values': ['.tsv'],
  'text/plain': ['.txt'],
  ...XLSX,
  ...XLS,
};

/** A list of contacts or phone numbers: CSV, Excel, JSON or vCard */
export const CONTACT_LIST_ACCEPT: Accept = { ...CSV, ...XLSX, ...XLS, ...JSON_FILE, ...VCARD };

/** A source's jobs file: CSV, Excel or JSON */
export const JOBS_FILE_ACCEPT: Accept = { ...CSV, ...XLSX, ...JSON_FILE };

/** Community photos and GIFs. HEIC ones get in, to be told how to save them as JPG. */
export const COMMUNITY_PHOTO_ACCEPT: Accept = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/avif': ['.avif'],
  'image/gif': ['.gif'],
  'image/heic': ['.heic'],
  'image/heif': ['.heif'],
};

/** Bulk Post's files. Older .xls and .doc ones get in, to be told how to save them. */
export const BULK_POST_ACCEPT: Accept = {
  ...CSV,
  'text/tab-separated-values': ['.tsv'],
  ...XLSX,
  ...XLS,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/msword': ['.doc'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'text/markdown': ['.md'],
  'text/html': ['.html', '.htm'],
  ...JSON_FILE,
};

/** A resume: PDF or Word */
export const RESUME_FILE_ACCEPT: Accept = {
  'application/pdf': ['.pdf'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
};
