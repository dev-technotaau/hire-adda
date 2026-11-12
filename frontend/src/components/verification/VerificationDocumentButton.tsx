'use client';

import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { openVerificationDocument } from '@/lib/verification';
import type { ApiError } from '@/types/api';
import type { VerificationDocumentKind } from '@/types/verification';

interface Props {
  requestId: string;
  /** One of a company's papers instead of the request's own document */
  kind?: VerificationDocumentKind;
  label?: string;
  size?: 'sm' | 'md';
  variant?: 'outline' | 'ghost' | 'link';
}

/** Opens a verification request's document in a new tab (fetched by the API). */
export default function VerificationDocumentButton({
  requestId,
  kind,
  label = 'View document',
  size = 'sm',
  variant = 'outline',
}: Props) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      await openVerificationDocument(requestId, kind);
    } catch (err) {
      showToast.error((err as ApiError)?.message || "The document couldn't be opened");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      size={size}
      variant={variant}
      isLoading={busy}
      leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
      onClick={open}
      tooltip="Open the attached document in a new tab"
    >
      {label}
    </Button>
  );
}
