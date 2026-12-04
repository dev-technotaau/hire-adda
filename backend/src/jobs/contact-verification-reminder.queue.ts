import { scheduleRecurring } from './scheduler.queue';

// Hourly: the day after sign-up, one notice in the bell to add or verify the
// mobile number, or to switch on WhatsApp (services/contact-reminders.ts)
scheduleRecurring('remind-contact-verification', '20 * * * *');
