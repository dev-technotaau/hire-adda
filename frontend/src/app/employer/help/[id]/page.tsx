'use client';

import { useParams } from 'next/navigation';
import RequesterTicketView from '@/components/support/RequesterTicketView';

/** An employer's support ticket (components/support/RequesterTicketView). */
export default function EmployerTicketDetailPage() {
  const params = useParams();
  return <RequesterTicketView ticketId={params.id as string} role="employer" />;
}
