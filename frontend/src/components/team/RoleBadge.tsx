'use client';

import { BadgeDollarSign, Briefcase, Crown, Eye, ShieldCheck, UserCheck } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ROLE_BADGE, ROLE_LABEL, type TeamRole } from '@/constants/team-permissions';
import Tooltip from '@/components/ui/Tooltip';

const ICON: Record<TeamRole, LucideIcon> = {
  OWNER: Crown,
  ADMIN: ShieldCheck,
  RECRUITER: Briefcase,
  HIRING_MANAGER: UserCheck,
  BILLING_MANAGER: BadgeDollarSign,
  VIEWER: Eye,
};

/**
 * A team role, the same everywhere it's shown: the dashboard header, the
 * team pages, invitations and the super-admin views.
 */
export default function RoleBadge({
  role,
  size = 'sm',
  label,
  className,
  title,
}: {
  role: TeamRole;
  size?: 'xs' | 'sm' | 'md';
  /** Override the label (e.g. "Owner · you") */
  label?: string;
  className?: string;
  title?: string;
}) {
  const Icon = ICON[role] ?? Eye;
  const look = ROLE_BADGE[role] ?? ROLE_BADGE.VIEWER;
  const badge = (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border font-medium whitespace-nowrap',
        size === 'xs' && 'px-1.5 py-0 text-[10px]',
        size === 'sm' && 'px-2 py-0.5 text-xs',
        size === 'md' && 'px-2.5 py-1 text-sm',
        look.className,
        className,
      )}
    >
      <Icon className={cn(size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3')} aria-hidden="true" />
      {label ?? ROLE_LABEL[role] ?? role}
    </span>
  );
  // The hover text, when there is one, is the site's tooltip
  return title ? (
    <Tooltip content={title} inline className="shrink-0">
      {badge}
    </Tooltip>
  ) : (
    badge
  );
}
