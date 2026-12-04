'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import {
  BENEFITS,
  BENEFIT_GROUPS,
  BENEFIT_LIMITS,
  CUSTOM_BENEFIT,
  JOB_EXCLUDED_BENEFITS,
  benefitGroupOf,
  benefitIdentity,
  benefitName,
  benefitText,
  matchBenefitKey,
  type BenefitDef,
  type BenefitItem,
} from '@/lib/benefits-catalog';
import BenefitIcon, { BenefitGroupIcon } from './BenefitIcon';

/**
 * What a company or a job offers, picked from the catalogue (28 Nov 2026;
 * docs/benefits-and-job-fields/PLAN.md sections 3–5): the 15 groups with
 * their icons, each item a tick with its icon, a short note on any ticked
 * item ("₹5 lakh cover"), the employer's own items in any group, and a search
 * over every item and its other spellings.
 *
 * On a job (`forJob`) work from home, hybrid and work from anywhere are left
 * out (the job's Work Mode says those), and the company's own items
 * (`inherited`) show ticked and marked, so the employer adds only what is
 * special to the role; they aren't stored on the job twice.
 */
interface BenefitPickerProps {
  value: BenefitItem[];
  onChange: (items: BenefitItem[]) => void;
  forJob?: boolean;
  /** The company's items a job shows anyway (a job's picker): ticked, marked, not stored */
  inherited?: BenefitItem[];
  /** Their mark ("From your company profile") */
  inheritedLabel?: string;
  disabled?: boolean;
}

const withoutNote = (item: BenefitItem): BenefitItem => {
  const copy = { ...item };
  delete copy.note;
  return copy;
};

const matches = (b: BenefitDef, spelled: string) =>
  !spelled ||
  benefitText(b.label).includes(spelled) ||
  b.aliases.some((alias) => benefitText(alias).includes(spelled));

export default function BenefitPicker({
  value,
  onChange,
  forJob = false,
  inherited = [],
  inheritedLabel = 'From your company profile',
  disabled = false,
}: BenefitPickerProps) {
  const [query, setQuery] = useState('');
  // Groups open at first: the ones with something ticked
  const [open, setOpen] = useState<Set<string>>(() => {
    const groups = new Set<string>();
    for (const item of [...value, ...inherited]) {
      const group = benefitGroupOf(item);
      if (group) groups.add(group);
    }
    return groups;
  });
  const [ownText, setOwnText] = useState<Record<string, string>>({});

  const picked = useMemo(() => new Set(value.map(benefitIdentity)), [value]);
  const inheritedIds = useMemo(() => new Set(inherited.map(benefitIdentity)), [inherited]);
  const full = value.length >= BENEFIT_LIMITS.items;
  const spelled = benefitText(query);

  const byGroup = useMemo(() => {
    const map = new Map<string, BenefitDef[]>();
    for (const b of BENEFITS) {
      if (forJob && JOB_EXCLUDED_BENEFITS.has(b.key)) continue;
      if (!matches(b, spelled)) continue;
      const list = map.get(b.group) ?? [];
      list.push(b);
      map.set(b.group, list);
    }
    return map;
  }, [forJob, spelled]);

  const searching = spelled.length > 0;
  // A company's own item (inherited) a search names counts as found
  const inheritedOwnFound =
    searching &&
    inherited.some(
      (item) => item.key === CUSTOM_BENEFIT && benefitText(item.label ?? '').includes(spelled),
    );
  const nothingFound = searching && byGroup.size === 0 && !inheritedOwnFound;

  const toggleGroup = (group: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  const tooMany = () =>
    showToast.warning(`At most ${BENEFIT_LIMITS.items} benefits. Remove one to add another.`);

  const toggle = (key: string) => {
    if (disabled || inheritedIds.has(key)) return;
    if (picked.has(key)) {
      onChange(value.filter((item) => benefitIdentity(item) !== key));
      return;
    }
    if (full) return tooMany();
    onChange([...value, { key }]);
  };

  const setNote = (id: string, note: string) =>
    onChange(
      value.map((item) =>
        benefitIdentity(item) === id
          ? note
            ? { ...item, note: note.slice(0, BENEFIT_LIMITS.note) }
            : withoutNote(item)
          : item,
      ),
    );

  const remove = (id: string) => onChange(value.filter((item) => benefitIdentity(item) !== id));

  const addOwn = (group: string) => {
    const label = (ownText[group] ?? '').replace(/\s+/g, ' ').trim().slice(0, BENEFIT_LIMITS.label);
    if (!label || disabled) return;
    const matched = matchBenefitKey(label);
    if (matched && forJob && JOB_EXCLUDED_BENEFITS.has(matched)) {
      showToast.info('Work from home, hybrid and remote are set by the job’s Work Mode.');
      return;
    }
    const item: BenefitItem = matched ? { key: matched } : { key: CUSTOM_BENEFIT, label, group };
    const id = benefitIdentity(item);
    if (picked.has(id) || inheritedIds.has(id)) {
      showToast.info(`${benefitName(item)} is already ticked.`);
    } else if (full) {
      return tooMany();
    } else {
      onChange([...value, item]);
      if (matched) showToast.success(`Ticked ${benefitName(item)}, which the list has.`);
    }
    setOwnText((prev) => ({ ...prev, [group]: '' }));
  };

  return (
    <div className="space-y-4">
      {/* Search and count */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1">
          <Input
            placeholder="Search benefits, e.g. PF, cab, health insurance"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            leftIcon={<Search className="h-4 w-4" />}
            rightIcon={
              query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="cursor-pointer text-[var(--text-muted)] hover:text-[var(--text)]"
                  aria-label="Clear the search"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : undefined
            }
            aria-label="Search benefits"
          />
        </div>
        <p className="shrink-0 text-xs text-[var(--text-muted)]">
          {value.length} picked
          {inherited.length > 0 ? ` · ${inherited.length} from the company profile` : ''}
          {' · '}at most {BENEFIT_LIMITS.items}
        </p>
      </div>

      {inherited.length > 0 && (
        <p className="rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
          The company’s own benefits show on this job too, ticked and marked below. Add what is
          special to this role.
        </p>
      )}

      {nothingFound && (
        <p className="rounded-lg border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--text-muted)]">
          No benefit is called “{query.trim()}”. Add it as your own in the group it belongs to.
        </p>
      )}

      <div className="space-y-3">
        {BENEFIT_GROUPS.map((group) => {
          const items = byGroup.get(group.key) ?? [];
          const own = value.filter(
            (item) => item.key === CUSTOM_BENEFIT && item.group === group.key,
          );
          const pickedHere = value.filter((item) => benefitGroupOf(item) === group.key);
          const inheritedHere = inherited.filter((item) => benefitGroupOf(item) === group.key);
          // The company's own (not the catalogue's) here, matching a search if there is one
          const inheritedOwnHere = inheritedHere.filter(
            (item) =>
              item.key === CUSTOM_BENEFIT &&
              (!spelled || benefitText(item.label ?? '').includes(spelled)),
          );
          // Searching shows the groups with a match (or the employer's own there)
          if (searching && items.length === 0 && inheritedOwnHere.length === 0 && !nothingFound) {
            return null;
          }
          // A search with matches opens them; one that found nothing leaves the
          // groups as they were, to add the employer's own in one
          const expanded = searching && !nothingFound ? true : open.has(group.key);
          const count = pickedHere.length + inheritedHere.length;
          return (
            <section
              key={group.key}
              className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]"
            >
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                aria-expanded={expanded}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-secondary)]"
              >
                <span className="bg-primary-light flex h-9 w-9 shrink-0 items-center justify-center rounded-lg">
                  <BenefitGroupIcon group={group.key} className="text-primary h-4.5 w-4.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[var(--text)]">
                    {group.label}
                  </span>
                  {count > 0 && <span className="text-primary block text-xs">{count} ticked</span>}
                </span>
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform',
                    expanded && 'rotate-180',
                  )}
                />
              </button>

              {expanded && (
                <div className="space-y-4 border-t border-[var(--border)] px-4 py-4">
                  {items.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map((b) => {
                        const fromCompany = inheritedIds.has(b.key);
                        const on = fromCompany || picked.has(b.key);
                        const tile = (
                          <button
                            type="button"
                            onClick={() => toggle(b.key)}
                            disabled={disabled || fromCompany}
                            aria-pressed={on}
                            className={cn(
                              'flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors',
                              on
                                ? 'border-primary/40 bg-primary-light text-[var(--text)]'
                                : 'cursor-pointer border-[var(--border)] bg-[var(--bg)] text-[var(--text-secondary)] hover:border-[var(--border-hover)] hover:text-[var(--text)]',
                              fromCompany && 'cursor-default',
                              disabled && !fromCompany && 'cursor-not-allowed opacity-60',
                            )}
                          >
                            <BenefitIcon
                              item={{ key: b.key }}
                              className={cn('h-4 w-4 shrink-0', on ? 'text-primary' : '')}
                            />
                            <span className="min-w-0 flex-1 leading-snug">
                              {b.label}
                              {/* The company's own: marked where a finger can see it too */}
                              {fromCompany && (
                                <span className="text-primary block text-[11px] leading-tight">
                                  {inheritedLabel}
                                </span>
                              )}
                            </span>
                            {fromCompany ? (
                              <Lock className="text-primary h-3.5 w-3.5 shrink-0" />
                            ) : on ? (
                              <Check className="text-primary h-4 w-4 shrink-0" />
                            ) : null}
                          </button>
                        );
                        return <div key={b.key}>{tile}</div>;
                      })}
                    </div>
                  )}

                  {/* The company's own items in this group (not the catalogue's):
                      they show on the job too, so they're listed, marked */}
                  {inheritedOwnHere.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {inheritedOwnHere.map((item) => (
                        <div
                          key={benefitIdentity(item)}
                          className="border-primary/40 bg-primary-light flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm text-[var(--text)]"
                        >
                          <BenefitIcon item={item} className="text-primary h-4 w-4 shrink-0" />
                          <span className="min-w-0 flex-1 leading-snug">
                            {benefitName(item)}
                            <span className="text-primary block text-[11px] leading-tight">
                              {inheritedLabel}
                            </span>
                          </span>
                          <Lock className="text-primary h-3.5 w-3.5 shrink-0" />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* What's ticked here, with a note each, and the employer's own */}
                  {pickedHere.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-[var(--text-secondary)]">
                        Ticked here{own.length > 0 ? ', and your own' : ''}: add a note if it helps
                        (“₹5 lakh cover”, “after 6 months”)
                      </p>
                      <ul className="space-y-2">
                        {pickedHere.map((item) => {
                          const id = benefitIdentity(item);
                          return (
                            <li
                              key={id}
                              className="flex flex-col gap-2 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 sm:flex-row sm:items-center"
                            >
                              <span className="flex min-w-0 items-center gap-2 sm:w-56 sm:shrink-0">
                                <BenefitIcon
                                  item={item}
                                  className="text-primary h-4 w-4 shrink-0"
                                />
                                <span className="min-w-0 text-sm text-[var(--text)]">
                                  {benefitName(item)}
                                </span>
                              </span>
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <div className="min-w-0 flex-1">
                                  <Input
                                    value={item.note ?? ''}
                                    onChange={(e) => setNote(id, e.target.value)}
                                    placeholder="Note (optional)"
                                    maxLength={BENEFIT_LIMITS.note}
                                    disabled={disabled}
                                    aria-label={`A note on ${benefitName(item)}`}
                                  />
                                </div>
                                <Tooltip content={`Remove ${benefitName(item)}`}>
                                  <button
                                    type="button"
                                    onClick={() => remove(id)}
                                    disabled={disabled}
                                    className="hover:text-error cursor-pointer rounded-md p-2 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)]"
                                    aria-label={`Remove ${benefitName(item)}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </Tooltip>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {/* The employer's own item in this group */}
                  <div className="flex gap-2">
                    <div className="min-w-0 flex-1">
                      <Input
                        value={ownText[group.key] ?? ''}
                        onChange={(e) =>
                          setOwnText((prev) => ({ ...prev, [group.key]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addOwn(group.key);
                          }
                        }}
                        placeholder={`Add your own to ${group.label}`}
                        maxLength={BENEFIT_LIMITS.label}
                        disabled={disabled || full}
                        aria-label={`Add your own benefit to ${group.label}`}
                      />
                    </div>
                    <Button
                      variant="outline"
                      className="shrink-0"
                      onClick={() => addOwn(group.key)}
                      disabled={disabled || full || !(ownText[group.key] ?? '').trim()}
                      tooltip="Add it"
                    >
                      <Plus className="h-4 w-4" />
                      <span className="hidden sm:inline">Add</span>
                    </Button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
