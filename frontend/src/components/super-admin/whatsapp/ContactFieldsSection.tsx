'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListPlus, Pencil, Plus, Trash2 } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { FIELD_TYPE_OPTIONS, fieldTypeLabel, keyFromLabel } from '@/lib/wa-contact-fields';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaContactField, WaFieldType } from '@/types/whatsapp';

/**
 * Contact fields: named, typed slots for what you know about a contact (a
 * city, a renewal date, a plan). The values live in the contact's attributes,
 * so `{{attr.key}}` in a template, a segment rule and an imported column all
 * reach them; the type makes a number compare as a number and a date as a date.
 */
export default function ContactFieldsSection() {
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_SETTINGS_EDIT);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['wa-contact-fields', 'usage'],
    queryFn: () => svc.listContactFields({ usage: true }),
  });
  const fields = data?.data ?? [];
  const [editing, setEditing] = useState<WaContactField | 'new' | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['wa-contact-fields'] });

  const remove = useMutation({
    mutationFn: (id: string) => svc.deleteContactField(id),
    onSuccess: () => {
      showToast.success('Field removed; its values stay on the contacts');
      refresh();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The field could not be removed')),
  });

  return (
    <div className="rounded-xl border border-[var(--border)] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
            <ListPlus className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Contact fields
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            What you keep about each contact, typed: numbers compare as numbers and dates as dates
            in segments, and a template reads a field as <code>{'{{attr.key}}'}</code>.
          </p>
        </div>
        {canEdit && (
          <Button
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setEditing('new')}
          >
            New field
          </Button>
        )}
      </div>
      {isLoading ? (
        <p className="p-4 text-sm text-[var(--text-muted)]">Loading fields…</p>
      ) : fields.length === 0 ? (
        <p className="p-4 text-sm text-[var(--text-muted)]">
          No fields yet. Imported columns and what bots save still go into the contact&apos;s
          attributes; a field gives one of them a name and a type.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {fields.map((f) => (
            <li key={f.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                  {f.label}
                  <Badge variant="neutral" size="sm">
                    {fieldTypeLabel(f.type)}
                  </Badge>
                  <code className="text-[11px] text-[var(--text-muted)]">{`{{attr.${f.key}}}`}</code>
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {[
                    f.type === 'SELECT' && f.options.length ? f.options.join(' · ') : null,
                    typeof f.usage === 'number'
                      ? `${f.usage.toLocaleString('en-IN')} contact${f.usage === 1 ? '' : 's'} with a value`
                      : null,
                    f.description,
                  ]
                    .filter(Boolean)
                    .join(' — ')}
                </p>
              </div>
              {canEdit && (
                <div className="flex shrink-0 gap-0.5">
                  <Button variant="ghost" size="icon" tooltip="Edit" onClick={() => setEditing(f)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    tooltip="Remove"
                    isLoading={remove.isPending && remove.variables === f.id}
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: `Remove "${f.label}"?`,
                        message:
                          'The values stay on the contacts as plain attributes, and templates and segments that use them keep working.',
                        confirmLabel: 'Remove',
                        variant: 'danger',
                      });
                      if (ok) remove.mutate(f.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <FieldModal
          field={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function FieldModal({
  field,
  onClose,
  onSaved,
}: {
  field: WaContactField | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [label, setLabel] = useState(field?.label ?? '');
  const [key, setKey] = useState(field?.key ?? '');
  const [keyTouched, setKeyTouched] = useState(false);
  const [type, setType] = useState<WaFieldType>(field?.type ?? 'TEXT');
  const [options, setOptions] = useState((field?.options ?? []).join('\n'));
  const [description, setDescription] = useState(field?.description ?? '');
  const shownKey = field ? field.key : keyTouched ? key : keyFromLabel(label);
  const optionList = options
    .split(/[\n,]/)
    .map((o) => o.trim())
    .filter(Boolean);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        label: label.trim(),
        type,
        options: type === 'SELECT' ? optionList : [],
        description: description.trim() || null,
      };
      return field
        ? svc.updateContactField(field.id, body)
        : svc.createContactField({ ...body, key: shownKey });
    },
    onSuccess: () => {
      showToast.success(field ? 'Field saved' : 'Field made');
      onSaved();
    },
    onError: (e) => showToast.error(errorMessage(e, 'The field could not be saved')),
  });

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={field ? `Edit "${field.label}"` : 'New contact field'}
      size="md"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={save.isPending}
            disabled={!label.trim() || (type === 'SELECT' && optionList.length === 0)}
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
          value={label}
          maxLength={80}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Renewal date"
        />
        <Input
          label="Key"
          value={shownKey}
          disabled={!!field}
          maxLength={40}
          onChange={(e) => {
            setKeyTouched(true);
            setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'));
          }}
          helperText={
            field
              ? 'A key never changes: templates and segments name it.'
              : `Templates read it as {{attr.${shownKey}}}. Lower-case letters, digits and _.`
          }
        />
        <Select
          label="Type"
          options={[...FIELD_TYPE_OPTIONS]}
          value={type}
          onChange={(v) => setType(v as WaFieldType)}
          clearable={false}
        />
        {field && type !== field.type && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Values already stored are converted where they fit the new type; the rest are kept as
            they are.
          </p>
        )}
        {type === 'SELECT' && (
          <Textarea
            label="Choices (one per line)"
            value={options}
            rows={4}
            onChange={(e) => setOptions(e.target.value)}
            placeholder={'Gold\nSilver\nBronze'}
          />
        )}
        <Input
          label="Description (optional)"
          value={description}
          maxLength={300}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </Modal>
  );
}
