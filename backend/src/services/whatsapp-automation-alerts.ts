import { alertAutomationNotice } from './whatsapp-staff-alerts';

/**
 * An automation's "tell someone" step, to each person by their assignee key (a
 * user id here): the bell, which toasts in an open console, and push. (The
 * WhatsApp Cloud Module sends it as a `wa:alert` socket frame to the operator.)
 */
export function notifyAutomationStaff(
  keys: string[],
  details: { conversationId: string | null; contactId: string; title: string; message: string }
): void {
  for (const key of new Set(keys)) {
    alertAutomationNotice(key, details.conversationId, details.title, details.message);
  }
}
