import { scheduleRecurring } from './scheduler.queue';

// Register weekly stale profile check (Monday 10 AM UTC)
scheduleRecurring('check-stale-profiles', '0 10 * * 1');
