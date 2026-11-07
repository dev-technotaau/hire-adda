/**
 * A moment as people read it in emails and notices: India time, saying so.
 * The server runs in UTC, so a time formatted without a zone reads 5½ hours
 * early (6 Nov 2026: the password-changed email said "10:32 AM" for 4:02 pm).
 */
const IST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** "6 Nov 2026, 4:32 pm IST" */
export function istTime(date: Date = new Date()): string {
  return `${IST.format(date)} IST`;
}

/**
 * A calendar day as people in India read it: "6 Nov 2026", or the fields
 * asked for. Formatted without a zone it is the UTC day, a day early for
 * anything between midnight and 5:30 am in India.
 */
export function istDate(
  date: Date | string | number,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
): string {
  return new Date(date).toLocaleDateString('en-IN', { ...options, timeZone: 'Asia/Kolkata' });
}
