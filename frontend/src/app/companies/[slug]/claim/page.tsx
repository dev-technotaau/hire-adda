import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import ClaimCompanyForm from '@/components/company-claim/ClaimCompanyForm';

/**
 * /companies/{slug}/claim — "Claim this company" (signed out only). The form
 * loads the company itself, in the browser, so the claim endpoints see each
 * visitor's own address for their rate limits.
 */
export const metadata: Metadata = {
  title: 'Claim this company',
  description: 'Prove you represent this company on Hire Adda and manage its verified page.',
  robots: { index: false, follow: false },
};

export default async function ClaimCompanyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <PublicLayout>
      <section className="under-public-header bg-[var(--bg-secondary)] py-10 sm:py-14">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <ClaimCompanyForm slug={slug} />
        </div>
      </section>
    </PublicLayout>
  );
}
