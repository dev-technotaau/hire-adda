/**
 * The resume builder's own reading of a design (design-utils.ts) agrees
 * with the server's (backend services/resume-design.ts): which choices are
 * Premium, what "switch to free options" keeps, and how the page count is
 * estimated.
 */
import type {
  ResumeBuilderData,
  ResumeBuilderTemplate,
  ResumeDesignSettings,
} from '@/types/resume-builder';
import { estimatePages, premiumFeaturesOf, sameDesign, withoutPremium } from '../design-utils';

const template = (over: Partial<ResumeBuilderTemplate>): ResumeBuilderTemplate => ({
  id: 'classic',
  name: 'Classic',
  description: '',
  requiresPremium: false,
  accentColor: '#1f3a5f',
  layout: 'single',
  sidebar: null,
  font: 'source',
  skillStyle: 'text',
  photo: true,
  photoDefault: false,
  icons: false,
  ats: 'A',
  bestFor: [],
  tags: [],
  isNew: false,
  ...over,
});

const catalogue: Pick<ResumeBuilderData, 'templates' | 'palette' | 'fonts' | 'premiumSkillStyles'> =
  {
    templates: [
      template({}),
      template({ id: 'slate', font: 'inter', skillStyle: 'tags' }),
      template({ id: 'executive', requiresPremium: true, font: 'garamond', photo: false }),
      template({
        id: 'modern',
        requiresPremium: true,
        layout: 'sidebar',
        sidebar: 'left',
        font: 'manrope',
        skillStyle: 'bars',
        photoDefault: true,
      }),
    ],
    palette: [
      { id: 'adda-blue', name: 'Adda blue', hex: '#1e5caf', free: true },
      { id: 'cobalt', name: 'Cobalt', hex: '#1d4ed8', free: false },
    ],
    fonts: [
      {
        id: 'inter',
        label: 'Inter',
        mood: '',
        heading: 'inter',
        body: 'inter',
        headingFamily: 'Inter',
        bodyFamily: 'Inter',
        free: true,
      },
      {
        id: 'garamond',
        label: 'Garamond',
        mood: '',
        heading: 'eb-garamond',
        body: 'eb-garamond',
        headingFamily: 'EB Garamond',
        bodyFamily: 'EB Garamond',
        free: false,
      },
    ],
    premiumSkillStyles: ['bars', 'dots'],
  };

const design = (over: Partial<ResumeDesignSettings> = {}): ResumeDesignSettings => ({
  v: 1,
  templateId: 'classic',
  accent: null,
  font: null,
  fontSize: 'md',
  density: 'balanced',
  detail: 'full',
  fit: 0,
  pageNumbers: true,
  fineTune: { margin: null, lineHeight: null, sectionGap: null },
  pageSize: 'A4',
  dateFormat: 'MMM_YYYY',
  photo: { show: null, shape: 'circle' },
  skillStyle: 'auto',
  sidebar: 'auto',
  icons: null,
  linkStyle: 'short',
  contact: {
    email: true,
    phone: true,
    location: true,
    altEmail: false,
    altPhone: false,
    pronouns: false,
    address: false,
    hiddenLinks: [],
  },
  sections: { order: [], hidden: [], titles: {}, placement: {} },
  hiddenItems: [],
  headline: null,
  summary: null,
  include: { availability: true, personal: false, careerBreak: false, declaration: false },
  declarationPlace: null,
  ...over,
});

describe('premiumFeaturesOf', () => {
  it('names nothing for a free design, free colour and font included', () => {
    expect(
      premiumFeaturesOf(
        design({
          accent: '#1e5caf',
          font: 'inter',
          pageSize: 'LETTER',
          skillStyle: 'tags',
          sections: {
            order: ['education'],
            hidden: ['awards'],
            titles: { summary: 'Career Objective' },
            placement: {},
          },
        }),
        catalogue,
      ),
    ).toEqual([]);
  });

  it('names each Premium choice as the server does', () => {
    expect(
      premiumFeaturesOf(
        design({
          templateId: 'modern',
          accent: '#1d4ed8',
          font: 'garamond',
          fineTune: { margin: 12, lineHeight: null, sectionGap: null },
          sidebar: 'right',
          sections: { order: [], hidden: [], titles: {}, placement: { skills: 'main' } },
          skillStyle: 'dots',
          hiddenItems: ['experience:abc'],
          headline: 'Analyst',
          summary: 'About me',
        }),
        catalogue,
      ),
    ).toEqual([
      'template',
      'colour',
      'font',
      'fineTune',
      'sidebar',
      'placement',
      'skillStyle',
      'hiddenItems',
      'headline',
      'summary',
    ]);
  });

  it("treats a template's own font and skill style as part of it", () => {
    expect(
      premiumFeaturesOf(design({ templateId: 'executive', font: 'garamond' }), catalogue),
    ).toEqual(['template']);
    expect(
      premiumFeaturesOf(design({ templateId: 'modern', skillStyle: 'bars' }), catalogue),
    ).toEqual(['template']);
  });
});

describe('withoutPremium', () => {
  it('switches the Premium choices to free ones and keeps the rest', () => {
    const premium = design({
      templateId: 'executive',
      accent: '#1d4ed8',
      font: 'garamond',
      density: 'compact',
      fineTune: { margin: 10, lineHeight: 1.3, sectionGap: null },
      hiddenItems: ['projects:x1'],
      headline: 'Head of operations',
      contact: {
        email: true,
        phone: false,
        location: true,
        altEmail: false,
        altPhone: false,
        pronouns: false,
        address: false,
        hiddenLinks: [],
      },
      include: { availability: false, personal: false, careerBreak: false, declaration: true },
    });
    const free = withoutPremium(premium, catalogue);
    expect(premiumFeaturesOf(free, catalogue)).toEqual([]);
    expect(free.templateId).toBe('classic');
    expect(free.density).toBe('compact');
    expect(free.contact.phone).toBe(false);
    expect(free.include.declaration).toBe(true);
    expect(free.headline).toBeNull();
    expect(free.hiddenItems).toEqual([]);
  });

  it('leaves a free design as it is', () => {
    const free = design({ templateId: 'slate', accent: '#1e5caf', font: 'inter' });
    expect(sameDesign(withoutPremium(free, catalogue), free)).toBe(true);
  });
});

describe('estimatePages', () => {
  const a4 = { heightMm: 297, marginTopMm: 15, marginBottomMm: 15 };
  const mm = 96 / 25.4;

  it('counts a sheet no taller than a page as one page', () => {
    expect(estimatePages(297 * mm, a4)).toBe(1);
    expect(estimatePages(200 * mm, a4)).toBe(1);
  });

  it('counts the pages the content runs to', () => {
    // Content of a page and a half on the continuous sheet
    const usable = (297 - 30) * mm;
    expect(estimatePages(30 * mm + usable * 1.5, a4)).toBe(2);
    expect(estimatePages(30 * mm + usable * 2.2, a4)).toBe(3);
  });
});
