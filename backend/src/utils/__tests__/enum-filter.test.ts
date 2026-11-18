/**
 * A list filter from a query string reaches Prisma only as its enum spells it
 * (18 Nov 2026: Recommendations' On-site sent "ONSITE", a Prisma validation
 * error on every request).
 */
import { WorkMode } from '@prisma/client';
import { enumFilter } from '../enum-filter';

describe('enumFilter', () => {
  it('reads the enum value however it is spelled', () => {
    expect(enumFilter('ONSITE', WorkMode, 'work mode')).toBe('ON_SITE');
    expect(enumFilter('on-site', WorkMode, 'work mode')).toBe('ON_SITE');
    expect(enumFilter('Remote', WorkMode, 'work mode')).toBe('REMOTE');
  });

  it('asks for nothing when no value came', () => {
    expect(enumFilter(undefined, WorkMode, 'work mode')).toBeUndefined();
    expect(enumFilter(' ', WorkMode, 'work mode')).toBeUndefined();
    expect(enumFilter(['REMOTE'], WorkMode, 'work mode')).toBeUndefined();
  });

  it('refuses a value the enum does not have, by name', () => {
    expect(() => enumFilter('MOON', WorkMode, 'work mode')).toThrow('Unknown work mode: MOON');
  });
});
