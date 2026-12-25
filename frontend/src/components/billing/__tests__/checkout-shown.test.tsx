/**
 * A checkout counts once the page is shown to someone signed in (24 Dec 2026).
 * It counted as soon as the plan had loaded, before sign-in was known, so every
 * robot that opened a checkout's address was a "checkout started", for the ad
 * platforms too.
 */
import { render, screen, waitFor } from '@/test/utils';
import CheckoutPage from '@/app/billing/checkout/[code]/page';
import { analytics } from '@/lib/analytics/track';
import { trackFunnelStep } from '@/lib/analytics/funnel';

let mockAuth: { user: object | null; isLoading: boolean };
jest.mock('@/hooks/use-auth', () => ({ useAuth: () => mockAuth }));
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useParams: () => ({ code: 'CAND_PREMIUM' }),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/billing/checkout/CAND_PREMIUM',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/components/layout/DashboardLayout', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/hooks/use-entitlements', () => ({
  useEntitlements: () => ({ snapshot: { entitlements: [] }, isLoading: false }),
}));
jest.mock('@/services/plan.service', () => ({
  planService: {
    getByCode: () =>
      Promise.resolve(jest.requireActual('@/lib/llms/__tests__/plan-fixtures').CANDIDATE_PREMIUM),
  },
}));
jest.mock('@/lib/analytics/track', () => ({ analytics: { track: jest.fn() } }));
jest.mock('@/lib/analytics/funnel', () => ({
  trackFunnelStep: jest.fn(),
  formFailed: jest.fn(),
  formSucceeded: jest.fn(),
}));

const buyer = { id: 'u1', role: 'CANDIDATE', email: 'a@b.co', firstName: 'Asha', lastName: 'Rao' };
const checkouts = () => jest.mocked(analytics.track).mock.calls;

it('is no checkout until someone signed in sees it, and then one', async () => {
  mockAuth = { user: null, isLoading: true };
  const { rerender } = render(<CheckoutPage />);
  expect(await screen.findByRole('heading', { name: 'Checkout' })).toBeInTheDocument();
  // Signed out: the page sends them to sign in
  mockAuth = { user: null, isLoading: false };
  rerender(<CheckoutPage />);
  expect(checkouts()).toHaveLength(0);
  expect(trackFunnelStep).not.toHaveBeenCalled();

  mockAuth = { user: buyer, isLoading: false };
  rerender(<CheckoutPage />);
  await waitFor(() => expect(checkouts()).toHaveLength(1));
  expect(checkouts()[0][0]).toMatchObject({
    name: 'begin_checkout',
    props: { planCode: 'CAND_PREMIUM', valueInr: 199 },
  });
  rerender(<CheckoutPage />);
  expect(checkouts()).toHaveLength(1);
  expect(trackFunnelStep).toHaveBeenCalledTimes(1);
});
