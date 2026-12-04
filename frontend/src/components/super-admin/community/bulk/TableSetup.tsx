'use client';

import { useId, useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import Select from '@/components/ui/Select';
import type { BulkSetup, PostsKind, TablePreview } from '@/types/community-bulk';
import { many, POSTS_KINDS } from './names';
import { useSetup } from './use-setup';

/**
 * What a sheet's columns are (PLAN.md 6.7). They're matched by their
 * headings, and staff check them here. What they choose is remembered.
 */

/** The headings can be a few rows down, below a title or a date */
const HEADINGS_WITHIN = 10;
/** Values shown for each column, to tell what's in it */
const EXAMPLES = 3;
const PROBLEMS_SHOWN = 5;

export default function TableSetup({
  batchId,
  preview,
  columns,
}: {
  batchId: string;
  preview: TablePreview;
  columns: BulkSetup['columns'];
}) {
  const id = useId();
  const { setup, change, suggest } = useSetup(batchId, preview);
  const { rows, names, problems, problemCount } = preview;

  const rowChoices = [
    ...rows.slice(0, HEADINGS_WITHIN).map(({ number, cells }, i) => ({
      value: String(i),
      label: `Row ${number}: ${cells.filter(Boolean).slice(0, 5).join(', ') || 'empty'}`,
    })),
    { value: '-1', label: 'There are no headings' },
  ];

  const all = useMemo(() => columns.flatMap((group) => group.columns), [columns]);
  const used = new Set(setup.columns);
  const choicesFor = (current: string | null) =>
    all
      .filter((column) => column.many || column.key === current || !used.has(column.key))
      .map((column) => ({ value: column.key, label: column.name }));

  const matched = setup.columns.filter(Boolean).length;
  const left = setup.columns.length - matched;
  const below = rows.slice(setup.header + 1);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Select
          label="Which row has the headings?"
          clearable={false}
          options={rowChoices}
          value={String(setup.header)}
          helperText="If you change it, the columns are matched again."
          onChange={(value) =>
            void suggest({ header: Number(value), columns: null, posts: setup.posts })
          }
        />
        <Select
          label="What are its posts?"
          clearable={false}
          options={POSTS_KINDS}
          value={setup.posts}
          helperText="A row’s own Type of post comes first."
          onChange={(posts) => change({ ...setup, posts: posts as PostsKind })}
        />
      </div>

      <div className="space-y-2">
        <h4 id={id} className="text-sm font-semibold text-[var(--text)]">
          Columns
        </h4>
        <p className="text-sm text-[var(--text-secondary)]" aria-live="polite">
          {matched === 0
            ? 'None are matched yet. Choose what at least one of them is.'
            : `${matched} of ${many(setup.columns.length, 'column')} matched.${
                left > 0
                  ? ` ${left === 1 ? 'The other is' : `The other ${left} are`} left out of the posts.`
                  : ''
              }`}
        </p>
        <ul
          aria-labelledby={id}
          className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-white"
        >
          {setup.columns.map((key, i) => {
            const examples = below.flatMap(({ cells }) => cells[i] || []).slice(0, EXAMPLES);
            return (
              <li
                // Columns never move
                key={i}
                className="grid grid-cols-1 items-center gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] sm:gap-4"
              >
                <div className="min-w-0">
                  <label
                    htmlFor={`${id}-${i}`}
                    dir="auto"
                    className="block text-sm font-medium [overflow-wrap:anywhere] text-[var(--text)]"
                  >
                    {names[i]}
                  </label>
                  <p
                    dir="auto"
                    className="line-clamp-2 text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]"
                  >
                    {examples.length > 0 ? examples.join(' · ') : 'Nothing in the first rows'}
                  </p>
                </div>
                <Select
                  // Its label is the heading beside it
                  id={`${id}-${i}`}
                  searchable
                  placeholder="Left out"
                  options={choicesFor(key)}
                  value={key ?? ''}
                  onChange={(value) =>
                    change({
                      ...setup,
                      columns: setup.columns.map((old, at) => (at === i ? value || null : old)),
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      </div>

      {problemCount > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950">
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {many(problemCount, 'thing')} in this sheet to look at
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-10">
            {problems.slice(0, PROBLEMS_SHOWN).map(({ row, message }, i) => (
              <li key={i}>
                Row {row}: {message}
              </li>
            ))}
          </ul>
          {problemCount > PROBLEMS_SHOWN && (
            <p className="mt-1 pl-6">
              There are {(problemCount - PROBLEMS_SHOWN).toLocaleString('en-IN')} more. Each one is
              shown with its post when you check them.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
