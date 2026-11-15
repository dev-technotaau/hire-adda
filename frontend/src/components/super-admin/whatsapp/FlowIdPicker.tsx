'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';

/**
 * A template FLOW button's flow: picked from the flows synced to the Flows
 * page, or typed as Meta's id (a flow made elsewhere, not synced yet, or for
 * someone who may not open the Flows page: then the list can't load).
 * Deprecated flows can't be sent, so they aren't offered.
 */
export default function FlowIdPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  /** Meta's flow id */
  value: string;
  onChange: (metaId: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const { data, isError } = useQuery({
    queryKey: ['wa-flows'],
    queryFn: () => svc.listFlows(),
    retry: false,
    staleTime: 60_000,
  });
  const flows = isError ? [] : (data?.data ?? []);
  const current = flows.find((f) => f.metaId === value);
  const offered = flows.filter((f) => f.status !== 'DEPRECATED' || f.metaId === value);
  const manual = typing || offered.length === 0 || (value.trim() !== '' && !current);

  if (manual) {
    return (
      <div>
        <Input
          id={id}
          label="Flow id"
          inputSize="sm"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="1234567890"
        />
        {offered.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setTyping(false);
              if (!current) onChange('');
            }}
            className="text-primary mt-1 text-[11px] font-medium hover:underline"
          >
            Pick one of your flows instead
          </button>
        )}
      </div>
    );
  }
  return (
    <div>
      <Select
        id={id}
        label="Flow"
        size="sm"
        clearable={false}
        searchable={offered.length > 8}
        placeholder="Choose a flow"
        value={value}
        onChange={onChange}
        options={offered.map((f) => ({
          value: f.metaId,
          label: `${f.name} · ${f.status.toLowerCase()}`,
        }))}
      />
      <p className="mt-1 text-[11px] text-[var(--text-muted)]">
        {current ? `Meta's id ${current.metaId}. ` : ''}
        {current && current.status !== 'PUBLISHED'
          ? 'Customers can open it once it is published. '
          : ''}
        <button
          type="button"
          onClick={() => setTyping(true)}
          className="text-primary font-medium hover:underline"
        >
          Type an id instead
        </button>
      </p>
    </div>
  );
}
