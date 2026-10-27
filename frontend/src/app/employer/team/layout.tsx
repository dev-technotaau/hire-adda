import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Team members',
};

export default function EmployerTeamLayout({ children }: { children: React.ReactNode }) {
  return children;
}
