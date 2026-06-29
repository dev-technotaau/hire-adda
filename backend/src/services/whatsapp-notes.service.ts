import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { Prisma } from '@prisma/client';

/** Internal (agent-only) notes attached to a conversation. */
export async function listNotes(conversationId: string) {
  return prisma.waConversationNote.findMany({
    where: { conversationId },
    orderBy: { createdAt: 'desc' },
  });
}

export async function createNote(conversationId: string, authorId: string | null, body: string) {
  return prisma.waConversationNote.create({
    data: { conversationId, authorId, body },
  });
}

export async function deleteNote(id: string) {
  try {
    return await prisma.waConversationNote.delete({ where: { id } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
      throw new AppError('Note not found', 404, 'WA_NOTE_NOT_FOUND');
    }
    throw err;
  }
}
