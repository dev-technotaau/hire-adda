/**
 * The Interview Prep page (STAGE-FEATURES FP4) is for freshers. Until 30 Nov
 * 2026 an experienced candidate was offered the fresher toolkit there. Who it's
 * for is the server's rule (backend candidate-menu.test.ts); here, that the
 * page follows it, and never shows the other stage's before it knows.
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import InterviewPrepPage from '@/app/candidate/interview-prep/page';
import { candidateService } from '@/services/candidate.service';
import type { InterviewPrep } from '@/types/stage-insights';

jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
const mockUpgrade = jest.fn();
jest.mock('@/components/billing/UpgradeModal', () => ({
  useUpgradeModal: () => ({ open: mockUpgrade, modal: null }),
}));
jest.mock('@/services/candidate.service', () => ({
  candidateService: { getInterviewPrep: jest.fn() },
}));

const getInterviewPrep = jest.mocked(candidateService.getInterviewPrep);

const prep = (over: Partial<InterviewPrep> = {}): InterviewPrep => ({
  enabled: true,
  fresher: true,
  locked: false,
  family: null,
  families: [],
  hrRound: [],
  roleQuestions: [],
  intro: null,
  ...over,
});

const FOR_FRESHERS = 'This is for a first job';
const OFFER = 'Get the Fresher toolkit';

beforeEach(() => jest.clearAllMocks());

it('tells an experienced candidate who it’s for, with nothing to buy', async () => {
  getInterviewPrep.mockResolvedValue(prep({ fresher: false }));
  render(<InterviewPrepPage />);
  expect(await screen.findByText(FOR_FRESHERS)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Update your career stage' })).toHaveAttribute(
    'href',
    '/candidate/profile?focus=career-stage',
  );
  expect(screen.queryByText(OFFER)).toBeNull();
  expect(screen.queryByText(/toolkit/i)).toBeNull();
  expect(screen.queryByText('The HR round')).toBeNull();
});

it('offers a fresher the toolkit it’s part of', async () => {
  getInterviewPrep.mockResolvedValue(prep({ locked: true }));
  render(<InterviewPrepPage />);
  fireEvent.click(await screen.findByRole('button', { name: OFFER }));
  expect(mockUpgrade).toHaveBeenCalledWith({ feature: 'feature.candidate_fresher_toolkit' });
  expect(screen.queryByText(FOR_FRESHERS)).toBeNull();
  expect(screen.queryByText('The HR round')).toBeNull();
});

it('shows a fresher with the toolkit the questions', async () => {
  getInterviewPrep.mockResolvedValue(
    prep({
      hrRound: [
        {
          id: 'q1',
          question: 'Why should we hire you?',
          whyAsked: 'To see what you bring',
          howToAnswer: 'Name two strengths',
        },
      ],
    }),
  );
  render(<InterviewPrepPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Why should we hire you?' }));
  expect(screen.getByText('Name two strengths')).toBeInTheDocument();
  expect(screen.queryByText(OFFER)).toBeNull();
  expect(screen.queryByText(FOR_FRESHERS)).toBeNull();
});

it('says it isn’t available, not what to buy, while it’s off for the site', async () => {
  getInterviewPrep.mockResolvedValue(prep({ enabled: false }));
  render(<InterviewPrepPage />);
  expect(await screen.findByText('Interview prep isn’t available right now.')).toBeInTheDocument();
  expect(screen.queryByText(OFFER)).toBeNull();
});

it('shows nothing for either stage before it knows which is theirs', async () => {
  getInterviewPrep.mockImplementation(() => new Promise<never>(() => undefined));
  render(<InterviewPrepPage />);
  await waitFor(() => expect(getInterviewPrep).toHaveBeenCalled());
  await act(async () => undefined);
  expect(screen.getByRole('heading', { name: 'Interview prep' })).toBeInTheDocument();
  expect(screen.queryByText(/For a first job/)).toBeNull();
  expect(screen.queryByText(FOR_FRESHERS)).toBeNull();
  expect(screen.queryByText(OFFER)).toBeNull();
});
