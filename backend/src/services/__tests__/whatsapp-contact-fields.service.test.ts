/**
 * Contact fields: typed values in WaContact.attributes. What a value becomes
 * when it is stored, and which writes refuse a value that does not fit.
 */
const findMany = jest.fn();
jest.mock('../../config/prisma', () => ({
  prisma: { waContactField: { findMany: (...a: unknown[]) => findMany(...a) } },
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import {
  coerceFieldValue,
  displayFieldValue,
  forgetFields,
  keyFromLabel,
  normaliseAttributes,
  parseDateValue,
} from '../whatsapp-contact-fields.service';

const field = (type: string, options: string[] = []) =>
  ({ type, options, label: 'Plan' }) as Parameters<typeof coerceFieldValue>[0];

describe('coerceFieldValue', () => {
  it('stores a number as a number, commas and spaces allowed', () => {
    expect(coerceFieldValue(field('NUMBER'), '1,200')).toBe(1200);
    expect(coerceFieldValue(field('NUMBER'), ' -3.5 ')).toBe(-3.5);
    expect(coerceFieldValue(field('NUMBER'), 7)).toBe(7);
    expect(() => coerceFieldValue(field('NUMBER'), 'twelve')).toThrow('needs a number');
  });

  it('reads yes and no every usual way', () => {
    for (const v of ['yes', 'Y', 'true', '1', 'on']) {
      expect(coerceFieldValue(field('BOOLEAN'), v)).toBe(true);
    }
    for (const v of ['no', 'N', 'false', '0', 'off']) {
      expect(coerceFieldValue(field('BOOLEAN'), v)).toBe(false);
    }
    expect(() => coerceFieldValue(field('BOOLEAN'), 'maybe')).toThrow('yes or no');
  });

  it('stores a date as YYYY-MM-DD, day first when written with slashes', () => {
    expect(coerceFieldValue(field('DATE'), '2026-11-15')).toBe('2026-11-15');
    expect(coerceFieldValue(field('DATE'), '5/1/2026')).toBe('2026-01-05');
    expect(coerceFieldValue(field('DATE'), '2026-11-15T10:00:00Z')).toBe('2026-11-15');
    expect(() => coerceFieldValue(field('DATE'), '31/02/2026')).toThrow('needs a date');
  });

  it("keeps a choice in the option's own spelling", () => {
    expect(coerceFieldValue(field('SELECT', ['Gold', 'Silver']), 'gold')).toBe('Gold');
    expect(() => coerceFieldValue(field('SELECT', ['Gold']), 'Bronze')).toThrow('one of: Gold');
  });

  it('checks emails, web addresses and phone numbers', () => {
    expect(coerceFieldValue(field('EMAIL'), 'A@Example.com')).toBe('a@example.com');
    expect(() => coerceFieldValue(field('EMAIL'), 'nope')).toThrow('email');
    expect(coerceFieldValue(field('URL'), 'https://example.com/x')).toBe('https://example.com/x');
    expect(() => coerceFieldValue(field('URL'), 'javascript:alert(1)')).toThrow('https://');
    expect(coerceFieldValue(field('PHONE'), '+91 98765-43210')).toBe('+919876543210');
    expect(() => coerceFieldValue(field('PHONE'), '12')).toThrow('phone');
  });
});

describe('parseDateValue and displayFieldValue', () => {
  it('rejects impossible dates', () => {
    expect(parseDateValue('2026-13-01')).toBeNull();
    expect(parseDateValue('29/02/2025')).toBeNull();
    expect(parseDateValue('29/02/2024')).toBe('2024-02-29');
  });

  it('shows a yes/no as Yes or No', () => {
    expect(displayFieldValue({ type: 'BOOLEAN' }, true)).toBe('Yes');
    expect(displayFieldValue({ type: 'BOOLEAN' }, false)).toBe('No');
    expect(displayFieldValue({ type: 'NUMBER' }, 12)).toBe('12');
    expect(displayFieldValue({ type: 'TEXT' }, '')).toBeNull();
  });
});

describe('keyFromLabel', () => {
  it('makes a key from a label', () => {
    expect(keyFromLabel('Renewal date')).toBe('renewal_date');
    expect(keyFromLabel('  2nd phone ')).toBe('f_2nd_phone');
    expect(keyFromLabel('!!!')).toBe('field');
  });
});

describe('normaliseAttributes', () => {
  beforeEach(() => {
    forgetFields();
    findMany.mockResolvedValue([
      { key: 'seats', label: 'Seats', type: 'NUMBER', options: [] },
      { key: 'renews', label: 'Renews on', type: 'DATE', options: [] },
    ]);
  });

  it('types the keys that have a field and leaves the rest as text', async () => {
    const { patch, invalid } = await normaliseAttributes(
      { seats: '12', renews: '01/12/2026', city: 'Pune', gone: null },
      { strict: true }
    );
    expect(patch).toEqual({ seats: 12, renews: '2026-12-01', city: 'Pune', gone: null });
    expect(invalid).toEqual([]);
  });

  it('refuses a value that does not fit when strict, naming the field', async () => {
    await expect(normaliseAttributes({ seats: 'lots' }, { strict: true })).rejects.toThrow(
      'Seats needs a number'
    );
  });

  it('keeps it as written when not strict, and says so', async () => {
    const { patch, invalid } = await normaliseAttributes({ seats: 'lots' }, { strict: false });
    expect(patch).toEqual({ seats: 'lots' });
    expect(invalid).toEqual([{ key: 'seats', label: 'Seats', message: 'needs a number' }]);
  });

  it('clears a typed field given an empty value', async () => {
    const { patch } = await normaliseAttributes({ seats: '  ' }, { strict: true });
    expect(patch).toEqual({ seats: null });
  });
});
