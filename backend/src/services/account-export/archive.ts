import logger from '../../config/logger';
import { istTime } from '../../utils/ist-time';
import {
  downloadFileFromR2,
  extractR2KeyFromUrl,
  StorageFileMissingError,
} from '../storage.service';
import { accountFiles, collectAccountData } from './collect';
import { readableHtml, readablePdf } from './readable';

/**
 * The file "Download my data" gives (23 Dec 2026): a ZIP with everything as
 * data (your-data.json), the same as a document to read (your-data.pdf), the
 * person's own files, and a note saying what is what.
 */

const MB = 1024 * 1024;
/**
 * One file bigger than this, or a download past its total, is listed in the
 * note instead: the ZIP is made in the server's memory, next to everything
 * else it does, and a resume is at most a few MB.
 */
const MAX_FILE = 20 * MB;
const MAX_TOTAL = 60 * MB;

/**
 * The file ending of a name, if it has one of a kind we keep: ". Developer"
 * in "Sent 2026-12-10 for Sr. Developer" is none.
 */
const endingOf = (name: string) =>
  /\.(pdf|docx?|png|jpe?g|webp|gif|txt|csv|xlsx?|zip|mp4|webm)$/i.exec(name)?.[0] ?? '';

/** What kind of file its first bytes say it is, for one stored without a name. */
function extensionOf(file: Buffer): string {
  if (file.subarray(0, 5).toString('latin1') === '%PDF-') return '.pdf';
  if (file.subarray(0, 2).toString('latin1') === 'PK') return '.docx';
  if (file.subarray(0, 4).toString('hex') === 'd0cf11e0') return '.doc';
  return '';
}

/** A name every computer can save: no slashes, control or reserved characters. */
function safeName(name: string): string {
  const [folder, ...rest] = name.split('/');
  const file = rest
    .join('-')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const ext = endingOf(file);
  const base = file
    .slice(0, file.length - ext.length)
    .slice(0, 100)
    .trim();
  return `${folder}/${base || 'File'}${ext}`;
}

function note(args: { madeAt: Date; files: number; leftOut: string[]; pdf: boolean }): string {
  return [
    'YOUR DATA ON HIRE ADDA',
    `Made on ${istTime(args.madeAt)}`,
    '',
    args.pdf
      ? 'your-data.pdf   Everything as a document to read.'
      : 'your-data.html  Everything as a document to read: open it in your browser.',
    'your-data.json  The same, complete, for another service or program to read.',
    ...(args.files
      ? [
          'files           Your resumes, the ones you sent with applications, your invoices, and files you sent our support team.',
        ]
      : []),
    '',
    'NOT IN HERE',
    '- Your password, codes and keys.',
    '- The documents you sent for verification: an identity document isn’t safe in a downloaded file. Write to us if you need one back.',
    '- Notes our team or an employer keeps for itself, and other people’s details.',
    '- The name of a company behind a confidential job.',
    '- Counts we keep for statistics, such as how often a link is used.',
    ...(args.leftOut.length
      ? ['', 'These files couldn’t be put in:', ...args.leftOut.map((l) => `- ${l}`)]
      : []),
    '',
    'Keep this file somewhere safe: it holds your personal details.',
    'Questions: support@hireadda.in',
    '',
  ].join('\r\n');
}

/** Make the ZIP for one account. */
export async function buildAccountArchive(userId: string): Promise<Buffer> {
  const { buildZip, fetchResumeBuffer } = await import('../resume-watermark.service');
  const madeAt = new Date();
  // As it goes into the JSON: dates and amounts as text
  const data = JSON.parse(JSON.stringify(await collectAccountData(userId))) as Record<
    string,
    unknown
  >;

  const html = readableHtml(data);
  let document: { name: string; buffer: Buffer };
  try {
    document = { name: 'your-data.pdf', buffer: await readablePdf(html) };
  } catch (err) {
    // The document still goes, as a page: it reads the same in any browser
    logger.warn('Data download: the PDF could not be drawn, sent as a page instead', {
      userId,
      err: err instanceof Error ? err.message : err,
    });
    document = { name: 'your-data.html', buffer: Buffer.from(html, 'utf8') };
  }

  const files: Array<{ name: string; buffer: Buffer }> = [];
  const leftOut: string[] = [];
  let total = 0;
  for (const file of await accountFiles(userId)) {
    const label = file.name.split('/').slice(1).join('/');
    let buffer: Buffer;
    try {
      buffer = file.key ? await downloadFileFromR2(file.key) : await fetchResumeBuffer(file.url!);
    } catch (err) {
      // Our own storage not answering is worth another try. An old resume kept
      // somewhere else that can't be read never will be: it is named instead,
      // or it would stop the download for good
      const ours = Boolean(file.key ?? extractR2KeyFromUrl(file.url!));
      if (ours && !(err instanceof StorageFileMissingError)) throw err;
      leftOut.push(`${label} (${ours ? 'no longer stored' : 'could not be read'})`);
      continue;
    }
    if (buffer.length > MAX_FILE || total + buffer.length > MAX_TOTAL) {
      leftOut.push(`${label} (too large: download it from the site)`);
      continue;
    }
    total += buffer.length;
    const name = endingOf(file.name) ? file.name : `${file.name}${extensionOf(buffer)}`;
    files.push({ name: `files/${safeName(name)}`, buffer });
  }

  return buildZip([
    {
      name: 'READ ME.txt',
      buffer: Buffer.from(
        `\uFEFF${note({ madeAt, files: files.length, leftOut, pdf: document.name.endsWith('.pdf') })}`,
        'utf8'
      ),
    },
    { name: 'your-data.json', buffer: Buffer.from(JSON.stringify(data, null, 2), 'utf8') },
    document,
    ...files,
  ]);
}
