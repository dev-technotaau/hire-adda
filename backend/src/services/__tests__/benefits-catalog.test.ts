/**
 * The benefits catalogue (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md).
 * The cases in benefits-catalog.fixtures.json run on the frontend's copy too
 * (frontend/src/lib/benefits-catalog.ts), and both sides check that the two
 * catalogue files are the same, so the copies can't drift apart.
 */
import fs from 'fs';
import path from 'path';
import fixtures from './benefits-catalog.fixtures.json';
import catalog from '../../data/benefits-catalog.json';
import { SEED_SUGGESTIONS } from '../../data/seed-suggestions';
import {
  BENEFITS,
  BENEFIT_GROUPS,
  BENEFIT_LIMITS,
  JOB_FILTER_BENEFITS,
  benefitNames,
  byBenefitPriority,
  cleanBenefitItems,
  cleanPreferredBenefits,
  companyBenefitItems,
  findBenefitKeysInText,
  foldLegacyBenefits,
  guessBenefitGroup,
  jobCompanyBenefitItems,
  jobOwnBenefitItems,
  matchBenefitKey,
} from '../benefits-catalog';

const FRONTEND_COPY = path.resolve(__dirname, '../../../../frontend/src/lib/benefits-catalog.json');

describe('benefits catalogue: the file', () => {
  it('is the same file the frontend keeps', () => {
    if (!fs.existsSync(FRONTEND_COPY)) return; // the backend image has no frontend
    expect(JSON.parse(fs.readFileSync(FRONTEND_COPY, 'utf8'))).toEqual(catalog);
  });

  it('has 15 groups and the 141 approved items, each key once', () => {
    expect(BENEFIT_GROUPS).toHaveLength(15);
    expect(BENEFITS).toHaveLength(141);
    expect(new Set(BENEFITS.map((b) => b.key)).size).toBe(BENEFITS.length);
    const groups = new Set(BENEFIT_GROUPS.map((g) => g.key));
    for (const b of BENEFITS) {
      expect(groups.has(b.group)).toBe(true);
      expect(b.label.length).toBeLessThanOrEqual(BENEFIT_LIMITS.label);
      expect(b.key).not.toBe('custom');
    }
  });

  it('names only real items in its lists', () => {
    const keys = new Set(BENEFITS.map((b) => b.key));
    for (const key of [...catalog.priority, ...catalog.jobFilter, ...catalog.jobExcluded]) {
      expect(keys.has(key)).toBe(true);
    }
    const groups = new Set(BENEFIT_GROUPS.map((g) => g.key));
    for (const c of catalog.customOnly) expect(groups.has(c.group)).toBe(true);
    for (const g of Object.keys(catalog.groupHints)) expect(groups.has(g)).toBe(true);
    expect(groups.has(catalog.fallbackGroup)).toBe(true);
    expect(JOB_FILTER_BENEFITS.length).toBeGreaterThan(5);
  });

  it('gives no spelling to two items', () => {
    const seen = new Map<string, string>();
    for (const b of BENEFITS) {
      for (const spelling of [b.label, ...b.aliases]) {
        const key = matchBenefitKey(spelling);
        expect(key).toBe(b.key);
        seen.set(spelling, b.key);
      }
    }
    expect(seen.size).toBeGreaterThan(BENEFITS.length);
  });

  it('places every old benefit suggestion: an item, or named as an own item', () => {
    const custom = new Set(catalog.customOnly.map((c) => c.label));
    for (const suggestion of SEED_SUGGESTIONS.benefit) {
      const key = matchBenefitKey(suggestion);
      if (custom.has(suggestion)) expect(key).toBeNull();
      else expect(key).not.toBeNull();
    }
  });
});

describe('benefits catalogue: the shared cases', () => {
  it.each(fixtures.fold.map((f) => [f.name, f] as const))('fold: %s', (_name, f) => {
    expect(foldLegacyBenefits(f.chips, f.structured, { forJob: f.forJob })).toEqual(f.expect);
  });

  it.each(fixtures.clean.map((f) => [f.name, f] as const))('clean: %s', (_name, f) => {
    expect(cleanBenefitItems(f.input, { forJob: f.forJob })).toEqual(f.expect);
  });

  it.each(fixtures.guess.map((f) => [f.text, f] as const))('group of %s', (_text, f) => {
    expect(guessBenefitGroup(f.text)).toBe(f.expect);
  });

  it.each(fixtures.match.map((f) => [f.text, f] as const))('match %s', (_text, f) => {
    expect(matchBenefitKey(f.text)).toBe(f.expect);
  });

  it.each(fixtures.priority.map((f, i) => [i, f] as const))('priority %s', (_i, f) => {
    expect(byBenefitPriority(f.keys)).toEqual(f.expect);
  });

  it.each(fixtures.preferred.map((f, i) => [i, f] as const))('preferred %s', (_i, f) => {
    expect(cleanPreferredBenefits(f.input)).toEqual(f.expect);
  });

  it.each(fixtures.company.map((f) => [f.name, f] as const))('company: %s', (_name, f) => {
    expect(companyBenefitItems(f.company)).toEqual(f.expect);
  });
});

describe('benefits catalogue: limits', () => {
  it('cuts names at 60 and notes at 80', () => {
    const [item] = cleanBenefitItems([
      { key: 'custom', label: 'x'.repeat(70), group: 'culture', note: 'y'.repeat(90) },
    ]);
    expect(item.label).toHaveLength(60);
    expect(item.note).toHaveLength(80);
  });

  it('keeps at most 60 items', () => {
    const many = Array.from({ length: 70 }, (_, i) => ({
      key: 'custom',
      label: `Perk ${i}`,
      group: 'culture',
    }));
    expect(cleanBenefitItems(many)).toHaveLength(BENEFIT_LIMITS.items);
  });
});

describe('benefits catalogue: on jobs', () => {
  const company = { benefitItems: [{ key: 'pf' }, { key: 'hybrid_work' }, { key: 'esi' }] };

  it("shows the company's items, never a work mode", () => {
    expect(jobCompanyBenefitItems({ isConfidential: false }, company)).toEqual([
      { key: 'pf' },
      { key: 'esi' },
    ]);
  });

  it('never on a confidential job or a client job', () => {
    expect(jobCompanyBenefitItems({ isConfidential: true }, company)).toEqual([]);
    expect(jobCompanyBenefitItems({ clientCompanyName: 'Acme' }, company)).toEqual([]);
    expect(jobCompanyBenefitItems({ clientCompanyName: '  ' }, company)).toHaveLength(2);
    expect(jobCompanyBenefitItems({}, null)).toEqual([]);
  });

  it("reads a job's old perks until it has a list", () => {
    expect(jobOwnBenefitItems({ benefitItems: null, jobPerks: ['Cab Facility'] })).toEqual([
      { key: 'cab_pickup_drop' },
    ]);
    expect(jobOwnBenefitItems({ benefitItems: [], jobPerks: ['Cab Facility'] })).toEqual([]);
  });

  it('names items for API users', () => {
    expect(
      benefitNames([{ key: 'pf' }, { key: 'custom', label: 'Diwali hamper', group: 'culture' }])
    ).toEqual(['Provident Fund (PF)', 'Diwali hamper']);
  });
});

describe('benefits catalogue: reading imported jobs (D7)', () => {
  it('finds items in a benefits section, the longest spelling first', () => {
    expect(
      findBenefitKeysInText(
        'Perks: Group term life insurance, Mediclaim for family, PF & ESI, Cab facility, ' +
          'night shift allowance and attractive incentives.'
      )
    ).toEqual([
      'term_life_insurance',
      'health_insurance',
      'pf',
      'esi',
      'cab_pickup_drop',
      'night_shift_allowance',
      'incentives',
    ]);
  });

  it('never a work mode, nothing from plain words', () => {
    expect(findBenefitKeysInText('Work from home, hybrid. Insurance sales targets.')).toEqual([]);
    expect(findBenefitKeysInText('')).toEqual([]);
  });

  it('reads whole words only', () => {
    expect(findBenefitKeysInText('PFX tools; ESIGN; espf')).toEqual([]);
  });
});
