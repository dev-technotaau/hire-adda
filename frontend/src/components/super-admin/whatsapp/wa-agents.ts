import { useQuery } from '@tanstack/react-query';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaAgent } from '@/types/whatsapp';

/**
 * Who a WhatsApp conversation can be assigned to.
 *
 * In Hire Adda an assignee is an admin's user id (`WaConversation.assignedTo`
 * is a foreign key to User), where the WhatsApp Cloud Module stores a free-text
 * operator label. So every place that sets one (the inbox, bulk assign, a
 * keyword rule's or bot step's handoff) picks from this list rather than
 * taking typed text, which the server would refuse.
 */

/** An admin's name as the inbox shows it: first and last name, else the email. */
export function agentName(a: Pick<WaAgent, 'firstName' | 'lastName' | 'email'>): string {
  const name = `${a.firstName ?? ''} ${a.lastName ?? ''}`.trim();
  return name || a.email;
}

/** The admins who can be assigned conversations (one cached list for every picker). */
export function useWaAgents() {
  const { data, isLoading } = useQuery({
    queryKey: ['wa-agents'],
    queryFn: () => svc.listAgents(),
    staleTime: 5 * 60_000,
  });
  return { agents: data?.data ?? [], isLoading };
}

/** `id`'s name, for showing a stored assignee; null when they're no longer an admin. */
export function agentNameById(agents: WaAgent[], id: string | null | undefined): string | null {
  if (!id) return null;
  const agent = agents.find((a) => a.id === id);
  return agent ? agentName(agent) : null;
}

/**
 * Options for an assignee picker. A stored assignee who is no longer an active
 * admin stays listed, plainly marked, so the rule can be fixed: the server
 * refuses to save one.
 */
export function agentOptions(
  agents: WaAgent[],
  current?: string | null,
): Array<{ value: string; label: string }> {
  const options = agents.map((a) => ({ value: a.id, label: agentName(a) }));
  if (current && !agents.some((a) => a.id === current)) {
    options.unshift({ value: current, label: 'No longer an admin: pick someone else' });
  }
  return options;
}
