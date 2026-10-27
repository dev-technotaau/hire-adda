import type { Metadata } from 'next';

/**
 * /support/*: pages opened from links in help desk emails (a guest's ticket,
 * the resolution survey). The links carry a token, so none of this is
 * indexed (robots.txt also disallows /support/).
 */
export const metadata: Metadata = {
  title: 'Support | Hire Adda',
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default function SupportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
