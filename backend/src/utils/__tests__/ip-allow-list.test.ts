/** Tests for the address allow-list a conversion key may carry (src/utils/ip-allow-list.ts). */

import { ipAllowed } from '../ip-allow-list';

describe('ipAllowed', () => {
  it('allows any address when the list is empty', () => {
    expect(ipAllowed('203.0.113.7', [])).toBe(true);
    expect(ipAllowed(undefined, [])).toBe(true);
  });

  it('matches exact addresses, IPv4 and IPv6', () => {
    expect(ipAllowed('203.0.113.7', ['203.0.113.7'])).toBe(true);
    expect(ipAllowed('2001:db8::1', ['2001:DB8::1'])).toBe(true);
    expect(ipAllowed('203.0.113.8', ['203.0.113.7'])).toBe(false);
  });

  it('matches an IPv6 address however it is written', () => {
    expect(ipAllowed('2001:db8::1', ['2001:0DB8:0:0:0:0:0:1'])).toBe(true);
    expect(ipAllowed('2001:db8:0:0:1::', ['2001:db8::1:0:0:0'])).toBe(true);
    expect(ipAllowed('::1', ['0:0:0:0:0:0:0:1'])).toBe(true);
    expect(ipAllowed('2001:db8::2', ['2001:db8::1'])).toBe(false);
  });

  it('reads the IPv6 form of an IPv4 address as that address, on either side', () => {
    expect(ipAllowed('::ffff:203.0.113.7', ['203.0.113.7'])).toBe(true);
    expect(ipAllowed('203.0.113.7', ['::ffff:203.0.113.7'])).toBe(true);
    expect(ipAllowed('::ffff:203.0.113.8', ['203.0.113.7'])).toBe(false);
  });

  it('matches IPv4 ranges, the IPv6 form of an IPv4 address included', () => {
    expect(ipAllowed('203.0.113.200', ['203.0.113.0/24'])).toBe(true);
    expect(ipAllowed('::ffff:203.0.113.200', ['203.0.113.0/24'])).toBe(true);
    expect(ipAllowed('203.0.114.1', ['203.0.113.0/24'])).toBe(false);
    expect(ipAllowed('8.8.8.8', ['0.0.0.0/0'])).toBe(true);
  });

  it('refuses a caller with no address when the list is set', () => {
    expect(ipAllowed(null, ['203.0.113.7'])).toBe(false);
  });
});
