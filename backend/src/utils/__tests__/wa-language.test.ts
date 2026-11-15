/** Tests for the customer's language, read from their message (src/utils/wa-language.ts). */

import { detectLanguage, languageAttribute } from '../wa-language';

describe('detectLanguage', () => {
  it('names the language by the script it is written in', () => {
    expect(detectLanguage('मुझे नौकरी चाहिए')).toBe('hi');
    expect(detectLanguage('எனக்கு வேலை வேண்டும்')).toBe('ta');
    expect(detectLanguage('నాకు ఉద్యోగం కావాలి')).toBe('te');
    expect(detectLanguage('আমার একটি চাকরি দরকার')).toBe('bn');
  });

  it('reads Hindi written in Latin letters as Hindi, and other Latin text as English', () => {
    expect(detectLanguage('mujhe naukri chahiye')).toBe('hi');
    expect(detectLanguage('I am looking for a job')).toBe('en');
  });

  it('says nothing for an emoji, a number or a stray letter', () => {
    expect(detectLanguage('👍')).toBeNull();
    expect(detectLanguage('12345')).toBeNull();
    expect(detectLanguage('k')).toBeNull();
    expect(detectLanguage(null)).toBeNull();
  });
});

describe('languageAttribute', () => {
  it("reads a contact's language as a code or a name", () => {
    expect(languageAttribute({ language: 'hi' })).toBe('hi');
    expect(languageAttribute({ language: 'Tamil' })).toBe('ta');
    expect(languageAttribute({ language: 'Klingon' })).toBeNull();
    expect(languageAttribute(null)).toBeNull();
  });
});
