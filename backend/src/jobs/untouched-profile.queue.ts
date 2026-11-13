import { scheduleRecurring } from './scheduler.queue';

// Daily at 10:00 IST: candidates whose profile hasn't changed in a year or
// more and who no longer sign in (services/untouched-profile-reminders.ts)
scheduleRecurring('remind-untouched-profiles', '30 4 * * *');
