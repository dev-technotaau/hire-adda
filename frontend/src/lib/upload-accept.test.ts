/**
 * The upload areas (16 Nov 2026): what each kind takes, and the words for a file turned away,
 * which used to drop with no sign at all.
 */
import type { FileRejection } from 'react-dropzone';
import {
  CONTACT_LIST_ACCEPT,
  JOBS_FILE_ACCEPT,
  RESUME_FILE_ACCEPT,
  SHEET_ACCEPT,
  rejectionMessage,
} from './upload-accept';

const turnedAway = (name: string, code: string) =>
  ({ file: { name }, errors: [{ code, message: '' }] }) as unknown as FileRejection;

const extensions = (accept: Record<string, string[]>) => new Set(Object.values(accept).flat());

describe('what each upload area takes', () => {
  it('takes every kind of file its reader reads', () => {
    expect([...extensions(CONTACT_LIST_ACCEPT)].sort()).toEqual(
      ['.csv', '.json', '.vcf', '.xls', '.xlsx'].sort(),
    );
    expect([...extensions(SHEET_ACCEPT)].sort()).toEqual(
      ['.csv', '.tsv', '.txt', '.xls', '.xlsx'].sort(),
    );
    expect([...extensions(JOBS_FILE_ACCEPT)].sort()).toEqual(['.csv', '.json', '.xlsx'].sort());
    expect([...extensions(RESUME_FILE_ACCEPT)].sort()).toEqual(['.doc', '.docx', '.pdf'].sort());
  });
});

describe('rejectionMessage', () => {
  it('says nothing when nothing was turned away', () => {
    expect(rejectionMessage([])).toBeNull();
  });

  it('names the file and the limit it passed', () => {
    expect(rejectionMessage([turnedAway('big.csv', 'file-too-large')], 10 * 1024 * 1024)).toBe(
      '“big.csv” is larger than 10 MB.',
    );
  });

  it('names a file of the wrong kind, and how many more there were', () => {
    expect(
      rejectionMessage([
        turnedAway('cv.pdf', 'file-invalid-type'),
        turnedAway('cv2.pdf', 'file-invalid-type'),
      ]),
    ).toBe('“cv.pdf” isn’t a kind of file this takes (and 1 more).');
  });

  it('asks for one file where only one is taken', () => {
    expect(
      rejectionMessage([
        turnedAway('a.csv', 'too-many-files'),
        turnedAway('b.csv', 'too-many-files'),
      ]),
    ).toBe('Choose one file at a time.');
  });
});
