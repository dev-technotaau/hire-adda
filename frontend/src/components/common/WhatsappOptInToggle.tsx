'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import BrandIcon from '@/components/common/BrandIcon';
import Card from '@/components/ui/Card';
import { showToast } from '@/components/ui/Toast';
import { useAuth } from '@/hooks/use-auth';
import { QUERY_KEYS } from '@/constants/config';
import { contactSettingsHref } from '@/lib/contact-verification';
import {
  getSelfServeWhatsappOptIn,
  selfServeWhatsappOptIn,
  type SelfServeWhatsappOptIn,
} from '@/services/super-admin-whatsapp.service';
import type { ApiError, ApiResponse } from '@/types/api';

/**
 * Settings → Notifications → "WhatsApp messages from Hire Adda": whether Hire
 * Adda may message this person on WhatsApp at all (the number's contact
 * record, backend services/whatsapp-optin.service.ts).
 *
 * It shows the real choice (2 Dec 2026). Nothing could read it before, so it
 * opened switched off for everyone, while messages were going out. It's on
 * unless they turned it off, also before a number is added or WhatsApp is
 * verified: updates start once WhatsApp is verified (the owner's decision).
 * Off stops every WhatsApp update; messages about the account's security
 * (codes they ask for, password and sign-in changes) still arrive.
 *
 * The "WhatsApp Notifications" row above it chooses whether notifications
 * also use WhatsApp; this switch is over it.
 */
export default function WhatsappOptInToggle() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: QUERY_KEYS.AUTH.WHATSAPP_OPT_IN,
    queryFn: () => getSelfServeWhatsappOptIn(),
    staleTime: 60_000,
  });
  const state = data?.data;
  // On unless they turned it off: not set sends, the same rule as sending
  const optedIn = state ? state.status !== 'OPTED_OUT' : true;

  const mutation = useMutation({
    mutationFn: (next: boolean) => selfServeWhatsappOptIn(next),
    onSuccess: (_data, next) => {
      queryClient.setQueryData<ApiResponse<SelfServeWhatsappOptIn>>(
        QUERY_KEYS.AUTH.WHATSAPP_OPT_IN,
        (old) =>
          old?.data
            ? { ...old, data: { ...old.data, status: next ? 'OPTED_IN' : 'OPTED_OUT' } }
            : old,
      );
      // The dashboard banner asks about WhatsApp only while it isn't turned off
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.AUTH.CONTACT_REMINDERS });
      showToast.success(
        next
          ? 'WhatsApp messages from Hire Adda are on'
          : 'WhatsApp messages from Hire Adda are off',
      );
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error?.message || 'Failed to update your WhatsApp preference');
    },
  });

  const handleToggle = () => {
    if (mutation.isPending || isLoading) return;
    mutation.mutate(!optedIn);
  };

  const number = state?.number ?? null;
  const verified = Boolean(user?.isWhatsappVerified);

  // What happens now, in one line
  let status: React.ReactNode;
  if (isLoading) {
    status = 'Checking your setting…';
  } else if (isError) {
    status = (
      <>
        Couldn&apos;t load your setting.{' '}
        <button
          type="button"
          onClick={() => void refetch()}
          className="text-primary hover:text-primary-hover cursor-pointer underline"
        >
          Try again
        </button>
      </>
    );
  } else if (!optedIn) {
    status =
      'Off: Hire Adda sends you no WhatsApp updates. Messages about your account’s security (codes you ask for, password and sign-in changes) still arrive.';
  } else if (!number) {
    status = (
      <>
        On by default: updates start once you add a mobile number and verify WhatsApp.{' '}
        <Link href={contactSettingsHref(user?.role, 'mobile')} className="text-primary underline">
          Add a number
        </Link>
      </>
    );
  } else if (!verified) {
    status = (
      <>
        On by default: updates start once you verify WhatsApp on {number}.{' '}
        <Link href={contactSettingsHref(user?.role, 'whatsapp')} className="text-primary underline">
          Verify WhatsApp
        </Link>
      </>
    );
  } else {
    status = `On: updates go to ${number} on WhatsApp. Turn off to stop them all; messages about your account’s security still arrive.`;
  }

  const busy = mutation.isPending || isLoading;

  return (
    <Card variant="bordered">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-green-100">
          <BrandIcon name="whatsapp" className="h-5 w-5 text-green-600" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">
            WhatsApp messages from Hire Adda
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Whether Hire Adda may message you on WhatsApp at all. When it&apos;s off, the WhatsApp
            Notifications choice above doesn&apos;t matter.
          </p>
        </div>
      </div>
      <label
        className={`flex items-center justify-between gap-4 rounded-lg border border-[var(--border)] p-4 transition-colors hover:bg-[var(--bg-secondary)] ${
          busy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <BrandIcon name="whatsapp" className="h-5 w-5 shrink-0 text-[var(--text-muted)]" />
          <p className="text-sm font-medium text-[var(--text)]">Allow WhatsApp messages</p>
        </div>
        <div className="relative shrink-0">
          <input
            type="checkbox"
            role="switch"
            checked={optedIn}
            disabled={busy}
            onChange={handleToggle}
            className="peer sr-only"
            aria-label="Allow WhatsApp messages from Hire Adda"
          />
          <div className="peer-checked:bg-primary peer-focus-visible:ring-primary h-6 w-11 rounded-full bg-[var(--border)] transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2" />
          <div className="absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5" />
        </div>
      </label>
      {/* Outside the label: its links and button mustn't become what the label clicks */}
      <p className="mt-2 px-1 text-xs text-[var(--text-muted)]" aria-live="polite">
        {status}
      </p>
    </Card>
  );
}
