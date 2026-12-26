/** The addresses HireAddaBot comes from, as machines read them at /bot/ips.json. */
import { CRAWLER_ADDRESSES, crawlerAddressList } from '../crawler-addresses';

it('is the format Google and Common Crawl publish theirs in', () => {
  const list = crawlerAddressList();
  expect(Object.keys(list)).toEqual(['creationTime', 'prefixes']);
  expect(new Date(list.creationTime).toISOString().slice(0, 10)).toBe(
    list.creationTime.slice(0, 10),
  );
  expect(list.prefixes).toEqual(
    CRAWLER_ADDRESSES.map((address) => ({ ipv4Prefix: `${address}/32` })),
  );
});

it('names single public IPv4 addresses, each once', () => {
  expect(new Set(CRAWLER_ADDRESSES).size).toBe(CRAWLER_ADDRESSES.length);
  for (const address of CRAWLER_ADDRESSES) {
    expect(address).toMatch(/^\d{1,3}(\.\d{1,3}){3}$/);
    expect(address).not.toMatch(/^(10|127|192\.168|192\.0\.2|172\.(1[6-9]|2\d|3[01]))\./);
  }
});
