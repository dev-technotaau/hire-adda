'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaSettings } from '@/types/whatsapp';

/** Settings: how big a broadcast may be before someone else has to approve it */
export default function CampaignApprovalSetting() {
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_SETTINGS_EDIT);
  const { data } = useQuery({ queryKey: ['wa-settings'], queryFn: () => svc.getSettings() });
  const settings = data?.data;
  if (!settings) {
    return <div className="h-32 animate-pulse rounded-xl border border-[var(--border)] bg-white" />;
  }
  return (
    <ApprovalForm
      key={String(settings.campaignApprovalAbove ?? '')}
      settings={settings}
      canEdit={canEdit}
    />
  );
}

function ApprovalForm({ settings, canEdit }: { settings: WaSettings; canEdit: boolean }) {
  const qc = useQueryClient();
  const [above, setAbove] = useState(
    settings.campaignApprovalAbove ? String(settings.campaignApprovalAbove) : '',
  );
  const save = useMutation({
    mutationFn: () =>
      svc.updateSettings({
        campaignApprovalAbove: above.trim() ? Math.max(1, Number(above) || 1) : null,
      }),
    onSuccess: () => {
      showToast.success('Approval setting saved');
      void qc.invalidateQueries({ queryKey: ['wa-settings'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The setting could not be saved')),
  });
  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
        <ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden /> Approval for large
        broadcasts
      </h2>
      <fieldset disabled={!canEdit} className="max-w-xs">
        <Input
          label="Campaigns reaching more than this many people need approval"
          type="number"
          min={1}
          value={above}
          onChange={(e) => setAbove(e.target.value)}
          placeholder="Off"
        />
      </fieldset>
      <p className="text-xs text-[var(--text-muted)]">
        Leave it empty for no approval. A campaign above it can be launched only after someone other
        than the person who asks approves it on the campaign page; a scheduled one waits at its time
        until then. Changing a campaign&apos;s message or audience takes its approval back.
      </p>
      {canEdit && (
        <div className="flex justify-end">
          <Button
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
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
