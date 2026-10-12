import { scheduleRecurring } from './scheduler.queue';

// Register repeatable job: flush view counters every 5 minutes
scheduleRecurring('flush-view-counters', '*/5 * * * *', {
  removeOnComplete: 50,
  removeOnFail: 100,
});
