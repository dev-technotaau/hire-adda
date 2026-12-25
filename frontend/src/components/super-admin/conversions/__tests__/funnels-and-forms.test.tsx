import { render, screen, within } from '@/test/utils';
import type { FormReport, FunnelReport, FunnelStepReport } from '@/types/conversions';
import { FunnelDetail, FunnelList } from '../Funnels';
import Forms from '../Forms';

const step = (label: string, more: Partial<FunnelStepReport>): FunnelStepReport => ({
  key: label,
  label,
  optional: false,
  journeys: 0,
  fromStart: 0,
  fromPrevious: null,
  leftHere: 0,
  skippedHere: 0,
  shownTo: more.journeys ?? 0,
  medianSeconds: null,
  ...more,
});

const report: FunnelReport = {
  id: 'onboarding_candidate',
  label: 'Candidate onboarding',
  description: 'The steps that set up a new candidate’s profile.',
  byPerson: true,
  started: 10,
  completed: 7,
  completionRate: 0.7,
  idleVisits: 8,
  steps: [
    step('Welcome', { journeys: 10, fromStart: 1, leftHere: 1 }),
    step('Work experience', { journeys: 9, fromStart: 0.9, optional: true, shownTo: 5 }),
    step('Education', {
      journeys: 9,
      fromStart: 0.9,
      leftHere: 1,
      skippedHere: 1,
      medianSeconds: 240,
    }),
    step('Finished', { journeys: 7, fromStart: 0.7 }),
  ],
  byDevice: [{ device: 'mobile', started: 10, completed: 7 }],
  bySource: [{ source: 'google.com', started: 10, completed: 7 }],
  byStage: [],
};
const rows = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('FunnelDetail', () => {
  it('says who got to each step, who left there and who went on', () => {
    render(<FunnelDetail report={report} loading={false} />);
    const [welcome, experience, education, finished] = rows();
    expect(welcome).toBe('1. Welcome10 got here · 100%1 left here9 went on');
    expect(experience).toContain('shown to 5 of them, the others go straight past it');
    expect(education).toBe(
      '3. Education9 got here · 90%1 left here1 chose “Skip for now”7 went onusually 4m after starting',
    );
    expect(finished).toBe('4. Finished7 finished · 70%');
    expect(screen.getByText(/Not counted: 8 automated visits/)).toBeInTheDocument();
    // Named as staff read them, never "Google.Com"
    expect(screen.getByText('google.com')).toBeInTheDocument();
    expect(screen.getByText('Mobile')).toBeInTheDocument();
  });
});

describe('FunnelList', () => {
  it('names the step most left at, with the numbers', () => {
    render(
      <FunnelList
        funnels={[
          {
            id: 'onboarding_employer',
            label: 'Employer onboarding',
            started: 7,
            completed: 2,
            completionRate: 2 / 7,
            previousRate: 1,
            biggestDrop: { step: 'Legal & financial', left: 4, of: 6 },
          },
        ]}
        selected=""
        onSelect={jest.fn()}
      />,
    );
    expect(screen.getByRole('button')).toHaveTextContent(
      'Employer onboarding29%2 of 7 finished · 100% in the period beforeMost leave at: Legal & financial (4 of 6)',
    );
  });
});

describe('Forms', () => {
  it('shows each visit once, in words and never in code names', () => {
    const form: FormReport = {
      form: 'register_candidate',
      label: 'Candidate sign-up',
      starts: 30,
      successes: 12,
      abandons: 18,
      leftAfterError: 5,
      skipped: 0,
      errors: 31,
      completionRate: 0.4,
      medianSecondsToSubmit: 62,
      topErrors: [
        { code: 'VALIDATION', count: 27 },
        { code: 'SOME_NEW_CODE', count: 1 },
      ],
      topAbandonFields: [
        { field: 'acceptTerms', count: 3 },
        { field: 'degree-specializations', count: 2 },
        { field: 'llpin', count: 1 },
        { field: '', count: 1 },
      ],
    };
    const { container } = render(<Forms data={[form]} />);
    const cells = within(screen.getAllByRole('row')[1]).getAllByRole('cell');
    expect(cells.map((c) => c.textContent)).toEqual([
      'Candidate sign-up',
      '30',
      '12',
      '185 after an error',
      '40%',
      '31',
      '1m',
    ]);
    for (const words of [
      'Something missing or not valid',
      'Some new code',
      'Accept terms',
      'Degree specializations',
      'LLPIN',
      'Not known',
    ]) {
      expect(screen.getByText(words)).toBeInTheDocument();
    }
    expect(container).not.toHaveTextContent(/register_candidate|VALIDATION|acceptTerms/);
  });
});
