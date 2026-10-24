import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import ClaimInfoForm from '@/components/company-claim/ClaimInfoForm';

/**
 * The link in a "We need a little more" email: the claimant sends what the
 * reviewer asked for. The token in the URL is the only key, so the page is
 * never indexed and never leaks the token in a Referer.
 */
export const metadata: Metadata = {
  title: 'More information for your claim',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ClaimInfoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <PublicLayout>
      <section className="under-public-header bg-[var(--bg-secondary)] py-10 sm:py-14">
        <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
          <ClaimInfoForm token={token} />
        </div>
      </section>
    </PublicLayout>
  );
}
