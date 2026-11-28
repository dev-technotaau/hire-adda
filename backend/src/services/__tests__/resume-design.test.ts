/**
 * The resume builder's designs (25 Nov 2026): what a client sends is read
 * safely (resume-design.ts), Premium choices are named exactly and can be
 * switched back, colours stay readable (resume-theme.ts), the design shapes
 * what prints (resume-view.ts), every template renders any design
 * (templates/resume), and the plain-text copy follows it (resume-text.ts).
 */
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { RESUME_TEMPLATES } from '../../config/resume-templates';
import { DEMO_RESUME, DEMO_PHOTO } from '../resume-demo';
import {
  defaultDesign,
  normalizeDesign,
  premiumFeaturesUsed,
  withoutPremiumFeatures,
  type ResumeDesignSettings,
} from '../resume-design';
import { contrast, resumeTheme, ACCENT_PALETTE, FREE_COLOUR_COUNT } from '../resume-theme';
import {
  buildResumeView,
  dateRange,
  defaultSectionOrder,
  displayDate,
  entryKey,
  mergeOrder,
  resumeOutline,
} from '../resume-view';
import { resumeRenderer } from '../resume-render';
import { resumePlainText } from '../resume-text';
import { pageGeometry } from '../resume-styles';
import { getResumeTemplate } from '../../config/resume-templates';
import type { ResumeData } from '../resume-document';

const design = (over: Record<string, unknown> = {}): ResumeDesignSettings =>
  normalizeDesign({ ...defaultDesign('classic'), ...over });

describe('reading a design a client sent', () => {
  it('falls back to the defaults for anything missing or wrong', () => {
    const d = normalizeDesign({
      templateId: 'nope',
      accent: 'red',
      font: 'comic-sans',
      fontSize: 'xl',
      density: 7,
      fineTune: { margin: 200, lineHeight: 'tall', sectionGap: 0.73 },
      pageSize: 'A3',
      photo: { show: 'yes', shape: 'star' },
      sections: { order: ['experience', 'nope', 'experience'], titles: { summary: '  ' } },
      hiddenItems: ['experience:abc', 'bad key', 42],
      extra: 'ignored',
    });
    expect(d.templateId).toBe('classic');
    expect(d.accent).toBeNull();
    expect(d.font).toBeNull();
    expect(d.fontSize).toBe('md');
    expect(d.density).toBe('balanced');
    expect(d.fineTune).toEqual({ margin: 24, lineHeight: null, sectionGap: 0.7 });
    expect(d.pageSize).toBe('A4');
    expect(d.photo).toEqual({ show: null, shape: 'circle' });
    expect(d.sections.order).toEqual(['experience']);
    expect(d.sections.titles).toEqual({});
    expect(d.hiddenItems).toEqual(['experience:abc']);
    expect(d).not.toHaveProperty('extra');
  });

  it('keeps text tidy: one line for titles, capped, control characters out', () => {
    const d = normalizeDesign({
      headline: 'Data\u0000 analyst\n\n with SQL',
      summary: 'Line one\r\n\r\n\r\n\r\nLine two',
      sections: { titles: { summary: 'Career Objective', skills: 'Skills' } },
      declarationPlace: 'x'.repeat(200),
    });
    expect(d.headline).toBe('Data analyst with SQL');
    expect(d.summary).toBe('Line one\n\nLine two');
    // A heading equal to the standard one isn't a rename
    expect(d.sections.titles).toEqual({ summary: 'Career Objective' });
    expect(d.declarationPlace).toHaveLength(60);
  });

  it('lets only sections that read in a sidebar move columns', () => {
    const d = normalizeDesign({
      sections: { placement: { skills: 'main', experience: 'side', languages: 'nowhere' } },
    });
    expect(d.sections.placement).toEqual({ skills: 'main' });
  });
});

describe('free and Premium', () => {
  it('names nothing for a free design', () => {
    expect(premiumFeaturesUsed(defaultDesign('classic'))).toEqual([]);
    expect(premiumFeaturesUsed(defaultDesign('slate'))).toEqual([]);
    expect(
      premiumFeaturesUsed(
        design({
          accent: ACCENT_PALETTE[FREE_COLOUR_COUNT - 1].hex,
          font: 'source',
          fontSize: 'lg',
          density: 'compact',
          pageSize: 'LETTER',
          dateFormat: 'YYYY',
          photo: { show: true, shape: 'square' },
          skillStyle: 'tags',
          linkStyle: 'label',
          contact: { email: true, phone: false, location: false, hiddenLinks: ['github'] },
          sections: {
            order: ['education', 'summary'],
            hidden: ['awards'],
            titles: { summary: 'Career Objective' },
          },
          include: { availability: false, personal: true, declaration: true },
        })
      )
    ).toEqual([]);
  });

  it('names each Premium choice', () => {
    const used = premiumFeaturesUsed(
      normalizeDesign({
        ...defaultDesign('modern'),
        accent: '#123456',
        font: 'garamond',
        fineTune: { margin: 12 },
        sidebar: 'right',
        sections: { placement: { education: 'side' } },
        skillStyle: 'dots',
        hiddenItems: ['experience:abc'],
        headline: 'Product manager',
        summary: 'About me',
      })
    );
    expect(used).toEqual([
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

  it('counts a template’s own font and skill style as part of the template', () => {
    // Executive is Premium anyway; its own Garamond isn't a second Premium choice
    expect(premiumFeaturesUsed(design({ templateId: 'executive', font: 'garamond' }))).toEqual([
      'template',
    ]);
    // Modern shows skills as bars itself
    expect(premiumFeaturesUsed(design({ templateId: 'modern', skillStyle: 'bars' }))).toEqual([
      'template',
    ]);
  });

  it('switches a Premium design to free choices and keeps the rest', () => {
    const premium = normalizeDesign({
      ...defaultDesign('duo'),
      accent: '#123456',
      font: 'playfair',
      density: 'compact',
      fineTune: { margin: 10 },
      hiddenItems: ['projects:x1'],
      headline: 'Hotel operations',
      contact: { phone: false },
      include: { declaration: true },
    });
    const free = withoutPremiumFeatures(premium, 'slate');
    expect(premiumFeaturesUsed(free)).toEqual([]);
    expect(free.templateId).toBe('slate');
    expect(free.density).toBe('compact');
    expect(free.contact.phone).toBe(false);
    expect(free.include.declaration).toBe(true);
    expect(free.accent).toBeNull();
    expect(free.headline).toBeNull();
  });
});

describe('colours from one accent', () => {
  it('keeps text readable whatever the colour', () => {
    for (const hex of ['#ffeb3b', '#a3e635', '#22d3ee', '#ffffff', '#1e5caf', '#111827']) {
      const theme = resumeTheme(hex);
      expect(contrast(theme.ink, '#ffffff')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme.dark, '#ffffff')).toBeGreaterThanOrEqual(7);
      expect(contrast(theme.onAccent, theme.accent)).toBeGreaterThanOrEqual(
        contrast(theme.onAccent === '#ffffff' ? '#111827' : '#ffffff', theme.accent)
      );
    }
  });

  it('offers a palette that reads at 4.5:1 or better', () => {
    for (const c of ACCENT_PALETTE) expect(contrast(c.hex, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('what the design prints', () => {
  it('writes dates in the chosen style', () => {
    expect(displayDate('2022-04', 'MMMM_YYYY')).toBe('April 2022');
    expect(displayDate('2022-04', 'MM_YYYY')).toBe('04/2022');
    expect(displayDate('2022-04-15', 'YYYY')).toBe('2022');
    expect(dateRange('2019-07', '2019-12', false, 'YYYY')).toBe('2019');
    expect(dateRange('2022-04', 'Present', true, 'MM_YYYY')).toBe('04/2022 – Present');
  });

  it('puts education and projects first for someone starting out', () => {
    const fresher: ResumeData = {
      ...DEMO_RESUME,
      experience: undefined,
      experienceYears: undefined,
    };
    const order = defaultSectionOrder(getResumeTemplate('classic'), fresher);
    expect(order.indexOf('education')).toBeLessThan(order.indexOf('experience'));
    expect(order.indexOf('projects')).toBeLessThan(order.indexOf('experience'));
    const view = buildResumeView(fresher, defaultDesign('classic'), { mode: 'pdf' });
    expect(view.sections.all.find((s) => s.id === 'summary')?.title).toBe('Career Objective');
  });

  it('keeps a moved order and puts new sections where the template had them', () => {
    expect(mergeOrder(['b', 'a'], ['a', 'b', 'c', 'd'])).toEqual(['b', 'a', 'c', 'd']);
    expect(mergeOrder(['c'], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
  });

  it('leaves off what the candidate hid: sections, entries, contact details, links', () => {
    const firstJob = entryKey(
      'experience',
      DEMO_RESUME.experience![0].title,
      DEMO_RESUME.experience![0].company,
      DEMO_RESUME.experience![0].startDate
    );
    const view = buildResumeView(
      DEMO_RESUME,
      design({
        sections: { hidden: ['patents'], titles: { awards: 'Honours' } },
        hiddenItems: [firstJob],
        contact: { phone: false, hiddenLinks: ['medium'] },
        include: { availability: false, personal: false, declaration: true },
        declarationPlace: 'Pune',
      }),
      { mode: 'pdf', now: new Date('2026-11-25T06:00:00Z') }
    );
    const ids = view.sections.all.map((s) => s.id);
    expect(ids).not.toContain('patents');
    expect(ids).not.toContain('availability');
    expect(ids).not.toContain('personal');
    expect(view.sections.all.find((s) => s.id === 'awards')?.title).toBe('Honours');
    const experience = view.sections.all.find((s) => s.id === 'experience') as unknown as {
      items: Array<{ company: string }>;
    };
    expect(experience.items.map((e) => e.company)).not.toContain('Orbit Payments');
    expect(view.contact.map((c) => c.kind)).toEqual([
      'email',
      'location',
      'linkedin',
      'github',
      'portfolio',
    ]);
    expect(view.sections.all.find((s) => s.id === 'declaration')).toMatchObject({
      place: 'Pune',
      date: '25 Nov 2026',
      name: 'Aarav Mehta',
    });
  });

  it('keeps hidden things hidden everywhere: the glance strip, the years line, the place', () => {
    const view = buildResumeView(
      DEMO_RESUME,
      design({
        sections: { hidden: ['experience', 'education'] },
        contact: { location: false },
        include: { availability: false, declaration: true },
      }),
      { mode: 'pdf' }
    );
    expect(view.glance).toEqual([]);
    expect(view.person.experienceText).toBeUndefined();
    expect(view.sections.all.find((s) => s.id === 'declaration')).toMatchObject({
      place: undefined,
    });
    const shown = buildResumeView(DEMO_RESUME, design(), { mode: 'pdf' });
    expect(shown.glance.map((g) => g.label)).toEqual([
      'Experience',
      'Current role',
      'Education',
      'Notice period',
    ]);
  });

  it('puts contact details in rows of at most three, details first', () => {
    const view = buildResumeView(DEMO_RESUME, design(), { mode: 'pdf' });
    expect(view.contactRows.map((row) => row.map((c) => c.kind))).toEqual([
      ['email', 'phone', 'location'],
      ['linkedin', 'github', 'portfolio'],
      ['medium'],
    ]);
  });

  it('groups roles in a row at one employer', () => {
    const data: ResumeData = {
      ...DEMO_RESUME,
      experience: [
        {
          title: 'Lead',
          company: 'Acme',
          startDate: '2023-01',
          endDate: 'Present',
          current: true,
          description: '',
        },
        {
          title: 'Engineer',
          company: 'acme ',
          startDate: '2020-01',
          endDate: '2022-12',
          description: '',
        },
        {
          title: 'Intern',
          company: 'Other',
          startDate: '2019-01',
          endDate: '2019-06',
          description: '',
        },
      ],
    };
    const view = buildResumeView(data, defaultDesign('classic'), { mode: 'pdf' });
    const experience = view.sections.all.find((s) => s.id === 'experience') as unknown as {
      groups: Array<{ multi: boolean; dates: string; roles: unknown[] }>;
    };
    expect(experience.groups).toHaveLength(2);
    expect(experience.groups[0]).toMatchObject({ multi: true, dates: 'Jan 2020 – Present' });
    expect(experience.groups[0].roles).toHaveLength(2);
  });

  it('puts sidebar sections in the sidebar, and moves them on request', () => {
    const base = buildResumeView(DEMO_RESUME, defaultDesign('modern'), { mode: 'pdf' });
    expect(base.sections.side.map((s) => s.id)).toContain('skills');
    const moved = buildResumeView(
      DEMO_RESUME,
      normalizeDesign({ ...defaultDesign('modern'), sections: { placement: { skills: 'main' } } }),
      { mode: 'pdf' }
    );
    expect(moved.sections.main.map((s) => s.id)).toContain('skills');
  });

  it('lists every section and entry for the panel, hidden ones included', () => {
    const outline = resumeOutline(
      DEMO_RESUME,
      design({ sections: { hidden: ['patents'] }, include: { personal: false } })
    );
    const patents = outline.sections.find((s) => s.id === 'patents');
    expect(patents?.hidden).toBe(true);
    expect(outline.sections.find((s) => s.id === 'personal')?.hidden).toBe(true);
    expect(outline.sections.find((s) => s.id === 'experience')?.items.length).toBe(3);
  });
});

describe('the templates with any design', () => {
  const custom = (id: string) =>
    normalizeDesign({
      ...defaultDesign(id),
      accent: '#a3e635',
      font: 'playfair',
      fontSize: 'lg',
      density: 'airy',
      pageSize: 'LETTER',
      dateFormat: 'MMMM_YYYY',
      photo: { show: true, shape: 'rounded' },
      skillStyle: 'dots',
      linkStyle: 'label',
      sections: { titles: { experience: 'Career' } },
      include: { availability: true, personal: true, declaration: true },
    });

  it.each(RESUME_TEMPLATES.map((t) => t.id))('%s renders a customised design safely', (id) => {
    const { html, page } = resumeRenderer.render(DEMO_RESUME, custom(id), {
      mode: 'pdf',
      photo: DEMO_PHOTO,
      now: new Date('2026-11-25T06:00:00Z'),
    });
    expect(html).toContain('Content-Security-Policy');
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('Aarav Mehta');
    expect(html).toContain('Career');
    expect(html).toContain('April 2022');
    expect(html).toContain('I hereby declare');
    expect(html).toContain("font-family:'Playfair Display'");
    expect(page.widthMm).toBeCloseTo(215.9);
  });

  it('marks a locked design and never lets it print', () => {
    const { html } = resumeRenderer.render(DEMO_RESUME, defaultDesign('studio'), {
      mode: 'preview',
      locked: true,
    });
    expect(html).toContain('rs-is-locked');
    expect(html).toContain('@media print{body.rs-is-locked');
  });

  it('escapes what a candidate typed', () => {
    const { html } = resumeRenderer.render(
      { ...DEMO_RESUME, fullName: '<img src=x onerror=alert(1)>' },
      design({ headline: '<b>bold</b>' }),
      { mode: 'pdf' }
    );
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>bold</b>');
  });

  it('sizes the page and margins from the design', () => {
    expect(
      pageGeometry(getResumeTemplate('classic'), design({ density: 'compact' }))
    ).toMatchObject({
      widthMm: 210,
      heightMm: 297,
      marginXMm: 13,
      bleed: false,
    });
    expect(
      pageGeometry(getResumeTemplate('executive'), design({ fineTune: { margin: 20 } })).marginXMm
    ).toBe(20);
    expect(pageGeometry(getResumeTemplate('horizon'), design()).bleed).toBe(true);
  });
});

describe('the resume as plain text', () => {
  it('follows the design: order, headings, what shows', () => {
    const text = resumePlainText(
      DEMO_RESUME,
      design({
        sections: {
          order: ['skills', 'summary'],
          hidden: ['patents'],
          titles: { skills: 'Toolkit' },
        },
        contact: { phone: false },
      })
    );
    expect(text.startsWith('Aarav Mehta\n')).toBe(true);
    expect(text).not.toContain('+91 98765 43210');
    expect(text.indexOf('TOOLKIT')).toBeLessThan(text.indexOf('SUMMARY'));
    expect(text).not.toContain('Method for routing payments');
    expect(text).toContain('Cut payment failure rate');
  });
});
