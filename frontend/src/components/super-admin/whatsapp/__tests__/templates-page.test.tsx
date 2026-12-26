/**
 * The Templates page's two lists (26 Dec 2026). Hire Adda's own messages and the
 * campaigns share one WhatsApp account, so the page used to show a Delete button
 * beside the sign-in code message. Those now have a tab of their own, without
 * Edit, Optimise or Delete.
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { WaTemplate, WaTemplateKind } from '@/types/whatsapp';

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
jest.mock('@/components/super-admin/whatsapp/TemplateGroupsPanel', () => ({
  __esModule: true,
  default: () => null,
}));
const mockSaved = jest.fn();
jest.mock('@/components/super-admin/whatsapp/TemplateBuilder', () => ({
  __esModule: true,
  LANGUAGE_OPTIONS: [],
  default: ({ onSaved, onClose }: { onSaved: (t: unknown) => void; onClose: () => void }) => (
    <button
      onClick={() => {
        onSaved(mockSaved());
        onClose();
      }}
    >
      Save the copy
    </button>
  ),
}));
const mockList = jest.fn();
jest.mock('@/services/super-admin-whatsapp.service', () => ({
  superAdminWhatsappService: {
    listTemplates: (ask: unknown) => mockList(ask),
    listChannels: async () => ({ data: [{ id: 'ch1', isDefault: true, wabaId: 'WABA1' }] }),
  },
}));

import TemplatesPage from '@/app/super-admin/whatsapp/templates/page';

const template = (over: Partial<WaTemplate>): WaTemplate => ({
  id: over.name ?? 't',
  metaId: 'M1',
  name: 'diwali_offer',
  language: 'en',
  category: 'MARKETING',
  status: 'APPROVED',
  quality: 'GREEN',
  components: [{ type: 'BODY', text: `The text of ${over.name}` }],
  rejectionReason: null,
  lastSyncedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  platform: false,
  ...over,
});
const ROWS: Record<WaTemplateKind, WaTemplate[]> = {
  other: [template({ name: 'diwali_offer' })],
  platform: [
    template({ name: 'job_alert', platform: true }),
    template({ name: 'auth_otp', platform: true, metaId: null, status: 'LOCAL' }),
  ],
};
const answer = (items: WaTemplate[], counts = { other: 1, platform: 73 }) => ({
  data: { items, total: items.length, counts, page: 1, limit: 20, totalPages: 1 },
});

function open(address = '') {
  window.history.replaceState(null, '', `/super-admin/whatsapp/templates${address}`);
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TemplatesPage />
    </QueryClientProvider>,
  );
}
/** The buttons on a template's row */
const actionsOf = (name: string) => {
  const row = screen.getByText(`The text of ${name}`).parentElement!.parentElement!;
  return within(row)
    .getAllByRole('button')
    .map((b) => b.textContent!.trim())
    .filter((label) => label !== name);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockImplementation(async (ask: { kind: WaTemplateKind }) => answer(ROWS[ask.kind]));
});

it('opens on the templates staff work with, every action in place', async () => {
  open();
  await screen.findByText('The text of diwali_offer');

  expect(mockList).toHaveBeenCalledWith(expect.objectContaining({ kind: 'other', page: 1 }));
  expect(screen.getByRole('tab', { name: 'Campaigns & other (1)' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(actionsOf('diwali_offer')).toEqual([
    'Preview',
    'Edit',
    'New language',
    'Refresh status',
    'Analytics',
    'Optimise',
    'Delete',
  ]);
  expect(screen.queryByText(/Hire Adda sends these itself/)).not.toBeInTheDocument();
});

it('keeps Hire Adda’s own in a tab where none can be edited, re-priced or deleted', async () => {
  open('?page=3');
  await screen.findByText('The text of diwali_offer');
  fireEvent.click(screen.getByRole('tab', { name: 'Platform (73)' }));
  await screen.findByText('The text of job_alert');

  expect(actionsOf('job_alert')).toEqual([
    'Preview',
    'New language',
    'Refresh status',
    'Analytics',
  ]);
  // One that never reached Meta is only a draft: nothing sends it yet
  expect(actionsOf('auth_otp')).toEqual([
    'Preview',
    'Continue',
    'Submit for review',
    'New language',
    'Delete',
  ]);
  expect(screen.getByText(/Hire Adda sends these itself/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'WhatsApp Manager' })).toHaveAttribute(
    'href',
    expect.stringContaining('waba_id=WABA1'),
  );
  // A new list starts at its first page, and a reload or a shared link opens it again
  expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'platform', page: 1 }));
  await waitFor(() => expect(window.location.search).toBe('?tab=platform'));
});

it('never shows one list’s rows under the other’s tab while the next one loads', async () => {
  open();
  await screen.findByText('The text of diwali_offer');
  let arrive!: (value: unknown) => void;
  mockList.mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)));
  fireEvent.click(screen.getByRole('tab', { name: 'Platform (73)' }));

  expect(screen.getByText('Loading…')).toBeInTheDocument();
  expect(screen.queryByText('The text of diwali_offer')).not.toBeInTheDocument();
  expect(screen.getByRole('tab', { name: 'Platform (73)' })).toBeInTheDocument();
  arrive(answer(ROWS.platform));
  expect(await screen.findByText('The text of job_alert')).toBeInTheDocument();
});

it('says when a search has its matches in the other tab, and opens it', async () => {
  mockList.mockImplementation(async (ask: { kind: WaTemplateKind }) =>
    answer(ask.kind === 'platform' ? ROWS.platform : [], { other: 0, platform: 2 }),
  );
  open('?q=job');
  fireEvent.click(await screen.findByRole('button', { name: 'See 2 in Platform' }));

  expect(await screen.findByText('The text of job_alert')).toBeInTheDocument();
  expect(mockList).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: 'platform', q: 'job' }),
  );
});

it('says when the list couldn’t be loaded, which must not read as “none left”', async () => {
  mockList.mockRejectedValueOnce(new Error('Server error'));
  open('?tab=platform');
  await screen.findByText('The templates couldn’t be loaded.');
  expect(screen.queryByText(/No templates yet/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('The text of job_alert')).toBeInTheDocument();
  expect(screen.queryByText('The templates couldn’t be loaded.')).not.toBeInTheDocument();
});

it('opens the list a copy was saved in: another language is staff’s own template', async () => {
  mockSaved.mockReturnValue(template({ name: 'job_alert', language: 'hi', platform: false }));
  open('?tab=platform');
  await screen.findByText('The text of job_alert');
  fireEvent.click(screen.getAllByRole('button', { name: 'New language' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Save the copy' }));

  expect(await screen.findByText('The text of diwali_offer')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save the copy' })).not.toBeInTheDocument();
});
