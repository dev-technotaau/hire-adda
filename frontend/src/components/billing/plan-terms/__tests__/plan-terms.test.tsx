/**
 * One plan, one card, two lengths (23 Dec 2026): picking 3 months in Candidate
 * Premium's card changes its price, credits and button, and staff set the
 * longer options in the plan editor.
 */
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import PlanCard from '@/components/billing/PlanCard';
import PlanTermsEditor, {
  canHaveTerms,
  termDrafts,
  termsFromDrafts,
} from '@/components/super-admin/billing/PlanTermsEditor';
import { CANDIDATE_PREMIUM, EMPLOYER_STANDARD } from '@/lib/llms/__tests__/plan-fixtures';
import type { Plan, PlanFeature, PlanResource } from '@/types/billing';

let entitlements: Array<Record<string, unknown>> = [];
jest.mock('@/hooks/use-entitlements', () => ({
  useEntitlements: () => ({ snapshot: { entitlements }, isLoading: false }),
}));

const premium: Plan = {
  ...CANDIDATE_PREMIUM,
  features: [
    {
      key: 'feature.candidate_profile_boost',
      label: '7 Days Profile Boost',
      kind: 'COUNTABLE',
      included: true,
      countableLimit: 7,
      displayOrder: 1,
    } as PlanFeature,
  ],
  resources: [{ unit: 'BOOST_DAYS', quantity: 7 } as PlanResource],
  terms: [{ months: 3, validityDays: 90, pricePaise: 49_900 }],
};

beforeEach(() => {
  entitlements = [];
});

describe('Candidate Premium’s card', () => {
  it('opens on one month, with 3 months and what they save beside it', () => {
    render(<PlanCard plan={premium} layout="spotlight" />);
    expect(screen.getByRole('radio', { name: /1 month/ })).toBeChecked();
    expect(screen.getByRole('link', { name: /Get 1 month for ₹199/ })).toHaveAttribute(
      'href',
      '/billing/checkout/CAND_PREMIUM',
    );
    expect(screen.getByText('16% off')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Or 3 months for ₹499/ })).toHaveAttribute(
      'href',
      '/billing/checkout/CAND_PREMIUM?months=3',
    );
    expect(screen.getByText('7 Days Profile Boost')).toBeInTheDocument();
  });

  it('follows the length picked: price, saving, days, credits and button', () => {
    render(<PlanCard plan={premium} layout="spotlight" />);
    fireEvent.click(screen.getByRole('radio', { name: /3 months/ }));
    expect(screen.getByRole('link', { name: /Get 3 months for ₹499/ })).toHaveAttribute(
      'href',
      '/billing/checkout/CAND_PREMIUM?months=3',
    );
    expect(screen.getByText(/You save ₹98/)).toBeInTheDocument();
    expect(screen.getByText('90 days validity')).toBeInTheDocument();
    expect(screen.getByText('21 Days Profile Boost')).toBeInTheDocument();
  });

  it('opens on 3 months from a link that says so', () => {
    render(<PlanCard plan={premium} initialMonths={3} />);
    expect(screen.getByRole('radio', { name: /3 months/ })).toBeChecked();
  });

  it('offers more days to someone who has it', () => {
    entitlements = [
      {
        id: 'e1',
        planCode: 'CAND_PREMIUM',
        planCategory: 'CANDIDATE_PREMIUM',
        planPricePaise: 19_900,
        status: 'ACTIVE',
        validFrom: '2026-12-01T00:00:00Z',
        validUntil: '2026-12-31T00:00:00Z',
      },
    ];
    render(<PlanCard plan={premium} />);
    expect(screen.getByRole('link', { name: /Add 1 month for ₹199/ })).toBeInTheDocument();
    expect(screen.getByText(/new days start when your current ones end/)).toBeInTheDocument();
  });

  it('leaves the other plans’ cards as they are', () => {
    render(<PlanCard plan={EMPLOYER_STANDARD} />);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: `Buy ${EMPLOYER_STANDARD.name}` })).toHaveAttribute(
      'href',
      `/billing/checkout/${EMPLOYER_STANDARD.code}`,
    );
  });
});

describe('the plan editor’s longer options', () => {
  function Editor() {
    const [drafts, setDrafts] = useState(() => termDrafts(premium.terms));
    return (
      <>
        <PlanTermsEditor
          drafts={drafts}
          onChange={setDrafts}
          basePricePaise={19_900}
          validityDays={30}
          currency="INR"
        />
        <output>{JSON.stringify(termsFromDrafts(drafts))}</output>
      </>
    );
  }
  const sent = () => JSON.parse(screen.getByRole('status').textContent ?? 'null');

  it('shows the saving as buyers will see it, and sends paise', () => {
    render(<Editor />);
    expect(screen.getByText('16% off')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: '495' } });
    expect(screen.getByText('17% off')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'On sale' }));
    expect(sent()).toEqual([{ months: 3, validityDays: 90, pricePaise: 49_500, isActive: false }]);
  });

  it('says so when an option would save nothing, and holds one that isn’t filled in', () => {
    render(<Editor />);
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: '600' } });
    expect(screen.getByText(/Must cost less than 3 single months/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add a longer option/ }));
    const added = screen.getAllByRole('listitem')[1];
    expect(within(added).getByLabelText(/Months/)).toHaveValue(4);
    expect(within(added).getByLabelText(/Days/)).toHaveValue(120);
    expect(sent()).toBeNull();
    fireEvent.click(within(added).getByRole('button', { name: 'Remove 4 months' }));
    expect(sent()).toHaveLength(1);
  });

  it('is for one-time plans with a price of their own', () => {
    expect(canHaveTerms(premium)).toBe(true);
    expect(canHaveTerms({ ...premium, basePricePaise: 0 })).toBe(false);
    expect(canHaveTerms({ ...premium, billingCycle: 'CUSTOM' })).toBe(false);
    expect(canHaveTerms({ ...premium, requiresQuote: true })).toBe(false);
  });
});
