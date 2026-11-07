import type { Prisma } from '@prisma/client';
import prisma from '../config/prisma';
import { AppError } from '../middleware/error';
import type { AuditViewer } from './query';

/**
 * Saved views on the audit page (6 Nov 2026): a name for a set of filters.
 * A person's own, or shared with everyone who can open the page. Only its
 * owner (or a super admin) changes or deletes one.
 */

const MAX_FILTER_CHARS = 8_000;

export async function listViews(viewer: AuditViewer) {
  return prisma.auditSavedView.findMany({
    where: { OR: [{ ownerId: viewer.id }, { shared: true }] },
    orderBy: [{ shared: 'asc' }, { name: 'asc' }],
    take: 200,
  });
}

function checkFilters(filters: unknown): Prisma.InputJsonValue {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
    throw new AppError('A view needs its filters', 400, 'VALIDATION_ERROR');
  }
  if (JSON.stringify(filters).length > MAX_FILTER_CHARS) {
    throw new AppError('Those filters are too long to save', 400, 'VALIDATION_ERROR');
  }
  return filters as Prisma.InputJsonValue;
}

export async function createView(
  viewer: AuditViewer,
  input: { name: string; filters: unknown; shared?: boolean }
) {
  const count = await prisma.auditSavedView.count({ where: { ownerId: viewer.id } });
  if (count >= 100) throw new AppError('You have 100 saved views already', 400, 'LIMIT_REACHED');
  return prisma.auditSavedView.create({
    data: {
      ownerId: viewer.id,
      name: input.name.trim().slice(0, 100),
      filters: checkFilters(input.filters),
      shared: Boolean(input.shared),
    },
  });
}

async function owned(viewer: AuditViewer, id: string) {
  const view = await prisma.auditSavedView.findUnique({ where: { id } });
  if (!view) throw new AppError('No such view', 404, 'NOT_FOUND');
  if (view.ownerId !== viewer.id && viewer.role !== 'SUPER_ADMIN') {
    throw new AppError('Only whoever saved this view can change it', 403, 'FORBIDDEN');
  }
  return view;
}

export async function updateView(
  viewer: AuditViewer,
  id: string,
  input: { name?: string; filters?: unknown; shared?: boolean }
) {
  await owned(viewer, id);
  return prisma.auditSavedView.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim().slice(0, 100) } : {}),
      ...(input.filters !== undefined ? { filters: checkFilters(input.filters) } : {}),
      ...(input.shared !== undefined ? { shared: Boolean(input.shared) } : {}),
    },
  });
}

export async function deleteView(viewer: AuditViewer, id: string) {
  await owned(viewer, id);
  await prisma.auditSavedView.delete({ where: { id } });
}
