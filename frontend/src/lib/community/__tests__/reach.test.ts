import { reachesSomeone, reachType } from '../reach';

/**
 * Links that reach a person are buttons, so their numbers and emails are
 * never in an address an analytics tag can read (docs/community-feed/
 * PLAN.md 7.1).
 */

describe('links that reach someone', () => {
  it.each([
    ['tel:+919876543210', 'call'],
    ['TEL:9876543210', 'call'],
    ['sms:+919876543210', 'call'],
    ['mailto:hr@abc.in?subject=Job', 'email'],
    ['https://wa.me/919876543210?text=Hi', 'whatsapp'],
    ['https://www.wa.me/919876543210', 'whatsapp'],
    ['https://wa.link/abc123', 'whatsapp'],
    ['https://api.whatsapp.com/send?phone=919876543210', 'whatsapp'],
    ['whatsapp://send?phone=919876543210', 'whatsapp'],
    ['https://t.me/+919876543210', 'link'],
  ])('%s is one, counted as %s', (href, type) => {
    expect(reachesSomeone(href)).toBe(true);
    expect(reachType(href)).toBe(type);
  });

  it.each([
    'https://example.com/jobs?tel=1',
    'https://chat.whatsapp.com/AbCdEf',
    'https://www.whatsapp.com/channel/abc',
    'https://notwa.me/919876543210',
    '/community?tag=walkin',
    '',
  ])('%s opens a page', (href) => {
    expect(reachesSomeone(href)).toBe(false);
  });
});
