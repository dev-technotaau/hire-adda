'use client';

import SectionError, { type ErrorScreenProps } from '@/components/common/SectionError';

export default function AdminError(props: ErrorScreenProps) {
  return <SectionError {...props} screen="admin" />;
}
