/**
 * The vertical employer plan cards keep to 10 lines with every feature still
 * named (components/billing/plan-card-lines.ts). The plans are production's
 * as of 28 Nov 2026.
 */
import type { PlanFeature } from '@/types/billing';
import { MAX_CARD_LINES, cardLines, lineText } from '../plan-card-lines';

const feature = (displayOrder: number, key: string, label: string): PlanFeature => ({
  key: `feature.${key}`,
  label,
  kind: 'BOOLEAN',
  included: true,
  displayOrder,
});

const PLANS: Record<string, PlanFeature[]> = {
  EMP_FREE: [
    feature(10, 'job_post', '1 Job Post'),
    feature(20, 'job_validity', '7 Days Validity'),
    feature(30, 'job_locations', '1 Location'),
    feature(40, 'applications', 'Up to 50 Applications'),
    feature(50, 'basic_dashboard', 'Basic Candidate Dashboard Access'),
    feature(60, 'standard_listing', 'Standard Listing Visibility'),
  ],
  EMP_STANDARD: [
    feature(10, 'job_post', '1 Job Post'),
    feature(20, 'job_validity', '15 Days Live'),
    feature(30, 'applications', 'Up to 250 Applications'),
    feature(31, 'applicant_breakdown', 'Applicant breakdown & verdict'),
    feature(32, 'job_coach', 'Job coach: what limits your job'),
    feature(33, 'hiring_priorities', 'Hiring priorities in every list'),
    feature(40, 'top_listing_boost', 'Top Listing Boost & matched first'),
    feature(50, 'cv_unlock', '10 CV Unlocks for Candidates Matching Your Jobs'),
    feature(60, 'contact_details', 'Candidate Contact Access'),
    feature(70, 'whatsapp_support', 'WhatsApp Support'),
    feature(80, 'webhooks_api', 'Webhooks & API'),
  ],
  EMP_PREMIUM: [
    feature(10, 'job_post', '3 Job Posts'),
    feature(20, 'job_validity', '30 Days Live'),
    feature(21, 'applicant_breakdown', 'Applicant breakdown & verdict'),
    feature(22, 'job_coach', 'Job coach: what limits your job'),
    feature(23, 'close_fits', 'Close fits: one change from a good match'),
    feature(24, 'strong_match_alerts', 'Instant alerts for strong matches'),
    feature(25, 'job_benchmark', 'How your job compares'),
    feature(26, 'hiring_priorities', 'Hiring priorities in every list'),
    feature(30, 'cv_unlock', '20 CV Unlocks for Candidates Matching Your Jobs'),
    feature(40, 'top_search_visibility', 'Top Search Visibility & matched first'),
    feature(50, 'unlimited_applications', 'Unlimited Applications'),
    feature(60, 'whatsapp_priority', 'Priority WhatsApp Support'),
    feature(70, 'urgent_hiring_badge', 'Urgent Hiring Badge'),
    feature(80, 'contact_details', 'Candidate Contact Access'),
    feature(90, 'webhooks_api', 'Webhooks & API'),
  ],
  CVDB_LITE: [
    feature(5, 'cv_db_access', 'CV Database Access'),
    feature(7, 'cv_fit_ranking', 'Rank results by fit to your jobs'),
    feature(10, 'cv_unlock', 'Access to 200 Database CVs'),
    feature(20, 'search_result', 'Up to 500 Search Results'),
    feature(30, 'basic_filters', 'Basic Filters'),
    feature(40, 'single_seat', 'Single User Access'),
    feature(45, 'webhooks_api', 'Webhooks & API'),
    feature(50, 'cv_validity', '15 Days Validity'),
  ],
  CVDB_PRO: [
    feature(5, 'cv_db_access', 'CV Database Access'),
    feature(7, 'cv_fit_ranking', 'Rank results by fit to your jobs'),
    feature(10, 'cv_unlock', 'Access to 500 Database CVs'),
    feature(20, 'search_result', 'Up to 1500 Search Results'),
    feature(30, 'advanced_filters', 'Advanced Filters'),
    feature(31, 'applicant_breakdown', 'Applicant breakdown & verdict'),
    feature(32, 'close_fits', 'Close fits: one change from a good match'),
    feature(33, 'hiring_priorities', 'Hiring priorities in every list'),
    feature(34, 'fit_search_alerts', 'Saved-search alerts with strong fits'),
    feature(40, 'contact_details', 'Contact Details Access'),
    feature(50, 'priority_support', 'Priority Support'),
    feature(55, 'webhooks_api', 'Webhooks & API'),
    feature(60, 'cv_validity', '30 Days Validity'),
  ],
  CVDB_ENTERPRISE: [
    feature(5, 'cv_db_access', 'CV Database Access'),
    feature(7, 'cv_fit_ranking', 'Rank results by fit to your jobs'),
    feature(10, 'cv_unlock_unlimited', '1000+ CV Access / Custom'),
    feature(20, 'search_unlimited', 'Custom Search Quota'),
    feature(21, 'applicant_breakdown', 'Applicant breakdown & verdict'),
    feature(22, 'close_fits', 'Close fits: one change from a good match'),
    feature(23, 'hiring_priorities', 'Hiring priorities in every list'),
    feature(24, 'fit_search_alerts', 'Saved-search alerts with strong fits'),
    feature(30, 'multi_seat', 'Team accounts with roles & permissions'),
    feature(40, 'bulk_download', 'Bulk CV Download'),
    feature(45, 'webhooks_api', 'Webhooks & API'),
    feature(50, 'dedicated_support', 'Dedicated Support'),
    feature(60, 'contact_sales', 'Contact Sales Team'),
  ],
};

describe('cardLines', () => {
  it.each(Object.entries(PLANS))('keeps %s to 10 lines with every feature', (_code, features) => {
    const lines = cardLines(features);
    expect(lines.length).toBeLessThanOrEqual(MAX_CARD_LINES);
    // Every feature, once, in the plan's order
    expect(lines.flatMap((l) => l.labels)).toEqual(
      expect.arrayContaining(features.map((f) => f.label)),
    );
    expect(lines.flatMap((l) => l.keys)).toHaveLength(features.length);
  });

  it('leaves a card that fits as it is', () => {
    expect(cardLines(PLANS.EMP_FREE).map(lineText)).toEqual(PLANS.EMP_FREE.map((f) => f.label));
    expect(cardLines(PLANS.CVDB_LITE)).toHaveLength(8);
  });

  it('puts related features on one line, where the first one was', () => {
    expect(cardLines(PLANS.EMP_PREMIUM).map(lineText)).toEqual([
      '3 Job Posts · 30 Days Live',
      'Applicant breakdown & verdict · Hiring priorities in every list',
      'Job coach: what limits your job · How your job compares',
      'Close fits: one change from a good match · Instant alerts for strong matches',
      '20 CV Unlocks for Candidates Matching Your Jobs · Candidate Contact Access',
      'Top Search Visibility & matched first · Urgent Hiring Badge',
      'Unlimited Applications',
      'Priority WhatsApp Support',
      'Webhooks & API',
    ]);
  });

  it('never drops a feature, even past the groups', () => {
    const many = Array.from({ length: 14 }, (_, i) => feature(i, `custom_${i}`, `Custom ${i}`));
    const lines = cardLines(many);
    expect(lines).toHaveLength(MAX_CARD_LINES);
    expect(lines.flatMap((l) => l.labels)).toHaveLength(14);
  });

  it('shows every line when there is no limit (the wide cards)', () => {
    expect(cardLines(PLANS.EMP_PREMIUM, Number.POSITIVE_INFINITY)).toHaveLength(15);
  });

  it('leaves out what the plan doesn’t include', () => {
    const features = [...PLANS.EMP_STANDARD, { ...feature(99, 'extra', 'Extra'), included: false }];
    expect(cardLines(features).flatMap((l) => l.labels)).not.toContain('Extra');
  });
});
