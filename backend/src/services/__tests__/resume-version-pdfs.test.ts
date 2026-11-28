/**
 * Each resume version's PDF (26 Nov 2026): the fingerprint of what a PDF
 * printed stays the same until the profile or the design changes (a new day
 * is not a change), so "out of date" means something; the shared Chromium's
 * tabs load nothing but what the job allows.
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../config/prisma', () => ({ __esModule: true, default: {}, prisma: {} }));
jest.mock('../candidate.service', () => ({ candidateService: {} }));

import { resumeDataFromProfile, type ResumeProfile } from '../resume-document';
import { defaultDesign, normalizeDesign } from '../resume-design';
import { pdfStatus, resumeFingerprint, type ResumeInputs } from '../resume-builder.service';
import { mayLoad } from '../../utils/shared-browser';

const profile: ResumeProfile & { id: string; resume: string | null } = {
  id: 'cand-1',
  resume: null,
  user: { firstName: 'Asha', lastName: 'Verma', email: 'asha@example.com' },
  phone: '+919800000000',
  headline: 'Data analyst',
  bio: 'Turns data into decisions for retail teams.',
  currentLocation: 'Pune',
  skills: ['SQL', 'Python'],
  experience: [
    {
      company: 'Now Co',
      role: 'Analyst',
      startDate: '2021-04',
      isCurrent: true,
      description: 'Reports.',
    },
  ],
  education: [{ institution: 'Pune University', degree: 'B.Sc.', endDate: '2019' }],
};

const inputsOf = (p: typeof profile, photoLink: string | null = null): ResumeInputs =>
  ({
    profile: p,
    mobileNumber: null,
    data: resumeDataFromProfile(p, { preferences: true, personal: true }),
    photoLink,
  }) as unknown as ResumeInputs;

describe('resumeFingerprint', () => {
  const design = defaultDesign('classic');

  it('is the same for the same profile and design, on any day', () => {
    const a = resumeFingerprint(inputsOf(profile), design);
    jest.useFakeTimers().setSystemTime(new Date('2027-03-01T10:00:00Z'));
    const withDeclaration = normalizeDesign({
      ...design,
      include: { ...design.include, declaration: true },
    });
    const b = resumeFingerprint(inputsOf(profile), withDeclaration);
    jest.setSystemTime(new Date('2027-03-09T10:00:00Z'));
    // The declaration's date changes every day: the fingerprint doesn't
    expect(resumeFingerprint(inputsOf(profile), withDeclaration)).toBe(b);
    jest.useRealTimers();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(resumeFingerprint(inputsOf(profile), design)).toBe(a);
  });

  it('changes when what prints changes: the profile, or the design', () => {
    const base = resumeFingerprint(inputsOf(profile), design);
    expect(
      resumeFingerprint(inputsOf({ ...profile, headline: 'Senior data analyst' }), design)
    ).not.toBe(base);
    expect(
      resumeFingerprint(inputsOf(profile), normalizeDesign({ ...design, accent: '#0f766e' }))
    ).not.toBe(base);
  });

  it('ignores a photo the design doesn’t show, and notices one it does', () => {
    const noPhoto = normalizeDesign({ ...design, photo: { ...design.photo, show: false } });
    expect(resumeFingerprint(inputsOf(profile, 'https://res.cloudinary.com/a.jpg'), noPhoto)).toBe(
      resumeFingerprint(inputsOf(profile, 'https://res.cloudinary.com/b.jpg'), noPhoto)
    );
    const photoDesign = normalizeDesign({
      ...defaultDesign('modern'),
      photo: { show: true, shape: 'circle' },
    });
    expect(
      resumeFingerprint(inputsOf(profile, 'https://res.cloudinary.com/a.jpg'), photoDesign)
    ).not.toBe(
      resumeFingerprint(inputsOf(profile, 'https://res.cloudinary.com/b.jpg'), photoDesign)
    );
  });

  it('reads a saved design the same as the one printed (settings are normalised once)', () => {
    const printed = normalizeDesign({ ...design, detail: 'onepage', fit: 7 });
    const saved = normalizeDesign(JSON.parse(JSON.stringify(printed)));
    expect(JSON.stringify(saved)).toBe(JSON.stringify(printed));
    expect(resumeFingerprint(inputsOf(profile), saved)).toBe(
      resumeFingerprint(inputsOf(profile), printed)
    );
  });
});

describe('pdfStatus', () => {
  const design = defaultDesign('classic');
  const pdf = {
    url: 'https://assets.example.test/generated-resumes/a.pdf',
    at: '2026-11-26T08:00:00.000Z',
  };

  it('says whether a PDF is up to date, and whether employers get it', () => {
    const inputs = inputsOf(profile);
    const hash = resumeFingerprint(inputs, design);
    expect(pdfStatus(inputs, { settings: design, pdf }, hash)).toEqual({
      ...pdf,
      upToDate: true,
      isProfileResume: false,
    });
    const changed = inputsOf({ ...profile, resume: pdf.url, bio: 'Something new.' });
    expect(pdfStatus(changed, { settings: design, pdf }, hash)).toEqual({
      ...pdf,
      upToDate: false,
      isProfileResume: true,
    });
  });

  it('doesn’t know for a PDF made before fingerprints, and has none without a PDF', () => {
    const inputs = inputsOf(profile);
    expect(pdfStatus(inputs, { settings: design, pdf }, null)?.upToDate).toBeNull();
    expect(pdfStatus(inputs, { settings: design, pdf: null }, 'x')).toBeNull();
  });
});

describe('mayLoad (a Chromium tab)', () => {
  it('loads only what the HTML carries, unless the job names hosts', () => {
    expect(mayLoad('data:font/woff2;base64,AAAA')).toBe(true);
    expect(mayLoad('about:blank')).toBe(true);
    expect(mayLoad('https://fonts.gstatic.com/s/inter.woff2')).toBe(false);
    expect(mayLoad('http://169.254.169.254/latest/meta-data/')).toBe(false);
    const fonts = ['fonts.googleapis.com', 'fonts.gstatic.com'];
    expect(mayLoad('https://fonts.gstatic.com/s/inter.woff2', fonts)).toBe(true);
    // https only, and the host exactly
    expect(mayLoad('http://fonts.gstatic.com/s/inter.woff2', fonts)).toBe(false);
    expect(mayLoad('https://fonts.gstatic.com.evil.test/x', fonts)).toBe(false);
    expect(mayLoad('not a url', fonts)).toBe(false);
  });
});
