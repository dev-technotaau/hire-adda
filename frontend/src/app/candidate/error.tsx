'use client';

import SectionError, { type ErrorScreenProps } from '@/components/common/SectionError';

export default function CandidateError(props: ErrorScreenProps) {
  return <SectionError {...props} screen="candidate" />;
}
