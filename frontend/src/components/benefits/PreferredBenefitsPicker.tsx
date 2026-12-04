'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import {
  BENEFITS,
  BENEFIT_GROUPS,
  BENEFIT_LIMITS,
  JOB_EXCLUDED_BENEFITS,
  benefitName,
  benefitText,
  type BenefitDef,
} from '@/lib/benefits-catalog';
import BenefitIcon, { BenefitGroupIcon } from './BenefitIcon';

/**
 * The benefits that matter to a candidate (28 Nov 2026, D12;
 * docs/benefits-and-job-fields/PLAN.md section 13): at most 10, from the
 * catalogue's job items (work from home and the like are their preferred work
 * mode already). Jobs offering them say "3 of your benefits"; Candidate
 * Premium's smart ranking puts them higher.
 */
export default function PreferredBenefitsPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: string[];
  onChange: (keys: string[]) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const chosen = useMemo(() => new Set(value), [value]);
  const full = value.length >= BENEFIT_LIMITS.preferred;
  const spelled = benefitText(query);

  const byGroup = useMemo(() => {
    const map = new Map<string, BenefitDef[]>();
    for (const b of BENEFITS) {
      if (JOB_EXCLUDED_BENEFITS.has(b.key)) continue;
      if (
        spelled &&
        !benefitText(b.label).includes(spelled) &&
        !b.aliases.some((a) => benefitText(a).includes(spelled))
      ) {
        continue;
      }
      const list = map.get(b.group) ?? [];
      list.push(b);
      map.set(b.group, list);
    }
    return map;
  }, [spelled]);

  const toggle = (key: string) => {
    if (disabled) return;
    if (chosen.has(key)) {
      onChange(value.filter((k) => k !== key));
      return;
    }
    if (full) {
      showToast.warning(`Pick at most ${BENEFIT_LIMITS.preferred}. Remove one to add another.`);
      return;
    }
    onChange([...value, key]);
  };

  const toggleGroup = (group: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  return (
    <div className="space-y-4">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((key) => (
            <span
              key={key}
              className="bg-primary-light text-primary inline-flex items-center gap-1.5 rounded-full py-1 pr-1.5 pl-2.5 text-xs font-medium"
            >
              <BenefitIcon item={{ key }} className="h-3.5 w-3.5" />
              {benefitName({ key })}
              <button
                type="button"
                onClick={() => toggle(key)}
                disabled={disabled}
                className="tap-area hover:bg-primary/10 cursor-pointer rounded-full p-0.5"
                aria-label={`Remove ${benefitName({ key })}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="flex-1">
          <Input
            placeholder="Search, e.g. PF, cab, health insurance"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
            aria-label="Search benefits"
          />
        </div>
        <p className="shrink-0 text-xs text-[var(--text-muted)]">
          {value.length} of {BENEFIT_LIMITS.preferred}
        </p>
      </div>
      <div className="space-y-2">
        {BENEFIT_GROUPS.map((group) => {
          const items = byGroup.get(group.key) ?? [];
          if (items.length === 0) return null;
          const expanded = spelled ? true : open.has(group.key);
          const here = items.filter((b) => chosen.has(b.key)).length;
          return (
            <section
              key={group.key}
              className="overflow-hidden rounded-xl border border-[var(--border)]"
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                aria-expanded={expanded}
                className="flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left hover:bg-[var(--bg-secondary)]"
              >
                <BenefitGroupIcon group={group.key} className="text-primary h-4 w-4 shrink-0" />
                <span className="flex-1 text-sm font-medium text-[var(--text)]">{group.label}</span>
                {here > 0 && <span className="text-primary text-xs">{here} picked</span>}
                <ChevronDown
                  className={cn(
                    'h-4 w-4 text-[var(--text-muted)] transition-transform',
                    expanded && 'rotate-180',
                  )}
                />
              </button>
              {expanded && (
                <div className="grid grid-cols-1 gap-2 border-t border-[var(--border)] p-3 sm:grid-cols-2">
                  {items.map((b) => {
                    const on = chosen.has(b.key);
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => toggle(b.key)}
                        disabled={disabled}
                        aria-pressed={on}
                        className={cn(
                          'flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                          on
                            ? 'border-primary/40 bg-primary-light text-[var(--text)]'
                            : 'cursor-pointer border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text)]',
                        )}
                      >
                        <BenefitIcon
                          item={{ key: b.key }}
                          className={cn('h-4 w-4 shrink-0', on && 'text-primary')}
                        />
                        <span className="flex-1">{b.label}</span>
                        {on && <Check className="text-primary h-4 w-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
