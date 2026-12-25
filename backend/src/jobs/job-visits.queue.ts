import { scheduleRecurring } from './scheduler.queue';

// Every job's visits, counted again every 5 minutes (analytics/job-visits.ts)
scheduleRecurring('count-job-visits', '*/5 * * * *', {
  removeOnComplete: 50,
  removeOnFail: 100,
});
