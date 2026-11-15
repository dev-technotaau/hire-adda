import { alertGroupNotice } from './whatsapp-staff-alerts';

/**
 * Group news for the people who look after a group (its maker, else the
 * managers), by user id: the bell, which toasts in an open console, and push.
 * (The WhatsApp Cloud Module sends a `wa:alert` socket frame instead.)
 */
export function notifyGroupStaff(
  keys: string[],
  details: { groupId: string; title: string; message: string }
): void {
  for (const key of new Set(keys)) {
    alertGroupNotice(key, details.groupId, details.title, details.message);
  }
}
