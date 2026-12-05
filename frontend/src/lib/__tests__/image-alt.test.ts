/**
 * Alt text for uploaded pictures (lib/image-alt.ts, 4 Dec 2026): one rule a
 * kind of picture, and never empty for a picture that means something.
 */
import {
  communityPhotoAlt,
  communityThumbAlt,
  communityVideoAlt,
  coverAlt,
  logoAlt,
  officePhotoAlt,
  personAlt,
} from '../image-alt';

describe('logos and covers', () => {
  it('names the logo, with a word for a missing name', () => {
    expect(logoAlt('Infosys')).toBe('Infosys logo');
    expect(logoAlt('  Tata   Motors ')).toBe('Tata Motors logo');
    expect(logoAlt('')).toBe('Company logo');
    expect(logoAlt(null, 'Vendor')).toBe('Vendor logo');
  });

  it('describes an uploaded cover, and leaves a drawn pattern out', () => {
    expect(coverAlt('Infosys')).toBe('Infosys cover photo');
    expect(coverAlt('Infosys', true)).toBe('');
    expect(coverAlt(undefined)).toBe('Company cover photo');
  });
});

describe('office photos', () => {
  const photo = (over: Partial<Parameters<typeof officePhotoAlt>[0]> = {}) =>
    officePhotoAlt({ company: 'Infosys', index: 1, count: 5, ...over });

  it('reads as the page shows it under the photo', () => {
    expect(photo({ caption: 'Our cafeteria', location: 'Pune' })).toBe('Our cafeteria · Pune');
    expect(photo({ caption: 'Our cafeteria' })).toBe('Our cafeteria');
  });

  it('says whose office and where, and which photo, without a caption', () => {
    expect(photo({ location: 'Pune' })).toBe('Infosys office in Pune, photo 2 of 5');
    expect(photo({ city: 'Bengaluru' })).toBe('Infosys office in Bengaluru, photo 2 of 5');
    expect(photo({ count: 1, index: 0 })).toBe('Infosys office');
    expect(photo({ company: '' })).toBe('Company office, photo 2 of 5');
  });
});

describe('people', () => {
  it('names the person, their role and company', () => {
    expect(personAlt({ name: 'Asha Rao', role: 'Head of HR', company: 'Infosys' })).toBe(
      'Asha Rao, Head of HR at Infosys',
    );
    expect(personAlt({ name: 'Asha Rao', company: 'Infosys' })).toBe('Asha Rao at Infosys');
    expect(personAlt({ name: 'Asha Rao', role: 'CEO' })).toBe('Asha Rao, CEO');
    expect(personAlt({ name: '', company: 'Infosys' })).toBe('Team member at Infosys');
    expect(personAlt({ name: null })).toBe('Team member');
  });
});

describe('community media', () => {
  const at = { about: 'Field Sales Executive in Pune at UNO MINDA', index: 1, count: 4 };

  it('uses staff’s words first, then the caption', () => {
    expect(communityPhotoAlt({ kind: 'IMAGE', alt: 'Walk-in poster' }, at)).toBe('Walk-in poster');
    expect(communityPhotoAlt({ kind: 'IMAGE', alt: '', caption: 'Our office' }, at)).toBe(
      'Our office',
    );
  });

  it('falls back to the post’s heading and the photo’s place among them', () => {
    expect(communityPhotoAlt({ kind: 'IMAGE', alt: '' }, at)).toBe(
      'Field Sales Executive in Pune at UNO MINDA, photo 2 of 4',
    );
    expect(communityPhotoAlt({ kind: 'GIF' }, { ...at, index: 0, count: 1 })).toBe(
      'Field Sales Executive in Pune at UNO MINDA',
    );
    expect(communityPhotoAlt({ kind: 'GIF' }, { about: '', index: 2, count: 3 })).toBe(
      'GIF 3 of 3',
    );
    expect(communityPhotoAlt({ kind: 'IMAGE' }, { index: 0, count: 1 })).toBe('Photo');
  });

  it('gives a card’s small picture only staff’s words: the heading is beside it', () => {
    expect(communityThumbAlt({ kind: 'IMAGE', alt: 'Walk-in poster' })).toBe('Walk-in poster');
    expect(communityThumbAlt({ kind: 'IMAGE', alt: '', caption: '' })).toBe('');
    expect(communityThumbAlt({ kind: 'VIDEO', caption: 'Office tour' })).toBe(
      'Office tour (video)',
    );
    expect(communityThumbAlt({ kind: 'VIDEO' })).toBe('');
    expect(communityThumbAlt(undefined)).toBe('');
  });

  it('says a video’s picture is one', () => {
    expect(communityVideoAlt({ kind: 'VIDEO', caption: 'Office tour' }, at.about)).toBe(
      'Office tour (video)',
    );
    expect(communityVideoAlt({ kind: 'VIDEO' }, at.about)).toBe(
      'Field Sales Executive in Pune at UNO MINDA (video)',
    );
    expect(communityVideoAlt({ kind: 'VIDEO' })).toBe('Video');
  });
});
