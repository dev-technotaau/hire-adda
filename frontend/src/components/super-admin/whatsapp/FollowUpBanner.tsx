'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';

/**
 * WhatsApp could not deliver our last message in this chat: why, and a way to
 * mark it done once the customer was reached another way. It also clears by
 * itself when they write again.
 */
export default function FollowUpBanner({
  conversationId,
  reason,
}: {
  conversationId: string;
  reason: string | null;
}) {
  const qc = useQueryClient();
  const clearM = useMutation({
    mutationFn: () => svc.clearFollowUp(conversationId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['wa-conversations'] });
      void qc.invalidateQueries({ queryKey: ['wa-conversation', conversationId] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not mark it done')),
  });
  return (
    <div className="mb-2 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">WhatsApp could not deliver your last message</p>
        {reason && <p className="text-xs">{reason}</p>}
        <p className="text-xs">
          Reach them another way (a call, an email or an approved template), then mark it done.
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        isLoading={clearM.isPending}
        onClick={() => clearM.mutate()}
      >
        Done
      </Button>
    </div>
  );
}
