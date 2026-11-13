import { scheduleRecurring } from './scheduler.queue';

// Daily at 10:30 IST: employers who signed up but never finished setting up
// their company, a week apart and a few times at most
// (services/employer-onboarding-reminders.ts)
scheduleRecurring('remind-unfinished-employer-onboarding', '0 5 * * *');
