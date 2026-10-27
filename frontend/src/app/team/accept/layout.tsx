import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Team invitation | Hire Adda',
  robots: { index: false, follow: false },
};

export default function TeamInvitationLayout({ children }: { children: React.ReactNode }) {
  return children;
}
