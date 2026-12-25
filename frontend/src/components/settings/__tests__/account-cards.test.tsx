/**
 * Deleting the account and downloading its data, in Settings, and the banner
 * that offers to keep it (23 Dec 2026). Both buttons only looked as if they
 * worked: one said deletion wasn't available yet, the other promised an email
 * nobody was sent.
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@/test/utils';
import AccountDeletionBanner from '@/components/layout/AccountDeletionBanner';
import DeleteAccountCard from '@/components/settings/DeleteAccountCard';
import DownloadMyDataCard from '@/components/settings/DownloadMyDataCard';
import { showToast } from '@/components/ui/Toast';
import { accountService } from '@/services/account.service';
import { useAuthStore } from '@/store/auth.store';
import type { AccountDeletion, DataExportState, User } from '@/types/auth';

jest.mock('framer-motion', () => {
  const Plain = ({ children, className }: { children?: ReactNode; className?: string }) => (
    <div className={className}>{children}</div>
  );
  return {
    motion: { div: Plain },
    AnimatePresence: ({ children }: { children?: ReactNode }) => <>{children}</>,
  };
});
const mockLogout = jest.fn();
let mockUser: Partial<User> = {};
jest.mock('@/hooks/use-auth', () => ({
  useAuth: () => ({ user: mockUser, logout: mockLogout }),
}));
jest.mock('@/hooks/use-otp-config', () => ({ useOtpConfig: () => ({ LENGTH: 6 }) }));
jest.mock('@/components/ui/Toast', () => ({
  showToast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));
jest.mock('@/services/session.service', () => ({
  sessionService: {
    getReauthMethods: jest.fn(async () => ({ status: 'success', data: { methods: ['password'] } })),
  },
}));
jest.mock('@/services/account.service', () => ({
  accountService: {
    getDeletion: jest.fn(),
    sendDeletionCode: jest.fn(),
    requestDeletion: jest.fn(),
    keepAccount: jest.fn(),
    getDataExport: jest.fn(),
    requestDataExport: jest.fn(),
    dataExportFileUrl: (id: string) => `/api/proxy/auth/me/data-export/${id}/file`,
  },
}));

const service = jest.mocked(accountService);
const ok = <T,>(data: T, message = '') => ({ status: 'success' as const, message, data });
const deletion = (over: Partial<AccountDeletion> = {}): AccountDeletion => ({
  requestedAt: null,
  deletesAt: '2027-01-21T06:30:00.000Z',
  blocked: null,
  openJobs: 0,
  teams: [],
  companyPageStays: false,
  autopay: false,
  ...over,
});
const copy = (over: Partial<DataExportState> = {}): DataExportState => ({
  status: 'NONE',
  id: null,
  requestedAt: null,
  readyAt: null,
  availableUntil: null,
  fileSize: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { id: 'u1', role: 'CANDIDATE' };
  service.getDeletion.mockResolvedValue(ok(deletion()));
  service.getDataExport.mockResolvedValue(ok(copy()));
});

describe('Delete Account', () => {
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Account' }));
    return screen.findByLabelText('Password');
  };

  it('says when, what stops and what is kept, and asks for the password', async () => {
    service.getDeletion.mockResolvedValue(ok(deletion({ autopay: true })));
    render(<DeleteAccountCard />);
    const password = await open();
    expect(screen.getAllByText(/21 Jan 2027/).length).toBeGreaterThan(0);
    expect(screen.getByText(/can’t find you in the candidate search/)).toBeInTheDocument();
    expect(screen.getByText(/Autopay stops/)).toBeInTheDocument();
    expect(screen.getByText(/invoices and payment records/)).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Delete My Account' });
    expect(confirm).toBeDisabled();
    fireEvent.change(password, { target: { value: 'right' } });
    expect(confirm).toBeEnabled();
  });

  it('asks for the deletion, says until when it can be kept, and signs out', async () => {
    service.requestDeletion.mockResolvedValue(ok({ deletesAt: '2027-01-21T06:30:00.000Z' }));
    render(<DeleteAccountCard />);
    fireEvent.change(await open(), { target: { value: 'right' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete My Account' }));
    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
    expect(service.requestDeletion).toHaveBeenCalledWith({ password: 'right' });
    expect(showToast.success).toHaveBeenCalledWith(
      'Your account will be deleted on 21 Jan 2027. Sign in before then to keep it.',
    );
  });

  it('stays signed in, with the reason, when the password is wrong', async () => {
    service.requestDeletion.mockRejectedValue({ message: 'Incorrect password' });
    render(<DeleteAccountCard />);
    fireEvent.change(await open(), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete My Account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect password');
    expect(mockLogout).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete My Account' })).toBeEnabled();
  });

  it('tells an employer about their jobs and teams', async () => {
    mockUser = { id: 'u2', role: 'EMPLOYER' };
    service.getDeletion.mockResolvedValue(ok(deletion({ openJobs: 3, teams: ['Acme', 'Zenith'] })));
    render(<DeleteAccountCard />);
    await open();
    expect(screen.getByText('Your 3 open jobs close.')).toBeInTheDocument();
    expect(screen.getByText(/You leave the team at Acme and Zenith\./)).toBeInTheDocument();
    expect(screen.queryByText(/candidate search/)).not.toBeInTheDocument();
  });

  it('links a copy of their data on the same page’s Privacy tab', async () => {
    render(<DeleteAccountCard />);
    await open();
    expect(screen.getByRole('link', { name: 'Download your data' })).toHaveAttribute(
      'href',
      '/candidate/settings?tab=privacy#download-my-data',
    );
  });

  it('doesn’t say that a company page they had claimed is deleted', async () => {
    mockUser = { id: 'u2', role: 'EMPLOYER' };
    service.getDeletion.mockResolvedValue(ok(deletion({ companyPageStays: true })));
    render(<DeleteAccountCard />);
    expect(await screen.findByText(/goes back to unclaimed/)).toBeInTheDocument();
    await open();
    expect(screen.getByText(/it stays, as a page nobody has claimed/)).toBeInTheDocument();
  });

  it('gives the reason when it can’t be asked for yet', async () => {
    mockUser = { id: 'u2', role: 'EMPLOYER' };
    service.getDeletion.mockResolvedValue(ok(deletion({ blocked: 'Acme has team members.' })));
    render(<DeleteAccountCard />);
    expect(await screen.findByText('Acme has team members.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Account' })).toBeDisabled();
  });
});

describe('keeping the account', () => {
  const asked = { requestedAt: '2026-12-23T06:30:00.000Z' };

  it('is offered on the card once deletion was asked for', async () => {
    service.getDeletion.mockResolvedValue(ok(deletion(asked)));
    service.keepAccount.mockResolvedValue(ok({ kept: true }));
    render(<DeleteAccountCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    await waitFor(() => expect(service.keepAccount).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button', { name: 'Delete Account' })).not.toBeInTheDocument();
  });

  it('is offered on every dashboard page, with the date', async () => {
    mockUser = { id: 'u1', role: 'CANDIDATE', deletionRequestedAt: asked.requestedAt };
    useAuthStore.setState({ user: mockUser as User });
    service.getDeletion.mockResolvedValue(ok(deletion(asked)));
    service.keepAccount.mockResolvedValue(ok({ kept: true }));
    render(<AccountDeletionBanner />);
    expect(
      await screen.findByText('Your account will be deleted on 21 Jan 2027'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    await waitFor(() => expect(showToast.success).toHaveBeenCalledWith('Your account stays.'));
    // Every page's banner goes at once
    expect(useAuthStore.getState().user?.deletionRequestedAt).toBeNull();
  });

  it('isn’t offered once the day has come', async () => {
    const past = { requestedAt: '2020-01-01T00:00:00.000Z', deletesAt: '2020-01-30T00:00:00.000Z' };
    mockUser = { id: 'u1', role: 'CANDIDATE', deletionRequestedAt: past.requestedAt };
    service.getDeletion.mockResolvedValue(ok(deletion(past)));
    render(
      <>
        <AccountDeletionBanner />
        <DeleteAccountCard />
      </>,
    );
    expect(await screen.findAllByText(/Your account is being deleted now/)).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Keep my account' })).not.toBeInTheDocument();
  });

  it('shows and asks nothing for everyone else', () => {
    const { container } = render(<AccountDeletionBanner />);
    expect(container.querySelector('[role="region"]')).toBeNull();
    expect(service.getDeletion).not.toHaveBeenCalled();
  });
});

describe('Download My Data', () => {
  it('asks for a copy and then waits for it', async () => {
    service.requestDataExport.mockResolvedValue(
      ok(copy({ status: 'PREPARING', id: 'e1' }), 'We’re preparing your data.'),
    );
    render(<DownloadMyDataCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Request My Data' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/We're preparing your data/);
    expect(showToast.success).toHaveBeenCalledWith('We’re preparing your data.');
    expect(screen.queryByRole('button', { name: 'Request My Data' })).not.toBeInTheDocument();
  });

  it('gives the file as a plain download, with its size and until when', async () => {
    service.getDataExport.mockResolvedValue(
      ok(
        copy({
          status: 'READY',
          id: 'e1',
          fileSize: 3 * 1024 * 1024,
          availableUntil: '2026-12-30T09:30:00.000Z',
        }),
      ),
    );
    render(<DownloadMyDataCard />);
    const link = await screen.findByRole('link', { name: 'Download' });
    expect(link).toHaveAttribute('href', '/api/proxy/auth/me/data-export/e1/file');
    expect(link).toHaveAttribute('download');
    expect(screen.getByText(/ZIP, 3 MB/)).toBeInTheDocument();
    expect(screen.getByText(/Download it until 30 Dec 2026/)).toBeInTheDocument();
  });

  it('lets them ask again after a failure, and says there was one', async () => {
    service.getDataExport.mockResolvedValue(ok(copy({ status: 'FAILED', id: 'e1' })));
    render(<DownloadMyDataCard />);
    expect(await screen.findByText(/Something went wrong last time/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Request My Data' })).toBeEnabled();
  });

  it('says why when it can’t be asked for', async () => {
    service.requestDataExport.mockRejectedValue({ message: 'Please try again later.' });
    render(<DownloadMyDataCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Request My Data' }));
    await waitFor(() => expect(showToast.error).toHaveBeenCalledWith('Please try again later.'));
  });
});
