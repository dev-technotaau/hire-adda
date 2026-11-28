/**
 * When a candidate's resume file may be deleted (19 Nov 2026): never while an
 * application, the profile or a resume version still points at it. A new PDF
 * of a version takes the profile resume with it only when the profile resume
 * was that version's earlier PDF (26 Nov 2026: each version keeps its own; on
 * 18 Nov 2026 the profile and both applications pointed at a deleted file).
 * An account deleted takes every resume file with it.
 */
const applicationCount = jest.fn();
const profileFind = jest.fn();
const designCount = jest.fn();
const designFindMany = jest.fn();
const designFindFirst = jest.fn();
const deleteFile = jest.fn();

jest.mock('../../config/prisma', () => ({
  prisma: {
    jobApplication: { count: (...args: unknown[]) => applicationCount(...args) },
    candidateProfile: { findUnique: (...args: unknown[]) => profileFind(...args) },
    resumeDesign: {
      count: (...args: unknown[]) => designCount(...args),
      findMany: (...args: unknown[]) => designFindMany(...args),
      findFirst: (...args: unknown[]) => designFindFirst(...args),
    },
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

import {
  deleteResumeFilesOf,
  deleteResumeFileUnlessSent,
  newestVersionPdf,
  previousPdfOf,
  regeneratedProfileData,
} from '../resume-file-retention';

const OLD = 'https://assets.example.test/generated-resumes/old.pdf';
const NEW = 'https://assets.example.test/generated-resumes/new.pdf';
const OTHER = 'https://assets.example.test/generated-resumes/other.pdf';
const UPLOADED = 'https://assets.example.test/resumes/cv.pdf';

beforeEach(() => {
  jest.clearAllMocks();
  applicationCount.mockResolvedValue(0);
  profileFind.mockResolvedValue({ resume: null, generatedResumeUrl: null, additionalResumes: [] });
  designCount.mockResolvedValue(0);
  designFindMany.mockResolvedValue([]);
  designFindFirst.mockResolvedValue(null);
  deleteFile.mockResolvedValue(undefined);
});

describe('regeneratedProfileData', () => {
  const at = new Date('2026-11-18T07:46:00Z');

  it('moves a profile resume that was this version’s PDF to the new one', () => {
    expect(regeneratedProfileData({ resume: OLD }, NEW, at, OLD)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
      resume: NEW,
      resumeUploadedAt: at,
    });
  });

  it('leaves a profile resume that is another version’s PDF alone', () => {
    // Before 26 Nov 2026 any new PDF became the profile resume here
    expect(regeneratedProfileData({ resume: OTHER }, NEW, at, OLD)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
    });
  });

  it('leaves an uploaded profile resume, and a first PDF, as they are', () => {
    expect(regeneratedProfileData({ resume: UPLOADED }, NEW, at, OLD)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
    });
    expect(regeneratedProfileData({ resume: null }, NEW, at, null)).toEqual({
      generatedResumeUrl: NEW,
      generatedResumeAt: at,
    });
  });
});

describe('previousPdfOf', () => {
  it('is the version’s own PDF', async () => {
    designFindMany.mockResolvedValue([
      { id: 'v1', generatedUrl: OLD },
      { id: 'v2', generatedUrl: OTHER },
    ]);
    await expect(previousPdfOf('u1', 'v1', OTHER)).resolves.toBe(OLD);
  });

  it('takes over the generated resume no version holds, for a version without a PDF', async () => {
    designFindMany.mockResolvedValue([{ id: 'v2', generatedUrl: OTHER }]);
    await expect(previousPdfOf('u1', 'v1', OLD)).resolves.toBe(OLD);
    // …but never another version's
    await expect(previousPdfOf('u1', 'v1', OTHER)).resolves.toBeNull();
  });

  it('is the generated resume without a version', async () => {
    await expect(previousPdfOf('u1', null, OLD)).resolves.toBe(OLD);
    expect(designFindMany).not.toHaveBeenCalled();
  });
});

describe('newestVersionPdf', () => {
  it('is the newest other version’s PDF, or none', async () => {
    const at = new Date('2026-11-20T00:00:00Z');
    designFindFirst.mockResolvedValue({ generatedUrl: OTHER, lastGeneratedAt: at });
    await expect(newestVersionPdf('u1', OLD)).resolves.toEqual({ url: OTHER, at });
    expect(designFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1', generatedUrl: { not: null }, NOT: { generatedUrl: OLD } },
      })
    );
    designFindFirst.mockResolvedValue(null);
    await expect(newestVersionPdf('u1', OLD)).resolves.toBeNull();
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

  it('keeps a file a resume version still holds as its PDF', async () => {
    designCount.mockResolvedValue(1);
    await expect(deleteResumeFileUnlessSent('cand-1', OLD)).resolves.toBe('kept');
    expect(designCount).toHaveBeenCalledWith({ where: { generatedUrl: OLD } });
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

describe('deleteResumeFilesOf (an account deleted)', () => {
  it('deletes every resume file once: profile, other resumes, applications, versions', async () => {
    profileFind.mockResolvedValue({
      id: 'cand-1',
      resume: UPLOADED,
      generatedResumeUrl: NEW,
      additionalResumes: [{ url: 'https://assets.example.test/resumes/second.pdf' }, { name: 'x' }],
      applications: [
        { resumeSnapshot: UPLOADED },
        { resumeSnapshot: OLD },
        { resumeSnapshot: null },
      ],
    });
    designFindMany.mockResolvedValue([{ generatedUrl: NEW }, { generatedUrl: OTHER }]);
    await expect(deleteResumeFilesOf('u1')).resolves.toEqual({ deleted: 5, failed: 0, skipped: 0 });
    expect(deleteFile.mock.calls.map((c) => c[0]).sort()).toEqual(
      [
        'generated-resumes/new.pdf',
        'generated-resumes/old.pdf',
        'generated-resumes/other.pdf',
        'resumes/cv.pdf',
        'resumes/second.pdf',
      ].sort()
    );
  });

  it('skips a file kept elsewhere and counts what failed, so the deletion can be refused', async () => {
    profileFind.mockResolvedValue({
      id: 'cand-1',
      resume: 'https://res.cloudinary.com/x/cv.pdf',
      generatedResumeUrl: NEW,
      additionalResumes: null,
      applications: [],
    });
    deleteFile.mockRejectedValue(new Error('Failed to delete file from storage'));
    await expect(deleteResumeFilesOf('u1')).resolves.toEqual({ deleted: 0, failed: 1, skipped: 1 });
  });

  it('does nothing for an account with no resumes (an employer)', async () => {
    profileFind.mockResolvedValue(null);
    await expect(deleteResumeFilesOf('u1')).resolves.toEqual({ deleted: 0, failed: 0, skipped: 0 });
    expect(deleteFile).not.toHaveBeenCalled();
  });
});
