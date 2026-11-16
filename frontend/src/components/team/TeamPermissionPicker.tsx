'use client';

import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, Lock, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import RoleBadge from '@/components/team/RoleBadge';
import {
  ALL_TEAM_PERMISSIONS,
  ASSIGNABLE_ROLES,
  OWNER_GRANTED_PERMISSIONS,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  TEAM_PERMISSION_GROUPS,
  differsFromPreset,
  effectivePermissions,
  impliedBy,
  permissionLabel,
  type AssignableTeamRole,
  type TeamPermission,
} from '@/constants/team-permissions';
import Tooltip from '@/components/ui/Tooltip';

/** Who is giving access: the owner gives anything; others what they hold, never the owner-only ones. */
export interface AccessGiver {
  isOwner: boolean;
  permissions: readonly TeamPermission[];
}

/** Add what doing something needs to see (managing jobs comes with seeing them). */
export function normalizePermissions(picked: readonly string[]): TeamPermission[] {
  const set = new Set<string>(picked);
  if (set.has('jobs.manage')) set.add('jobs.view');
  if (set.has('applications.manage')) set.add('applications.view');
  if (set.has('billing.manage')) set.add('billing.view');
  if (set.has('team.manage') || set.has('team.invite')) set.add('team.view');
  return ALL_TEAM_PERMISSIONS.filter((p) => set.has(p));
}

/**
 * Why `giver` can't give `role` with `next` (starting from `previous`), or
 * null when they can. The same rules the server applies: only the owner
 * makes Admins or moves "Manage members" and "Buy and manage plans";
 * nobody gives a permission they don't hold.
 */
export function whyCantGive(
  giver: AccessGiver,
  role: AssignableTeamRole,
  next: readonly TeamPermission[],
  previous: readonly TeamPermission[] = [],
): string | null {
  if (giver.isOwner) return null;
  if (role === 'ADMIN') return 'Only the company owner can make someone an Admin.';
  const added = next.filter((p) => !previous.includes(p));
  const removed = previous.filter((p) => !next.includes(p));
  const ownerOnly = [...added, ...removed].find((p) => OWNER_GRANTED_PERMISSIONS.includes(p));
  if (ownerOnly) return `Only the company owner can give or take "${permissionLabel(ownerOnly)}".`;
  const notHeld = added.find((p) => !giver.permissions.includes(p));
  if (notHeld)
    return `You can't give "${permissionLabel(notHeld)}": your own role doesn't include it.`;
  return null;
}

/**
 * Pick a role, then (optionally) the exact permissions: the role is a
 * preset, the checklist adjusts it. Choices the giver can't make are shown
 * disabled with the reason.
 */
export default function TeamPermissionPicker({
  role,
  permissions,
  onChange,
  giver,
  previous,
  disabled,
  defaultExpanded = false,
}: {
  role: AssignableTeamRole;
  /** The seat's permissions as picked (normalised) */
  permissions: TeamPermission[];
  onChange: (next: { role: AssignableTeamRole; permissions: TeamPermission[] }) => void;
  giver: AccessGiver;
  /** The seat's permissions before this change (editing someone) */
  previous?: TeamPermission[];
  disabled?: boolean;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const customised = differsFromPreset(role, permissions);
  const before = previous ?? [];

  const pickRole = (next: AssignableTeamRole) => {
    onChange({ role: next, permissions: effectivePermissions(next) });
  };

  const toggle = (p: TeamPermission) => {
    const has = permissions.includes(p);
    const next = has
      ? permissions.filter((x) => x !== p)
      : normalizePermissions([...permissions, p]);
    onChange({ role, permissions: normalizePermissions(next) });
  };

  return (
    <div className="space-y-4">
      <fieldset disabled={disabled}>
        <legend className="mb-2 text-sm font-medium text-[var(--text)]">Role</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {ASSIGNABLE_ROLES.map((r) => {
            const preset = effectivePermissions(r);
            const blocked = whyCantGive(giver, r, preset, before);
            const selected = r === role;
            return (
              <Tooltip key={r} content={blocked && !selected ? blocked : undefined}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled || (Boolean(blocked) && !selected)}
                  onClick={() => pickRole(r)}
                  className={cn(
                    // fills its grid cell, as before the tooltip's wrapper: equal-height cards
                    'flex flex-1 items-start gap-3 rounded-xl border p-3 text-left transition-colors',
                    selected
                      ? 'border-primary bg-primary/5 ring-primary/20 ring-2'
                      : 'border-[var(--border)] hover:border-[var(--border-hover)] hover:bg-[var(--bg-secondary)]',
                    blocked && !selected && 'cursor-not-allowed opacity-55 hover:bg-transparent',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                      selected ? 'border-primary bg-primary text-white' : 'border-[var(--border)]',
                    )}
                    aria-hidden="true"
                  >
                    {selected && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <RoleBadge role={r} size="xs" />
                      <span className="text-xs text-[var(--text-muted)]">
                        {preset.length} permission{preset.length === 1 ? '' : 's'}
                      </span>
                      {blocked && !selected && (
                        <Lock className="h-3 w-3 text-[var(--text-muted)]" aria-label={blocked} />
                      )}
                    </span>
                    <span className="mt-1 block text-xs leading-snug text-[var(--text-secondary)]">
                      {ROLE_DESCRIPTION[r]}
                    </span>
                  </span>
                </button>
              </Tooltip>
            );
          })}
        </div>
      </fieldset>

      <div className="rounded-xl border border-[var(--border)]">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <span>
            <span className="text-sm font-medium text-[var(--text)]">Permissions</span>
            <span className="ml-2 text-xs text-[var(--text-muted)]">
              {permissions.length} of {ALL_TEAM_PERMISSIONS.length}
              {customised
                ? ` · adjusted from the ${ROLE_LABEL[role]} preset`
                : ` · the ${ROLE_LABEL[role]} preset`}
            </span>
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
          )}
        </button>
        {expanded && (
          <div className="space-y-4 border-t border-[var(--border)] px-4 py-4">
            {customised && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => pickRole(role)}
                className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
              >
                <RotateCcw className="h-3 w-3" /> Back to the {ROLE_LABEL[role]} preset
              </button>
            )}
            {TEAM_PERMISSION_GROUPS.map((g) => (
              <div key={g.group}>
                <p className="mb-2 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                  {g.group}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {g.permissions.map((perm) => {
                    const p = perm.key as TeamPermission;
                    const checked = permissions.includes(p);
                    const implied = checked ? impliedBy(p, permissions) : null;
                    const next = checked
                      ? permissions.filter((x) => x !== p)
                      : normalizePermissions([...permissions, p]);
                    const blocked = implied
                      ? `Comes with "${permissionLabel(implied)}"`
                      : whyCantGive(giver, role, next, before);
                    const ownerOnly = OWNER_GRANTED_PERMISSIONS.includes(p);
                    return (
                      <Tooltip key={p} content={blocked ?? undefined}>
                        <label
                          className={cn(
                            'flex flex-1 cursor-pointer items-start gap-2.5 rounded-lg border border-transparent p-2 hover:bg-[var(--bg-secondary)]',
                            (blocked || disabled) &&
                              'cursor-not-allowed opacity-60 hover:bg-transparent',
                          )}
                        >
                          <input
                            type="checkbox"
                            className="accent-primary mt-0.5 h-4 w-4 shrink-0"
                            checked={checked}
                            disabled={Boolean(blocked) || disabled}
                            onChange={() => toggle(p)}
                          />
                          <span className="min-w-0">
                            <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--text)]">
                              {perm.label}
                              {ownerOnly && (
                                <span className="rounded bg-amber-100 px-1 py-px text-[10px] font-semibold text-amber-800">
                                  Owner gives
                                </span>
                              )}
                            </span>
                            <span className="block text-xs leading-snug text-[var(--text-muted)]">
                              {implied ? `Comes with "${permissionLabel(implied)}". ` : ''}
                              {perm.description}
                            </span>
                          </span>
                        </label>
                      </Tooltip>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
