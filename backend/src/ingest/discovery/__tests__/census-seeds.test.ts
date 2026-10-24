/**
 * The census import (census-seeds.ts): which employers it adds as discovery
 * seeds next to the ones on record, and the packaged list it reads.
 */
jest.mock('../../../config/prisma', () => ({ prisma: {} }));

import fs from 'fs';
import path from 'path';
import { planCensusSeeds, type CensusSeed } from '../census-seeds';
import { normaliseSeedWebsite } from '../seed-website';

describe('planCensusSeeds', () => {
  it('adds a new employer with its domain, keeping the scope', () => {
    const plan = planCensusSeeds(
      [
        { name: 'Acme Technologies', website: 'www.acme.in', scope: 'INDIA' },
        { name: 'Globex', website: 'https://careers.globex.com/jobs', scope: 'GLOBAL' },
        { name: 'Initech' },
      ],
      []
    );
    expect(plan.rows).toEqual([
      {
        name: 'Acme Technologies',
        website: 'https://www.acme.in/',
        domain: 'acme.in',
        scope: 'INDIA',
      },
      {
        name: 'Globex',
        website: 'https://careers.globex.com/jobs',
        domain: 'globex.com',
        scope: 'GLOBAL',
      },
      { name: 'Initech', website: null, domain: null, scope: 'INDIA' },
    ]);
    expect(plan.skipped).toBe(0);
  });

  it('keeps a known domain on its seed and adds the employer as a name to probe', () => {
    const plan = planCensusSeeds(
      [{ name: 'Tata Motors', website: 'https://www.tata.com' }],
      [{ name: 'Tata Steel', domain: 'tata.com' }]
    );
    expect(plan.rows).toEqual([
      { name: 'Tata Motors', website: null, domain: null, scope: 'INDIA' },
    ]);
  });

  it('skips an employer already on record by domain and name, or by name alone', () => {
    const plan = planCensusSeeds(
      [{ name: 'Infosys', website: 'https://www.infosys.com' }, { name: 'wipro ' }],
      [
        { name: 'Infosys', domain: 'infosys.com' },
        { name: 'Wipro', domain: null },
      ]
    );
    expect(plan.rows).toEqual([]);
    expect(plan.skipped).toBe(2);
  });

  it('gives a domain to the first employer that uses it in the list', () => {
    const plan = planCensusSeeds(
      [
        { name: 'JSW Steel', website: 'https://www.jsw.in' },
        { name: 'JSW Energy', website: 'jsw.in/energy' },
      ],
      []
    );
    expect(plan.rows.map((r) => [r.name, r.domain])).toEqual([
      ['JSW Steel', 'jsw.in'],
      ['JSW Energy', null],
    ]);
  });

  it("refuses a job board's website, as the console does", () => {
    const plan = planCensusSeeds([{ name: 'Naukri', website: 'https://www.naukri.com' }], []);
    expect(plan.rows).toEqual([]);
    expect(plan.refused).toBe(1);
  });

  it('skips a name too short to probe', () => {
    expect(planCensusSeeds([{ name: ' X ' }], []).skipped).toBe(1);
  });
});

describe('the packaged census list', () => {
  const file = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../../../data/census-seeds.json'), 'utf8')
  ) as { version: string; seeds: CensusSeed[] };

  it('is versioned and holds the census employers', () => {
    expect(file.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(file.seeds.length).toBeGreaterThan(6000);
  });

  it('has usable names, scopes and websites, none of them archive links', () => {
    for (const seed of file.seeds) {
      expect(seed.name.trim().length).toBeGreaterThanOrEqual(2);
      expect(['INDIA', 'GLOBAL']).toContain(seed.scope);
      if (seed.website) {
        expect(seed.website).not.toMatch(/web\.archive\.org/);
        expect(normaliseSeedWebsite(seed.website).website).not.toBeNull();
      }
    }
  });

  it('imports into an empty database without a clash on any domain', () => {
    const plan = planCensusSeeds(file.seeds, []);
    const domains = plan.rows.map((r) => r.domain).filter(Boolean);
    expect(new Set(domains).size).toBe(domains.length);
    expect(plan.rows.length).toBeGreaterThan(6000);
  });
});
