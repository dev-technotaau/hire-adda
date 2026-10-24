'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import Button from '@/components/ui/Button';
import { authService } from '@/services/auth.service';
import { broadcastLogout } from '@/lib/auth-channel';
import { signOutFirebase } from '@/lib/firebase';
import { useAuthStore } from '@/store/auth.store';

/** Shared pieces of the claimant's pages (claim form, information round, account set-up). */

/** Plain text only: what a claimant types reaches emails and the review console. */
export const PLAIN = /^[^<>]*$/;

export const CLAIM_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

/** For react-dropzone's `accept`. */
export const CLAIM_ACCEPT = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

export function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Why a file can't be sent, or null when it can. */
export function fileProblem(file: File, maxBytes: number): string | null {
  if (!CLAIM_MIME_TYPES.includes(file.type)) return 'Upload a PDF, JPG, PNG or WebP file';
  if (file.size === 0) return 'This file is empty';
  if (file.size > maxBytes) return `Each file must be ${formatMb(maxBytes)} or smaller`;
  return null;
}

/** "Sign out" without leaving the page (the claim pages are for people signed out). */
export function SignedInNotice({ what, extra }: { what: string; extra?: string }) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const storeLogout = useAuthStore((s) => s.logout);
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    try {
      await authService.logout();
    } catch {
      // Sign out locally all the same.
    }
    signOutFirebase().catch(() => {});
    queryClient.clear();
    storeLogout();
    broadcastLogout();
    setBusy(false);
  };
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
      <p className="font-semibold">
        You&apos;re signed in{user?.email ? ` as ${user.email}` : ''}.
      </p>
      <p className="mt-1">
        {what} sets up the company&apos;s own Hire Adda account, so it&apos;s done signed out. Sign
        out here, then carry on.
      </p>
      {extra && <p className="mt-1">{extra}</p>}
      <Button
        className="mt-3"
        size="sm"
        variant="outline"
        isLoading={busy}
        leftIcon={<LogOut className="h-4 w-4" />}
        onClick={signOut}
      >
        Sign out
      </Button>
    </div>
  );
}
