/**
 * Money formatting never fails a page over a bad currency code (7 Dec 2026: a
 * job imported with currency "&AM" made Intl throw and took down the job list
 * that showed its salary). No currency means rupees; an unreadable one shows the
 * bare figure.
 */
import { formattableCurrency } from '../currency';
import { formatCurrency, formatSalaryRange } from '../utils';
import { formatPaise } from '@/types/billing';

describe('formattableCurrency', () => {
  it.each([
    ['INR', 'INR'],
    ['usd', 'USD'],
    [' eur ', 'EUR'],
  ])('accepts %p as %p', (raw, code) => {
    expect(formattableCurrency(raw)).toBe(code);
  });

  it.each([['&AM'], ['₹'], ['RUPEES'], ['IN'], [''], [null], [undefined]])('refuses %p', (raw) => {
    expect(formattableCurrency(raw)).toBeNull();
  });
});

describe('formatCurrency and formatSalaryRange', () => {
  it('formats rupees and other real codes', () => {
    expect(formatCurrency(25000)).toBe('₹25,000');
    expect(formatCurrency(25000, 'USD')).toContain('25,000');
    expect(formatCurrency(25000, 'USD')).toContain('$');
  });

  it('treats no currency as rupees', () => {
    expect(formatCurrency(25000, null)).toBe('₹25,000');
    expect(formatSalaryRange(20000, 30000, null)).toBe('₹20,000 - ₹30,000');
  });

  it('shows the bare figure for a code that cannot be formatted, instead of throwing', () => {
    expect(formatCurrency(25000, '&AM')).toBe('25,000');
    expect(formatSalaryRange(20000, 30000, '&AM')).toBe('20,000 - 30,000');
    expect(formatSalaryRange(null, 40000, '&AM')).toBe('Up to 40,000');
  });
});

describe('formatPaise', () => {
  it('keeps the code in front of the amount when it cannot be formatted', () => {
    expect(formatPaise(150000, '&AM')).toBe('&AM 1,500.00');
    expect(formatPaise(150000)).toBe('₹1,500');
  });
});
