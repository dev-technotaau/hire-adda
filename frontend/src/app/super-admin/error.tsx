'use client';

import SectionError, { type ErrorScreenProps } from '@/components/common/SectionError';

export default function SuperAdminError(props: ErrorScreenProps) {
  return <SectionError {...props} screen="super-admin" />;
}
