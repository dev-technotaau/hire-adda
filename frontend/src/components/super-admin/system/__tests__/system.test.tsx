/**
 * The System page (24 Dec 2026): a replay covers the time chosen in India,
 * counts first and says what it does; queues and events in people's words.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const service = {
  keptEvents: jest.fn(),
  replayPreview: jest.fn(),
  replay: jest.fn(),
};
jest.mock('@/services/staff-dashboard.service', () => ({
  systemService: {
    keptEvents: () => service.keptEvents(),
    replayPreview: (c: unknown) => service.replayPreview(c),
    replay: (c: unknown) => service.replay(c),
  },
}));
jest.mock('@/components/ui/DatePicker', () => ({
  __esModule: true,
  default: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
  }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
const toast = { success: jest.fn(), warning: jest.fn(), info: jest.fn(), error: jest.fn() };
jest.mock('@/components/ui/Toast', () => ({
  showToast: {
    success: (m: string) => toast.success(m),
    warning: (m: string) => toast.warning(m),
    info: (m: string) => toast.info(m),
    error: (m: string) => toast.error(m),
  },
}));

import EventReplay, { inIndia } from '../EventReplay';
import { eventLabel, queueLabel } from '../names';

const show = async () => {
  service.keptEvents.mockResolvedValue({
    since: '2026-11-24T10:00:00Z',
    kinds: [{ eventType: 'user.registered', count: 21 }],
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EventReplay />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText('From (India time)'), {
    target: { value: '2026-12-01T10:00' },
  });
  fireEvent.change(screen.getByLabelText('To (India time)'), {
    target: { value: '2026-12-01T12:30' },
  });
  fireEvent.click(await screen.findByLabelText('Someone signed up (21)'));
};

beforeEach(() => jest.clearAllMocks());

it('reads the time chosen as India’s', () => {
  expect(inIndia('2026-12-01T10:00')).toBe('2026-12-01T04:30:00.000Z');
});

it('counts first, warns, and replays only once confirmed', async () => {
  service.replayPreview.mockResolvedValue({ total: 1200, limit: 1000, kinds: [] });
  service.replay.mockResolvedValue({ replayed: 998, errors: 2, left: 200 });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Count them first' }));
  expect(await screen.findByText(/sends the welcome email/)).toBeInTheDocument();
  expect(screen.getByText('Replay 1,000 events?')).toBeInTheDocument();
  expect(service.replay).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Replay them' }));
  await waitFor(() =>
    expect(service.replay).toHaveBeenCalledWith({
      startTime: '2026-12-01T04:30:00.000Z',
      endTime: '2026-12-01T07:00:00.000Z',
      eventTypes: ['user.registered'],
    }),
  );
  await waitFor(() =>
    expect(toast.warning).toHaveBeenCalledWith(
      '998 events replayed; 2 couldn’t be; 200 later ones weren’t reached: replay those next',
    ),
  );
});

it('starts nothing when no such event happened then', async () => {
  service.replayPreview.mockResolvedValue({ total: 0, limit: 1000, kinds: [] });
  await show();
  fireEvent.click(screen.getByRole('button', { name: 'Count them first' }));
  await waitFor(() => expect(toast.info).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Replay them' })).not.toBeInTheDocument();
});

it('names queues and events in words', () => {
  expect(queueLabel('whatsapp-inbound-queue')).toBe('WhatsApp inbound');
  expect(queueLabel('email-queue')).toBe('Email');
  expect(queueLabel('sms-queue')).toBe('SMS');
  expect(eventLabel('user.registered')).toBe('Someone signed up');
  expect(eventLabel('billing.order.paid')).toBe('Billing: order paid');
  expect(eventLabel(null)).toBe('Not known any more');
});
