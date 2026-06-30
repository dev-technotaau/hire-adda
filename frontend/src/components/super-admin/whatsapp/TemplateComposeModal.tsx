'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaTemplate } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';

/** Highest {{n}} placeholder index in a template's BODY component (0 = none). */
function bodyVarCount(t: WaTemplate): number {
  const comps = Array.isArray(t.components)
    ? (t.components as Array<{ type?: string; text?: string }>)
    : [];
  const body = comps.find((c) => (c.type ?? '').toUpperCase() === 'BODY');
  if (!body?.text) return 0;
  const nums = [...body.text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

/**
 * Compose + send an approved template — either to start a NEW conversation
 * (with a phone field) or to re-engage an existing one outside the 24h window.
 */
export default function TemplateComposeModal({
  mode,
  conversationId,
  initialPhone,
  onClose,
  onSent,
}: {
  mode: 'new' | 'reply';
  conversationId?: string;
  /** Pre-fill the phone field (e.g. when messaging a platform user). */
  initialPhone?: string;
  onClose: () => void;
  onSent: (conversationId?: string) => void;
}) {
  const qc = useQueryClient();
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [templateId, setTemplateId] = useState('');
  const [params, setParams] = useState<string[]>([]);

  const { data } = useQuery({
    queryKey: ['wa-templates', 'approved'],
    queryFn: () => svc.listTemplates({ status: 'APPROVED', limit: 100 }),
  });
  const templates = data?.data?.items ?? [];
  const selected = templates.find((t) => t.id === templateId) ?? null;
  const varCount = selected ? bodyVarCount(selected) : 0;
  const options = templates.map((t) => ({ value: t.id, label: `${t.name} (${t.language})` }));

  const mutation = useMutation({
    mutationFn: async (): Promise<{ conversationId?: string }> => {
      const bodyParams = Array.from({ length: varCount }, (_, i) => params[i]?.trim() || '');
      if (mode === 'new') {
        const res = await svc.startConversation({ phone, templateId, bodyParams });
        return { conversationId: res.data?.conversationId };
      }
      await svc.sendTemplate(conversationId as string, { templateId, bodyParams });
      return { conversationId };
    },
    onSuccess: (result) => {
      showToast.success('Template sent');
      qc.invalidateQueries({ queryKey: ['wa-conversations'] });
      const convId = result.conversationId;
      if (convId) qc.invalidateQueries({ queryKey: ['wa-messages', convId] });
      onSent(convId);
      onClose();
    },
    onError: (e) =>
      showToast.error((e as unknown as ApiError).message || 'Failed to send template'),
  });

  const submit = () => {
    if (mode === 'new' && phone.replace(/\D/g, '').length < 8) {
      return showToast.error('Enter a valid phone number with country code');
    }
    if (!templateId) return showToast.error('Pick an approved template');
    mutation.mutate();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--text)]">
            {mode === 'new' ? 'New WhatsApp conversation' : 'Send a template'}
          </h2>
          <button onClick={onClose} className="rounded p-1 hover:bg-[var(--bg-secondary)]">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          {mode === 'new' && (
            <PhoneInput
              label="Phone number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          )}
          <Select
            label="Template"
            options={options}
            value={templateId}
            onChange={(v) => {
              setTemplateId(v);
              setParams([]);
            }}
            placeholder={
              templates.length
                ? 'Select an approved template'
                : 'No approved templates — sync first'
            }
          />
          {varCount > 0 && (
            <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
              <p className="text-xs font-semibold text-[var(--text-muted)]">
                Fill template variables
              </p>
              {Array.from({ length: varCount }, (_, i) => (
                <Input
                  key={i}
                  label={`{{${i + 1}}}`}
                  value={params[i] ?? ''}
                  onChange={(e) =>
                    setParams((p) => {
                      const next = [...p];
                      next[i] = e.target.value;
                      return next;
                    })
                  }
                />
              ))}
            </div>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} isLoading={mutation.isPending}>
            Send template
          </Button>
        </div>
      </div>
    </div>
  );
}
