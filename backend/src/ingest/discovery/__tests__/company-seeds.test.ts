/**
 * Companies on Hire Adda as discovery seeds (discovery/company-seeds.ts,
 * 5 Nov 2026): once each, never a job board's website or our own.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import { planCompanySeeds } from '../company-seeds';

describe('planCompanySeeds', () => {
  it('adds each company whose domain no seed has', () => {
    expect(
      planCompanySeeds(
        [
          { companyName: 'Acme Robotics', website: 'acmerobotics.in' },
          { companyName: 'Known Co', website: 'https://www.known.com/' },
        ],
        new Set(['known.com'])
      )
    ).toEqual([
      { name: 'Acme Robotics', website: 'https://acmerobotics.in/', domain: 'acmerobotics.in' },
    ]);
  });

  it('skips job boards, our own site, empty websites and a domain twice', () => {
    expect(
      planCompanySeeds(
        [
          { companyName: 'Naukri', website: 'https://www.naukri.com' },
          { companyName: 'Hire Adda', website: 'https://hireadda.in' },
          { companyName: 'No Site', website: '   ' },
          { companyName: 'Nothing', website: null },
          { companyName: 'Twin One', website: 'https://twin.io' },
          { companyName: 'Twin Two', website: 'https://jobs.twin.io' },
        ],
        new Set()
      ).map((row) => row.name)
    ).toEqual(['Twin One']);
  });
});
