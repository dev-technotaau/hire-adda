import type { Metadata } from 'next';
import PublicLayout from '@/components/layout/PublicLayout';
import ConfirmOptOut from './ConfirmOptOut';

/**
 * The confirmation link of a /bot opt-out request (§3.7). The token is the
 * link's only key: never indexed, never sent on in a Referer.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Confirm your request',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ConfirmOptOutPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <PublicLayout>
      <section className="under-public-header bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8">
          <h1 className="mb-4 text-2xl font-bold text-[var(--text)]">Confirm your request</h1>
          <ConfirmOptOut token={token} />
        </div>
      </section>
    </PublicLayout>
  );
}
