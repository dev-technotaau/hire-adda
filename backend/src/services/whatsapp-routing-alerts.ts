import { alertRoutingEvent } from './whatsapp-staff-alerts';

/**
 * Routing alerts, to each person by their assignee key (a user id here): the
 * bell, which toasts in an open console, and push, so a manager hears of a
 * breach without the inbox open. Fire-and-forget. (The WhatsApp Cloud Module
 * sends the same alerts as a `wa:alert` socket frame to the operator.)
 */

export type RoutingAlertKind = 'sla_warn' | 'sla_breach' | 'low_rating';

export interface RoutingAlertDetails {
  conversationId: string;
  contactName: string;
  /** The SLA target, in minutes */
  minutes?: number;
  /** The rating, 1 to 5 */
  score?: number;
}

export function sendRoutingAlert(
  kind: RoutingAlertKind,
  keys: string[],
  details: RoutingAlertDetails
): void {
  for (const key of new Set(keys)) alertRoutingEvent(kind, key, details.conversationId, details);
}
