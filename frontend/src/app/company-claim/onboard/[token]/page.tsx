import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import ClaimOnboardingForm from '@/components/company-claim/ClaimOnboardingForm';

/**
 * The link in a "Your claim is approved" email: the claimant sets up the
 * company's account (email confirmed by a code, mobile, password). Never
 * indexed; the token never leaves in a Referer.
 */
export const metadata: Metadata = {
  title: 'Set up your company account',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ClaimOnboardingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <PublicLayout>
      <section className="under-public-header bg-[var(--bg-secondary)] py-10 sm:py-14">
        <div className="mx-auto max-w-md px-4 sm:px-0">
          <ClaimOnboardingForm token={token} />
        </div>
      </section>
    </PublicLayout>
  );
}
