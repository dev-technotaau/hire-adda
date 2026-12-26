/**
 * "Block marketing templates on the ordinary endpoint" (26 Dec 2026). Turning it
 * on used to stop Hire Adda's own job alerts and welcome messages, while its
 * dialog promised they would go another way. They do now, and the switch waits
 * for an account that has that other way.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { WaMarketingMessagesStatus } from '@/types/whatsapp';

const mockStatus = jest.fn();
const mockBlock = jest.fn();
jest.mock('@/services/super-admin-whatsapp.service', () => ({
  superAdminWhatsappService: {
    getMarketingMessagesStatus: async () => ({ data: mockStatus() }),
    setCloudApiMarketingDisabled: (disabled: boolean) => mockBlock(disabled),
    getMaxPriceAgreement: async () => ({ data: null }),
  },
}));
const mockConfirm = jest.fn();
jest.mock('@/components/ui/dialog-service', () => ({
  confirmDialog: (options: unknown) => mockConfirm(options),
}));
jest.mock('@/components/ui/Toast', () => ({ showToast: { success: jest.fn(), error: jest.fn() } }));

import MarketingMessagesSection from '../MarketingMessagesSection';

const status = (over: Partial<WaMarketingMessagesStatus>): WaMarketingMessagesStatus => ({
  wabaId: 'WABA1',
  available: true,
  onboardingStatus: 'ONBOARDED',
  termsStatus: null,
  termsAt: null,
  businessId: null,
  businessName: null,
  cloudApiMarketingDisabled: false,
  creativeFeatures: {},
  routeMarketing: false,
  productPolicy: 'CLOUD_API_FALLBACK',
  activitySharing: null,
  checkedAt: '2026-12-26T05:15:02.000Z',
  ...over,
});

const open = async (over: Partial<WaMarketingMessagesStatus>) => {
  mockStatus.mockReturnValue(status(over));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MarketingMessagesSection />
    </QueryClientProvider>,
  );
  return screen.findByRole('switch', { name: /Block marketing templates/ });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockConfirm.mockResolvedValue(true);
  mockBlock.mockResolvedValue({ data: status({ cloudApiMarketingDisabled: true }) });
});

it('says what goes the other way before it blocks anything', async () => {
  fireEvent.click(await open({}));

  await waitFor(() => expect(mockBlock).toHaveBeenCalledWith(true));
  expect(mockConfirm).toHaveBeenCalledWith(
    expect.objectContaining({ message: expect.stringContaining('its own messages such as job') }),
  );
});

it('blocks nothing when the question is answered with no', async () => {
  mockConfirm.mockResolvedValue(false);
  fireEvent.click(await open({}));

  await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
  expect(mockBlock).not.toHaveBeenCalled();
});

it('waits for the account to be onboarded: until then there is no other way', async () => {
  expect(await open({ onboardingStatus: 'ELIGIBLE' })).toBeDisabled();
  expect(screen.getByText(/Available once the account is onboarded/)).toBeInTheDocument();
});

it('can always be turned off again, without a question', async () => {
  const blocked = await open({ onboardingStatus: 'ELIGIBLE', cloudApiMarketingDisabled: true });
  expect(blocked).toBeEnabled();
  fireEvent.click(blocked);

  await waitFor(() => expect(mockBlock).toHaveBeenCalledWith(false));
  expect(mockConfirm).not.toHaveBeenCalled();
});
