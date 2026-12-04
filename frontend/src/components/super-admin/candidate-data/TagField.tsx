'use client';

import { useState, type KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { useSuggest } from '@/hooks/use-suggestions';

interface Props {
  label: string;
  /** The suggestion list to offer (`skill`, `location`) */
  category: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  /** At most this many */
  max?: number;
}

/**
 * A list of words (skills, places): type and press Enter or a comma, or pick
 * a suggestion. Each word is a chip with its own remove button.
 */
export default function TagField({
  label,
  category,
  value,
  onChange,
  placeholder,
  max = 20,
}: Props) {
  const [draft, setDraft] = useState('');
  const { suggestions } = useSuggest({
    category,
    query: draft,
    limit: 6,
    minChars: 1,
    enabled: draft.trim().length > 0,
  });
  const taken = new Set(value.map((v) => v.toLowerCase()));
  const offered = draft.trim()
    ? suggestions.filter((s) => !taken.has(s.toLowerCase())).slice(0, 6)
    : [];
  const full = value.length >= max;

  const add = (word: string) => {
    const w = word.trim().replace(/,+$/, '').trim();
    if (!w || taken.has(w.toLowerCase()) || full) {
      setDraft('');
      return;
    }
    onChange([...value, w.slice(0, 60)]);
    setDraft('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(draft);
    } else if (e.key === 'Backspace' && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div>
      <label className="text-xs font-medium text-[var(--text-secondary)]">{label}</label>
      <div className="mt-1 flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 focus-within:border-[var(--primary)]">
        {value.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-secondary)] px-2 py-0.5 text-xs text-[var(--text)]"
          >
            {v}
            <button
              type="button"
              onClick={() => onChange(value.filter((x) => x !== v))}
              className="tap-area rounded text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label={`Remove ${v}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => {
            const next = e.target.value;
            // A pasted list: every word but the one still being typed
            if (next.includes(',')) {
              const words = next.split(',');
              const last = words.pop() ?? '';
              const fresh = words.map((w) => w.trim()).filter(Boolean);
              const seen = new Set(taken);
              const kept = fresh.filter((w) => {
                const k = w.toLowerCase();
                if (seen.has(k)) return false;
                seen.add(k);
                return true;
              });
              onChange([...value, ...kept].slice(0, max));
              setDraft(last.trimStart());
              return;
            }
            setDraft(next);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => draft.trim() && add(draft)}
          disabled={full}
          placeholder={full ? `Up to ${max}` : value.length ? '' : placeholder}
          className="min-w-[8rem] flex-1 border-0 bg-transparent p-0.5 text-sm outline-none placeholder:text-[var(--text-muted)]"
          aria-label={label}
        />
      </div>
      {offered.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {offered.map((s) => (
            <button
              key={s}
              type="button"
              // Before the input's blur adds the half-typed word
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(s)}
              className="inline-flex items-center gap-0.5 rounded-md border border-dashed border-[var(--border)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)] hover:border-[var(--primary)] hover:text-[var(--text)]"
            >
              <Plus className="h-3 w-3" /> {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
