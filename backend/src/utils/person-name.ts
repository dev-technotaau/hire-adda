/**
 * A person's name on their account (26 Dec 2026)
 *
 * Letters, spaces, hyphens and apostrophes: what the website's forms have
 * always asked (frontend utils/validation.ts nameSchema; person-name.test.ts
 * keeps the two the same), and the API didn't at sign-up. The name greets
 * people in our emails, and at sign-up nobody has confirmed whose address it
 * is: with "Visit example.com" as a name, anyone could write to anyone from
 * Hire Adda, and mail apps make that a link.
 */
export const PERSON_NAME = /^[a-zA-Z\s'-]+$/;
export const PERSON_NAME_MAX = 50;

/**
 * A name as Google, LinkedIn or Firebase give it. Its owner chose it there and
 * a sign-in can't be refused over it, so it is kept to letters of any script,
 * spaces, hyphens and apostrophes: "Dr. José d'Souza" loses its dot. Null when
 * nothing is left.
 */
export function providerName(name: string | null | undefined): string | null {
  const kept = (name ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}'’-]+/gu, ' ')
    .trim()
    .slice(0, PERSON_NAME_MAX)
    .trim();
  return /\p{L}/u.test(kept) ? kept : null;
}
