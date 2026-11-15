'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaFlowChoiceList } from '@/types/whatsapp';

/** "id | Title | Description", one choice a line (the id may be left out) */
function parseLines(text: string): WaFlowChoiceList['items'] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length === 1) return { id: '', title: parts[0] };
      const [id, title, description] = parts;
      return { id, title: title ?? '', ...(description ? { description } : {}) };
    });
}

const toLines = (items: WaFlowChoiceList['items']) =>
  items
    .map((i) =>
      [i.id, i.title, i.description].filter((x) => x !== undefined && x !== '').join(' | '),
    )
    .join('\n');

/**
 * Choice lists a form built here can read from our endpoint when the screen
 * opens: change a list, and every form using it shows the new choices at once,
 * with no editing or publishing. (A dropdown, single choice, checkboxes or
 * chips picks "From the list" in the builder.)
 */
export default function FlowChoiceListsManager() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['wa-flow-lists'],
    queryFn: () => svc.listFlowChoiceLists(),
  });
  const lists = data?.data ?? [];
  const [editing, setEditing] = useState<WaFlowChoiceList | 'new' | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => svc.deleteFlowChoiceList(id),
    onSuccess: () => {
      showToast.success('List deleted');
      qc.invalidateQueries({ queryKey: ['wa-flow-lists'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The list could not be deleted')),
  });

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-base font-semibold text-[var(--text)]">
            <ListChecks className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Choice lists
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Choices a form reads when the screen opens (branches, slots, products): change a list
            and forms show it at once, without publishing again.
          </p>
        </div>
        <Button size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
          New list
        </Button>
      </div>
      {isLoading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading…</p>
      ) : lists.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">No lists yet.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {lists.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--text)]">{l.name}</p>
                <p className="truncate text-xs text-[var(--text-muted)]">
                  <code>{l.key}</code> · {l.items.length} choice{l.items.length === 1 ? '' : 's'}:{' '}
                  {l.items
                    .slice(0, 4)
                    .map((i) => i.title)
                    .join(', ')}
                  {l.items.length > 4 ? '…' : ''}
                </p>
              </div>
              <Button variant="ghost" size="icon" tooltip="Edit" onClick={() => setEditing(l)}>
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                tooltip="Delete"
                isLoading={remove.isPending && remove.variables === l.id}
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Delete "${l.name}"?`,
                    message:
                      'A form that reads it would show "Nothing to choose yet" until it is made again with the same key.',
                    confirmLabel: 'Delete',
                    variant: 'danger',
                  });
                  if (ok) remove.mutate(l.id);
                }}
              >
                <Trash2 className="h-4 w-4 text-red-600" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <ListModal
          list={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            qc.invalidateQueries({ queryKey: ['wa-flow-lists'] });
          }}
        />
      )}
    </Card>
  );
}

function ListModal({
  list,
  onClose,
  onSaved,
}: {
  list: WaFlowChoiceList | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(list?.name ?? '');
  const [key, setKey] = useState(list?.key ?? '');
  const [lines, setLines] = useState(list ? toLines(list.items) : '');
  const save = useMutation({
    mutationFn: () => {
      const items = parseLines(lines);
      return list
        ? svc.updateFlowChoiceList(list.id, { name: name.trim(), items })
        : svc.createFlowChoiceList({ key: key.trim(), name: name.trim(), items });
    },
    onSuccess: () => {
      showToast.success(list ? 'List saved: forms show it now' : 'List made');
      onSaved();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The list could not be saved')),
  });
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={list ? `Edit "${list.name}"` : 'New choice list'}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={save.isPending}
            disabled={!name.trim() || (!list && !key.trim()) || !lines.trim()}
            onClick={() => save.mutate()}
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Name"
          value={name}
          maxLength={80}
          onChange={(e) => {
            setName(e.target.value);
            if (!list) {
              setKey(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z]+/g, '_')
                  .replace(/^_+|_+$/g, '')
                  .slice(0, 40),
              );
            }
          }}
          placeholder="Branches"
        />
        <Input
          label="Key"
          value={key}
          disabled={!!list}
          maxLength={40}
          onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z_]/g, ''))}
          helperText="Lower-case letters and _. It never changes: forms name it."
        />
        <Textarea
          label="Choices, one a line"
          rows={8}
          value={lines}
          onChange={(e) => setLines(e.target.value)}
          placeholder={'Andheri West\nbandra | Bandra | Opposite the station'}
          helperText="A title alone, or id | title | line under it. Titles show 30 characters."
        />
      </div>
    </Modal>
  );
}
