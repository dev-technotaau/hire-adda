/**
 * A resume staff can't read (Sentry HIRE-ADDA-API-22, 18 Nov 2026): a file no
 * longer in storage says so (404), storage failing stays a 502, and the cause
 * is logged instead of dropped.
 */
const userFind = jest.fn();
const applicationFind = jest.fn();
const fetchBuffer = jest.fn();
const warn = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    user: { findUnique: (...args: unknown[]) => userFind(...args) },
    jobApplication: { findUnique: (...args: unknown[]) => applicationFind(...args) },
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: (...args: unknown[]) => warn(...args), error: jest.fn() },
}));
jest.mock('../resume-watermark.service', () => ({
  fetchResumeBuffer: (...args: unknown[]) => fetchBuffer(...args),
  convertDocxToPdf: jest.fn(),
}));
jest.mock('../resume-insights.service', () => ({
  lastGeneratedTemplate: async () => null,
  candidateResumeActivity: async () => [],
}));
jest.mock('../storage.service', () => ({
  StorageFileMissingError: class StorageFileMissingError extends Error {
    constructor(readonly key: string) {
      super('The file is missing from storage');
      this.name = 'StorageFileMissingError';
    }
  },
}));

import crypto from 'crypto';
import { StorageFileMissingError } from '../storage.service';
import { readApplicationResume, readCandidateResume } from '../candidate-resume-files.service';

const URL_ = 'https://assets.example.test/generated-resumes/old.pdf';
const fileIdOf = (url: string) =>
  crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);

beforeEach(() => {
  jest.clearAllMocks();
  userFind.mockResolvedValue({
    role: 'CANDIDATE',
    firstName: 'Asha',
    lastName: 'K',
    candidateProfile: {
      resume: URL_,
      resumeOriginalName: 'Generated Resume.pdf',
      resumeMimeType: 'application/pdf',
      resumeSize: null,
      resumeUploadedAt: null,
      additionalResumes: [],
      generatedResumeUrl: null,
      generatedResumeAt: null,
    },
  });
  applicationFind.mockResolvedValue({
    resumeSnapshot: URL_,
    job: { title: 'Accountant' },
    candidate: { user: { firstName: 'Asha', lastName: 'K' } },
  });
});

describe('readCandidateResume', () => {
  it('says a file no longer in storage is missing (404), with why logged', async () => {
    fetchBuffer.mockRejectedValue(new StorageFileMissingError('generated-resumes/old.pdf'));
    await expect(readCandidateResume('user-1', fileIdOf(URL_))).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESUME_FILE_MISSING',
    });
    expect(warn).toHaveBeenCalledWith(
      'A resume file is missing from storage',
      expect.objectContaining({ userId: 'user-1', kind: 'profile' })
    );
  });

  it('keeps storage failing a 502, and logs the cause it used to drop', async () => {
    fetchBuffer.mockRejectedValue(new Error('Failed to download file from storage'));
    await expect(readCandidateResume('user-1', fileIdOf(URL_))).rejects.toMatchObject({
      statusCode: 502,
      code: 'RESUME_FETCH_FAILED',
    });
    expect(warn).toHaveBeenCalledWith(
      'A resume file could not be read from storage',
      expect.objectContaining({ err: 'Failed to download file from storage' })
    );
  });
});

describe('readApplicationResume', () => {
  it('says the resume sent with an application is no longer in storage (404)', async () => {
    fetchBuffer.mockRejectedValue(new StorageFileMissingError('generated-resumes/old.pdf'));
    await expect(readApplicationResume('app-1')).rejects.toMatchObject({
      statusCode: 404,
      code: 'RESUME_FILE_MISSING',
      message: 'The resume sent with this application is no longer in storage.',
    });
  });
});
