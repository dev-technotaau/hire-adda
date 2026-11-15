/**
 * The WhatsApp side of the set-up and profile reminders: the details still
 * missing in a few words, and the two notices as they go to Meta (worded and
 * named so Meta files them as UTILITY: an account notice, nothing asked).
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { missingInShort } from '../employer-onboarding-reminders';
import {
  companyRegistrationIncompleteWhatsapp,
  profileLastUpdatedWhatsapp,
} from '../../templates/whatsapp';

const base = {
  hasCompany: true,
  accountType: 'COMPANY',
  hiringType: 'OWN',
  hasIndustry: true,
  hasPan: true,
};

describe('missingInShort', () => {
  it('names what is still missing, joined as a sentence would', () => {
    expect(missingInShort({ ...base, hasIndustry: false, hasPan: false })).toBe('industry and PAN');
    expect(missingInShort({ ...base, accountType: null, hasIndustry: false, hasPan: false })).toBe(
      'account type, industry and PAN'
    );
    expect(missingInShort({ ...base, hiringType: null })).toBe('hiring type');
    expect(missingInShort({ ...base, hasCompany: false })).toBe('company name and details');
  });
});

describe('the WhatsApp notices', () => {
  it('sends the registration notice with the company, what is missing and the link', () => {
    const t = companyRegistrationIncompleteWhatsapp(
      'Acme Corp',
      'industry and PAN',
      '/employer/onboarding'
    );
    expect(t.templateName).toBe('company_registration_incomplete');
    expect(t.components?.[0]).toEqual({
      type: 'body',
      parameters: [
        { type: 'text', text: 'Acme Corp' },
        { type: 'text', text: 'industry and PAN' },
      ],
    });
    expect(t.components?.[1]).toMatchObject({ type: 'button', sub_type: 'url', index: '0' });
  });

  it('sends the profile notice with the date it was last saved', () => {
    const t = profileLastUpdatedWhatsapp('14 Nov 2025', '/candidate/profile');
    expect(t.templateName).toBe('profile_last_updated');
    expect(t.components?.[0]).toEqual({
      type: 'body',
      parameters: [{ type: 'text', text: '14 Nov 2025' }],
    });
  });
});
