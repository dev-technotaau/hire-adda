import { prisma } from '../config/prisma';

/**
 * Whether this user may be given WhatsApp conversations: an active,
 * unsuspended ADMIN or SUPER_ADMIN.
 *
 * `WaConversation.assignedTo` is a foreign key to User in Hire Adda (the
 * WhatsApp Cloud Module stores a free-text operator label there), so anything
 * that assigns a conversation — by hand, in bulk, or on a keyword rule's or a
 * bot step's handoff — checks here first: an id that is not an admin would fail
 * the write, or hand a customer to someone who cannot open the inbox.
 */
export async function isAssignableAgent(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, isActive: true, isSuspended: true },
  });
  return (
    !!user &&
    user.isActive &&
    !user.isSuspended &&
    (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN')
  );
}
