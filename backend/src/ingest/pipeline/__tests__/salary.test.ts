/**
 * Salaries (ingest/pipeline/salary.ts): read what the source states and never
 * guess. Indian conventions (LPA, lakhs, monthly rupee sums) decide the
 * period only when the source gives none; day and week rates aren't stored.
 */
import { SalaryType } from '@prisma/client';
import { parseSalary, parseSalaryText } from '../salary';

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
