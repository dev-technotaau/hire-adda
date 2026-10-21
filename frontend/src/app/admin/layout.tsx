import type { Metadata } from 'next';
import AdminMfaGate from '@/components/auth/AdminMfaGate';

export const metadata: Metadata = {
  title: {
    template: '%s | Admin — Hire Adda',
    default: 'Admin Dashboard | Hire Adda',
  },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminMfaGate>{children}</AdminMfaGate>;
}
