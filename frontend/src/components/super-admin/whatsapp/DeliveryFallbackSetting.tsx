'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailWarning, Save } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';

/**
 * Settings: when WhatsApp cannot deliver a message, the chat is always flagged
 * for follow-up; this adds an email to customers who are Hire Adda users.
 */
export default function DeliveryFallbackSetting() {
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_SETTINGS_EDIT);
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['wa-settings'], queryFn: () => svc.getSettings() });
  const saved = !!data?.data?.fallbackEmailEnabled;
  const [on, setOn] = useState<boolean | null>(null);
  const value = on ?? saved;
  const save = useMutation({
    mutationFn: () => svc.updateSettings({ fallbackEmailEnabled: value }),
    onSuccess: () => {
      showToast.success('Saved');
      setOn(null);
      void qc.invalidateQueries({ queryKey: ['wa-settings'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The setting could not be saved')),
  });
  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
        <MailWarning className="h-4 w-4 text-amber-600" aria-hidden /> When WhatsApp cannot deliver
      </h2>
      <p className="text-xs text-[var(--text-muted)]">
        A message an agent or the bot sent that WhatsApp could not deliver marks its chat “Follow
        up”, with the reason, until the customer writes again or someone marks it done. Campaign
        sends are left to the campaign page.
      </p>
      <fieldset disabled={!canEdit}>
        <Checkbox
          id="wa-fallback-email"
          label="Also email it to customers who are Hire Adda users"
          description="To their verified email, at most once a day per person and 50 a day in all."
          checked={value}
          onChange={(e) => setOn(e.target.checked)}
        />
      </fieldset>
      {canEdit && (
        <div className="flex justify-end">
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            disabled={value === saved}
            isLoading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
