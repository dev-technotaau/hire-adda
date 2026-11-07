/**
 * Every route that changes data is audited (6 Nov 2026): `audit()` is in
 * its chain, or it is on the exemption list with a reason
 * (audit/route-exemptions.ts). A new POST, PUT, PATCH or DELETE route fails
 * here until it is one or the other.
 */
import { routeRows } from '../code-scan';
import { ROUTE_EXEMPTIONS } from '../route-exemptions';

describe('audit coverage of the routes', () => {
  const rows = routeRows();
  const changing = rows.filter((r) => r.method !== 'GET');

  it('reads the routers', () => {
    // A scan that found nothing would pass everything below
    expect(rows.length).toBeGreaterThan(1000);
    expect(changing.length).toBeGreaterThan(600);
  });

  it('audits every route that changes data, or lists why not', () => {
    const missing = changing
      .filter((r) => !r.audited && !ROUTE_EXEMPTIONS[r.file]?.[r.key])
      .map((r) => `${r.file}:${r.line} ${r.key}`);
    expect(missing).toEqual([]);
  });

  it('lists only routes that exist, change data and are not audited', () => {
    const stale: string[] = [];
    for (const [file, keys] of Object.entries(ROUTE_EXEMPTIONS)) {
      for (const key of Object.keys(keys)) {
        const route = changing.find((r) => r.file === file && r.key === key);
        if (!route) stale.push(`${file} ${key}: no such data-changing route`);
        else if (route.audited) stale.push(`${file} ${key}: audited, so not exempt`);
      }
    }
    expect(stale).toEqual([]);
  });

  it('gives every exemption a reason', () => {
    const blank = Object.entries(ROUTE_EXEMPTIONS).flatMap(([file, keys]) =>
      Object.entries(keys)
        .filter(([, reason]) => reason.trim().length < 15)
        .map(([key]) => `${file} ${key}`)
    );
    expect(blank).toEqual([]);
  });
});
