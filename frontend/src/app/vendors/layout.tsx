import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';

/**
 * The directory is a client page, so its title and canonical live here.
 * Without them it inherited the root layout's canonical, the homepage, which
 * tells search engines the page is a copy of it. A vendor's own page sets its
 * own ([slug]/layout.tsx).
 */
export const metadata: Metadata = buildMetadata({
  title: 'Recruitment Partners',
  description:
    'Find vetted staffing agencies and recruitment consultants by service, industry and location on Hire Adda.',
  url: '/vendors',
});

export default function VendorsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
