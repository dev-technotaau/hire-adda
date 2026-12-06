/**
 * The sign-in FAQs in every language (5 Dec 2026): a mistyped translation key
 * falls back to English without a word, so each locale is checked to carry
 * its own text for the new entry and the updated forgotten-password answer.
 */
import { findFaqById, SUPPORTED_LOCALES } from '@/data/faqs';

const english = (id: string) => findFaqById(id, 'en');
const locales = SUPPORTED_LOCALES.map(({ code }) => code).filter((code) => code !== 'en');

describe('the sign-in FAQs', () => {
  it('say in English that a verified mobile number signs in and resets a password', () => {
    expect(english('sign-in-mobile')).toMatchObject({
      question: 'Can I sign in with my mobile number?',
      pageContexts: ['login', 'login-candidate', 'login-employer'],
    });
    expect(english('forgot-password')?.answer).toContain('verified mobile number');
  });

  it.each(locales)('are translated in %s', (locale) => {
    for (const id of ['sign-in-mobile', 'forgot-password']) {
      const entry = findFaqById(id, locale);
      expect(entry?.question).toBeTruthy();
      expect(entry?.question).not.toBe(english(id)?.question);
      expect(entry?.answer).not.toBe(english(id)?.answer);
      // The code goes by text as well as by email, in every language
      expect(entry?.answer).toContain('SMS');
      expect(entry?.answer).toContain('verified');
    }
  });
});
