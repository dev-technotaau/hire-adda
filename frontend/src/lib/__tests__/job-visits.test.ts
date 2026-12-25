import { jobVisits } from '../job-visits';

it('says how many visits a job had', () => {
  expect(jobVisits(0)).toBe('0 visits');
  expect(jobVisits(1)).toBe('1 visit');
  expect(jobVisits(12)).toBe('12 visits');
  expect(jobVisits(123456)).toBe('1,23,456 visits');
});

it('says none for a job that came without the number', () => {
  expect(jobVisits(undefined)).toBe('0 visits');
  expect(jobVisits(null)).toBe('0 visits');
});
