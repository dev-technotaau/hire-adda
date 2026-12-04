/**
 * Candidate Premium's career-stage features, by group
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.1 (27 Nov 2026): each
 * group is one plan feature of Candidate Premium (seed-plans.ts, and the
 * migration that adds them to the plan in the database), shown by group on
 * the plan card, pricing, checkout, comparison tables and the sign-in pages.
 * The price stays the same.
 */
export const STAGE_FEATURES = {
  /** FP1–FP4: skills that open the most jobs, a project per skill, standing among freshers, first-job interview prep */
  fresherToolkit: 'feature.candidate_fresher_toolkit',
  /** EP1–EP3: pay against current CTC, next-level roles, standing at their level */
  careerToolkit: 'feature.candidate_career_toolkit',
  /**
   * EP4: name and current company hidden from employers until they accept.
   * Experienced candidates only: holding the plan isn't enough
   * (anonymous-profile.service.ts)
   */
  anonymousProfile: 'feature.candidate_anonymous_profile',
  /** H1–H3 Premium: alerts for walk-ins near them, their notice period, their degree and batch */
  stageAlerts: 'feature.candidate_stage_alerts',
  /** H4 Premium: pay by city and company size, and where their pay sits */
  payInsights: 'feature.candidate_pay_insights',
} as const;

export type StageFeature = keyof typeof STAGE_FEATURES;

/** Whether a user holds one of them now (their entitlements, kept a minute). */
export async function holdsStageFeature(userId: string, feature: StageFeature): Promise<boolean> {
  try {
    const { getActiveEntitlementsForUser } = await import('../services/entitlement.service');
    const snapshot = await getActiveEntitlementsForUser(userId);
    return Boolean(snapshot.features[STAGE_FEATURES[feature]]);
  } catch {
    return false;
  }
}
