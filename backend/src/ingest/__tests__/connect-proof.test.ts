import { JobSourceKind } from '@prisma/client';
import {
  ATS_OF_KIND,
  MAX_CHECK_START_PAGES,
  boardAddressDomains,
  domainOfUrl,
  namesBoard,
  pagesToCheck,
  verifiedDomainsFrom,
} from '../connect-proof';

/**
 * Connect your ATS (4 Nov 2026): a board connects at once only when it is
 * shown to be the company's, on a domain someone on its account proved with a
 * verified work email.
 */
describe('connect proof', () => {
  it('takes the work domains of verified addresses only', () => {
    expect(
      verifiedDomainsFrom([
        { email: 'hr@acme.co.in', isEmailVerified: true },
        { email: 'ops@careers.acme.co.in', isEmailVerified: true },
        // Not verified: says nothing
        { email: 'someone@globex.com', isEmailVerified: false },
        // Personal and throwaway mail never prove a domain
        { email: 'founder@gmail.com', isEmailVerified: true },
        { email: 'x@mailinator.com', isEmailVerified: true },
        null,
        undefined,
      ])
    ).toEqual(['acme.co.in']);
  });

  it('reads the registrable domain of an address', () => {
    expect(domainOfUrl('https://careers.acme.com/jobs?x=1')).toBe('acme.com');
    expect(domainOfUrl('http://www.acme.co.in')).toBe('acme.co.in');
    expect(domainOfUrl('ftp://acme.com')).toBeNull();
    expect(domainOfUrl('acme')).toBeNull();
    expect(domainOfUrl(null)).toBeNull();
  });

  it("finds where the board itself lives: a careers site, or the address's host", () => {
    expect(
      boardAddressDomains({ siteDomain: 'acme.com', value: 'https://acme.com/sitemap.xml' })
    ).toEqual(['acme.com']);
    // An Oracle site on the company's own host
    expect(
      boardAddressDomains({
        value: 'https://careers.acme.com/hcmUI/CandidateExperience/en/sites/CX_1',
      })
    ).toEqual(['acme.com']);
    // On the ATS's host: proves nothing about the company
    expect(boardAddressDomains({ value: 'https://jobs.lever.co/acme' })).toEqual(['lever.co']);
    // A bare board name has no address
    expect(boardAddressDomains({ value: 'acme' })).toEqual([]);
  });

  it('matches a link to the board whatever its case', () => {
    expect(namesBoard({ ats: 'LEVER', board: 'acme' }, { ats: 'LEVER', boardKey: 'Acme' })).toBe(
      true
    );
    expect(
      namesBoard(
        { ats: 'WORKDAY', board: 'acme|wd3|External' },
        { ats: 'WORKDAY', boardKey: 'acme|wd3|external' }
      )
    ).toBe(true);
    expect(
      namesBoard({ ats: 'GREENHOUSE', board: 'acme' }, { ats: 'LEVER', boardKey: 'acme' })
    ).toBe(false);
    expect(
      namesBoard({ ats: 'LEVER', board: 'acme-labs' }, { ats: 'LEVER', boardKey: 'acme' })
    ).toBe(false);
  });

  it('reads only pages on verified domains, the careers page first', () => {
    expect(
      pagesToCheck({
        verified: ['acme.com'],
        careersPageUrl: 'https://acme.com/careers#open',
        website: 'https://www.acme.com',
        // Discovery's page on another domain is never read for this
        boardCareersUrl: 'https://not-acme.com/jobs',
      })
    ).toEqual(['https://acme.com/careers', 'https://www.acme.com', 'https://acme.com/']);
    // A website the profile claims, on a domain nobody verified: nothing to read
    expect(pagesToCheck({ verified: [], website: 'https://acme.com' })).toEqual([]);
    expect(
      pagesToCheck({ verified: ['a.com', 'b.com', 'c.com', 'd.com'] }).length
    ).toBeLessThanOrEqual(MAX_CHECK_START_PAGES);
  });

  it('knows which ATS links name the boards of each source', () => {
    expect(ATS_OF_KIND[JobSourceKind.LEVER]).toBe('LEVER');
    expect(ATS_OF_KIND[JobSourceKind.WORKDAY_SITEMAP]).toBe('WORKDAY');
    expect(ATS_OF_KIND[JobSourceKind.WORKABLE_FEED]).toBe('WORKABLE');
    expect(ATS_OF_KIND[JobSourceKind.JSONLD]).toBeUndefined();
  });
});
