/**
 * When a candidate's resume file may be deleted (19 Nov 2026): never while an
 * application or the profile still points at it, and a regenerated resume
 * takes the profile resume with it when the profile resume was the generated
 * one (on 18 Nov 2026 the profile and both applications pointed at a deleted
 * file).
 */
const applicationCount = jest.fn();
const profileFind = jest.fn();
const deleteFile = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobApplication: { count: (...args: unknown[]) => applicationCount(...args) },
    candidateProfile: { findUnique: (...args: unknown[]) => profileFind(...args) },
  },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../storage.service', () => ({
  extractR2KeyFromUrl: (url: string) =>
    url.startsWith('https://assets.example.test/')
      ? url.slice('https://assets.example.test/'.length)
      : null,
  deleteFileFromR2: (...args: unknown[]) => deleteFile(...args),
}));

import { deleteResumeFileUnlessSent, regeneratedProfileData } from '../resume-file-retention';

const OLD = 'https://assets.example.test/generated-resumes/old.pdf';
const NEW = 'https://assets.example.test/generated-resumes/new.pdf';
const UPLOADED = 'https://assets.example.test/resumes/cv.pdf';

beforeEach(() => {
  jest.clearAllMocks();
  applicationCount.mockResolvedValue(0);
  profileFind.mockResolvedValue({ resume: null, generatedResumeUrl: null, additionalResumes: [] });
  deleteFile.mockResolvedValue(undefined);
});

describe('regeneratedProfileData', () => {
  const at = new Date('2026-11-18T07:46:00Z');

  it('moves a profile resume that is the generated one to the new file', () => {
    expect(regeneratedProfileData({ resume: OLD, generatedResumeUrl: OLD }, NEW, at)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
      resume: NEW,
      resumeUploadedAt: at,
    });
  });

  it('leaves an uploaded profile resume as it is', () => {
    expect(regeneratedProfileData({ resume: UPLOADED, generatedResumeUrl: OLD }, NEW, at)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
    });
  });

  it('leaves the profile with no resume, on a first generation', () => {
    expect(regeneratedProfileData({ resume: null, generatedResumeUrl: null }, NEW, at)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
    });
  });
});

describe('deleteResumeFileUnlessSent', () => {
  it('keeps a file an application was sent with', async () => {
    applicationCount.mockResolvedValue(2);
    await expect(deleteResumeFileUnlessSent('cand-1', OLD)).resolves.toBe('kept');
    expect(applicationCount).toHaveBeenCalledWith({
      where: { candidateId: 'cand-1', resumeSnapshot: OLD },
    });
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it.each([
    ['its resume', { resume: OLD, generatedResumeUrl: NEW, additionalResumes: [] }],
    ['its generated resume', { resume: UPLOADED, generatedResumeUrl: OLD, additionalResumes: [] }],
    [
      'one of its other resumes',
      { resume: null, generatedResumeUrl: null, additionalResumes: [{ url: OLD }] },
    ],
  ])('keeps a file the profile still holds as %s', async (_what, profile) => {
    profileFind.mockResolvedValue(profile);
    await expect(deleteResumeFileUnlessSent('cand-1', OLD)).resolves.toBe('kept');
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('deletes a file nothing points at any more', async () => {
    profileFind.mockResolvedValue({ resume: NEW, generatedResumeUrl: NEW, additionalResumes: [] });
    await expect(deleteResumeFileUnlessSent('cand-1', OLD)).resolves.toBe('deleted');
    expect(deleteFile).toHaveBeenCalledWith('generated-resumes/old.pdf');
  });

  it('leaves a file kept elsewhere (a legacy address) and an empty one alone', async () => {
    await expect(
      deleteResumeFileUnlessSent('cand-1', 'https://res.cloudinary.com/x/cv.pdf')
    ).resolves.toBe('skipped');
    await expect(deleteResumeFileUnlessSent('cand-1', null)).resolves.toBe('skipped');
    expect(applicationCount).not.toHaveBeenCalled();
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('never throws: a file that could not be deleted only stays', async () => {
    deleteFile.mockRejectedValue(new Error('Failed to delete file from storage'));
    await expect(deleteResumeFileUnlessSent('cand-1', OLD)).resolves.toBe('skipped');
  });
});
