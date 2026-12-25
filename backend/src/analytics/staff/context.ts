/** Who looks at the staff's Analytics page, and what they may see. */
import { Role } from '@prisma/client';
import type { Request } from 'express';
import { hasPermission } from '../../middleware/require-permission';
import type { Counted } from '../measure';
import type { Row } from '../blocks';

export interface StaffContext {
  can: (permission: string) => Promise<boolean>;
}

export async function staffContext(req: Request): Promise<StaffContext> {
  const all = req.user?.role === Role.SUPER_ADMIN;
  // Loaded once here (hasPermission keeps them on the request), not by every part at once
  if (!all) await hasPermission(req, 'analytics.overview');
  return { can: async (permission) => all || hasPermission(req, permission) };
}

/** Kept this long for everyone who may see it */
export const KEEP = {
  /** What happened */
  events: 120,
  /** Read over every open job or the visitor records */
  heavy: 600,
} as const;

/** Counted rows as bars, by the names people know, those with one name added up */
export function namedRows(
  rows: Counted[],
  name: (label: string) => string = (x) => x,
  top = 10,
  unknown = 'Not known'
): Row[] {
  const by = new Map<string, Row>();
  for (const r of rows) {
    const label = r.label ? name(r.label) : unknown;
    const held = by.get(label);
    if (held) {
      held.value += r.value;
      if (held.before !== null && held.before !== undefined) held.before += r.before ?? 0;
    } else {
      by.set(label, { label, value: r.value, before: r.before });
    }
  }
  return [...by.values()]
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, top);
}

export const totalOf = (rows: Array<{ value: number }>) => rows.reduce((s, r) => s + r.value, 0);
