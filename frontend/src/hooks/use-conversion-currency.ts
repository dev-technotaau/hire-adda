'use client';

import { useQuery } from '@tanstack/react-query';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';

/** Shared with the Conversions API settings, which refresh it when it changes */
export const CONVERSION_CURRENCY_QUERY_KEY = ['wa-conversion-currency'] as const;

/**
 * The currency conversion values are recorded in, shown in and reported to
 * Meta in (WhatsApp settings → Conversions API). INR, the setting's default,
 * until it is known or when it cannot be read.
 */
export function useConversionCurrency(): string {
  const { data } = useQuery({
    queryKey: CONVERSION_CURRENCY_QUERY_KEY,
    queryFn: () => svc.getConversionCurrency(),
    staleTime: 10 * 60_000,
  });
  return data?.data?.currency ?? 'INR';
}
