'use client';

import { Check, ChevronDown, Copy, FileText, Pencil, Star, Trash2 } from 'lucide-react';
import Dropdown, { type DropdownItem } from '@/components/ui/Dropdown';
import type { ResumeDesignRecord } from '@/types/resume-builder';

interface Props {
  designs: ResumeDesignRecord[];
  activeId: string;
  /** How many versions the plan keeps */
  limit: number;
  isPremium: boolean;
  busy: boolean;
  onSwitch: (id: string) => void;
  onDuplicate: () => void;
  onRename: () => void;
  onMakeDefault: () => void;
  onDelete: () => void;
}

/**
 * The resume's versions (25 Nov 2026): one design per role a candidate
 * applies for. Without Premium a candidate keeps one; with it, five.
 */
export default function VersionMenu({
  designs,
  activeId,
  limit,
  isPremium,
  busy,
  onSwitch,
  onDuplicate,
  onRename,
  onMakeDefault,
  onDelete,
}: Props) {
  const active = designs.find((d) => d.id === activeId);
  const atLimit = designs.length >= limit;
  const items: DropdownItem[] = [
    ...designs.map((d) => ({
      // Without Premium only the default is in use (the others were made with it)
      // Which version's PDF employers get (each version keeps its own PDF)
      label: `${d.name}${d.isDefault ? ' (default)' : !isPremium && designs.length > 1 ? ' (Premium)' : ''}${d.pdf?.isProfileResume ? ' · profile resume' : ''}`,
      icon: d.id === activeId ? Check : FileText,
      onClick: () => onSwitch(d.id),
      disabled: busy,
    })),
    {
      label: isPremium
        ? atLimit
          ? `Save as a new version (up to ${limit})`
          : 'Save as a new version'
        : 'Save as a new version (Premium)',
      icon: Copy,
      onClick: onDuplicate,
      separator: true,
      disabled: busy || (isPremium && atLimit),
    },
    { label: 'Rename this version', icon: Pencil, onClick: onRename, disabled: busy },
    ...(active && !active.isDefault
      ? [{ label: 'Make it the default', icon: Star, onClick: onMakeDefault, disabled: busy }]
      : []),
    ...(designs.length > 1
      ? [
          {
            label: 'Delete this version',
            icon: Trash2,
            onClick: onDelete,
            destructive: true,
            disabled: busy,
          },
        ]
      : []),
  ];

  return (
    <Dropdown
      align="left"
      items={items}
      trigger={
        <button
          type="button"
          aria-label={`Resume version: ${active?.name ?? 'My resume'}. Change or manage versions`}
          className="inline-flex max-w-[16rem] min-w-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
        >
          <FileText className="h-4 w-4 flex-none text-[var(--text-muted)]" aria-hidden="true" />
          <span className="truncate">{active?.name ?? 'My resume'}</span>
          {designs.length > 1 && (
            <span className="flex-none rounded-full bg-[var(--bg-secondary)] px-1.5 text-[10px] text-[var(--text-muted)]">
              {designs.length}
            </span>
          )}
          <ChevronDown className="h-4 w-4 flex-none text-[var(--text-muted)]" aria-hidden="true" />
        </button>
      }
    />
  );
}
