'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import { WA_FLOW_CATEGORIES, type WaFlow } from '@/types/whatsapp';

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * A flow's name, categories and data endpoint, changed on Meta. Its design is
 * the editor's; a ready-made form keeps Hire Adda's endpoint, which answers it.
 */
export default function FlowSettingsDialog({
  flow,
  onClose,
}: {
  flow: WaFlow;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(flow.name);
  const [categories, setCategories] = useState<string[]>(
    flow.categories.length > 0 ? flow.categories : ['OTHER'],
  );
  const [endpointUri, setEndpointUri] = useState(flow.endpointUri ?? '');

  const trimmedEndpoint = endpointUri.trim();
  const endpointError =
    trimmedEndpoint === ''
      ? flow.endpointUri
        ? 'An endpoint can be changed here, not removed: put the old one back'
        : undefined
      : !/^https:\/\/\S+$/i.test(trimmedEndpoint)
        ? 'Meta calls only an https:// address'
        : undefined;

  const patch: { name?: string; categories?: string[]; endpointUri?: string } = {};
  if (name.trim() && name.trim() !== flow.name) patch.name = name.trim();
  if (categories.length > 0 && !sameSet(categories, flow.categories)) patch.categories = categories;
  if (!flow.dataSource && trimmedEndpoint && trimmedEndpoint !== (flow.endpointUri ?? '')) {
    patch.endpointUri = trimmedEndpoint;
  }
  const changed = Object.keys(patch).length > 0;

  const save = useMutation({
    mutationFn: () => svc.updateFlow(flow.id, patch),
    onSuccess: () => {
      showToast.success('Saved on Meta');
      void qc.invalidateQueries({ queryKey: ['wa-flows'] });
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Meta did not take the change')),
  });

  const toggle = (c: string) =>
    setCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Settings: ${flow.name}`}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={save.isPending}
            disabled={
              !changed ||
              save.isPending ||
              !name.trim() ||
              categories.length === 0 ||
              (!flow.dataSource && !!endpointError)
            }
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Input
          id={`flow-settings-name-${flow.id}`}
          label="Name"
          value={name}
          maxLength={200}
          error={name.trim() ? undefined : 'A flow needs a name'}
          helperText="Yours alone: customers see the button text it is sent with."
          onChange={(e) => setName(e.target.value)}
        />
        <fieldset>
          <legend className="text-sm font-medium text-[var(--text)]">Categories</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {WA_FLOW_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => toggle(c)}
                aria-pressed={categories.includes(c)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  categories.includes(c)
                    ? 'bg-emerald-700 text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
                )}
              >
                {c.replace(/_/g, ' ').toLowerCase()}
              </button>
            ))}
          </div>
          {categories.length === 0 && <p className="text-error mt-1 text-sm">Pick at least one</p>}
        </fieldset>
        {flow.dataSource ? (
          <p className="rounded-lg bg-[var(--bg-secondary)] p-2.5 text-xs text-[var(--text-secondary)]">
            A ready-made form is answered by Hire Adda&apos;s own endpoint
            {flow.endpointUri ? ` (${flow.endpointUri})` : ''}, so it stays as it is.
          </p>
        ) : (
          <Input
            id={`flow-settings-endpoint-${flow.id}`}
            label="Data endpoint (optional)"
            placeholder="https://example.com/flows-data"
            value={endpointUri}
            error={endpointError}
            helperText="Only for flows whose screens ask your server between them."
            onChange={(e) => setEndpointUri(e.target.value)}
          />
        )}
        <p className="text-xs text-[var(--text-muted)]">
          Meta decides what may change: some settings are fixed once a flow is published, and its
          answer comes back here as it is.
        </p>
      </div>
    </Modal>
  );
}
