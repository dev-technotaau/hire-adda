/**
 * The engine's SSRF guard (ingest/http/safe-host.ts): super-admins type
 * source URLs and the worker runs inside the cluster, so internal names,
 * private and metadata addresses, other schemes and credentials are refused.
 * Only cases that need no DNS lookup are tested here.
 */
import { isPrivateAddress, unsafeUrlReason } from '../safe-host';

describe('isPrivateAddress', () => {
  it.each([
    '10.0.0.5',
    '127.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '198.18.0.1',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:10.0.0.5',
  ])('treats %s as private', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '145.223.19.154', '172.32.0.1', '100.128.0.1', '2606:4700::1111'])(
    'treats %s as public',
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    }
  );

  it('treats anything that is not an address as unsafe', () => {
    expect(isPrivateAddress('example.com')).toBe(true);
  });
});

describe('unsafeUrlReason', () => {
  it.each([
    ['ftp://example.com/feed.xml', 'ftp: URLs are not fetched'],
    ['https://user:secret@example.com/feed', 'credentials in the URL are not allowed'],
    ['http://localhost:8080/feed', 'localhost is an internal host name'],
    [
      'http://backend.hire-adda.svc.cluster.local/api',
      'backend.hire-adda.svc.cluster.local is an internal host name',
    ],
    ['http://intranet/feed', 'intranet is an internal host name'],
    ['http://10.0.0.5/feed', '10.0.0.5 is not a public address'],
    ['http://169.254.169.254/latest/meta-data', '169.254.169.254 is not a public address'],
    ['not a url', 'not a valid URL'],
  ])('refuses %s', async (url, reason) => {
    await expect(unsafeUrlReason(url)).resolves.toBe(reason);
  });

  it('allows a public address', async () => {
    await expect(unsafeUrlReason('https://8.8.8.8/feed')).resolves.toBeNull();
  });
});
