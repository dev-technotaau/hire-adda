/**
 * When a post's own dates close it (docs/community-feed/PLAN.md D7): its last
 * day, or a requirement's last date to apply, whichever comes first. The API
 * works it out the same way (backend src/community/store.ts).
 */
import { blankContent, blankRequirement, ownLastDay } from '../post-content';

const requirement = (endsOn: string | null, applyBy: string | null) => ({
  ...blankContent('REQUIREMENT'),
  endsOn,
  requirement: { ...blankRequirement(), applyBy },
});

describe('a post’s own last day', () => {
  it('is the last date to apply or the last day, whichever comes first', () => {
    expect(ownLastDay(requirement(null, '2027-01-10'))).toBe('2027-01-10');
    expect(ownLastDay(requirement('2027-01-20', '2027-01-10'))).toBe('2027-01-10');
    expect(ownLastDay(requirement('2027-01-05', '2027-01-10'))).toBe('2027-01-05');
    expect(ownLastDay(requirement('2027-01-05', null))).toBe('2027-01-05');
  });

  it('is nothing without either, so the usual time applies', () => {
    expect(ownLastDay(requirement(null, null))).toBeNull();
  });

  it('is only the last day for a social post', () => {
    const social = { ...requirement('2027-01-20', '2027-01-10'), type: 'SOCIAL' as const };
    expect(ownLastDay(social)).toBe('2027-01-20');
    expect(ownLastDay({ ...social, endsOn: null })).toBeNull();
  });
});
