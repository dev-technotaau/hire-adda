/**
 * The list the console locks (platform-templates.ts) against the messages the
 * app sends (index.ts). The compiler already stops a message whose name isn't on
 * the list; this stops a name staying locked after its message is gone, and a
 * message going out in a language the lock doesn't know.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  PLATFORM_WHATSAPP_LANGUAGE,
  PLATFORM_WHATSAPP_TEMPLATES,
  assertNotPlatformTemplate,
  isPlatformTemplate,
} from '../platform-templates';

const source = readFileSync(join(__dirname, '..', 'index.ts'), 'utf8');
const every = (pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]);

describe('the platform’s own WhatsApp templates', () => {
  it('are exactly the ones the app sends', () => {
    const sent = every(/\btemplateName: '([a-z0-9_]+)'/g);

    expect(sent.length).toBeGreaterThan(70);
    expect([...PLATFORM_WHATSAPP_TEMPLATES].sort()).toEqual([...new Set(sent)].sort());
    expect(new Set(PLATFORM_WHATSAPP_TEMPLATES).size).toBe(PLATFORM_WHATSAPP_TEMPLATES.length);
  });

  it('all go out in the language the lock is for', () => {
    expect([...new Set(every(/\blanguageCode: '([^']+)'/g))]).toEqual([PLATFORM_WHATSAPP_LANGUAGE]);
  });

  it('are told apart from a copy in another language and from a campaign’s own', () => {
    expect(isPlatformTemplate({ name: 'job_alert', language: 'en' })).toBe(true);
    expect(isPlatformTemplate({ name: 'job_alert', language: 'hi' })).toBe(false);
    expect(isPlatformTemplate({ name: 'diwali_offer', language: 'en' })).toBe(false);
  });

  it('refuse a change once they are at Meta, naming the template and the change', () => {
    const atMeta = { name: 'auth_otp', language: 'en', metaId: 'M1' };
    const refusal = (change: 'edited' | 'deleted') => {
      try {
        assertNotPlatformTemplate(atMeta, change);
        return null;
      } catch (e) {
        return e;
      }
    };

    expect(refusal('deleted')).toMatchObject({
      statusCode: 409,
      code: 'WA_TEMPLATE_PLATFORM',
      message: 'Hire Adda sends "auth_otp" itself, so it can\'t be deleted here.',
    });
    expect(refusal('edited')).toMatchObject({ message: expect.stringContaining('be edited here') });
  });

  it('leave a draft that never reached Meta, and everything else, alone', () => {
    expect(() =>
      assertNotPlatformTemplate({ name: 'auth_otp', language: 'en', metaId: null }, 'deleted')
    ).not.toThrow();
    expect(() =>
      assertNotPlatformTemplate({ name: 'diwali_offer', language: 'en', metaId: 'M2' }, 'deleted')
    ).not.toThrow();
  });
});
