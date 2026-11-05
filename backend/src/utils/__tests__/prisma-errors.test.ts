/**
 * A unique-constraint failure's fields, in both shapes Prisma reports them:
 * `meta.target` (Prisma ≤ 6) and the pg driver adapter's constraint (Prisma 7,
 * where `meta.target` is gone: 4 Nov 2026, 165 jobs failed to publish).
 */
import { Prisma } from '@prisma/client';
import { isUniqueViolation, uniqueViolationFields } from '../prisma-errors';

const p2002 = (meta: Record<string, unknown>, message = 'Unique constraint failed') =>
  new Prisma.PrismaClientKnownRequestError(message, {
    code: 'P2002',
    clientVersion: '7.5.0',
    meta,
  });
const adapter = (constraint: Record<string, unknown>) =>
  p2002({
    driverAdapterError: { cause: { kind: 'UniqueConstraintViolation', constraint } },
  });

describe('uniqueViolationFields', () => {
  it("reads the pg adapter's fields (Prisma 7)", () => {
    expect(uniqueViolationFields(adapter({ fields: ['slug'] }))).toEqual(['slug']);
  });

  it('reads a camelCase column without its quotes', () => {
    expect(uniqueViolationFields(adapter({ fields: ['"mobileNumber"'] }))).toEqual([
      'mobileNumber',
    ]);
  });

  it('reads meta.target as Prisma 6 gave it', () => {
    expect(uniqueViolationFields(p2002({ target: ['email'] }))).toEqual(['email']);
    expect(uniqueViolationFields(p2002({ target: 'CompanyClaim_reference_key' }))).toEqual([
      'CompanyClaim_reference_key',
    ]);
  });

  it('falls back to the message', () => {
    expect(
      uniqueViolationFields(p2002({}, 'Unique constraint failed on the fields: (`slug`)'))
    ).toEqual(['slug']);
  });

  it('is null for any other error', () => {
    const notFound = new Prisma.PrismaClientKnownRequestError('Not found', {
      code: 'P2025',
      clientVersion: '7.5.0',
    });
    expect(uniqueViolationFields(notFound)).toBeNull();
    expect(uniqueViolationFields(new Error('boom'))).toBeNull();
  });
});

describe('isUniqueViolation', () => {
  it('matches the field named, and only that one', () => {
    const slug = adapter({ fields: ['slug'] });
    expect(isUniqueViolation(slug, 'slug')).toBe(true);
    expect(isUniqueViolation(slug, 'email')).toBe(false);
    expect(isUniqueViolation(slug)).toBe(true);
  });

  it('matches a field inside an index name', () => {
    expect(isUniqueViolation(adapter({ index: 'CompanyClaim_reference_key' }), 'reference')).toBe(
      true
    );
    expect(isUniqueViolation(adapter({ index: 'User_mobileNumber_key' }), 'email')).toBe(false);
  });

  it('is false for another error', () => {
    expect(isUniqueViolation(new Error('Unique constraint failed'), 'slug')).toBe(false);
  });
});
