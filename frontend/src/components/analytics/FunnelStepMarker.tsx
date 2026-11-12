'use client';

import { useFunnelStep, type FunnelId } from '@/lib/analytics/funnel';

/**
 * Counts a funnel step when the page shows it, for pages rendered on the
 * server (the plans pages: the checkout funnel's first step). Renders nothing.
 */
export default function FunnelStepMarker({
  funnel,
  step,
  index,
}: {
  funnel: FunnelId;
  step: string;
  index?: number;
}) {
  useFunnelStep(funnel, step, { index });
  return null;
}
