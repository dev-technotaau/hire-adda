'use client';

/**
 * Marks the page shown as an error page for the visitor analytics
 * (lib/analytics/page-tracker.ts; /super-admin/conversions → Problems):
 * 404 on the not-found page, 500 on the error page. Renders nothing.
 */

import { useEffect } from 'react';
import { notePageStatus } from '@/lib/analytics/page-tracker';

export default function PageStatusMarker({ status }: { status: number }) {
  useEffect(() => {
    notePageStatus(status);
  }, [status]);
  return null;
}
