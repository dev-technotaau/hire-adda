/**
 * A stored file that isn't in the bucket is told apart from storage failing
 * (19 Nov 2026): R2's NoSuchKey reads as StorageFileMissingError, and a HEAD
 * check says a file is missing only when R2 says so.
 */
const send = jest.fn();
const warn = jest.fn();
const error = jest.fn();

jest.mock('../../config/r2', () => ({
  r2Client: { send: (...args: unknown[]) => send(...args) },
  R2_BUCKET_NAME: 'bucket',
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: (...args: unknown[]) => warn(...args),
    error: (...args: unknown[]) => error(...args),
  },
}));
jest.mock('../../utils/file-scan', () => ({ scanFile: jest.fn() }));

import { Readable } from 'stream';
import { StorageFileMissingError, downloadFileFromR2, r2ObjectMissing } from '../storage.service';

/** An error as the S3 client throws it */
const s3Error = (name: string, status: number) =>
  Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } });

beforeEach(() => jest.clearAllMocks());

describe('downloadFileFromR2', () => {
  it('reads an object', async () => {
    send.mockResolvedValue({ Body: Readable.from([Buffer.from('%PDF-1.7')]), ContentLength: 8 });
    await expect(downloadFileFromR2('resumes/a.pdf')).resolves.toEqual(Buffer.from('%PDF-1.7'));
  });

  it('says an object that is not there is missing, at warn', async () => {
    send.mockRejectedValue(s3Error('NoSuchKey', 404));
    const failure = await downloadFileFromR2('generated-resumes/old.pdf').catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(StorageFileMissingError);
    expect(failure).toMatchObject({ key: 'generated-resumes/old.pdf' });
    expect(warn).toHaveBeenCalledWith('R2 object missing', { key: 'generated-resumes/old.pdf' });
    expect(error).not.toHaveBeenCalled();
  });

  it('keeps any other failure a plain error, logged as one', async () => {
    send.mockRejectedValue(s3Error('InternalError', 500));
    const failure = await downloadFileFromR2('resumes/a.pdf').catch((e: unknown) => e);
    expect(failure).not.toBeInstanceOf(StorageFileMissingError);
    expect(failure).toMatchObject({ message: 'Failed to download file from storage' });
    expect(error).toHaveBeenCalled();
  });
});

describe('r2ObjectMissing', () => {
  it('is false for an object that is there', async () => {
    send.mockResolvedValue({});
    await expect(r2ObjectMissing('resumes/a.pdf')).resolves.toBe(false);
  });

  it('is true when R2 says there is no such object', async () => {
    send.mockRejectedValue(s3Error('NotFound', 404));
    await expect(r2ObjectMissing('generated-resumes/old.pdf')).resolves.toBe(true);
  });

  it('is false when storage could not say: a check that fails never stops a download', async () => {
    send.mockRejectedValue(s3Error('InternalError', 500));
    await expect(r2ObjectMissing('resumes/a.pdf')).resolves.toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});
