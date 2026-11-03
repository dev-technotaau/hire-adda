/**
 * The backend's copy of the frontend's `displayName` (lib/job-slug-resolver.ts):
 * a landing page searches by the name it gives, so the two must read every
 * address the same way.
 */
import { landingSlugFor, slugDisplayName } from '../slugs';

describe('slugDisplayName', () => {
  it.each([
    ['navi-mumbai', 'Navi Mumbai'],
    ['delhi-ncr', 'Delhi NCR'],
    ['it', 'IT'],
    ['btech', 'B.Tech'],
    ['sales-and-marketing', 'Sales and Marketing'],
    ['relationship-manager', 'Relationship Manager'],
  ])('%s reads as %s', (slug, name) => {
    expect(slugDisplayName(slug)).toBe(name);
  });
});

describe('landingSlugFor', () => {
  it('gives an address the page reads back as the same name', () => {
    expect(landingSlugFor('Navi Mumbai')).toBe('navi-mumbai');
    expect(landingSlugFor('Delhi NCR')).toBe('delhi-ncr');
  });

  it('gives none for a name no address finds again', () => {
    expect(landingSlugFor('Venture Capital & Private Equity')).toBeNull();
  });
});
