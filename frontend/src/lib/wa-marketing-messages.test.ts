/**
 * Tests for the tap-target eligibility check (whatsapp-template-vars) and the
 * delivery-deadline wording (wa-marketing-messages).
 *
 * The send forms only offer a tap target where Meta accepts one; offering it on
 * a template Meta refuses it for fails the whole message at send time.
 */
import { templateSupportsTapTarget } from './whatsapp-template-vars';
import { describeTtl } from './wa-marketing-messages';

const link = { type: 'URL', text: 'Shop', url: 'https://example.com' };

describe('templateSupportsTapTarget', () => {
  it('accepts a text-only or image template with a link button', () => {
    expect(
      templateSupportsTapTarget([
        { type: 'BODY', text: 'Hi' },
        { type: 'BUTTONS', buttons: [link] },
      ]),
    ).toBe(true);
    expect(
      templateSupportsTapTarget([
        { type: 'HEADER', format: 'IMAGE' },
        { type: 'BODY', text: 'Hi' },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'No' }, link] },
      ]),
    ).toBe(true);
  });

  it('refuses a template without a link button', () => {
    expect(
      templateSupportsTapTarget([
        { type: 'BODY', text: 'Hi' },
        { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Yes' }] },
      ]),
    ).toBe(false);
  });

  it('refuses video, document and carousel templates', () => {
    expect(
      templateSupportsTapTarget([
        { type: 'HEADER', format: 'VIDEO' },
        { type: 'BODY', text: 'Hi' },
        { type: 'BUTTONS', buttons: [link] },
      ]),
    ).toBe(false);
    expect(
      templateSupportsTapTarget([
        { type: 'BODY', text: 'Hi' },
        { type: 'CAROUSEL', cards: [] },
      ]),
    ).toBe(false);
  });
});

describe('describeTtl', () => {
  it('reads seconds as the largest whole unit', () => {
    expect(describeTtl(43_200)).toBe('12 hours');
    expect(describeTtl(2_592_000)).toBe('30 days');
    expect(describeTtl(86_400)).toBe('1 day');
    expect(describeTtl(600)).toBe('10 min');
    expect(describeTtl(45)).toBe('45 s');
    expect(describeTtl(null)).toBe('Meta default');
  });
});
