import { prisma } from '../config/prisma';
import type { FormDraftType } from '@prisma/client';
import { AppError } from '../middleware/error';

const MAX_DRAFTS_PER_FORM_TYPE = 10;

class DraftService {
  /**
   * Save (upsert) a form draft.
   * Limits to MAX_DRAFTS_PER_FORM_TYPE drafts per user per formType.
   */
  async saveDraft(userId: string, formType: FormDraftType, data: any, name?: string) {
    const draftName = name?.trim() || null;

    // The draft this save replaces, found with a plain query. A form's unnamed
    // draft (its autosave) can't be looked up by the compound unique key:
    // Prisma refuses a null part of one, so every unnamed save threw a
    // PrismaClientValidationError (answered 400) and the job form's autosave
    // never kept a draft, until 18 Nov 2026. Postgres keeps NULL names apart
    // anyway, so the key never matched them.
    const existing = await prisma.formDraft.findFirst({
      where: { userId, formType, name: draftName },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    if (existing) {
      return prisma.formDraft.update({ where: { id: existing.id }, data: { data } });
    }

    // A new draft: within the limit per form type
    const existingCount = await prisma.formDraft.count({ where: { userId, formType } });
    if (existingCount >= MAX_DRAFTS_PER_FORM_TYPE) {
      throw new AppError(
        `Maximum of ${MAX_DRAFTS_PER_FORM_TYPE} drafts allowed per form type. Please delete an existing draft first.`,
        400
      );
    }

    return prisma.formDraft.create({ data: { userId, formType, data, name: draftName } });
  }

  /**
   * List user's drafts, optionally filtered by formType
   */
  async getDrafts(userId: string, formType?: FormDraftType) {
    const where: any = { userId };
    if (formType) {
      where.formType = formType;
    }

    return prisma.formDraft.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
    });
  }

  /**
   * Get a specific draft by ID, verifying ownership
   */
  async getDraft(userId: string, draftId: string) {
    const draft = await prisma.formDraft.findUnique({
      where: { id: draftId },
    });

    if (!draft) {
      throw new AppError('Draft not found', 404);
    }

    if (draft.userId !== userId) {
      throw new AppError('Not authorized to access this draft', 403);
    }

    return draft;
  }

  /**
   * Delete a specific draft by ID, verifying ownership
   */
  async deleteDraft(userId: string, draftId: string): Promise<void> {
    const draft = await prisma.formDraft.findUnique({
      where: { id: draftId },
    });

    if (!draft) {
      throw new AppError('Draft not found', 404);
    }

    if (draft.userId !== userId) {
      throw new AppError('Not authorized to delete this draft', 403);
    }

    await prisma.formDraft.delete({ where: { id: draftId } });
  }
}

export const draftService = new DraftService();
