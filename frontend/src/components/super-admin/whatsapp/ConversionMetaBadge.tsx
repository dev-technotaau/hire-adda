'use client';

import { cn } from '@/lib/utils';
import { CAPI_STATUS_LABEL, capiStatusClass } from '@/lib/wa-conversions';
import type { WaCapiDeliveryStatus } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

/**
 * Where one conversion stands with Meta's Conversions API, with Meta's reason
 * on hover. The same badge on the campaign page and in the conversation panel.
 */
export default function ConversionMetaBadge({
  status,
  error,
  className,
}: {
  status: WaCapiDeliveryStatus;
  error?: string | null;
  className?: string;
}) {
  return (
    <Tooltip content={error ?? undefined} inline>
      <span
        className={cn(
          'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
          capiStatusClass(status),
          className,
        )}
      >
        Meta: {CAPI_STATUS_LABEL[status] ?? status}
      </span>
    </Tooltip>
  );
}
