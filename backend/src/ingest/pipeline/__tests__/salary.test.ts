/**
 * Salaries (ingest/pipeline/salary.ts): read what the source states and never
 * guess. Indian conventions (LPA, lakhs, monthly rupee sums) decide the
 * period only when the source gives none; day and week rates aren't stored.
 */
import { SalaryType } from '@prisma/client';
import { parseSalary, parseSalaryText, readCurrency } from '../salary';

describe('parseSalaryText', () => {
  it.each([
    ['₹4-7 LPA', { min: 400_000, max: 700_000, type: SalaryType.ANNUAL, currency: 'INR' }],
    [
      'INR 25,000 - 35,000 per month',
      { min: 25_000, max: 35_000, type: SalaryType.MONTHLY, currency: 'INR' },
    ],
    ['15k-20k/month', { min: 15_000, max: 20_000, type: SalaryType.MONTHLY, currency: 'INR' }],
    [
      '$120,000 - $140,000',
      { min: 120_000, max: 140_000, type: SalaryType.ANNUAL, currency: 'USD' },
    ],
    ['Up to 12 LPA', { min: null, max: 1_200_000, type: SalaryType.ANNUAL, currency: 'INR' }],
    ['25000', { min: 25_000, max: 25_000, type: SalaryType.MONTHLY, currency: 'INR' }],
  ])('reads %s', (text, salary) => {
    expect(parseSalaryText(text)).toEqual({ salary, flags: [] });
  });

  // A unit is only one when it's a whole word (1 Dec 2026)
  it.each([
    ['12000 Monthly', 12_000, 12_000, SalaryType.MONTHLY],
    ['Salary: ₹12,000 monthly', 12_000, 12_000, SalaryType.MONTHLY],
    ['15000 - 20000 Monthly', 15_000, 20_000, SalaryType.MONTHLY],
    ['12000 min', 12_000, null, SalaryType.MONTHLY],
    ['15000 max', null, 15_000, SalaryType.MONTHLY],
    ['20000 Krishna Nagar', 20_000, 20_000, SalaryType.MONTHLY],
    ['25000 Lucknow', 25_000, 25_000, SalaryType.MONTHLY],
    ['15kpm', 15_000, 15_000, null],
    ['15k - 20kpm', 15_000, 20_000, null],
    ['15 thousands', 15_000, 15_000, SalaryType.MONTHLY],
    ['1.2 Crs per annum', 12_000_000, 12_000_000, SalaryType.ANNUAL],
    ['5 Lakhs', 500_000, 500_000, SalaryType.ANNUAL],
    ['2M per year', 2_000_000, 2_000_000, SalaryType.ANNUAL],
  ])('reads %s', (text, min, max, type) => {
    expect(parseSalaryText(text).salary).toMatchObject({ min, max, ...(type ? { type } : {}) });
  });

  it('never stores day or week rates, and flags them', () => {
    expect(parseSalaryText('Rs. 500 per day')).toEqual({
      salary: null,
      flags: ['SALARY_DAY_RATE'],
    });
    expect(parseSalaryText('₹3,000 weekly')).toEqual({ salary: null, flags: ['SALARY_WEEK_RATE'] });
  });

  it('drops a range whose minimum is above its maximum', () => {
    expect(parseSalaryText('10-5 LPA')).toEqual({ salary: null, flags: ['SALARY_MIN_ABOVE_MAX'] });
  });

  it('flags an amount whose period it cannot tell', () => {
    expect(parseSalaryText('1000')).toEqual({ salary: null, flags: ['SALARY_PERIOD_UNKNOWN'] });
  });

  it('reads nothing from text without figures', () => {
    expect(parseSalaryText('Not disclosed')).toEqual({ salary: null, flags: [] });
    expect(parseSalaryText('Competitive, as per industry')).toEqual({ salary: null, flags: [] });
    expect(parseSalaryText(null)).toEqual({ salary: null, flags: [] });
  });
});

describe('parseSalary', () => {
  it('prefers structured fields', () => {
    expect(
      parseSalary({ min: 50_000, max: 70_000, currency: 'usd', period: 'yearly', text: '₹1 LPA' })
    ).toEqual({
      salary: { min: 50_000, max: 70_000, type: SalaryType.ANNUAL, currency: 'USD' },
      flags: [],
    });
  });

  it('takes the period from the text when the fields lack one', () => {
    expect(parseSalary({ min: 30_000, max: 40_000, text: 'per month' }).salary?.type).toBe(
      SalaryType.MONTHLY
    );
  });

  it('drops predicted salaries', () => {
    expect(parseSalary({ min: 50_000, predicted: true })).toEqual({
      salary: null,
      flags: ['SALARY_PREDICTED_DROPPED'],
    });
  });

  it('refuses structured weekly pay', () => {
    expect(parseSalary({ min: 2_000, max: 3_000, period: 'weekly' })).toEqual({
      salary: null,
      flags: ['SALARY_WEEK_RATE'],
    });
  });

  it('falls back to the text', () => {
    expect(parseSalary({ text: '₹4-7 LPA' }).salary).toEqual({
      min: 400_000,
      max: 700_000,
      type: SalaryType.ANNUAL,
      currency: 'INR',
    });
  });
});

// A currency field holds a code, a sign or a word, sometimes HTML-escaped. Its first
// three characters used to be stored as the code: "&AM" from "&amp;…" (7 Dec 2026).
describe('readCurrency', () => {
  it.each([
    ['INR', 'INR'],
    ['inr', 'INR'],
    [' usd ', 'USD'],
    ['JPY', 'JPY'],
    ['₹', 'INR'],
    ['Rs.', 'INR'],
    ['Rs', 'INR'],
    ['rupees', 'INR'],
    ['$', 'USD'],
    ['€', 'EUR'],
    ['&#8377;', 'INR'],
    ['&#x20B9;', 'INR'],
  ])('reads %p as %p', (raw, code) => {
    expect(readCurrency(raw)).toBe(code);
  });

  it.each([['&amp;'], ['&AM'], ['LPA'], ['per month'], ['XX1']])('cannot read %p', (raw) => {
    expect(readCurrency(raw)).toBeNull();
  });

  it.each([[null], [undefined], [''], ['   ']])('finds no currency stated in %p', (raw) => {
    expect(readCurrency(raw)).toBeUndefined();
  });
});

describe('parseSalary: the stated currency', () => {
  it('means rupees when the source states none', () => {
    expect(parseSalary({ min: 300_000, max: 500_000, period: 'yearly' }).salary?.currency).toBe(
      'INR'
    );
  });

  it('reads an escaped sign', () => {
    expect(
      parseSalary({ min: 300_000, max: 500_000, currency: '&#8377;', period: 'yearly' }).salary
        ?.currency
    ).toBe('INR');
  });

  it('looks in the salary text when the field cannot be read', () => {
    expect(
      parseSalary({ min: 120_000, max: 140_000, currency: '&amp;', text: '$120,000 - $140,000' })
        .salary?.currency
    ).toBe('USD');
  });

  it('leaves the salary out, flagged, rather than guess a currency', () => {
    expect(parseSalary({ min: 20_000, max: 30_000, currency: '&amp;', period: 'monthly' })).toEqual(
      { salary: null, flags: ['SALARY_CURRENCY_UNREADABLE'] }
    );
  });
});
