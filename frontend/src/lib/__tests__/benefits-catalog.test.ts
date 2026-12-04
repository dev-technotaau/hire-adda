/**
 * The benefits catalogue, frontend copy (28 Nov 2026): the same file as the
 * backend's, and the backend's cases
 * (backend/src/services/__tests__/benefits-catalog.fixtures.json), so the two
 * copies can't drift apart. Every item and group has an icon.
 */
import fs from 'fs';
import path from 'path';
import catalog from '../benefits-catalog.json';
import {
  BENEFITS,
  BENEFIT_GROUPS,
  BENEFIT_GROUP_ICONS,
  BENEFIT_ICONS,
  alsoAtCompany,
  benefitIcon,
  benefitSections,
  byBenefitPriority,
  cleanBenefitItems,
  cleanPreferredBenefits,
  companyBenefitItems,
  foldLegacyBenefits,
  guessBenefitGroup,
  itemsByPriority,
  matchBenefitKey,
  matchingPreferredBenefits,
} from '../benefits-catalog';

const BACKEND = path.resolve(__dirname, '../../../../backend/src');
const read = <T>(file: string): T | null => {
  const full = path.join(BACKEND, file);
  return fs.existsSync(full) ? (JSON.parse(fs.readFileSync(full, 'utf8')) as T) : null;
};

interface Fixtures {
  fold: { name: string; chips: unknown; structured: unknown; forJob: boolean; expect: unknown }[];
  clean: { name: string; input: unknown; forJob: boolean; expect: unknown }[];
  guess: { text: string; expect: string }[];
  match: { text: string; expect: string | null }[];
  priority: { keys: string[]; expect: string[] }[];
  preferred: { input: unknown; expect: string[] }[];
  company: { name: string; company: Record<string, unknown>; expect: unknown }[];
}

const backendCatalog = read<unknown>('data/benefits-catalog.json');
const fixtures = read<Fixtures>('services/__tests__/benefits-catalog.fixtures.json');

describe('benefits catalogue (frontend): the file', () => {
  it('is the backend’s file', () => {
    expect(backendCatalog).not.toBeNull();
    expect(catalog).toEqual(backendCatalog);
  });

  it('has an icon for every group and item', () => {
    for (const g of BENEFIT_GROUPS) expect(BENEFIT_GROUP_ICONS[g.key]).toBeTruthy();
    for (const b of BENEFITS) expect(BENEFIT_ICONS[b.key]).toBeTruthy();
    expect(Object.keys(BENEFIT_ICONS)).toHaveLength(BENEFITS.length);
    expect(Object.keys(BENEFIT_GROUP_ICONS)).toHaveLength(BENEFIT_GROUPS.length);
  });

  it('gives an own item its group’s icon', () => {
    expect(benefitIcon({ key: 'custom', label: 'Diwali hamper', group: 'culture' })).toBe(
      BENEFIT_GROUP_ICONS.culture,
    );
    expect(benefitIcon({ key: 'pf' })).toBe(BENEFIT_ICONS.pf);
  });
});

describe('benefits catalogue (frontend): the backend’s cases', () => {
  it('finds the shared cases', () => {
    expect(fixtures).not.toBeNull();
    expect(fixtures!.fold.length).toBeGreaterThan(2);
  });

  const f = fixtures ?? {
    fold: [],
    clean: [],
    guess: [],
    match: [],
    priority: [],
    preferred: [],
    company: [],
  };

  it.each(f.fold.map((c) => [c.name, c] as const))('fold: %s', (_n, c) => {
    expect(foldLegacyBenefits(c.chips, c.structured, { forJob: c.forJob })).toEqual(c.expect);
  });
  it.each(f.clean.map((c) => [c.name, c] as const))('clean: %s', (_n, c) => {
    expect(cleanBenefitItems(c.input, { forJob: c.forJob })).toEqual(c.expect);
  });
  it.each(f.guess.map((c) => [c.text, c] as const))('group of %s', (_t, c) => {
    expect(guessBenefitGroup(c.text)).toBe(c.expect);
  });
  it.each(f.match.map((c) => [c.text, c] as const))('match %s', (_t, c) => {
    expect(matchBenefitKey(c.text)).toBe(c.expect);
  });
  it.each(f.priority.map((c, i) => [i, c] as const))('priority %s', (_i, c) => {
    expect(byBenefitPriority(c.keys)).toEqual(c.expect);
  });
  it.each(f.preferred.map((c, i) => [i, c] as const))('preferred %s', (_i, c) => {
    expect(cleanPreferredBenefits(c.input)).toEqual(c.expect);
  });
  it.each(f.company.map((c) => [c.name, c] as const))('company: %s', (_n, c) => {
    expect(companyBenefitItems(c.company)).toEqual(c.expect);
  });
});

describe('benefits catalogue (frontend): showing them', () => {
  it('groups items in the catalogue’s order, own items last in their group', () => {
    const sections = benefitSections([
      { key: 'custom', label: 'Diwali hamper', group: 'culture' },
      { key: 'esi' },
      { key: 'team_outings' },
      { key: 'health_insurance' },
      { key: 'pf' },
    ]);
    expect(sections.map((s) => s.group.key)).toEqual(['health', 'legal', 'culture']);
    expect(sections[1].items.map((i) => i.key)).toEqual(['pf', 'esi']);
    expect(sections[2].items.map((i) => i.key)).toEqual(['team_outings', 'custom']);
  });

  it('puts what candidates look for first', () => {
    const items = itemsByPriority([
      { key: 'custom', label: 'Diwali hamper', group: 'culture' },
      { key: 'library' },
      { key: 'pf' },
      { key: 'health_insurance' },
    ]);
    expect(items.map((i) => i.key)).toEqual(['health_insurance', 'pf', 'library', 'custom']);
  });

  it('shows the company’s items a job doesn’t list, never on confidential or client jobs', () => {
    const company = [{ key: 'pf' }, { key: 'hybrid_work' }, { key: 'esi' }];
    expect(alsoAtCompany({}, [{ key: 'pf', note: '12%' }], company)).toEqual([{ key: 'esi' }]);
    expect(alsoAtCompany({ isConfidential: true }, [], company)).toEqual([]);
    expect(alsoAtCompany({ clientCompanyName: 'Acme' }, [], company)).toEqual([]);
  });

  it('marks the candidate’s own benefits a job offers', () => {
    expect(
      matchingPreferredBenefits(['esi', 'pf', 'creche'], ['pf', 'esi', 'cab_pickup_drop']),
    ).toEqual(['esi', 'pf']);
    expect(matchingPreferredBenefits(undefined, ['pf'])).toEqual([]);
  });
});
