/** The System page's words for queues and events: as people say them, not as the code does. */

/** "whatsapp-inbound-queue" → "WhatsApp inbound" */
export function queueLabel(name: string): string {
  const words = name
    .replace(/[-_]?queue$/i, '')
    .split(/[-_:]+/)
    .filter(Boolean)
    .map((w) => ACRONYMS[w.toLowerCase()] ?? w.toLowerCase());
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const ACRONYMS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  fcm: 'app push',
  bigquery: 'BigQuery',
  gst: 'GST',
};

/** What happened, for each event the site announces */
const EVENT_LABEL: Record<string, string> = {
  'user.registered': 'Someone signed up',
  'user.login': 'Someone signed in',
  'session.created': 'A session began',
  'session.revoked': 'A session ended',
  'job.posted': 'A job was posted',
  'job.updated': 'A job was changed',
  'job.closed': 'A job was closed',
  'application.submitted': 'Someone applied',
  'application.status_changed': 'An application moved on',
  'profile.updated': 'A profile was changed',
  'resume.uploaded': 'A resume was uploaded',
  'avatar.changed': 'A photo was changed',
  'notification.sent': 'A notice was sent',
  'company.verified': 'A company was verified',
  'company.profile_updated': 'A company profile was changed',
  'verification.submitted': 'A verification was sent in',
  'verification.approved': 'A verification was approved',
  'verification.rejected': 'A verification was refused',
  'admin.user_suspended': 'Staff suspended an account',
  'admin.job_rejected': 'Staff refused a job',
  'admin.role_changed': 'Staff changed a role',
  'search.performed': 'Someone searched',
  'whatsapp.message.inbound': 'A WhatsApp message came in',
  'whatsapp.contact.created': 'A WhatsApp contact was made',
  'whatsapp.contact.opted_out': 'A WhatsApp contact opted out',
  'whatsapp.campaign.completed': 'A WhatsApp campaign finished',
  'ingest.run.completed': 'A job source’s run finished',
};

/** "billing.order.paid" → "Billing: order paid" when it has no sentence of its own */
export function eventLabel(eventType: string | null): string {
  if (!eventType) return 'Not known any more';
  if (EVENT_LABEL[eventType]) return EVENT_LABEL[eventType];
  const [area, ...rest] = eventType.split('.');
  const words = rest.join(' ').replace(/_/g, ' ');
  const head = area.charAt(0).toUpperCase() + area.slice(1);
  return words ? `${head}: ${words}` : head;
}
