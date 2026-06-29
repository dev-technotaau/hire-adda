'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Tag, BellOff, Ban, X } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaContact } from '@/types/whatsapp';
import type { ApiError } from '@/types/api';

interface ContactBulkActionBarProps {
  /** The currently-selected contacts (full objects so we can merge tags). */
  selected: WaContact[];
  /** Clear the page-level selection set. */
  onClear: () => void;
}

/**
 * Floating bulk-action bar for the WhatsApp contacts table. Visible when ≥1
 * contact is selected. Each action fans out one `updateContact` request per
 * selected contact, run sequentially, then clears the selection and
 * invalidates the list.
 */
export default function ContactBulkActionBar({ selected, onClear }: ContactBulkActionBarProps) {
  const qc = useQueryClient();
  const [running, setRunning] = useState(false);
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');

  const count = selected.length;

  /** Run `fn` for every selected contact in sequence, then settle the UI. */
  const runBulk = async (
    fn: (contact: WaContact) => Promise<unknown>,
    successMsg: (ok: number, failed: number) => string,
  ) => {
    setRunning(true);
    let ok = 0;
    let failed = 0;
    for (const contact of selected) {
      try {
        await fn(contact);
        ok += 1;
      } catch {
        failed += 1;
      }
    }
    setRunning(false);
    if (failed > 0) showToast.error(successMsg(ok, failed));
    else showToast.success(successMsg(ok, failed));
    qc.invalidateQueries({ queryKey: ['wa-contacts'] });
    onClear();
  };

  const handleAddTag = async () => {
    const tag = tagInput.trim();
    if (!tag) return;
    setTagModalOpen(false);
    setTagInput('');
    await runBulk(
      (contact) =>
        svc.updateContact(contact.id, {
          // Merge into existing tags, de-duplicated.
          tags: Array.from(new Set([...contact.tags, tag])),
        }),
      (ok, failed) =>
        failed > 0
          ? `Tagged ${ok}, ${failed} failed`
          : `Tagged ${ok} contact${ok === 1 ? '' : 's'} with “${tag}”`,
    );
  };

  const handleOptOut = () =>
    runBulk(
      (contact) => svc.updateContact(contact.id, { optInStatus: 'OPTED_OUT' }),
      (ok, failed) =>
        failed > 0
          ? `Opted out ${ok}, ${failed} failed`
          : `Opted out ${ok} contact${ok === 1 ? '' : 's'}`,
    );

  const handleBlock = () =>
    runBulk(
      (contact) => svc.updateContact(contact.id, { isBlocked: true }),
      (ok, failed) =>
        failed > 0
          ? `Blocked ${ok}, ${failed} failed`
          : `Blocked ${ok} contact${ok === 1 ? '' : 's'}`,
    );

  return (
    <>
      <div
        role="region"
        aria-label="Bulk actions"
        className="sticky bottom-4 z-10 mx-auto flex w-fit max-w-full flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-white px-4 py-2.5 shadow-[var(--shadow-lg)]"
      >
        <span className="text-sm font-medium text-[var(--text)]">{count} selected</span>
        <span className="h-5 w-px bg-[var(--border)]" aria-hidden="true" />
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Tag className="h-4 w-4" />}
          disabled={running}
          onClick={() => setTagModalOpen(true)}
        >
          Add tag
        </Button>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<BellOff className="h-4 w-4" />}
          isLoading={running}
          onClick={() => void handleOptOut()}
        >
          Opt out
        </Button>
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Ban className="h-4 w-4" />}
          isLoading={running}
          onClick={() => void handleBlock()}
        >
          Block
        </Button>
        <button
          type="button"
          onClick={onClear}
          disabled={running}
          aria-label="Clear selection"
          className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <Modal
        isOpen={tagModalOpen}
        onClose={() => setTagModalOpen(false)}
        title={`Add tag to ${count} contact${count === 1 ? '' : 's'}`}
        size="sm"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setTagModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleAddTag()} disabled={!tagInput.trim()}>
              Add tag
            </Button>
          </div>
        }
      >
        <div className="space-y-2">
          <p className="text-xs text-[var(--text-muted)]">
            The tag is merged into each contact’s existing tags.
          </p>
          <Input
            label="Tag"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && tagInput.trim()) {
                e.preventDefault();
                void handleAddTag();
              }
            }}
            placeholder="e.g. mumbai-leads"
            autoFocus
          />
        </div>
      </Modal>
    </>
  );
}
