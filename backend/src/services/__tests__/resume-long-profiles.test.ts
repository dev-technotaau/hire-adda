/**
 * Full and long profiles on a resume (26 Nov 2026): every detail the
 * profile holds reaches the resume or is left off on purpose
 * (resume-document.ts), the extras show only when the candidate turns them
 * on (resume-view.ts), the detail level condenses a long career predictably
 * (`condense`), and longer resumes get page numbers (resume-page-numbers.ts).
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import {
  defaultDesign,
  normalizeDesign,
  ONE_PAGE_MAX,
  premiumFeaturesUsed,
  type ResumeDesignSettings,
} from '../resume-design';
import { resumeDataFromProfile, type ResumeProfile } from '../resume-document';
import { buildResumeView, onePageRules, shorten } from '../resume-view';
import { pageFooterHtml } from '../resume-page-numbers';
import { resumePlainText } from '../resume-text';
import { pageGeometry, renderedDesign } from '../resume-styles';
import { getResumeTemplate } from '../../config/resume-templates';

const role = (n: number, extra: Record<string, unknown> = {}) => ({
  company: `Company ${n}`,
  role: `Role ${n}`,
  startDate: `${2010 + n}-01`,
  endDate: `${2011 + n}-01`,
  description: `Did the work of role ${n}. Then more of it.`,
  keyAchievements: [`Win ${n}a`, `Win ${n}b`, `Win ${n}c`, `Win ${n}d`],
  ...extra,
});

const profile: ResumeProfile = {
  user: { firstName: 'Meera', lastName: 'Nair', email: 'meera@example.com' },
  phone: '+91 98000 00001',
  alternatePhone: '+91 22 4000 0002',
  alternateEmail: 'meera.work@example.org',
  pronouns: 'she/her',
  addressLine1: '12 MG Road',
  addressLine2: 'Indiranagar',
  city: 'Bengaluru',
  state: 'Karnataka',
  pincode: '560038',
  country: 'India',
  currentLocation: 'Bengaluru, Karnataka',
  currentIndustry: 'Fintech',
  currentDepartment: 'Engineering',
  videoResumeUrl: 'youtu.be/meera-intro',
  hasCareerBreak: true,
  careerBreakType: 'CAREGIVING',
  careerBreakReason: 'Looked after a parent',
  preferredShift: 'ROTATIONAL',
  travelWillingnessPercent: 30,
  ownVehicle: true,
  vehicleTypes: ['CAR', 'BIKE'],
  isVeteran: true,
  passportNumber: 'Z9988776',
  passportExpiryDate: '2099-03-14T18:30:00.000Z',
  experienceYears: 12,
  skills: ['SQL'],
  experience: [
    role(1),
    role(2),
    role(3),
    role(4),
    { ...role(5), endDate: undefined, isCurrent: true },
  ],
  education: [
    {
      educationLevel: 'MASTERS',
      institution: 'Night School',
      degree: 'Certificate in Design',
      endDate: '2014',
    },
    { educationLevel: 'TENTH', institution: 'City School', degree: 'CBSE', endDate: '2006' },
    {
      educationLevel: 'TWELFTH',
      institution: 'City College',
      degree: 'CBSE',
      field: 'SCIENCE',
      endDate: '2008',
    },
    {
      educationLevel: 'BACHELORS',
      institution: 'State University',
      degree: 'B.E.',
      endDate: '2012',
      description: 'Final project on networks. Topped the class.',
      activities: 'Debate club',
    },
  ],
  projects: Array.from({ length: 6 }, (_, i) => ({
    name: `Project ${i + 1}`,
    description: `What project ${i + 1} did. And why.`,
    technologies: ['Go'],
  })),
  courses: [{ name: 'Leading Teams', provider: 'Coursera', associatedWith: 'Company 5' }],
  testScores: [{ testName: 'GATE', score: 'AIR 400', associatedWith: 'M.Tech admission' }],
};

const data = resumeDataFromProfile(profile, { personal: true, preferences: true });
const design = (over: Record<string, unknown> = {}): ResumeDesignSettings =>
  normalizeDesign({ ...defaultDesign('classic'), ...over });
const view = (over: Record<string, unknown> = {}) =>
  buildResumeView(data, design(over), { mode: 'pdf' });

describe('every detail on the profile', () => {
  it('keeps the contact extras, each off until the candidate turns it on', () => {
    expect(data).toMatchObject({
      altEmail: 'meera.work@example.org',
      altPhone: '+91 22 4000 0002',
      pronouns: 'she/her',
      address: '12 MG Road, Indiranagar, Bengaluru, Karnataka 560038, India',
    });
    expect(view().contact.map((c) => c.kind)).toEqual(['email', 'phone', 'location', 'video']);
    const on = view({
      contact: { altEmail: true, altPhone: true, pronouns: true, address: true },
    });
    expect(on.contact.map((c) => c.kind)).toEqual([
      'email',
      'email2',
      'phone',
      'phone2',
      'location',
      'pronouns',
      'video',
    ]);
    // The postal address in the location's place; rows of at most three
    expect(on.contact.find((c) => c.kind === 'location')?.text).toBe(data.address);
    expect(on.contactRows.map((r) => r.length)).toEqual([3, 3, 1]);
  });

  it('never repeats the first email or phone as a second one', () => {
    const same = resumeDataFromProfile({
      ...profile,
      alternateEmail: 'MEERA@example.com',
      alternatePhone: '+91-98000-00001',
    });
    expect(same.altEmail).toBeUndefined();
    expect(same.altPhone).toBeUndefined();
  });

  it('needs a street line for an address (the city alone is the location)', () => {
    expect(
      resumeDataFromProfile({ ...profile, addressLine1: null, addressLine2: '' }).address
    ).toBeUndefined();
  });

  it('adds the shift and travel to the availability', () => {
    expect(data.availability).toEqual(
      expect.arrayContaining([
        { label: 'Preferred shift', value: 'Rotational' },
        { label: 'Willing to travel', value: 'Up to 30% of the time' },
      ])
    );
    const none = resumeDataFromProfile(
      { ...profile, travelWillingnessPercent: 0 },
      { preferences: true }
    );
    expect(none.availability?.some((f) => f.label === 'Willing to travel')).toBe(false);
  });

  it('adds vehicles, veteran status and a valid passport to personal details, never its number', () => {
    expect(data.personal).toEqual(
      expect.arrayContaining([
        { label: 'Own vehicle', value: 'Car, Bike' },
        { label: 'Passport', value: 'Valid till Mar 2099' },
        { label: 'Veteran', value: 'Ex-serviceman (armed forces)' },
      ])
    );
    expect(JSON.stringify(data)).not.toContain('Z9988776');
    const expired = resumeDataFromProfile(
      { ...profile, passportExpiryDate: '2020-01-01T00:00:00.000Z' },
      { personal: true }
    );
    expect(expired.personal?.some((f) => f.label === 'Passport')).toBe(false);
  });

  it('gives the current role the profile’s industry and department', () => {
    const current = data.experience?.find((e) => e.current);
    expect(current).toMatchObject({ industry: 'Fintech', department: 'Engineering' });
    expect(data.experience?.find((e) => !e.current)?.industry).toBeUndefined();
  });

  it('prints the video resume as a link and what a course or score was part of', () => {
    expect(data.links).toEqual([{ kind: 'video', url: 'https://youtu.be/meera-intro' }]);
    const v = view();
    const courses = v.sections.all.find((s) => s.id === 'courses') as unknown as {
      items: Array<{ meta: string }>;
    };
    expect(courses.items[0].meta).toBe('Coursera · Company 5');
  });

  it('shows the career break only when the candidate turns it on', () => {
    expect(data.careerBreak).toBe('Caregiving: Looked after a parent');
    const facts = (v: ReturnType<typeof view>) =>
      (
        v.sections.all.find((s) => s.id === 'availability') as unknown as
          | { items: Array<{ label: string }> }
          | undefined
      )?.items.map((f) => f.label) ?? [];
    expect(facts(view())).not.toContain('Career break');
    expect(facts(view({ include: { careerBreak: true } }))).toContain('Career break');
    // On its own, with the rest of the availability left off
    expect(facts(view({ include: { availability: false, careerBreak: true } }))).toEqual([
      'Career break',
    ]);
  });
});

describe('how much a long profile prints', () => {
  const roles = (v: ReturnType<typeof view>) =>
    (
      v.sections.all.find((s) => s.id === 'experience') as unknown as {
        items: Array<{
          title: string;
          description: string;
          highlights?: string[];
          condensed?: boolean;
        }>;
      }
    ).items;
  const list = <T>(v: ReturnType<typeof view>, id: string) =>
    (v.sections.all.find((s) => s.id === id) as unknown as { items: T[] }).items;

  it('prints everything at full detail', () => {
    const v = view();
    expect(roles(v).every((r) => !r.condensed && r.highlights?.length === 4)).toBe(true);
    expect(list<{ degree: string }>(v, 'education')).toHaveLength(4);
  });

  it('focused: the 3 most recent roles in full, school results and later projects on a line', () => {
    const v = view({ detail: 'focused' });
    const r = roles(v);
    expect(r.map((x) => x.title)).toEqual(['Role 5', 'Role 4', 'Role 3', 'Role 2', 'Role 1']);
    expect(r.slice(0, 3).every((x) => !x.condensed && x.highlights?.length === 4)).toBe(true);
    expect(r.slice(3).every((x) => x.condensed && !x.description && !x.highlights)).toBe(true);
    const education = list<{
      degree: string;
      school: boolean;
      condensed?: boolean;
      description?: string;
    }>(v, 'education');
    expect(education).toHaveLength(4);
    expect(education.filter((e) => e.school).every((e) => e.condensed)).toBe(true);
    expect(education.find((e) => e.degree === 'B.E.')?.description).toBeTruthy();
    const projects = list<{ description?: string }>(v, 'projects');
    expect(projects.slice(0, 4).every((p) => p.description)).toBe(true);
    expect(projects.slice(4).every((p) => !p.description)).toBe(true);
  });

  it('brief: 2 roles with their first 3 points, no school results once there is a degree', () => {
    const v = view({ detail: 'brief' });
    const r = roles(v);
    expect(r.slice(0, 2).map((x) => x.highlights?.length)).toEqual([3, 3]);
    expect(r[0].description).toBe('Did the work of role 5.');
    expect(r.slice(2).every((x) => x.condensed)).toBe(true);
    expect(list<{ degree: string }>(v, 'education').map((e) => e.degree)).toEqual([
      'Certificate in Design',
      'B.E.',
    ]);
    expect(list<{ description?: string }>(v, 'projects').filter((p) => p.description)).toHaveLength(
      2
    );
  });

  it('brief keeps school results for someone starting out', () => {
    const fresher = resumeDataFromProfile({ ...profile, experience: [], experienceYears: 0 });
    const v = buildResumeView(fresher, design({ detail: 'brief' }), { mode: 'pdf' });
    expect(list<{ degree: string }>(v, 'education')).toHaveLength(4);
  });

  it('keeps every entry in the plain text too, at the level chosen', () => {
    const text = resumePlainText(data, design({ detail: 'focused' }));
    expect(text).toContain('Role 1, Company 1');
    expect(text).not.toContain('Win 1a');
    expect(text).toContain('Win 5d');
  });

  it('shortens to whole sentences, or whole lines', () => {
    expect(shorten('Grew revenue to Rs. 5 Cr. Hired 9 people. Won an award.', 2)).toBe(
      'Grew revenue to Rs. 5 Cr. Hired 9 people.'
    );
    expect(shorten('one\ntwo\nthree\nfour', 1)).toBe('one\ntwo');
    expect(shorten(undefined, 2)).toBeUndefined();
  });
});

describe('one page', () => {
  const onePage = (fit: number, d: typeof data = data) =>
    buildResumeView(d, design({ detail: 'onepage', fit }), { mode: 'pdf' });

  it('reads the step a client sends, within the ladder, and is free', () => {
    expect(design({ detail: 'onepage', fit: 7.4 }).fit).toBe(7);
    expect(design({ detail: 'onepage', fit: 99 }).fit).toBe(ONE_PAGE_MAX);
    expect(design({ detail: 'onepage', fit: 'x' }).fit).toBe(0);
    expect(premiumFeaturesUsed(design({ detail: 'onepage', fit: ONE_PAGE_MAX }))).toEqual([]);
  });

  it('tightens the spacing first, never saving it, and keeps a tighter choice of the candidate’s', () => {
    const template = getResumeTemplate('classic');
    const at = (fit: number, over: Record<string, unknown> = {}) =>
      renderedDesign(template, design({ detail: 'onepage', fit, ...over }));
    expect(at(0)).toMatchObject({ density: 'balanced', fontSize: 'md' });
    expect(at(1)).toMatchObject({ density: 'compact', fontSize: 'md' });
    expect(at(2)).toMatchObject({ density: 'compact', fontSize: 'sm' });
    expect(at(3).fineTune).toEqual({ margin: 11, lineHeight: 1.27, sectionGap: 0.8 });
    expect(at(3, { fineTune: { margin: 9 } }).fineTune.margin).toBe(9);
    // Not one page: as designed
    expect(renderedDesign(template, design({ fit: 5 }))).toMatchObject({ density: 'balanced' });
  });

  it('gives a little more at every step, never less', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let step = 0; step <= ONE_PAGE_MAX; step++) {
      const length = resumePlainText(data, design({ detail: 'onepage', fit: step })).length;
      expect(length).toBeLessThanOrEqual(previous);
      previous = length;
    }
    // ...and every rule of a step holds at the next one
    for (let step = 1; step <= ONE_PAGE_MAX; step++) {
      const before = onePageRules(step - 1, false);
      const after = onePageRules(step, false);
      expect(after.drop).toEqual(expect.arrayContaining(before.drop));
      for (const key of ['roles', 'points', 'projects', 'education', 'skills'] as const) {
        if (before[key] !== undefined) expect(after[key]).toBeLessThanOrEqual(before[key]!);
      }
    }
  });

  it('keeps the highest qualifications, not the newest, when education is cut', () => {
    expect(onePageRules(ONE_PAGE_MAX, false).education).toBe(2);
    const withDiploma = resumeDataFromProfile({
      ...profile,
      education: [
        ...(profile.education as object[]),
        {
          educationLevel: 'DIPLOMA',
          institution: 'Polytechnic',
          degree: 'Diploma',
          endDate: '2016',
        },
      ],
    });
    const last = onePage(ONE_PAGE_MAX, withDiploma);
    const education = (
      last.sections.all.find((s) => s.id === 'education') as unknown as {
        items: Array<{ degree: string }>;
      }
    ).items;
    // The diploma is the newest, but the master's and the bachelor's rank higher
    expect(education.map((e) => e.degree)).toEqual(['Certificate in Design', 'B.E.']);
  });

  it('says what it changed', () => {
    expect(onePage(0).fit).toEqual({ step: 0, notes: [] });
    const notes = onePage(ONE_PAGE_MAX).fit?.notes ?? [];
    expect(notes[0]).toBe('Tighter spacing and smaller text');
    expect(notes).toEqual(
      expect.arrayContaining(['3 oldest roles left out', 'Up to 1 points per role'])
    );
    expect(notes.find((n) => n.startsWith('Left out:'))).toContain('Courses & Training');
    // Not one page: nothing to say
    expect(view().fit).toBeNull();
  });

  it('keeps more for someone starting out', () => {
    expect(onePageRules(15, true).education).toBe(4);
    expect(onePageRules(15, false).education).toBe(3);
    expect(onePageRules(6, true).drop).not.toContain('testScores');
    expect(onePageRules(6, false).drop).toContain('testScores');
  });
});

describe('page numbers on a longer resume', () => {
  const page = pageGeometry(getResumeTemplate('classic'), design());

  it('writes a footer for each page: the page count first, then the name with it', () => {
    const html = pageFooterHtml(3, { name: 'Meera Nair', page, align: 'right', font: 'inter' });
    expect(html.match(/class="sheet"/g)).toHaveLength(3);
    expect(html).toContain('>Page 1 of 3<');
    expect(html).toContain('>Meera Nair · Page 2 of 3<');
    expect(html).toContain('>Meera Nair · Page 3 of 3<');
    expect(html).toContain('text-align:right');
    expect(html).not.toMatch(/<script/i);
  });

  it('escapes the name', () => {
    const html = pageFooterHtml(2, { name: '<b>x</b>', page, align: 'left', font: 'inter' });
    expect(html).not.toContain('<b>x</b>');
  });
});
