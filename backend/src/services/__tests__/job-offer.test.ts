/**
 * A job's offer and its words (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md):
 * job-benefits.ts keeps the list, its names in jobPerks and the two old
 * switches in step, and gives job pages the company's items they may show;
 * job-moderation.ts screens every word a job shows, on posting and on edits.
 */
// DOMPurify loads jsdom, an ES module Jest can't require (as skills-list.schema.test);
// this one takes every tag out, as the real one does for plain text
jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (dirty: string) => String(dirty).replace(/<[^>]*>/g, '') },
  clearWindow: () => undefined,
}));
jest.mock('../moderation.service', () => ({
  moderationService: {
    screenContent: (text: string) => {
      const flaggedTerms = ['scamword', 'fraudword'].filter((t) => text.includes(t));
      return {
        isClean: flaggedTerms.length === 0,
        flaggedTerms,
        severity: flaggedTerms.length >= 2 ? 'medium' : flaggedTerms.length ? 'low' : 'none',
      };
    },
  },
}));

import { syncJobOffer, withCompanyOffer } from '../job-benefits';
import {
  assertBenefitItemsClean,
  assertJobContentClean,
  jobScreenText,
  touchesScreenedText,
} from '../job-moderation';

describe('syncJobOffer', () => {
  it('keeps the names and the two switches in step with a list', () => {
    const data: Record<string, any> = {
      benefitItems: [
        { key: 'pf', note: '12% of basic' },
        { key: 'accommodation' },
        { key: 'hybrid_work' },
        { key: 'custom', label: 'Diwali hamper', group: 'culture' },
      ],
    };
    syncJobOffer(data);
    expect(data.benefitItems).toEqual([
      { key: 'pf', note: '12% of basic' },
      { key: 'accommodation' },
      { key: 'custom', label: 'Diwali hamper', group: 'culture' },
    ]);
    expect(data.jobPerks).toEqual([
      'Provident Fund (PF)',
      'Accommodation provided',
      'Diwali hamper',
    ]);
    expect(data.accommodationProvided).toBe(true);
    expect(data.relocationAssistance).toBe(false);
  });

  it('adds the item of a switch turned on beside a list', () => {
    const data: Record<string, any> = { benefitItems: [{ key: 'pf' }], relocationAssistance: true };
    syncJobOffer(data);
    expect(data.benefitItems).toEqual([{ key: 'pf' }, { key: 'relocation_assistance' }]);
    expect(data.relocationAssistance).toBe(true);
  });

  it('lets a list decide over a switch turned off', () => {
    const data: Record<string, any> = {
      benefitItems: [{ key: 'accommodation' }],
      accommodationProvided: false,
    };
    syncJobOffer(data);
    expect(data.accommodationProvided).toBe(true);
  });

  it('folds an older caller’s perks in, keeping the job’s two items', () => {
    const data: Record<string, any> = { jobPerks: ['Cab Facility', 'Foosball table'] };
    syncJobOffer(data, {
      benefitItems: [{ key: 'accommodation' }, { key: 'pf' }],
      jobPerks: ['Accommodation provided', 'Provident Fund (PF)'],
      accommodationProvided: true,
      relocationAssistance: false,
    });
    expect(data.benefitItems).toEqual([
      { key: 'cab_pickup_drop' },
      { key: 'custom', label: 'Foosball table', group: 'culture' },
      { key: 'accommodation' },
    ]);
    expect(data.accommodationProvided).toBe(true);
  });

  it('turns a job’s old switches and perks into its list when only a switch is sent', () => {
    const data: Record<string, any> = { relocationAssistance: false };
    syncJobOffer(data, {
      benefitItems: null,
      jobPerks: ['Free Meals'],
      accommodationProvided: true,
      relocationAssistance: true,
    });
    expect(data.benefitItems).toEqual([{ key: 'free_meals' }, { key: 'accommodation' }]);
    expect(data.relocationAssistance).toBe(false);
    expect(data.jobPerks).toEqual(['Free meals', 'Accommodation provided']);
  });

  it('leaves an edit that touches none of it alone', () => {
    const data: Record<string, any> = { title: 'Accountant' };
    syncJobOffer(data);
    expect(data).toEqual({ title: 'Accountant' });
  });
});

describe('withCompanyOffer', () => {
  const company = {
    id: 'c1',
    companyName: 'Acme',
    benefitItems: [{ key: 'pf' }, { key: 'wfh_days' }],
    benefits: ['Old chip'],
    structuredPerks: null,
  };

  it('gives the job the company’s items it shows, and takes the raw fields off', () => {
    const out = withCompanyOffer({ id: 'j1', isConfidential: false, company });
    expect(out.companyBenefitItems).toEqual([{ key: 'pf' }]);
    expect(out.company).toEqual({ id: 'c1', companyName: 'Acme' });
  });

  it('shows none on a confidential or client job', () => {
    expect(withCompanyOffer({ isConfidential: true, company }).companyBenefitItems).toEqual([]);
    expect(
      withCompanyOffer({ clientCompanyName: 'Client Co', company }).companyBenefitItems
    ).toEqual([]);
  });
});

describe('job moderation', () => {
  it('reads every word a job shows', () => {
    const text = jobScreenText({
      title: 'Clerk',
      role: 'Office clerk',
      summary: 'Short summary',
      keyTechnicalSkills: '<p>Tally <strong>ERP</strong></p>',
      preferredSkillsText: '<ul><li>GST</li></ul>',
      walkInInstructions: 'Bring your CV',
      jobPerks: ['Cab'],
      benefitItems: [
        { key: 'pf', note: 'from day one' },
        { key: 'custom', label: 'Diwali hamper', group: 'culture' },
      ],
      screeningQuestions: [{ question: 'Can you join?', options: ['Yes', { label: 'Later' }] }],
    });
    for (const word of [
      'Office clerk',
      'Short summary',
      'ERP',
      'GST',
      'Bring your CV',
      'from day one',
      'Diwali hamper',
      'Can you join?',
      'Later',
    ]) {
      expect(text).toContain(word);
    }
    expect(text).not.toContain('<strong>');
  });

  it('refuses a job with prohibited terms anywhere', () => {
    expect(() =>
      assertJobContentClean({
        title: 'Clerk',
        benefitItems: [{ key: 'custom', label: 'scamword', group: 'pay', note: 'fraudword' }],
      })
    ).toThrow(/prohibited terms/);
    expect(() => assertJobContentClean({ title: 'Clerk', summary: 'scamword only' })).not.toThrow();
  });

  it('knows which edits change what candidates read', () => {
    expect(touchesScreenedText({ summary: 'x' })).toBe(true);
    expect(touchesScreenedText({ benefitItems: [] })).toBe(true);
    expect(touchesScreenedText({ screeningQuestions: [] })).toBe(true);
    expect(touchesScreenedText({ status: 'CLOSED', salaryMin: 3 })).toBe(false);
  });
});

describe("a company's own benefit items", () => {
  it('are screened as a job is, names and notes', () => {
    expect(() =>
      assertBenefitItemsClean([
        { key: 'custom', label: 'scamword offer', group: 'pay' },
        { key: 'pf', note: 'fraudword' },
      ])
    ).toThrow(/prohibited terms/);
    expect(() => assertBenefitItemsClean([{ key: 'pf', note: 'From day one' }])).not.toThrow();
    expect(() => assertBenefitItemsClean([])).not.toThrow();
  });
});
