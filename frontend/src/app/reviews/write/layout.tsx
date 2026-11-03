import type { Metadata } from 'next';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';

/**
 * The page is a client form, so its title and canonical live here. Without
 * them it inherited the root layout's canonical, the homepage, which tells
 * search engines the page is a copy of it.
 */
export const metadata: Metadata = buildMetadata({
  title: 'Write a Company Review',
  description:
    "Rate a company you've worked for on salary, culture, work-life balance and growth, and help others choose where to work.",
  url: '/reviews/write',
});

export default function WriteReviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
