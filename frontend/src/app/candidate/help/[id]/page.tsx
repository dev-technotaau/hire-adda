'use client';

import { useParams } from 'next/navigation';
import RequesterTicketView from '@/components/support/RequesterTicketView';

/** A candidate's support ticket (components/support/RequesterTicketView). */
export default function CandidateTicketDetailPage() {
  const params = useParams();
  return <RequesterTicketView ticketId={params.id as string} role="candidate" />;
}
