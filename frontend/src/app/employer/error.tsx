'use client';

import SectionError, { type ErrorScreenProps } from '@/components/common/SectionError';

export default function EmployerError(props: ErrorScreenProps) {
  return <SectionError {...props} screen="employer" />;
}
