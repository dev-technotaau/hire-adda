'use client';

import { useState } from 'react';
import { Reorder, useDragControls } from 'framer-motion';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';
import type {
  Column,
  ResumeBuilderData,
  ResumeBuilderTemplate,
  ResumeDesignSettings,
  ResumeOutlineSection,
  ResumeSectionId,
} from '@/types/resume-builder';
import { INCLUDED_SECTIONS } from './design-utils';
import { PanelSection, PremiumBadge } from './controls';

interface Props {
  data: ResumeBuilderData;
  draft: ResumeDesignSettings;
  template: ResumeBuilderTemplate;
  outline: ResumeOutlineSection[] | null;
  isPremium: boolean;
  update: (fn: (d: ResumeDesignSettings) => ResumeDesignSettings, key?: string) => void;
}

/**
 * The resume's sections (25 Nov 2026): drag (or use the arrows) to reorder,
 * rename, show or hide them, move them between columns on a two-column
 * template, and open one to leave single entries off. Reordering, renaming
 * and hiding sections are free; moving between columns and hiding single
 * entries come with Premium (tried in the preview first).
 */
export default function SectionsTab({ data, draft, template, outline, isPremium, update }: Props) {
  const sections = outline ?? [];
  const sidebar = template.layout === 'sidebar';
  const groups: Array<{ column: Column; title: string; list: ResumeOutlineSection[] }> = sidebar
    ? [
        { column: 'main', title: 'Main column', list: sections.filter((s) => s.column === 'main') },
        { column: 'side', title: 'Sidebar', list: sections.filter((s) => s.column === 'side') },
      ]
    : [{ column: 'main', title: '', list: sections }];
  const customised =
    draft.sections.order.length > 0 ||
    Object.keys(draft.sections.titles).length > 0 ||
    Object.keys(draft.sections.placement).length > 0 ||
    draft.sections.hidden.length > 0;

  /** The full order, with `ids` (one column's new order) in place of that column's sections */
  const commitOrder = (column: Column, ids: ResumeSectionId[]) => {
    const others = sections.filter((s) => s.column !== column).map((s) => s.id);
    const next = column === 'main' ? [...ids, ...others] : [...others, ...ids];
    update((d) => ({ ...d, sections: { ...d.sections, order: next } }));
  };

  if (!outline) {
    return (
      <div className="space-y-2 p-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-11 animate-pulse rounded-lg bg-[var(--bg-secondary)]" />
        ))}
      </div>
    );
  }

  return (
    <div>
      <PanelSection
        title="Sections"
        description="Drag to reorder. Rename a heading, hide a section, or open it to leave single entries off."
        action={
          customised ? (
            <Tooltip content="The template’s order, headings and columns, every section shown">
              <button
                type="button"
                onClick={() =>
                  update((d) => ({
                    ...d,
                    sections: { order: [], hidden: [], titles: {}, placement: {} },
                  }))
                }
                className="text-primary inline-flex flex-none cursor-pointer items-center gap-1 text-xs font-semibold hover:underline"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" /> Reset
              </button>
            </Tooltip>
          ) : undefined
        }
      >
        {groups.map((group) => (
          <div key={group.column} className={cn(sidebar && 'mt-3 first:mt-0')}>
            {group.title && (
              <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                {group.title}
              </p>
            )}
            {group.list.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-3 text-xs text-[var(--text-muted)]">
                Nothing here yet.
              </p>
            ) : (
              <SectionGroup
                key={group.list.map((s) => s.id).join(',')}
                list={group.list}
                sidebar={sidebar}
                draft={draft}
                data={data}
                isPremium={isPremium}
                update={update}
                onCommit={(ids) => commitOrder(group.column, ids)}
              />
            )}
          </div>
        ))}
      </PanelSection>
    </div>
  );
}

function SectionGroup({
  list,
  sidebar,
  draft,
  data,
  isPremium,
  update,
  onCommit,
}: {
  list: ResumeOutlineSection[];
  sidebar: boolean;
  draft: ResumeDesignSettings;
  data: ResumeBuilderData;
  isPremium: boolean;
  update: Props['update'];
  onCommit: (ids: ResumeSectionId[]) => void;
}) {
  // The order while dragging; saved when the drag ends
  const [ids, setIds] = useState(() => list.map((s) => s.id));
  const byId = new Map(list.map((s) => [s.id, s]));
  const move = (id: ResumeSectionId, by: -1 | 1) => {
    const i = ids.indexOf(id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    setIds(next);
    onCommit(next);
  };

  return (
    <Reorder.Group axis="y" values={ids} onReorder={setIds} className="space-y-1.5" as="ul">
      {ids.map((id, index) => {
        const section = byId.get(id);
        if (!section) return null;
        return (
          <SectionRow
            key={id}
            section={section}
            first={index === 0}
            last={index === ids.length - 1}
            sidebar={sidebar}
            draft={draft}
            data={data}
            isPremium={isPremium}
            update={update}
            onMove={(by) => move(id, by)}
            onDragEnd={() => onCommit(ids)}
          />
        );
      })}
    </Reorder.Group>
  );
}

function SectionRow({
  section,
  first,
  last,
  sidebar,
  draft,
  data,
  isPremium,
  update,
  onMove,
  onDragEnd,
}: {
  section: ResumeOutlineSection;
  first: boolean;
  last: boolean;
  sidebar: boolean;
  draft: ResumeDesignSettings;
  data: ResumeBuilderData;
  isPremium: boolean;
  update: Props['update'];
  onMove: (by: -1 | 1) => void;
  onDragEnd: () => void;
}) {
  const controls = useDragControls();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(section.title);
  const [open, setOpen] = useState(false);
  const include = INCLUDED_SECTIONS[section.id];
  // From the design itself, so a toggle shows at once (the outline follows the preview)
  const isHidden = include ? !draft.include[include] : draft.sections.hidden.includes(section.id);
  const itemHidden = (key: string) => draft.hiddenItems.includes(key);
  const hiddenCount = section.items.filter((i) => itemHidden(i.key)).length;

  const setHidden = (hidden: boolean) => {
    if (include) {
      update((d) => ({ ...d, include: { ...d.include, [include]: !hidden } }));
      return;
    }
    update((d) => ({
      ...d,
      sections: {
        ...d.sections,
        hidden: hidden
          ? [...d.sections.hidden.filter((s) => s !== section.id), section.id]
          : d.sections.hidden.filter((s) => s !== section.id),
      },
    }));
  };

  const saveName = () => {
    setRenaming(false);
    const value = name.trim().slice(0, data.limits.sectionTitle);
    update((d) => {
      const titles = { ...d.sections.titles };
      if (!value || value === section.defaultTitle) delete titles[section.id];
      else titles[section.id] = value;
      return { ...d, sections: { ...d.sections, titles } };
    });
  };

  const toggleItem = (key: string, hidden: boolean) =>
    update((d) => ({
      ...d,
      hiddenItems: hidden
        ? [...d.hiddenItems.filter((k) => k !== key), key]
        : d.hiddenItems.filter((k) => k !== key),
    }));

  const moveColumn = () =>
    update((d) => {
      const placement = { ...d.sections.placement };
      const target: Column = section.column === 'main' ? 'side' : 'main';
      placement[section.id] = target;
      return { ...d, sections: { ...d.sections, placement } };
    });

  return (
    <Reorder.Item
      value={section.id}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDragEnd}
      className={cn(
        'rounded-lg border bg-[var(--bg)]',
        isHidden ? 'border-dashed border-[var(--border)]' : 'border-[var(--border)]',
      )}
      as="li"
    >
      <div className="flex items-center gap-1 px-1.5 py-1.5">
        <button
          type="button"
          onPointerDown={(e) => controls.start(e)}
          className="flex h-8 w-6 flex-none cursor-grab touch-none items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)] active:cursor-grabbing"
          aria-label={`Drag ${section.title}`}
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              autoFocus
              value={name}
              maxLength={data.limits.sectionTitle}
              onChange={(e) => setName(e.target.value)}
              onBlur={saveName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveName();
                if (e.key === 'Escape') {
                  setName(section.title);
                  setRenaming(false);
                }
              }}
              aria-label={`Heading for ${section.defaultTitle}`}
              className="h-8 w-full rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-sm text-[var(--text)]"
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className={cn(
                  'truncate text-sm font-medium',
                  isHidden ? 'text-[var(--text-muted)] line-through' : 'text-[var(--text)]',
                )}
              >
                {section.title}
              </span>
              {section.renamed && (
                <span className="truncate text-[11px] text-[var(--text-muted)]">
                  ({section.defaultTitle})
                </span>
              )}
              {hiddenCount > 0 && (
                <span className="flex-none rounded-full bg-[var(--bg-secondary)] px-1.5 text-[10px] font-medium text-[var(--text-muted)]">
                  {hiddenCount} off
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-none items-center">
          <Tooltip content="Move up">
            <button
              type="button"
              disabled={first}
              onClick={() => onMove(-1)}
              className="flex h-8 w-7 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-30"
              aria-label={`Move ${section.title} up`}
            >
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip content="Move down">
            <button
              type="button"
              disabled={last}
              onClick={() => onMove(1)}
              className="flex h-8 w-7 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)] disabled:cursor-default disabled:opacity-30"
              aria-label={`Move ${section.title} down`}
            >
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip content="Rename">
            <button
              type="button"
              onClick={() => {
                setName(section.title);
                setRenaming(true);
              }}
              className="flex h-8 w-7 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label={`Rename ${section.title}`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          {sidebar && section.movable && (
            <Tooltip
              content={`${section.column === 'main' ? 'Move to the sidebar' : 'Move to the main column'}${isPremium ? '' : ' (Premium)'}`}
            >
              <button
                type="button"
                onClick={moveColumn}
                className="flex h-8 w-7 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)]"
                aria-label={`Move ${section.title} to the other column`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          )}
          <Tooltip content={isHidden ? 'Show' : 'Hide'}>
            <button
              type="button"
              onClick={() => setHidden(!isHidden)}
              aria-pressed={!isHidden}
              className="flex h-8 w-7 cursor-pointer items-center justify-center rounded text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label={`${isHidden ? 'Show' : 'Hide'} ${section.title}`}
            >
              {isHidden ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </Tooltip>
          {section.items.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="flex h-8 cursor-pointer items-center gap-0.5 rounded px-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label={`${open ? 'Hide' : 'Show'} the entries in ${section.title}`}
            >
              {section.items.length}
              <ChevronDown
                className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
      </div>
      {open && section.items.length > 0 && (
        <div className="border-t border-[var(--border)] px-3 py-2">
          <p className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            Untick an entry to leave it off this resume.
            {!isPremium && <PremiumBadge />}
          </p>
          <ul className="space-y-1">
            {section.items.map((item) => (
              <li key={item.key}>
                <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1 hover:bg-[var(--bg-secondary)]">
                  <input
                    type="checkbox"
                    checked={!itemHidden(item.key)}
                    onChange={(e) => toggleItem(item.key, !e.target.checked)}
                    className="accent-primary mt-0.5 h-4 w-4 flex-none"
                  />
                  <span className="min-w-0">
                    <span
                      className={cn(
                        'block truncate text-xs font-medium',
                        itemHidden(item.key) ? 'text-[var(--text-muted)]' : 'text-[var(--text)]',
                      )}
                    >
                      {item.label}
                    </span>
                    {item.sub && (
                      <span className="block truncate text-[11px] text-[var(--text-muted)]">
                        {item.sub}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Reorder.Item>
  );
}
