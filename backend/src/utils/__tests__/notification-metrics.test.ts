/**
 * The notification counter's category label (utils/notification-metrics.ts)
 * stays bounded: the code's own snake_case categories pass, anything else is
 * "other", and a missing one is "none".
 */
import { notificationCategoryLabel } from '../notification-metrics';

describe('notificationCategoryLabel', () => {
  it('keeps the code’s own categories', () => {
    expect(notificationCategoryLabel('job_alert')).toBe('job_alert');
    expect(notificationCategoryLabel('company_follower')).toBe('company_follower');
  });

  it('says none when there is no category', () => {
    expect(notificationCategoryLabel(undefined)).toBe('none');
    expect(notificationCategoryLabel(null)).toBe('none');
    expect(notificationCategoryLabel('')).toBe('none');
  });

  it('folds anything unbounded into other', () => {
    expect(notificationCategoryLabel('Job Alert!')).toBe('other');
    expect(notificationCategoryLabel('job:123e4567-e89b-12d3-a456-426614174000')).toBe('other');
    expect(notificationCategoryLabel('a'.repeat(41))).toBe('other');
  });
});
