'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Minus, Plus } from 'lucide-react';
import DatePicker from '@/components/ui/DatePicker';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fieldValueFits } from '@/lib/wa-contact-fields';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaContactField } from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

const inputCls =
  'min-w-0 flex-1 rounded border border-[var(--border)] bg-[var(--bg)] px-2 py-0.5 text-xs text-[var(--text)] outline-none focus:border-[var(--primary)]';

/** The contact fields, for the contact drawer: each with an editor for its type. */
export function ContactFieldsList({
  contactId,
  attributes,
}: {
  contactId: string;
  attributes: Record<string, unknown> | null | undefined;
}) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
  });
  const fields = data?.data ?? [];
  const save = useMutation({
    // Sent as text: the server types it by the field (and refuses what does not fit)
    mutationFn: (patch: Record<string, string | null>) =>
      svc.updateContact(contactId, { attributes: patch }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['wa-contacts'] }),
    onError: (e) => showToast.error(errorMessage(e, 'Could not save that field')),
  });
  if (fields.length === 0) return null;
  const attrs = attributes ?? {};
  return (
    <div className="space-y-1.5">
      {fields.map((f) => (
        <div key={f.id} className="flex items-center gap-2">
          <Tooltip content={f.description ?? f.label} className="w-28 shrink-0">
            <span className="truncate text-xs text-[var(--text-muted)]">{f.label}</span>
          </Tooltip>
          <FieldValueEditor
            field={f}
            value={attrs[f.key]}
            disabled={save.isPending}
            onSave={(v) => save.mutate({ [f.key]: v })}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * One field's value, edited the way its type is: a number box, the date picker,
 * yes/no, a choice. A value an import kept as text that does not fit the type is
 * marked, so it can be corrected.
 */
export function FieldValueEditor({
  field,
  value,
  onSave,
  disabled,
}: {
  field: WaContactField;
  value: unknown;
  /** A value as text (the server types it), or null to clear it */
  onSave: (value: string | null) => void;
  disabled?: boolean;
}) {
  const fits = fieldValueFits(field, value);
  const mark = !fits ? (
    <Tooltip content={`Not a valid ${field.type.toLowerCase()}: kept as it was written`} inline>
      <span>
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
      </span>
    </Tooltip>
  ) : null;

  if (field.type === 'BOOLEAN' || field.type === 'SELECT') {
    const options =
      field.type === 'BOOLEAN'
        ? [
            { value: 'true', label: 'Yes' },
            { value: 'false', label: 'No' },
          ]
        : field.options.map((o) => ({ value: o, label: o }));
    const current = value === null || value === undefined ? '' : String(value);
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <div className="min-w-0 flex-1">
          <Select
            size="sm"
            options={[
              { value: '', label: 'Not set' },
              ...options,
              ...(current && !options.some((o) => o.value === current)
                ? [{ value: current, label: current }]
                : []),
            ]}
            value={current}
            disabled={disabled}
            clearable={false}
            onChange={(v) => onSave(v || null)}
          />
        </div>
        {mark}
      </div>
    );
  }

  if (field.type === 'DATE') {
    const current = typeof value === 'string' ? value : '';
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <DatePicker
          value={fits ? current : ''}
          onChange={(v) => onSave(v || null)}
          inputSize="sm"
          clearable
          disabled={disabled}
          placeholder={fits ? 'Not set' : String(value)}
          ariaLabel={field.label}
          containerClassName="min-w-0 flex-1"
        />
        {mark}
      </div>
    );
  }

  return (
    <TextValueEditor
      key={String(value ?? '')}
      field={field}
      value={value}
      onSave={onSave}
      disabled={disabled}
      mark={mark}
    />
  );
}

function TextValueEditor({
  field,
  value,
  onSave,
  disabled,
  mark,
}: {
  field: WaContactField;
  value: unknown;
  onSave: (value: string | null) => void;
  disabled?: boolean;
  mark: React.ReactNode;
}) {
  const initial = value === null || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(initial);
  const changed = draft !== initial;
  const commit = () => {
    if (!changed) return;
    onSave(draft.trim() ? draft.trim() : null);
  };
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <input
        type={field.type === 'NUMBER' ? 'number' : field.type === 'EMAIL' ? 'email' : 'text'}
        inputMode={field.type === 'NUMBER' ? 'decimal' : field.type === 'PHONE' ? 'tel' : undefined}
        value={draft}
        disabled={disabled}
        maxLength={500}
        placeholder="Not set"
        aria-label={field.label}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(initial);
        }}
        className={inputCls}
      />
      {changed && (
        <button
          type="button"
          onClick={commit}
          disabled={disabled}
          aria-label={`Save ${field.label}`}
          className="shrink-0 rounded p-1 text-emerald-600 hover:bg-[var(--bg-secondary)]"
        >
          <Check className="h-3.5 w-3.5" />
        </button>
      )}
      {mark}
    </div>
  );
}

/** The lead score in the contact drawer: the number, its latest changes, and a hand adjustment. */
export function ContactScorePanel({
  contactId,
  canAdjust,
}: {
  contactId: string;
  canAdjust: boolean;
}) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['wa-contacts', 'score', contactId],
    queryFn: () => svc.getContactScore(contactId),
  });
  const history = data?.data;
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const adjust = useMutation({
    mutationFn: (sign: 1 | -1) =>
      svc.adjustContactScore(contactId, {
        points: sign * Math.abs(parseInt(points, 10)),
        reason: reason.trim() || undefined,
      }),
    onSuccess: () => {
      setPoints('');
      setReason('');
      qc.invalidateQueries({ queryKey: ['wa-contacts'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The score could not be changed')),
  });
  const n = parseInt(points, 10);
  const can = Number.isInteger(n) && n !== 0;
  return (
    <div className="space-y-2">
      <p className="text-2xl font-bold text-[var(--text)] tabular-nums">{history?.score ?? '—'}</p>
      {history && history.events.length > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto">
          {history.events.slice(0, 20).map((e) => (
            <li key={e.id} className="flex items-center gap-2 text-xs">
              <span
                className={cn(
                  'w-10 shrink-0 text-right font-semibold tabular-nums',
                  e.points > 0 ? 'text-emerald-700' : 'text-red-700',
                )}
              >
                {e.points > 0 ? `+${e.points}` : e.points}
              </span>
              <span className="min-w-0 flex-1 truncate text-[var(--text)]">{e.reason}</span>
              <span className="shrink-0 text-[var(--text-muted)]">
                {new Date(e.createdAt).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canAdjust && (
        <div className="flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            placeholder="Points"
            aria-label="Points to add or take"
            className={cn(inputCls, 'w-20 flex-none')}
          />
          <input
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why (optional)"
            aria-label="Why"
            className={inputCls}
          />
          <button
            type="button"
            onClick={() => adjust.mutate(1)}
            disabled={!can || adjust.isPending}
            aria-label="Add points"
            className="shrink-0 rounded p-1 text-emerald-700 hover:bg-[var(--bg-secondary)] disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => adjust.mutate(-1)}
            disabled={!can || adjust.isPending}
            aria-label="Take points"
            className="shrink-0 rounded p-1 text-red-700 hover:bg-[var(--bg-secondary)] disabled:opacity-40"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
