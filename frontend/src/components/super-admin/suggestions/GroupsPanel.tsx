'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Loader2, RotateCcw, Search, X } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { cn } from '@/lib/utils';
import { suggestionsAdminService as svc } from '@/services/suggestions-admin.service';
import type { SuggestionGroupFamily, SuggestionStatus } from '@/types/suggestions-admin';
import EntryPicker from './EntryPicker';
import { STATUS_BADGE, STATUS_LABEL, errorOf, fmtNum } from './labels';
import SearchField from '@/components/ui/SearchField';
import Tooltip from '@/components/ui/Tooltip';

/** One item of a list being edited: an entry, or a text to add on saving. */
interface DraftItem {
  key: string;
  entryId?: string;
  text: string;
  status?: SuggestionStatus;
  live?: boolean;
}

/**
 * The contextual lists the forms show first: the degrees an education
 * level offers, the branches a degree offers, a certification's issuers, an
 * industry's usual tech stack… Which list a form shows is decided in code;
 * what each holds, and in what order, is edited here.
 */
export default function GroupsPanel({ onChanged }: { onChanged: () => void }) {
  const [selected, setSelected] = useUrlParam('group', '');
  const [filter, setFilter] = useState('');
  const {
    data: families,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['suggestions-admin', 'groups'],
    queryFn: () => svc.groups(),
    staleTime: 30_000,
  });

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!families) return [];
    if (!f) return families;
    return families
      .map((fam) => ({
        ...fam,
        groups: fam.groups.filter(
          (g) => g.label.toLowerCase().includes(f) || fam.label.toLowerCase().includes(f),
        ),
      }))
      .filter((fam) => fam.groups.length > 0);
  }, [families, filter]);

  // The first list when none is chosen
  useEffect(() => {
    if (!selected && families?.[0]?.groups[0]) setSelected(families[0].groups[0].key);
  }, [selected, families, setSelected]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Loading the contextual lists…
      </div>
    );
  }
  if (isError || !families) {
    return (
      <p className="py-10 text-center text-sm text-[var(--error)]">
        The contextual lists couldn’t be loaded. Refresh the page to try again.
      </p>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
      <Card padding="sm" className="lg:max-h-[75dvh] lg:overflow-y-auto">
        <div className="relative mb-3">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden
          />
          <SearchField
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a contextual list"
            aria-label="Find a contextual list"
            className="focus:border-primary h-9 w-full rounded-lg border border-[var(--border)] bg-white pr-3 pl-9 text-sm focus:outline-none"
          />
        </div>
        <FamilyList families={shown} selected={selected} onSelect={setSelected} />
      </Card>
      <div className="min-w-0">
        {selected ? (
          <GroupEditor key={selected} groupKey={selected} onChanged={onChanged} />
        ) : (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">Choose a list.</p>
        )}
      </div>
    </div>
  );
}

function FamilyList({
  families,
  selected,
  onSelect,
}: {
  families: SuggestionGroupFamily[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="space-y-4">
      {families.map((fam) => (
        <div key={fam.family}>
          <p className="text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
            {fam.label}
          </p>
          <ul className="mt-1 space-y-0.5">
            {fam.groups.map((g) => (
              <li key={g.key}>
                <button
                  type="button"
                  onClick={() => onSelect(g.key)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm',
                    g.key === selected
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'text-[var(--text)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <span className="min-w-0 truncate">{g.label}</span>
                  <Tooltip content={`${g.shown} of ${g.total} shown`} inline className="shrink-0">
                    <span
                      className={cn(
                        'text-xs tabular-nums',
                        g.shown < g.total ? 'text-amber-700' : 'text-[var(--text-muted)]',
                      )}
                    >
                      {g.shown < g.total ? `${g.shown}/${g.total}` : g.total}
                    </span>
                  </Tooltip>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {families.length === 0 && (
        <p className="text-sm text-[var(--text-muted)]">No contextual list matches.</p>
      )}
    </div>
  );
}

function GroupEditor({ groupKey, onChanged }: { groupKey: string; onChanged: () => void }) {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.SUGGESTIONS_EDIT);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['suggestions-admin', 'group', groupKey],
    queryFn: () => svc.group(groupKey),
  });
  const [draft, setDraft] = useState<DraftItem[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const saved: DraftItem[] = useMemo(
    () =>
      (data?.items ?? []).map((i) => ({
        key: i.entryId,
        entryId: i.entryId,
        text: i.mergedInto ? i.mergedInto.text : i.text,
        status: i.status,
        live: i.live,
      })),
    [data],
  );
  const items = draft ?? saved;
  const dirty = draft !== null;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--text-muted)]">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Loading…
      </div>
    );
  }
  if (isError || !data) {
    return (
      <p className="py-10 text-center text-sm text-[var(--error)]">This list couldn’t be loaded.</p>
    );
  }
  const g = data.group;

  const edit = (next: DraftItem[]) => setDraft(next);
  const move = (i: number, by: -1 | 1) => {
    const next = [...items];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    edit(next);
  };
  const has = (text: string, entryId?: string) =>
    items.some(
      (i) => (entryId && i.entryId === entryId) || i.text.toLowerCase() === text.toLowerCase(),
    );

  async function save() {
    setSaving(true);
    try {
      await svc.setGroup(
        groupKey,
        items.map((i) => (i.entryId ? { entryId: i.entryId } : { text: i.text })),
      );
      showToast.success('Saved: the forms show the list this way from now on');
      setDraft(null);
      qc.invalidateQueries({ queryKey: ['suggestions-admin'] });
      onChanged();
    } catch (err) {
      showToast.error(errorOf(err).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card padding="md">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[var(--text-muted)]">{g.familyLabel}</p>
          <h2 className="text-lg font-semibold break-words text-[var(--text)]">{g.label}</h2>
          {g.shownWhere && (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">Shown in: {g.shownWhere}</p>
          )}
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Entries of the {g.listLabel} list · {fmtNum(items.length)} in this list
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => setConfirmReset(true)}
            >
              As first shipped
            </Button>
            {dirty && (
              <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
                Discard changes
              </Button>
            )}
            <Button size="sm" onClick={save} isLoading={saving} disabled={!dirty}>
              Save
            </Button>
          </div>
        )}
      </div>

      <ol className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
        {items.map((item, i) => (
          <li key={item.key} className="flex items-center gap-2 px-3 py-2">
            <span className="w-6 shrink-0 text-right text-xs text-[var(--text-muted)] tabular-nums">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              {item.entryId ? (
                <Link
                  href={ROUTES.SUPER_ADMIN.SUGGESTION(item.entryId)}
                  className="hover:text-primary text-sm break-words text-[var(--text)]"
                >
                  {item.text}
                </Link>
              ) : (
                <span className="text-sm break-words text-[var(--text)]">{item.text}</span>
              )}
              {!item.entryId && (
                <span className="ml-2 text-xs text-[var(--text-muted)]">added on saving</span>
              )}
              {item.entryId && item.status && item.live === false && (
                <span className="ml-2 inline-flex">
                  <Badge variant={STATUS_BADGE[item.status]} size="sm">
                    {STATUS_LABEL[item.status]}: not shown
                  </Badge>
                </span>
              )}
            </div>
            {canEdit && (
              <div className="flex shrink-0 items-center">
                <button
                  type="button"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                  className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30"
                  aria-label={`Move “${item.text}” up`}
                >
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={i === items.length - 1}
                  className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-30"
                  aria-label={`Move “${item.text}” down`}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => edit(items.filter((_, j) => j !== i))}
                  className="rounded p-1 text-[var(--text-muted)] hover:text-red-600"
                  aria-label={`Take “${item.text}” off this list`}
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
          </li>
        ))}
        {items.length === 0 && (
          <li className="px-3 py-6 text-center text-sm text-[var(--text-muted)]">
            Empty: the form shows only the {g.listLabel} list’s own suggestions here.
          </li>
        )}
      </ol>

      {canEdit && (
        <div className="mt-4">
          <EntryPicker
            list={g.list}
            value={null}
            label={`Add from the ${g.listLabel} list`}
            placeholder="Type to find an entry, or a new one to add"
            exclude={items.flatMap((i) => (i.entryId ? [i.entryId] : []))}
            onChange={(picked) => {
              if (!picked || has(picked.text, picked.id)) return;
              edit([
                ...items,
                {
                  key: picked.id,
                  entryId: picked.id,
                  text: picked.text,
                  status: picked.status,
                  live: picked.status === 'APPROVED' ? true : undefined,
                },
              ]);
            }}
            onAddTyped={(text) => {
              if (has(text)) return;
              edit([...items, { key: `new:${text.toLowerCase()}`, text }]);
            }}
          />
          <p className="mt-1.5 text-xs text-[var(--text-muted)]">
            Saving approves any entry here that was waiting for review or rejected: the list shows
            it.
          </p>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          edit(g.shipped.map((text) => ({ key: `shipped:${text.toLowerCase()}`, text })));
          setConfirmReset(false);
        }}
        title="Back to the list as first shipped"
        message={`Replace this list with the ${g.shipped.length} entries it shipped with? Nothing changes until you save.`}
        confirmLabel="Replace"
        variant="warning"
      />
    </Card>
  );
}
