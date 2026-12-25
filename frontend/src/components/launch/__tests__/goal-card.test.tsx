/** "My goal for 2027": each goal is a real job alert, made, found again, and changed */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { candidateService } from '@/services/candidate.service';
import type { JobAlert } from '@/types/candidate';
import GoalCard from '../GoalCard';
import { alertFor, goalAmong, GOALS, goalsFor, type GoalDetails, type GoalKey } from '../goals';
import { LaunchProvider } from '../season';
import type { LaunchPhase } from '@/lib/launch';

function MockRobot({ opening }: { opening?: unknown }) {
  return <i data-testid="robot" data-calls={opening !== undefined} />;
}
jest.mock('next/dynamic', () => () => MockRobot);
jest.mock('@/services/candidate.service', () => ({
  candidateService: {
    getJobAlerts: jest.fn(),
    createJobAlert: jest.fn(),
    updateJobAlert: jest.fn(),
    getJobAlertMatches: jest.fn(),
  },
}));
jest.mock('@/components/search/PlacePicker', () => ({
  __esModule: true,
  default: ({ label, location }: { label: string; location?: string }) => (
    <input aria-label={label} readOnly value={location ?? ''} />
  ),
}));
const mockApi = candidateService as jest.Mocked<typeof candidateService>;

const DETAILS: GoalDetails = { role: ' Data Analyst ', location: 'Pune', place: 'p1', pay: '' };
const alert = (over: Partial<JobAlert>): JobAlert => ({
  id: 'a1',
  name: 'My goal for 2027: Work from home',
  filters: { workMode: 'REMOTE' },
  frequency: 'DAILY',
  isActive: true,
  lastNotifiedAt: null,
  newMatchCount: 0,
  createdAt: '2026-12-27T00:00:00Z',
  updatedAt: '2026-12-27T00:00:00Z',
  ...over,
});

describe('a goal as a job alert', () => {
  it('asks the job search for what the goal means', () => {
    const filters = (key: GoalKey, over: Partial<GoalDetails> = {}) =>
      alertFor(key, { ...DETAILS, ...over })?.filters;
    const known = { keyword: 'Data Analyst', location: 'Pune', place: 'p1' };
    expect(filters('NEW_JOB')).toEqual(known);
    expect(filters('FIRST_JOB')).toEqual({ ...known, experienceLevel: 'FRESHER,ENTRY' });
    expect(filters('INTERNSHIP')).toEqual({ ...known, type: 'INTERNSHIP' });
    expect(filters('BETTER_PAY', { pay: '800000' })).toEqual({ ...known, salaryMin: 800000 });
    // From home is searched everywhere
    expect(filters('WORK_FROM_HOME')).toEqual({ keyword: 'Data Analyst', workMode: 'REMOTE' });
  });

  it('doesn’t make one without what its search needs', () => {
    const none = { role: '', location: '', place: '', pay: '' };
    expect(alertFor('NEW_JOB', none)).toBeNull();
    expect(alertFor('NEAR_HOME', none)).toBeNull();
    expect(alertFor('BETTER_PAY', none)).toBeNull();
    // These say enough by themselves: the API wants one filter at least
    for (const key of ['FIRST_JOB', 'INTERNSHIP', 'WORK_FROM_HOME'] as const) {
      expect(Object.keys(alertFor(key, none)!.filters).length).toBeGreaterThan(0);
    }
  });

  it('is found again among their alerts, and offered by career stage', () => {
    expect(goalAmong([alert({ id: 'x', name: 'Analyst in Pune' }), alert({})])).toMatchObject({
      alert: { id: 'a1' },
      label: 'Work from home',
    });
    expect(goalAmong([alert({ name: 'Analyst in Pune' })])).toBeNull();
    expect(goalsFor(true)).toContain('FIRST_JOB');
    expect(goalsFor(false)).not.toContain('FIRST_JOB');
    // The API keeps a name of 100 letters at most
    for (const key of Object.keys(GOALS) as GoalKey[]) {
      const made = alertFor(key, { ...DETAILS, pay: '500000' })!;
      expect(made.name.length).toBeLessThan(100);
    }
  });
});

const show = async (alerts: JobAlert[], phase: LaunchPhase = 'countdown', fresher = false) => {
  jest.useFakeTimers({
    now: Date.parse(phase === 'over' ? '2027-02-02T00:00:00Z' : '2026-12-27T06:00:00Z'),
    doNotFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'queueMicrotask'],
  });
  mockApi.getJobAlerts.mockResolvedValue({ data: alerts } as never);
  const view = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LaunchProvider phase={phase}>
        <GoalCard
          fresher={fresher}
          profile={{
            currentRole: 'Data Analyst',
            preferredLocations: ['Pune'],
            currSalary: 620000,
          }}
        />
      </LaunchProvider>
    </QueryClientProvider>,
  );
  if (phase !== 'over') await screen.findByRole('region');
  return view;
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.useRealTimers());

it('turns a goal into a daily alert with what their profile says', async () => {
  await show([]);
  press('Better pay');
  expect(screen.getByLabelText(/Job title or skill/)).toHaveValue('Data Analyst');
  expect(screen.getByLabelText(/Where/)).toHaveValue('Pune');
  mockApi.createJobAlert.mockResolvedValue({} as never);
  mockApi.getJobAlerts.mockResolvedValue({
    data: [alert({ name: 'My goal for 2027: Better pay' })],
  } as never);
  press('Set my goal');
  expect(await screen.findByText('Your goal for 2027: Better pay')).toBeInTheDocument();
  // The next step up from what they earn
  expect(mockApi.createJobAlert).toHaveBeenCalledWith({
    name: 'My goal for 2027: Better pay',
    frequency: 'DAILY',
    filters: { keyword: 'Data Analyst', location: 'Pune', salaryMin: 800000 },
  });
  expect(screen.getByTestId('robot')).toHaveAttribute('data-calls', 'true');
});

it('says what is new for it, without clearing the count on the Job Alerts page', async () => {
  await show([alert({ newMatchCount: 3 })]);
  expect(screen.getByRole('region')).toHaveTextContent('3 new jobs for it since you last looked.');
  expect(screen.getByRole('link', { name: 'See the jobs' })).toHaveAttribute(
    'href',
    '/candidate/job-alerts?matches=a1',
  );
  // Opening an alert's jobs is what clears it
  expect(mockApi.getJobAlertMatches).not.toHaveBeenCalled();
  expect(screen.getByTestId('robot')).toHaveAttribute('data-calls', 'false');
});

it('changes the goal they have, instead of adding another alert', async () => {
  await show([alert({ isActive: false })]);
  expect(screen.getByRole('region')).toHaveTextContent('Its job alert is paused.');
  press('Change');
  expect(screen.getByRole('button', { name: 'Keep “Work from home”' })).toBeInTheDocument();
  press('A new job');
  press('Set my goal');
  await waitFor(() =>
    expect(mockApi.updateJobAlert).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({ name: 'My goal for 2027: A new job', isActive: true }),
    ),
  );
  expect(mockApi.createJobAlert).not.toHaveBeenCalled();
});

it('says what is missing, and asks nothing of the server', async () => {
  await show([]);
  press('A new job');
  fireEvent.change(screen.getByLabelText('Job title or skill'), { target: { value: ' ' } });
  press('Set my goal');
  expect(screen.getByText('Say which job you want')).toBeInTheDocument();
  expect(mockApi.createJobAlert).not.toHaveBeenCalled();
});

it('tells someone with ten alerts what to do', async () => {
  await show([], 'countdown', true);
  press('My first job');
  mockApi.createJobAlert.mockRejectedValue({ code: 'MAX_ALERTS_REACHED', message: 'Maximum 10' });
  press('Set my goal');
  expect(await screen.findByRole('alert')).toHaveTextContent('You already have 10 job alerts');
  expect(screen.getByRole('link', { name: 'Delete one' })).toHaveAttribute(
    'href',
    '/candidate/job-alerts',
  );
});

it('goes after January, and asks for nothing then', async () => {
  const { container } = await show([], 'over');
  expect(container).toBeEmptyDOMElement();
  expect(mockApi.getJobAlerts).not.toHaveBeenCalled();
});
