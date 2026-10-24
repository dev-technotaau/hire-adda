'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { JsonSchema } from '@/types/external-jobs';
import { textareaCls } from './ui';

/**
 * A source's connection settings as JSON, with a field reference built from
 * the connector's schema (endpoint, field map, paging, auth…). Credentials
 * never go here: they are stored encrypted from the Credentials tab.
 */

export function parseConfig(text: string): {
  value: Record<string, unknown> | null;
  error: string | null;
} {
  if (!text.trim()) return { value: {}, error: null };
  try {
    const v = JSON.parse(text) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v))
      return { value: null, error: 'The configuration must be a JSON object' };
    return { value: v as Record<string, unknown>, error: null };
  } catch (e) {
    return { value: null, error: e instanceof Error ? e.message : 'Invalid JSON' };
  }
}

export function ConfigEditor({
  text,
  onChange,
  schema,
  disabled,
  rows = 14,
}: {
  text: string;
  onChange: (text: string) => void;
  schema: JsonSchema | null | undefined;
  disabled?: boolean;
  rows?: number;
}) {
  const { error } = useMemo(() => parseConfig(text), [text]);
  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <textarea
          rows={rows}
          spellCheck={false}
          disabled={disabled}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          className={`${textareaCls} font-mono text-xs leading-relaxed`}
          aria-label="Configuration (JSON)"
        />
        {error ? (
          <p className="mt-1 text-xs text-red-600">{error}</p>
        ) : (
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            JSON. Job-board hosts are refused anywhere in it (rule L2); the server checks the rest
            when you save.
          </p>
        )}
      </div>
      <div className="lg:col-span-2">
        <ConfigReference schema={schema} />
      </div>
    </div>
  );
}

function typeOf(s: JsonSchema): string {
  if (s.enum) return s.enum.map((v) => JSON.stringify(v)).join(' | ');
  if (s.anyOf) return s.anyOf.map(typeOf).join(' | ');
  const t = Array.isArray(s.type) ? s.type.join(' | ') : (s.type ?? 'any');
  if (t === 'array' && s.items) return `${typeOf(s.items)}[]`;
  return s.format ? `${t} (${s.format})` : t;
}

export function ConfigReference({ schema }: { schema: JsonSchema | null | undefined }) {
  const props = Object.entries(schema?.properties ?? {});
  if (!schema || props.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--border)] p-3 text-xs text-[var(--text-muted)]">
        This connector needs no configuration beyond its boards and credentials.
      </div>
    );
  }
  return (
    <div className="max-h-[360px] overflow-auto rounded-lg border border-[var(--border)] p-3">
      <p className="mb-2 text-xs font-semibold text-[var(--text-secondary)] uppercase">Fields</p>
      <ul className="space-y-1.5">
        {props.map(([name, s]) => (
          <SchemaRow
            key={name}
            name={name}
            schema={s}
            required={schema.required?.includes(name)}
            depth={0}
          />
        ))}
      </ul>
    </div>
  );
}

function SchemaRow({
  name,
  schema,
  required,
  depth,
}: {
  name: string;
  schema: JsonSchema;
  required?: boolean;
  depth: number;
}) {
  const children = Object.entries(schema.properties ?? {});
  const [open, setOpen] = useState(false);
  return (
    <li className="text-xs" style={{ marginLeft: depth * 12 }}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        {children.length > 0 ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="inline-flex items-center font-mono font-medium text-[var(--text)]"
          >
            {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            {name}
          </button>
        ) : (
          <span className="font-mono font-medium text-[var(--text)]">{name}</span>
        )}
        <span className="text-[var(--text-muted)]">{typeOf(schema)}</span>
        {required && <span className="text-red-600">required</span>}
        {schema.default !== undefined && (
          <span className="text-[var(--text-muted)]">default {JSON.stringify(schema.default)}</span>
        )}
      </div>
      {schema.description && <p className="text-[var(--text-secondary)]">{schema.description}</p>}
      {open && children.length > 0 && (
        <ul className="mt-1 space-y-1">
          {children.map(([n, s]) => (
            <SchemaRow
              key={n}
              name={n}
              schema={s}
              required={schema.required?.includes(n)}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
