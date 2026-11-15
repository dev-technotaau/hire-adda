'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Loader2, Megaphone, Pencil, Plus, Trash2, X } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaWelcomeSequence } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';

const errText = (e: unknown, fallback: string) => (e as unknown as ApiError)?.message || fallback;

const ICE_BREAKERS_MAX = 4;
const ICE_BREAKER_MAX = 80;

function SequenceModal({
  sequence,
  onClose,
}: {
  sequence: WaWelcomeSequence | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState(sequence?.name ?? '');
  const [text, setText] = useState(sequence?.text ?? '');
  const [autofill, setAutofill] = useState(sequence?.autofillMessage ?? '');
  const [breakers, setBreakers] = useState<string[]>(sequence?.iceBreakers ?? []);

  const mut = useMutation({
    mutationFn: () => {
      const input = {
        name: name.trim(),
        text: text.trim(),
        autofillMessage: autofill.trim() || null,
        iceBreakers: breakers.map((b) => b.trim()).filter(Boolean),
      };
      return sequence
        ? svc.updateWelcomeSequence(sequence.sequenceId, input)
        : svc.createWelcomeSequence(input);
    },
    onSuccess: () => {
      showToast.success(sequence ? 'Sequence updated' : 'Sequence created');
      qc.invalidateQueries({ queryKey: ['wa-welcome-sequences'] });
      onClose();
    },
    onError: (e) => showToast.error(errText(e, 'Meta refused the sequence')),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={sequence ? 'Edit welcome sequence' : 'New welcome sequence'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => mut.mutate()}
            isLoading={mut.isPending}
            disabled={!name.trim() || !text.trim()}
          >
            {sequence ? 'Save' : 'Create'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Name (only you see this)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={256}
        />
        <FormattedTextarea
          label="Welcome message"
          rows={3}
          maxLength={1024}
          value={text}
          onChange={setText}
          helperText="The first message a person sees after tapping the ad."
        />
        <FormattedTextarea
          // The customer sends this text, not the business
          linkPicker={false}
          label="Message typed for them (optional)"
          rows={2}
          value={autofill}
          onChange={setAutofill}
          maxLength={500}
          helperText="Put in their composer, ready to send."
        />
        <div className="space-y-2">
          <p className="text-sm font-medium text-[var(--text)]">Suggested questions (optional)</p>
          {breakers.map((b, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className="flex-1">
                <Input
                  value={b}
                  maxLength={ICE_BREAKER_MAX}
                  onChange={(e) =>
                    setBreakers((list) => list.map((x, j) => (j === i ? e.target.value : x)))
                  }
                  placeholder="What are your prices?"
                />
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label="Remove question"
                onClick={() => setBreakers((list) => list.filter((_, j) => j !== i))}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          {breakers.length < ICE_BREAKERS_MAX && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setBreakers((list) => [...list, ''])}
            >
              Add a question
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/**
 * Welcome message sequences for click-to-WhatsApp ads: what a person sees
 * first after tapping the ad. Pick one in Ads Manager under the ad's message
 * template (Partner app), or by its id through the Marketing API.
 */
export default function WelcomeSequencesSection() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<WaWelcomeSequence | null | undefined>(undefined);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['wa-welcome-sequences'],
    queryFn: () => svc.listWelcomeSequences(),
  });
  const sequences = data?.data ?? [];

  const delMut = useMutation({
    mutationFn: (id: string) => svc.deleteWelcomeSequence(id),
    onSuccess: () => {
      showToast.success('Sequence deleted');
      qc.invalidateQueries({ queryKey: ['wa-welcome-sequences'] });
    },
    onError: (e) => showToast.error(errText(e, 'Could not delete the sequence')),
  });

  const remove = async (s: WaWelcomeSequence) => {
    const ok = await confirmDialog({
      title: `Delete "${s.name}"?`,
      message: 'This cannot be undone.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (ok) delMut.mutate(s.sequenceId);
  };

  const copyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      showToast.success('Sequence id copied');
    } catch {
      showToast.error('Could not copy');
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
          <Megaphone className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Ad welcome messages
        </h2>
        <Button size="sm" onClick={() => setEditing(null)} leftIcon={<Plus className="h-4 w-4" />}>
          New sequence
        </Button>
      </div>
      <p className="text-xs text-[var(--text-muted)]">
        What a person sees first after tapping a click-to-WhatsApp ad: a greeting, a message typed
        for them, and questions to tap. Choose the sequence in Ads Manager (the ad&apos;s message
        template → Partner app). One attached to a running ad cannot be changed until it is
        detached.
      </p>
      <div className="rounded-xl border border-[var(--border)] bg-white p-4">
        {isLoading && (
          <p className="flex items-center justify-center gap-2 text-sm text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {isError && (
          <p className="text-center text-sm text-red-600">Failed to load the sequences.</p>
        )}
        {!isLoading && !isError && sequences.length === 0 && (
          <p className="text-sm text-[var(--text-muted)]">No sequences yet.</p>
        )}
        <ul className="divide-y divide-[var(--border)]">
          {sequences.map((s) => (
            <li key={s.sequenceId} className="space-y-1 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-medium text-[var(--text)]">{s.name}</p>
                {s.isUsedInAd && <Badge variant="info">In a running ad</Badge>}
              </div>
              <p className="text-sm break-words whitespace-pre-wrap text-[var(--text-secondary)]">
                {s.text}
              </p>
              {s.iceBreakers.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {s.iceBreakers.map((b) => (
                    <span
                      key={b}
                      className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800"
                    >
                      {b}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => copyId(s.sequenceId)}
                  leftIcon={<Copy className="h-4 w-4" />}
                >
                  Copy id
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={s.isUsedInAd}
                  onClick={() => setEditing(s)}
                  leftIcon={<Pencil className="h-4 w-4" />}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={s.isUsedInAd}
                  onClick={() => remove(s)}
                  leftIcon={<Trash2 className="h-4 w-4 text-red-600" />}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {editing !== undefined && (
        <SequenceModal
          key={editing?.sequenceId ?? 'new'}
          sequence={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </section>
  );
}
