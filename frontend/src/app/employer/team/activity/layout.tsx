import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Team activity',
};

export default function EmployerTeamActivityLayout({ children }: { children: React.ReactNode }) {
  return children;
}
