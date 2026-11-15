/**
 * How a WhatsApp customer is shown when a name is not enough.
 *
 * A customer has up to three identifiers, kept side by side: the phone number,
 * their WhatsApp username, and Meta's business-scoped user ID. Meta withholds the
 * number of some customers who adopted a username, so the number may be absent;
 * the username, then the user ID, stands in for it.
 */

interface Identifiable {
  phone?: string | null;
  waUsername?: string | null;
  waUserId?: string | null;
}

/** A number we can show: not missing, and not an erasure or merge sentinel */
export function realPhone(phone: string | null | undefined): string | null {
  if (!phone || /^(erased|merged):/.test(phone)) return null;
  return phone;
}

/** The username with its @ */
export function atUsername(username: string | null | undefined): string | null {
  if (!username) return null;
  return `@${username.replace(/^@/, '')}`;
}

/** The phone, else @username, else Meta's user ID; '' when there is nothing */
export function contactHandle(c: Identifiable | null | undefined): string {
  if (!c) return '';
  return realPhone(c.phone) ?? atUsername(c.waUsername) ?? c.waUserId ?? '';
}

/**
 * The identifiers worth showing UNDER a contact's name: everything we hold
 * beyond what `contactHandle` already shows, so nothing is repeated.
 */
export function secondaryHandles(c: Identifiable | null | undefined): string[] {
  if (!c) return [];
  const primary = contactHandle(c);
  return [realPhone(c.phone), atUsername(c.waUsername)].filter(
    (v): v is string => !!v && v !== primary,
  );
}

/** Whether a link can dial or open this contact's number */
export function hasDialableNumber(c: Identifiable | null | undefined): boolean {
  return !!realPhone(c?.phone);
}
