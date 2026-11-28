/**
 * What a job states about who may apply, on its card (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md H1–H3).
 */
import { render, screen } from '@testing-library/react';
import JobEligibilityMarks, { batchMark, degreeMark, noticeMark } from '../JobEligibilityMarks';
import { walkInDates } from '@/components/candidate/career/WalkInsNearCard';

describe('the marks', () => {
  it('says the notice a job takes', () => {
    expect(noticeMark(['IMMEDIATE'])).toBe('Immediate joiners only');
    expect(noticeMark(['IMMEDIATE', 'FIFTEEN_DAYS', 'ONE_MONTH', 'TWO_MONTHS'])).toBe(
      'Accepts up to 2 months’ notice',
    );
    expect(noticeMark(['NEGOTIABLE'])).toBe('Notice period negotiable');
    expect(noticeMark([])).toBeNull();
  });

  it('says the batches a job is open to', () => {
    expect(batchMark([2026])).toBe('Open to the 2026 batch');
    expect(batchMark([2026, 2025])).toBe('Open to the 2025, 2026 batches');
    expect(batchMark([2022, 2023, 2024, 2025])).toBe('Open to the 2022–2025 batches');
  });

  it('says the degrees and fields it names', () => {
    expect(degreeMark(['BTECH_BE'], ['Computer Science', 'Information Technology'])).toMatch(
      /\(Computer Science, Information Technology\)$/,
    );
    expect(degreeMark(['ANY_GRADUATE'], [])).toBeNull();
    expect(degreeMark([], ['Finance', 'Marketing', 'Economics'])).toBe('Finance, Marketing +1');
  });

  it('shows nothing for a job that states nothing', () => {
    const { container } = render(
      <JobEligibilityMarks
        job={{ noticePeriodPreference: [], specificDegrees: [], degreeSpecializations: [] }}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows what a job states', () => {
    render(
      <JobEligibilityMarks
        job={{
          noticePeriodPreference: ['IMMEDIATE'],
          specificDegrees: [],
          degreeSpecializations: [],
          eligibleBatches: [2025],
        }}
      />,
    );
    expect(screen.getByText('Immediate joiners only')).toBeInTheDocument();
    expect(screen.getByText('Open to the 2025 batch')).toBeInTheDocument();
  });
});

describe('walk-in dates', () => {
  it('reads a day, a range in one month and one across months', () => {
    expect(walkInDates('2026-12-03T00:00:00.000Z', null)).toBe('3 Dec');
    expect(walkInDates('2026-12-01T00:00:00.000Z', '2026-12-05T00:00:00.000Z')).toBe('1–5 Dec');
    expect(walkInDates('2026-12-30T00:00:00.000Z', '2027-01-02T00:00:00.000Z')).toBe(
      '30 Dec – 2 Jan',
    );
    expect(walkInDates(null, null)).toBeNull();
  });
});
